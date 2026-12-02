// Sky dome, distant city far below the floating arenas, cloud deck and image-based lighting.
import * as THREE from 'three';
import { seeded } from '../core/utils.js';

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
uniform vec3 uMoonDir; uniform float uMoonSize; uniform float uStars; uniform float uTime; uniform float uAurora;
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
      uTime: { value: 0 }, uAurora: { value: 0 },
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
    c += win * lit * wc * 1.8 * flick;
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
  constructor(count = 1400) {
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
    const baseY = -520;
    let i = 0;
    // City blocks on a grid with a clear area right under the arena
    while (i < count) {
      const bx = Math.round((rnd() - 0.5) * 60) * 55;
      const bz = Math.round((rnd() - 0.5) * 60) * 55;
      const dist = Math.hypot(bx, bz);
      if (dist < 160 || dist > 1700) continue;
      const downtown = Math.exp(-((bx - 500) ** 2 + (bz + 700) ** 2) / (2 * 450 ** 2));
      const h = 20 + rnd() * 70 + downtown * (120 + rnd() * 220) + (rnd() < 0.05 ? 120 : 0);
      const w = 18 + rnd() * 26, d = 18 + rnd() * 26;
      p.set(bx + (rnd() - 0.5) * 14, baseY, bz + (rnd() - 0.5) * 14);
      q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() < 0.85 ? 0 : rnd() * Math.PI);
      s.set(w, h, d);
      m.compose(p, q, s);
      mesh.setMatrixAt(i, m);
      info[i * 4] = rnd();
      info[i * 4 + 1] = h;
      info[i * 4 + 2] = 0.25 + rnd() * 0.45;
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
          if (dist < 150 || dist > 1700) continue;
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
      uniforms: { uTime: { value: 0 } },
      vertexShader: /* glsl */`
        attribute vec4 aData; uniform float uTime; varying float vDir; varying float vFade;
        void main() {
          float t = mod(aData.z + aData.w * uTime + 1700.0, 3400.0) - 1700.0;
          vec3 p = position;
          if (aData.x < 0.5) { p.x = t; p.z = aData.y; } else { p.z = t; p.x = aData.y; }
          float dist = length(p.xz);
          vFade = smoothstep(150.0, 260.0, dist) * (1.0 - smoothstep(1400.0, 1700.0, dist));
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
