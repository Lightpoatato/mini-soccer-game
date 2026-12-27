// Shared dimensions, tuning and quality presets.
// World axes: X runs goal to goal (home attacks +X), Z runs across the pitch, Y is up.

export const FIELD = {
  HALF_X: 20,          // goal line
  HALF_Z: 13,          // touchline
  GRASS_HALF_X: 25,    // grass mesh extends under the boards
  GRASS_HALF_Z: 15.2,
  BALL_R: 0.22,
  GOAL_HALF_Z: 3.0,
  GOAL_H: 2.44,
  GOAL_DEPTH: 2.1,
  POST_R: 0.07,
  BOARD_Z: 14.1,
  BOARD_X: 20.22, // caged end boards sit right behind the goal line, outside the goal opening
  // Ball rebounds a little before the boards and players can stand closer to the
  // boards than the resting ball, so a ball near a board or in a corner stays reachable.
  BALL_WALL_Z: 13.5,
  BALL_WALL_X: 19.62,
  PLAYER_WALL_Z: 13.76,
  PLAYER_WALL_X: 19.88,
  NET_X: 22.28,
  PLAYER_R: 0.4,
  GRAVITY: 12.5,
  MATCH_TIME: 120,
};

export const QUALITY = {
  low: {
    name: 'low', label: 'Low', dpr: 0.85, shadow: 512,
    ao: false, aoSamples: 8, aoPdSamples: 6, aoRings: 1, aoRadius: 0.55, blendIntensity: 0.75,
    afterimage: false, msaa: 0, bloom: true, bloomStrength: 0.34,
    reflection: 0.28, particles: 0.5, shadowsEveryFrame: false,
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
  const mem = navigator.deviceMemory || 8;
  if (coarse && mem <= 4) return 'medium';
  if (coarse) return 'medium';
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

// Team 0 (home) defends -X and attacks +X; team 1 (away) defends +X and attacks -X.
export const HOME_GOAL_X = -FIELD.HALF_X;
export const AWAY_GOAL_X = FIELD.HALF_X;
