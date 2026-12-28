// Shared dimensions, tuning and quality presets.
// World axes: X runs goal to goal (home attacks +X), Z runs across the pitch, Y is up.
// The pitch is full size (105 m x 68 m) with real penalty areas and a centre circle.

export const FIELD = {
  HALF_X: 52.5,        // goal line (105 m long pitch)
  HALF_Z: 34,          // touchline (68 m wide pitch)
  GRASS_HALF_X: 57.5,  // grass mesh extends under the boards to the stands
  GRASS_HALF_Z: 37.2,
  BALL_R: 0.22,
  GOAL_HALF_Z: 3.66,   // 7.32 m goal
  GOAL_H: 2.44,
  GOAL_DEPTH: 2.1,
  POST_R: 0.07,
  PENALTY_DEPTH: 16.5,
  PENALTY_HALF_Z: 20.16,
  GOAL_AREA_DEPTH: 5.5,
  GOAL_AREA_HALF_Z: 9.16,
  PENALTY_SPOT: 11,
  CENTRE_R: 9.15,
  CORNER_R: 1.0,
  BOARD_Z: 35.1,
  BOARD_X: 52.72, // caged end boards sit right behind the goal line, outside the goal opening
  // Ball rebounds a little before the boards and players can stand closer to the
  // boards than the resting ball, so a ball near a board or in a corner stays reachable.
  BALL_WALL_Z: 34.5,
  BALL_WALL_X: 52.12,
  PLAYER_WALL_Z: 34.76,
  PLAYER_WALL_X: 52.38,
  NET_X: 54.78,
  PLAYER_R: 0.4,
  GRAVITY: 12.5,
  MATCH_TIME: 120,
  // Stadium bowl dimensions used by the stands, boards, walls and floodlights.
  STAND_Z_FRONT: 37.35,
  STAND_Z_BACK: 44.25,
  STAND_X_FRONT: 58.55,
  STAND_X_BACK: 64.75,
  STAND_LONG_HALF_X: 58.5,
  STAND_END_HALF_Z: 48.0,
  STAND_Y_IN: 1.12,
  STAND_Y_OUT: 8.3,
  MAST_X: 56.8,
  MAST_Z: 39.4,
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

export const TEAMS = [
  {
    id: 0, name: 'FLARE', fullName: 'FLARE FC', attackDir: 1, goalX: FIELD.HALF_X,
    shirt: 0x13d9c2, shirtDark: 0x0b8f86, shorts: 0x0b1830, socks: 0x13d9c2, accent: 0xff8a3d,
    gkShirt: 0xf4c542, gkShorts: 0x151a24, gkSocks: 0xf4c542, colorCss: '#20e8cf',
  },
  {
    id: 1, name: 'RIVALS', fullName: 'RIVALS UNITED', attackDir: -1, goalX: -FIELD.HALF_X,
    shirt: 0xff4d63, shirtDark: 0xb11f3c, shorts: 0x170f2b, socks: 0xff4d63, accent: 0xffd166,
    gkShirt: 0x9b7bff, gkShorts: 0x120f22, gkSocks: 0x9b7bff, colorCss: '#ff5a70',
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
