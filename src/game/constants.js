// Shared dimensions, tuning and quality presets.
// World axes: X runs goal to goal (home attacks +X), Z runs across the pitch, Y is up.
// The pitch is compact (76 m x 50 m) so 11v11 play is tight and busy.

export const FIELD = {
  HALF_X: 38,          // goal line (76 m long pitch)
  HALF_Z: 25,          // touchline (50 m wide pitch)
  GRASS_HALF_X: 44.4,  // grass apron and runoff extend past the lines to the stands
  GRASS_HALF_Z: 31.5,
  BALL_R: 0.22,
  GOAL_HALF_Z: 3.66,   // 7.32 m goal
  GOAL_H: 2.44,
  GOAL_DEPTH: 2.1,
  POST_R: 0.07,
  PENALTY_DEPTH: 12,
  PENALTY_HALF_Z: 15,
  GOAL_AREA_DEPTH: 4,
  GOAL_AREA_HALF_Z: 7,
  PENALTY_SPOT: 8,
  CENTRE_R: 7,
  CORNER_R: 1.0,
  RUNOFF: 4.2,         // open out-of-bounds apron around the pitch
  BOARD_Z: 30.7,
  BOARD_X: 43.9,
  // Soft outer limits at the back of the runoff, not at the touchline: the ball
  // is free to cross the lines, where the rules module gives a throw-in, corner
  // or goal kick. Players can step into the runoff to take a restart.
  BALL_WALL_Z: 30.6,
  BALL_WALL_X: 43.6,
  PLAYER_WALL_Z: 29.8,
  PLAYER_WALL_X: 43.0,
  NET_X: 40.28,
  PLAYER_R: 0.4,
  GRAVITY: 12.5,
  MATCH_TIME: 120,
  // Stadium bowl dimensions used by the stands, boards, walls and floodlights.
  STAND_Z_FRONT: 31.6,
  STAND_Z_BACK: 38.6,
  STAND_X_FRONT: 44.8,
  STAND_X_BACK: 50.8,
  STAND_LONG_HALF_X: 45.4,
  STAND_END_HALF_Z: 41.5,
  STAND_Y_IN: 1.12,
  STAND_Y_OUT: 8.3,
  MAST_X: 43.8,
  MAST_Z: 32.1,
};

export const QUALITY = {
  low: {
    name: 'low', label: 'Low', dpr: 0.8, shadow: 512,
    ao: false, aoSamples: 8, aoPdSamples: 6, aoRings: 1, aoRadius: 0.55, blendIntensity: 0.75,
    afterimage: false, msaa: 0, bloom: true, bloomStrength: 0.34,
    reflection: 0.24, particles: 0.4, shadowsEveryFrame: false,
  },
  medium: {
    name: 'medium', label: 'Medium', dpr: 1.2, shadow: 1024,
    ao: true, aoSamples: 8, aoPdSamples: 8, aoRings: 1, aoRadius: 0.5, blendIntensity: 0.85,
    afterimage: true, msaa: 2, bloom: true, bloomStrength: 0.4,
    reflection: 0.42, particles: 0.8, shadowsEveryFrame: true,
  },
  high: {
    name: 'high', label: 'High', dpr: 2.0, shadow: 2048,
    ao: true, aoSamples: 16, aoPdSamples: 16, aoRings: 2, aoRadius: 0.5, blendIntensity: 0.9,
    afterimage: true, msaa: 4, bloom: true, bloomStrength: 0.44,
    reflection: 0.5, particles: 1, shadowsEveryFrame: true,
  },
};

export function detectDefaultQuality() {
  const coarse = window.matchMedia?.('(pointer: coarse)').matches;
  // Phones use the light preset so an 11v11 match stays smooth. Desktops use High.
  if (coarse) return 'low';
  return 'high';
}

// Team skins. Items with `event: true` are worn automatically during the Winter Cup
// event. All other skins can be bought and equipped in the shop for Night League.
export const HOME_SKINS = [
  {
    id: 'flare', name: 'Flare Teal', price: 0, blurb: 'The classic teal and flame orange kit.',
    shirt: 0x13d9c2, shirtDark: 0x0b8f86, shorts: 0x0b1830, socks: 0x13d9c2, accent: 0xff8a3d,
    gkShirt: 0xf4c542, gkShorts: 0x151a24, gkSocks: 0xf4c542, colorCss: '#20e8cf',
  },
  {
    id: 'frostbite', name: 'Frostbite', price: 0, event: true, blurb: 'Winter Cup home kit: ice white with glacier blue trim.',
    shirt: 0xeaf6ff, shirtDark: 0x8fc9ee, shorts: 0x1b4b7a, socks: 0xd7efff, accent: 0x39c8ff,
    gkShirt: 0x6be2c8, gkShorts: 0x12304d, gkSocks: 0x6be2c8, colorCss: '#9fe8ff',
  },
  {
    id: 'aurora', name: 'Aurora', price: 300, blurb: 'Violet shirt with a mint-green flash.',
    shirt: 0x6f3dd8, shirtDark: 0x3a1e86, shorts: 0x120c2c, socks: 0x6f3dd8, accent: 0x3dffb0,
    gkShirt: 0xffe066, gkShorts: 0x1a1238, gkSocks: 0xffe066, colorCss: '#a98bff',
  },
  {
    id: 'midnight', name: 'Midnight', price: 500, blurb: 'Deep navy shirt with gold trim.',
    shirt: 0x14213f, shirtDark: 0x0a1226, shorts: 0x0a1020, socks: 0x1c325c, accent: 0xf5c542,
    gkShirt: 0xff8a4c, gkShorts: 0x101a30, gkSocks: 0xff8a4c, colorCss: '#ffd76a',
  },
  {
    id: 'solar', name: 'Solar Flare', price: 700, blurb: 'Black shirt with burning orange trim.',
    shirt: 0x1a1a1e, shirtDark: 0x0a0a0c, shorts: 0x1f1208, socks: 0x1a1a1e, accent: 0xff8c1a,
    gkShirt: 0x37e0ff, gkShorts: 0x16161c, gkSocks: 0x37e0ff, colorCss: '#ffa14d',
  },
  {
    id: 'crimson', name: 'Crimson', price: 900, blurb: 'Red shirt with pale gold trim.',
    shirt: 0xc41e3a, shirtDark: 0x7a0f24, shorts: 0x1a0d12, socks: 0xc41e3a, accent: 0xffe08a,
    gkShirt: 0x5ff0d0, gkShorts: 0x241016, gkSocks: 0x5ff0d0, colorCss: '#ff6b84',
  },
];

export const AWAY_SKINS = [
  {
    id: 'rivals', name: 'Rivals Coral', price: 0, blurb: 'Coral shirt with a gold flash.',
    shirt: 0xff4d63, shirtDark: 0xb11f3c, shorts: 0x170f2b, socks: 0xff4d63, accent: 0xffd166,
    gkShirt: 0x9b7bff, gkShorts: 0x120f22, gkSocks: 0x9b7bff, colorCss: '#ff5a70',
  },
  {
    id: 'glacier', name: 'Glacier', price: 0, event: true, blurb: 'Winter Cup away kit: glacier blue with ice-white trim.',
    shirt: 0x2f6ea8, shirtDark: 0x1b456e, shorts: 0x0e1c36, socks: 0x2f6ea8, accent: 0xd7f2ff,
    gkShirt: 0xffd166, gkShorts: 0x101a30, gkSocks: 0xffd166, colorCss: '#bfe3ff',
  },
  {
    id: 'venom', name: 'Venom', price: 300, blurb: 'Dark green shirt with acid lime trim.',
    shirt: 0x1b2a12, shirtDark: 0x0d1608, shorts: 0x10140a, socks: 0x1b2a12, accent: 0xb8ff2e,
    gkShirt: 0xff5fa8, gkShorts: 0x10140a, gkSocks: 0xff5fa8, colorCss: '#b8ff2e',
  },
  {
    id: 'royal', name: 'Royal', price: 500, blurb: 'Royal blue shirt with gold trim.',
    shirt: 0x1f4fd1, shirtDark: 0x102c80, shorts: 0x0b1430, socks: 0x1f4fd1, accent: 0xffd166,
    gkShirt: 0xff7a59, gkShorts: 0x0b1430, gkSocks: 0xff7a59, colorCss: '#6f9bff',
  },
  {
    id: 'ember', name: 'Ember', price: 700, blurb: 'Charcoal shirt with hot orange trim.',
    shirt: 0x2a1712, shirtDark: 0x160c09, shorts: 0x150c0a, socks: 0x2a1712, accent: 0xff5a1f,
    gkShirt: 0x63e6ff, gkShorts: 0x150c0a, gkSocks: 0x63e6ff, colorCss: '#ff8a5c',
  },
];

export const BALL_SKINS = [
  { id: 'classic', name: 'Classic', price: 0, blurb: 'Teal, navy and flame panels.', tint: 0xffffff, colorCss: '#f5f2e9' },
  { id: 'snowball', name: 'Snowball', price: 0, event: true, blurb: 'Winter Cup ball with an icy blue tint.', tint: 0xcfeaff, colorCss: '#cfeaff' },
  { id: 'gold', name: 'Golden Boot', price: 350, blurb: 'Warm gold panels.', tint: 0xffd27a, colorCss: '#ffd27a' },
  { id: 'neon', name: 'Neon', price: 450, blurb: 'Electric mint panels.', tint: 0x8affea, colorCss: '#8affea' },
  { id: 'berry', name: 'Berry', price: 450, blurb: 'Deep pink panels.', tint: 0xff9ad0, colorCss: '#ff9ad0' },
];

export function skinById(list, id) {
  return list.find((s) => s.id === id) || list[0];
}

const homeDefault = HOME_SKINS[0];
const awayDefault = AWAY_SKINS[0];

export const TEAMS = [
  {
    id: 0, name: 'FLARE', fullName: 'FLARE FC', attackDir: 1, goalX: FIELD.HALF_X,
    shirt: homeDefault.shirt, shirtDark: homeDefault.shirtDark, shorts: homeDefault.shorts, socks: homeDefault.socks, accent: homeDefault.accent,
    gkShirt: homeDefault.gkShirt, gkShorts: homeDefault.gkShorts, gkSocks: homeDefault.gkSocks, colorCss: homeDefault.colorCss,
  },
  {
    id: 1, name: 'RIVALS', fullName: 'RIVALS UNITED', attackDir: -1, goalX: -FIELD.HALF_X,
    shirt: awayDefault.shirt, shirtDark: awayDefault.shirtDark, shorts: awayDefault.shorts, socks: awayDefault.socks, accent: awayDefault.accent,
    gkShirt: awayDefault.gkShirt, gkShorts: awayDefault.gkShorts, gkSocks: awayDefault.gkSocks, colorCss: awayDefault.colorCss,
  },
];

// 4-3-3 squad slots. Index 0 is the centre forward (the user on the home team),
// index 10 is the goalkeeper. Fractions are relative to the attack direction.
export const FORMATION_433 = [
  { role: 'st', x: 0.10, z: 0.00 },
  { role: 'winger', x: 0.24, z: -0.62 },
  { role: 'winger', x: 0.24, z: 0.62 },
  { role: 'mid', x: -0.28, z: 0.00 },
  { role: 'mid', x: -0.12, z: -0.44 },
  { role: 'mid', x: -0.12, z: 0.44 },
  { role: 'def', x: -0.58, z: -0.64 },
  { role: 'def', x: -0.62, z: -0.22 },
  { role: 'def', x: -0.62, z: 0.22 },
  { role: 'def', x: -0.58, z: 0.64 },
  { role: 'gk', x: -0.94, z: 0.00 },
];

export function formationSpot(team, index, out = {}) {
  const f = FORMATION_433[index] || FORMATION_433[0];
  const attack = team === 0 ? 1 : -1;
  out.x = f.x * FIELD.HALF_X * attack;
  out.z = f.z * FIELD.HALF_Z;
  out.role = f.role;
  return out;
}

// Team 0 (home) defends -X and attacks +X; team 1 (away) defends +X and attacks -X.
export const HOME_GOAL_X = -FIELD.HALF_X;
export const AWAY_GOAL_X = FIELD.HALF_X;
