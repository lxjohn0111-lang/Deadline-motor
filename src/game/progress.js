// Persistent player profile: XP, levels, unlocks, stats, settings, daily challenges.
import { CG } from '../core/sdk.js';
import { PAINTS, BODIES, TRAILS, CHALLENGE_POOL, rankFor } from './catalog.js';
import { MAPS } from '../world/maps.js';
import { seeded } from '../core/utils.js';

const KEY = 'cutline_profile_v1';

const defaults = () => ({
  v: 1,
  level: 1,
  xp: 0,
  totalXp: 0,
  winStreak: 0,
  stats: { matches: 0, wins: 0, kills: 0, deaths: 0, roundsWon: 0, nearMisses: 0, hops: 0, powerups: 0, bestStreak: 0, playTime: 0 },
  sel: { paint: 'solar', body: 'striker', trail: 'solid', map: 'rotation' },
  settings: { master: 0.8, music: 0.55, sfx: 0.9, quality: 'auto', shake: true, fps: false, difficulty: 'adaptive', bots: 3, camera: 'chase' },
  daily: { date: '', list: [] },
  tutorialDone: false,
  skill: 0.5, // adaptive difficulty estimate
  seen: [],
});

export const xpForLevel = (level) => 450 + (level - 1) * 140;

const today = () => {
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
};

export class Progress {
  constructor() {
    this.data = defaults();
  }

  load() {
    try {
      const raw = CG.getItem(KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        const d = defaults();
        this.data = {
          ...d, ...parsed,
          stats: { ...d.stats, ...(parsed.stats || {}) },
          sel: { ...d.sel, ...(parsed.sel || {}) },
          settings: { ...d.settings, ...(parsed.settings || {}) },
          daily: { ...d.daily, ...(parsed.daily || {}) },
        };
      }
    } catch (e) {
      console.warn('profile load failed', e);
      this.data = defaults();
    }
    this.refreshDaily();
    return this.data;
  }

  save() {
    try { CG.setItem(KEY, JSON.stringify(this.data)); } catch (_) { /* ignore */ }
  }

  get level() { return this.data.level; }
  get rank() { return rankFor(this.data.level); }

  refreshDaily() {
    const t = today();
    if (this.data.daily.date === t && this.data.daily.list.length) return;
    let h = 0;
    for (const c of t) h = (h * 31 + c.charCodeAt(0)) >>> 0;
    const rnd = seeded(h);
    const pool = [...CHALLENGE_POOL];
    const list = [];
    for (let i = 0; i < 3; i++) {
      const idx = Math.floor(rnd() * pool.length);
      const c = pool.splice(idx, 1)[0];
      const n = Math.round(c.min + rnd() * (c.max - c.min));
      list.push({ id: c.id, text: c.text.replace('{n}', n), target: n, progress: 0, done: false, xp: c.xp });
    }
    this.data.daily = { date: t, list };
    this.save();
  }

  // Increment challenge counters; returns list of challenges completed now.
  track(id, amount = 1) {
    const done = [];
    for (const c of this.data.daily.list) {
      if (c.id !== id || c.done) continue;
      c.progress = Math.min(c.target, c.progress + amount);
      if (c.progress >= c.target) { c.done = true; done.push(c); }
    }
    return done;
  }

  // Adds XP and returns { levels: [newLevels], unlocks: [{kind, item}] }
  addXp(amount) {
    const res = { levels: [], unlocks: [] };
    this.data.xp += amount;
    this.data.totalXp += amount;
    while (this.data.xp >= xpForLevel(this.data.level)) {
      this.data.xp -= xpForLevel(this.data.level);
      this.data.level += 1;
      res.levels.push(this.data.level);
      res.unlocks.push(...this.unlocksAt(this.data.level));
    }
    return res;
  }

  unlocksAt(level) {
    const out = [];
    for (const p of PAINTS) if (p.level === level) out.push({ kind: 'Paint', item: p });
    for (const b of BODIES) if (b.level === level) out.push({ kind: 'Bike', item: b });
    for (const t of TRAILS) if (t.level === level) out.push({ kind: 'Trail', item: t });
    for (const m of MAPS) if (m.level === level) out.push({ kind: 'Arena', item: m });
    return out;
  }

  nextUnlock() {
    for (let l = this.data.level + 1; l < this.data.level + 30; l++) {
      const u = this.unlocksAt(l);
      if (u.length) return { level: l, ...u[0] };
    }
    return null;
  }

  isUnlocked(item) { return (item.level || 1) <= this.data.level; }
}
