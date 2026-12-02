// All unlockable content and static game data.

export const PAINTS = [
  { id: 'solar', name: 'Solar Flare', trail: 0xff8a1f, accent: 0xffa040, paint: 0x2a1406, level: 1 },
  { id: 'azure', name: 'Azure Volt', trail: 0x2f7bff, accent: 0x52a0ff, paint: 0x0a1430, level: 1 },
  { id: 'rose', name: 'Hot Rose', trail: 0xff3da8, accent: 0xff6ac0, paint: 0x2a0a1c, level: 2 },
  { id: 'toxic', name: 'Toxic Lime', trail: 0x6dff3a, accent: 0x9dff6a, paint: 0x0e2208, level: 3 },
  { id: 'violet', name: 'Ultraviolet', trail: 0xa64dff, accent: 0xc07dff, paint: 0x1a0b2e, level: 4 },
  { id: 'crimson', name: 'Crimson Edge', trail: 0xff2a3a, accent: 0xff5560, paint: 0x2c0507, level: 6 },
  { id: 'glacier', name: 'Glacier', trail: 0xbfe8ff, accent: 0xe8f6ff, paint: 0x1d2a33, level: 8 },
  { id: 'aurum', name: 'Aurum', trail: 0xffc531, accent: 0xffd86a, paint: 0x2b1f05, level: 10 },
  { id: 'cyan', name: 'Cyber Cyan', trail: 0x1ff4ff, accent: 0x6af9ff, paint: 0x05222a, level: 13 },
  { id: 'chroma', name: 'Chroma Shift', trail: 0xff00ff, accent: 0xffffff, paint: 0x111111, level: 16, rainbow: true },
  { id: 'void', name: 'Void Walker', trail: 0xf2f2ff, accent: 0xffffff, paint: 0x030303, level: 20 },
];

export const BODIES = [
  { id: 'striker', name: 'Striker', desc: 'Balanced street racer', level: 1 },
  { id: 'phantom', name: 'Phantom', desc: 'Low, long, fully faired', level: 5 },
  { id: 'viper', name: 'Viper', desc: 'Aggressive tail, open wheels', level: 11 },
  { id: 'warden', name: 'Warden', desc: 'Armored heavyweight', level: 18 },
];

export const TRAILS = [
  { id: 'solid', name: 'Solid Wall', style: 0, level: 1 },
  { id: 'pulse', name: 'Pulse', style: 1, level: 1 },
  { id: 'stripes', name: 'Racing Stripes', style: 9, level: 2 },
  { id: 'lightning', name: 'Lightning', style: 5, level: 3 },
  { id: 'data', name: 'Datastream', style: 2, level: 4 },
  { id: 'hex', name: 'Hex Shield', style: 6, level: 5 },
  { id: 'chevron', name: 'Chevrons', style: 14, level: 6 },
  { id: 'ember', name: 'Ember', style: 3, level: 7 },
  { id: 'plasma', name: 'Plasma', style: 11, level: 8 },
  { id: 'galaxy', name: 'Galaxy', style: 8, level: 10 },
  { id: 'glitch', name: 'Glitch', style: 10, level: 12 },
  { id: 'prism', name: 'Prism', style: 4, level: 14 },
  { id: 'circuit', name: 'Circuit', style: 13, level: 16 },
  { id: 'inferno', name: 'Inferno', style: 7, level: 18 },
  { id: 'aurora', name: 'Aurora', style: 12, level: 20 },
];

// Small CSS preview of each trail skin, tinted with the rider's trail colour.
export function trailPreview(style, c) {
  const t = c + '40';
  switch (style) {
    case 1: return `repeating-linear-gradient(90deg, ${t} 0 14px, ${c} 14px 19px)`;
    case 2: return `repeating-linear-gradient(90deg, ${c} 0 3px, transparent 3px 9px), repeating-linear-gradient(0deg, ${t} 0 4px, transparent 4px 8px)`;
    case 3: return `linear-gradient(0deg, ${c}, #ff4a10 60%, #ffc040)`;
    case 4: return 'linear-gradient(90deg, #ff3a3a, #ffb03a, #fff03a, #5aff5a, #3affff, #3a6aff, #ff3aff)';
    case 5: return `linear-gradient(168deg, ${t} 42%, #fff 46%, ${c} 49%, ${t} 53%), linear-gradient(195deg, transparent 55%, #ffffffaa 57%, transparent 60%)`;
    case 6: return `radial-gradient(circle at 50% 50%, transparent 52%, ${c} 56%, transparent 62%) 0 0 / 13px 13px, ${t}`;
    case 7: return 'linear-gradient(0deg, #ff1a00, #ff7a00 50%, #ffd860)';
    case 8: return `radial-gradient(#fff 1px, transparent 1.6px) 0 0 / 9px 9px, linear-gradient(90deg, #2a0a50, ${c}, #5020a0)`;
    case 9: return `repeating-linear-gradient(60deg, ${c} 0 9px, #ffffffaa 9px 15px)`;
    case 10: return `linear-gradient(90deg, ${c} 0 30%, #ff20c0 30% 38%, ${c} 38% 70%, #20ffff 70% 76%, ${c} 76%)`;
    case 11: return `linear-gradient(90deg, ${c}, #ff40c0, #40c0ff, ${c})`;
    case 12: return `linear-gradient(90deg, ${c}, #40ffc0, ${c}, #40ffc0)`;
    case 13: return `repeating-linear-gradient(0deg, transparent 0 7px, ${c} 7px 8px), repeating-linear-gradient(90deg, transparent 0 22px, ${c} 22px 23px), #05070c`;
    case 14: return `repeating-linear-gradient(60deg, transparent 0 7px, ${c} 7px 10px), repeating-linear-gradient(-60deg, transparent 0 7px, ${c} 7px 10px), ${t}`;
    default: return `linear-gradient(0deg, ${c} 0 10%, ${t} 10% 82%, #fff 82% 92%, ${c} 92%)`;
  }
}

export const RANKS = [
  { level: 1, name: 'Rookie' },
  { level: 3, name: 'Street Rider' },
  { level: 6, name: 'Line Runner' },
  { level: 10, name: 'Cutter' },
  { level: 15, name: 'Ace' },
  { level: 20, name: 'Elite' },
  { level: 28, name: 'Grid Master' },
  { level: 36, name: 'Phantom' },
  { level: 45, name: 'Legend' },
];

export const rankFor = (level) => {
  let r = RANKS[0];
  for (const k of RANKS) if (level >= k.level) r = k;
  return r;
};

// Bot riders: callsigns and colors (colors are re-assigned to avoid the player's paint).
export const BOT_NAMES = ['VEX', 'NYX', 'KAITO', 'ROOK', 'SABLE', 'JINX', 'ORBIT', 'HEX', 'DRIFT', 'NOVA',
  'ZERO', 'BLITZ', 'KOI', 'ECHO', 'RAZE', 'TALON', 'LUMEN', 'GHOSTWIRE', 'VANTA', 'SPARK', 'MIRAGE', 'PIXL',
  'FUSE', 'RIOT', 'ONYX', 'QUASAR', 'STATIC', 'VOLTA', 'KESTREL', 'NEON'];

export const BOT_PAINTS = ['azure', 'rose', 'toxic', 'violet', 'cyan', 'crimson', 'aurum', 'solar', 'glacier'];

export const POWERUPS = {
  boost: { id: 'boost', name: 'BOOST CELL', color: 0xffd23a, glyph: '⚡', desc: 'Boost fully recharged' },
  phase: { id: 'phase', name: 'PHASE', color: 0x46f0ff, glyph: '◈', duration: 3.5, desc: 'Ride through trails' },
  pulse: { id: 'pulse', name: 'EMP PULSE', color: 0xb35cff, glyph: '✸', desc: 'Shatters nearby trails' },
  overdrive: { id: 'overdrive', name: 'OVERDRIVE', color: 0xff3d3d, glyph: '▲', duration: 4.5, desc: 'Unlimited boost' },
  shield: { id: 'shield', name: 'SHIELD', color: 0xf4f7ff, glyph: '⬡', duration: 12, desc: 'Survive one crash' },
  longline: { id: 'longline', name: 'LONG LINE', color: 0x5dff7a, glyph: '≋', duration: 9, desc: 'Double trail length' },
};
export const POWERUP_IDS = Object.keys(POWERUPS);

export const CHALLENGE_POOL = [
  { id: 'kills', text: 'Eliminate {n} riders', min: 6, max: 14, xp: 450 },
  { id: 'rounds', text: 'Win {n} rounds', min: 3, max: 6, xp: 500 },
  { id: 'near', text: 'Pull off {n} near misses', min: 15, max: 35, xp: 350 },
  { id: 'hops', text: 'Jump over {n} trails', min: 4, max: 10, xp: 400 },
  { id: 'powerups', text: 'Collect {n} power-ups', min: 8, max: 18, xp: 300 },
  { id: 'matches', text: 'Finish {n} matches', min: 2, max: 4, xp: 350 },
  { id: 'podium', text: 'Finish top 2 in {n} matches', min: 1, max: 3, xp: 500 },
  { id: 'aircuts', text: 'Get {n} eliminations while airborne or boosting', min: 3, max: 6, xp: 450 },
];

export const XP_RULES = {
  kill: 100,
  outlive: 25,
  roundWin: 200,
  nearMiss: 10,
  hop: 25,
  medal: 50,
  matchWin: 400,
  matchPodium: 150,
  participation: 100,
};
