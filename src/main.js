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

// In the standalone web build, surface errors on screen instead of failing to a black page.
const SHOW_ERRORS = import.meta.env.MODE === 'artifact' || /[?&]debug\b/.test(location.search);
let errorBox = null;
function reportError(err) {
  console.error(err);
  if (!SHOW_ERRORS) return;
  const msg = String((err && (err.stack || err.message)) || err).split('\n').slice(0, 3).join(' · ');
  if (!errorBox) {
    errorBox = document.createElement('div');
    errorBox.style.cssText = 'position:fixed;left:12px;right:12px;bottom:12px;z-index:99;padding:10px 12px;'
      + 'background:rgba(60,0,8,.92);border:1px solid #ff4d5e;color:#ffd9dd;font:12px/1.4 monospace;'
      + 'white-space:pre-wrap;overflow-wrap:anywhere;max-height:30vh;overflow:auto;pointer-events:auto';
    document.body.appendChild(errorBox);
  }
  if (errorBox.childElementCount < 4) {
    const line = document.createElement('div');
    line.textContent = 'Error: ' + msg;
    errorBox.appendChild(line);
  }
}
window.addEventListener('error', (e) => reportError(e.error || e.message));
// Shader compile/link failures are only logged by three.js; surface them in the standalone build.
if (SHOW_ERRORS) {
  const origError = console.error.bind(console);
  console.error = (...args) => {
    origError(...args);
    const msg = args.map((a) => (a && a.message) || String(a)).join(' ');
    if (/THREE|shader|WebGL/i.test(msg)) reportError(msg.slice(0, 400));
  };
}
window.addEventListener('unhandledrejection', (e) => reportError(e.reason));

function showFatal(msg) {
  if (boot) {
    boot.classList.remove('hide');
    boot.innerHTML = `<div style="max-width:520px;padding:24px;text-align:center;font-family:system-ui;color:#fff">
      <h2 style="letter-spacing:.2em">CUTLINE</h2><p style="opacity:.8">${msg}</p></div>`;
  }
}

async function start() {
  performance.mark('cl:start');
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
  game.onDiagnostic = reportError;

  // If the browser drops the WebGL context (GPU reset / memory pressure), recover by reloading.
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    console.warn('[render] WebGL context lost');
    setTimeout(() => { if (canvas.__lost) location.reload(); }, 2500);
    canvas.__lost = true;
  });
  canvas.addEventListener('webglcontextrestored', () => { canvas.__lost = false; location.reload(); });
  // Persist progress (CrazyGames data module) when the player leaves or hides the tab.
  const flush = () => { try { progress.save(); } catch (_) { /* ignore */ } };
  window.addEventListener('pagehide', flush);
  document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
  window.__cutline = game; // handy for debugging in the console

  try {
    await game.init((p) => setProgress(0.1 + p * 0.6, p < 0.5 ? 'Building the grid' : 'Charging light trails'));
    await game.warmup((p) => setProgress(0.7 + p * 0.28, 'Warming up engines'));
  } catch (e) {
    reportError(e);
    showFatal('Your browser could not start WebGL. Please enable hardware acceleration or try another browser.');
    CG.loadingStop();
    return;
  }

  setProgress(1, 'Ready');
  // The loading screen stays up until the first race frames have really been drawn.
  const reveal = () => {
    game.startWatchdog();
    CG.loadingStop();
    boot.classList.add('hide');
    setTimeout(() => boot.remove(), 700);
    if (window.self === window.top) canvas.focus(); // focusing inside an embed is blocked; first click focuses
  };

  // Straight into gameplay - no title menu.
  try {
    game.startMatch(game.mapId);
  } catch (e) {
    reportError(e);
  }

  let frames = 0;
  let last = performance.now();
  const loop = (now) => {
    const dt = Math.max(0, (now - last) / 1000);
    last = now;
    if (++frames <= 3) performance.mark(`cl:frame${frames}`);
    if (frames === 2) reveal();
    try {
      game.update(dt);
    } catch (e) {
      if (!loop.errors) loop.errors = 0;
      if (loop.errors++ < 3) reportError(e);
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
}

start().catch(reportError);
