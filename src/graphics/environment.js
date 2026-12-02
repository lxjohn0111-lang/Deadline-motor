// Sky dome, distant city far below the floating arenas, cloud deck and image-based lighting.
import * as THREE from 'three';
import { seeded } from '../core/utils.js';
import { windowSkyTexture, wallpaperTexture, spinesTexture, cabinetTexture, checkerTexture, carpetTexture, arcadeScreenTexture, woodTexture } from './looks.js';

const col = (hex) => new THREE.Color(hex);

const SKY_VERT = /* glsl */`
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  gl_Position = p.xyww;
}`;

const SKY_FRAG = /* glsl */`
uniform vec3 uTop; uniform vec3 uMid; uniform vec3 uHorizon; uniform vec3 uGlow;
uniform vec3 uMoonDir; uniform float uMoonSize; uniform float uStars; uniform float uTime; uniform float uAurora; uniform float uSun;
varying vec3 vDir;
float hash(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash(i + vec3(0,0,0)), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 5; i++) { s += a * noise(p); p *= 2.03; a *= 0.5; } return s; }
void main() {
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 c = mix(uHorizon, uMid, smoothstep(0.0, 0.25, h));
  c = mix(c, uTop, smoothstep(0.2, 0.85, h));
  // below horizon: city haze glow
  float below = smoothstep(0.05, -0.25, h);
  c = mix(c, uHorizon * 0.55 + uGlow * 0.18, below);
  c += uGlow * 0.22 * exp(-abs(h) * 18.0);
  // high nebula wisps
  float neb = fbm(d * 3.0 + vec3(0.0, uTime * 0.003, 0.0));
  c += uMid * 0.35 * smoothstep(0.45, 0.85, neb) * smoothstep(0.05, 0.4, h);
  // stars
  vec3 sp = d * 420.0;
  vec3 cell = floor(sp);
  float r = hash(cell);
  float star = step(0.9965 - 0.002 * uStars, r);
  vec3 f = fract(sp) - 0.5;
  float tw = 0.6 + 0.4 * sin(uTime * (1.0 + r * 4.0) + r * 60.0);
  c += star * smoothstep(0.42, 0.0, length(f)) * tw * smoothstep(0.02, 0.3, h) * uStars * vec3(0.9, 0.95, 1.1) * 2.2;
  // moon
  float md = dot(d, normalize(uMoonDir));
  float moon = smoothstep(1.0 - uMoonSize * uMoonSize * 0.5, 1.0 - uMoonSize * uMoonSize * 0.45, md);
  float crater = fbm(d * 160.0);
  vec3 moonCol = vec3(1.0, 0.97, 0.9) * (0.75 + 0.35 * crater) * 2.6;
  if (uSun > 0.5) {
    // low sun: soft warm disc and a wide atmospheric glow
    moonCol = vec3(1.0, 0.78, 0.5) * 3.0;
    c += uGlow * pow(max(md, 0.0), 12.0) * 0.55 + vec3(1.0, 0.6, 0.35) * pow(max(md, 0.0), 220.0) * 0.8;
  }
  c = mix(c, moonCol, moon);
  c += vec3(0.65, 0.7, 0.9) * pow(max(md, 0.0), 900.0) * 0.9;
  c += vec3(0.25, 0.3, 0.45) * pow(max(md, 0.0), 60.0) * 0.25;
  // aurora curtains
  if (uAurora > 0.0) {
    float band = fbm(vec3(d.x * 2.5, uTime * 0.02, d.z * 2.5));
    float curtain = smoothstep(0.15, 0.35, h) * smoothstep(0.7, 0.35, h);
    float waves = pow(abs(sin(d.x * 9.0 + band * 6.0 + uTime * 0.1)), 6.0);
    c += mix(vec3(0.1, 1.0, 0.7), vec3(0.6, 0.2, 1.0), smoothstep(0.2, 0.6, h)) * waves * curtain * band * 0.55 * uAurora;
  }
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class Sky {
  constructor() {
    this.uniforms = {
      uTop: { value: col(0) }, uMid: { value: col(0) }, uHorizon: { value: col(0) }, uGlow: { value: col(0) },
      uMoonDir: { value: new THREE.Vector3(0.3, 0.4, -0.8) }, uMoonSize: { value: 0.04 }, uStars: { value: 1 },
      uTime: { value: 0 }, uAurora: { value: 0 }, uSun: { value: 0 },
    };
    this.mesh = new THREE.Mesh(
      new THREE.SphereGeometry(4000, 48, 24),
      new THREE.ShaderMaterial({
        uniforms: this.uniforms, vertexShader: SKY_VERT, fragmentShader: SKY_FRAG,
        side: THREE.BackSide, depthWrite: false, fog: false,
      }),
    );
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -10;
  }

  applyTheme(t) {
    const u = this.uniforms;
    u.uTop.value.set(t.sky.top);
    u.uMid.value.set(t.sky.mid);
    u.uHorizon.value.set(t.sky.horizon);
    u.uGlow.value.set(t.sky.glow);
    u.uMoonDir.value.set(...t.sky.moon).normalize();
    u.uMoonSize.value = t.sky.moonSize;
    u.uStars.value = t.sky.stars;
    u.uAurora.value = t.sky.aurora || 0;
    u.uSun.value = t.sky.sun || 0;
  }

  update(dt, camera) {
    this.uniforms.uTime.value += dt;
    this.mesh.position.copy(camera.position);
  }
}

// ---------- City far below ----------
const CITY_VERT = /* glsl */`
attribute vec4 aInfo; // x: seed, y: height, z: lit fraction, w: hue
varying vec3 vPos; varying vec3 vNormal2; varying vec4 vInfo; varying vec3 vLocal;
#include <fog_pars_vertex>
void main() {
  vInfo = aInfo;
  vLocal = position;
  vec4 wp = instanceMatrix * vec4(position, 1.0);
  wp = modelMatrix * wp;
  vPos = wp.xyz;
  vNormal2 = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * normal);
  vec4 mvPosition = viewMatrix * wp;
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;

const CITY_FRAG = /* glsl */`
uniform vec3 uTint; uniform float uTime;
varying vec3 vPos; varying vec3 vNormal2; varying vec4 vInfo; varying vec3 vLocal;
#include <fog_pars_fragment>
float h21(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  vec3 n = normalize(vNormal2);
  vec3 base = vec3(0.012, 0.014, 0.022);
  vec3 c = base * (0.6 + 0.4 * max(n.y, 0.0));
  if (abs(n.y) < 0.5) {
    // windows on facades in world space
    float horiz = abs(n.x) > 0.5 ? vPos.z : vPos.x;
    vec2 g = vec2(horiz / 3.2, vPos.y / 3.6);
    vec2 id = floor(g);
    vec2 f = fract(g);
    float win = step(0.18, f.x) * step(f.x, 0.82) * step(0.22, f.y) * step(f.y, 0.78);
    float r = h21(id + vInfo.x * 13.0);
    float lit = step(1.0 - vInfo.z, r);
    float flick = 0.85 + 0.15 * sin(uTime * (0.5 + r * 3.0) + r * 40.0);
    vec3 warm = mix(vec3(1.0, 0.72, 0.4), uTint, vInfo.w);
    vec3 cool = vec3(0.55, 0.75, 1.0);
    vec3 wc = mix(warm, cool, step(0.82, fract(r * 7.13)));
    c += win * lit * wc * 0.95 * flick;
    // roof edge strip
    float top = smoothstep(vInfo.y - 1.2, vInfo.y, vLocal.y * vInfo.y + vInfo.y * 0.5);
  }
  // red aviation light on rooftops
  if (n.y > 0.5 && vInfo.y > 140.0) {
    float blink = step(0.5, fract(uTime * 0.7 + vInfo.x));
    c += vec3(2.0, 0.1, 0.05) * blink * 0.4;
  }
  gl_FragColor = vec4(c, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;

export class City {
  constructor(count = 1400, opts = {}) {
    const inner = opts.inner ?? 160;
    const outer = opts.outer ?? 1700;
    const tall = opts.tall ?? 0;
    this.group = new THREE.Group();
    const rnd = seeded(1337);
    const geo = new THREE.BoxGeometry(1, 1, 1);
    geo.translate(0, 0.5, 0);
    const info = new Float32Array(count * 4);
    this.uniforms = { uTint: { value: new THREE.Color(0xffb26b) }, uTime: { value: 0 } };
    const mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, this.uniforms]),
      vertexShader: CITY_VERT, fragmentShader: CITY_FRAG, fog: true,
    });
    this.uniforms = mat.uniforms;
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const s = new THREE.Vector3();
    const p = new THREE.Vector3();
    const baseY = opts.baseY ?? -520;
    this.key = `${count}|${baseY}|${inner}|${outer}|${tall}`;
    let i = 0;
    // City blocks on a grid with a clear area right under the arena
    while (i < count) {
      const bx = Math.round((rnd() - 0.5) * 60) * 55;
      const bz = Math.round((rnd() - 0.5) * 60) * 55;
      const dist = Math.hypot(bx, bz);
      if (dist < inner || dist > outer) continue;
      const downtown = Math.exp(-((bx - 500) ** 2 + (bz + 700) ** 2) / (2 * 450 ** 2));
      const h = 20 + rnd() * 70 + downtown * (120 + rnd() * 220) + (rnd() < 0.05 ? 120 : 0) + tall * (40 + rnd() * 90);
      const w = 18 + rnd() * 26, d = 18 + rnd() * 26;
      p.set(bx + (rnd() - 0.5) * 14, baseY, bz + (rnd() - 0.5) * 14);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() < 0.85 ? 0 : rnd() * Math.PI);
      s.set(w, h, d);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
      info[i * 4] = rnd();
      info[i * 4 + 1] = h;
      info[i * 4 + 2] = 0.18 + rnd() * 0.35;
      info[i * 4 + 3] = rnd() * 0.6;
      i++;
    }
    geo.setAttribute('aInfo', new THREE.InstancedBufferAttribute(info, 4));
    mesh.frustumCulled = false;
    this.group.add(mesh);

    // Street lights and moving traffic as point sprites on the street grid.
    const pts = [];
    const cols = [];
    const tint = new THREE.Color();
    for (let k = -30; k <= 30; k++) {
      for (let j = -60; j <= 60; j++) {
        const along = j * 27.5;
        const across = k * 55 + 27.5;
        for (const [x, z] of [[along, across], [across, along]]) {
          const dist = Math.hypot(x, z);
          if (dist < inner - 10 || dist > outer) continue;
          if (rnd() < 0.35) continue;
          pts.push(x, baseY + 1, z);
          tint.setHSL(0.08 + rnd() * 0.05, 0.9, 0.55 + rnd() * 0.2);
          cols.push(tint.r, tint.g, tint.b);
        }
      }
    }
    const lg = new THREE.BufferGeometry();
    lg.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    lg.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    const lights = new THREE.Points(lg, new THREE.PointsMaterial({
      size: 3.2, sizeAttenuation: true, vertexColors: true, transparent: true, opacity: 0.9,
      blending: THREE.AdditiveBlending, depthWrite: false, fog: true,
    }));
    lights.frustumCulled = false;
    this.group.add(lights);

    // Moving traffic streams (animated via shader time)
    const tCount = 2600;
    const tp = new Float32Array(tCount * 3);
    const td = new Float32Array(tCount * 4);
    for (let n = 0; n < tCount; n++) {
      const axis = rnd() < 0.5 ? 0 : 1;
      const lane = (Math.round((rnd() - 0.5) * 60) * 55) + 27.5 + (rnd() < 0.5 ? -3 : 3);
      tp[n * 3] = 0; tp[n * 3 + 1] = baseY + 1.5; tp[n * 3 + 2] = 0;
      td[n * 4] = axis; td[n * 4 + 1] = lane; td[n * 4 + 2] = rnd() * 3400 - 1700; td[n * 4 + 3] = (rnd() < 0.5 ? -1 : 1) * (12 + rnd() * 18);
    }
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.BufferAttribute(tp, 3));
    tg.setAttribute('aData', new THREE.BufferAttribute(td, 4));
    this.trafficMat = new THREE.ShaderMaterial({
      uniforms: { uTime: { value: 0 }, uInner: { value: inner }, uOuter: { value: outer } },
      vertexShader: /* glsl */`
        attribute vec4 aData; uniform float uTime; uniform float uInner; uniform float uOuter; varying float vDir; varying float vFade;
        void main() {
          float t = mod(aData.z + aData.w * uTime + 1700.0, 3400.0) - 1700.0;
          vec3 p = position;
          if (aData.x < 0.5) { p.x = t; p.z = aData.y; } else { p.z = t; p.x = aData.y; }
          float dist = length(p.xz);
          vFade = smoothstep(uInner, uInner + 110.0, dist) * (1.0 - smoothstep(uOuter - 300.0, uOuter, dist));
          vDir = aData.w;
          vec4 mv = viewMatrix * modelMatrix * vec4(p, 1.0);
          gl_Position = projectionMatrix * mv;
          gl_PointSize = clamp(2600.0 / -mv.z, 1.0, 6.0);
        }`,
      fragmentShader: /* glsl */`
        varying float vDir; varying float vFade;
        void main() {
          vec2 c = gl_PointCoord - 0.5; float a = smoothstep(0.5, 0.0, length(c));
          vec3 col = vDir > 0.0 ? vec3(1.0, 0.92, 0.8) * 2.0 : vec3(1.6, 0.12, 0.08);
          gl_FragColor = vec4(col * a * vFade, a * vFade);
        }`,
      transparent: true, blending: THREE.AdditiveBlending, depthWrite: false,
    });
    const traffic = new THREE.Points(tg, this.trafficMat);
    traffic.frustumCulled = false;
    this.group.add(traffic);
  }

  applyTheme(t) {
    this.uniforms.uTint.value.set(t.city);
  }

  update(dt) {
    this.uniforms.uTime.value += dt;
    this.trafficMat.uniforms.uTime.value += dt;
  }
}

// ---------- Cloud deck between arena and city ----------
export class Clouds {
  constructor() {
    this.uniforms = {
      uTime: { value: 0 }, uColor: { value: new THREE.Color(0x1c2648) }, uGlow: { value: new THREE.Color(0xff9a50) },
      uMoonDir: { value: new THREE.Vector3(0.3, 0.4, -0.8) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, this.uniforms]),
      vertexShader: /* glsl */`
        varying vec3 vPos;
        #include <fog_pars_vertex>
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0); vPos = wp.xyz;
          vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        uniform float uTime; uniform vec3 uColor; uniform vec3 uGlow;
        varying vec3 vPos;
        #include <fog_pars_fragment>
        float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 45758.5453); }
        float noise(vec2 x) { vec2 i = floor(x); vec2 f = fract(x); f = f*f*(3.0-2.0*f);
          return mix(mix(hash(i), hash(i+vec2(1,0)), f.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), f.x), f.y); }
        float fbm(vec2 p) { float s = 0.0, a = 0.5; for (int i = 0; i < 6; i++) { s += a * noise(p); p = p * 2.02 + 3.1; a *= 0.5; } return s; }
        void main() {
          vec2 p = vPos.xz * 0.0024 + vec2(uTime * 0.004, uTime * 0.0015);
          float n = fbm(p);
          float n2 = fbm(p * 2.7 - uTime * 0.003);
          float d = smoothstep(0.38, 0.78, n * 0.75 + n2 * 0.35);
          float dist = length(vPos.xz);
          float hole = smoothstep(60.0, 260.0, dist);
          float edge = 1.0 - smoothstep(2200.0, 3600.0, dist);
          vec3 c = mix(uColor * 0.55, uColor * 1.6 + vec3(0.04), smoothstep(0.4, 0.9, n2));
          c += uGlow * 0.12 * (1.0 - d);
          float a = d * hole * edge * 0.85;
          gl_FragColor = vec4(c, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
      transparent: true, depthWrite: false, fog: true,
    });
    this.uniforms = mat.uniforms;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(8000, 8000, 1, 1).rotateX(-Math.PI / 2), mat);
    this.mesh.position.y = -230;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -5;
  }
  applyTheme(t) {
    this.uniforms.uColor.value.set(t.clouds);
    this.uniforms.uGlow.value.set(t.city);
  }
  update(dt) { this.uniforms.uTime.value += dt; }
}

// Builds a PMREM environment map from a simplified version of the current sky so PBR surfaces
// get believable night reflections (moonlit sky, city glow below, neon panels).
export function buildEnvironment(renderer, theme) {
  const scene = new THREE.Scene();
  const sky = new Sky();
  sky.applyTheme(theme);
  sky.uniforms.uStars.value = 0; // stars alias badly in low-res env maps
  sky.mesh.material.depthTest = false;
  scene.add(sky.mesh);
  // A few emissive "neon billboards" around the horizon give glossy materials something to reflect.
  const addPanel = (color, x, y, z, w, h, intensity) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }));
    m.position.set(x, y, z);
    m.lookAt(0, 0, 0);
    scene.add(m);
  };
  addPanel(theme.edge, 900, 120, 300, 500, 60, 3);
  addPanel(theme.floor.neon, -800, 80, -500, 600, 40, 3);
  addPanel(0xffffff, 0, 900, 0, 1200, 1200, 0.25);
  addPanel(theme.sky.glow, 300, -60, -900, 900, 80, 1.5);
  addPanel(theme.city, -300, -200, 900, 1600, 200, 0.6);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(scene, 0.02, 1, 5000);
  pmrem.dispose();
  scene.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material) o.material.dispose(); });
  return rt.texture;
}

// ---------- Procedural terrain (desert mesas / snowy mountains) far below and around the arena ----------
const hash2 = (x, z) => {
  const s = Math.sin(x * 127.1 + z * 311.7) * 43758.5453;
  return s - Math.floor(s);
};
function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z);
  let fx = x - xi, fz = z - zi;
  fx = fx * fx * (3 - 2 * fx); fz = fz * fz * (3 - 2 * fz);
  const a = hash2(xi, zi), b = hash2(xi + 1, zi), c = hash2(xi, zi + 1), d = hash2(xi + 1, zi + 1);
  return (a + (b - a) * fx) * (1 - fz) + (c + (d - c) * fx) * fz;
}
function fbm2(x, z, oct = 5) {
  let s = 0, a = 0.5, t = 0;
  for (let i = 0; i < oct; i++) { s += a * vnoise(x, z); t += a; x = x * 2.03 + 1.7; z = z * 2.03 + 9.2; a *= 0.5; }
  return s / t;
}
const sstep = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

export class Terrain {
  constructor(cfg) {
    const size = 9000, seg = 190;
    const g = new THREE.PlaneGeometry(size, size, seg, seg);
    g.rotateX(-Math.PI / 2);
    const pos = g.attributes.position;
    const colors = new Float32Array(pos.count * 3);
    const low = new THREE.Color(cfg.low), high = new THREE.Color(cfg.high);
    const cap = cfg.cap ? new THREE.Color(cfg.cap) : null;
    const inner = cfg.inner || 250;
    const mesa = cfg.style === 'mesa';
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const r = Math.hypot(x, z);
      const far = sstep(inner + 120, inner + 1100, r);
      const near = sstep(inner * 0.7, inner + 160, r);
      const n = fbm2(x * 0.0011 + 13, z * 0.0011 + 7, 5);
      let h;
      if (mesa) {
        const butte = sstep(0.5, 0.535, n) * (120 + 180 * fbm2(x * 0.004, z * 0.004, 2));
        const dunes = fbm2(x * 0.01, z * 0.01, 3) * 10;
        h = (butte * (0.25 + far) + dunes + far * n * 50) * near;
      } else {
        h = (far * Math.pow(n, 1.5) * 950 + fbm2(x * 0.006, z * 0.006, 3) * 28) * near;
      }
      pos.setY(i, cfg.y + h);
      const k = Math.min(1, h / (mesa ? 240 : 650));
      c.copy(low).lerp(high, k);
      if (mesa) c.multiplyScalar(0.85 + 0.3 * vnoise(x * 0.05, h * 0.08));
      if (cap && h > 360) c.lerp(cap, Math.min(1, (h - 360) / 120));
      colors[i * 3] = c.r; colors[i * 3 + 1] = c.g; colors[i * 3 + 2] = c.b;
    }
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    g.computeVertexNormals();
    this.mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, metalness: 0 }));
    this.mesh.frustumCulled = false;
  }
  dispose() { this.mesh.geometry.dispose(); this.mesh.material.dispose(); }
}

// ---------- Night ocean with moon glint ----------
export class Ocean {
  constructor() {
    this.uniforms = {
      uTime: { value: 0 }, uDeep: { value: new THREE.Color(0x02060c) }, uSky: { value: new THREE.Color(0x2c2c48) },
      uMoonDir: { value: new THREE.Vector3(0, 0.4, -1) }, uGlow: { value: new THREE.Color(0xff9a40) },
    };
    const mat = new THREE.ShaderMaterial({
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, this.uniforms]),
      vertexShader: /* glsl */`
        varying vec3 vPos;
        #include <fog_pars_vertex>
        void main() { vec4 wp = modelMatrix * vec4(position, 1.0); vPos = wp.xyz; vec4 mvPosition = viewMatrix * wp; gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: /* glsl */`
        uniform float uTime; uniform vec3 uDeep; uniform vec3 uSky; uniform vec3 uMoonDir; uniform vec3 uGlow;
        varying vec3 vPos;
        #include <fog_pars_fragment>
        void main() {
          vec2 p = vPos.xz; float t = uTime;
          vec2 g = vec2(0.0);
          g += vec2(0.8, 0.2) * cos(dot(p, vec2(0.8, 0.2)) * 0.09 + t * 0.9) * 0.08;
          g += vec2(-0.3, 0.9) * cos(dot(p, vec2(-0.3, 0.9)) * 0.17 + t * 1.3) * 0.05;
          g += vec2(0.6, -0.7) * cos(dot(p, vec2(0.6, -0.7)) * 0.41 + t * 2.1) * 0.03;
          g += vec2(-0.9, -0.4) * cos(dot(p, vec2(-0.9, -0.4)) * 0.93 + t * 3.0) * 0.015;
          vec3 n = normalize(vec3(-g.x, 1.0, -g.y));
          vec3 v = normalize(cameraPosition - vPos);
          float fres = pow(1.0 - max(dot(n, v), 0.0), 4.0);
          vec3 col = mix(uDeep, uSky * 0.9, fres);
          vec3 r = reflect(-v, n);
          float spec = pow(max(dot(r, normalize(uMoonDir)), 0.0), 180.0);
          col += vec3(0.9, 0.92, 1.0) * spec * 1.6;
          col += uGlow * 0.04 * fres;
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
      fog: true,
    });
    this.uniforms = mat.uniforms;
    this.mesh = new THREE.Mesh(new THREE.PlaneGeometry(12000, 12000, 1, 1).rotateX(-Math.PI / 2), mat);
    this.mesh.frustumCulled = false;
  }
  applyTheme(t) {
    this.uniforms.uSky.value.set(t.sky.horizon);
    this.uniforms.uGlow.value.set(t.city);
    this.uniforms.uMoonDir.value.set(...t.sky.moon).normalize();
    this.mesh.position.y = t.scenery.waterY ?? -4;
  }
  update(dt) { this.uniforms.uTime.value += dt; }
}

// ---------- Harbor cranes (decor outside the walls) ----------
export class Cranes {
  constructor() {
    this.group = new THREE.Group();
    const steel = new THREE.MeshStandardMaterial({ color: 0x3a2420, roughness: 0.6, metalness: 0.6 });
    const light = new THREE.MeshBasicMaterial({ color: new THREE.Color(2.5, 0.15, 0.1) });
    this.lights = [];
    const make = (x, z, rot) => {
      const c = new THREE.Group();
      const leg = new THREE.BoxGeometry(1.6, 42, 1.6);
      for (const [lx, lz] of [[-7, -5], [7, -5], [-7, 5], [7, 5]]) {
        const m = new THREE.Mesh(leg, steel);
        m.position.set(lx, 21 - 8, lz);
        c.add(m);
      }
      const top = new THREE.Mesh(new THREE.BoxGeometry(18, 4, 14), steel);
      top.position.set(0, 35, 0);
      const boom = new THREE.Mesh(new THREE.BoxGeometry(3, 2.5, 90), steel);
      boom.position.set(0, 38, -30);
      const cab = new THREE.Mesh(new THREE.BoxGeometry(5, 4, 5), steel);
      cab.position.set(0, 31, -8);
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.7, 8, 6), light);
      l.position.set(0, 40, -74);
      this.lights.push(l);
      c.add(top, boom, cab, l);
      c.position.set(x, 0, z);
      c.rotation.y = rot;
      this.group.add(c);
    };
    make(-110, -185, 0); make(-40, -185, 0); make(60, -185, 0); make(140, 190, Math.PI); make(30, 190, Math.PI);
  }
  update(t) { for (const l of this.lights) l.visible = Math.sin(t * 2.2) > 0; }
}

// ---------- Gas giant for the orbital arena ----------
export class Planet {
  constructor() {
    this.group = new THREE.Group();
    const mat = new THREE.ShaderMaterial({
      uniforms: { uSun: { value: new THREE.Vector3(-0.4, 0.5, -0.77).normalize() } },
      vertexShader: /* glsl */`varying vec3 vN; varying vec3 vP; varying vec3 vW;
        void main(){ vN = normalize(mat3(modelMatrix) * normal); vP = position; vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`,
      fragmentShader: /* glsl */`uniform vec3 uSun; varying vec3 vN; varying vec3 vP; varying vec3 vW;
        float h(float n){ return fract(sin(n) * 43758.5453); }
        float n1(float x){ float i = floor(x); float f = fract(x); return mix(h(i), h(i + 1.0), f * f * (3.0 - 2.0 * f)); }
        void main(){
          float lat = vP.y / 900.0;
          float bands = n1(lat * 18.0 + n1(vP.x * 0.004) * 2.0) * 0.6 + n1(lat * 47.0) * 0.4;
          vec3 c = mix(vec3(0.55, 0.38, 0.28), vec3(0.85, 0.7, 0.52), bands);
          c = mix(c, vec3(0.35, 0.42, 0.6), smoothstep(0.6, 0.9, abs(lat)));
          float lit = max(dot(normalize(vN), uSun), 0.0);
          vec3 v = normalize(cameraPosition - vW);
          float rim = pow(1.0 - max(dot(normalize(vN), v), 0.0), 3.0);
          vec3 col = c * (0.04 + lit * 1.1) + vec3(0.35, 0.55, 1.0) * rim * (0.2 + lit) * 0.8;
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      fog: false,
    });
    const sphere = new THREE.Mesh(new THREE.SphereGeometry(900, 64, 32), mat);
    const ringMat = new THREE.ShaderMaterial({
      vertexShader: /* glsl */`varying float vR; void main(){ vR = length(position.xy); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */`varying float vR; float h(float n){ return fract(sin(n) * 43758.5453); }
        void main(){ float b = h(floor(vR / 18.0)); float a = (0.15 + 0.45 * b) * smoothstep(1150.0, 1250.0, vR) * (1.0 - smoothstep(2000.0, 2150.0, vR));
          gl_FragColor = vec4(vec3(0.8, 0.72, 0.6) * a, a);
          #include <colorspace_fragment>
        }`,
      transparent: true, side: THREE.DoubleSide, depthWrite: false, fog: false,
    });
    const ringMesh = new THREE.Mesh(new THREE.RingGeometry(1150, 2150, 160, 1), ringMat);
    ringMesh.rotation.x = -Math.PI / 2 + 0.35;
    ringMesh.rotation.z = 0.25;
    this.group.add(sphere, ringMesh);
    this.group.position.set(-1900, 450, -2900);
    this.group.rotation.z = 0.2;
    sphere.renderOrder = -8;
    ringMesh.renderOrder = -7;
  }
}


// ---------- Giant rooms around the miniature arenas (study desk, kitchen counter, arcade) ----------
export class Room {
  constructor(style, bounds) {
    this.group = new THREE.Group();
    this.style = style;
    const S = 900;
    const floorY = style === 'kitchen' ? -135 : style === 'arcade' ? -140 : -115;
    const H = 700;
    const keep = [];
    this.keep = keep;
    const std = (o) => { const m = new THREE.MeshStandardMaterial(o); keep.push(m); return m; };
    const mesh = (g, m, cast = false) => { keep.push(g); const x = new THREE.Mesh(g, m); x.castShadow = cast; x.receiveShadow = true; this.group.add(x); return x; };
    const rep = (t, x, y) => { const c = t.clone(); c.needsUpdate = true; c.repeat.set(x, y); keep.push(c); return c; };

    // floor, walls, ceiling
    const floorTex = style === 'kitchen' ? rep(checkerTexture('#c8c0b0', '#6a5e50'), 24, 24)
      : style === 'arcade' ? rep(carpetTexture(), 30, 30) : rep(woodTexture(false), 30, 30);
    mesh(new THREE.PlaneGeometry(S * 2, S * 2).rotateX(-Math.PI / 2).translate(0, floorY, 0), std({ map: floorTex, roughness: style === 'arcade' ? 1 : 0.5 }));
    const wallTex = style === 'kitchen' ? rep(wallpaperTexture('#8a9a8c', '#7e8e80'), 30, 12)
      : style === 'arcade' ? rep(wallpaperTexture('#100c1a', '#181226'), 30, 12) : rep(wallpaperTexture('#7a6450', '#6e5946'), 30, 12);
    const wallMat = std({ map: wallTex, roughness: 0.9, side: THREE.DoubleSide });
    for (const [x, z, ry] of [[0, -S, 0], [0, S, Math.PI], [-S, 0, Math.PI / 2], [S, 0, -Math.PI / 2]]) {
      const w = mesh(new THREE.PlaneGeometry(S * 2, H), wallMat);
      w.position.set(x, floorY + H / 2, z);
      w.rotation.y = ry;
    }
    mesh(new THREE.PlaneGeometry(S * 2, S * 2).rotateX(Math.PI / 2).translate(0, floorY + H, 0), std({ color: style === 'arcade' ? 0x08060c : 0xd8d2c6, roughness: 1 }));

    if (style !== 'arcade') {
      // big sunny window
      const win = mesh(new THREE.PlaneGeometry(620, 380), new THREE.MeshBasicMaterial({ map: windowSkyTexture(), color: new THREE.Color(1.6, 1.6, 1.6) }));
      win.position.set(-80, floorY + 330, -S + 1);
      keep.push(win.material);
      // ceiling light
      mesh(new THREE.CylinderGeometry(60, 60, 8, 32).translate(0, floorY + H - 4, 0), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.45, 1.3) }));
    }

    const b = bounds;
    const cx = (b.minX + b.maxX) / 2, cz = (b.minZ + b.maxZ) / 2;
    const w = b.maxX - b.minX, d = b.maxZ - b.minZ;
    if (style === 'study') {
      const wood = std({ map: rep(woodTexture(false), 4, 1), roughness: 0.5 });
      const legH = -6 - floorY;
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        mesh(new THREE.BoxGeometry(10, legH, 10).translate(cx + sx * (w / 2 - 8), floorY + legH / 2, cz + sz * (d / 2 - 8)), wood, true);
      }
      mesh(new THREE.BoxGeometry(70, legH * 0.6, d - 20).translate(b.maxX - 45, -6 - legH * 0.3, cz), wood, true);
      // chair
      const chair = std({ color: 0x2a2c34, roughness: 0.7 });
      mesh(new THREE.BoxGeometry(80, 10, 80).translate(cx, floorY + 75, b.maxZ + 70), chair, true);
      mesh(new THREE.BoxGeometry(80, 110, 10).translate(cx, floorY + 135, b.maxZ + 108), chair, true);
      mesh(new THREE.CylinderGeometry(4, 4, 70, 8).translate(cx, floorY + 35, b.maxZ + 70), chair, true);
      // bookshelf
      const shelf = std({ color: 0x4a2e1c, roughness: 0.6 });
      const spines = std({ map: rep(spinesTexture(), 1, 1), roughness: 0.8 });
      mesh(new THREE.BoxGeometry(60, 480, 340).translate(S - 32, floorY + 240, 120), shelf, true);
      for (let i = 0; i < 4; i++) {
        mesh(new THREE.PlaneGeometry(320, 90).rotateY(-Math.PI / 2).translate(S - 63, floorY + 70 + i * 110, 120), spines);
      }
      // rug and a plant
      mesh(new THREE.PlaneGeometry(500, 340).rotateX(-Math.PI / 2).translate(cx, floorY + 0.5, cz + 60), std({ color: 0x5a2a2a, roughness: 1 }));
      mesh(new THREE.CylinderGeometry(40, 30, 70, 24).translate(-S + 120, floorY + 35, -S + 160), std({ color: 0x8a5a3a, roughness: 0.8 }), true);
      const leaf = std({ color: 0x2f5a2a, roughness: 0.8, flatShading: true });
      for (let i = 0; i < 6; i++) mesh(new THREE.IcosahedronGeometry(45 - i * 4, 0).translate(-S + 120 + Math.sin(i) * 25, floorY + 110 + i * 28, -S + 160 + Math.cos(i * 2) * 25), leaf, true);
    } else if (style === 'kitchen') {
      const cab = std({ map: rep(cabinetTexture(), Math.round(w / 40), 3), roughness: 0.6 });
      mesh(new THREE.BoxGeometry(w + 20, -6 - floorY - 10, d - 6).translate(cx, (floorY + 10 - 6) / 2, cz - 4), cab, true);
      mesh(new THREE.BoxGeometry(w + 20, 10, d - 20).translate(cx, floorY + 5, cz - 12), std({ color: 0x1a1a1a }), false);
      // back wall right behind the counter: tiled backsplash, upper cabinets, window
      const back = b.maxZ + 6;
      mesh(new THREE.PlaneGeometry(S * 2, 90).rotateY(Math.PI).translate(0, 45, back), std({ map: rep(checkerTexture('#cfd8d4', '#b8c4c0'), 120, 6), roughness: 0.3 }));
      mesh(new THREE.PlaneGeometry(S * 2, H).rotateY(Math.PI).translate(0, floorY + H / 2, back + 0.5), wallMat);
      mesh(new THREE.BoxGeometry(w * 0.4, 110, 45).translate(cx - w * 0.33, 160, back - 24), cab, true);
      mesh(new THREE.BoxGeometry(w * 0.32, 110, 45).translate(cx + w * 0.36, 160, back - 24), cab, true);
      const kwin = mesh(new THREE.PlaneGeometry(130, 100), new THREE.MeshBasicMaterial({ map: windowSkyTexture(), color: new THREE.Color(1.5, 1.5, 1.5) }));
      kwin.position.set(cx + 5, 145, back - 0.6);
      kwin.rotation.y = Math.PI;
      keep.push(kwin.material);
      // fridge
      mesh(new THREE.BoxGeometry(120, 330, 110).translate(b.minX - 90, floorY + 165, back - 60), std({ color: 0xb8bcc0, roughness: 0.25, metalness: 0.6 }), true);
    } else if (style === 'arcade') {
      const body = std({ color: 0x1a1426, roughness: 0.5, metalness: 0.3 });
      mesh(new THREE.BoxGeometry(w + 14, 60, d + 14).translate(cx, -36, cz), body, true);
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
        mesh(new THREE.BoxGeometry(8, -66 - floorY, 8).translate(cx + sx * (w / 2 - 6), (floorY - 66) / 2, cz + sz * (d / 2 - 6)), std({ color: 0xb8bcc4, roughness: 0.2, metalness: 1 }), true);
      }
      // a row of other arcade cabinets glowing in the dark
      for (let i = 0; i < 8; i++) {
        const side = i < 4 ? -1 : 1;
        const z = -300 + (i % 4) * 200;
        const x = side * 380;
        const cab = new THREE.Group();
        const scr = std({ map: arcadeScreenTexture(i), emissiveMap: arcadeScreenTexture(i), emissive: 0xffffff, emissiveIntensity: 0.9 });
        const g1 = new THREE.BoxGeometry(110, 300, 100); keep.push(g1);
        const box = new THREE.Mesh(g1, body);
        box.position.y = floorY + 150;
        const g2 = new THREE.PlaneGeometry(80, 100); keep.push(g2);
        const s = new THREE.Mesh(g2, scr);
        s.position.set(-side * 50.5, floorY + 190, 0);
        s.rotation.y = -side * Math.PI / 2;
        cab.add(box, s);
        cab.position.set(x, 0, z);
        this.group.add(cab);
      }
      const neon = (color, x, y, z, r) => {
        const g = new THREE.TorusGeometry(r, 3, 8, 48); keep.push(g);
        const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(2) }); keep.push(m);
        const t = new THREE.Mesh(g, m);
        t.position.set(x, y, z);
        this.group.add(t);
      };
      neon(0xff3ad0, -300, floorY + 450, -S + 4, 70);
      neon(0x3ae0ff, 250, floorY + 420, -S + 4, 50);
      neon(0xffe14a, 0, floorY + 500, -S + 4, 35);
    }
  }
  dispose() { this.keep.forEach((x) => x.dispose()); }
}

// ---------- Scenery manager: picks what surrounds each arena ----------
export class Scenery {
  constructor(scene, lowPower) {
    this.scene = scene;
    this.lowPower = lowPower;
    this.clouds = new Clouds();
    scene.add(this.clouds.mesh);
    this.city = null;
    this.terrain = null;
    this.terrainKey = '';
    this.ocean = null;
    this.cranes = null;
    this.planet = null;
    this.time = 0;
  }

  apply(theme, arena) {
    const arenaRadius = arena.radius;
    const cfg = theme.scenery || { type: 'city' };
    const type = cfg.type;
    // city (below the arena, around the streets, or a distant skyline across the water)
    const wantCity = type === 'city' || type === 'street' || (type === 'ocean' && cfg.city);
    if (wantCity) {
      const opts = type === 'ocean'
        ? { baseY: (cfg.waterY ?? -4) - 1, inner: 700, outer: 2300 }
        : type === 'street'
          ? { baseY: -0.5, inner: arenaRadius + 25, outer: 1500, tall: 1 }
          : { baseY: cfg.baseY ?? -520, inner: Math.max(cfg.inner || 160, arenaRadius + 30), outer: 1700, tall: cfg.tall || 0 };
      const count = this.lowPower ? 800 : type === 'ocean' ? 1000 : 1500;
      const key = `${count}|${opts.baseY}|${opts.inner}|${opts.outer}|${opts.tall || 0}`;
      if (!this.city || this.city.key !== key) {
        if (this.city) { this.scene.remove(this.city.group); disposeTree(this.city.group); }
        this.city = new City(count, opts);
        this.scene.add(this.city.group);
      }
      this.city.applyTheme(theme);
      this.city.group.visible = true;
    } else if (this.city) this.city.group.visible = false;
    // clouds
    this.clouds.mesh.visible = !!cfg.clouds;
    this.clouds.applyTheme(theme);
    // terrain
    if (type === 'terrain') {
      const key = JSON.stringify(cfg);
      if (this.terrainKey !== key) {
        if (this.terrain) { this.scene.remove(this.terrain.mesh); this.terrain.dispose(); }
        this.terrain = new Terrain(cfg);
        this.terrainKey = key;
        this.scene.add(this.terrain.mesh);
      }
      this.terrain.mesh.visible = true;
    } else if (this.terrain) this.terrain.mesh.visible = false;
    // ocean + cranes
    if (type === 'ocean') {
      if (!this.ocean) { this.ocean = new Ocean(); this.scene.add(this.ocean.mesh); }
      if (!this.cranes) { this.cranes = new Cranes(); this.scene.add(this.cranes.group); }
      this.ocean.applyTheme(theme);
      this.ocean.mesh.visible = true;
      this.cranes.group.visible = true;
    } else {
      if (this.ocean) this.ocean.mesh.visible = false;
      if (this.cranes) this.cranes.group.visible = false;
    }
    // street-level ground around the downtown arena
    if (type === 'street') {
      if (!this.ground) {
        const g = new THREE.PlaneGeometry(6000, 6000).rotateX(-Math.PI / 2);
        this.ground = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x2c2e32, roughness: 0.85 }));
        this.ground.position.y = -0.45;
        this.ground.receiveShadow = true;
        this.scene.add(this.ground);
      }
      this.ground.visible = true;
    } else if (this.ground) this.ground.visible = false;
    // giant rooms for the miniature arenas
    if (type === 'room' || type === 'arcade') {
      const style = type === 'arcade' ? 'arcade' : cfg.style || 'study';
      const key = style + JSON.stringify(arena.bounds);
      if (this.roomKey !== key) {
        if (this.room) { this.scene.remove(this.room.group); this.room.dispose(); }
        this.room = new Room(style, arena.bounds);
        this.roomKey = key;
        this.scene.add(this.room.group);
      }
      this.room.group.visible = true;
    } else if (this.room) this.room.group.visible = false;
    // planet
    if (type === 'space') {
      if (!this.planet) { this.planet = new Planet(); this.scene.add(this.planet.group); }
      this.planet.group.visible = true;
    } else if (this.planet) this.planet.group.visible = false;
  }

  update(dt) {
    this.time += dt;
    if (this.city && this.city.group.visible) this.city.update(dt);
    if (this.clouds.mesh.visible) this.clouds.update(dt);
    if (this.ocean && this.ocean.mesh.visible) this.ocean.update(dt);
    if (this.cranes && this.cranes.group.visible) this.cranes.update(this.time);
  }
}

function disposeTree(root) {
  root.traverse((o) => {
    if (o.geometry) o.geometry.dispose();
    if (o.material) (Array.isArray(o.material) ? o.material : [o.material]).forEach((m) => m.dispose());
  });
}
