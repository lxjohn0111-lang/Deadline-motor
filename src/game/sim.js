// Round simulation: physics, trail collisions, walls, pads, zone, pickups. Emits events.
// Walls never kill (riders slide/bounce off them); light trails do. A fall through a jump gap is
// rescued once per round.
import { TrailGrid } from './trailGrid.js';
import { PHYS } from '../entities/bike.js';
import { POWERUPS } from './catalog.js';

export const ZONE = {
  start: 60,        // seconds after GO when the collapse begins
  shrink: 35,       // seconds to reach the minimum radius
  minR: 18,
  finalStart: 125,  // after this, the zone closes completely
  finalShrink: 12,
};

const EMP_RADIUS = 26;

export class Sim {
  constructor(arena, bikes, pickups) {
    this.arena = arena;
    this.bikes = bikes;
    this.pickups = pickups;
    this.grid = new TrailGrid(arena.bounds, 6);
    this.events = [];
    this.time = 0;
    this.racing = false;
    this.zone = { active: false, cx: 0, cz: 0, r: arena.zoneStart, warned: false };
    this._hit = { t: 0, u: 0, owner: -1, x: 0, z: 0, base: 0 };
    this._near = { x: 0, z: 0, owner: -1, base: 0, seg: -1 };
    this.trailBase = arena.trail.start;
    this.playerId = (bikes.find((b) => b.isPlayer) || { id: -99 }).id;
  }

  resetRound() {
    this.time = 0;
    this.racing = false;
    this.zone.active = false;
    this.zone.warned = false;
    this.zone.r = this.arena.zoneStart;
    this.events.length = 0;
    this.grid.rebuild([]);
  }

  baseTrailLength() {
    const t = this.arena.trail;
    return Math.min(t.max, t.start + this.time * t.grow);
  }

  zoneRadiusAt(t) {
    const z = ZONE;
    const R0 = this.arena.zoneStart;
    if (t < z.start) return R0;
    if (t < z.start + z.shrink) {
      const k = (t - z.start) / z.shrink;
      return R0 + (z.minR - R0) * (k * k * (3 - 2 * k));
    }
    if (t < z.finalStart) return z.minR;
    const k = Math.min(1, (t - z.finalStart) / z.finalShrink);
    return z.minR * (1 - k);
  }

  aliveBikes() { return this.bikes.filter((b) => b.alive); }

  step(dt) {
    const arena = this.arena;
    const racing = this.racing;
    if (racing) this.time += dt;

    if (racing) {
      if (!this.zone.warned && this.time > ZONE.start - 5) { this.zone.warned = true; this.events.push({ type: 'zoneWarn' }); }
      if (!this.zone.active && this.time >= ZONE.start) { this.zone.active = true; this.events.push({ type: 'zoneStart' }); }
      this.zone.r = this.zoneRadiusAt(this.time);
    }

    for (const b of this.bikes) if (b.alive && b.brain) b.brain.update(dt, this);

    for (const b of this.bikes) {
      if (!b.alive) continue;
      b.integrate(dt, arena, racing);
      if (b.jumped) this.events.push({ type: 'jump', bike: b });
      if (b.leftGround && b.takeoffVy > 4.5) this.events.push({ type: 'launch', bike: b, vy: b.takeoffVy, source: 'ramp' });
      if (b.landed > 3) this.events.push({ type: 'land', bike: b, impact: b.landed });
      if (b.boostStarted) this.events.push({ type: 'boost', bike: b });
    }
    if (!racing) return;

    // Trails
    const base = this.baseTrailLength();
    this.trailBase = base;
    for (const b of this.bikes) {
      if (!b.alive) continue;
      const ex = b.x - Math.sin(b.h) * PHYS.rearReach;
      const ez = b.z - Math.cos(b.h) * PHYS.rearReach;
      b.trail.emit(ex, b.y, ez, b.trailGap);
      b.trailGap = false;
      b.trail.trim(b.trailMaxLen(base));
    }
    this.grid.rebuild(this.bikes.map((b) => b.trail));

    const hit = this._hit;
    const near = this._near;
    for (const b of this.bikes) {
      if (!b.alive) continue;

      // Walls: slide / bounce, never lethal
      const w = arena.walls.collide(b);
      if (w && w.impact > 0.08 && (!b._wallT || this.time - b._wallT > 0.18)) {
        b._wallT = this.time;
        this.events.push({ type: w.bumper ? 'bumper' : 'wall', bike: b, impact: w.impact, x: w.x, y: b.y, z: w.z });
      }

      const fr = PHYS.frontReach;
      const fx0 = b.px + Math.sin(b.ph) * fr, fz0 = b.pz + Math.cos(b.ph) * fr;
      const fx1 = b.x + Math.sin(b.h) * fr, fz1 = b.z + Math.cos(b.h) * fr;
      const yLo = b.y + 0.12, yHi = b.y + 1.25;

      // Fell through a gap: one rescue per round, then it counts
      if (b.y < arena.lowest - 22) {
        if (b.recoveries > 0 && b.lastSafe) { this.recover(b); continue; }
        this.kill(b, 'fall', -1);
        continue;
      }
      // remember a safe place to come back to
      if (b.grounded) {
        b.safeTimer -= dt;
        if (b.safeTimer <= 0) {
          b.safeTimer = 0.4;
          const ax = b.x + Math.sin(b.h) * 8, az = b.z + Math.cos(b.h) * 8;
          if (arena.groundAt(ax, az, b.y) !== null) b.lastSafe = { x: b.x, y: b.y, z: b.z, h: b.h };
        }
      }

      // Boost strips & launch pads
      if (b.grounded && b.padCd <= 0) {
        const p = arena.padAt(b.x, b.z, b.y);
        if (p) {
          b.padCd = 0.6;
          if (p.type === 'boost') {
            b.padBoost = 1.6;
            b.boost = Math.min(1, b.boost + 0.25);
            this.events.push({ type: 'pad', bike: b, kind: 'boost', x: b.x, y: b.y, z: b.z });
          } else {
            b.vy = PHYS.jumpPadV;
            b.h = p.rot; // launch pads fling you the way their arrows point
            b.steerSm = 0;
            b.grounded = false;
            b.airTime = 0;
            b.speed = Math.max(b.speed, 32);
            b.takeoffVy = b.vy;
            this.events.push({ type: 'launch', bike: b, vy: b.vy, source: 'pad' });
          }
        }
      }

      // Trail collision (swept front)
      const seg = this.grid.intersect(fx0, fz0, fx1, fz1, yLo, yHi, b.id, 8.0, hit);
      if (seg >= 0 && b.invuln <= 0) {
        if (b.phase > 0) {
          if (!b._phaseMsg || this.time - b._phaseMsg > 0.4) { b._phaseMsg = this.time; this.events.push({ type: 'phaseThrough', bike: b }); }
        } else if (b.rookieSaves > 0) {
          // new players: the first trail hit of a round phases you through instead
          b.rookieSaves--;
          b.phase = 1.6;
          this.events.push({ type: 'rookieSave', bike: b, x: hit.x, y: b.y, z: hit.z });
        } else if (b.shield > 0) {
          b.shield = 0; b.invuln = 0.7;
          const victimTrail = this.bikes.find((o) => o.id === hit.owner)?.trail;
          if (victimTrail) victimTrail.cut(hit.x, hit.z, 3);
          this.events.push({ type: 'shieldBreak', bike: b, x: hit.x, y: b.y, z: hit.z });
        } else {
          const killer = hit.owner === b.id ? -2 : hit.owner;
          this.kill(b, hit.owner === b.id ? 'self' : 'trail', killer, hit.x, hit.z);
          continue;
        }
      }

      // Jumping over a trail
      if (!b.grounded && b.airTime > 0.05) {
        const s2 = this.grid.intersect(fx0, fz0, fx1, fz1, -1e9, 1e9, b.id, 6.0, hit, true);
        if (s2 >= 0 && seg < 0 && hit.owner !== b.id) this.events.push({ type: 'hop', bike: b, owner: hit.owner });
      }

      // Collapse zone
      if (this.zone.active) {
        const dz = Math.hypot(b.x - this.zone.cx, b.z - this.zone.cz);
        if (dz > this.zone.r) { this.kill(b, 'zone', -1); continue; }
      }

      // Near misses / trail surfing (charges boost)
      const d = this.grid.nearest(fx1, fz1, 2.6, yLo, yHi, b.id, near);
      b.nearDist = d;
      if (d < 2.6) {
        b.boost = Math.min(1, b.boost + (1 - d / 2.6) * 0.5 * dt);
        b.lastThreat = near.owner; b.lastThreatTime = this.time;
        if (!b.nearFlag && this.time - b.lastNear > 1.0 && d < 2.0) {
          b.nearFlag = true; b.lastNear = this.time;
          this.events.push({ type: 'nearMiss', bike: b, owner: near.owner, dist: d, x: near.x, y: near.base, z: near.z });
        }
        if (d < 1.6) this.events.push({ type: 'grind', bike: b, x: near.x, y: near.base, z: near.z });
      } else if (d > 3.4) b.nearFlag = false;

      const got = this.pickups.tryCollect(b);
      if (got) this.applyPickup(b, got);
    }

    // Bike vs bike bumps
    const bs = this.bikes;
    for (let i = 0; i < bs.length; i++) {
      const a = bs[i];
      if (!a.alive) continue;
      for (let j = i + 1; j < bs.length; j++) {
        const c = bs[j];
        if (!c.alive) continue;
        const dx = c.x - a.x, dz = c.z - a.z;
        const d2 = dx * dx + dz * dz;
        if (d2 < 1.3 * 1.3 && Math.abs(c.y - a.y) < 1.2) {
          const d = Math.sqrt(d2) || 0.01;
          const push = (1.3 - d) / 2;
          a.x -= (dx / d) * push; a.z -= (dz / d) * push;
          c.x += (dx / d) * push; c.z += (dz / d) * push;
          a.speed *= 0.93; c.speed *= 0.93;
          a.lastThreat = c.id; a.lastThreatTime = this.time;
          c.lastThreat = a.id; c.lastThreatTime = this.time;
          if (!a._bump || this.time - a._bump > 0.25) {
            a._bump = this.time;
            this.events.push({ type: 'bump', a, b: c, x: (a.x + c.x) / 2, y: (a.y + c.y) / 2, z: (a.z + c.z) / 2 });
          }
        }
      }
    }
  }

  // Put a fallen rider back on the arena, ghosted for a moment.
  recover(b) {
    const s = b.lastSafe;
    b.recoveries--;
    const fromX = b.x, fromZ = b.z;
    b.x = b.px = s.x; b.z = b.pz = s.z; b.y = b.py = s.y;
    b.h = b.ph = Math.atan2(this.zone.cx - s.x, this.zone.cz - s.z);
    b.vy = 0; b.grounded = true; b.speed = 24; b.airTime = 0;
    b.phase = Math.max(b.phase, 2.2);
    b.invuln = 0.5;
    b.trailGap = true;
    this.events.push({ type: 'recover', bike: b, fromX, fromZ, x: b.x, y: b.y, z: b.z });
  }

  applyPickup(b, got) {
    const def = POWERUPS[got.type];
    b.match.powerups++;
    switch (got.type) {
      case 'boost': b.boost = 1; break;
      case 'phase': b.phase = def.duration; break;
      case 'overdrive': b.overdrive = def.duration; b.boost = 1; break;
      case 'shield': b.shield = def.duration; break;
      case 'longline': b.longline = def.duration; break;
      case 'pulse': this.emp(b); break;
      default: break;
    }
    this.events.push({ type: 'pickup', bike: b, kind: got.type, x: got.x, y: got.y, z: got.z });
  }

  emp(src) {
    let cut = 0;
    for (const o of this.bikes) {
      if (o === src) continue;
      cut += o.trail.cut(src.x, src.z, EMP_RADIUS);
      if (o.alive) {
        const d = Math.hypot(o.x - src.x, o.z - src.z);
        if (d < EMP_RADIUS) { o.stun = 1.1; o.speed *= 0.65; o.lastThreat = src.id; o.lastThreatTime = this.time; }
      }
    }
    this.events.push({ type: 'emp', bike: src, cut, x: src.x, y: src.y, z: src.z, radius: EMP_RADIUS });
  }

  kill(b, cause, killer, hx, hz) {
    if (!b.alive) return;
    // Pressure credit: forcing someone off the edge / into the zone / into their own trail.
    if ((cause === 'fall' || cause === 'zone' || cause === 'self') && killer < 0) {
      if (b.lastThreat >= 0 && b.lastThreat !== b.id && this.time - b.lastThreatTime < 2.2) killer = b.lastThreat;
    }
    b.alive = false;
    b.deathTime = this.time;
    b.deathCause = cause;
    b.round.killedBy = killer;
    this.events.push({
      type: 'death', bike: b, cause, killer,
      x: hx ?? b.x, y: b.y, z: hz ?? b.z,
      vx: Math.sin(b.h) * b.speed, vy: b.vy, vz: Math.cos(b.h) * b.speed,
      airborne: !b.grounded,
    });
  }
}
