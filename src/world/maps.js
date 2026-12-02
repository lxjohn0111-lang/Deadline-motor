// Arena definitions. All maps float high above a night city.
// Surface types:
//   rect   { cx, cz, w, d, y, rot }
//   circle { cx, cz, r, y }
//   ring   { cx, cz, r0, r1, y }
//   ramp   { cx, cz, w, len, rot, y0, y1 }      (solid wedge, rises along local +z)
//   mound  { cx, cz, w, len, rot, h, base, top } (table-top kicker, approachable from both ends)
// Obstacles: { x, z, w, d, h, y, rot } solid boxes.
// Spawns: { x, z, h } heading h uses forward = (sin h, cos h).

const ring = (n, r, y = 0, offset = 0) => {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = offset + (i / n) * Math.PI * 2;
    out.push({ x: Math.sin(a) * r, z: Math.cos(a) * r, y });
  }
  return out;
};

const facingCenter = (pts) => pts.map((p) => ({ ...p, h: Math.atan2(-p.x, -p.z) }));
// Spawns facing tangentially (riders start circling, gives a nicer opening).
const tangential = (pts, dir = 1) => pts.map((p) => ({ ...p, h: Math.atan2(-p.x, -p.z) + dir * 0.9 }));

export const MAPS = [
  {
    id: 'basin',
    name: 'NEON BASIN',
    desc: 'A wide open concrete deck. Pure speed, nowhere to hide.',
    level: 1,
    size: 190,
    surfaces: [
      { type: 'rect', cx: 0, cz: 0, w: 190, d: 190, y: 0 },
      { type: 'mound', cx: 0, cz: 42, w: 14, len: 26, rot: Math.PI / 2, h: 2.2, top: 8 },
      { type: 'mound', cx: 0, cz: -42, w: 14, len: 26, rot: Math.PI / 2, h: 2.2, top: 8 },
      { type: 'mound', cx: 42, cz: 0, w: 14, len: 26, rot: 0, h: 2.2, top: 8 },
      { type: 'mound', cx: -42, cz: 0, w: 14, len: 26, rot: 0, h: 2.2, top: 8 },
    ],
    obstacles: [],
    spawns: tangential(ring(6, 62, 0, Math.PI / 4)),
    pickups: [...ring(4, 20, 0, Math.PI / 4), ...ring(4, 70, 0, 0), ...ring(4, 80, 0, Math.PI / 4)],
    marks: { mode: 0, half: 95, lanes: 1 },
    theme: 'basin',
  },
  {
    id: 'halo',
    name: 'CRIMSON HALO',
    desc: 'A ring of glass-red steel around a bottomless core. Cross the bridge if you dare.',
    level: 1,
    size: 200,
    surfaces: [
      { type: 'ring', cx: 0, cz: 0, r0: 24, r1: 98, y: 0 },
      { type: 'rect', cx: 0, cz: 0, w: 10, d: 52, y: 0 },
      { type: 'mound', cx: 0, cz: 62, w: 16, len: 24, rot: Math.PI / 2, h: 2, top: 7 },
      { type: 'mound', cx: 0, cz: -62, w: 16, len: 24, rot: Math.PI / 2, h: 2, top: 7 },
    ],
    obstacles: [],
    spawns: tangential(ring(6, 64, 0, Math.PI / 6), 1),
    pickups: [...ring(6, 46, 0, 0), ...ring(6, 82, 0, Math.PI / 6), { x: 0, z: 0, y: 0 }],
    marks: { mode: 1, half: 98, inner: 24 },
    theme: 'halo',
  },
  {
    id: 'decks',
    name: 'TWIN DECKS',
    desc: 'Two stacked levels joined by steep ramps. Drop down on your rivals.',
    level: 2,
    size: 200,
    surfaces: [
      { type: 'rect', cx: 0, cz: 0, w: 210, d: 140, y: 0 },
      { type: 'rect', cx: 0, cz: 0, w: 84, d: 84, y: 9 },
      { type: 'ramp', cx: -42 - 22, cz: 0, w: 16, len: 44, rot: Math.PI / 2, y0: 0, y1: 9 },
      { type: 'ramp', cx: 42 + 22, cz: 0, w: 16, len: 44, rot: -Math.PI / 2, y0: 0, y1: 9 },
    ],
    obstacles: [],
    spawns: [
      { x: -80, z: -50, h: 0.6 }, { x: 80, z: 50, h: Math.PI + 0.6 }, { x: 80, z: -50, h: -0.6 },
      { x: -80, z: 50, h: Math.PI - 0.6 }, { x: 0, z: -58, h: Math.PI / 2 }, { x: 0, z: 58, h: -Math.PI / 2 },
    ],
    pickups: [
      { x: 0, z: 0, y: 9 }, { x: 25, z: 25, y: 9 }, { x: -25, z: -25, y: 9 },
      { x: -90, z: 0, y: 0 }, { x: 90, z: 0, y: 0 }, { x: 0, z: 56, y: 0 }, { x: 0, z: -56, y: 0 },
      { x: -60, z: 52, y: 0 }, { x: 60, z: -52, y: 0 }, { x: 0, z: 0, y: 0 },
    ],
    marks: { mode: 0, half: 70, halfX: 105, lanes: 2 },
    theme: 'decks',
  },
  {
    id: 'cross',
    name: 'SKYWAY CROSS',
    desc: 'Four narrow skyways around a raised summit. Control the high ground.',
    level: 4,
    size: 220,
    surfaces: [
      { type: 'rect', cx: 0, cz: 0, w: 84, d: 84, y: 0 },
      { type: 'rect', cx: 0, cz: 72, w: 34, d: 62, y: 0 },
      { type: 'rect', cx: 0, cz: -72, w: 34, d: 62, y: 0 },
      { type: 'rect', cx: 72, cz: 0, w: 62, d: 34, y: 0 },
      { type: 'rect', cx: -72, cz: 0, w: 62, d: 34, y: 0 },
      { type: 'rect', cx: 0, cz: 118, w: 64, d: 34, y: 0 },
      { type: 'rect', cx: 0, cz: -118, w: 64, d: 34, y: 0 },
      { type: 'rect', cx: 118, cz: 0, w: 34, d: 64, y: 0 },
      { type: 'rect', cx: -118, cz: 0, w: 34, d: 64, y: 0 },
      { type: 'rect', cx: 0, cz: 0, w: 22, d: 22, y: 4, thick: 4.1 },
      { type: 'ramp', cx: 0, cz: -19, w: 10, len: 16, rot: 0, y0: 0, y1: 4 },
      { type: 'ramp', cx: 0, cz: 19, w: 10, len: 16, rot: Math.PI, y0: 0, y1: 4 },
      { type: 'ramp', cx: -19, cz: 0, w: 10, len: 16, rot: Math.PI / 2, y0: 0, y1: 4 },
      { type: 'ramp', cx: 19, cz: 0, w: 10, len: 16, rot: -Math.PI / 2, y0: 0, y1: 4 },
    ],
    obstacles: [],
    spawns: [
      { x: 0, z: 112, h: Math.PI }, { x: 0, z: -112, h: 0 }, { x: 112, z: 0, h: -Math.PI / 2 },
      { x: -112, z: 0, h: Math.PI / 2 }, { x: 30, z: 30, h: -2.4 }, { x: -30, z: -30, h: 0.8 },
    ],
    pickups: [
      { x: 0, z: 0, y: 4 }, { x: 0, z: 80, y: 0 }, { x: 0, z: -80, y: 0 }, { x: 80, z: 0, y: 0 }, { x: -80, z: 0, y: 0 },
      { x: 22, z: 118, y: 0 }, { x: -22, z: -118, y: 0 }, { x: 118, z: -22, y: 0 }, { x: -118, z: 22, y: 0 },
      { x: 30, z: -30, y: 0 }, { x: -30, z: 30, y: 0 },
    ],
    marks: { mode: 2, half: 42 },
    theme: 'cross',
  },
  {
    id: 'pylon',
    name: 'PYLON GRID',
    desc: 'A forest of glowing monoliths. Weave, cut, and never blink.',
    level: 6,
    size: 190,
    surfaces: [
      { type: 'rect', cx: 0, cz: 0, w: 190, d: 190, y: 0 },
    ],
    obstacles: (() => {
      const o = [];
      for (let i = -1.5; i <= 1.5; i++) for (let j = -1.5; j <= 1.5; j++) {
        if (Math.abs(i) < 1 && Math.abs(j) < 1) continue;
        o.push({ x: i * 40, z: j * 40, w: 7, d: 7, h: 16, y: 0, rot: 0 });
      }
      o.push({ x: 0, z: 0, w: 9, d: 9, h: 26, y: 0, rot: Math.PI / 4 });
      return o;
    })(),
    spawns: [
      { x: -80, z: -80, h: Math.PI / 4 }, { x: 80, z: 80, h: -3 * Math.PI / 4 }, { x: 80, z: -80, h: -Math.PI / 4 },
      { x: -80, z: 80, h: 3 * Math.PI / 4 }, { x: 0, z: -84, h: 0 }, { x: 0, z: 84, h: Math.PI },
    ],
    pickups: [
      { x: 20, z: 20, y: 0 }, { x: -20, z: -20, y: 0 }, { x: 20, z: -20, y: 0 }, { x: -20, z: 20, y: 0 },
      { x: 0, z: 60, y: 0 }, { x: 0, z: -60, y: 0 }, { x: 60, z: 0, y: 0 }, { x: -60, z: 0, y: 0 },
      { x: 80, z: 0, y: 0 }, { x: -80, z: 0, y: 0 },
    ],
    marks: { mode: 3, half: 95 },
    theme: 'pylon',
  },
  {
    id: 'ziggurat',
    name: 'GOLDEN ZIGGURAT',
    desc: 'Three terraces stacked like a temple. Ramps up, cliffs down.',
    level: 9,
    size: 210,
    surfaces: [
      { type: 'rect', cx: 0, cz: 0, w: 210, d: 210, y: 0 },
      { type: 'rect', cx: 0, cz: 0, w: 124, d: 124, y: 5, thick: 5.1 },
      { type: 'rect', cx: 0, cz: 0, w: 54, d: 54, y: 10, thick: 5.1 },
      { type: 'ramp', cx: 0, cz: -62 - 12, w: 14, len: 24, rot: 0, y0: 0, y1: 5 },
      { type: 'ramp', cx: 0, cz: 62 + 12, w: 14, len: 24, rot: Math.PI, y0: 0, y1: 5 },
      { type: 'ramp', cx: -62 - 12, cz: 0, w: 14, len: 24, rot: Math.PI / 2, y0: 0, y1: 5 },
      { type: 'ramp', cx: 62 + 12, cz: 0, w: 14, len: 24, rot: -Math.PI / 2, y0: 0, y1: 5 },
      { type: 'ramp', cx: 36, cz: -27 - 11, w: 12, len: 22, rot: 0, y0: 5, y1: 10 },
      { type: 'ramp', cx: -36, cz: 27 + 11, w: 12, len: 22, rot: Math.PI, y0: 5, y1: 10 },
    ],
    obstacles: [],
    spawns: [
      { x: -90, z: -90, h: Math.PI / 4 }, { x: 90, z: 90, h: -3 * Math.PI / 4 }, { x: 90, z: -90, h: -Math.PI / 4 },
      { x: -90, z: 90, h: 3 * Math.PI / 4 }, { x: 0, z: -95, h: Math.PI / 2 }, { x: 0, z: 95, h: -Math.PI / 2 },
    ],
    pickups: [
      { x: 0, z: 0, y: 10 }, { x: 40, z: 40, y: 5 }, { x: -40, z: -40, y: 5 }, { x: 40, z: -40, y: 5 },
      { x: -40, z: 40, y: 5 }, { x: 85, z: 0, y: 0 }, { x: -85, z: 0, y: 0 }, { x: 0, z: 85, y: 0 }, { x: 0, z: -85, y: 0 },
    ],
    marks: { mode: 0, half: 105, lanes: 1 },
    theme: 'ziggurat',
  },
  {
    id: 'dualcore',
    name: 'DUAL CORE',
    desc: 'Two reactor discs linked by twin bridges. Crossfire guaranteed.',
    level: 12,
    size: 260,
    surfaces: [
      { type: 'circle', cx: -70, cz: 0, r: 62, y: 0 },
      { type: 'circle', cx: 70, cz: 0, r: 62, y: 0 },
      { type: 'rect', cx: 0, cz: 30, w: 40, d: 18, y: 0 },
      { type: 'rect', cx: 0, cz: -30, w: 40, d: 18, y: 0 },
      { type: 'mound', cx: -70, cz: 0, w: 14, len: 26, rot: 0, h: 2.2, top: 8 },
      { type: 'mound', cx: 70, cz: 0, w: 14, len: 26, rot: 0, h: 2.2, top: 8 },
    ],
    obstacles: [],
    spawns: [
      { x: -70, z: -45, h: Math.PI / 2 }, { x: 70, z: 45, h: -Math.PI / 2 }, { x: 70, z: -45, h: -Math.PI / 2 },
      { x: -70, z: 45, h: Math.PI / 2 }, { x: -115, z: 0, h: 0 }, { x: 115, z: 0, h: Math.PI },
    ],
    pickups: [
      { x: 0, z: 30, y: 0 }, { x: 0, z: -30, y: 0 }, { x: -70, z: 35, y: 0 }, { x: -70, z: -35, y: 0 },
      { x: 70, z: 35, y: 0 }, { x: 70, z: -35, y: 0 }, { x: -110, z: 0, y: 0 }, { x: 110, z: 0, y: 0 },
    ],
    marks: { mode: 4, half: 62, centers: [-70, 70] },
    theme: 'dualcore',
  },
];

export const THEMES = {
  basin: {
    floor: { base: 0x8d9096, base2: 0x6e7177, rough: 0.42, paint: 0xf0b429, neon: 0xff8a1f, wet: 0.5, tile: 12 },
    side: 0x15171c, edge: 0xff9a2e, under: 0x0a0b0f,
    sky: { top: 0x01030c, mid: 0x0a1433, horizon: 0x2c3a6e, glow: 0xff7a3d, moon: [0.35, 0.42, -0.84], moonSize: 0.035, stars: 1 },
    fog: { color: 0x0b1330, density: 0.0021 },
    light: { moon: 0x9fb4ff, moonI: 1.25, hemiSky: 0x5a6fb0, hemiGround: 0x22140f, hemiI: 0.55, exposure: 1.0 },
    city: 0xffb26b, clouds: 0x1c2648,
  },
  halo: {
    floor: { base: 0x5a0b12, base2: 0x3d060b, rough: 0.16, paint: 0xffd0dc, neon: 0xff2a6a, wet: 0.95, tile: 10 },
    side: 0x120306, edge: 0xff3d7a, under: 0x080203,
    sky: { top: 0x000000, mid: 0x07040d, horizon: 0x2a0d24, glow: 0xff3d6a, moon: [-0.55, 0.38, -0.74], moonSize: 0.05, stars: 1.4 },
    fog: { color: 0x12060f, density: 0.0018 },
    light: { moon: 0xc8c8ff, moonI: 1.1, hemiSky: 0x5b3a6b, hemiGround: 0x2a0508, hemiI: 0.5, exposure: 1.05 },
    city: 0xff6a8a, clouds: 0x241020,
  },
  decks: {
    floor: { base: 0x2b3038, base2: 0x1e2228, rough: 0.32, paint: 0xe8f1ff, neon: 0x1fe0ff, wet: 0.75, tile: 10 },
    side: 0x0c1218, edge: 0x1fe0ff, under: 0x06090c,
    sky: { top: 0x00040a, mid: 0x04192a, horizon: 0x0d4458, glow: 0x2ad1ff, moon: [0.6, 0.3, 0.74], moonSize: 0.03, stars: 1 },
    fog: { color: 0x06202c, density: 0.0022 },
    light: { moon: 0xa8e6ff, moonI: 1.2, hemiSky: 0x3a7a96, hemiGround: 0x0a1416, hemiI: 0.55, exposure: 1.05 },
    city: 0x7fe3ff, clouds: 0x0e2a36,
  },
  cross: {
    floor: { base: 0x4a5266, base2: 0x343a4a, rough: 0.28, paint: 0x9df3ff, neon: 0x7b5cff, wet: 0.7, tile: 12 },
    side: 0x10121c, edge: 0x9a7bff, under: 0x08080f,
    sky: { top: 0x070a26, mid: 0x2b1b4f, horizon: 0xff7a4a, glow: 0xff9a5a, moon: [-0.2, 0.22, 0.95], moonSize: 0.06, stars: 0.6 },
    fog: { color: 0x3a2346, density: 0.0019 },
    light: { moon: 0xffc6a0, moonI: 1.3, hemiSky: 0x8a6ab0, hemiGround: 0x2a1a20, hemiI: 0.65, exposure: 1.0 },
    city: 0xffc080, clouds: 0x4a2a4a,
  },
  pylon: {
    floor: { base: 0x262b2a, base2: 0x1a1e1d, rough: 0.24, paint: 0x6dff8a, neon: 0x3dff7a, wet: 0.85, tile: 10 },
    side: 0x0a0f0c, edge: 0x3dff7a, under: 0x050806,
    sky: { top: 0x000503, mid: 0x02120c, horizon: 0x0b3a26, glow: 0x3dff9a, moon: [0.2, 0.5, 0.84], moonSize: 0.03, stars: 0.8 },
    fog: { color: 0x061a12, density: 0.0028 },
    light: { moon: 0xb0ffd0, moonI: 1.0, hemiSky: 0x2e6a4e, hemiGround: 0x081008, hemiI: 0.5, exposure: 1.1 },
    city: 0x8affb0, clouds: 0x0c2a1c,
  },
  ziggurat: {
    floor: { base: 0x3a3428, base2: 0x2a251c, rough: 0.34, paint: 0xffc531, neon: 0xffae2e, wet: 0.6, tile: 14 },
    side: 0x15110a, edge: 0xffb43a, under: 0x0a0805,
    sky: { top: 0x00020a, mid: 0x0a1230, horizon: 0x3a3060, glow: 0xffb050, moon: [0.1, 0.32, -0.94], moonSize: 0.075, stars: 1.2 },
    fog: { color: 0x14142a, density: 0.0019 },
    light: { moon: 0xffe2b0, moonI: 1.3, hemiSky: 0x6a6a9a, hemiGround: 0x2a1a0a, hemiI: 0.55, exposure: 1.0 },
    city: 0xffcf80, clouds: 0x2a2440,
  },
  dualcore: {
    floor: { base: 0x241c33, base2: 0x181226, rough: 0.2, paint: 0xd6a8ff, neon: 0xb35cff, wet: 0.9, tile: 10 },
    side: 0x0e0816, edge: 0xc07dff, under: 0x07040b,
    sky: { top: 0x01000a, mid: 0x120a2e, horizon: 0x3a1a5e, glow: 0x6affd8, moon: [-0.4, 0.45, 0.8], moonSize: 0.04, stars: 1.3, aurora: 1 },
    fog: { color: 0x150c28, density: 0.0019 },
    light: { moon: 0xd8c0ff, moonI: 1.15, hemiSky: 0x6a4aa0, hemiGround: 0x180a18, hemiI: 0.55, exposure: 1.05 },
    city: 0xc89aff, clouds: 0x22163a,
  },
};

export const mapById = (id) => MAPS.find((m) => m.id === id) || MAPS[0];
