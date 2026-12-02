// Rider entity: physics state, power-ups, model and trail.
import * as THREE from 'three';
import { BikeModel } from './bikeModel.js';
import { Trail } from './trail.js';
import { clamp, damp, lerp } from '../core/utils.js';

export const PHYS = {
  base: 30,
  boost: 45,
  brake: 19,
  overdrive: 50,
  turnBase: 2.3,
  turnBrake: 3.35,
  turnBoost: 1.85,
  gravity: 26,
  jumpV: 10.5,
  jumpCooldown: 1.6,
  boostDrain: 0.26,
  boostRegen: 0.1,
  padSpeed: 55,
  jumpPadV: 16.5,
  frontReach: 1.2,
  rearReach: 0.95,
};

export class Bike {
  constructor({ id, name, paint, style, trailStyle, isPlayer, scene, quality }) {
    this.id = id;
    this.name = name;
    this.paint = paint;
    this.style = style;
    this.isPlayer = isPlayer;
    this.scene = scene;
    this.model = new BikeModel({ paint, style, quality });
    scene.add(this.model.root);
    this.trail = new Trail(this, paint.trail, trailStyle, scene, quality);
    this.color = new THREE.Color(paint.trail);
    this.input = { steer: 0, boost: false, brake: false, jump: false, analog: false };
    this.brain = null;
    this.match = { score: 0, kills: 0, deaths: 0, roundsWon: 0, nearMisses: 0, hops: 0, powerups: 0, bestMulti: 0 };
    this.reset();
  }

  reset() {
    this.x = 0; this.y = 0; this.z = 0; this.h = 0;
    this.px = 0; this.py = 0; this.pz = 0; this.ph = 0;
    this.speed = 0; this.vy = 0;
    this.grounded = true;
    this.alive = true;
    this.boost = 1;
    this.boosting = false;
    this.jumpCd = 0;
    this.steerSm = 0;
    this.lean = 0;
    this.pitch = 0;
    this.airTime = 0;
    this.phase = 0; this.overdrive = 0; this.shield = 0; this.longline = 0; this.stun = 0; this.invuln = 0;
    this.padBoost = 0; this.padCd = 0; this.recoveries = 1; this.lastSafe = null; this.safeTimer = 0;
    this.leftGround = false; this.takeoffVy = 0; this.trailGap = false;
    this.nearFlag = false; this.lastNear = -10; this.nearDist = Infinity;
    this.lastThreat = -1; this.lastThreatTime = -10;
    this.round = { kills: 0, multiTimer: 0, multi: 0, spawnTime: 0, killedBy: -1 };
    this.deathTime = 0;
    this.deathCause = '';
    this.revving = 0;
  }

  spawn(sp, time) {
    const killedBy = this.round ? this.round.killedBy : -1;
    this.reset();
    this.lastKiller = killedBy;
    this.x = this.px = sp.x;
    this.z = this.pz = sp.z;
    this.y = this.py = sp.y || 0;
    this.h = this.ph = sp.h;
    this.round.spawnTime = time;
    this.trail.reset();
    this.model.root.visible = true;
    this.model.root.position.set(this.x, this.y, this.z);
    this.model.root.rotation.y = this.h;
    this.model.update(0, { speed: 0, lean: 0, pitch: 0, boost: 0, time, phase: false, shield: false });
  }

  get fx() { return Math.sin(this.h); }
  get fz() { return Math.cos(this.h); }

  setPaint(paint) {
    this.paint = paint;
    this.color.set(paint.trail);
    this.model.setPaint(paint);
    this.trail.setColor(paint.trail);
  }

  // One physics step. Returns nothing; collisions are resolved by the simulation.
  integrate(dt, arena, racing) {
    this.px = this.x; this.py = this.y; this.pz = this.z; this.ph = this.h;
    const inp = this.input;
    const steer = clamp(inp.steer, -1, 1);
    if (inp.analog) this.steerSm = damp(this.steerSm, steer, 18, dt);
    else {
      const rate = Math.sign(steer) !== Math.sign(this.steerSm) && steer !== 0 ? 14 : steer === 0 ? 10 : 7;
      this.steerSm += clamp(steer - this.steerSm, -rate * dt, rate * dt);
    }

    this.phase = Math.max(0, this.phase - dt);
    this.overdrive = Math.max(0, this.overdrive - dt);
    this.shield = Math.max(0, this.shield - dt);
    this.longline = Math.max(0, this.longline - dt);
    this.stun = Math.max(0, this.stun - dt);
    this.invuln = Math.max(0, this.invuln - dt);
    this.padBoost = Math.max(0, this.padBoost - dt);
    this.padCd = Math.max(0, this.padCd - dt);
    const G = PHYS.gravity * (arena.gravity || 1);
    this.jumpCd = Math.max(0, this.jumpCd - dt);

    if (!racing) {
      this.speed = damp(this.speed, 0, 6, dt);
      this.revving = inp.boost ? 1 : 0;
      this.boosting = false;
      return;
    }

    const canBoost = this.overdrive > 0 || this.boost > 0.015;
    const boosting = inp.boost && canBoost && !inp.brake && this.stun <= 0;
    const wasBoosting = this.boosting;
    this.boosting = boosting;
    this.boostStarted = boosting && !wasBoosting;
    let target = PHYS.base;
    if (inp.brake) target = PHYS.brake;
    else if (boosting) target = this.overdrive > 0 ? PHYS.overdrive : PHYS.boost;
    if (this.padBoost > 0) target = Math.max(target, PHYS.padSpeed);
    if (this.stun > 0) target *= 0.55;
    const rate = target > this.speed ? (this.padBoost > 0 ? 6 : boosting ? 3.6 : 1.6) : 2.2;
    this.speed = damp(this.speed, target, rate, dt);
    if (boosting && this.overdrive <= 0) this.boost = Math.max(0, this.boost - PHYS.boostDrain * dt);
    else if (!boosting) this.boost = Math.min(1, this.boost + PHYS.boostRegen * dt);

    let turn = inp.brake ? PHYS.turnBrake : boosting ? PHYS.turnBoost : PHYS.turnBase;
    if (!this.grounded) turn *= 0.45;
    this.h -= this.steerSm * turn * dt;

    this.x += Math.sin(this.h) * this.speed * dt;
    this.z += Math.cos(this.h) * this.speed * dt;

    // Vertical: follow ground, launch off lips, ballistic flight, landing.
    this.landed = 0;
    this.jumped = false;
    this.leftGround = false;
    if (this.grounded) {
      const g = arena.groundAt(this.x, this.z, this.y);
      if (g === null) {
        this.grounded = false;
      } else {
        const predicted = this.y + this.vy * dt - 0.5 * G * dt * dt;
        if (g < predicted - 0.03) {
          this.grounded = false;
        } else {
          // Follow the ground. Steps (side-entering a ramp, small ledges) must not turn into launches,
          // so the vertical speed is limited to what a real slope would give.
          this.vy = clamp((g - this.y) / dt, -25, this.speed * 0.42);
          this.y = g;
        }
      }
      if (this.grounded && inp.jump && this.jumpCd <= 0) {
        this.vy = Math.max(this.vy, 0) + PHYS.jumpV;
        this.grounded = false;
        this.jumpCd = PHYS.jumpCooldown;
        this.jumped = true;
      }
      if (!this.grounded) {
        this.airTime = 0;
        this.takeoffVy = this.vy;
        if (!this.jumped) this.leftGround = true; // rode off a lip / ramp / ledge
      }
    }
    if (!this.grounded) {
      this.airTime += dt;
      this.vy -= G * dt;
      this.y += this.vy * dt;
      const g = arena.groundAt(this.x, this.z, Math.max(this.py, this.y) + 0.05);
      if (g !== null && this.y <= g && this.vy <= 0) {
        this.landed = -this.vy;
        this.y = g;
        this.vy = 0;
        this.grounded = true;
      }
    }
    inp.jump = false;
  }

  // Visual smoothing & model update, once per frame.
  updateVisual(dt, time) {
    const sf = clamp(this.speed / PHYS.base, 0, 1.6);
    const targetLean = this.grounded ? this.steerSm * 0.55 * Math.min(1, sf) * (this.input.brake ? 1.25 : 1) : this.steerSm * 0.2;
    this.lean = damp(this.lean, targetLean, 7, dt);
    let targetPitch = 0;
    if (!this.grounded) targetPitch = -clamp(this.vy / Math.max(8, this.speed), -0.5, 0.5) * 0.7;
    else targetPitch = -clamp(this.vy / Math.max(8, this.speed), -0.4, 0.4) * 0.9;
    if (this.boosting && this.grounded) targetPitch -= 0.025;
    this.pitch = damp(this.pitch, targetPitch, 9, dt);
    const r = this.model.root;
    r.position.set(this.x, this.y, this.z);
    r.rotation.y = this.h;
    this.model.update(dt, {
      speed: this.speed, lean: this.lean, pitch: this.pitch,
      boost: this.boosting ? 1 : this.revving * 0.4, time,
      phase: this.phase > 0, shield: this.shield > 0,
    });
  }

  trailMaxLen(base) { return this.longline > 0 ? base * 2 : base; }

  dispose() {
    this.scene.remove(this.model.root);
    this.model.dispose();
    this.trail.dispose();
  }
}

export const lerpAngleSafe = lerp;
