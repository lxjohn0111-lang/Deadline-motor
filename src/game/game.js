// Game orchestrator: world setup, match & round flow, scoring, events -> FX/audio/HUD, menus, SDK hooks.
import * as THREE from 'three';
import { Renderer, QUALITY, QUALITY_ORDER } from '../graphics/renderer.js';
import { Sky, Scenery, buildEnvironment } from '../graphics/environment.js';
import { PlanarReflection } from '../graphics/reflection.js';
import { FX } from '../graphics/fx.js';
import { Arena } from '../world/arena.js';
import { MAPS, THEMES, mapById } from '../world/maps.js';
import { Bike, PHYS } from '../entities/bike.js';
import { TRAIL_SHARED } from '../entities/trail.js';
import { Sim, ZONE } from './sim.js';
import { BotBrain } from './ai.js';
import { Pickups } from './pickups.js';
import { CameraRig } from './camera.js';
import { HUD } from '../ui/hud.js';
import { Menus } from '../ui/menus.js';
import { CG } from '../core/sdk.js';
import { PAINTS, BODIES, TRAILS, BOT_NAMES, BOT_PAINTS, POWERUPS, XP_RULES } from './catalog.js';
import { clamp, damp, rand, shuffle, pick, hexToCss, isTouchDevice } from '../core/utils.js';

const ROUNDS = 5;
const INTRO_TIME = 2.2;
const FIRST_INTRO_TIME = 2.8;
const ROUND_END_TIME = 3.8;

const paintById = (id) => PAINTS.find((p) => p.id === id) || PAINTS[0];
const trailStyleById = (id) => (TRAILS.find((t) => t.id === id) || TRAILS[0]).style;

export class Game {
  constructor({ canvas, uiRoot, input, audio, progress }) {
    this.canvas = canvas;
    this.uiRoot = uiRoot;
    this.input = input;
    this.audio = audio;
    this.progress = progress;
    this.state = 'loading';
    this.stateTime = 0;
    this.time = 0;
    this.timeScale = 1;
    this.slowmo = 0;
    this.bikes = [];
    this.player = null;
    this.round = 0;
    this.matchesPlayed = 0;
    this.playerName = 'YOU';
    this.fpsAvg = 60;
    this.perfSamples = [];
    this.jumpBuffer = 0;
    this.fastForward = false;
    this.spectateId = -1;
    this.qualityDirty = false;
  }

  // ---------------------------------------------------------------- setup
  async init(onProgress = () => {}) {
    const s = this.progress.data.settings;
    this.touch = isTouchDevice() || CG.device === 'mobile' || CG.device === 'tablet';
    this.renderer = new Renderer(this.canvas);
    const forced = new URLSearchParams(location.search).get('q');
    this.qualityName = QUALITY[forced] ? forced : s.quality === 'auto' ? (this.touch ? 'medium' : 'high') : s.quality;
    if (QUALITY[forced]) this.forcedQuality = true;
    this.quality = QUALITY[this.qualityName];
    this.renderer.setQuality(this.quality);
    performance.mark('cl:renderer');
    onProgress(0.15);

    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.1, 6000);
    this.rig = new CameraRig(this.camera);

    this.sky = new Sky();
    this.scene.add(this.sky.mesh);
    this.scenery = new Scenery(this.scene, this.touch);
    performance.mark('cl:environment');
    onProgress(0.3);

    this.moon = new THREE.DirectionalLight(0xffffff, 1);
    this.moon.castShadow = true;
    this.moon.shadow.bias = -0.0004;
    this.moon.shadow.normalBias = 0.03;
    const sc = this.moon.shadow.camera;
    sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.near = 1; sc.far = 600;
    this.scene.add(this.moon, this.moon.target);
    this.hemi = new THREE.HemisphereLight(0x5a6fb0, 0x22140f, 0.5);
    this.scene.add(this.hemi);

    this.reflection = new PlanarReflection(this.renderer.r, this.renderer.targetType);
    this.zoneUniforms = {
      uZoneCenter: { value: new THREE.Vector2() }, uZoneRadius: { value: 1000 }, uZoneActive: { value: 0 },
    };
    this._buildZoneWall();

    this.fx = new FX(this.scene, this.quality);
    this.hud = new HUD(this.uiRoot, this.input);
    this.hud.setTouchMode(this.touch);
    this.hud.onPause = () => this.togglePause();
    this.menus = new Menus(this.uiRoot, this);
    performance.mark('cl:fx-ui');
    onProgress(0.45);

    const name = await CG.getUsername();
    if (name) this.playerName = name.toUpperCase().slice(0, 12);

    window.addEventListener('resize', () => this.onResize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.isGameplayState() && this.playerControl) this.pause();
    });
    CG.onAdPause((p) => { this.adPaused = p; this.audio.setAdMuted(p); });
    CG.onMuteChange((m) => this.audio.setMuted(m));
    this.audio.setMuted(CG.muteAudio);
    this.applySettings(false);

    // First match starts immediately: straight into gameplay.
    const first = this.progress.data.sel.map !== 'rotation' && this.progress.isUnlocked(mapById(this.progress.data.sel.map))
      ? this.progress.data.sel.map : 'desk';
    this.loadMap(first);
    performance.mark('cl:map');
    onProgress(0.75);
    this.createRiders();
    this.ridersFresh = true;
    performance.mark('cl:riders');
    this.onResize();
    onProgress(1);
  }

  // Compiles every shader the game will need while the loading screen is still up, so the first
  // visible frame is ready instantly (otherwise the first frames stall on shader compilation).
  async warmup(onProgress = () => {}) {
    const nextFrame = () => new Promise((r) => requestAnimationFrame(() => r()));
    // Stage the opening shot so the warm-up renders what the player will actually see.
    const spawns = this.mapDef.spawns;
    this.bikes.forEach((b, i) => b.spawn(spawns[i % spawns.length], 0));
    this.rig.mode = 'chase';
    this.rig.snapBehind(this.player);
    this.rig.update(0, { bike: this.player });
    await nextFrame(); // let the loading screen paint before any heavy work
    // Effects that start hidden (explosions, pickups, shields, zone wall) would otherwise compile mid-race.
    const hidden = [];
    this.scene.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    try {
      await this.renderer.r.compileAsync(this.scene, this.camera);
    } catch (e) {
      console.warn('[warmup] compileAsync failed', e);
    }
    onProgress(0.6);
    // Draw once with everything visible (post-processing, shadow and reflection passes compile here),
    // then once more in the real state.
    this.renderFrame(0);
    onProgress(0.8);
    await nextFrame();
    for (const o of hidden) o.visible = false;
    this.renderFrame(0);
    performance.mark('cl:warmup');
    onProgress(1);
    await nextFrame();
  }

  _buildZoneWall() {
    const geo = new THREE.CylinderGeometry(1, 1, 60, 96, 1, true);
    geo.translate(0, 18, 0);
    this.zoneWall = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(1, 0.08, 0.06) } },
      vertexShader: /* glsl */`varying vec2 vUv; varying vec3 vW; void main(){ vUv = uv; vec4 w = modelMatrix*vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }`,
      fragmentShader: /* glsl */`uniform float uTime; uniform vec3 uColor; varying vec2 vUv; varying vec3 vW;
        void main(){
          float y = vW.y;
          float base = smoothstep(18.0, -4.0, y) * 0.55 + 0.05;
          float bands = smoothstep(0.42, 0.5, abs(fract(y * 0.35 - uTime * 0.8) - 0.5)) * 0.35;
          float hex = step(0.94, fract(vUv.x * 160.0)) * 0.25 + step(0.92, fract(y * 1.2 + uTime)) * 0.15;
          float bottom = exp(-max(y + 1.0, 0.0) * 0.8) * 1.5;
          float a = (base + bands + hex) * smoothstep(40.0, 10.0, y) + bottom;
          gl_FragColor = vec4(uColor * a * 1.6, 1.0);
        }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
    }));
    this.zoneWall.visible = false;
    this.zoneWall.renderOrder = 8;
    this.zoneWall.frustumCulled = false;
    this.scene.add(this.zoneWall);
  }

  onResize() {
    this.renderer.resize();
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.reflection.setSize(this.renderer.width * this.renderer.pixelRatio, this.renderer.height * this.renderer.pixelRatio);
    this.fx.setViewport(this.renderer.height * this.renderer.pixelRatio, this.camera.fov);
  }

  applySettings(save = true) {
    const s = this.progress.data.settings;
    this.audio.setVolumes({ master: s.master, music: s.music, sfx: s.sfx });
    this.rig.shakeEnabled = s.shake;
    if (s.quality !== 'auto' && s.quality !== this.qualityName) this.setQualityLevel(s.quality);
    if (save) this.progress.save();
  }

  setQualityLevel(name) {
    if (!QUALITY[name]) return;
    this.qualityName = name;
    this.quality = QUALITY[name];
    this.renderer.setQuality(this.quality);
    this.reflection.scale = this.quality.reflScale || 0.5;
    this.reflection.enabled = this.quality.reflections && this.arenaReflective;
    this.moon.castShadow = this.quality.shadows;
    this.moon.shadow.mapSize.set(this.quality.shadowSize, this.quality.shadowSize);
    if (this.moon.shadow.map) { this.moon.shadow.map.dispose(); this.moon.shadow.map = null; }
    this.scene.traverse((o) => { if (o.material && !Array.isArray(o.material)) o.material.needsUpdate = true; });
    this.qualityDirty = true; // arena + riders rebuilt next match for reflections/lights
    this.onResize();
  }

  // ---------------------------------------------------------------- world
  loadMap(id) {
    const def = mapById(id);
    if (this.arena) {
      this.arena.dispose();
      this.pickups.dispose();
    }
    this.mapDef = def;
    const theme = THEMES[def.theme];
    this.theme = theme;
    this.arena = new Arena(def, {
      renderer: this.renderer.r, scene: this.scene, reflection: this.reflection, zoneUniforms: this.zoneUniforms, quality: this.quality,
    });
    this.scene.add(this.arena.build());
    this.arenaReflective = this.quality.reflections;
    this.reflection.hidden = this.arena.reflectiveMeshes;
    this.reflection.scale = this.quality.reflScale || 0.5;
    this.reflection.enabled = this.quality.reflections;
    this.fx.groundAt = (x, z, y) => this.arena.groundAt(x, z, y);
    this.pickups = new Pickups(this.scene, this.arena);

    // Theme: sky, fog, lights, environment
    this.sky.applyTheme(theme);
    this.scenery.apply(theme, this.arena);
    this.renderer.setBloom(theme.post?.bloom ?? 0.5);
    this.scene.fog = new THREE.FogExp2(theme.fog.color, theme.fog.density);
    this.scene.background = new THREE.Color(theme.fog.color);
    if (this.envMap) this.envMap.dispose();
    this.envMap = buildEnvironment(this.renderer.r, theme);
    this.scene.environment = this.envMap;
    this.scene.environmentIntensity = theme.envI ?? 0.75;
    this.moon.color.set(theme.light.moon);
    this.moon.intensity = theme.light.moonI;
    this.moonDir = new THREE.Vector3(...theme.sky.moon).normalize();
    this.moon.castShadow = this.quality.shadows;
    this.moon.shadow.mapSize.set(this.quality.shadowSize, this.quality.shadowSize);
    this.hemi.color.set(theme.light.hemiSky);
    this.hemi.groundColor.set(theme.light.hemiGround);
    this.hemi.intensity = theme.light.hemiI;
    this.renderer.r.toneMappingExposure = theme.light.exposure;
    this.zoneUniforms.uZoneActive.value = 0;
    this.zoneWall.visible = false;
    this.hud.buildMinimap(this.arena);
    this.mapId = id;
    if (this.bikes.length) {
      this.sim = new Sim(this.arena, this.bikes, this.pickups);
    }
  }

  createRiders() {
    this.fx.clearDebris();
    for (const b of this.bikes) b.dispose();
    this.bikes = [];
    const sel = this.progress.data.sel;
    const playerPaint = paintById(sel.paint);
    const q = { ...this.quality };
    const player = new Bike({
      id: 0, name: this.playerName, paint: playerPaint, style: sel.body, trailStyle: trailStyleById(sel.trail),
      isPlayer: true, scene: this.scene, quality: q,
    });
    this.bikes.push(player);
    this.player = player;
    const nBots = clamp(this.progress.data.settings.bots | 0, 2, 5);
    const names = shuffle([...BOT_NAMES]).filter((n) => n !== this.playerName);
    const paints = shuffle(BOT_PAINTS.filter((p) => p !== playerPaint.id && !(playerPaint.id === 'solar' && p === 'aurum')));
    for (let i = 0; i < nBots; i++) {
      const bike = new Bike({
        id: i + 1, name: names[i], paint: paintById(paints[i % paints.length]), style: pick(BODIES).id,
        trailStyle: Math.random() < 0.3 ? 0 : pick(TRAILS).style, isPlayer: false, scene: this.scene, quality: q,
      });
      this.bikes.push(bike);
    }
    this.sim = new Sim(this.arena, this.bikes, this.pickups);
    this.hud.setRiders(this.bikes, 0);
    this.hud.setAccent(playerPaint.trail);
  }

  botSkill() {
    const s = this.progress.data.settings.difficulty;
    if (s === 'easy') return 0.22;
    if (s === 'normal') return 0.45;
    if (s === 'hard') return 0.78;
    const lvl = this.progress.data.level;
    return clamp(0.22 + this.progress.data.skill * 0.4 + Math.min(lvl, 20) * 0.005, 0.2, 0.8);
  }

  setBikeVisible(b, v) {
    b.model.lean.visible = v;
    if (!v) b.model.shield.visible = false;
    if (b.model.light) b.model.light.intensity = v ? 9 : 0;
  }

  // ---------------------------------------------------------------- match flow
  startMatch(mapId) {
    this.menus.close();
    CG.clearBanners();
    const reload = mapId !== this.mapId || this.qualityDirty;
    if (reload) this.loadMap(mapId);
    if (reload || !this.ridersFresh) this.createRiders(); // riders built during boot are reused
    this.ridersFresh = false;
    this.qualityDirty = false;
    this.round = 0;
    this.matchStats = { firstBlood: false };
    for (const b of this.bikes) b.match = { score: 0, kills: 0, deaths: 0, roundsWon: 0, nearMisses: 0, hops: 0, powerups: 0, bestMulti: 0 };
    this.hud.show(true);
    this.hud.setRiders(this.bikes, 0);
    this.audio.music?.setIntensity(1);
    this.startRound(1);
    CG.gameplayStart();
  }

  startRound(n) {
    this.round = n;
    this.sim.resetRound();
    this.pickups.reset();
    this.fx.clearDebris();
    this.zoneWall.visible = false;
    this.zoneUniforms.uZoneActive.value = 0;
    const spawns = shuffle([...this.mapDef.spawns]);
    const skill = this.botSkill();
    this.bikes.forEach((b, i) => {
      b.spawn(spawns[i % spawns.length], 0);
      this.setBikeVisible(b, true);
      b.trail.reset();
      if (!b.isPlayer) b.brain = new BotBrain(b, skill * rand(0.9, 1.08));
    });
    this.playerControl = this.input.hasInteracted && this.state !== 'menu';
    // Rookie save: up to level 6 the first trail hit of each round is forgiven.
    this.player.rookieSaves = this.progress.data.level <= 6 ? 1 : 0;
    this.player.brain = this.playerControl ? null : new BotBrain(this.player, 0.8, { aggression: 0.5, pickupLove: 0.9 });
    this.fastForward = false;
    this.spectateId = -1;
    this.hud.spectate(null);
    this.slowmo = 0;
    this.timeScale = 1;
    this.setState('intro');
    this.rig.mode = 'intro';
    this.rig.snapBehind(this.player);
    const first = n === 1 && this.matchesPlayed === 0;
    this.introTime = first ? FIRST_INTRO_TIME : INTRO_TIME;
    this.hud.setRound(n, ROUNDS);
    this.hud.announce(n === ROUNDS ? 'FINAL ROUND' : `ROUND ${n}`, { sub: this.mapDef.name, duration: this.introTime * 1000 - 300 });
    this.audio.announce();
    this.countdownStep = 4;
    this.hud.hint('');
    this.hud.showAutopilot(!this.playerControl);
  }

  setState(s) { this.state = s; this.stateTime = 0; }

  isGameplayState() { return ['intro', 'countdown', 'racing', 'roundEnd'].includes(this.state); }

  endRound() {
    const alive = this.sim.aliveBikes();
    const winner = alive.length === 1 ? alive[0] : null;
    this.setState('roundEnd');
    this.roundWinner = winner;
    if (winner) {
      winner.match.score += XP_RULES.roundWin;
      winner.match.roundsWon++;
      if (winner === this.player) {
        this.hud.announce('ROUND WON', { sub: `+${XP_RULES.roundWin} · LAST RIDER STANDING`, duration: 2600 });
        this.hud.medal('★', 'LAST RIDER', `+${XP_RULES.roundWin}`);
        this.audio.roundWin();
        this.trackChallenge('rounds');
      } else {
        this.hud.announce(`${winner.name} WINS`, { sub: `ROUND ${this.round} COMPLETE`, duration: 2600 });
      }
      this.spectateId = winner.id;
    } else {
      this.hud.announce('NO SURVIVORS', { sub: `ROUND ${this.round} · DRAW`, duration: 2600, red: true });
    }
    this.hud.updateRiders(this.bikes);
  }

  endMatch(early = false) {
    const prog = this.progress;
    const d = prog.data;
    const player = this.player;
    const standings = [...this.bikes].sort((a, b) => b.match.score - a.match.score || b.match.kills - a.match.kills);
    const place = standings.indexOf(player);
    const startLevel = d.level, startXp = d.xp;
    const xpLines = [];
    if (player.match.score > 0) xpLines.push(['Match score', player.match.score]);
    const placeBonus = early ? 0 : [XP_RULES.matchWin, XP_RULES.matchPodium, 75][place] || 0;
    if (placeBonus) xpLines.push([place === 0 ? 'Victory' : 'Podium finish', placeBonus]);
    xpLines.push(['Participation', XP_RULES.participation]);
    if (!early) {
      if (place === 0) d.winStreak++; else d.winStreak = 0;
      if (d.winStreak > 1) xpLines.push([`Win streak ×${d.winStreak}`, Math.min(300, d.winStreak * 60)]);
    }
    // stats
    const st = d.stats;
    st.matches++;
    if (place === 0 && !early) st.wins++;
    st.kills += player.match.kills;
    st.roundsWon += player.match.roundsWon;
    st.nearMisses += player.match.nearMisses;
    st.hops += player.match.hops;
    st.powerups += player.match.powerups;
    st.bestStreak = Math.max(st.bestStreak, d.winStreak);
    if (!early) {
      this.trackChallenge('matches');
      if (place <= 1) this.trackChallenge('podium');
    }
    // daily challenges completed this match
    for (const c of this.completedChallenges || []) xpLines.push([`Challenge: ${c.text}`, c.xp]);
    this.completedChallenges = [];
    // adaptive difficulty
    const n = this.bikes.length;
    d.skill = clamp(d.skill + (place === 0 ? 0.07 : place === n - 1 ? -0.06 : place === 1 ? 0.02 : -0.02), 0, 1);
    const xpTotal = xpLines.reduce((s, l) => s + l[1], 0);
    const res = prog.addXp(xpTotal);
    prog.save();
    this.matchesPlayed++;
    this.lastXp = xpTotal;
    CG.gameplayStop();
    if (place === 0 && !early) CG.happytime();

    this.hud.show(false);
    this.hud.clearAnnounce();
    this.audio.silenceEngines();
    this.audio.music?.setIntensity(0);
    this.enterAttract();
    this.menus.results({
      place, standings, player, xpLines, xpTotal, startLevel, startXp,
      levels: res.levels, unlocks: res.unlocks, mapName: this.mapDef.name, canDouble: CG.ready && CG.adsEnabled,
    });
  }

  enterAttract() {
    this.setState('menu');
    this.player.brain = new BotBrain(this.player, 0.75);
    this.playerControl = false;
    this.rig.mode = 'orbit';
    this.attractRestart = 0;
  }

  async nextMatch() {
    this.menus.close();
    this.exitGarage(true);
    if (this.matchesPlayed > 0) {
      this.audio.silenceEngines();
      if (CG.adsEnabled) await CG.requestAd('midgame');
    }
    this.startMatch(this.pickNextMap());
  }

  pickNextMap() {
    const sel = this.progress.data.sel.map;
    if (sel !== 'rotation') {
      const m = mapById(sel);
      if (this.progress.isUnlocked(m)) return m.id;
    }
    const pool = MAPS.filter((m) => this.progress.isUnlocked(m) && m.id !== this.mapId);
    return pool.length ? pick(pool).id : this.mapId;
  }

  restartMatch() { this.menus.close(); this.startMatch(this.mapId); }
  quitMatch() { this.menus.close(); this.endMatch(true); }

  async watchDoubleXp() {
    const ok = await CG.requestAd('rewarded');
    if (ok && this.lastXp) {
      const res = this.progress.addXp(this.lastXp);
      this.progress.save();
      if (res.levels.length) setTimeout(() => this.menus.levelUp(res.levels, res.unlocks), 1200);
    }
    return ok;
  }

  showBanner(id) {
    if (!CG.ready || !CG.adsEnabled) return;
    const elb = document.getElementById(id);
    if (elb) { elb.classList.add('on'); CG.showBanner(id); }
  }

  celebrate() { CG.happytime(); }

  // ---------------------------------------------------------------- pause
  togglePause() {
    if (this.state === 'paused') this.resume();
    else if (this.isGameplayState()) this.pause();
  }

  pause() {
    if (this.state === 'paused' || !this.isGameplayState()) return;
    this.prevState = this.state;
    this.prevStateTime = this.stateTime;
    this.state = 'paused';
    this.menus.pause();
    this.audio.silenceEngines();
    this.audio.music?.setMuffled(true);
    CG.gameplayStop();
  }

  resume() {
    if (this.state !== 'paused') return;
    this.menus.close();
    this.state = this.prevState;
    this.stateTime = this.prevStateTime;
    this.audio.music?.setMuffled(false);
    CG.gameplayStart();
  }

  // ---------------------------------------------------------------- garage
  enterGarage() {
    if (this.state === 'garage') return;
    this.garagePrev = this.state;
    this.setState('garage');
    const c = { x: 0, y: this.arena.groundAt(0, 0, 100) ?? 0, z: 0 };
    // find a flat open spot (some arenas have a hole in the middle)
    if (this.arena.groundAt(0, 0, 20) === null || this.arena.solidAt(0, 0, c.y)) {
      const sp = this.mapDef.spawns[0];
      c.x = sp.x; c.z = sp.z; c.y = this.arena.groundAt(sp.x, sp.z, 20) ?? 0;
    }
    this.garageCenter = c;
    for (const b of this.bikes) {
      b.trail.reset();
      this.setBikeVisible(b, b === this.player);
    }
    const p = this.player;
    p.alive = true;
    p.x = c.x; p.y = c.y; p.z = c.z; p.h = 0.6; p.speed = 0; p.lean = 0; p.pitch = 0; p.grounded = true;
    p.phase = 0; p.shield = 0;
    this.fx.clearDebris();
    this.rig.mode = 'garage';
    this.audio.silenceEngines();
  }

  exitGarage(silent = false) {
    if (this.state !== 'garage') return;
    for (const b of this.bikes) this.setBikeVisible(b, true);
    this.enterAttract();
    this.attractRestart = 0.01;
    if (!silent) this.rig.mode = 'orbit';
  }

  applyCustomization() {
    const sel = this.progress.data.sel;
    const old = this.player;
    const q = { ...this.quality };
    const nb = new Bike({
      id: 0, name: this.playerName, paint: paintById(sel.paint), style: sel.body, trailStyle: trailStyleById(sel.trail),
      isPlayer: true, scene: this.scene, quality: q,
    });
    nb.match = old.match;
    Object.assign(nb, { x: old.x, y: old.y, z: old.z, h: old.h, alive: true });
    old.dispose();
    this.bikes[0] = nb;
    this.player = nb;
    this.sim = new Sim(this.arena, this.bikes, this.pickups);
    this.hud.setRiders(this.bikes, 0);
    this.hud.setAccent(nb.paint.trail);
    // keep the other rider colors distinct from the new paint
    for (const b of this.bikes) if (b !== nb && b.paint.id === nb.paint.id) b.setPaint(paintById(pick(BOT_PAINTS.filter((p) => p !== nb.paint.id))));
    this.audio.pickup('shield');
  }

  // ---------------------------------------------------------------- challenges
  trackChallenge(id, n = 1) {
    const done = this.progress.track(id, n);
    if (done.length) {
      this.completedChallenges = this.completedChallenges || [];
      for (const c of done) {
        this.completedChallenges.push(c);
        this.hud.medal('✓', 'CHALLENGE COMPLETE', c.text);
        this.audio.medal();
      }
    }
  }

  // ---------------------------------------------------------------- events
  processEvents() {
    const ev = this.sim.events;
    if (!ev.length) return;
    const menu = this.state === 'menu';
    const P = this.player;
    for (const e of ev) {
      switch (e.type) {
        case 'death': this.onDeath(e, menu); break;
        case 'nearMiss':
          if (e.bike === P && !menu && this.playerControl) {
            P.match.score += XP_RULES.nearMiss;
            P.match.nearMisses++;
            this.hud.popup('NEAR MISS', `+${XP_RULES.nearMiss}`);
            this.audio.nearMiss(e.x, e.z);
            this.rig.addTrauma(0.12);
            this.trackChallenge('near');
            this.nearChain = (this.time - (this.lastNearT || -9) < 2.6) ? (this.nearChain || 1) + 1 : 1;
            this.lastNearT = this.time;
            if (this.nearChain === 3) { this.hud.medal('≈', 'THREAD THE NEEDLE', '3 near misses'); P.match.score += XP_RULES.medal; this.audio.medal(); }
          }
          break;
        case 'grind':
          if (this.isNearCamera(e.x, e.z, 70)) this.fx.grindSparks(e.x, e.y, e.z, e.bike.color, Math.sin(e.bike.h) * e.bike.speed, Math.cos(e.bike.h) * e.bike.speed);
          break;
        case 'hop':
          if (e.bike === P && !menu && this.playerControl) {
            P.match.score += XP_RULES.hop;
            P.match.hops++;
            this.hud.popup('TRAIL HOP', `+${XP_RULES.hop}`);
            this.audio.hop();
            this.trackChallenge('hops');
            if (this.clutchUntil && this.time < this.clutchUntil) {
              this.clutchUntil = 0;
              this.medal('⚡', 'CLUTCH HOP', 'Jumped a trail at the last second');
              this.slowmo = Math.max(this.slowmo, 0.4);
              this.slowmoScale = 0.35;
            }
          }
          break;
        case 'jump':
          if (e.bike === P) this.audio.jump();
          if (this.isNearCamera(e.bike.x, e.bike.z, 60)) this.fx.sparkBurst(e.bike.x, e.bike.y + 0.1, e.bike.z, e.bike.color, 14, 5);
          break;
        case 'land':
          if (this.isNearCamera(e.bike.x, e.bike.z, 70)) this.fx.landingDust(e.bike.x, e.bike.y, e.bike.z, e.bike.color, e.impact);
          if (e.bike === P) {
            this.audio.land(e.impact);
            this.rig.addTrauma(Math.min(0.35, e.impact * 0.02));
            const air = this.time - (this.airStartT ?? this.time);
            if (!menu && this.playerControl && this.airStartT !== null && this.airStartT !== undefined) {
              if (air > 1.9) { this.medal('✈', 'HUGE AIR', `${air.toFixed(1)}s in the air`); this.trackChallenge('hops'); }
              else if (air > 1.05) this.medal('⤴', 'BIG AIR', `${air.toFixed(1)}s in the air`);
            }
            this.airStartT = null;
          }
          break;
        case 'launch':
          if (e.bike === P) {
            this.audio.jump();
            if (e.source === 'pad') this.audio.boost();
            this.airStartT = this.time;
            // epic moment: brief slow motion right after a big takeoff
            if (e.vy > 7.5 && !menu && this.playerControl && this.slowmo <= 0) { this.slowmo = 0.75; this.slowmoScale = 0.42; }
            this.rig.addTrauma(0.15);
          }
          if (this.isNearCamera(e.bike.x, e.bike.z, 70)) {
            this.fx.sparkBurst(e.bike.x, e.bike.y + 0.1, e.bike.z, e.bike.color, 24, 7);
            if (e.source === 'pad') this.fx.ring(e.bike.x, e.bike.y + 0.08, e.bike.z, new THREE.Color(1, 0.6, 0.2), 0.5, 1, 8);
          }
          break;
        case 'pad':
          if (e.bike === P) { this.audio.boost(); this.rig.addTrauma(0.1); if (!menu) this.hud.popup('BOOST PAD', '»'); }
          if (this.isNearCamera(e.x, e.z, 60)) this.fx.ring(e.x, e.y + 0.08, e.z, new THREE.Color(0.2, 1, 0.8), 0.4, 1, 6);
          break;
        case 'rookieSave':
          this.fx.sparkBurst(e.x, e.y + 0.8, e.z, new THREE.Color(0.4, 1, 0.9), 40, 10);
          if (e.bike === P && !menu) {
            this.hud.announce('SAVED!', { sub: 'ROOKIE SHIELD · NEXT HIT COUNTS', duration: 1500 });
            this.audio.shieldBreak();
            this.slowmo = Math.max(this.slowmo, 0.5);
            this.slowmoScale = 0.35;
          }
          break;
        case 'bumper':
          this.arena.flashBumper(e.x, e.z);
          if (this.isNearCamera(e.x, e.z, 80)) {
            this.fx.sparkBurst(e.x, e.y + 1, e.z, new THREE.Color(1, 0.4, 0.9), 26, 10);
            this.fx.ring(e.x, e.y + 0.1, e.z, new THREE.Color(1, 0.3, 0.9), 0.35, 1, 9);
            this.audio.bumper(e.x, e.z);
          }
          if (e.bike === P) {
            this.rig.addTrauma(0.3);
            if (!menu) { P.match.score += 10; this.hud.popup('BUMPER', '+10'); }
          }
          break;
        case 'wall':
          if (this.isNearCamera(e.x, e.z, 70)) {
            this.fx.sparkBurst(e.x, e.y + 0.6, e.z, new THREE.Color(1, 0.75, 0.4), 10 + e.impact * 30, 6 + e.impact * 8);
            this.audio.bump(e.x, e.z);
          }
          if (e.bike === P) this.rig.addTrauma(0.12 + e.impact * 0.3);
          break;
        case 'recover':
          this.fx.flash(e.x, e.y + 1, e.z, 10, 0.4, e.bike.color);
          this.fx.ring(e.x, e.y + 0.1, e.z, e.bike.color, 0.6, 1, 9);
          if (e.bike === P && !menu) {
            this.hud.announce(this.mapDef.recoverText || 'RESCUED', { sub: 'NEXT FALL COUNTS', duration: 1600 });
            this.audio.shieldBreak();
            this.rig.snapBehind(P);
            this.airStartT = null;
          }
          break;
        case 'boost':
          if (e.bike === P) this.audio.boost();
          break;
        case 'pickup': {
          const def = POWERUPS[e.kind];
          const c = new THREE.Color(def.color);
          this.fx.pickupBurst(e.x, e.y, e.z, c);
          if (e.bike === P && !menu) {
            this.audio.pickup(e.kind);
            this.hud.popup(def.name, def.glyph);
            this.hud.feed(`<span style="color:${hexToCss(def.color)}">${def.glyph} ${def.name}</span><span class="ic">${def.desc.toUpperCase()}</span>`, hexToCss(def.color));
            this.trackChallenge('powerups');
            if (e.kind === 'phase') this.audio.phase();
          } else if (!menu && this.isNearCamera(e.x, e.z, 50)) this.audio.pickup(e.kind);
          break;
        }
        case 'emp': {
          const c = new THREE.Color(POWERUPS.pulse.color);
          this.fx.empWave(e.x, e.y, e.z, c, e.radius);
          for (const o of this.bikes) if (o !== e.bike && o.trail.count > 1) o.trail.flash();
          const sp = this.audio.spatial(e.x, e.z, 40);
          if (sp.gain > 0.2) this.audio.emp();
          if (e.bike === P && e.cut > 0 && !menu) this.hud.popup('TRAILS SHATTERED', '✸');
          if (e.bike !== P && Math.hypot(P.x - e.x, P.z - e.z) < e.radius && P.alive) this.rig.addTrauma(0.35);
          break;
        }
        case 'shieldBreak':
          this.fx.sparkBurst(e.x, e.y + 0.8, e.z, new THREE.Color(0.9, 0.95, 1), 50, 14);
          this.fx.flash(e.x, e.y + 1, e.z, 8, 0.3, new THREE.Color(0.8, 0.9, 1));
          if (e.bike === P) { this.audio.shieldBreak(); this.hud.popup('SHIELD SAVED YOU', '⬡'); this.rig.addTrauma(0.4); this.hud.flash(0.4); }
          break;
        case 'phaseThrough':
          if (e.bike === P) this.hud.popup('PHASED', '◈');
          break;
        case 'bump':
          if (this.isNearCamera(e.x, e.z, 60)) {
            this.fx.sparkBurst(e.x, e.y + 0.6, e.z, new THREE.Color(1, 0.8, 0.5), 18, 8);
            this.audio.bump(e.x, e.z);
          }
          if ((e.a === P || e.b === P)) this.rig.addTrauma(0.25);
          break;
        case 'zoneWarn':
          if (!menu) {
            this.hud.announce('ARENA COLLAPSE', { sub: 'IN 5 SECONDS · HEAD TO THE CENTER', red: true, duration: 2600 });
            this.audio.zoneAlarm();
            this.audio.music?.setIntensity(2);
          }
          this.zoneWall.visible = true;
          break;
        case 'zoneStart':
          this.zoneUniforms.uZoneActive.value = 1;
          this.zoneWall.visible = true;
          break;
        default: break;
      }
    }
    ev.length = 0;
  }

  onDeath(e, menu) {
    const v = e.bike;
    (this.deathLog || (this.deathLog = [])).push(`${v.name}:${e.cause}${e.killer >= 0 ? '<' + e.killer : ''}@${this.sim.time.toFixed(1)} y=${v.y.toFixed(1)} g=${v.grounded}`);
    if (this.deathLog.length > 60) this.deathLog.shift();
    const P = this.player;
    const killer = e.killer >= 0 ? this.bikes.find((b) => b.id === e.killer) : null;
    // visuals
    this.fx.explosion(e.x, v.y, e.z, v.color, v === P ? 1.25 : 1);
    this.spawnDebris(v, e);
    this.setBikeVisible(v, false);
    v.trail.dissolving = true;
    this.fx.dissolveTrail(v.trail.sample(2.2), v.color);
    this.audio.explosion(e.x, e.z, v === P ? 1.2 : 1);
    const dist = Math.hypot(this.camera.position.x - e.x, this.camera.position.z - e.z);
    this.rig.addTrauma(clamp(1.0 - dist / 90, 0, 0.8));
    if (menu) return;

    v.match.deaths++;
    const causeText = {
      trail: 'CUT', self: 'OWN TRAIL', fall: 'FELL', wall: 'WALL', pylon: 'PYLON', zone: 'COLLAPSE',
    }[e.cause] || 'CRASH';
    // scoring
    if (killer && killer !== v) {
      killer.match.score += XP_RULES.kill;
      killer.match.kills++;
      killer.round.kills++;
      const now = this.sim.time;
      killer.round.multi = now - killer.round.multiTimer < 4 ? killer.round.multi + 1 : 1;
      killer.round.multiTimer = now;
      this.hud.feed(`<span style="color:${hexToCss(killer.paint.trail)}">${killer.name}</span><span class="ic">${causeText === 'CUT' ? '⟶ CUT ⟶' : `⟶ ${causeText} ⟶`}</span><span style="color:${hexToCss(v.paint.trail)}">${v.name}</span>`, hexToCss(killer.paint.trail));
    } else {
      this.hud.feed(`<span style="color:${hexToCss(v.paint.trail)}">${v.name}</span><span class="ic">${causeText}</span>`, hexToCss(v.paint.trail));
    }
    for (const o of this.bikes) {
      if (o.alive && o !== v) o.match.score += XP_RULES.outlive;
    }

    if (killer === P && this.playerControl) {
      this.audio.killConfirm();
      this.hud.popup('ELIMINATION', `+${XP_RULES.kill}`);
      this.hud.flash(0.25);
      this.trackChallenge('kills');
      if (!P.grounded || P.boosting) this.trackChallenge('aircuts');
      this.slowmo = Math.max(this.slowmo, 0.55);
      const m = P.round.multi;
      if (!this.matchStats.firstBlood) { this.matchStats.firstBlood = true; this.medal('1', 'FIRST CUT', 'First elimination of the match'); }
      if (m === 2) this.medal('×2', 'DOUBLE CUT', 'Two in a row');
      else if (m === 3) this.medal('×3', 'TRIPLE CUT', 'Unstoppable');
      else if (m >= 4) this.medal('×4', 'GRID WIPE', 'Total domination');
      if (!P.grounded) this.medal('⤒', 'AIR CUT', 'Eliminated while airborne');
      if (P.lastKiller === v.id) this.medal('↺', 'PAYBACK', `Revenge on ${v.name}`);
      if (e.cause !== 'trail') this.medal('⇲', 'FORCED OUT', `Pushed ${v.name} to the ${causeText.toLowerCase()}`);
    } else if (!this.matchStats.firstBlood && killer) {
      this.matchStats.firstBlood = true;
    }

    if (v === P) {
      this.audio.eliminated();
      this.audio.silenceEngines();
      this.hud.announce('ELIMINATED', { sub: killer && killer !== P ? `CUT BY ${killer.name}` : causeText, red: true, duration: 2200 });
      this.hud.flash(0.7);
      this.slowmo = Math.max(this.slowmo, 1.1);
      this.killcam = { point: new THREE.Vector3(e.x, v.y, e.z), t: 0 };
      this.spectateId = killer && killer.alive ? killer.id : -1;
      if (!this.playerControl) this.playerControl = false;
    } else if (this.player.alive && this.playerControl) {
      // opponent eliminated while we live
      this.hud.popup('OUTLIVED', `+${XP_RULES.outlive}`);
    }

    // last kill of the round -> dramatic slow motion
    const alive = this.sim.aliveBikes();
    if (alive.length <= 1 && this.state === 'racing') {
      this.slowmo = Math.max(this.slowmo, 1.3);
      this.killcam = this.killcam && v === P ? this.killcam : { point: new THREE.Vector3(e.x, v.y, e.z), t: 0 };
      this.endRound();
    }
    this.hud.updateRiders(this.bikes);
  }

  medal(icon, title, sub) {
    this.player.match.score += XP_RULES.medal;
    this.hud.medal(icon, title, `${sub} · +${XP_RULES.medal}`);
    this.audio.medal();
  }

  spawnDebris(b, e) {
    const m = b.model;
    const body = new THREE.Group();
    for (const mesh of m.meshes) body.add(mesh.clone());
    body.rotation.set(m.lean.rotation.x, b.h, m.lean.rotation.z, 'YXZ');
    const vx = e.vx * 0.35, vz = e.vz * 0.35;
    this.fx.addDebris(body, e.x, b.y + 0.2, e.z, vx + rand(-3, 3), rand(6, 11), vz + rand(-3, 3));
    for (const w of [m.frontWheel, m.rearWheel]) {
      const c = w.clone();
      const side = rand(-1, 1) * 6;
      this.fx.addDebris(c, e.x, b.y + 0.5, e.z, e.vx * 0.55 + Math.cos(b.h) * side, rand(4, 9), e.vz * 0.55 - Math.sin(b.h) * side);
    }
  }

  isNearCamera(x, z, r) {
    const c = this.camera.position;
    return (x - c.x) ** 2 + (z - c.z) ** 2 < r * r;
  }

  // ---------------------------------------------------------------- per-frame
  update(rawDt) {
    const dt = Math.min(rawDt, 1 / 20);
    this.time += dt;
    const inp = this.input;
    inp.pollGamepad();

    if (inp.pausePressed()) this.togglePause();

    // fps tracking + auto quality
    this.fpsAvg = this.fpsAvg * 0.95 + (1 / Math.max(rawDt, 1e-4)) * 0.05;
    this.autoQuality(rawDt);

    if (this.state === 'paused' || this.adPaused) {
      this.renderFrame(0);
      inp.endFrame();
      return;
    }

    // slow motion
    if (this.slowmo > 0) this.slowmo = Math.max(0, this.slowmo - dt);
    const targetScale = this.slowmo > 0 ? (this.slowmoScale || 0.28) : 1;
    if (this.slowmo <= 0) this.slowmoScale = 0.28;
    this.timeScale = damp(this.timeScale, targetScale, this.slowmo > 0 ? 14 : 3, dt);
    let sdt = dt * this.timeScale;
    if (this.fastForward && !this.player.alive && this.state === 'racing') sdt *= 3;
    this.stateTime += dt;

    switch (this.state) {
      case 'intro': this.updateIntro(dt); break;
      case 'countdown': this.updateCountdown(dt); break;
      case 'racing': this.updateRacing(dt); break;
      case 'roundEnd': this.updateRoundEnd(dt); break;
      case 'menu': this.updateMenu(dt); break;
      default: break;
    }

    if (this.state !== 'garage') this.stepSim(sdt);
    this.renderFrame(sdt);
    inp.endFrame();
  }

  stepSim(sdt) {
    if (!this.sim || sdt <= 0) return;
    // Player input
    const P = this.player;
    if (this.playerControl && P.alive && this.state !== 'menu') {
      const d = this.input.driving();
      P.input.steer = d.steer;
      P.input.analog = d.analog;
      P.input.boost = d.boost;
      P.input.brake = d.brake;
      if (d.jump) this.jumpBuffer = 0.18;
      this.lookBack = d.lookBack;
    } else this.lookBack = false;
    this.jumpBuffer = Math.max(0, this.jumpBuffer - sdt);

    const steps = Math.max(1, Math.ceil(sdt / (1 / 120)));
    const h = sdt / steps;
    for (let i = 0; i < steps; i++) {
      if (this.playerControl && this.jumpBuffer > 0 && P.grounded && P.jumpCd <= 0 && this.sim.racing) P.input.jump = true;
      this.sim.step(h);
      if (P.jumped) this.jumpBuffer = 0;
      this.processEvents();
      if (this.state !== 'racing' && this.state !== 'roundEnd' && this.state !== 'menu') {
        // countdown/intro: keep sim racing flag off
      }
    }
  }

  updateIntro(dt) {
    this.rig.mode = 'intro';
    if (this.stateTime >= this.introTime) {
      this.setState('countdown');
      this.countdownStep = 3;
      this.hud.announce('3', { count: true, duration: 800 });
      this.audio.beep(false);
      this.rig.mode = 'chase';
    }
  }

  updateCountdown() {
    this.rig.mode = 'chase';
    const step = 3 - Math.floor(this.stateTime);
    if (step !== this.countdownStep && step >= 1) {
      this.countdownStep = step;
      this.hud.announce(String(step), { count: true, duration: 800 });
      this.audio.beep(false);
    }
    // engines rev with throttle during countdown
    if (this.playerControl) this.player.input.boost = this.input.driving().boost;
    if (this.stateTime >= 3) {
      this.setState('racing');
      this.sim.racing = true;
      this.hud.announce('GO', { count: true, duration: 700 });
      this.audio.beep(true);
      for (const b of this.bikes) { b.speed = PHYS.base * 0.75; b.invuln = 3; }
      if (this.round === 1 && !this.progress.data.tutorialDone) this.tutorialT = 0;
    }
  }

  updateRacing(dt) {
    const P = this.player;
    // Autopilot until the player touches the controls
    if (!this.playerControl && this.input.anySteerActivity()) {
      this.playerControl = true;
      P.brain = null;
      this.hud.showAutopilot(false);
      this.hud.popup('YOU HAVE CONTROL');
      if (!this.progress.data.tutorialDone) this.tutorialT = 0;
    }
    this.updateTutorial(dt);

    if (P.alive) {
      this.rig.mode = 'chase';
      // danger look-ahead for the vignette
      const fx = Math.sin(P.h), fz = Math.cos(P.h);
      const x0 = P.x + fx * 1.2, z0 = P.z + fz * 1.2;
      const hit = this.sim.grid.intersect(x0, z0, x0 + fx * 16, z0 + fz * 16, P.y + 0.12, P.y + 1.25, P.id, 8, this._dh || (this._dh = {}));
      let dd = hit >= 0 ? this._dh.t * 16 : 99;
      // Clutch moment: a trail is right ahead and the jump is ready -> slow time, prompt the hop.
      const trailAhead = hit >= 0 ? this._dh.t * 16 : 99;
      if (this.playerControl && P.grounded && P.jumpCd <= 0 && P.phase <= 0 && P.shield <= 0 && P.invuln <= 0
        && trailAhead > 2.2 && trailAhead < Math.max(7, P.speed * 0.36)
        && this.slowmo <= 0 && this.time - (this.lastClutch || -9) > 3.5) {
        this.lastClutch = this.time;
        this.clutchUntil = this.time + 1.6;
        this.slowmo = 0.6;
        this.slowmoScale = 0.22;
        this.hud.announce(this.touch ? 'JUMP!' : 'JUMP! · SPACE', { count: true, duration: 650 });
        this.audio.beep(true);
      }
      for (const k of [7, 12, 16]) {
        if (this.arena.groundAt(P.x + fx * k, P.z + fz * k, P.y) === null) { dd = Math.min(dd, k + 4); break; }
      }
      if (this.sim.zone.active && Math.hypot(P.x, P.z) > this.sim.zone.r - 12) dd = Math.min(dd, Math.max(0, this.sim.zone.r - Math.hypot(P.x, P.z)));
      P.dangerDist = this.playerControl ? dd : 99;
    } else {
      this.updateSpectate(dt);
    }
  }

  updateSpectate(dt) {
    const inp = this.input;
    if (this.killcam && this.killcam.t < 1.7) {
      this.killcam.t += dt;
      this.rig.mode = 'killcam';
      return;
    }
    let target = this.bikes.find((b) => b.id === this.spectateId && b.alive);
    if (!target) {
      target = this.sim.aliveBikes().sort((a, b) => b.match.score - a.match.score)[0];
      if (target) { this.spectateId = target.id; this.rig.snapBehind(target); }
    }
    const alive = this.sim.aliveBikes();
    if (alive.length > 1 && (inp.hit('ArrowLeft', 'KeyA', 'ArrowRight', 'KeyD') || inp.padHit(14) || inp.padHit(15))) {
      const i = alive.indexOf(target);
      const dir = inp.hit('ArrowLeft', 'KeyA') || inp.padHit(14) ? -1 : 1;
      target = alive[(i + dir + alive.length) % alive.length];
      this.spectateId = target.id;
      this.rig.snapBehind(target);
      this.audio.uiClick();
    }
    this.fastForward = inp.down('Space') || this.input.touch.boost || (this.input.pad && this.input.pad.buttons[0]?.pressed);
    if (target) {
      this.rig.mode = 'spectate';
      const keys = this.touch ? 'HOLD BOOST TO FAST-FORWARD' : '<kbd>←</kbd><kbd>→</kbd> SWITCH RIDER &nbsp; HOLD <kbd>SPACE</kbd> FAST-FORWARD';
      this.hud.spectate(target.name, hexToCss(target.paint.trail), keys);
    } else this.hud.spectate(null);
  }

  updateRoundEnd(dt) {
    this.hud.spectate(null);
    const w = this.roundWinner;
    if (this.killcam && this.killcam.t < 1.4) {
      this.killcam.t += dt;
      this.rig.mode = 'killcam';
    } else if (w && w.alive) {
      if (this.rig.mode !== 'spectate' && this.rig.mode !== 'chase') this.rig.snapBehind(w);
      this.rig.mode = w === this.player ? 'chase' : 'spectate';
      this.spectateId = w.id;
    } else this.rig.mode = 'orbit';
    if (this.stateTime > ROUND_END_TIME) {
      this.killcam = null;
      if (this.round >= ROUNDS) this.endMatch();
      else this.startRound(this.round + 1);
    }
  }

  updateMenu(dt) {
    // Attract mode: everyone rides on autopilot behind the menus.
    if (!this.sim.racing) {
      this.sim.racing = true;
      for (const b of this.bikes) if (b.alive && b.speed < 10) b.speed = PHYS.base * 0.7;
    }
    const alive = this.sim.aliveBikes();
    if (alive.length <= 1) {
      this.attractRestart += dt;
      if (this.attractRestart > 2.2) {
        this.attractRestart = 0;
        this.sim.resetRound();
        this.sim.racing = true;
        this.pickups.reset();
        this.zoneWall.visible = false;
        this.zoneUniforms.uZoneActive.value = 0;
        const spawns = shuffle([...this.mapDef.spawns]);
        this.bikes.forEach((b, i) => {
          b.spawn(spawns[i % spawns.length], 0);
          this.setBikeVisible(b, true);
          b.brain = new BotBrain(b, 0.75);
          b.speed = PHYS.base * 0.7;
        });
      }
    }
    this.rig.mode = 'orbit';
  }

  updateTutorial(dt) {
    if (this.progress.data.tutorialDone || this.tutorialT === undefined || !this.playerControl) {
      if (!this.playerControl && this.state === 'racing' && this.round === 1 && this.matchesPlayed === 0) {
        this.hud.hint(this.touch ? 'TAP <kbd>◀</kbd> <kbd>▶</kbd> TO TAKE CONTROL' : 'PRESS <kbd>A</kbd><kbd>D</kbd> OR <kbd>←</kbd><kbd>→</kbd> TO TAKE CONTROL', true);
      }
      return;
    }
    this.tutorialT += dt;
    const t = this.tutorialT;
    const steps = this.touch ? [
      [0, 'STEER WITH <kbd>◀</kbd> <kbd>▶</kbd>'],
      [4, 'HOLD <kbd>BOOST</kbd> FOR SPEED · <kbd>JUMP</kbd> OVER TRAILS'],
      [9, 'CUT RIVALS OFF · MAKE THEM HIT YOUR LIGHT TRAIL'],
      [14, 'RIDE CLOSE TO ENEMY TRAILS TO RECHARGE BOOST'],
      [19, null],
    ] : [
      [0, 'STEER <kbd>A</kbd><kbd>D</kbd> · BOOST <kbd>W</kbd>/<kbd>SHIFT</kbd> · BRAKE <kbd>S</kbd>'],
      [4.5, 'PRESS <kbd>SPACE</kbd> TO JUMP OVER TRAILS'],
      [9, 'CUT RIVALS OFF · MAKE THEM HIT YOUR LIGHT TRAIL'],
      [14, 'RIDE CLOSE TO ENEMY TRAILS TO RECHARGE BOOST'],
      [19, null],
    ];
    let cur = null;
    for (const [at, txt] of steps) if (t >= at) cur = txt;
    if (cur !== this._tutCur) { this._tutCur = cur; this.hud.hint(cur || ''); }
    if (cur === null) {
      this.progress.data.tutorialDone = true;
      this.progress.save();
      this.tutorialT = undefined;
    }
  }

  autoQuality(rawDt) {
    if (this.progress.data.settings.quality !== 'auto' || this.forcedQuality) return;
    if (this.state !== 'racing' && this.state !== 'menu') { this.perfSamples.length = 0; return; }
    this.perfSamples.push(rawDt);
    if (this.perfSamples.length < 150) return;
    const avg = this.perfSamples.reduce((a, b) => a + b, 0) / this.perfSamples.length;
    this.perfSamples.length = 0;
    const fps = 1 / avg;
    const idx = QUALITY_ORDER.indexOf(this.qualityName);
    if (fps < 42 && idx > 0) {
      console.info(`[quality] ${fps.toFixed(0)} fps -> ${QUALITY_ORDER[idx - 1]}`);
      this.setQualityLevel(QUALITY_ORDER[idx - 1]);
    }
  }

  // ---------------------------------------------------------------- rendering
  renderFrame(sdt) {
    const P = this.player;
    const time = this.time;
    // visuals
    for (const b of this.bikes) {
      if (b.alive || this.state === 'garage') b.updateVisual(Math.max(sdt, this.state === 'garage' ? 1 / 60 : 0), time);
      if (b.trail.dissolving) {
        b.trail.fade = Math.max(0, b.trail.fade - sdt * 1.6);
        if (b.trail.fade <= 0) { b.trail.reset(); }
      }
      b.trail.updateMesh(time, b.boosting ? 1 : 0);
      if (b.alive && b.boosting && sdt > 0 && this.isNearCamera(b.x, b.z, 60)) {
        this.fx.boostTrail(b.x - Math.sin(b.h) * 1.1, b.y, b.z - Math.cos(b.h) * 1.1, b.color);
      }
    }
    if (this.state === 'garage') {
      P.model.root.position.set(this.garageCenter.x, this.garageCenter.y, this.garageCenter.z);
      P.model.root.rotation.y = 0.6;
      P.model.lean.rotation.set(0, 0, 0);
    }
    this.fx.update(sdt);
    this.pickups.update(sdt, time, this.sim.racing && this.state !== 'garage');
    this.arena.update(time);
    this.sky.update(sdt, this.camera);
    this.scenery.update(sdt);

    // zone
    const z = this.sim.zone;
    this.zoneUniforms.uZoneCenter.value.set(z.cx, z.cz);
    this.zoneUniforms.uZoneRadius.value = z.r;
    if (this.zoneWall.visible) {
      this.zoneWall.scale.set(z.r, 1, z.r);
      this.zoneWall.material.uniforms.uTime.value = time;
    }

    // camera
    let follow = P;
    if (this.state === 'racing' && !P.alive) follow = this.bikes.find((b) => b.id === this.spectateId) || P;
    if (this.state === 'roundEnd' && this.roundWinner) follow = this.roundWinner;
    this.rig.update(sdt > 0 ? Math.max(sdt, 1 / 240) : 0, {
      bike: follow, lookBack: this.lookBack, t: this.stateTime / (this.introTime || INTRO_TIME),
      point: this.killcam ? this.killcam.point : P, radius: this.arena.radius * 0.8, height: 42, center: this.garageCenter,
    });
    if (this.rig.mode === 'chase' || this.rig.mode === 'spectate') this.rig.baseFov = 70;
    this.fx.setViewport(this.renderer.height * this.renderer.pixelRatio, this.camera.fov);

    // shadow camera follows the action
    const target = this.rig.mode === 'orbit' ? new THREE.Vector3(0, 0, 0) : new THREE.Vector3(follow.x, follow.y, follow.z);
    this.moon.target.position.copy(target);
    this.moon.position.copy(target).addScaledVector(this.moonDir, 220);
    if (this.rig.mode === 'orbit') {
      const sc = this.moon.shadow.camera;
      if (sc.right !== 140) { sc.left = -140; sc.right = 140; sc.top = 140; sc.bottom = -140; sc.updateProjectionMatrix(); }
    } else {
      const sc = this.moon.shadow.camera;
      if (sc.right !== 70) { sc.left = -70; sc.right = 70; sc.top = 70; sc.bottom = -70; sc.updateProjectionMatrix(); }
    }

    // audio
    const cam = this.camera;
    const fwd = new THREE.Vector3();
    cam.getWorldDirection(fwd);
    this.audio.setListener(cam.position.x, cam.position.y, cam.position.z, fwd.x, fwd.z);
    if (this.audio.ctx) {
      const gameplay = this.isGameplayState();
      if (gameplay) {
        this.audio.updatePlayerEngine(P.speed, P.boosting, P.grounded, P.alive, this.state === 'countdown' && P.input.boost ? 1 : 0);
        this.audio.updateBotEngines(this.bikes.filter((b) => b !== P));
      } else if (this.state === 'menu') {
        this.audio.updatePlayerEngine(0, false, true, false);
        this.audio.updateBotEngines([]);
      }
    }

    // HUD
    if (this.isGameplayState()) {
      this.hud.updateRiders(this.bikes);
      this.hud.updatePlayer(P, Math.max(sdt, 1 / 120));
      this.hud.setTime(this.sim.time, z.active, z.warned && !z.active);
      this.hud.updateTags(this.bikes, this.camera, this.renderer.width, this.renderer.height, P.alive ? P : null);
      this.hud.drawMinimap(this.bikes, this.pickups.activeList(), z, P.alive ? P : this.bikes.find((b) => b.id === this.spectateId) || P);
    }
    this.hud.setFps(this.progress.data.settings.fps, this.fpsAvg);

    // post FX
    const fu = this.renderer.final.uniforms;
    const spd = this.rig.mode === 'chase' ? clamp((follow.speed - PHYS.base) / (PHYS.overdrive - PHYS.base), 0, 1) : 0;
    fu.uSpeed.value = damp(fu.uSpeed.value, spd, 5, Math.max(sdt, 0.016));
    fu.uTime.value = time;
    fu.uSlowmo.value = damp(fu.uSlowmo.value, this.slowmo > 0 ? 1 : 0, 6, 0.016);
    fu.uDesat.value = damp(fu.uDesat.value, this.state === 'racing' && !P.alive ? 0.55 : 0, 3, 0.016);
    fu.uDanger.value = this.isGameplayState() && P.alive && this.playerControl ? clamp(1 - (P.dangerDist ?? 99) / 14, 0, 1) * 0.6 : 0;
    fu.uZoneTint.value = damp(fu.uZoneTint.value, z.active && this.isGameplayState() ? 0.35 : 0, 2, 0.016);
    fu.uFlash.value = this.hud.flashV * 0.25;

    TRAIL_SHARED.uCamPos.value.copy(this.camera.position);
    this.reflection.update(this.scene, this.camera);
    const sm = this.renderer.r.shadowMap;
    sm.autoUpdate = !this.reflection.rendered;
    this.renderer.render(this.scene, this.camera);
    sm.autoUpdate = true;
    this.blackWatchdog();
  }

  // After the reveal, check a few frames that the 3D view really shows something. If the output stays
  // black (driver issue, unsupported render target, NaNs), step down to safer rendering paths.
  startWatchdog() {
    this.watch = { active: true, frames: 0, black: 0, ok: 0, stage: 0 };
  }

  blackWatchdog() {
    const w = this.watch;
    if (!w || !w.active || this.state === 'paused' || this.state === 'garage') return;
    w.frames++;
    if (w.frames % 15 !== 0) return;
    let black = false;
    try { black = this.renderer.probeBlack(); } catch (_) { w.active = false; return; }
    if (black) { w.black++; w.ok = 0; } else { w.ok++; w.black = 0; }
    if (w.ok >= 4) { w.active = false; return; }                // looks fine: stop checking
    if (w.black < 2) return;
    w.black = 0;
    w.stage++;
    if (w.stage === 1) {
      console.warn('[render] black output detected -> compatibility graphics');
      this.forcedQuality = true;
      this.setQualityLevel('low');
      this.menus?.toast('Graphics: compatibility mode');
    } else if (w.stage === 2) {
      console.warn('[render] still black -> direct rendering without post-processing');
      this.reflection.enabled = false;
      this.renderer.direct = true;
    } else {
      w.active = false;
      this.onDiagnostic?.(new Error(`The 3D view stays black on this device. GPU: ${this.renderer.gpuName()}. `
        + 'Try enabling hardware acceleration in your browser settings, or another browser.'));
    }
  }
}
