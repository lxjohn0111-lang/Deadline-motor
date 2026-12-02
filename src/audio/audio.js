// Fully procedural audio: synthesized engines, SFX and an adaptive synthwave soundtrack (WebAudio).

const midi = (n) => 440 * Math.pow(2, (n - 69) / 12);

export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.vol = { master: 0.8, music: 0.55, sfx: 0.9 };
    this.muted = false;
    this.adMuted = false;
    this.listener = { x: 0, y: 0, z: 0, fx: 0, fz: 1 };
    this.botEngines = [];
    this.musicIntensity = 0;
  }

  init() {
    if (this.ctx) { this.resume(); return; }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      this.ctx = new AC({ latencyHint: 'interactive' });
    } catch (_) { return; }
    const c = this.ctx;
    this.master = c.createGain();
    this.comp = c.createDynamicsCompressor();
    this.comp.threshold.value = -14;
    this.comp.knee.value = 8;
    this.comp.ratio.value = 4;
    this.comp.attack.value = 0.004;
    this.comp.release.value = 0.2;
    this.master.connect(this.comp).connect(c.destination);
    this.musicBus = c.createGain();
    this.sfxBus = c.createGain();
    this.musicBus.connect(this.master);
    this.sfxBus.connect(this.master);
    // reverb
    this.reverb = c.createConvolver();
    this.reverb.buffer = this._impulse(2.6, 2.2);
    this.reverbSend = c.createGain();
    this.reverbSend.gain.value = 0.9;
    this.reverbSend.connect(this.reverb).connect(this.master);
    // shared noise
    this.noise = c.createBuffer(1, c.sampleRate * 2, c.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.applyVolumes();
    this.music = new Music(this);
    this._buildPlayerEngine();
  }

  resume() {
    if (this.ctx && this.ctx.state !== 'running') this.ctx.resume().catch(() => {});
  }

  _impulse(seconds, decay) {
    const c = this.ctx;
    const len = Math.floor(c.sampleRate * seconds);
    const buf = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const data = buf.getChannelData(ch);
      for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay);
    }
    return buf;
  }

  setVolumes(v) {
    Object.assign(this.vol, v);
    this.applyVolumes();
  }

  setMuted(m) { this.muted = m; this.applyVolumes(); }
  setAdMuted(m) { this.adMuted = m; this.applyVolumes(); }

  applyVolumes() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const m = this.muted || this.adMuted ? 0 : this.vol.master;
    this.master.gain.setTargetAtTime(m, t, 0.05);
    this.musicBus.gain.setTargetAtTime(this.vol.music * 0.55, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(this.vol.sfx, t, 0.05);
  }

  get now() { return this.ctx ? this.ctx.currentTime : 0; }

  setListener(x, y, z, fx, fz) { Object.assign(this.listener, { x, y, z, fx, fz }); }

  // gain & pan for a world position
  spatial(x, z, ref = 30) {
    const L = this.listener;
    const dx = x - L.x, dz = z - L.z;
    const d = Math.hypot(dx, dz);
    const gain = ref / (ref + Math.max(0, d - 4) * 1.2);
    // right vector of the listener (screen-right) = (-fz, fx)
    const rx = -L.fz, rz = L.fx;
    const pan = d > 0.01 ? Math.max(-1, Math.min(1, (dx * rx + dz * rz) / d)) : 0;
    return { gain, pan, d };
  }

  _out(pan = 0, reverb = 0) {
    const c = this.ctx;
    const g = c.createGain();
    let node = g;
    if (pan && c.createStereoPanner) {
      const p = c.createStereoPanner();
      p.pan.value = pan;
      g.connect(p);
      node = p;
    }
    node.connect(this.sfxBus);
    if (reverb > 0) {
      const s = c.createGain();
      s.gain.value = reverb;
      node.connect(s).connect(this.reverbSend);
    }
    return g;
  }

  _tone({ freq, freqTo, type = 'sine', dur = 0.2, gain = 0.3, attack = 0.005, at = 0, pan = 0, reverb = 0, dest, filter }) {
    if (!this.ctx) return;
    const c = this.ctx;
    const t = c.currentTime + at;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (freqTo) o.frequency.exponentialRampToValueAtTime(Math.max(1, freqTo), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    let n = o;
    if (filter) {
      const f = c.createBiquadFilter();
      f.type = filter.type || 'lowpass';
      f.frequency.value = filter.freq;
      f.Q.value = filter.q || 0.7;
      o.connect(f);
      n = f;
    }
    n.connect(g);
    g.connect(dest || this._out(pan, reverb));
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  _noise({ dur = 0.3, gain = 0.3, type = 'bandpass', freq = 1000, freqTo, q = 1, attack = 0.005, at = 0, pan = 0, reverb = 0, dest }) {
    if (!this.ctx) return;
    const c = this.ctx;
    const t = c.currentTime + at;
    const s = c.createBufferSource();
    s.buffer = this.noise;
    s.loop = true;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (freqTo) f.frequency.exponentialRampToValueAtTime(Math.max(10, freqTo), t + dur);
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(dest || this._out(pan, reverb));
    s.start(t, Math.random() * 1.5);
    s.stop(t + dur + 0.05);
  }

  // ---------------- SFX ----------------
  explosion(x, z, big = 1) {
    if (!this.ctx) return;
    const sp = this.spatial(x, z, 40);
    const g = Math.min(1.2, sp.gain) * big;
    this._noise({ dur: 1.6, gain: 0.9 * g, type: 'lowpass', freq: 2400, freqTo: 120, q: 0.6, attack: 0.002, pan: sp.pan, reverb: 0.5 });
    this._noise({ dur: 0.35, gain: 0.7 * g, type: 'highpass', freq: 2500, q: 0.5, attack: 0.001, pan: sp.pan });
    this._tone({ freq: 120, freqTo: 28, type: 'sine', dur: 0.9, gain: 1.0 * g, attack: 0.003, pan: sp.pan });
    this._tone({ freq: 70, freqTo: 22, type: 'triangle', dur: 1.2, gain: 0.6 * g, attack: 0.01, pan: sp.pan });
    // debris crackle
    for (let i = 0; i < 6; i++) {
      this._noise({ dur: 0.06, gain: 0.25 * g * Math.random(), type: 'bandpass', freq: 1500 + Math.random() * 3000, q: 4, at: 0.15 + Math.random() * 0.8, pan: sp.pan });
    }
  }

  jump() {
    this._noise({ dur: 0.35, gain: 0.35, type: 'bandpass', freq: 600, freqTo: 3500, q: 1.4, attack: 0.01 });
    this._tone({ freq: 220, freqTo: 520, type: 'triangle', dur: 0.25, gain: 0.2 });
  }

  land(impact) {
    const g = Math.min(1, impact / 14);
    this._tone({ freq: 90, freqTo: 40, type: 'sine', dur: 0.3, gain: 0.7 * g });
    this._noise({ dur: 0.25, gain: 0.4 * g, type: 'lowpass', freq: 1200, freqTo: 200 });
  }

  boost() {
    this._noise({ dur: 0.7, gain: 0.35, type: 'bandpass', freq: 400, freqTo: 4200, q: 1.2, attack: 0.02 });
    this._tone({ freq: 110, freqTo: 330, type: 'sawtooth', dur: 0.45, gain: 0.12, filter: { freq: 1800 } });
  }

  pickup(kind) {
    const base = { boost: 72, phase: 79, pulse: 67, overdrive: 74, shield: 76, longline: 71 }[kind] || 72;
    [0, 4, 7, 12].forEach((n, i) => this._tone({ freq: midi(base + n), type: 'square', dur: 0.18, gain: 0.12, at: i * 0.05, filter: { freq: 3500 }, reverb: 0.3 }));
    this._tone({ freq: midi(base + 24), type: 'sine', dur: 0.6, gain: 0.12, at: 0.2, reverb: 0.6 });
  }

  nearMiss(x, z) {
    const sp = this.spatial(x, z, 20);
    this._noise({ dur: 0.28, gain: 0.45, type: 'bandpass', freq: 5000, freqTo: 900, q: 2.5, attack: 0.01, pan: sp.pan });
    this._tone({ freq: 1600, freqTo: 700, type: 'sine', dur: 0.2, gain: 0.08, pan: sp.pan });
  }

  hop() {
    [0, 7, 12].forEach((n, i) => this._tone({ freq: midi(76 + n), type: 'triangle', dur: 0.14, gain: 0.12, at: i * 0.04 }));
  }

  bumper(x, z) {
    const sp = this.spatial(x, z, 30);
    const g = Math.min(1, sp.gain);
    this._tone({ freq: 880, freqTo: 1320, type: 'square', dur: 0.12, gain: 0.12 * g, pan: sp.pan, filter: { freq: 3500 } });
    this._tone({ freq: 1760, type: 'triangle', dur: 0.35, gain: 0.1 * g, at: 0.05, pan: sp.pan, reverb: 0.4 });
    this._tone({ freq: 220, freqTo: 110, type: 'sine', dur: 0.2, gain: 0.3 * g, pan: sp.pan });
  }

  bump(x, z) {
    const sp = this.spatial(x, z, 20);
    this._noise({ dur: 0.12, gain: 0.5 * sp.gain, type: 'bandpass', freq: 2200, q: 3, pan: sp.pan });
    this._tone({ freq: 160, freqTo: 80, type: 'square', dur: 0.1, gain: 0.15 * sp.gain, pan: sp.pan, filter: { freq: 900 } });
  }

  beep(high = false) {
    this._tone({ freq: high ? 1320 : 660, type: 'square', dur: high ? 0.5 : 0.18, gain: 0.14, filter: { freq: 3000 }, reverb: 0.25 });
    this._tone({ freq: high ? 660 : 330, type: 'sine', dur: high ? 0.55 : 0.2, gain: 0.18 });
  }

  killConfirm() {
    [0, 3, 7, 12, 15].forEach((n, i) => this._tone({ freq: midi(69 + n), type: 'sawtooth', dur: 0.16, gain: 0.09, at: i * 0.035, filter: { freq: 4200 }, reverb: 0.35 }));
    this._tone({ freq: 55, freqTo: 40, type: 'sine', dur: 0.4, gain: 0.5 });
  }

  medal() {
    [0, 7, 12, 16, 19].forEach((n, i) => this._tone({ freq: midi(72 + n), type: 'triangle', dur: 0.3, gain: 0.1, at: i * 0.06, reverb: 0.5 }));
  }

  eliminated() {
    this._tone({ freq: 220, freqTo: 55, type: 'sawtooth', dur: 1.2, gain: 0.2, filter: { freq: 900 } });
    this._tone({ freq: 110, freqTo: 30, type: 'sine', dur: 1.4, gain: 0.4 });
  }

  shieldBreak() {
    for (let i = 0; i < 5; i++) this._tone({ freq: 2000 + Math.random() * 3000, type: 'sine', dur: 0.4, gain: 0.08, at: i * 0.02, reverb: 0.5 });
    this._noise({ dur: 0.4, gain: 0.4, type: 'highpass', freq: 3000, q: 0.7 });
  }

  emp() {
    this._tone({ freq: 60, freqTo: 25, type: 'sine', dur: 1.0, gain: 0.8 });
    this._tone({ freq: 2400, freqTo: 120, type: 'sawtooth', dur: 0.6, gain: 0.12, filter: { freq: 5000 }, reverb: 0.5 });
    this._noise({ dur: 0.8, gain: 0.4, type: 'bandpass', freq: 3000, freqTo: 300, q: 3 });
  }

  phase() {
    for (let i = 0; i < 4; i++) this._tone({ freq: midi(84 + i * 5), type: 'sine', dur: 0.5, gain: 0.06, at: i * 0.05, reverb: 0.8 });
  }

  zoneAlarm() {
    for (let i = 0; i < 3; i++) {
      this._tone({ freq: 880, freqTo: 440, type: 'sawtooth', dur: 0.35, gain: 0.12, at: i * 0.45, filter: { freq: 2500 }, reverb: 0.4 });
    }
  }

  announce() {
    this._noise({ dur: 0.5, gain: 0.25, type: 'bandpass', freq: 300, freqTo: 6000, q: 1.5 });
    this._tone({ freq: 55, type: 'sine', dur: 0.5, gain: 0.4 });
  }

  roundWin() {
    [0, 4, 7, 11, 14, 19].forEach((n, i) => this._tone({ freq: midi(64 + n), type: 'sawtooth', dur: 0.5, gain: 0.07, at: i * 0.07, filter: { freq: 3500 }, reverb: 0.7 }));
  }

  levelUp() {
    [0, 4, 7, 12, 16, 19, 24].forEach((n, i) => this._tone({ freq: midi(67 + n), type: 'square', dur: 0.35, gain: 0.07, at: i * 0.07, filter: { freq: 4000 }, reverb: 0.7 }));
    this._tone({ freq: midi(43), type: 'sawtooth', dur: 1.6, gain: 0.12, filter: { freq: 700 }, reverb: 0.5 });
  }

  uiHover() { this._tone({ freq: 1900, type: 'sine', dur: 0.04, gain: 0.04 }); }
  uiClick() {
    this._tone({ freq: 900, freqTo: 1400, type: 'square', dur: 0.07, gain: 0.07, filter: { freq: 3000 } });
    this._noise({ dur: 0.05, gain: 0.08, type: 'highpass', freq: 4000 });
  }

  // ---------------- Engines ----------------
  _buildPlayerEngine() {
    const c = this.ctx;
    const out = c.createGain();
    out.gain.value = 0;
    out.connect(this.sfxBus);
    const shaper = c.createWaveShaper();
    const curve = new Float32Array(1024);
    for (let i = 0; i < 1024; i++) { const x = i / 512 - 1; curve[i] = Math.tanh(x * 2.6); }
    shaper.curve = curve;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 600;
    lp.Q.value = 3;
    const o1 = c.createOscillator(); o1.type = 'sawtooth';
    const o2 = c.createOscillator(); o2.type = 'sawtooth';
    const o3 = c.createOscillator(); o3.type = 'square';
    const g1 = c.createGain(); g1.gain.value = 0.35;
    const g2 = c.createGain(); g2.gain.value = 0.3;
    const g3 = c.createGain(); g3.gain.value = 0.25;
    o1.connect(g1).connect(shaper); o2.connect(g2).connect(shaper); o3.connect(g3).connect(shaper);
    // turbine whine for boost
    const whine = c.createOscillator(); whine.type = 'sine';
    const wg = c.createGain(); wg.gain.value = 0;
    whine.connect(wg).connect(out);
    // wind/road noise
    const ns = c.createBufferSource(); ns.buffer = this.noise; ns.loop = true;
    const nf = c.createBiquadFilter(); nf.type = 'bandpass'; nf.frequency.value = 800; nf.Q.value = 0.6;
    const ng = c.createGain(); ng.gain.value = 0;
    ns.connect(nf).connect(ng).connect(out);
    shaper.connect(lp).connect(out);
    [o1, o2, o3, whine, ns].forEach((o) => o.start());
    this.engine = { out, lp, o1, o2, o3, whine, wg, nf, ng, active: false };
  }

  // speed m/s, boosting bool, grounded bool, alive bool
  updatePlayerEngine(speed, boosting, grounded, alive, rev = 0) {
    if (!this.ctx || !this.engine) return;
    const e = this.engine;
    const t = this.ctx.currentTime;
    const k = Math.min(1.7, speed / 30);
    const base = 38 + k * 55 + rev * 25 + (grounded ? 0 : 18);
    e.o1.frequency.setTargetAtTime(base, t, 0.05);
    e.o2.frequency.setTargetAtTime(base * 1.007, t, 0.05);
    e.o3.frequency.setTargetAtTime(base * 0.5, t, 0.05);
    e.lp.frequency.setTargetAtTime(300 + k * 1100 + (boosting ? 1400 : 0), t, 0.08);
    e.whine.frequency.setTargetAtTime(900 + k * 900, t, 0.1);
    e.wg.gain.setTargetAtTime(boosting ? 0.035 : 0.0, t, 0.1);
    e.nf.frequency.setTargetAtTime(400 + k * 1600, t, 0.1);
    e.ng.gain.setTargetAtTime(alive ? 0.05 + k * 0.1 : 0, t, 0.1);
    e.out.gain.setTargetAtTime(alive ? 0.22 + (boosting ? 0.06 : 0) : 0, t, alive ? 0.05 : 0.3);
  }

  // Lightweight positional engines for nearby bots.
  updateBotEngines(bots) {
    if (!this.ctx) return;
    const c = this.ctx;
    while (this.botEngines.length < 3) {
      const o = c.createOscillator(); o.type = 'sawtooth';
      const o2 = c.createOscillator(); o2.type = 'square';
      const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 700; lp.Q.value = 2;
      const g = c.createGain(); g.gain.value = 0;
      const p = c.createStereoPanner ? c.createStereoPanner() : null;
      o.connect(lp); o2.connect(lp); lp.connect(g);
      if (p) { g.connect(p).connect(this.sfxBus); } else g.connect(this.sfxBus);
      o.start(); o2.start();
      this.botEngines.push({ o, o2, lp, g, p });
    }
    const t = c.currentTime;
    // nearest 3 bots
    const L = this.listener;
    const sorted = bots.filter((b) => b.alive).map((b) => ({ b, d: Math.hypot(b.x - L.x, b.z - L.z) })).sort((a, b) => a.d - b.d);
    this.botEngines.forEach((e, i) => {
      const s = sorted[i];
      if (!s || s.d > 90) { e.g.gain.setTargetAtTime(0, t, 0.2); return; }
      const sp = this.spatial(s.b.x, s.b.z, 14);
      // doppler-ish: approaching bikes pitch up
      const f = 46 + (s.b.speed / 30) * 60 + (s.b.boosting ? 20 : 0);
      e.o.frequency.setTargetAtTime(f, t, 0.08);
      e.o2.frequency.setTargetAtTime(f * 0.5, t, 0.08);
      e.lp.frequency.setTargetAtTime(400 + (s.b.boosting ? 900 : 300), t, 0.1);
      e.g.gain.setTargetAtTime(Math.min(0.16, sp.gain * 0.16), t, 0.08);
      if (e.p) e.p.pan.setTargetAtTime(sp.pan, t, 0.08);
    });
  }

  silenceEngines() {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    if (this.engine) this.engine.out.gain.setTargetAtTime(0, t, 0.1);
    this.botEngines.forEach((e) => e.g.gain.setTargetAtTime(0, t, 0.1));
  }
}

// ---------------- Music ----------------
const CHORDS_A = [
  { root: 33, notes: [57, 60, 64, 69] },   // Am
  { root: 29, notes: [53, 57, 60, 65] },   // F
  { root: 36, notes: [55, 60, 64, 67] },   // C
  { root: 31, notes: [55, 59, 62, 67] },   // G
];
const CHORDS_B = [
  { root: 26, notes: [53, 57, 62, 65] },   // Dm
  { root: 29, notes: [53, 57, 60, 65] },   // F
  { root: 33, notes: [57, 60, 64, 69] },   // Am
  { root: 28, notes: [56, 59, 64, 68] },   // E
];
// original lead motif (scale degrees in A minor), -1 = rest
const LEAD = [76, -1, 74, 76, -1, 79, -1, 76, 74, -1, 72, -1, 69, -1, -1, -1,
  72, -1, 74, 76, -1, 74, -1, 72, 71, -1, 69, -1, 71, -1, 72, -1];

class Music {
  constructor(engine) {
    this.e = engine;
    this.c = engine.ctx;
    this.bpm = 124;
    this.step = 0;
    this.bar = 0;
    this.nextTime = 0;
    this.playing = false;
    this.intensity = 0;
    this.out = this.c.createGain();
    this.out.gain.value = 0.9;
    this.out.connect(engine.musicBus);
    this.filter = this.c.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 18000;
    this.filter.connect(this.out);
    // delay for the arp
    this.delay = this.c.createDelay(1);
    this.delay.delayTime.value = (60 / this.bpm) * 0.75;
    this.fb = this.c.createGain();
    this.fb.gain.value = 0.38;
    const dl = this.c.createBiquadFilter();
    dl.type = 'lowpass'; dl.frequency.value = 2500;
    this.delay.connect(dl).connect(this.fb).connect(this.delay);
    dl.connect(this.filter);
    this.verb = this.c.createGain();
    this.verb.gain.value = 0.35;
    this.verb.connect(engine.reverbSend);
  }

  start() {
    if (this.playing) return;
    this.playing = true;
    this.nextTime = this.c.currentTime + 0.1;
    this.timer = setInterval(() => this.schedule(), 25);
  }

  stop() {
    this.playing = false;
    clearInterval(this.timer);
  }

  setIntensity(i) {
    this.intensity = i;
    const t = this.c.currentTime;
    this.filter.frequency.setTargetAtTime(i === 0 ? 1400 : i === 1 ? 9000 : 18000, t, 0.8);
  }

  // Muffle during pause menus.
  setMuffled(m) {
    const t = this.c.currentTime;
    this.filter.frequency.setTargetAtTime(m ? 700 : (this.intensity === 0 ? 1400 : this.intensity === 1 ? 9000 : 18000), t, 0.3);
  }

  schedule() {
    if (!this.playing) return;
    const spb = 60 / this.bpm / 4;
    while (this.nextTime < this.c.currentTime + 0.15) {
      this.playStep(this.step, this.nextTime);
      this.nextTime += spb;
      this.step++;
      if (this.step % 16 === 0) this.bar++;
    }
  }

  playStep(step, t) {
    const s = step % 16;
    const section = Math.floor(this.bar / 8) % 2;
    const chords = section === 0 ? CHORDS_A : CHORDS_B;
    const chord = chords[this.bar % 4];
    const I = this.intensity;
    const fill = this.bar % 8 === 7 && s >= 12;

    if (s === 0) this.pad(chord, t, (60 / this.bpm) * 4);
    if (I >= 1) {
      if (s % 4 === 0) this.kick(t);
      if (s === 4 || s === 12) this.snare(t, 1);
      if (fill && s % 1 === 0 && s > 12) this.snare(t, 0.5);
      if (s % 2 === 0) this.hat(t, s % 4 === 2 ? 0.16 : 0.09, 0.03);
      if (I >= 2 && s % 2 === 1) this.hat(t, 0.06, 0.02);
      if (I >= 2 && s % 4 === 2) this.hat(t, 0.08, 0.18);
      const octave = s % 4 === 2;
      this.bass(chord.root + (octave ? 12 : 0), t, I >= 2 ? 0.5 : 0.42);
    } else if (s % 4 === 2) {
      this.hat(t, 0.04, 0.03);
    }
    // arpeggio
    const order = [0, 1, 2, 3, 2, 1, 0, 2];
    const n = chord.notes[order[s % 8]] + (s >= 8 ? 12 : 0);
    if (I >= 1 || s % 2 === 0) this.arp(n, t, I === 0 ? 0.05 : 0.07);
    if (I >= 2) {
      const ln = LEAD[(this.bar % 2) * 16 + s];
      if (ln > 0) this.lead(ln, t);
    }
  }

  kick(t) {
    const c = this.c;
    const o = c.createOscillator();
    const g = c.createGain();
    o.frequency.setValueAtTime(155, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.13);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.95, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.45);
    o.connect(g).connect(this.filter);
    o.start(t); o.stop(t + 0.5);
  }

  snare(t, vel) {
    const c = this.c;
    const s = c.createBufferSource();
    s.buffer = this.e.noise;
    const f = c.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 1900; f.Q.value = 0.8;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.42 * vel, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
    s.connect(f).connect(g).connect(this.filter);
    g.connect(this.verb);
    s.start(t, Math.random()); s.stop(t + 0.25);
    const o = c.createOscillator(); o.type = 'triangle';
    const og = c.createGain();
    o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(140, t + 0.1);
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(0.3 * vel, t + 0.003);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o.connect(og).connect(this.filter);
    o.start(t); o.stop(t + 0.15);
  }

  hat(t, vel, dur) {
    const c = this.c;
    const s = c.createBufferSource();
    s.buffer = this.e.noise;
    const f = c.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7500;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vel, t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(this.filter);
    s.start(t, Math.random()); s.stop(t + dur + 0.02);
  }

  bass(note, t, vel) {
    const c = this.c;
    const o = c.createOscillator(); o.type = 'sawtooth';
    o.frequency.value = midi(note);
    const o2 = c.createOscillator(); o2.type = 'square';
    o2.frequency.value = midi(note) * 0.5;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 6;
    f.frequency.setValueAtTime(1500, t);
    f.frequency.exponentialRampToValueAtTime(160, t + 0.11);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vel * 0.5, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.13);
    o.connect(f); o2.connect(f);
    f.connect(g).connect(this.filter);
    o.start(t); o2.start(t); o.stop(t + 0.15); o2.stop(t + 0.15);
  }

  arp(note, t, vel) {
    const c = this.c;
    const o = c.createOscillator(); o.type = 'square';
    o.frequency.value = midi(note);
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 2600; f.Q.value = 2;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vel, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
    o.connect(f).connect(g);
    g.connect(this.filter);
    g.connect(this.delay);
    o.start(t); o.stop(t + 0.14);
  }

  pad(chord, t, dur) {
    const c = this.c;
    const g = c.createGain();
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 1100; f.Q.value = 0.5;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.06, t + 0.4);
    g.gain.setValueAtTime(0.06, t + dur - 0.3);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.6);
    f.connect(g);
    g.connect(this.filter);
    g.connect(this.verb);
    for (const n of chord.notes.slice(0, 3)) {
      for (const det of [-7, 7]) {
        const o = c.createOscillator(); o.type = 'sawtooth';
        o.frequency.value = midi(n - 12);
        o.detune.value = det;
        o.connect(f);
        o.start(t); o.stop(t + dur + 0.7);
      }
    }
  }

  lead(note, t) {
    const c = this.c;
    const o = c.createOscillator(); o.type = 'sawtooth';
    o.frequency.value = midi(note);
    const o2 = c.createOscillator(); o2.type = 'sawtooth';
    o2.frequency.value = midi(note); o2.detune.value = 12;
    const f = c.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = 3200; f.Q.value = 1;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.06, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
    o.connect(f); o2.connect(f); f.connect(g);
    g.connect(this.filter); g.connect(this.delay); g.connect(this.verb);
    o.start(t); o2.start(t); o.stop(t + 0.35); o2.stop(t + 0.35);
  }
}
