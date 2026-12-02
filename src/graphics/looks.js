// Procedural textures & materials for themed objects: city (facades, sidewalks, cars), giant desk
// (paper, books, laptop, ruler...), kitchen (board, plates, cereal) and pinball props.
import * as THREE from 'three';
import { seeded } from '../core/utils.js';

const texCache = new Map();
const matCache = new Map();

function canvasTex(key, w, h, draw, { repeat = false, srgb = true } = {}) {
  if (texCache.has(key)) return texCache.get(key);
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  texCache.set(key, t);
  return t;
}

const css = (hex) => '#' + new THREE.Color(hex).getHexString();

// ---------------- city ----------------
export function facadeTextures() {
  const rnd = seeded(91);
  const map = canvasTex('facade', 256, 256, (g, w, h) => {
    g.fillStyle = '#5a5e66'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const px = x * 64, py = y * 64;
      g.fillStyle = '#4a4e56'; g.fillRect(px, py + 54, 64, 10);           // floor slab band
      const gr = g.createLinearGradient(px, py, px + 40, py + 50);
      gr.addColorStop(0, '#22303e'); gr.addColorStop(0.6, '#3a4e62'); gr.addColorStop(1, '#1a2430');
      g.fillStyle = gr; g.fillRect(px + 8, py + 8, 48, 40);               // glass
      g.fillStyle = '#2e3238'; g.fillRect(px + 31, py + 8, 2, 40);         // mullion
    }
  }, { repeat: true });
  const emissive = canvasTex('facadeE', 256, 256, (g, w, h) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h);
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      if (rnd() < 0.42) {
        g.fillStyle = rnd() < 0.75 ? '#ffcf8a' : '#cfe4ff';
        g.globalAlpha = 0.5 + rnd() * 0.5;
        g.fillRect(x * 64 + 8, y * 64 + 8, 48, 40);
      }
    }
    g.globalAlpha = 1;
  }, { repeat: true });
  return { map, emissive };
}

export function pavingTexture(kind) {
  return canvasTex('pave-' + kind, 256, 256, (g, w, h) => {
    const rnd = seeded(kind.length * 17);
    const base = kind === 'plaza' ? [150, 132, 112] : kind === 'garage' ? [104, 104, 102] : [128, 126, 122];
    g.fillStyle = `rgb(${base})`; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 2500; i++) {
      const v = (rnd() - 0.5) * 30;
      g.fillStyle = `rgba(${base[0] + v},${base[1] + v},${base[2] + v},0.5)`;
      g.fillRect(rnd() * w, rnd() * h, 2, 2);
    }
    g.strokeStyle = 'rgba(0,0,0,0.35)';
    g.lineWidth = 2;
    const n = kind === 'plaza' ? 8 : kind === 'garage' ? 2 : 4;
    for (let i = 0; i <= n; i++) {
      g.beginPath(); g.moveTo(0, (i * h) / n); g.lineTo(w, (i * h) / n); g.stroke();
      g.beginPath(); g.moveTo((i * w) / n, 0); g.lineTo((i * w) / n, h); g.stroke();
    }
    if (kind === 'garage') {
      g.strokeStyle = 'rgba(240,240,230,0.8)'; g.lineWidth = 4;
      for (let i = 0; i < 4; i++) { g.beginPath(); g.moveTo(i * 64 + 4, 20); g.lineTo(i * 64 + 4, 120); g.stroke(); }
    }
  }, { repeat: true });
}

// ---------------- giant desk ----------------
export function paperTexture() {
  return canvasTex('paper', 512, 724, (g, w, h) => {
    g.fillStyle = '#b8b2a4'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(70,110,170,0.55)'; g.lineWidth = 2;
    for (let y = 70; y < h; y += 22) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
    g.strokeStyle = 'rgba(200,60,60,0.6)';
    g.beginPath(); g.moveTo(70, 0); g.lineTo(70, h); g.stroke();
    // a few scribbles
    g.strokeStyle = 'rgba(30,40,80,0.55)'; g.lineWidth = 3;
    const rnd = seeded(5);
    for (let l = 0; l < 9; l++) {
      const y = 92 + l * 44;
      g.beginPath(); g.moveTo(90, y);
      let x = 90;
      while (x < 90 + 200 + rnd() * 180) { x += 8 + rnd() * 10; g.lineTo(x, y - rnd() * 9); }
      g.stroke();
    }
  });
}

export function bookCoverTexture(hex, title) {
  return canvasTex('book-' + hex + title, 256, 256, (g, w, h) => {
    g.fillStyle = css(hex); g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(255,255,255,0.08)'; g.fillRect(0, 0, 18, h);
    g.strokeStyle = 'rgba(255,220,150,0.8)'; g.lineWidth = 4;
    g.strokeRect(34, 30, w - 68, h - 60);
    g.fillStyle = 'rgba(255,225,160,0.9)';
    g.font = 'bold 30px Georgia, serif';
    g.textAlign = 'center';
    g.fillText(title, w / 2 + 6, h / 2 - 6);
    g.font = '16px Georgia, serif';
    g.fillText('VOLUME ' + (title.length % 4 + 1), w / 2 + 6, h / 2 + 26);
  });
}

export function pagesTexture() {
  return canvasTex('pages', 64, 64, (g, w, h) => {
    g.fillStyle = '#d8ceb4'; g.fillRect(0, 0, w, h);
    g.fillStyle = 'rgba(120,100,70,0.35)';
    for (let y = 0; y < h; y += 3) g.fillRect(0, y, w, 1);
  }, { repeat: true });
}

export function keyboardTexture() {
  return canvasTex('keyboard', 512, 160, (g, w, h) => {
    g.fillStyle = '#26282c'; g.fillRect(0, 0, w, h);
    const rows = 5, key = 26, gap = 5;
    for (let r = 0; r < rows; r++) {
      let x = 14 + r * 6;
      while (x < w - 30) {
        const kw = r === 4 && x > 150 && x < 330 ? 170 : key;
        const gr = g.createLinearGradient(0, 14 + r * 29, 0, 14 + r * 29 + key);
        gr.addColorStop(0, '#4a4d54'); gr.addColorStop(1, '#383a40');
        g.fillStyle = gr;
        g.fillRect(x, 14 + r * 29, kw, key);
        x += kw + gap;
      }
    }
  });
}

export function laptopTexture() {
  return canvasTex('laptop', 512, 360, (g, w, h) => {
    g.fillStyle = '#9ea2a8'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#26282c'; g.fillRect(40, 30, w - 80, 190);
    const kb = keyboardTexture().image;
    g.drawImage(kb, 46, 36, w - 92, 178);
    g.fillStyle = '#8e9298'; g.fillRect(w / 2 - 80, 240, 160, 100); // trackpad
    g.strokeStyle = '#7a7e84'; g.strokeRect(w / 2 - 80, 240, 160, 100);
  });
}

export function rulerTexture() {
  return canvasTex('ruler', 128, 512, (g, w, h) => {
    g.fillStyle = '#d6b840'; g.fillRect(0, 0, w, h);
    g.fillStyle = '#2a2418';
    for (let i = 0; i < 100; i++) {
      const y = (i / 100) * h;
      const len = i % 10 === 0 ? 46 : i % 5 === 0 ? 30 : 16;
      g.fillRect(0, y, len, 2);
      g.fillRect(w - len, y, len, 2);
    }
    g.font = 'bold 18px sans-serif';
    for (let i = 0; i < 10; i++) g.fillText(String(i), 52, (i / 10) * h + 18);
  }, { repeat: true });
}

export function phoneTexture() {
  return canvasTex('phone', 160, 320, (g, w, h) => {
    g.fillStyle = '#0c0d10'; g.fillRect(0, 0, w, h);
    const gr = g.createLinearGradient(0, 0, w, h);
    gr.addColorStop(0, '#2a3a7a'); gr.addColorStop(0.5, '#7a3a8a'); gr.addColorStop(1, '#e08a4a');
    g.fillStyle = gr; g.fillRect(8, 10, w - 16, h - 20);
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.font = 'bold 34px sans-serif'; g.textAlign = 'center';
    g.fillText('12:47', w / 2, 70);
    for (let i = 0; i < 12; i++) {
      g.fillStyle = `hsl(${i * 30},60%,60%)`;
      g.fillRect(22 + (i % 4) * 32, 130 + Math.floor(i / 4) * 40, 22, 22);
    }
  });
}

export function stickyTexture() {
  return canvasTex('sticky', 128, 128, (g, w, h) => {
    g.fillStyle = '#d8c25a'; g.fillRect(0, 0, w, h);
    g.strokeStyle = 'rgba(40,40,90,0.7)'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(20, 40); g.bezierCurveTo(40, 20, 70, 60, 104, 34); g.stroke();
    g.beginPath(); g.moveTo(20, 70); g.lineTo(96, 70); g.stroke();
    g.beginPath(); g.arc(60, 98, 14, 0, Math.PI * 2); g.stroke();
  });
}

// ---------------- kitchen ----------------
export function woodTexture(light) {
  return canvasTex('wood' + light, 256, 256, (g, w, h) => {
    const rnd = seeded(light ? 3 : 4);
    g.fillStyle = light ? '#a8784a' : '#7a4a2a'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 70; i++) {
      g.strokeStyle = `rgba(${light ? '90,55,25' : '50,28,12'},${0.15 + rnd() * 0.3})`;
      g.lineWidth = 1 + rnd() * 2;
      const y = rnd() * h;
      g.beginPath(); g.moveTo(0, y);
      for (let x = 0; x <= w; x += 16) g.lineTo(x, y + Math.sin(x * 0.03 + i) * 4);
      g.stroke();
    }
  }, { repeat: true });
}

export function cerealTexture() {
  return canvasTex('cereal', 256, 384, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#d8452a'); gr.addColorStop(1, '#f0a02a');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    g.fillStyle = '#fff3c0';
    g.font = 'bold 54px sans-serif'; g.textAlign = 'center';
    g.fillText('OAT', w / 2, 80); g.fillText('STARS', w / 2, 136);
    g.fillStyle = '#ffe070';
    for (let i = 0; i < 9; i++) {
      const x = 50 + (i % 3) * 78, y = 210 + Math.floor(i / 3) * 56;
      g.beginPath();
      for (let k = 0; k < 10; k++) {
        const r = k % 2 ? 9 : 22, a = (k / 10) * Math.PI * 2;
        g.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
      }
      g.fill();
    }
  });
}

export function stripeTexture(a, b) {
  return canvasTex('stripe' + a + b, 128, 32, (g, w, h) => {
    g.fillStyle = a; g.fillRect(0, 0, w, h);
    g.fillStyle = b;
    for (let x = -32; x < w + 32; x += 64) {
      g.beginPath(); g.moveTo(x, h); g.lineTo(x + 32, h); g.lineTo(x + 64, 0); g.lineTo(x + 32, 0); g.closePath(); g.fill();
    }
  }, { repeat: true });
}

// Backbox art for the pinball table (original design).
export function backboxTexture() {
  return canvasTex('backbox', 512, 288, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, w, h);
    gr.addColorStop(0, '#1a0640'); gr.addColorStop(1, '#40083a');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    const rnd = seeded(12);
    for (let i = 0; i < 40; i++) {
      g.strokeStyle = `hsla(${rnd() * 360},90%,60%,0.5)`;
      g.lineWidth = 2;
      g.beginPath(); g.arc(rnd() * w, rnd() * h, 6 + rnd() * 40, 0, Math.PI * 2); g.stroke();
    }
    g.fillStyle = '#ffe14a';
    g.font = 'bold 88px sans-serif'; g.textAlign = 'center';
    g.shadowColor = '#ff40c0'; g.shadowBlur = 18;
    g.fillText('PANIC', w / 2, 150);
    g.font = 'bold 28px sans-serif'; g.fillStyle = '#4af0ff';
    g.fillText('MULTIBALL MADNESS', w / 2, 200);
    g.fillText('◆ 2 RIDERS ◆ HIGH SCORE ◆', w / 2, 240);
  });
}

// ---------------- materials for surface looks ----------------
// Returns { top, side, uv: 'object' | 'world', repeat } for a surface look.
export function lookMaterials(look, s) {
  const key = look + (s.color || '') + (s.title || '');
  if (matCache.has(key)) return matCache.get(key);
  const std = (o) => new THREE.MeshStandardMaterial(o);
  let r;
  switch (look) {
    case 'paper': r = { top: std({ map: paperTexture(), roughness: 0.9 }), side: std({ color: 0xc8c2b4, roughness: 0.9 }), uv: 'object' }; break;
    case 'book': {
      const top = std({ map: bookCoverTexture(s.color || 0x7a2a2a, s.title || 'ATLAS'), roughness: 0.6 });
      const side = std({ map: pagesTexture(), roughness: 0.9 });
      side.map.repeat.set(1, 1);
      r = { top, side, uv: 'object' };
      break;
    }
    case 'laptop': r = { top: std({ map: laptopTexture(), roughness: 0.35, metalness: 0.7 }), side: std({ color: 0x9ea2a8, roughness: 0.3, metalness: 0.85 }), uv: 'object' }; break;
    case 'keyboard': r = { top: std({ map: keyboardTexture(), roughness: 0.6 }), side: std({ color: 0x2a2c30, roughness: 0.5 }), uv: 'object' }; break;
    case 'phone': r = { top: new THREE.MeshPhysicalMaterial({ map: phoneTexture(), emissiveMap: phoneTexture(), emissive: 0xffffff, emissiveIntensity: 0.35, roughness: 0.08, clearcoat: 1 }), side: std({ color: 0x1a1c20, roughness: 0.3, metalness: 0.8 }), uv: 'object' }; break;
    case 'sticky': r = { top: std({ map: stickyTexture(), roughness: 0.85 }), side: std({ color: 0xb8a44a, roughness: 0.9 }), uv: 'object' }; break;
    case 'ruler': { const t = rulerTexture(); r = { top: std({ map: t, roughness: 0.4 }), side: std({ color: 0xb89a30, roughness: 0.5 }), uv: 'ramp' }; break; }
    case 'sidewalk': { const t = pavingTexture('side'); t.repeat.set(0.25, 0.25); r = { top: std({ map: t, roughness: 0.9 }), side: std({ color: 0x8a8884, roughness: 0.9 }), uv: 'world' }; break; }
    case 'plaza': { const t = pavingTexture('plaza'); r = { top: std({ map: t, roughness: 0.8 }), side: std({ color: 0x9a8a78, roughness: 0.9 }), uv: 'world' }; break; }
    case 'garage': { const t = pavingTexture('garage'); r = { top: std({ map: t, roughness: 0.85 }), side: std({ color: 0x7a7a78, roughness: 0.9 }), uv: 'world' }; break; }
    case 'board': { const t = woodTexture(true); r = { top: std({ map: t, roughness: 0.6 }), side: std({ map: t, roughness: 0.6 }), uv: 'world' }; break; }
    case 'spoon': { const t = woodTexture(true); r = { top: std({ map: t, roughness: 0.5 }), side: std({ color: 0x8a5a30, roughness: 0.6 }), uv: 'world' }; break; }
    case 'plate': r = { top: new THREE.MeshPhysicalMaterial({ color: 0x8e9aa2, roughness: 0.15, clearcoat: 1 }), side: std({ color: 0xa8b4bc, roughness: 0.2 }), uv: 'object' }; break;
    case 'wire': r = { top: std({ color: 0x8a90a0, roughness: 0.25, metalness: 1, map: stripeTexture('#7a8090', '#a8b0c0') }), side: std({ color: 0x9aa0b0, roughness: 0.2, metalness: 1 }), uv: 'world' }; break;
    default: r = { top: std({ color: 0x666666 }), side: std({ color: 0x444444 }), uv: 'world' };
  }
  matCache.set(key, r);
  return r;
}

// ---------------- room interiors ----------------
export function windowSkyTexture() {
  return canvasTex('windowsky', 512, 320, (g, w, h) => {
    const gr = g.createLinearGradient(0, 0, 0, h);
    gr.addColorStop(0, '#5a8ac8'); gr.addColorStop(0.7, '#a8c8e8'); gr.addColorStop(1, '#e8dcc8');
    g.fillStyle = gr; g.fillRect(0, 0, w, h);
    const rnd = seeded(77);
    for (let i = 0; i < 26; i++) {
      g.fillStyle = `rgba(255,255,255,${0.25 + rnd() * 0.4})`;
      const x = rnd() * w, y = 30 + rnd() * h * 0.5;
      for (let k = 0; k < 5; k++) { g.beginPath(); g.arc(x + k * 14, y + Math.sin(k) * 4, 12 + rnd() * 10, 0, Math.PI * 2); g.fill(); }
    }
    // distant hills and trees
    g.fillStyle = '#5a7a5a';
    g.beginPath(); g.moveTo(0, h);
    for (let x = 0; x <= w; x += 16) g.lineTo(x, h - 50 - Math.sin(x * 0.02) * 18 - rnd() * 8);
    g.lineTo(w, h); g.fill();
    // window frame
    g.fillStyle = '#e8e2d6';
    g.fillRect(0, 0, w, 12); g.fillRect(0, h - 12, w, 12); g.fillRect(0, 0, 12, h); g.fillRect(w - 12, 0, 12, h);
    g.fillRect(w / 2 - 6, 0, 12, h); g.fillRect(0, h / 2 - 6, w, 12);
  });
}

export function wallpaperTexture(base, line) {
  return canvasTex('wallpaper' + base + line, 128, 128, (g, w, h) => {
    g.fillStyle = base; g.fillRect(0, 0, w, h);
    g.fillStyle = line;
    for (let x = 0; x < w; x += 32) g.fillRect(x, 0, 6, h);
  }, { repeat: true });
}

export function spinesTexture() {
  return canvasTex('spines', 512, 128, (g, w, h) => {
    g.fillStyle = '#2a1c12'; g.fillRect(0, 0, w, h);
    const rnd = seeded(31);
    let x = 0;
    while (x < w) {
      const bw = 10 + rnd() * 18, bh = h * (0.7 + rnd() * 0.28);
      g.fillStyle = `hsl(${rnd() * 360},${30 + rnd() * 30}%,${25 + rnd() * 25}%)`;
      g.fillRect(x, h - bh, bw - 1, bh);
      g.fillStyle = 'rgba(255,220,150,0.5)';
      g.fillRect(x + 2, h - bh + 10, bw - 5, 3);
      x += bw;
    }
  }, { repeat: true });
}

export function cabinetTexture() {
  return canvasTex('cabinet', 128, 128, (g, w, h) => {
    g.fillStyle = '#d8d2c6'; g.fillRect(0, 0, w, h);
    g.strokeStyle = '#a8a296'; g.lineWidth = 4; g.strokeRect(8, 8, w - 16, h - 16);
    g.fillStyle = '#8a8478'; g.fillRect(w - 26, h / 2 - 14, 6, 28);
  }, { repeat: true });
}

export function checkerTexture(a, b) {
  return canvasTex('checker' + a + b, 128, 128, (g, w, h) => {
    for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
      g.fillStyle = (x + y) % 2 ? a : b;
      g.fillRect(x * 64, y * 64, 64, 64);
    }
  }, { repeat: true });
}

export function carpetTexture() {
  return canvasTex('carpet', 256, 256, (g, w, h) => {
    g.fillStyle = '#120a1e'; g.fillRect(0, 0, w, h);
    const rnd = seeded(8);
    for (let i = 0; i < 60; i++) {
      g.strokeStyle = ['#ff3ad0', '#3ae0ff', '#ffe14a'][i % 3];
      g.globalAlpha = 0.5;
      g.lineWidth = 3;
      const x = rnd() * w, y = rnd() * h;
      if (i % 2) { g.beginPath(); g.arc(x, y, 6 + rnd() * 10, 0, Math.PI * 2); g.stroke(); }
      else { g.beginPath(); g.moveTo(x, y); g.lineTo(x + 14, y + 8); g.lineTo(x + 4, y + 20); g.stroke(); }
    }
    g.globalAlpha = 1;
  }, { repeat: true });
}

export function arcadeScreenTexture(i) {
  return canvasTex('arcscreen' + i, 128, 160, (g, w, h) => {
    const hue = (i * 67) % 360;
    g.fillStyle = `hsl(${hue},70%,12%)`; g.fillRect(0, 0, w, h);
    g.fillStyle = `hsl(${hue},90%,60%)`;
    g.fillRect(8, 8, w - 16, 22);
    const rnd = seeded(i + 3);
    for (let k = 0; k < 14; k++) {
      g.fillStyle = `hsl(${(hue + k * 40) % 360},90%,${50 + rnd() * 20}%)`;
      g.fillRect(14 + rnd() * (w - 34), 44 + rnd() * (h - 60), 6 + rnd() * 10, 6 + rnd() * 10);
    }
  });
}
