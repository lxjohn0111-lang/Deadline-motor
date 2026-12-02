// Arena definitions. Every arena is walled: hitting a wall slides/bounces you, it never kills.
// Only light trails eliminate (and falling twice through a jump gap).
//
// Surface types:
//   rect   { cx, cz, w, d, y, rot, thick }
//   circle { cx, cz, r, y }
//   ring   { cx, cz, r0, r1, y }
//   ramp   { cx, cz, w, len, rot, y0, y1 }      solid wedge, rises along local +z = world (sin rot, cos rot)
//   mound  { cx, cz, w, len, rot, h, top }      table-top kicker, ride it from either end
// obstacles: { x, z, w, d, h, y, rot, style }   style: rock | container | ice | pylon | ac | block
// walls:     { x1, z1, x2, z2, h }              low barriers (jumpable when h <= 1.3)
// pads:      { type: 'boost'|'jump', x, z, rot, w, l }
// noWalls:   { x, z, r }                        open edges where a jump crosses a gap
// spawns:    { x, z, h, y }                     heading h: forward = (sin h, cos h)

const PI = Math.PI;
const R = (cx, cz, w, d, y = 0, extra = {}) => ({ type: 'rect', cx, cz, w, d, y, ...extra });
const ramp = (cx, cz, w, len, rot, y0, y1) => ({ type: 'ramp', cx, cz, w, len, rot, y0, y1 });
const mound = (cx, cz, w, len, rot, h, top) => ({ type: 'mound', cx, cz, w, len, rot, h, top });
const pad = (type, x, z, rot, w = 7, l = 9) => ({ type, x, z, rot, w, l });
const box = (x, z, w, d, h, style, rot = 0, y = 0) => ({ x, z, w, d, h, y, rot, style });
const low = (x1, z1, x2, z2, h = 1.2) => ({ x1, z1, x2, z2, h });
const toCenter = (x, z) => Math.atan2(-x, -z);

const ring = (n, r, y = 0, offset = 0) => {
  const out = [];
  for (let i = 0; i < n; i++) {
    const a = offset + (i / n) * PI * 2;
    out.push({ x: Math.sin(a) * r, z: Math.cos(a) * r, y });
  }
  return out;
};
const tangential = (pts, dir = 1) => pts.map((p) => ({ ...p, h: toCenter(p.x, p.z) + dir * 0.9 }));

export const MAPS = [
  // ------------------------------------------------------------------ 1
  {
    id: 'basin',
    name: 'NEON BASIN',
    desc: 'A huge walled deck above the city. Hump, kickers and boost lanes everywhere.',
    level: 1,
    size: 280,
    surfaces: [
      R(0, 0, 280, 280),
      mound(0, 0, 26, 56, 0, 3.4, 14),
      ramp(0, 70, 12, 18, 0, 0, 3.6),
      ramp(0, -70, 12, 18, PI, 0, 3.6),
      ramp(70, 0, 12, 18, PI / 2, 0, 3.6),
      ramp(-70, 0, 12, 18, -PI / 2, 0, 3.6),
    ],
    obstacles: [],
    walls: [low(-30, -112, 30, -112), low(-30, 112, 30, 112), low(-112, -30, -112, 30), low(112, -30, 112, 30)],
    pads: [
      pad('boost', 0, 46, 0), pad('boost', 0, -46, PI), pad('boost', 46, 0, PI / 2), pad('boost', -46, 0, -PI / 2),
      pad('jump', 98, 98, toCenter(98, 98)), pad('jump', -98, 98, toCenter(-98, 98)),
      pad('jump', 98, -98, toCenter(98, -98)), pad('jump', -98, -98, toCenter(-98, -98)),
    ],
    spawns: tangential(ring(6, 105, 0, PI / 6)),
    pickups: [...ring(4, 32, 0, PI / 4), ...ring(6, 86, 0, 0), ...ring(4, 122, 0, PI / 4)],
    marks: { mode: 0, half: 140, lanes: 1 },
    theme: 'basin',
  },
  // ------------------------------------------------------------------ 2
  {
    id: 'mesa',
    name: 'SUNSET MESA',
    desc: 'Desert plateau at golden hour. Two mega ramps launch you over the rock garden.',
    level: 1,
    size: 320,
    surfaces: [
      R(0, 0, 320, 300, 0, { thick: 60 }),
      ramp(-48, -14, 16, 34, PI / 2, 0, 7),
      ramp(48, 14, 16, 34, -PI / 2, 0, 7),
      mound(0, 98, 18, 46, PI / 2, 3, 14),
      mound(0, -98, 18, 46, PI / 2, 3, 14),
    ],
    obstacles: [
      box(0, 0, 9, 9, 4.5, 'rock'), box(-7, 12, 6, 6, 3, 'rock', 0.6), box(8, -11, 6, 5, 3.5, 'rock', 1.1),
      box(110, 75, 10, 9, 6, 'rock', 0.4), box(-110, -75, 10, 9, 6, 'rock', 2.2),
      box(-110, 75, 9, 10, 5, 'rock', 1.4), box(110, -75, 9, 10, 5, 'rock', 0.9),
      box(62, 122, 8, 7, 4, 'rock'), box(-62, -122, 8, 7, 4, 'rock', 1.7),
      box(142, 0, 8, 12, 7, 'rock', 0.2), box(-142, 0, 8, 12, 7, 'rock', 2.9),
    ],
    walls: [low(-20, 55, 20, 55), low(-20, -55, 20, -55)],
    pads: [
      pad('boost', -86, -14, PI / 2), pad('boost', 86, 14, -PI / 2),
      pad('jump', 125, 112, toCenter(125, 112)), pad('jump', -125, -112, toCenter(-125, -112)),
      pad('jump', -125, 112, toCenter(-125, 112)), pad('jump', 125, -112, toCenter(125, -112)),
    ],
    spawns: tangential(ring(6, 108, 0, PI / 6)),
    pickups: [...ring(6, 58, 0, 0), ...ring(6, 126, 0, PI / 6)],
    marks: { mode: 0, half: 150, halfX: 160, lanes: 1 },
    theme: 'mesa',
  },
  // ------------------------------------------------------------------ 3
  {
    id: 'harbor',
    name: 'HARBOR YARD',
    desc: 'Night shift at the container port. Ride the elevated lane, jump the container rows.',
    level: 1,
    size: 340,
    surfaces: [
      R(0, 0, 340, 240, 0, { thick: 4 }),
      R(0, 0, 150, 12, 3, { thick: 3.1 }),
      ramp(-87, 0, 12, 24, PI / 2, 0, 3),
      ramp(87, 0, 12, 24, -PI / 2, 0, 3),
      ramp(-48, 68, 10, 16, PI, 0, 3.2),
      ramp(42, -68, 10, 16, 0, 0, 3.2),
    ],
    obstacles: [
      ...[-120, -84, -48, -12, 24, 60, 96, 132].map((x, i) => box(x, 48, 12.2, 2.5, i % 3 === 1 ? 5.2 : 2.6, 'container')),
      ...[-102, -66, -30, 6, 42, 78, 114].map((x, i) => box(x, -48, 12.2, 2.5, i % 3 === 2 ? 5.2 : 2.6, 'container')),
      box(-100, -98, 6, 6, 2.6, 'container', 0.3), box(100, 98, 6, 6, 2.6, 'container', -0.4),
      box(-140, 20, 2.5, 12.2, 2.6, 'container'), box(140, -20, 2.5, 12.2, 2.6, 'container'),
    ],
    walls: [],
    pads: [
      pad('boost', -40, 0, PI / 2, 6, 9), pad('boost', 40, 0, -PI / 2, 6, 9),
      pad('boost', -48, 96, PI), pad('boost', 42, -96, 0),
      pad('jump', 150, 95, toCenter(150, 95)), pad('jump', -150, -95, toCenter(-150, -95)),
      pad('jump', 0, 100, PI / 2), pad('jump', 0, -100, -PI / 2),
    ],
    spawns: [
      { x: -150, z: -100, h: 0.8 }, { x: 150, z: 100, h: PI + 0.8 }, { x: 150, z: -100, h: -0.8 },
      { x: -150, z: 100, h: PI - 0.8 }, { x: 0, z: -78, h: PI / 2 }, { x: 0, z: 78, h: -PI / 2 },
    ],
    pickups: [
      { x: 0, z: 0, y: 3 }, { x: 55, z: 0, y: 3 }, { x: -55, z: 0, y: 3 },
      { x: 130, z: 20 }, { x: -130, z: -20 }, { x: 0, z: 80 }, { x: 0, z: -80 }, { x: 80, z: 80 }, { x: -80, z: -80 },
    ],
    marks: { mode: 0, half: 120, halfX: 170, lanes: 2 },
    theme: 'harbor',
  },
  // ------------------------------------------------------------------ 4
  {
    id: 'glacier',
    name: 'GLACIER RIFT',
    desc: 'Two ice shelves split by a bottomless rift. Take the bridges or boost the ramps across.',
    level: 2,
    size: 300,
    surfaces: [
      R(0, 77, 300, 134, 0, { thick: 80 }),
      R(0, -77, 300, 134, 0, { thick: 80 }),
      R(-95, 0, 18, 24, 0, { thick: 4 }),
      R(95, 0, 18, 24, 0, { thick: 4 }),
      ramp(-30, 17, 14, 14, PI, 0, 2.6),
      ramp(30, -17, 14, 14, 0, 0, 2.6),
      mound(-110, 92, 14, 30, 0, 2.5, 8),
      mound(110, -92, 14, 30, 0, 2.5, 8),
    ],
    obstacles: [
      box(60, 75, 8, 7, 6, 'ice', 0.5), box(-60, -75, 8, 7, 6, 'ice', 1.2),
      box(125, 45, 7, 9, 7, 'ice', 0.2), box(-125, -45, 7, 9, 7, 'ice', 2.0),
      box(0, 112, 9, 7, 5, 'ice', 0.8), box(0, -112, 9, 7, 5, 'ice', 2.4),
      box(-60, 60, 6, 6, 4, 'ice', 1.6), box(60, -60, 6, 6, 4, 'ice', 0.3),
    ],
    walls: [],
    noWalls: [{ x: -30, z: 10, r: 8.5 }, { x: 30, z: -10, r: 8.5 }],
    pads: [
      pad('boost', -30, 42, PI), pad('boost', 30, -42, 0),
      pad('jump', 130, 120, toCenter(130, 120)), pad('jump', -130, -120, toCenter(-130, -120)),
    ],
    spawns: [
      { x: -110, z: 120, h: PI / 2 }, { x: 0, z: 128, h: -PI / 2 }, { x: 110, z: 110, h: -PI / 2 - 0.3 },
      { x: -110, z: -110, h: PI / 2 + 0.3 }, { x: 0, z: -128, h: PI / 2 }, { x: 110, z: -120, h: -PI / 2 },
    ],
    pickups: [
      { x: -95, z: 0 }, { x: 95, z: 0 }, { x: -60, z: 100 }, { x: 60, z: -100 },
      { x: 100, z: 60 }, { x: -100, z: -60 }, { x: 0, z: 60 }, { x: 0, z: -60 },
    ],
    marks: { mode: 3, half: 145, halfX: 150 },
    theme: 'glacier',
  },
  // ------------------------------------------------------------------ 5
  {
    id: 'rooftop',
    name: 'ROOFTOP RUSH',
    desc: 'Five skyscraper roofs linked by ramps and skybridges. Launch pad shortcut to the helipad.',
    level: 3,
    size: 300,
    surfaces: [
      R(-90, -60, 110, 100, 0, { thick: 70 }),
      R(60, -70, 120, 90, 5, { thick: 75 }),
      R(80, 70, 110, 110, 10, { thick: 80 }),
      R(-70, 75, 100, 90, 4, { thick: 74 }),
      R(0, 0, 46, 46, 7, { thick: 77 }),
      ramp(-80, 10, 14, 40, 0, 0, 4),
      ramp(-17.5, -65, 14, 35, PI / 2, 0, 5),
      ramp(80, -5, 14, 40, 0, 5, 10),
      ramp(2.5, 75, 12, 45, -PI / 2, 10, 4),
      ramp(12, -30, 12, 14, 0, 5, 7),
    ],
    obstacles: [
      box(-120, -92, 5, 4, 1.8, 'ac'), box(-60, -32, 4, 6, 1.8, 'ac'), box(105, -100, 6, 4, 1.8, 'ac', 0, 5),
      box(30, -95, 4, 4, 1.8, 'ac', 0, 5), box(112, 104, 5, 5, 1.8, 'ac', 0, 10), box(50, 110, 6, 4, 1.8, 'ac', 0, 10),
      box(-102, 106, 5, 4, 1.8, 'ac', 0, 4), box(-95, 45, 4, 5, 1.8, 'ac', 0, 4),
    ],
    walls: [],
    noWalls: [{ x: -21.5, z: 26.5, r: 9 }],
    pads: [
      pad('jump', -32, 38, 2.36), pad('boost', -110, -60, PI / 2), pad('boost', 105, 70, -PI / 2),
      pad('boost', 60, -50, PI / 2), pad('boost', -95, 75, PI / 2),
    ],
    spawns: [
      { x: -125, z: -88, h: 0.6 }, { x: -55, z: -95, h: -0.3 }, { x: 95, z: -100, h: -0.7, y: 5 },
      { x: 115, z: 110, h: PI + 0.5, y: 10 }, { x: -105, z: 110, h: PI - 0.6, y: 4 }, { x: 45, z: 40, h: PI / 2, y: 10 },
    ],
    pickups: [
      { x: 0, z: 0, y: 7 }, { x: -90, z: -60 }, { x: 60, z: -70, y: 5 }, { x: 80, z: 70, y: 10 }, { x: -70, z: 75, y: 4 },
      { x: -80, z: 10, y: 2 }, { x: 80, z: -5, y: 7.5 },
    ],
    marks: { mode: 3, half: 150 },
    theme: 'rooftop',
  },
  // ------------------------------------------------------------------ 6
  {
    id: 'halo',
    name: 'CRIMSON HALO',
    desc: 'A giant ring around a bottomless core. Launch off the island pad, carve the six humps.',
    level: 4,
    size: 300,
    surfaces: [
      { type: 'ring', cx: 0, cz: 0, r0: 40, r1: 150, y: 0 },
      { type: 'circle', cx: 0, cz: 0, r: 22, y: 0 },
      R(0, 31, 12, 22),
      R(0, -31, 12, 22),
      ...[0, 1, 2, 3, 4, 5].map((i) => {
        const a = PI / 6 + (i / 6) * PI * 2;
        return mound(Math.sin(a) * 95, Math.cos(a) * 95, 16, 30, a + PI / 2, 2.6, 10);
      }),
    ],
    obstacles: [],
    walls: [],
    pads: [
      pad('jump', 0, 0, 0, 8, 8),
      ...[0, 1, 2, 3, 4, 5].map((i) => {
        const a = (i / 6) * PI * 2;
        return pad('boost', Math.sin(a) * 70, Math.cos(a) * 70, a + PI / 2);
      }),
    ],
    spawns: tangential(ring(6, 118, 0, PI / 6)),
    pickups: [{ x: 12, z: 0 }, { x: -12, z: 0 }, ...ring(6, 55, 0, PI / 6), ...ring(6, 132, 0, 0)],
    marks: { mode: 1, half: 150, inner: 40 },
    theme: 'halo',
  },
  // ------------------------------------------------------------------ 7
  {
    id: 'orbital',
    name: 'ORBITAL STATION',
    desc: 'Low gravity in orbit. Every jump is huge. Climb the core, fly down the arms.',
    level: 6,
    size: 360,
    gravity: 0.6,
    surfaces: [
      R(0, 0, 130, 130),
      R(0, 120, 60, 112), R(0, -120, 60, 112), R(120, 0, 112, 60), R(-120, 0, 112, 60),
      R(0, 0, 36, 36, 6, { thick: 6.1 }),
      ramp(0, -27, 12, 18, 0, 0, 6), ramp(0, 27, 12, 18, PI, 0, 6),
      ramp(27, 0, 12, 18, -PI / 2, 0, 6), ramp(-27, 0, 12, 18, PI / 2, 0, 6),
      mound(0, 128, 20, 30, 0, 3, 8), mound(0, -128, 20, 30, 0, 3, 8),
      mound(128, 0, 20, 30, PI / 2, 3, 8), mound(-128, 0, 20, 30, PI / 2, 3, 8),
    ],
    obstacles: [
      box(50, 50, 6, 6, 8, 'pylon'), box(-50, 50, 6, 6, 8, 'pylon'), box(50, -50, 6, 6, 8, 'pylon'), box(-50, -50, 6, 6, 8, 'pylon'),
    ],
    walls: [],
    pads: [
      pad('jump', 0, 160, PI), pad('jump', 0, -160, 0), pad('jump', 160, 0, -PI / 2), pad('jump', -160, 0, PI / 2),
      pad('boost', 0, 92, 0), pad('boost', 0, -92, PI), pad('boost', 92, 0, PI / 2), pad('boost', -92, 0, -PI / 2),
    ],
    spawns: [
      { x: 0, z: 150, h: PI }, { x: 0, z: -150, h: 0 }, { x: 150, z: 0, h: -PI / 2 }, { x: -150, z: 0, h: PI / 2 },
      { x: 42, z: -30, h: 0 }, { x: -42, z: 30, h: PI },
    ],
    pickups: [
      { x: 0, z: 0, y: 6 }, { x: 0, z: 70 }, { x: 0, z: -70 }, { x: 70, z: 0 }, { x: -70, z: 0 },
      { x: 18, z: 150 }, { x: -18, z: -150 }, { x: 150, z: -18 }, { x: -150, z: 18 },
    ],
    marks: { mode: 2, half: 65 },
    theme: 'orbital',
  },
  // ------------------------------------------------------------------ 8
  {
    id: 'decks',
    name: 'TWIN DECKS',
    desc: 'A sky deck stacked over a wide floor. Drop off the edges onto your rivals below.',
    level: 8,
    size: 320,
    surfaces: [
      R(0, 0, 320, 220),
      R(0, 0, 140, 120, 10),
      ramp(-95, 0, 18, 50, PI / 2, 0, 10),
      ramp(95, 0, 18, 50, -PI / 2, 0, 10),
      mound(-110, 82, 16, 36, PI / 2, 2.8, 10),
      mound(110, -82, 16, 36, PI / 2, 2.8, 10),
    ],
    obstacles: [],
    walls: [low(-40, 92, 40, 92), low(-40, -92, 40, -92)],
    pads: [
      pad('boost', 0, 30, PI / 2), pad('boost', 0, -30, -PI / 2),
      pad('jump', 140, 90, toCenter(140, 90)), pad('jump', -140, -90, toCenter(-140, -90)),
      pad('boost', -140, 0, PI / 2), pad('boost', 140, 0, -PI / 2),
    ],
    spawns: [
      { x: -130, z: -80, h: 0.6 }, { x: 130, z: 80, h: PI + 0.6 }, { x: 130, z: -80, h: -0.6 },
      { x: -130, z: 80, h: PI - 0.6 }, { x: -40, z: 30, h: PI / 2, y: 10 }, { x: 40, z: -30, h: -PI / 2, y: 10 },
    ],
    pickups: [
      { x: 0, z: 0, y: 10 }, { x: 40, z: 40, y: 10 }, { x: -40, z: -40, y: 10 },
      { x: -130, z: 0 }, { x: 130, z: 0 }, { x: 0, z: 85 }, { x: 0, z: -85 }, { x: 0, z: 0 },
    ],
    marks: { mode: 0, half: 110, halfX: 160, lanes: 2 },
    theme: 'decks',
  },
  // ------------------------------------------------------------------ 9
  {
    id: 'ziggurat',
    name: 'GOLDEN ZIGGURAT',
    desc: 'Three desert terraces. Ramps up, cliff drops down, and a launch pad off the summit.',
    level: 10,
    size: 300,
    surfaces: [
      R(0, 0, 300, 300, 0, { thick: 30 }),
      R(0, 0, 180, 180, 6, { thick: 6.1 }),
      R(0, 0, 80, 80, 12, { thick: 6.1 }),
      ramp(0, -104, 16, 28, 0, 0, 6), ramp(0, 104, 16, 28, PI, 0, 6),
      ramp(-104, 0, 16, 28, PI / 2, 0, 6), ramp(104, 0, 16, 28, -PI / 2, 0, 6),
      ramp(25, -53, 14, 26, 0, 6, 12), ramp(-25, 53, 14, 26, PI, 6, 12),
    ],
    obstacles: [
      box(125, 125, 6, 6, 14, 'pylon'), box(-125, 125, 6, 6, 14, 'pylon'), box(125, -125, 6, 6, 14, 'pylon'), box(-125, -125, 6, 6, 14, 'pylon'),
    ],
    walls: [],
    pads: [
      pad('jump', 0, 28, 0), pad('jump', 0, -28, PI),
      pad('boost', 0, -132, PI / 2), pad('boost', 0, 132, -PI / 2), pad('boost', 132, 0, PI), pad('boost', -132, 0, 0),
    ],
    spawns: tangential(ring(6, 125, 0, 0)),
    pickups: [
      { x: 0, z: 0, y: 12 }, { x: 50, z: 50, y: 6 }, { x: -50, z: -50, y: 6 }, { x: 50, z: -50, y: 6 }, { x: -50, z: 50, y: 6 },
      { x: 120, z: 0 }, { x: -120, z: 0 }, { x: 0, z: 120 }, { x: 0, z: -120 },
    ],
    marks: { mode: 0, half: 150, lanes: 1 },
    theme: 'ziggurat',
  },
];

// Themes keep glare low: dark floors, restrained neon, per-map bloom.
export const THEMES = {
  basin: {
    floor: { base: 0x3b3f47, base2: 0x2a2d34, rough: 0.5, paint: 0xc9962c, neon: 0xff8a1f, neonI: 0.55, wet: 0.45, tile: 12 },
    side: 0x15171c, edge: 0xff9a2e, under: 0x0a0b0f,
    sky: { top: 0x01030c, mid: 0x0a1433, horizon: 0x26335e, glow: 0xff7a3d, moon: [0.35, 0.42, -0.84], moonSize: 0.035, stars: 1 },
    fog: { color: 0x0b1330, density: 0.0016 },
    light: { moon: 0x9fb4ff, moonI: 1.25, hemiSky: 0x5a6fb0, hemiGround: 0x22140f, hemiI: 0.6, exposure: 1.0 },
    post: { bloom: 0.55 },
    scenery: { type: 'city', baseY: -520, clouds: true },
    city: 0xffb26b, clouds: 0x1c2648,
  },
  mesa: {
    floor: { base: 0x5e4838, base2: 0x4a372b, rough: 0.78, paint: 0xe8dcc0, neon: 0xff7a3a, neonI: 0.2, wet: 0.05, tile: 14 },
    side: 0x6a4630, edge: 0xffa868, under: 0x2a1a12,
    sky: { top: 0x1c2b5c, mid: 0x6a4a7c, horizon: 0xf0905a, glow: 0xffb070, moon: [0.62, 0.1, -0.78], moonSize: 0.055, stars: 0.12, sun: 1 },
    fog: { color: 0x9a6a62, density: 0.0007 },
    light: { moon: 0xffc890, moonI: 2.1, hemiSky: 0x9a8ac0, hemiGround: 0x6a4030, hemiI: 0.95, exposure: 0.95 },
    post: { bloom: 0.32 },
    scenery: { type: 'terrain', style: 'mesa', y: -60, low: 0x7a4a30, high: 0xb8684a, inner: 260 },
    city: 0xffcf80, clouds: 0x6a4a5a,
  },
  harbor: {
    floor: { base: 0x50555e, base2: 0x3a3e46, rough: 0.4, paint: 0xd8c040, neon: 0xffa040, neonI: 0.35, wet: 0.7, tile: 10 },
    side: 0x1a1d22, edge: 0xffb050, under: 0x0a0c10,
    sky: { top: 0x02040c, mid: 0x0b1430, horizon: 0x2c2c48, glow: 0xff9a40, moon: [-0.45, 0.35, -0.82], moonSize: 0.04, stars: 0.9 },
    fog: { color: 0x0d1424, density: 0.0011 },
    light: { moon: 0xffd2a0, moonI: 1.6, hemiSky: 0x6a7aa8, hemiGround: 0x4a3018, hemiI: 1.1, exposure: 1.25 },
    post: { bloom: 0.45 },
    scenery: { type: 'ocean', waterY: -4, city: true },
    city: 0xffb070, clouds: 0x1a2030,
  },
  glacier: {
    floor: { base: 0x2c4a63, base2: 0x1d3347, rough: 0.2, paint: 0xcfefff, neon: 0x5fd6ff, neonI: 0.35, wet: 0.85, tile: 10 },
    side: 0x3a5a78, edge: 0x8fe6ff, under: 0x16222e,
    sky: { top: 0x050a1c, mid: 0x12305a, horizon: 0x56769e, glow: 0x9ad0ff, moon: [0.3, 0.38, 0.87], moonSize: 0.04, stars: 1, aurora: 1 },
    fog: { color: 0x1e3858, density: 0.0009 },
    light: { moon: 0xcfe4ff, moonI: 1.2, hemiSky: 0x6a90c0, hemiGround: 0x203040, hemiI: 0.75, exposure: 1.0 },
    post: { bloom: 0.42 },
    scenery: { type: 'terrain', style: 'mountains', y: -80, low: 0x2a3e54, high: 0x5a7490, cap: 0xd8e4f0, inner: 260 },
    city: 0x9ad0ff, clouds: 0x2a4060,
  },
  rooftop: {
    floor: { base: 0x302d3a, base2: 0x221f2b, rough: 0.42, paint: 0xd8d8ea, neon: 0xb07dff, neonI: 0.45, wet: 0.6, tile: 10 },
    side: 0x1b1926, edge: 0xc09aff, under: 0x0c0a12,
    sky: { top: 0x020210, mid: 0x140c30, horizon: 0x33205a, glow: 0xff6ab0, moon: [-0.5, 0.4, 0.77], moonSize: 0.035, stars: 0.8 },
    fog: { color: 0x120c24, density: 0.0013 },
    light: { moon: 0xc8b8ff, moonI: 1.1, hemiSky: 0x5a4a90, hemiGround: 0x1a1020, hemiI: 0.6, exposure: 1.05 },
    post: { bloom: 0.5 },
    scenery: { type: 'city', baseY: -95, inner: 210, tall: 1 },
    city: 0xd8a0ff, clouds: 0x24183a,
  },
  halo: {
    floor: { base: 0x3a1015, base2: 0x27080c, rough: 0.32, paint: 0xd0a8b0, neon: 0xff3a6a, neonI: 0.4, wet: 0.55, tile: 10 },
    side: 0x140407, edge: 0xff4d7a, under: 0x080203,
    sky: { top: 0x000000, mid: 0x07040d, horizon: 0x2a0d24, glow: 0xff3d6a, moon: [-0.55, 0.38, -0.74], moonSize: 0.06, stars: 1.4 },
    fog: { color: 0x12060f, density: 0.0014 },
    light: { moon: 0xc8c8ff, moonI: 1.15, hemiSky: 0x5b3a6b, hemiGround: 0x2a0508, hemiI: 0.55, exposure: 1.0 },
    post: { bloom: 0.45 },
    scenery: { type: 'city', baseY: -520, clouds: true },
    city: 0xff6a8a, clouds: 0x241020,
  },
  orbital: {
    floor: { base: 0x3a4049, base2: 0x2a2f37, rough: 0.35, paint: 0x9fd8ff, neon: 0x4ac8ff, neonI: 0.45, wet: 0.5, tile: 10 },
    side: 0x161a20, edge: 0x6ad8ff, under: 0x0c0e12,
    sky: { top: 0x000003, mid: 0x02030a, horizon: 0x080a18, glow: 0x3a6aff, moon: [-0.4, 0.5, -0.77], moonSize: 0.02, stars: 2.2, sun: 1 },
    fog: { color: 0x02030a, density: 0.0004 },
    light: { moon: 0xfff4e8, moonI: 1.7, hemiSky: 0x405070, hemiGround: 0x101418, hemiI: 0.45, exposure: 1.0 },
    post: { bloom: 0.45 },
    scenery: { type: 'space' },
    city: 0x9ad0ff, clouds: 0x0a0c18,
  },
  decks: {
    floor: { base: 0x2b3038, base2: 0x1e2228, rough: 0.34, paint: 0xe0eaf6, neon: 0x1fe0ff, neonI: 0.4, wet: 0.7, tile: 10 },
    side: 0x0c1218, edge: 0x1fe0ff, under: 0x06090c,
    sky: { top: 0x00040a, mid: 0x04192a, horizon: 0x0d4054, glow: 0x2ad1ff, moon: [0.6, 0.3, 0.74], moonSize: 0.03, stars: 1 },
    fog: { color: 0x06202c, density: 0.0016 },
    light: { moon: 0xa8e6ff, moonI: 1.2, hemiSky: 0x3a7a96, hemiGround: 0x0a1416, hemiI: 0.6, exposure: 1.05 },
    post: { bloom: 0.48 },
    scenery: { type: 'city', baseY: -520, clouds: true },
    city: 0x7fe3ff, clouds: 0x0e2a36,
  },
  ziggurat: {
    floor: { base: 0x3e3628, base2: 0x2c251b, rough: 0.5, paint: 0xd8b040, neon: 0xffae2e, neonI: 0.35, wet: 0.3, tile: 14 },
    side: 0x4a3a26, edge: 0xffb43a, under: 0x1a140c,
    sky: { top: 0x00020a, mid: 0x0a1230, horizon: 0x3a3060, glow: 0xffb050, moon: [0.1, 0.32, -0.94], moonSize: 0.075, stars: 1.2 },
    fog: { color: 0x16162c, density: 0.0009 },
    light: { moon: 0xffe2b0, moonI: 1.3, hemiSky: 0x6a6a9a, hemiGround: 0x2a1a0a, hemiI: 0.6, exposure: 1.0 },
    post: { bloom: 0.45 },
    scenery: { type: 'terrain', style: 'mesa', y: -30, low: 0x2a2018, high: 0x5a4030, inner: 240 },
    city: 0xffcf80, clouds: 0x2a2440,
  },
};

export const mapById = (id) => MAPS.find((m) => m.id === id) || MAPS[0];
