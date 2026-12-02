// Particle / VFX systems: point sprites (additive + smoke), streak sparks, shards, shockwaves, flashes, debris.
import * as THREE from 'three';
import { softDotTexture, smokeTexture, flareTexture } from './textures.js';
import { rand } from '../core/utils.js';

const PT_VERT = /* glsl */`
attribute float aSize; attribute float aAlpha; attribute vec3 aColor;
uniform float uScale;
varying float vAlpha; varying vec3 vColor;
void main() {
  vAlpha = aAlpha; vColor = aColor;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uScale / max(0.1, -mv.z);
  if (aAlpha <= 0.0) gl_PointSize = 0.0;
}`;
const PT_FRAG = /* glsl */`
uniform sampler2D uTex;
varying float vAlpha; varying vec3 vColor;
void main() {
  vec4 t = texture2D(uTex, gl_PointCoord);
  gl_FragColor = vec4(vColor * t.rgb, t.a * vAlpha);
  #include <colorspace_fragment>
}`;

class PointPool {
  constructor(max, tex, blending, scene) {
    this.max = max;
    this.n = 0;
    this.pos = new Float32Array(max * 3);
    this.vel = new Float32Array(max * 3);
    this.col = new Float32Array(max * 3);
    this.size = new Float32Array(max);
    this.alpha = new Float32Array(max);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.s0 = new Float32Array(max);
    this.s1 = new Float32Array(max);
    this.a0 = new Float32Array(max);
    this.drag = new Float32Array(max);
    this.grav = new Float32Array(max);
    this.cursor = 0;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    this.geo = g;
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uTex: { value: tex }, uScale: { value: 500 } },
      vertexShader: PT_VERT, fragmentShader: PT_FRAG,
      transparent: true, depthWrite: false, blending,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
    scene.add(this.points);
  }

  spawn(x, y, z, vx, vy, vz, life, s0, s1, r, g, b, a0 = 1, drag = 1, grav = 0) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    const k = i * 3;
    this.pos[k] = x; this.pos[k + 1] = y; this.pos[k + 2] = z;
    this.vel[k] = vx; this.vel[k + 1] = vy; this.vel[k + 2] = vz;
    this.col[k] = r; this.col[k + 1] = g; this.col[k + 2] = b;
    this.life[i] = life; this.maxLife[i] = life;
    this.s0[i] = s0; this.s1[i] = s1; this.a0[i] = a0;
    this.drag[i] = drag; this.grav[i] = grav;
    this.size[i] = s0; this.alpha[i] = a0;
  }

  update(dt) {
    let any = false;
    for (let i = 0; i < this.max; i++) {
      if (this.life[i] <= 0) { if (this.alpha[i] !== 0) { this.alpha[i] = 0; any = true; } continue; }
      any = true;
      this.life[i] -= dt;
      const t = 1 - Math.max(0, this.life[i]) / this.maxLife[i];
      const k = i * 3;
      const dr = Math.exp(-this.drag[i] * dt);
      this.vel[k] *= dr; this.vel[k + 1] = this.vel[k + 1] * dr - this.grav[i] * dt; this.vel[k + 2] *= dr;
      this.pos[k] += this.vel[k] * dt; this.pos[k + 1] += this.vel[k + 1] * dt; this.pos[k + 2] += this.vel[k + 2] * dt;
      this.size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * t;
      this.alpha[i] = this.life[i] <= 0 ? 0 : this.a0[i] * (1 - t) * Math.min(1, t * 12 + 0.2);
    }
    if (any) {
      const a = this.geo.attributes;
      a.position.needsUpdate = true; a.aColor.needsUpdate = true; a.aSize.needsUpdate = true; a.aAlpha.needsUpdate = true;
    }
  }
}

// Velocity-stretched spark streaks.
class SparkPool {
  constructor(max, scene) {
    this.max = max;
    this.cursor = 0;
    this.p = new Float32Array(max * 3);
    this.v = new Float32Array(max * 3);
    this.c = new Float32Array(max * 3);
    this.life = new Float32Array(max);
    this.maxLife = new Float32Array(max);
    this.pos = new Float32Array(max * 6);
    this.col = new Float32Array(max * 6);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo = g;
    this.lines = new THREE.LineSegments(g, new THREE.LineBasicMaterial({
      vertexColors: true, transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    }));
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 6;
    scene.add(this.lines);
  }
  spawn(x, y, z, vx, vy, vz, life, r, g, b) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % this.max;
    const k = i * 3;
    this.p[k] = x; this.p[k + 1] = y; this.p[k + 2] = z;
    this.v[k] = vx; this.v[k + 1] = vy; this.v[k + 2] = vz;
    this.c[k] = r; this.c[k + 1] = g; this.c[k + 2] = b;
    this.life[i] = life; this.maxLife[i] = life;
  }
  update(dt, groundAt) {
    for (let i = 0; i < this.max; i++) {
      const k = i * 3, o = i * 6;
      if (this.life[i] <= 0) {
        if (this.col[o] !== 0 || this.col[o + 3] !== 0) this.col.fill(0, o, o + 6);
        continue;
      }
      this.life[i] -= dt;
      this.v[k] *= 0.985; this.v[k + 2] *= 0.985;
      this.v[k + 1] -= 18 * dt;
      this.p[k] += this.v[k] * dt; this.p[k + 1] += this.v[k + 1] * dt; this.p[k + 2] += this.v[k + 2] * dt;
      if (groundAt) {
        const g = groundAt(this.p[k], this.p[k + 2], this.p[k + 1] + 0.5);
        if (g !== null && this.p[k + 1] < g) { this.p[k + 1] = g; this.v[k + 1] *= -0.35; this.v[k] *= 0.6; this.v[k + 2] *= 0.6; }
      }
      const t = Math.max(0, this.life[i]) / this.maxLife[i];
      const st = 0.022;
      this.pos[o] = this.p[k]; this.pos[o + 1] = this.p[k + 1]; this.pos[o + 2] = this.p[k + 2];
      this.pos[o + 3] = this.p[k] - this.v[k] * st; this.pos[o + 4] = this.p[k + 1] - this.v[k + 1] * st; this.pos[o + 5] = this.p[k + 2] - this.v[k + 2] * st;
      const b = t * t * 3;
      this.col[o] = this.c[k] * b; this.col[o + 1] = this.c[k + 1] * b; this.col[o + 2] = this.c[k + 2] * b;
      this.col[o + 3] = this.c[k] * b * 0.2; this.col[o + 4] = this.c[k + 1] * b * 0.2; this.col[o + 5] = this.c[k + 2] * b * 0.2;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.color.needsUpdate = true;
  }
}

export class FX {
  constructor(scene, quality) {
    this.scene = scene;
    this.q = quality;
    const mult = quality.particles;
    this.glow = new PointPool(Math.floor(2600 * mult), softDotTexture(), THREE.AdditiveBlending, scene);
    this.smoke = new PointPool(Math.floor(900 * mult), smokeTexture(), THREE.NormalBlending, scene);
    this.sparks = new SparkPool(Math.floor(1400 * mult), scene);
    this.groundAt = null;

    // Glowing shards
    this.shardMax = 240;
    this.shardGeo = new THREE.TetrahedronGeometry(0.16);
    this.shardMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    this.shards = new THREE.InstancedMesh(this.shardGeo, this.shardMat, this.shardMax);
    this.shards.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    this.shards.frustumCulled = false;
    this.shardData = [];
    for (let i = 0; i < this.shardMax; i++) {
      this.shardData.push({ life: 0, p: new THREE.Vector3(), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), s: 1 });
      this.shards.setColorAt(i, new THREE.Color(0, 0, 0));
    }
    this.shardCursor = 0;
    scene.add(this.shards);

    // Shockwave rings
    this.rings = [];
    const ringGeo = new THREE.RingGeometry(0.7, 1, 64).rotateX(-Math.PI / 2);
    for (let i = 0; i < 8; i++) {
      const m = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({
        color: 0xffffff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide,
      }));
      m.visible = false;
      m.renderOrder = 4;
      scene.add(m);
      this.rings.push({ mesh: m, life: 0, max: 1, r0: 1, r1: 10, color: new THREE.Color() });
    }

    // Flash sprites
    this.flashes = [];
    for (let i = 0; i < 6; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({
        map: flareTexture(), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0,
      }));
      s.visible = false;
      s.renderOrder = 7;
      scene.add(s);
      this.flashes.push({ sprite: s, life: 0, max: 1, size: 1 });
    }

    // Explosion lights (fixed count so shaders never recompile)
    this.lights = [];
    const nLights = quality.bikeLights ? 2 : 1;
    for (let i = 0; i < nLights; i++) {
      const l = new THREE.PointLight(0xffaa66, 0, 40, 1.6);
      scene.add(l);
      this.lights.push({ light: l, life: 0, max: 1, peak: 0 });
    }

    // Tumbling debris (cloned bike parts)
    this.debris = [];
    this._m = new THREE.Matrix4();
    this._q = new THREE.Quaternion();
    this._s = new THREE.Vector3();
  }

  setViewport(height, fov) {
    const scale = height / (2 * Math.tan((fov * Math.PI) / 360));
    this.glow.mat.uniforms.uScale.value = scale;
    this.smoke.mat.uniforms.uScale.value = scale;
  }

  // ---------- Emitters ----------
  sparkBurst(x, y, z, color, count = 20, speed = 10, dir = null) {
    const c = color;
    const n = Math.ceil(count * this.q.particles);
    for (let i = 0; i < n; i++) {
      let vx = rand(-1, 1), vy = rand(0.2, 1.2), vz = rand(-1, 1);
      if (dir) { vx = vx * 0.5 + dir.x; vy = vy * 0.5 + (dir.y || 0.4); vz = vz * 0.5 + dir.z; }
      const s = speed * rand(0.4, 1.2);
      const warm = Math.random() < 0.5;
      this.sparks.spawn(x, y, z, vx * s, vy * s, vz * s, rand(0.25, 0.8),
        warm ? 1.4 : c.r * 1.5 + 0.3, warm ? 0.9 : c.g * 1.5 + 0.3, warm ? 0.5 : c.b * 1.5 + 0.3);
    }
  }

  grindSparks(x, y, z, color, vx, vz) {
    for (let i = 0; i < 2; i++) {
      this.sparks.spawn(x, y + 0.2, z, vx * 0.4 + rand(-3, 3), rand(1, 5), vz * 0.4 + rand(-3, 3), rand(0.2, 0.5),
        color.r * 1.2 + 0.5, color.g * 1.2 + 0.4, color.b * 1.2 + 0.3);
    }
  }

  explosion(x, y, z, color, big = 1) {
    const c = color;
    const q = this.q.particles;
    // core fireball
    for (let i = 0; i < 55 * q * big; i++) {
      const a = Math.random() * Math.PI * 2, e = rand(-0.2, 1);
      const s = rand(3, 13) * big;
      this.glow.spawn(x, y + 0.8, z, Math.cos(a) * s * Math.cos(e), Math.sin(e) * s + 2, Math.sin(a) * s * Math.cos(e),
        rand(0.4, 1.1), rand(1.2, 2.2) * big, rand(3, 5.5) * big,
        1.6 + Math.random() * 0.4, 0.55 + Math.random() * 0.3, 0.18, 1, 2.6, -1.5);
    }
    // colored energy burst
    for (let i = 0; i < 45 * q * big; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = rand(8, 22) * big;
      this.glow.spawn(x, y + 0.7, z, Math.cos(a) * s, rand(0, 7), Math.sin(a) * s, rand(0.3, 0.8), rand(0.5, 0.9), 0.1,
        c.r * 3, c.g * 3, c.b * 3, 1, 1.8, 6);
    }
    // smoke column
    for (let i = 0; i < 26 * q * big; i++) {
      this.smoke.spawn(x + rand(-1, 1), y + rand(0.5, 2), z + rand(-1, 1), rand(-2.5, 2.5), rand(2, 6), rand(-2.5, 2.5),
        rand(1.6, 3.2), rand(1.5, 2.5) * big, rand(6, 9) * big, 0.05, 0.05, 0.06, 0.55, 0.9, -0.8);
    }
    this.sparkBurst(x, y + 0.8, z, c, 90 * big, 24 * big);
    this.shardBurst(x, y + 0.8, z, c, Math.floor(26 * big));
    this.ring(x, y + 0.06, z, c, 0.55, 1, 18 * big);
    this.ring(x, y + 0.08, z, new THREE.Color(1, 0.7, 0.4), 0.35, 1, 10 * big);
    this.flash(x, y + 1, z, 12 * big, 0.35, new THREE.Color(1, 0.85, 0.6));
    this.flash(x, y + 1, z, 22 * big, 0.6, c);
    this.lightFlash(x, y + 2, z, 0xffa060, 260 * big, 0.9);
  }

  shardBurst(x, y, z, color, n) {
    for (let k = 0; k < n; k++) {
      const i = this.shardCursor;
      this.shardCursor = (this.shardCursor + 1) % this.shardMax;
      const d = this.shardData[i];
      d.life = rand(1.2, 2.4);
      d.max = d.life;
      d.p.set(x, y, z);
      d.v.set(rand(-1, 1) * 14, rand(3, 14), rand(-1, 1) * 14);
      d.w.set(rand(-15, 15), rand(-15, 15), rand(-15, 15));
      d.s = rand(0.6, 1.8);
      this.shards.setColorAt(i, new THREE.Color(color.r * 4, color.g * 4, color.b * 4));
    }
    this.shards.instanceColor.needsUpdate = true;
  }

  ring(x, y, z, color, life, r0, r1) {
    const r = this.rings.find((q) => q.life <= 0) || this.rings[0];
    r.life = life; r.max = life; r.r0 = r0; r.r1 = r1;
    r.color.copy(color);
    r.mesh.position.set(x, y, z);
    r.mesh.visible = true;
  }

  flash(x, y, z, size, life, color) {
    const f = this.flashes.find((q) => q.life <= 0) || this.flashes[0];
    f.life = life; f.max = life; f.size = size;
    f.sprite.position.set(x, y, z);
    f.sprite.material.color.copy(color);
    f.sprite.visible = true;
  }

  lightFlash(x, y, z, color, intensity, life) {
    if (!this.lights.length) return;
    const l = this.lights.reduce((a, b) => (a.life < b.life ? a : b));
    l.light.position.set(x, y, z);
    l.light.color.set(color);
    l.peak = intensity; l.life = life; l.max = life;
  }

  pickupBurst(x, y, z, color) {
    for (let i = 0; i < 40 * this.q.particles; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = rand(3, 9);
      this.glow.spawn(x, y + 1, z, Math.cos(a) * s, rand(1, 8), Math.sin(a) * s, rand(0.4, 0.9), 0.5, 0.05, color.r * 2.5, color.g * 2.5, color.b * 2.5, 1, 2.5, 4);
    }
    this.ring(x, y + 0.1, z, color, 0.5, 1, 7);
    this.flash(x, y + 1, z, 7, 0.3, color);
  }

  empWave(x, y, z, color, radius) {
    this.ring(x, y + 0.15, z, color, 0.7, 1, radius);
    this.ring(x, y + 0.6, z, new THREE.Color(1, 1, 1), 0.45, 1, radius * 0.7);
    this.flash(x, y + 1, z, 18, 0.4, color);
    this.lightFlash(x, y + 2, z, color.getHex(), 200, 0.6);
    for (let i = 0; i < 70 * this.q.particles; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = rand(20, 40);
      this.glow.spawn(x, y + 0.6, z, Math.cos(a) * s, rand(0, 2), Math.sin(a) * s, rand(0.4, 0.7), 0.7, 0.2, color.r * 2, color.g * 2, color.b * 2, 1, 2.2, 0);
    }
  }

  landingDust(x, y, z, color, impact) {
    const n = Math.min(30, impact * 2.5) * this.q.particles;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = rand(2, 6);
      this.smoke.spawn(x, y + 0.2, z, Math.cos(a) * s, rand(0.2, 1.5), Math.sin(a) * s, rand(0.6, 1.2), 0.8, 2.6, 0.15, 0.16, 0.2, 0.35, 2.5, 0);
    }
    this.sparkBurst(x, y + 0.1, z, color, impact * 2, 7);
    if (impact > 8) this.ring(x, y + 0.05, z, color, 0.35, 0.5, 5);
  }

  // Disintegrate a dead rider's trail into rising motes.
  dissolveTrail(points, color) {
    const step = Math.max(1, Math.floor(points.length / (160 * this.q.particles)));
    for (let i = 0; i < points.length; i += step) {
      const p = points[i];
      for (let k = 0; k < 2; k++) {
        this.glow.spawn(p.x + rand(-0.2, 0.2), p.y + rand(0, 1.5), p.z + rand(-0.2, 0.2), rand(-0.6, 0.6), rand(1, 4), rand(-0.6, 0.6),
          rand(0.6, 1.4), rand(0.25, 0.5), 0.02, color.r * 2.2, color.g * 2.2, color.b * 2.2, 0.9, 1.2, -0.5);
      }
    }
  }

  boostTrail(x, y, z, color) {
    this.glow.spawn(x + rand(-0.1, 0.1), y + 0.6, z + rand(-0.1, 0.1), rand(-0.5, 0.5), rand(0, 0.6), rand(-0.5, 0.5), 0.25, 0.45, 0.05,
      color.r * 2.5, color.g * 2.5, color.b * 2.5, 0.9, 3, 0);
  }

  // Detach bike pieces as physical debris.
  addDebris(object3d, x, y, z, vx, vy, vz) {
    this.scene.add(object3d);
    object3d.position.set(x, y, z);
    this.debris.push({
      obj: object3d, vx, vy, vz,
      wx: rand(-8, 8), wy: rand(-6, 6), wz: rand(-8, 8),
      life: 3.2, burn: 2.4,
    });
  }

  clearDebris() {
    for (const d of this.debris) this.scene.remove(d.obj);
    this.debris.length = 0;
  }

  update(dt) {
    this.glow.update(dt);
    this.smoke.update(dt);
    this.sparks.update(dt, this.groundAt);
    // shards
    let changed = false;
    for (let i = 0; i < this.shardMax; i++) {
      const d = this.shardData[i];
      if (d.life <= 0) {
        if (d.s !== 0) { d.s = 0; this._m.makeScale(0, 0, 0); this.shards.setMatrixAt(i, this._m); changed = true; }
        continue;
      }
      changed = true;
      d.life -= dt;
      d.v.y -= 22 * dt;
      d.p.addScaledVector(d.v, dt);
      if (this.groundAt) {
        const g = this.groundAt(d.p.x, d.p.z, d.p.y + 0.5);
        if (g !== null && d.p.y < g + 0.08) { d.p.y = g + 0.08; d.v.y *= -0.4; d.v.x *= 0.7; d.v.z *= 0.7; d.w.multiplyScalar(0.7); }
      }
      d.r.x += d.w.x * dt; d.r.y += d.w.y * dt; d.r.z += d.w.z * dt;
      this._q.setFromEuler(d.r);
      const sc = d.s * Math.min(1, d.life / 0.5);
      this._s.set(sc, sc, sc);
      this._m.compose(d.p, this._q, this._s);
      this.shards.setMatrixAt(i, this._m);
    }
    if (changed) this.shards.instanceMatrix.needsUpdate = true;
    // rings
    for (const r of this.rings) {
      if (r.life <= 0) { r.mesh.visible = false; continue; }
      r.life -= dt;
      const t = 1 - Math.max(0, r.life) / r.max;
      const e = 1 - Math.pow(1 - t, 3);
      const s = r.r0 + (r.r1 - r.r0) * e;
      r.mesh.scale.set(s, 1, s);
      r.mesh.material.color.copy(r.color).multiplyScalar(3 * (1 - t));
      r.mesh.material.opacity = 1 - t;
    }
    for (const f of this.flashes) {
      if (f.life <= 0) { f.sprite.visible = false; continue; }
      f.life -= dt;
      const t = 1 - Math.max(0, f.life) / f.max;
      const s = f.size * (0.6 + t * 0.6);
      f.sprite.scale.set(s, s, 1);
      f.sprite.material.opacity = (1 - t) * (1 - t);
    }
    for (const l of this.lights) {
      if (l.life <= 0) { l.light.intensity = 0; continue; }
      l.life -= dt;
      const t = Math.max(0, l.life) / l.max;
      l.light.intensity = l.peak * t * t;
    }
    // debris
    for (let i = this.debris.length - 1; i >= 0; i--) {
      const d = this.debris[i];
      d.life -= dt;
      d.vy -= 24 * dt;
      const o = d.obj;
      o.position.x += d.vx * dt; o.position.y += d.vy * dt; o.position.z += d.vz * dt;
      o.rotation.x += d.wx * dt; o.rotation.y += d.wy * dt; o.rotation.z += d.wz * dt;
      if (this.groundAt) {
        const g = this.groundAt(o.position.x, o.position.z, o.position.y + 0.6);
        if (g !== null && o.position.y < g + 0.3 && d.vy < 0) {
          o.position.y = g + 0.3; d.vy *= -0.38; d.vx *= 0.72; d.vz *= 0.72;
          d.wx *= 0.6; d.wy *= 0.6; d.wz *= 0.6;
          if (Math.abs(d.vy) > 2) this.sparkBurst(o.position.x, g + 0.1, o.position.z, new THREE.Color(1, 0.6, 0.3), 10, 6);
        }
      }
      if (d.burn > 0) {
        d.burn -= dt;
        if (Math.random() < 0.6 * this.q.particles) {
          this.glow.spawn(o.position.x, o.position.y + 0.2, o.position.z, rand(-0.5, 0.5), rand(1, 3), rand(-0.5, 0.5), rand(0.3, 0.6), 0.7, 1.4, 1.5, 0.5, 0.15, 0.9, 1, -2);
          this.smoke.spawn(o.position.x, o.position.y + 0.4, o.position.z, rand(-0.4, 0.4), rand(1.5, 3), rand(-0.4, 0.4), rand(1, 2), 0.8, 3, 0.04, 0.04, 0.05, 0.45, 0.8, -0.5);
        }
      }
      if (d.life < 0.6) o.scale.setScalar(Math.max(0.001, d.life / 0.6));
      if (d.life <= 0) {
        this.scene.remove(o);
        this.debris.splice(i, 1);
      }
    }
  }
}
