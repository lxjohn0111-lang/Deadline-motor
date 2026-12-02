// Camera rig: chase cam with speed FOV, lean roll and trauma shake; plus intro, spectate, kill-cam, orbit, garage.
import * as THREE from 'three';
import { clamp, damp, dampAngle, smoothstep } from '../core/utils.js';
import { PHYS } from '../entities/bike.js';

export class CameraRig {
  constructor(camera) {
    this.camera = camera;
    this.mode = 'orbit';
    this.pos = new THREE.Vector3(0, 40, 80);
    this.look = new THREE.Vector3();
    this.heading = 0;
    this.camY = 3;
    this.trauma = 0;
    this.time = 0;
    this.fov = 70;
    this.baseFov = 70;
    this.roll = 0;
    this.shakeEnabled = true;
    this.orbitAngle = 0;
    this.lookBackBlend = 0;
    this._tmp = new THREE.Vector3();
    this._tmp2 = new THREE.Vector3();
  }

  addTrauma(v) { this.trauma = Math.min(1, this.trauma + v); }

  snapBehind(bike) {
    this.heading = bike.h;
    this.camY = bike.y + 2.4;
    this.pos.set(bike.x - Math.sin(bike.h) * 6.4, this.camY, bike.z - Math.cos(bike.h) * 6.4);
    this.look.set(bike.x + Math.sin(bike.h) * 8, bike.y + 1.1, bike.z + Math.cos(bike.h) * 8);
  }

  chaseTarget(bike, lookBack, dt) {
    const sf = clamp((bike.speed - PHYS.base * 0.6) / (PHYS.boost - PHYS.base * 0.6), 0, 1.4);
    this.heading = dampAngle(this.heading, bike.h, bike.grounded ? 6.5 : 3.5, dt);
    this.lookBackBlend = damp(this.lookBackBlend, lookBack ? 1 : 0, 14, dt);
    // big air: pull back, rise and swing to the side for a cinematic angle
    const air = bike.grounded ? 0 : clamp((bike.airTime - 0.2) / 0.8, 0, 1);
    this.airBlend = damp(this.airBlend || 0, air, air > (this.airBlend || 0) ? 3 : 5, dt);
    const ab = this.airBlend;
    const dist = 6.1 + sf * 1.3 + (bike.boosting ? 0.6 : 0) + ab * 5.5;
    const height = 2.3 + (bike.grounded ? 0 : 0.4) + ab * 2.8;
    this.camY = damp(this.camY, bike.y + height, bike.grounded ? 7 : 3, dt);
    const swing = ab * 0.5;
    const fx = Math.sin(this.heading + swing), fz = Math.cos(this.heading + swing);
    const lb = this.lookBackBlend;
    const back = dist * (1 - 2 * lb);
    const px = bike.x - fx * back;
    const pz = bike.z - fz * back;
    this.pos.set(px, this.camY + lb * 0.3, pz);
    const ahead = 9 * (1 - 2 * lb);
    this.look.set(bike.x + fx * ahead, bike.y + 1.05, bike.z + fz * ahead);
    this.roll = damp(this.roll, -bike.lean * 0.28 * (1 - lb), 6, dt);
    const fovTarget = this.baseFov + sf * 9 + (bike.boosting || bike.padBoost > 0 ? 6 : 0) + (bike.overdrive > 0 ? 4 : 0) + ab * 6;
    this.fov = damp(this.fov, fovTarget, 4, dt);
  }

  update(dt, ctx) {
    this.time += dt;
    const cam = this.camera;
    switch (this.mode) {
      case 'chase':
      case 'spectate':
        if (ctx.bike) this.chaseTarget(ctx.bike, ctx.lookBack, dt);
        break;
      case 'intro': {
        // Swoop from a high establishing shot down behind the rider.
        const b = ctx.bike;
        const t = smoothstep(0, 1, ctx.t);
        this.heading = b.h;
        const fx = Math.sin(b.h), fz = Math.cos(b.h);
        const ang = b.h + (1 - t) * 1.6;
        const hiX = b.x - Math.sin(ang) * 34, hiZ = b.z - Math.cos(ang) * 34, hiY = b.y + 22;
        const loX = b.x - fx * 6.4, loZ = b.z - fz * 6.4, loY = b.y + 2.4;
        this.pos.set(hiX + (loX - hiX) * t, hiY + (loY - hiY) * t, hiZ + (loZ - hiZ) * t);
        this.look.set(b.x + fx * 9 * t, b.y + 1 + (1 - t) * 0.5, b.z + fz * 9 * t);
        this.camY = this.pos.y;
        this.roll = 0;
        this.fov = damp(this.fov, this.baseFov, 4, dt);
        break;
      }
      case 'killcam': {
        this.orbitAngle += dt * 0.55;
        const p = ctx.point;
        const r = 10;
        this.pos.set(p.x + Math.sin(this.orbitAngle) * r, p.y + 4.2, p.z + Math.cos(this.orbitAngle) * r);
        this.look.lerp(this._tmp.set(p.x, p.y + 0.8, p.z), 1 - Math.exp(-8 * dt));
        this.roll = damp(this.roll, 0, 4, dt);
        this.fov = damp(this.fov, 58, 3, dt);
        break;
      }
      case 'orbit': {
        this.orbitAngle += dt * 0.06;
        const r = ctx.radius || 120;
        const target = this._tmp.set(Math.sin(this.orbitAngle) * r, ctx.height || 48, Math.cos(this.orbitAngle) * r);
        this.pos.lerp(target, 1 - Math.exp(-1.5 * dt));
        this.look.lerp(this._tmp2.set(0, 0, 0), 1 - Math.exp(-2 * dt));
        this.roll = damp(this.roll, 0, 3, dt);
        this.fov = damp(this.fov, 55, 2, dt);
        break;
      }
      case 'garage': {
        this.orbitAngle += dt * 0.25;
        const c = ctx.center;
        const r = 4.6;
        const a = this.orbitAngle;
        const target = this._tmp.set(c.x + Math.sin(a) * r, c.y + 1.5, c.z + Math.cos(a) * r);
        this.pos.lerp(target, 1 - Math.exp(-4 * dt));
        // shift the bike to the left side of the screen (UI panel is on the right)
        const right = this._tmp2.set(Math.cos(a), 0, -Math.sin(a)).multiplyScalar(1.45);
        const lookT = right.add(new THREE.Vector3(c.x, c.y + 0.75, c.z));
        this.look.lerp(lookT, 1 - Math.exp(-5 * dt));
        this.roll = 0;
        this.fov = damp(this.fov, 50, 4, dt);
        break;
      }
      default: break;
    }

    // Trauma shake
    this.trauma = Math.max(0, this.trauma - dt * 1.4);
    const s = this.shakeEnabled ? this.trauma * this.trauma : 0;
    const t = this.time;
    const ox = (Math.sin(t * 37.1) + Math.sin(t * 23.3) * 0.5) * s * 0.35;
    const oy = (Math.sin(t * 41.7) + Math.sin(t * 19.1) * 0.5) * s * 0.3;
    const speedJitter = ctx.bike && this.mode === 'chase' ? clamp((ctx.bike.speed - 32) / 20, 0, 1) * 0.02 : 0;
    cam.position.set(this.pos.x + ox + Math.sin(t * 61) * speedJitter, this.pos.y + oy + Math.sin(t * 53) * speedJitter, this.pos.z);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.look);
    cam.rotateZ(this.roll + Math.sin(t * 29.3) * s * 0.04);
    if (Math.abs(cam.fov - this.fov) > 0.01) {
      cam.fov = this.fov;
      cam.updateProjectionMatrix();
    }
  }
}
