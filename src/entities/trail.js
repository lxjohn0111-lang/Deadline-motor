// Light trail: a list of points behind a bike rendered as a glowing energy wall + ground glow.
import * as THREE from 'three';

export const TRAIL_HEIGHT = 1.5;
// Shared camera position so walls fade out when they pass right next to / under the camera.
export const TRAIL_SHARED = { uCamPos: { value: new THREE.Vector3() } };
export const TRAIL_SPACING = 0.5;
const MAX_SEGS = 1500;

const WALL_VERT = /* glsl */`
attribute vec2 aT;
varying vec2 vT;
varying vec3 vWorld;
void main() {
  vT = aT;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const WALL_FRAG = /* glsl */`
uniform vec3 uColor; uniform float uTime; uniform float uLen; uniform float uFade; uniform int uStyle; uniform float uBoost;
uniform float uFlash; uniform vec3 uCamPos;
varying vec2 vT; varying vec3 vWorld;
vec3 hsv(float h, float s, float v) { vec3 k = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); return v * mix(vec3(1.0), k, s); }
float h11(float p) { return fract(sin(p * 91.3458) * 47453.5453); }
void main() {
  float d = vT.x; float v = vT.y;
  float tail = smoothstep(uLen, max(uLen - 8.0, 0.0), d);
  float head = smoothstep(0.0, 2.5, d);
  float camFade = smoothstep(1.5, 9.0, distance(uCamPos, vWorld));
  float top = smoothstep(0.82, 0.97, v) * (1.0 - smoothstep(0.985, 1.0, v) * 0.3);
  float bot = smoothstep(0.14, 0.0, v);
  float body = 0.16 + 0.22 * pow(1.0 - v, 2.0);
  float scan = 0.05 * smoothstep(0.4, 0.5, abs(fract(v * 10.0 - uTime * 0.6) - 0.5));
  vec3 col = uColor;
  float a = body + top * 1.7 + bot * 0.7 + scan;
  if (uStyle == 1) {
    float p = pow(0.5 + 0.5 * sin(d * 0.55 - uTime * 16.0), 10.0);
    a += p * 0.9 * (0.4 + v);
  } else if (uStyle == 2) {
    float cell = floor(d * 1.6);
    float bars = step(0.72, fract(d * 1.6)) * step(0.35, h11(cell + floor(uTime * 8.0)));
    float rows = step(0.5, fract(v * 6.0));
    a += bars * rows * 0.7;
  } else if (uStyle == 3) {
    float n = h11(floor(d * 2.0) + floor(uTime * 12.0));
    col = mix(uColor, vec3(1.0, 0.25, 0.05), smoothstep(0.0, 1.0, v) * 0.6);
    a += n * 0.35 * smoothstep(0.3, 1.0, v);
    a *= 0.85 + 0.15 * sin(uTime * 23.0 + d);
  } else if (uStyle == 4) {
    col = hsv(fract(d * 0.012 - uTime * 0.25), 0.75, 1.0);
  }
  float hb = 1.0 + uBoost * 1.2 * exp(-d * 0.08);
  float brightness = 1.3 * hb + uFlash * 2.5;
  float alpha = clamp(a, 0.0, 1.6) * tail * head * uFade * camFade;
  gl_FragColor = vec4(col * brightness * alpha, 1.0);
}`;

const GLOW_VERT = /* glsl */`
attribute vec2 aG;
varying vec2 vG;
void main() { vG = aG; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }`;

const GLOW_FRAG = /* glsl */`
uniform vec3 uColor; uniform float uLen; uniform float uFade; uniform float uStrength;
varying vec2 vG;
void main() {
  float tail = smoothstep(uLen, max(uLen - 8.0, 0.0), vG.x);
  float head = smoothstep(1.0, 9.0, vG.x);
  float a = exp(-vG.y * vG.y * 5.0) * tail * head * uFade * uStrength;
  gl_FragColor = vec4(uColor * a, 1.0);
}`;

export class Trail {
  constructor(owner, color, style, scene, quality) {
    this.owner = owner;
    this.pts = [];
    this.start = 0;
    this.maxLen = 70;
    this.fade = 1;
    this.dissolving = false;
    this.scene = scene;
    this.length = 0;
    this.color = new THREE.Color(color);

    const cap = MAX_SEGS * 4;
    this.wallPos = new Float32Array(cap * 3);
    this.wallT = new Float32Array(cap * 2);
    const idx = new Uint32Array(MAX_SEGS * 6);
    for (let i = 0; i < MAX_SEGS; i++) {
      const a = i * 4;
      idx.set([a, a + 1, a + 2, a + 2, a + 1, a + 3], i * 6);
    }
    this.wallGeo = new THREE.BufferGeometry();
    this.wallGeo.setAttribute('position', new THREE.BufferAttribute(this.wallPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.wallGeo.setAttribute('aT', new THREE.BufferAttribute(this.wallT, 2).setUsage(THREE.DynamicDrawUsage));
    this.wallGeo.setIndex(new THREE.BufferAttribute(idx, 1));
    this.wallGeo.setDrawRange(0, 0);
    this.wallMat = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: this.color }, uTime: { value: 0 }, uLen: { value: 70 }, uFade: { value: 1 }, uStyle: { value: style },
        uBoost: { value: 0 }, uFlash: { value: 0 }, uCamPos: TRAIL_SHARED.uCamPos,
      },
      vertexShader: WALL_VERT, fragmentShader: WALL_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
    });
    this.wall = new THREE.Mesh(this.wallGeo, this.wallMat);
    this.wall.frustumCulled = false;
    this.wall.renderOrder = 3;
    scene.add(this.wall);

    // Bright cap strip on top of the wall so trails read clearly from the chase camera above.
    this.capPos = new Float32Array(cap * 3);
    this.capT = new Float32Array(cap * 2);
    this.capGeo = new THREE.BufferGeometry();
    this.capGeo.setAttribute('position', new THREE.BufferAttribute(this.capPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.capGeo.setAttribute('aT', new THREE.BufferAttribute(this.capT, 2).setUsage(THREE.DynamicDrawUsage));
    this.capGeo.setIndex(new THREE.BufferAttribute(idx, 1));
    this.capGeo.setDrawRange(0, 0);
    this.cap = new THREE.Mesh(this.capGeo, this.wallMat);
    this.cap.frustumCulled = false;
    this.cap.renderOrder = 3;
    scene.add(this.cap);

    this.glowPos = new Float32Array(cap * 3);
    this.glowG = new Float32Array(cap * 2);
    this.glowGeo = new THREE.BufferGeometry();
    this.glowGeo.setAttribute('position', new THREE.BufferAttribute(this.glowPos, 3).setUsage(THREE.DynamicDrawUsage));
    this.glowGeo.setAttribute('aG', new THREE.BufferAttribute(this.glowG, 2).setUsage(THREE.DynamicDrawUsage));
    this.glowGeo.setIndex(new THREE.BufferAttribute(idx, 1));
    this.glowGeo.setDrawRange(0, 0);
    this.glowMat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: this.color }, uLen: { value: 70 }, uFade: { value: 1 }, uStrength: { value: quality.low ? 0.24 : 0.32 } },
      vertexShader: GLOW_VERT, fragmentShader: GLOW_FRAG,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.glow = new THREE.Mesh(this.glowGeo, this.glowMat);
    this.glow.frustumCulled = false;
    this.glow.renderOrder = 1;
    scene.add(this.glow);
  }

  setStyle(style) { this.wallMat.uniforms.uStyle.value = style; }
  setColor(hex) { this.color.set(hex); }

  reset() {
    this.pts.length = 0;
    this.start = 0;
    this.fade = 1;
    this.dissolving = false;
    this.length = 0;
    this.wallGeo.setDrawRange(0, 0);
    this.glowGeo.setDrawRange(0, 0);
    this.capGeo.setDrawRange(0, 0);
  }

  get count() { return this.pts.length - this.start; }
  get head() { return this.pts[this.pts.length - 1]; }

  // Called each physics step with the emitter position (rear wheel contact point).
  emit(x, y, z, startGap = false) {
    const n = this.pts.length;
    if (n - this.start < 2) {
      if (n - this.start === 0) this.pts.push({ x, y, z, d: 0, gap: false });
      this.pts.push({ x, y, z, d: 0, gap: startGap });
      return;
    }
    const prev = this.pts[n - 2];
    const live = this.pts[n - 1];
    const dx = x - prev.x, dz = z - prev.z, dy = y - prev.y;
    const dist = Math.sqrt(dx * dx + dz * dz + dy * dy * 0.25);
    live.x = x; live.y = y; live.z = z;
    live.d = prev.d + dist;
    if (startGap) live.gap = true;
    if (dist >= TRAIL_SPACING) {
      this.pts.push({ x, y, z, d: live.d, gap: false });
    }
  }

  // Remove points beyond maxLen from the head.
  trim(maxLen) {
    this.maxLen = maxLen;
    const n = this.pts.length;
    if (n - this.start < 2) return;
    const headD = this.pts[n - 1].d;
    while (n - this.start > 2 && headD - this.pts[this.start + 1].d > maxLen) this.start++;
    // Interpolate the tail point so the length is exact and the tail slides smoothly.
    const t0 = this.pts[this.start], t1 = this.pts[this.start + 1];
    const over = headD - t0.d - maxLen;
    if (over > 0 && t1.d > t0.d) {
      const k = Math.min(1, over / (t1.d - t0.d));
      t0.x += (t1.x - t0.x) * k; t0.y += (t1.y - t0.y) * k; t0.z += (t1.z - t0.z) * k; t0.d += (t1.d - t0.d) * k;
    }
    if (this.start > 600) {
      this.pts.splice(0, this.start);
      this.start = 0;
    }
    this.length = headD - this.pts[this.start].d;
  }

  // EMP: open gaps in the trail within radius r of (x,z). Returns number of segments cut.
  cut(x, z, r) {
    let cut = 0;
    const r2 = r * r;
    for (let i = this.start + 1; i < this.pts.length; i++) {
      const p = this.pts[i];
      const dx = p.x - x, dz = p.z - z;
      if (dx * dx + dz * dz < r2 && !p.gap) { p.gap = true; cut++; }
    }
    return cut;
  }

  updateMesh(time, boost) {
    const u = this.wallMat.uniforms;
    u.uTime.value = time;
    u.uLen.value = Math.max(1, this.length);
    u.uFade.value = this.fade;
    u.uBoost.value = boost;
    u.uFlash.value = Math.max(0, u.uFlash.value - 0.05);
    this.glowMat.uniforms.uLen.value = Math.max(1, this.length);
    this.glowMat.uniforms.uFade.value = this.fade;
    const pts = this.pts;
    const n = pts.length;
    if (n - this.start < 2 || this.fade <= 0.001) {
      this.wallGeo.setDrawRange(0, 0);
      this.glowGeo.setDrawRange(0, 0);
      this.capGeo.setDrawRange(0, 0);
      return;
    }
    const headD = pts[n - 1].d;
    let seg = 0;
    const W = this.wallPos, T = this.wallT, G = this.glowPos, GG = this.glowG, C = this.capPos, CT = this.capT;
    const H = TRAIL_HEIGHT;
    for (let i = this.start + 1; i < n && seg < MAX_SEGS; i++) {
      const b = pts[i];
      if (b.gap) continue;
      const a = pts[i - 1];
      const o = seg * 12, t = seg * 8;
      W[o] = a.x; W[o + 1] = a.y; W[o + 2] = a.z;
      W[o + 3] = a.x; W[o + 4] = a.y + H; W[o + 5] = a.z;
      W[o + 6] = b.x; W[o + 7] = b.y; W[o + 8] = b.z;
      W[o + 9] = b.x; W[o + 10] = b.y + H; W[o + 11] = b.z;
      const da = headD - a.d, db = headD - b.d;
      T[t] = da; T[t + 1] = 0; T[t + 2] = da; T[t + 3] = 1; T[t + 4] = db; T[t + 5] = 0; T[t + 6] = db; T[t + 7] = 1;
      // ground glow quad (perpendicular offsets)
      let px = -(b.z - a.z), pz = b.x - a.x;
      const len = Math.hypot(px, pz) || 1;
      const nx = px / len, nz = pz / len;
      const cw = 0.13;
      C[o] = a.x - nx * cw; C[o + 1] = a.y + H; C[o + 2] = a.z - nz * cw;
      C[o + 3] = a.x + nx * cw; C[o + 4] = a.y + H; C[o + 5] = a.z + nz * cw;
      C[o + 6] = b.x - nx * cw; C[o + 7] = b.y + H; C[o + 8] = b.z - nz * cw;
      C[o + 9] = b.x + nx * cw; C[o + 10] = b.y + H; C[o + 11] = b.z + nz * cw;
      CT[t] = da; CT[t + 1] = 0.93; CT[t + 2] = da; CT[t + 3] = 0.93; CT[t + 4] = db; CT[t + 5] = 0.93; CT[t + 6] = db; CT[t + 7] = 0.93;
      const w = 1.15;
      px = nx * w; pz = nz * w;
      G[o] = a.x - px; G[o + 1] = a.y + 0.03; G[o + 2] = a.z - pz;
      G[o + 3] = a.x + px; G[o + 4] = a.y + 0.03; G[o + 5] = a.z + pz;
      G[o + 6] = b.x - px; G[o + 7] = b.y + 0.03; G[o + 8] = b.z - pz;
      G[o + 9] = b.x + px; G[o + 10] = b.y + 0.03; G[o + 11] = b.z + pz;
      GG[t] = da; GG[t + 1] = -1; GG[t + 2] = da; GG[t + 3] = 1; GG[t + 4] = db; GG[t + 5] = -1; GG[t + 6] = db; GG[t + 7] = 1;
      seg++;
    }
    this.wallGeo.attributes.position.needsUpdate = true;
    this.wallGeo.attributes.aT.needsUpdate = true;
    this.wallGeo.attributes.position.clearUpdateRanges();
    this.wallGeo.attributes.position.addUpdateRange(0, seg * 12);
    this.wallGeo.attributes.aT.clearUpdateRanges();
    this.wallGeo.attributes.aT.addUpdateRange(0, seg * 8);
    this.glowGeo.attributes.position.needsUpdate = true;
    this.glowGeo.attributes.aG.needsUpdate = true;
    this.glowGeo.attributes.position.clearUpdateRanges();
    this.glowGeo.attributes.position.addUpdateRange(0, seg * 12);
    this.glowGeo.attributes.aG.clearUpdateRanges();
    this.glowGeo.attributes.aG.addUpdateRange(0, seg * 8);
    const ca = this.capGeo.attributes;
    ca.position.needsUpdate = true; ca.aT.needsUpdate = true;
    ca.position.clearUpdateRanges(); ca.position.addUpdateRange(0, seg * 12);
    ca.aT.clearUpdateRanges(); ca.aT.addUpdateRange(0, seg * 8);
    this.wallGeo.setDrawRange(0, seg * 6);
    this.glowGeo.setDrawRange(0, seg * 6);
    this.capGeo.setDrawRange(0, seg * 6);
  }

  flash() { this.wallMat.uniforms.uFlash.value = 1; }

  // Sample points along the trail (used for dissolve particles).
  sample(every = 3) {
    const out = [];
    let acc = 0;
    for (let i = this.start + 1; i < this.pts.length; i++) {
      const a = this.pts[i - 1], b = this.pts[i];
      if (b.gap) continue;
      acc += Math.hypot(b.x - a.x, b.z - a.z);
      if (acc >= every) { acc = 0; out.push(b); }
    }
    return out;
  }

  dispose() {
    this.scene.remove(this.wall, this.glow, this.cap);
    this.wallGeo.dispose(); this.glowGeo.dispose(); this.capGeo.dispose();
    this.wallMat.dispose(); this.glowMat.dispose();
  }
}
