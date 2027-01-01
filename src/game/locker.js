// Locker and shop data, ported from the Striker Arc 3D ideas:
// procedurally drawn ball skins, striker profiles (kit, stats, celebration)
// and a coin wallet saved in localStorage.

const STORAGE_KEY = 'flare-locker-v1';

export const BALL_SKINS = [
  {
    id: 'classic', name: 'Flare Classic', cost: 0,
    palette: { base: [244, 241, 232], panelA: [16, 38, 72], panelB: [10, 186, 168], panelC: [255, 106, 58], panelD: [255, 190, 92], seam: [9, 18, 36] },
    metalness: 0.0, clearcoat: 0.42, emissive: 0x000000,
    swatchA: '#f4f1e8', swatchB: '#0abaa8', swatchC: '#ff6a3a',
  },
  {
    id: 'euro', name: 'Euro Pro', cost: 120,
    palette: { base: [241, 245, 249], panelA: [29, 78, 216], panelB: [220, 38, 38], panelC: [250, 204, 21], panelD: [15, 23, 42], seam: [15, 23, 42] },
    metalness: 0.14, clearcoat: 0.5, emissive: 0x000000,
    swatchA: '#f1f5f9', swatchB: '#1d4ed8', swatchC: '#dc2626',
  },
  {
    id: 'gold', name: 'Golden Sovereign', cost: 200,
    palette: { base: [253, 224, 71], panelA: [120, 53, 15], panelB: [255, 255, 255], panelC: [253, 224, 71], panelD: [161, 98, 7], seam: [69, 26, 3] },
    metalness: 0.45, clearcoat: 0.62, emissive: 0x2f1f00,
    swatchA: '#fde047', swatchB: '#78350f', swatchC: '#ffffff',
  },
  {
    id: 'neon', name: 'Neon Surge', cost: 260,
    palette: { base: [15, 23, 42], panelA: [34, 211, 238], panelB: [232, 121, 249], panelC: [34, 211, 238], panelD: [232, 121, 249], seam: [2, 6, 23] },
    metalness: 0.32, clearcoat: 0.55, emissive: 0x062a3a,
    swatchA: '#0f172a', swatchB: '#22d3ee', swatchC: '#e879f9',
  },
  {
    id: 'carbon', name: 'Carbon Stealth', cost: 320,
    palette: { base: [51, 65, 85], panelA: [2, 6, 23], panelB: [244, 63, 94], panelC: [51, 65, 85], panelD: [15, 23, 42], seam: [0, 0, 0] },
    metalness: 0.4, clearcoat: 0.5, emissive: 0x000000,
    swatchA: '#334155', swatchB: '#020617', swatchC: '#f43f5e',
  },
  {
    id: 'inferno', name: 'Inferno Pro', cost: 420,
    palette: { base: [69, 10, 10], panelA: [249, 115, 22], panelB: [253, 224, 71], panelC: [185, 28, 28], panelD: [249, 115, 22], seam: [30, 4, 4] },
    metalness: 0.32, clearcoat: 0.55, emissive: 0x3b1005,
    swatchA: '#450a0a', swatchB: '#f97316', swatchC: '#fde047',
  },
];

export const STRIKERS = [
  {
    id: 'flare', name: 'Flare #10', cost: 0, ovr: 86, pos: 'ST',
    stats: { sho: 86, pac: 86, dri: 86, cur: 86 },
    kit: { shirt: 0x13d9c2, shirtDark: 0x0b8f86, shorts: 0x0b1830, socks: 0x13d9c2, accent: 0xff8a3d },
    skin: 0xd9a37a, hair: 0x24160f, boot: 0x101522, number: 10, numberColor: '#fff6e6',
    celebration: 'wave', desc: 'The original Flare striker. Balanced in every stat.',
    swatchShirt: '#13d9c2', swatchShorts: '#0b1830', swatchAccent: '#ff8a3d',
  },
  {
    id: 'blaze', name: 'Blaze #7', cost: 180, ovr: 88, pos: 'ST / LW',
    stats: { sho: 88, pac: 94, dri: 84, cur: 82 },
    kit: { shirt: 0xff7a3d, shirtDark: 0xb03a12, shorts: 0x1a0d08, socks: 0xff7a3d, accent: 0xffe08a },
    skin: 0x915f3d, hair: 0x0e0b09, boot: 0xfff1d6, number: 7, numberColor: '#1a0d08',
    celebration: 'siu', desc: 'Turbo pace and a leaping jump celebration.',
    swatchShirt: '#ff7a3d', swatchShorts: '#1a0d08', swatchAccent: '#ffe08a',
  },
  {
    id: 'midas', name: 'Midas #9', cost: 320, ovr: 89, pos: 'ST',
    stats: { sho: 95, pac: 84, dri: 86, cur: 90 },
    kit: { shirt: 0xf4c542, shirtDark: 0xb8860b, shorts: 0x1a1408, socks: 0xf4c542, accent: 0xffffff },
    skin: 0xf0c29d, hair: 0x5a3a24, boot: 0xffd166, number: 9, numberColor: '#1a1408',
    celebration: 'cross', desc: 'Golden boot. Heavy shot and a crossed-arm power pose.',
    swatchShirt: '#f4c542', swatchShorts: '#1a1408', swatchAccent: '#ffffff',
  },
  {
    id: 'ghost', name: 'Ghost #11', cost: 480, ovr: 90, pos: 'LW / ST',
    stats: { sho: 84, pac: 97, dri: 96, cur: 88 },
    kit: { shirt: 0xe8eef8, shirtDark: 0x93a4bd, shorts: 0x1c2433, socks: 0xe8eef8, accent: 0x7bdcff },
    skin: 0x6f4a33, hair: 0x0c0b0a, boot: 0x7bdcff, number: 11, numberColor: '#1c2433',
    celebration: 'samba', desc: 'Quick feet, tight dribble and a samba dance.',
    swatchShirt: '#e8eef8', swatchShorts: '#1c2433', swatchAccent: '#7bdcff',
  },
  {
    id: 'titan', name: 'Titan #19', cost: 650, ovr: 91, pos: 'ST',
    stats: { sho: 98, pac: 82, dri: 80, cur: 78 },
    kit: { shirt: 0x2a2f4a, shirtDark: 0x12152a, shorts: 0x0a0c18, socks: 0x2a2f4a, accent: 0xff4d63 },
    skin: 0x8a5738, hair: 0x0e0b09, boot: 0xff4d63, number: 19, numberColor: '#ff4d63',
    celebration: 'point', desc: 'Powerhouse striker with a cannon shot.',
    swatchShirt: '#2a2f4a', swatchShorts: '#0a0c18', swatchAccent: '#ff4d63',
  },
  {
    id: 'frost', name: 'Frost #10', cost: 850, ovr: 92, pos: 'CAM / ST',
    stats: { sho: 90, pac: 88, dri: 93, cur: 98 },
    kit: { shirt: 0x7bdcff, shirtDark: 0x2b8fd6, shorts: 0x0b1a2c, socks: 0x7bdcff, accent: 0xe8f8ff },
    skin: 0xe2b48c, hair: 0xbfd8f0, boot: 0xffffff, number: 10, numberColor: '#0b1a2c',
    celebration: 'zen', desc: 'Curve specialist. Bends shots and hovers in zen.',
    swatchShirt: '#7bdcff', swatchShorts: '#0b1a2c', swatchAccent: '#e8f8ff',
  },
];

export const THEMES = [
  { id: 'night', name: 'Night' },
  { id: 'dusk', name: 'Dusk' },
  { id: 'day', name: 'Day' },
];

export function defaultLocker() {
  return {
    coins: 0,
    unlockedBalls: ['classic'],
    ball: 'classic',
    unlockedStrikers: ['flare'],
    striker: 'flare',
  };
}

export function loadLocker() {
  const base = defaultLocker();
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return base;
    const data = JSON.parse(raw);
    return {
      coins: Math.max(0, Math.floor(Number(data.coins) || 0)),
      unlockedBalls: Array.from(new Set([...base.unlockedBalls, ...(Array.isArray(data.unlockedBalls) ? data.unlockedBalls : [])]))
        .filter((id) => BALL_SKINS.some((b) => b.id === id)),
      ball: BALL_SKINS.some((b) => b.id === data.ball) ? data.ball : base.ball,
      unlockedStrikers: Array.from(new Set([...base.unlockedStrikers, ...(Array.isArray(data.unlockedStrikers) ? data.unlockedStrikers : [])]))
        .filter((id) => STRIKERS.some((s) => s.id === id)),
      striker: STRIKERS.some((s) => s.id === data.striker) ? data.striker : base.striker,
    };
  } catch (err) {
    return base;
  }
}

export function saveLocker(save) {
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(save));
  } catch (err) {
    // private mode / storage full: keep the in-memory save for this session
  }
}
