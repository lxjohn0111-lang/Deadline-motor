// Procedurally generated textures (no external image assets needed).
import * as THREE from 'three';
import { seeded } from '../core/utils.js';

const cache = new Map();

function makeLattice(n, rnd) {
  const g = new Float32Array(n * n);
  for (let i = 0; i < g.length; i++) g[i] = rnd();
  return g;
}

// Tileable fractal value noise, returns Float32Array (size*size) in 0..1
export function tileFbm(size, basePeriod, octaves, seed, gain = 0.5) {
  const rnd = seeded(seed);
  const out = new Float32Array(size * size);
  let amp = 1, total = 0, period = basePeriod;
  for (let o = 0; o < octaves; o++) {
    const lat = makeLattice(period, rnd);
    const cell = size / period;
    for (let y = 0; y < size; y++) {
      const fy = y / cell;
      const y0 = Math.floor(fy) % period, y1 = (y0 + 1) % period;
      let ty = fy - Math.floor(fy); ty = ty * ty * (3 - 2 * ty);
      for (let x = 0; x < size; x++) {
        const fx = x / cell;
        const x0 = Math.floor(fx) % period, x1 = (x0 + 1) % period;
        let tx = fx - Math.floor(fx); tx = tx * tx * (3 - 2 * tx);
        const a = lat[y0 * period + x0], b = lat[y0 * period + x1];
        const c = lat[y1 * period + x0], d = lat[y1 * period + x1];
        out[y * size + x] += amp * ((a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty);
      }
    }
    total += amp;
    amp *= gain;
    period *= 2;
  }
  for (let i = 0; i < out.length; i++) out[i] /= total;
  return out;
}

function dataTex(data, size, opts = {}) {
  const tex = new THREE.DataTexture(data, size, size, THREE.RGBAFormat);
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = opts.anisotropy || 8;
  if (opts.srgb) tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

// Floor detail: R = albedo variation, G = roughness / wetness variation, B = grime/cracks, A = 1
// plus a matching tangent-space normal map.
export function floorDetail(size = 512, seed = 7) {
  const key = `floor-${size}-${seed}`;
  if (cache.has(key)) return cache.get(key);
  const large = tileFbm(size, 4, 5, seed, 0.55);
  const fine = tileFbm(size, 32, 3, seed + 11, 0.5);
  const puddle = tileFbm(size, 3, 4, seed + 23, 0.5);
  const crackN = tileFbm(size, 8, 4, seed + 37, 0.6);
  const rnd = seeded(seed + 99);

  const height = new Float32Array(size * size);
  const detail = new Uint8Array(size * size * 4);
  for (let i = 0; i < size * size; i++) {
    // Aggregate speckle like poured concrete
    const speck = rnd() < 0.035 ? rnd() * 0.5 : 0;
    const crack = Math.max(0, 1 - Math.abs(crackN[i] - 0.5) * 38); // thin ridges
    const alb = 0.55 + (large[i] - 0.5) * 0.55 + (fine[i] - 0.5) * 0.35 - speck * 0.6 - crack * 0.35;
    const wet = Math.min(1, Math.max(0, (puddle[i] - 0.52) * 4.0));
    height[i] = fine[i] * 0.6 + large[i] * 0.3 - crack * 0.4 + speck * 0.2;
    detail[i * 4] = Math.max(0, Math.min(255, alb * 255));
    detail[i * 4 + 1] = wet * 255;
    detail[i * 4 + 2] = Math.min(255, crack * 255 + speck * 180);
    detail[i * 4 + 3] = 255;
  }
  const normal = new Uint8Array(size * size * 4);
  const strength = 2.2;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const l = height[y * size + ((x - 1 + size) % size)];
      const r = height[y * size + ((x + 1) % size)];
      const u = height[((y - 1 + size) % size) * size + x];
      const d = height[((y + 1) % size) * size + x];
      let nx = (l - r) * strength, ny = (u - d) * strength, nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len; ny /= len; nz /= len;
      const i = (y * size + x) * 4;
      normal[i] = (nx * 0.5 + 0.5) * 255;
      normal[i + 1] = (ny * 0.5 + 0.5) * 255;
      normal[i + 2] = (nz * 0.5 + 0.5) * 255;
      normal[i + 3] = 255;
    }
  }
  const res = { detail: dataTex(detail, size), normal: dataTex(normal, size) };
  cache.set(key, res);
  return res;
}

function canvasTex(w, h, draw, opts = {}) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const g = c.getContext('2d');
  draw(g, w, h);
  const t = new THREE.CanvasTexture(c);
  if (opts.srgb !== false) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (opts.repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; }
  return t;
}

// Emissive pattern for the hubless wheel faces: concentric light rings + rotating segments.
export function wheelFaceTexture() {
  if (cache.has('wheel')) return cache.get('wheel');
  const t = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, h);
    const cx = w / 2, cy = h / 2;
    const rings = [0.96, 0.8, 0.62, 0.42];
    rings.forEach((r, i) => {
      g.strokeStyle = `rgba(255,255,255,${i === 0 ? 1 : 0.85 - i * 0.12})`;
      g.lineWidth = i === 0 ? 7 : 4;
      g.beginPath();
      g.arc(cx, cy, r * w * 0.5, 0, Math.PI * 2);
      g.stroke();
    });
    // segmented arcs so the rotation reads
    g.lineWidth = 9;
    for (let i = 0; i < 6; i++) {
      const a0 = (i / 6) * Math.PI * 2;
      g.strokeStyle = 'rgba(255,255,255,0.9)';
      g.beginPath();
      g.arc(cx, cy, 0.71 * w * 0.5, a0, a0 + 0.55);
      g.stroke();
    }
    g.lineWidth = 3;
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      g.strokeStyle = 'rgba(255,255,255,0.35)';
      g.beginPath();
      g.moveTo(cx + Math.cos(a) * w * 0.21, cy + Math.sin(a) * w * 0.21);
      g.lineTo(cx + Math.cos(a) * w * 0.3, cy + Math.sin(a) * w * 0.3);
      g.stroke();
    }
  });
  cache.set('wheel', t);
  return t;
}

// Suit lines for the riders (capsule UVs: u around, v along).
export function suitTexture() {
  if (cache.has('suit')) return cache.get('suit');
  const t = canvasTex(128, 128, (g, w, h) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff';
    g.fillRect(w * 0.23, 0, 4, h);
    g.fillRect(w * 0.73, 0, 4, h);
    g.fillStyle = 'rgba(255,255,255,0.6)';
    g.fillRect(0, h * 0.5, w, 2);
  });
  cache.set('suit', t);
  return t;
}

// Chevron stripes for ramps & kickers.
export function chevronTexture() {
  if (cache.has('chev')) return cache.get('chev');
  const t = canvasTex(256, 256, (g, w, h) => {
    g.fillStyle = '#000';
    g.fillRect(0, 0, w, h);
    g.strokeStyle = '#fff';
    g.lineWidth = 26;
    g.lineCap = 'butt';
    for (let i = -1; i < 3; i++) {
      const y = i * 128 + 64;
      g.beginPath();
      g.moveTo(16, y + 70);
      g.lineTo(w / 2, y);
      g.lineTo(w - 16, y + 70);
      g.stroke();
    }
  }, { repeat: true });
  cache.set('chev', t);
  return t;
}

// Soft round particle sprite.
export function softDotTexture() {
  if (cache.has('dot')) return cache.get('dot');
  const t = canvasTex(64, 64, (g, w) => {
    const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.25, 'rgba(255,255,255,0.75)');
    gr.addColorStop(0.6, 'rgba(255,255,255,0.18)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, w);
  }, { srgb: false });
  cache.set('dot', t);
  return t;
}

// Puffy smoke sprite.
export function smokeTexture() {
  if (cache.has('smoke')) return cache.get('smoke');
  const n = tileFbm(64, 4, 4, 5);
  const t = canvasTex(64, 64, (g, w) => {
    const img = g.createImageData(w, w);
    for (let y = 0; y < w; y++) for (let x = 0; x < w; x++) {
      const dx = (x - w / 2) / (w / 2), dy = (y - w / 2) / (w / 2);
      const r = Math.sqrt(dx * dx + dy * dy);
      const a = Math.max(0, 1 - r) ** 1.5 * (0.55 + n[y * w + x] * 0.9);
      const i = (y * w + x) * 4;
      img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
      img.data[i + 3] = Math.min(255, a * 255);
    }
    g.putImageData(img, 0, 0);
  }, { srgb: false });
  cache.set('smoke', t);
  return t;
}

// Light flare / lens glow for headlights.
export function flareTexture() {
  if (cache.has('flare')) return cache.get('flare');
  const t = canvasTex(128, 128, (g, w) => {
    const gr = g.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
    gr.addColorStop(0, 'rgba(255,255,255,1)');
    gr.addColorStop(0.08, 'rgba(255,255,255,0.9)');
    gr.addColorStop(0.25, 'rgba(255,255,255,0.25)');
    gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr;
    g.fillRect(0, 0, w, w);
    // anamorphic streak
    const s = g.createLinearGradient(0, 0, w, 0);
    s.addColorStop(0, 'rgba(255,255,255,0)');
    s.addColorStop(0.5, 'rgba(255,255,255,0.55)');
    s.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = s;
    g.fillRect(0, w / 2 - 2, w, 4);
  }, { srgb: false });
  cache.set('flare', t);
  return t;
}

// Holographic glyph for power-up pickups.
export function glyphTexture(glyph) {
  const key = 'glyph-' + glyph;
  if (cache.has(key)) return cache.get(key);
  const t = canvasTex(128, 128, (g, w) => {
    g.clearRect(0, 0, w, w);
    g.fillStyle = '#fff';
    g.font = 'bold 84px system-ui, sans-serif';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.shadowColor = '#fff';
    g.shadowBlur = 12;
    g.fillText(glyph, w / 2, w / 2 + 4);
  }, { srgb: false });
  cache.set(key, t);
  return t;
}
