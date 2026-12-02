// Entry point: boots the SDK, builds the world and drops the player straight into a race.
import '@fontsource/orbitron/600.css';
import '@fontsource/orbitron/800.css';
import '@fontsource/orbitron/900.css';
import '@fontsource/rajdhani/500.css';
import '@fontsource/rajdhani/700.css';
import './ui/style.css';
import { CG } from './core/sdk.js';
import { Input } from './core/input.js';
import { AudioEngine } from './audio/audio.js';
import { Progress } from './game/progress.js';
import { Game } from './game/game.js';

const bootBar = document.getElementById('boot-bar');
const bootTip = document.getElementById('boot-tip');
const boot = document.getElementById('boot');
const setProgress = (p, tip) => {
  if (bootBar) bootBar.style.width = `${Math.round(p * 100)}%`;
  if (tip && bootTip) bootTip.textContent = tip;
};

function showFatal(msg) {
  if (boot) {
    boot.classList.remove('hide');
    boot.innerHTML = `<div style="max-width:520px;padding:24px;text-align:center;font-family:system-ui;color:#fff">
      <h2 style="letter-spacing:.2em">CUTLINE</h2><p style="opacity:.8">${msg}</p></div>`;
  }
}

async function start() {
  setProgress(0.05, 'Connecting');
  await CG.init();
  CG.loadingStart();

  const input = new Input();
  const audio = new AudioEngine();
  const progress = new Progress();
  progress.load();

  // Audio can only start after a user gesture (browser policy).
  input.onFirstInteraction.push(() => {
    audio.init();
    audio.music?.start();
    audio.music?.setIntensity(game && game.state === 'menu' ? 0 : 1);
  });
  window.addEventListener('pointerdown', () => audio.resume());
  window.addEventListener('keydown', () => audio.resume());

  const canvas = document.getElementById('game');
  const game = new Game({ canvas, uiRoot: document.getElementById('ui-root'), input, audio, progress });
  window.__cutline = game; // handy for debugging in the console

  try {
    await game.init((p) => setProgress(0.1 + p * 0.85, p < 0.5 ? 'Building the grid' : p < 0.9 ? 'Charging light trails' : 'Ready'));
  } catch (e) {
    console.error(e);
    showFatal('Your browser could not start WebGL. Please enable hardware acceleration or try another browser.');
    CG.loadingStop();
    return;
  }

  CG.loadingStop();
  setProgress(1, 'Ready');
  boot.classList.add('hide');
  setTimeout(() => boot.remove(), 700);
  canvas.focus();

  // Straight into gameplay - no title menu.
  game.startMatch(game.mapId);

  let last = performance.now();
  const loop = (now) => {
    const dt = Math.max(0, (now - last) / 1000);
    last = now;
    try {
      game.update(dt);
    } catch (e) {
      console.error(e);
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

start();
