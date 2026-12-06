// Bot rider brain: samples candidate steering arcs, scores them for survival, space, aggression
// (cutting rivals off) and power-ups, then drives the bike with human-like reaction times.
import { PHYS } from '../entities/bike.js';
import { ZONE } from './sim.js';
import { clamp, rand } from '../core/utils.js';

const CANDIDATES = [
  { s: -1, brake: false }, { s: -0.6, brake: false }, { s: -0.3, brake: false }, { s: 0, brake: false },
  { s: 0.3, brake: false }, { s: 0.6, brake: false }, { s: 1, brake: false },
  { s: -1, brake: true }, { s: 1, brake: true },
];

export class BotBrain {
  constructor(bike, skill = 0.6, personality = {}) {
    this.bike = bike;
    this.skill = clamp(skill, 0.05, 1);
    this.aggression = personality.aggression ?? rand(0.6, 1.5);
    this.pickupLove = personality.pickupLove ?? rand(0.3, 1.0);
    this.boostiness = personality.boostiness ?? rand(0.3, 1.0);
    this.passive = !!personality.passive;
    this.timer = rand(0, 0.1);
    this.steer = 0;
    this.brake = false;
    this.boostTimer = 0;
    this.mistake = 0;
    this.mistakeSteer = 0;
    this._hit = { t: 0, u: 0, owner: -1, x: 0, z: 0 };
  }

  get interval() { return 0.06 + (1 - this.skill) * 0.13; }

  update(dt, sim) {
    const b = this.bike;
    this.timer -= dt;
    if (this.mistake > 0) this.mistake -= dt;
    if (this.boostTimer > 0) this.boostTimer -= dt;
    if (this.timer <= 0) {
      this.timer = this.interval * rand(0.8, 1.25);
      if (sim.racing) this.think(sim);
    }
    b.input.analog = true;
    b.input.steer = this.mistake > 0 ? this.mistakeSteer : this.steer;
    b.input.brake = this.brake;
    b.input.boost = this.boostTimer > 0 || (!sim.racing && Math.random() < 0.3);
  }

  // Simulate an arc; returns time to collision (or horizon) and end state.
  probe(sim, steer, brake, horizon, out) {
    const b = this.bike;
    const arena = sim.arena;
    const grid = sim.grid;
    let x = b.x, z = b.z, y = b.y, h = b.h;
    const speed = brake ? Math.max(PHYS.brake, b.speed * 0.88) : Math.max(b.speed, 20);
    const turn = brake ? PHYS.turnBrake : b.boosting ? PHYS.turnBoost : PHYS.turnBase;
    const dt = 0.1;
    const steps = Math.round(horizon / dt);
    const fr = PHYS.frontReach;
    const zoneSoon = sim.zone.active || sim.time + horizon > ZONE.start;
    out.cause = null;
    for (let i = 1; i <= steps; i++) {
      // gradual steering like the real controller
      const s = steer * Math.min(1, i * 0.45);
      const h2 = h - s * turn * dt;
      const nx = x + Math.sin(h2) * speed * dt;
      const nz = z + Math.cos(h2) * speed * dt;
      const f0x = x + Math.sin(h) * fr, f0z = z + Math.cos(h) * fr;
      const f1x = nx + Math.sin(h2) * (fr + 1.5), f1z = nz + Math.cos(h2) * (fr + 1.5);
      // a little extra look-ahead for edges and walls so bots commit to turns early enough
      const ex = nx + Math.sin(h2) * (fr + 4), ez = nz + Math.cos(h2) * (fr + 4);
      const t = i * dt;
      const g = arena.groundAt(f1x, f1z, y);
      if (g === null || arena.groundAt(ex, ez, y) === null) { out.ttc = t; out.cause = 'void'; return out; }
      if (arena.walls.intersect(f0x, f0z, ex, ez, y + 0.25, y + 1.2)) { out.ttc = t; out.cause = 'wall'; return out; }
      if (grid.intersect(f0x, f0z, f1x, f1z, y + 0.12, y + 1.25, b.id, 8.0, this._hit) >= 0) {
        // Bots react late to the player's trail: far-off parts of it go unnoticed, so they often
        // ride straight into the player's line.
        const late = this._hit.owner === sim.playerId && t > this.noticePlayer;
        if (!late) { out.ttc = t; out.cause = 'trail'; out.owner = this._hit.owner; return out; }
      }
      if (zoneSoon) {
        const r = sim.zoneRadiusAt(sim.time + t);
        if (Math.hypot(nx - sim.zone.cx, nz - sim.zone.cz) > r - 5) { out.ttc = t; out.cause = 'zone'; return out; }
      }
      x = nx; z = nz; h = h2; y = g;
    }
    out.ttc = horizon;
    out.x = x; out.z = z; out.h = h; out.y = y;
    return out;
  }

  // Distance of free space straight ahead from a point.
  openness(sim, x, z, y, h, maxD = 45) {
    const arena = sim.arena;
    const fx = Math.sin(h), fz = Math.cos(h);
    const step = 5;
    for (let d = step; d <= maxD; d += step) {
      const x0 = x + fx * (d - step), z0 = z + fz * (d - step);
      const x1 = x + fx * d, z1 = z + fz * d;
      const g = arena.groundAt(x1, z1, y);
      if (g === null || arena.walls.intersect(x0, z0, x1, z1, y + 0.25, y + 1.2)) return d - step;
      if (sim.grid.intersect(x0, z0, x1, z1, y + 0.12, y + 1.25, this.bike.id, 8.0, null) >= 0) return d - step;
      y = g;
    }
    return maxD;
  }

  pickTarget(sim) {
    const b = this.bike;
    let best = null, bestScore = Infinity;
    // only the two nearest bots hunt the player; the rest roam (keeps bots from piling into each other)
    let chasers = 0;
    for (const o of sim.bikes) if (o !== b && o.alive && o.brain && o.brain.targetIsPlayer) chasers++;
    for (const o of sim.bikes) {
      if (o === b || !o.alive) continue;
      if (o.isPlayer && chasers >= 2 && !this.targetIsPlayer) continue;
      if (!o.isPlayer) continue; // bots don't hunt each other
      let d = Math.hypot(o.x - b.x, o.z - b.z);
      if (Math.abs(o.y - b.y) > 3) d += 40;
      if (o.isPlayer) d *= 0.7; // ride around the player (and into their line)
      if (d < bestScore) { bestScore = d; best = o; }
    }
    const t = bestScore < 90 ? best : null;
    this.targetIsPlayer = !!(t && t.isPlayer);
    return t;
  }

  think(sim) {
    const b = this.bike;
    const horizon = 1.2 + this.skill * 0.6;
    // The last one or two bots ride more carefully so the round doesn't fizzle out early.
    let bots = 0;
    for (const o of sim.bikes) if (o.alive && !o.isPlayer) bots++;
    const survivor = bots <= 2;
    this.noticePlayer = survivor ? 0.75 : 0.22 + this.skill * 0.2;
    const target = this.passive ? null : this.pickTarget(sim);
    let desX = 0, desZ = 0, aggr = 0;
    if (target) {
      const dist = Math.hypot(target.x - b.x, target.z - b.z);
      const t = clamp(dist / (b.speed + 1), 0.3, 1.6);
      // Precise cut-offs on the player only for skilled bots; others mostly just chase.
      const lead = target.isPlayer ? 2 + 6 * this.skill * this.skill : 5 + 9 * this.skill;
      const px = target.x + Math.sin(target.h) * (target.speed * t + lead);
      const pz = target.z + Math.cos(target.h) * (target.speed * t + lead);
      const dx = px - b.x, dz = pz - b.z;
      const l = Math.hypot(dx, dz) || 1;
      desX = dx / l; desZ = dz / l;
      aggr = this.aggression * (0.4 + this.skill * 0.6) * clamp(1.4 - dist / 70, 0, 1) * (survivor ? 0.5 : 1) * (target.isPlayer ? 1 : 0.35);
    }
    // nearest pickup
    let pkX = 0, pkZ = 0, pkW = 0;
    let bestPk = 55;
    for (const it of sim.pickups.activeList()) {
      if (Math.abs(it.y - b.y) > 3) continue;
      const d = Math.hypot(it.x - b.x, it.z - b.z);
      if (d < bestPk) { bestPk = d; pkX = (it.x - b.x) / d; pkZ = (it.z - b.z) / d; pkW = this.pickupLove * (1 - d / 55); }
    }
    // center / zone pull
    const cdx = sim.zone.cx - b.x, cdz = sim.zone.cz - b.z;
    const cDist = Math.hypot(cdx, cdz) || 1;
    const zoneR = sim.zone.active ? sim.zone.r : sim.arena.zoneStart;
    const centerW = sim.zone.active ? clamp((cDist / zoneR - 0.45) * 3, 0, 3) : 0.25 * (cDist / sim.arena.radius);

    let best = null, bestS = -Infinity;
    const out = {};
    const noise = (1 - this.skill) * 0.4;
    // steer away from crowds of other bots (their crossing trails are what kills bots)
    let crowdX = 0, crowdZ = 0;
    for (const o of sim.bikes) {
      if (o === b || !o.alive || o.isPlayer) continue;
      const dx = o.x - b.x, dz = o.z - b.z;
      const d = Math.hypot(dx, dz);
      if (d < 40 && d > 0.1) { crowdX += (dx / d) * (1 - d / 40); crowdZ += (dz / d) * (1 - d / 40); }
    }
    for (const c of CANDIDATES) {
      const r = this.probe(sim, c.s, c.brake, horizon, out);
      let s = (r.ttc / horizon) * 4;
      if (r.cause === 'wall') s += 1.2; // walls only slow you down: much better than a trail or the void
      const survived = r.ttc >= horizon - 1e-6;
      if (survived) {
        const ex = Math.sin(r.h), ez = Math.cos(r.h);
        s += (this.openness(sim, r.x, r.z, r.y, r.h) / 45) * 1.6;
        if (aggr > 0) s += aggr * (ex * desX + ez * desZ);
        if (pkW > 0) s += pkW * (ex * pkX + ez * pkZ);
        s += centerW * (ex * cdx / cDist + ez * cdz / cDist);
        s -= 1.3 * (ex * crowdX + ez * crowdZ);
      }
      if (c.brake) s -= 0.35;
      s -= 0.18 * Math.abs(c.s - this.steer);
      s += rand(-noise, noise) * 0.5;
      if (s > bestS) { bestS = s; best = { ...c, ttc: r.ttc, cause: r.cause, survived }; }
    }

    this.steer = best.s;
    this.brake = best.brake;

    // Jump over a trail we cannot avoid (only if there is somewhere to land)
    if (!best.survived && best.ttc < 0.55 && b.jumpCd <= 0 && b.grounded) {
      const straight = this.probe(sim, 0, false, 0.6, {});
      const land = b.speed * 0.85;
      const lx = b.x + Math.sin(b.h) * land, lz = b.z + Math.cos(b.h) * land;
      const safe = sim.arena.groundAt(lx, lz, b.y + 2) !== null && !sim.arena.walls.intersect(b.x, b.z, lx, lz, b.y + 1.4, b.y + 2.4);
      const jumpOdds = straight.owner === sim.playerId && !survivor ? 0.15 + this.skill * 0.3 : 0.35 + this.skill * 0.6;
      if (straight.cause === 'trail' && safe && Math.random() < jumpOdds) {
        b.input.jump = true;
        this.steer = 0;
        this.brake = false;
      }
    }

    // Boost decisions
    if (best.survived && !best.brake && b.boost > 0.3) {
      const chase = aggr > 0.5 && Math.abs(best.s) < 0.5;
      if ((chase && Math.random() < 0.5 * this.boostiness + 0.2) || Math.random() < 0.06 * this.boostiness) {
        this.boostTimer = rand(0.4, 1.3);
      }
    }
    if (!best.survived) this.boostTimer = 0;

    // Human-like mistakes for lower skill: misjudging trails, never steering into walls or the void
    if (this.mistake <= 0 && this.allowMistakes && Math.random() < (1 - this.skill) * 0.025) {
      const ms = rand(-1, 1);
      const r = this.probe(sim, ms, false, 0.9, {});
      if (r.cause !== 'void' && r.cause !== 'wall' && r.cause !== 'zone') {
        this.mistake = rand(0.15, 0.35);
        this.mistakeSteer = ms;
      }
    }
  }
}
