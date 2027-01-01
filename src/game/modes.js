// Game modes on top of the Flare FC engine:
//  - Street 5s: 5v5 on the full pitch (user, three outfield players, keeper).
//  - Striker Arc challenges: Gauntlet, Target Blitz, Keeper Duel and
//    Dribble & Shoot, using the same players, ball, keeper and controls.
// Imported last from winter-game.js so the patches wrap the finished engine.
import * as THREE from 'three';
import { FIELD, TEAMS } from './constants.js';
import { Game } from './game.js';

export const ARC_MODES = {
  gauntlet: {
    name: 'Gauntlet', badge: '5 FREE KICKS',
    blurb: 'Five free kicks from growing distance. Beat the wall and the keeper. Score to keep the streak alive.',
    hint: 'Move to aim. Hold SHOOT to charge, release to kick. Z / C bends the shot.',
  },
  blitz: {
    name: 'Target Blitz', badge: '60 SECONDS',
    blurb: 'Score as many goals as you can in 60 seconds. Hit the gold and blue targets in the goal for bonus points.',
    hint: 'Move to aim. Hold SHOOT to charge, release to kick. Z / C bends the shot.',
  },
  duel: {
    name: 'Keeper Duel', badge: 'FIRST TO 3',
    blurb: 'You against the keeper. A goal gives you a point. A save or a miss gives the keeper a point. First to 3 wins.',
    hint: 'Move to aim. Hold SHOOT to charge, release to kick. Z / C bends the shot.',
  },
  dribble: {
    name: 'Dribble & Shoot', badge: '60 SECONDS',
    blurb: 'Dribble past the defenders and score. Break ankles for bonus points before the time runs out.',
    hint: 'Move with the stick. SPRINT to run faster. F passes. Hold SHOOT to charge, release to shoot.',
  },
};
const CHALLENGE_IDS = new Set(Object.keys(ARC_MODES));
const MODE_IDS = new Set(['match', 'street', ...CHALLENGE_IDS]);
const BEST_KEY = 'flare-arc-best-v1';

function loadBest() {
  const base = { gauntlet: 0, blitz: 0, duel: 0, dribble: 0 };
  try {
    const d = JSON.parse(localStorage.getItem(BEST_KEY) || 'null');
    if (d && typeof d === 'object') {
      for (const k of Object.keys(base)) if (Number.isFinite(d[k])) base[k] = Math.max(0, Math.floor(d[k]));
    }
  } catch (err) { /* storage blocked */ }
  return base;
}
function saveBest(b) { try { localStorage.setItem(BEST_KEY, JSON.stringify(b)); } catch (err) { /* ignore */ } }
export function getArcBest(modeId) { return loadBest()[modeId] || 0; }

function grantCoins(n) {
  const shop = typeof window !== 'undefined' && window.__FLARE__ && window.__FLARE__.clubShop;
  if (!shop) return 0;
  const gain = shop.addCoins(n);
  try { window.__flareUI?.syncCoins?.(); } catch (err) { /* ignore */ }
  return gain;
}

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }

// ------------------------------------------------------------------ arc targets (Blitz)
function ensureArcObjects(game) {
  if (game._arcGroup) return;
  const defs = [
    { y: FIELD.GOAL_H - 0.55, z: -(FIELD.GOAL_HALF_Z - 0.85), r: 0.40, pts: 300, color: 0xffe066, label: 'TOP BINS' },
    { y: FIELD.GOAL_H - 0.55, z: (FIELD.GOAL_HALF_Z - 0.85), r: 0.40, pts: 300, color: 0xffe066, label: 'TOP BINS' },
    { y: 0.55, z: -(FIELD.GOAL_HALF_Z - 0.95), r: 0.38, pts: 250, color: 0x39c8ff, label: 'CORNER' },
    { y: 0.55, z: (FIELD.GOAL_HALF_Z - 0.95), r: 0.38, pts: 250, color: 0x39c8ff, label: 'CORNER' },
  ];
  const group = new THREE.Group();
  group.visible = false;
  const geo = new THREE.TorusGeometry(1, 0.11, 8, 30);
  for (const d of defs) {
    const mat = new THREE.MeshBasicMaterial({
      color: d.color, transparent: true, opacity: 0.92, depthWrite: false, depthTest: false, side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(FIELD.HALF_X + 0.05, d.y, d.z);
    mesh.rotation.y = Math.PI / 2;
    mesh.scale.setScalar(d.r);
    mesh.renderOrder = 8;
    group.add(mesh);
    d.mesh = mesh;
  }
  game.scene.add(group);
  game._arcGroup = group;
  game._arcTargets = defs;
}

// ------------------------------------------------------------------ rosters
function hidePlayer(p) {
  p.root.visible = false;
  if (p.blob) p.blob.visible = false;
  if (p.ring) p.ring.visible = false;
  if (p.aimArrow) p.aimArrow.visible = false;
  p.state = 'idle'; p.stateTime = 0; p.moveActive = false;
  p.vel.set(0, 0);
  p.pos.set(-35 + ((p.index || 0) % 11) * 0.04, 24);
  p.isUser = false;
  if (p.syncRoot) p.syncRoot();
}

function applyActiveRoster(game, homeKeep, awayKeep) {
  const fullHome = game._rosterHome || [...game.home];
  const fullAway = game._rosterAway || [...game.away];
  const keep = new Set([...homeKeep, ...awayKeep]);
  for (const p of [...fullHome, ...fullAway]) {
    if (!keep.has(p)) { hidePlayer(p); continue; }
    if (!p.root.parent) game.scene.add(p.root);
    if (p.blob && !p.blob.parent) game.scene.add(p.blob);
    p.root.visible = true; if (p.blob) p.blob.visible = true;
    p.sentOff = false; p.bench = false; p.isUser = false;
  }
  for (const p of [...(game._benchHome || []), ...(game._benchAway || [])]) {
    p.root.visible = false; if (p.blob) p.blob.visible = false; p.bench = true;
  }
  game.home = homeKeep;
  game.away = awayKeep;
  game.all = [...homeKeep, ...awayKeep];
  const u = homeKeep[0];
  if (u) {
    game.user = u;
    u.isUser = true;
    if (u.ring) u.ring.visible = true;
  }
  game.passTarget = null;
}

function restoreFullRoster(game) {
  const fullHome = game._rosterHome || [...game.home];
  const fullAway = game._rosterAway || [...game.away];
  for (const p of [...fullHome, ...fullAway]) {
    if (!p.root.parent) game.scene.add(p.root);
    if (p.blob && !p.blob.parent) game.scene.add(p.blob);
    p.root.visible = true; if (p.blob) p.blob.visible = true;
    p.sentOff = false; p.bench = false; p.isUser = false;
    if (p._arcOrigSlot) p.homeSlot = { ...p._arcOrigSlot };
  }
  for (const p of [...(game._benchHome || []), ...(game._benchAway || [])]) {
    p.root.visible = false; if (p.blob) p.blob.visible = false; p.bench = true;
  }
  game.home = [...fullHome];
  game.away = [...fullAway];
  game.all = [...game.home, ...game.away];
  const u = game.home[0];
  game.user = u;
  if (u) {
    u.isUser = true;
    if (u.ring) u.ring.visible = true;
  }
  game.passTarget = null;
}

const STREET_INDICES = [0, 2, 3, 7, 10]; // striker, winger, mid, defender, keeper
const STREET_SHAPE = {
  0: { x: 0.16, z: 0.00 },
  2: { x: 0.04, z: 0.55 },
  3: { x: -0.12, z: -0.10 },
  7: { x: -0.55, z: 0.05 },
  10: { x: -0.94, z: 0.00 },
};

function applyStreetRoster(game) {
  const fullHome = game._rosterHome || [...game.home];
  const fullAway = game._rosterAway || [...game.away];
  const homeKeep = STREET_INDICES.map((i) => fullHome.find((p) => p.index === i)).filter(Boolean);
  const awayKeep = STREET_INDICES.map((i) => fullAway.find((p) => p.index === i)).filter(Boolean);
  applyActiveRoster(game, homeKeep, awayKeep);
  for (const p of [...homeKeep, ...awayKeep]) {
    const sh = STREET_SHAPE[p.index];
    if (sh) {
      const attack = TEAMS[p.team].attackDir;
      p.homeSlot = { x: sh.x * FIELD.HALF_X * attack, z: sh.z * FIELD.HALF_Z, role: p.role };
    }
  }
  game._offside = null;
  game.setPiece = null;
  game.ball.reset(0, 0);
  game._placeFormation();
  game.camSnap = true;
  if (game.user) {
    if (game.user.ring) game.user.ring.visible = true;
    if (game.user.aimArrow) game.user.aimArrow.visible = true;
  }
}

// ------------------------------------------------------------------ challenge state
function createChallenge(game, mode) {
  return {
    mode,
    score: 0, streak: 0, round: 1, ballsLeft: 5, timeLeft: 60,
    duelYou: 0, duelAi: 0, ankles: 0,
    coins: 0, msg: '', msgTimer: 0, nextTimer: 0, runResolved: false, runTime: 0,
    activeShot: { launched: false, time: 0, resolved: false },
    spot: { x: 0, z: 0, angle: 0, ux: 0, uz: 0 },
  };
}

function startChallenge(game, mode) {
  const c = createChallenge(game, mode);
  game._challenge = c;
  ensureArcObjects(game);
  game._arcGroup.visible = mode === 'blitz';
  game.scores = [0, 0];
  game.elapsed = 0;
  game.setPiece = null;
  game.pending.kick = false; game.pending.pass = false; game.pending.slide = false; game.pending.jump = false;
  game.input.kickHeld = false;
  game._offside = null;
  game._firstTouchCd = 0;
  if (mode === 'dribble') {
    startDribbleRun(game);
  } else {
    const fullHome = game._rosterHome || [...game.home];
    const fullAway = game._rosterAway || [...game.away];
    const user = fullHome.find((p) => p.index === 0) || fullHome[0];
    const keeper = fullAway.find((p) => p.isKeeper);
    const wall = mode === 'gauntlet'
      ? [fullAway.find((p) => p.index === 6), fullAway.find((p) => p.index === 7)].filter(Boolean)
      : [];
    const awayList = [...wall, keeper].filter(Boolean);
    for (const p of awayList) {
      if (!p.root.parent) game.scene.add(p.root);
      if (p.blob && !p.blob.parent) game.scene.add(p.blob);
    }
    applyActiveRoster(game, [user], awayList);
    setupFreeKick(game);
  }
}

function setupFreeKick(game) {
  const c = game._challenge;
  if (!c) return;
  const mode = c.mode;
  const u = game.user;
  const fullAway = game._rosterAway || [...game.away];
  const keeper = fullAway.find((p) => p.isKeeper);
  const wall = game.away.filter((p) => !p.isKeeper);

  c.activeShot = { launched: false, time: 0, resolved: false };
  c.nextTimer = 0; c.msgTimer = 0; c.msg = '';
  game.pending.kick = false; game.pending.pass = false; game.pending.slide = false; game.pending.jump = false;
  game.input.kickHeld = false;
  game.setPiece = null;

  let dist = 15, z = 0, wallOn = false;
  if (mode === 'gauntlet') {
    const spots = [[15, 0], [17, 3.4], [19, -3.8], [21, 2.8], [23, -2.6]];
    const s = spots[Math.min(spots.length - 1, c.round - 1)];
    dist = s[0]; z = s[1]; wallOn = c.round >= 2;
  } else if (mode === 'blitz') {
    dist = 14 + Math.random() * 7;
    z = (Math.random() * 2 - 1) * 4.2;
    wallOn = false;
  } else { // duel
    const side = c.round % 2 ? 1 : -1;
    dist = 15 + Math.min(4, (c.round - 1) * 1.1);
    z = side * (1.7 + Math.random() * 1.1);
    wallOn = false;
  }
  const bx = FIELD.HALF_X - dist;
  const bz = z;
  const ang = Math.atan2(0 - bz, FIELD.HALF_X - bx);
  const dirx = Math.cos(ang), dirz = Math.sin(ang);
  c.spot = {
    x: bx, z: bz, angle: ang,
    ux: bx - dirx * 0.72, uz: bz - dirz * 0.72,
  };
  game.ball.reset(bx, bz);
  game.ball.heldBy = null;
  game.ball.kickLock = 0;
  game.ball.syncMesh();

  if (u) {
    u.resetTo(c.spot.ux, c.spot.uz, ang, 'idle');
    u.isUser = true; u.sentOff = false; u.kickCooldown = 0; u.dribbleHold = 0;
    u.root.visible = true; if (u.blob) u.blob.visible = true;
    if (u.ring) u.ring.visible = true;
    if (u.aimArrow) u.aimArrow.visible = true;
  }

  // Wall defenders stand between the ball and the goal. They are hidden on
  // rounds with no wall.
  const perpx = -dirz, perpz = dirx;
  for (let i = 0; i < wall.length; i++) {
    const p = wall[i];
    if (!wallOn) { hidePlayer(p); continue; }
    if (!p.root.parent) game.scene.add(p.root);
    if (p.blob && !p.blob.parent) game.scene.add(p.blob);
    const off = (i - (wall.length - 1) / 2) * 0.9;
    const wx = bx + dirx * 7.0 + perpx * off;
    const wz = bz + dirz * 7.0 + perpz * off;
    p.resetTo(wx, wz, ang + Math.PI, 'idle');
    p.team = 1; p.isUser = false; p.sentOff = false;
    p.root.visible = true; if (p.blob) p.blob.visible = true;
    if (p.ai) { p.ai.intent = 'none'; p.ai.think = 1; }
    if (p.ring) p.ring.visible = false;
    if (p.aimArrow) p.aimArrow.visible = false;
  }

  if (keeper) {
    if (!keeper.root.parent) game.scene.add(keeper.root);
    if (keeper.blob && !keeper.blob.parent) game.scene.add(keeper.blob);
    keeper.resetTo(FIELD.HALF_X - 1.35, clamp(bz * 0.15, -1.2, 1.2), Math.PI, 'idle');
    keeper.state = 'gk_ready'; keeper.stateTime = 0; keeper.gkCooldown = 0; keeper.gkActionDone = false;
    keeper.isUser = false; keeper.sentOff = false;
    keeper.root.visible = true; if (keeper.blob) keeper.blob.visible = true;
  }

  game.phase = 'play';
  game.timeLeft = 999;
  game.camSnap = true;
  game._autoSwitchTo = null;
  game._switchLock = 1.0;
}

// ------------------------------------------------------------------ dribble & shoot
function startDribbleRun(game) {
  const c = game._challenge;
  if (!c) return;
  const fullHome = game._rosterHome || [...game.home];
  const fullAway = game._rosterAway || [...game.away];
  const user = fullHome.find((p) => p.index === 0) || fullHome[0];
  const defIdx = [6, 7];
  if (c.round >= 2) defIdx.push(8);
  const defs = defIdx.map((i) => fullAway.find((p) => p.index === i)).filter(Boolean);
  const keeper = fullAway.find((p) => p.isKeeper);
  applyActiveRoster(game, [user], [...defs, keeper].filter(Boolean));

  c.activeShot = { launched: false, time: 0, resolved: false };
  c.nextTimer = 0; c.runResolved = false; c.runTime = 0;
  c.msg = ''; c.msgTimer = 0;
  game.pending.kick = false; game.pending.pass = false; game.pending.slide = false; game.pending.jump = false;
  game.input.kickHeld = false;
  game.setPiece = null;
  game.phase = 'play';
  game.timeLeft = 999;
  game.camSnap = true;
  game._offside = null;
  game._firstTouchCd = 0;
  if (game.ball.heldBy) game.ball.heldBy = null;

  const startX = 13.0; // 25 m from the goal
  game.ball.reset(startX + 0.78, 0);
  game.ball.lastToucher = user; game.ball.lastTouchTeam = 0;

  user.resetTo(startX, 0, 0, 'idle');
  user.isUser = true; user.sentOff = false; user.kickCooldown = 0;
  user.root.visible = true; if (user.blob) user.blob.visible = true;
  if (user.ring) user.ring.visible = true;
  if (user.aimArrow) user.aimArrow.visible = true;

  const spots = [{ x: 20.5, z: -2.8 }, { x: 20.5, z: 2.8 }, { x: 25.5, z: 0 }];
  for (let i = 0; i < defs.length; i++) {
    const d = defs[i];
    const sp = spots[i] || spots[0];
    d.resetTo(sp.x, sp.z, Math.PI, 'idle');
    d.isUser = false; d.sentOff = false;
    if (d.ai) {
      d.ai.intent = 'none'; d.ai.passTarget = null; d.ai.think = 0.05 + i * 0.04;
      d.ai.kickCooldown = 0; d.ai.tackleCooldown = 0; d.ai.tackleThink = 0;
    }
    if (!d.root.parent) game.scene.add(d.root);
    if (d.blob && !d.blob.parent) game.scene.add(d.blob);
    d.root.visible = true; if (d.blob) d.blob.visible = true;
    if (d.ring) d.ring.visible = false;
    if (d.aimArrow) d.aimArrow.visible = false;
  }
  if (keeper) {
    keeper.resetTo(FIELD.HALF_X - 1.25, 0, Math.PI, 'idle');
    keeper.state = 'gk_ready'; keeper.stateTime = 0; keeper.gkCooldown = 0; keeper.gkActionDone = false;
    keeper.isUser = false; keeper.sentOff = false;
    if (!keeper.root.parent) game.scene.add(keeper.root);
    if (keeper.blob && !keeper.blob.parent) game.scene.add(keeper.blob);
    keeper.root.visible = true; if (keeper.blob) keeper.blob.visible = true;
  }
  game.scores = [0, 0];
  game._autoSwitchTo = null;
  game._switchLock = 1.0;
  game._autoSwitchHold = 0.3;
}

// ------------------------------------------------------------------ scoring
function challengeGoal(game, team) {
  const c = game._challenge;
  if (!c) return null;
  const b = game.ball;

  if (team !== 0) {
    // Own goal: no points, treated as a lost ball.
    c.streak = 0;
    if (c.mode === 'gauntlet') c.ballsLeft = Math.max(0, c.ballsLeft - 1);
    if (c.mode === 'duel') { c.duelAi++; c.msg = 'OWN GOAL'; c.msgTimer = 1.1; }
    c.activeShot.resolved = true;
    if (c.mode === 'dribble') { c.runResolved = true; c.nextTimer = 1.1; c.msg = 'OWN GOAL'; c.msgTimer = 1.1; }
    return { challenge: { title: 'OWN GOAL', sub: 'No points' } };
  }

  c.streak++;
  let pts = 0, coins = 0, title = 'GOAL!';
  const tags = [];
  if (c.mode === 'gauntlet') {
    c.ballsLeft = Math.max(0, c.ballsLeft - 1);
    pts = 150 * Math.min(5, c.streak);
    coins = 15 + Math.min(25, c.streak * 5);
    if (c.streak >= 2) tags.push(`x${Math.min(5, c.streak)} STREAK`);
  } else if (c.mode === 'blitz') {
    pts = 150 * Math.min(5, c.streak);
    coins = 15 + Math.min(25, c.streak * 5);
    let hit = null, bestD = 1e9;
    for (const t of game._arcTargets || []) {
      const d = Math.hypot(b.pos.z - t.z, b.pos.y - t.y);
      if (d < bestD) { bestD = d; hit = t; }
    }
    if (hit && bestD <= hit.r + 0.30) {
      pts += hit.pts;
      coins += hit.pts >= 300 ? 15 : 10;
      title = `${hit.label}!`;
    } else if (Math.abs(b.pos.z) > FIELD.GOAL_HALF_Z - 1.35) {
      tags.push('WIDE ANGLE');
    }
  } else if (c.mode === 'duel') {
    c.duelYou++;
    pts = 150; coins = 15;
  } else if (c.mode === 'dribble') {
    c.round++;
    pts = 200 + Math.min(3, Math.max(0, c.streak - 1)) * 50;
    coins = 25 + Math.min(15, c.streak * 3);
    c.runResolved = true;
    tags.push(c.ankles ? `ANKLES ${c.ankles}` : `RUN ${c.round}`);
  }
  c.score += pts;
  c.coins += coins;
  c.activeShot.resolved = true;
  c.msg = title; c.msgTimer = 1.2;
  const gain = grantCoins(coins) || coins;
  return {
    challenge: {
      title,
      sub: `+${pts} pts · +${gain} coins${tags.length ? ' · ' + tags.join(' · ') : ''}`,
      pts, coins,
    },
  };
}

function resolveFreeKickMiss(game, label) {
  const c = game._challenge;
  if (!c || c.activeShot.resolved) return;
  c.activeShot.resolved = true;
  c.streak = 0;
  if (c.mode === 'gauntlet') c.ballsLeft = Math.max(0, c.ballsLeft - 1);
  if (c.mode === 'duel') c.duelAi++;
  c.msg = label; c.msgTimer = 1.1; c.nextTimer = 1.1;
  try { window.__flareToast?.(label); } catch (err) { /* ignore */ }
}

function advanceFreeKick(game) {
  const c = game._challenge;
  if (!c) return false;
  if (c.mode === 'gauntlet') {
    if (c.ballsLeft <= 0) { endChallenge(game); return false; }
    c.round++;
    setupFreeKick(game);
    return true;
  }
  if (c.mode === 'blitz') {
    if (c.timeLeft <= 0) { endChallenge(game); return false; }
    c.round++;
    setupFreeKick(game);
    return true;
  }
  if (c.mode === 'duel') {
    if (c.duelYou >= 3 || c.duelAi >= 3) { endChallenge(game); return false; }
    c.round++;
    setupFreeKick(game);
    return true;
  }
  return false;
}

function resolveDribbleLoss(game, label) {
  const c = game._challenge;
  if (!c || c.runResolved) return;
  c.runResolved = true;
  c.streak = 0;
  c.msg = label; c.msgTimer = 1.1; c.nextTimer = 1.1;
  if (game.ball.heldBy) game.ball.heldBy = null;
  try { window.__flareToast?.(label); } catch (err) { /* ignore */ }
}

function stepFreeKick(game, dt) {
  const c = game._challenge;
  if (!c) return;
  if (c.nextTimer > 0) {
    c.nextTimer -= dt;
    if (c.nextTimer <= 0) advanceFreeKick(game);
    return;
  }
  const shot = c.activeShot;
  if (!shot.launched || shot.resolved) return;
  shot.time += dt;
  const b = game.ball;
  let label = null;
  if (b.heldBy) label = 'SAVED!';
  else if (shot.time > 0.55 && b.lastToucher && b.lastToucher.isKeeper && b.lastToucher.team === 1) label = 'SAVED!';
  else if (b.pos.x > FIELD.HALF_X + 2.0 || b.pos.x < c.spot.x - 10 || Math.abs(b.pos.z) > FIELD.HALF_Z + 1.5) label = 'OFF TARGET';
  else if (shot.time > 1.25 && Math.hypot(b.vel.x, b.vel.z) < 0.55) label = 'OFF TARGET';
  else if (shot.time > 5.5) label = 'OFF TARGET';
  if (label) resolveFreeKickMiss(game, label);
}

function stepDribble(game, dt) {
  const c = game._challenge;
  if (!c) return;
  if (c.runResolved) {
    c.nextTimer -= dt;
    if (c.nextTimer <= 0) startDribbleRun(game);
    return;
  }
  c.runTime += dt;
  const b = game.ball, u = game.user;
  if (!u || !b) return;
  if (b.heldBy) { resolveDribbleLoss(game, 'SAVED!'); return; }
  if (Math.abs(b.pos.z) > FIELD.HALF_Z + 0.5 || b.pos.x > FIELD.HALF_X + 0.7 || b.pos.x < -FIELD.HALF_X - 0.7) {
    resolveDribbleLoss(game, 'OUT!');
    return;
  }
  const lt = b.lastToucher;
  if (lt && lt.team === 1 && !lt.isKeeper) {
    const du = Math.hypot(b.pos.x - u.pos.x, b.pos.z - u.pos.y);
    if (du > 1.3) resolveDribbleLoss(game, 'TACKLED!');
  }
}

function endChallenge(game) {
  const c = game._challenge;
  if (!c || game.phase === 'ended') return;
  game.phase = 'ended';
  game.input.kickHeld = false; game.input.sprint = false; game.input.sprintHeld = false;
  game.pending.kick = false; game.pending.pass = false; game.pending.slide = false; game.pending.jump = false;
  if (game.user && game.user.aimArrow) game.user.aimArrow.visible = false;
  if (game.passMarker) game.passMarker.visible = false;
  for (const p of game.all) { p.setMove(0, 0, 0); p.state = 'idle'; p.stateTime = 0; p.moveActive = false; }
  try { game.postfx?.resetHistory?.(); } catch (err) { /* ignore */ }
  if (game._arcGroup) game._arcGroup.visible = false;

  const bests = loadBest();
  let info;
  if (c.mode === 'gauntlet') {
    const prevBest = bests.gauntlet || 0;
    if (c.score > prevBest) { bests.gauntlet = c.score; saveBest(bests); }
    const best = Math.max(prevBest, c.score);
    info = {
      eyebrow: 'STRIKER ARC · GAUNTLET', title: 'FULL TIME',
      scoreHtml: `<span class="h">SCORE</span><b>${c.score}</b>`,
      sub: `Best: ${best} · +${c.coins} coins. ${c.score > prevBest ? 'New best!' : 'Go again to beat it.'}`,
      result: c.score > 0 ? 'win' : 'draw',
    };
  } else if (c.mode === 'blitz') {
    const prevBest = bests.blitz || 0;
    if (c.score > prevBest) { bests.blitz = c.score; saveBest(bests); }
    const best = Math.max(prevBest, c.score);
    info = {
      eyebrow: 'STRIKER ARC · TARGET BLITZ', title: 'TIME UP!',
      scoreHtml: `<span class="h">SCORE</span><b>${c.score}</b>`,
      sub: `Best: ${best} · Goals: ${Math.max(0, c.round - 1)} · +${c.coins} coins. ${c.score > prevBest ? 'New best!' : 'Go again to beat it.'}`,
      result: c.score > 0 ? 'win' : 'draw',
    };
  } else if (c.mode === 'duel') {
    const win = c.duelYou > c.duelAi;
    if (win) {
      bests.duel = (bests.duel || 0) + 1;
      saveBest(bests);
      const bonus = grantCoins(60);
      c.coins += bonus || 60;
    }
    const best = bests.duel || 0;
    info = {
      eyebrow: 'STRIKER ARC · KEEPER DUEL', title: win ? 'YOU WIN!' : 'KEEPER WINS',
      scoreHtml: `<span class="h">YOU</span><b>${c.duelYou}</b><i>:</i><b>${c.duelAi}</b><span class="a">KEEPER</span>`,
      sub: `+${c.coins} coins · Duel wins: ${best}`,
      result: win ? 'win' : 'lose',
    };
  } else {
    const prevBest = bests.dribble || 0;
    if (c.score > prevBest) { bests.dribble = c.score; saveBest(bests); }
    const best = Math.max(prevBest, c.score);
    info = {
      eyebrow: 'STRIKER ARC · DRIBBLE & SHOOT', title: 'TIME UP!',
      scoreHtml: `<span class="h">SCORE</span><b>${c.score}</b>`,
      sub: `Runs: ${Math.max(0, c.round - 1)} · Ankles: ${c.ankles} · Best: ${best} · +${c.coins} coins`,
      result: c.score > 0 ? 'win' : 'draw',
    };
  }
  try { game.events.onEnd?.({ challenge: true, ...info }); } catch (err) { console.error(err); }
}

// ------------------------------------------------------------------ engine patches
Game.prototype.setGameMode = function (modeId = 'match', opts = {}) {
  this.modeId = MODE_IDS.has(modeId) ? modeId : 'match';
  this._cupMatch = !!opts.cup;
  this._challenge = null;
  if (this._arcGroup) this._arcGroup.visible = false;
};

Game.prototype.isChallengeMode = function () { return !!this._challenge; };

Game.prototype.getChallengeHud = function () {
  const c = this._challenge;
  if (!c) return null;
  const meta = ARC_MODES[c.mode] || {};
  let cells;
  if (c.mode === 'gauntlet') {
    cells = [['SCORE', c.score], ['BALL', `${Math.max(1, c.round)} / 5`], ['STREAK', `x${Math.max(1, c.streak)}`]];
  } else if (c.mode === 'blitz') {
    cells = [['SCORE', c.score], ['TIME', `${Math.ceil(c.timeLeft)}s`], ['COMBO', `x${Math.max(1, c.streak)}`]];
  } else if (c.mode === 'duel') {
    cells = [['YOU', c.duelYou], ['KEEPER', c.duelAi], ['FIRST TO', '3']];
  } else {
    cells = [['SCORE', c.score], ['TIME', `${Math.ceil(c.timeLeft)}s`], ['ANKLES', c.ankles]];
  }
  return { title: (meta.name || c.mode).toUpperCase(), cells, note: c.msg || (meta.hint || '') };
};

const baseCreatePlayers = Game.prototype._createPlayers;
Game.prototype._createPlayers = function (...args) {
  const res = baseCreatePlayers.apply(this, args);
  for (const p of [...(this.home || []), ...(this.away || [])]) {
    if (!p._arcOrigSlot && p.homeSlot) p._arcOrigSlot = { ...p.homeSlot };
  }
  ensureArcObjects(this);
  return res;
};

const baseStartMatch = Game.prototype.startMatch;
Game.prototype.startMatch = function (...args) {
  const res = baseStartMatch.apply(this, args);
  const mode = this.modeId || 'match';
  ensureArcObjects(this);
  if (mode === 'street') {
    restoreFullRoster(this);
    applyStreetRoster(this);
  } else if (CHALLENGE_IDS.has(mode)) {
    restoreFullRoster(this);
    startChallenge(this, mode);
  } else {
    restoreFullRoster(this);
    if (this._arcGroup) this._arcGroup.visible = false;
  }
  return res;
};

const baseEnterMenu = Game.prototype.enterMenu;
Game.prototype.enterMenu = function (...args) {
  this.modeId = 'match';
  this._cupMatch = false;
  this._challenge = null;
  if (this._arcGroup) this._arcGroup.visible = false;
  restoreFullRoster(this);
  return baseEnterMenu.apply(this, args);
};

const baseBeginKickoff = Game.prototype._beginKickoff;
Game.prototype._beginKickoff = function (...args) {
  const c = this._challenge;
  if (c) {
    c.msg = ''; c.msgTimer = 0;
    if (c.mode === 'dribble') startDribbleRun(this);
    else advanceFreeKick(this);
    return;
  }
  return baseBeginKickoff.apply(this, args);
};

const baseStep = Game.prototype.step;
Game.prototype.step = function (dt) {
  const res = baseStep.call(this, dt);
  const c = this._challenge;
  if (!c) return res;
  if (c.mode === 'blitz' && this._arcGroup && this._arcGroup.visible) {
    for (let i = 0; i < (this._arcTargets || []).length; i++) {
      const m = this._arcTargets[i].mesh;
      m.material.opacity = 0.78 + 0.18 * Math.sin(this.realTime * 4 + i * 1.3);
    }
  }
  if (c.msgTimer > 0) {
    c.msgTimer -= dt;
    if (c.msgTimer <= 0) c.msg = '';
  }
  if (this.phase === 'play') {
    if (c.mode === 'blitz' || c.mode === 'dribble') {
      c.timeLeft = Math.max(0, c.timeLeft - dt);
      if (c.timeLeft <= 0) { endChallenge(this); return res; }
    }
    if (c.mode === 'dribble') stepDribble(this, dt);
    else stepFreeKick(this, dt);
  }
  return res;
};

const baseStepPlay = Game.prototype._stepPlay;
Game.prototype._stepPlay = function (dt) {
  const c = this._challenge;
  const res = baseStepPlay.call(this, dt);
  if (c && c.mode !== 'dribble' && this.phase === 'play' && this.user) {
    const u = this.user;
    if (u.state !== 'kick' && u.state !== 'slide' && u.state !== 'stumble') {
      const x = c.spot.ux, z = c.spot.uz;
      if (Math.abs(u.pos.x - x) > 1e-4 || Math.abs(u.pos.y - z) > 1e-4 || u.vel.lengthSq() > 1e-6 || Math.abs(u.facing - c.spot.angle) > 1e-4) {
        u.pos.set(x, z); u.vel.set(0, 0); u.facing = c.spot.angle; u.aimAngle = c.spot.angle;
        if (u.syncRoot) u.syncRoot();
        if (u.refreshMarkers) u.refreshMarkers();
      }
    }
  }
  return res;
};

const baseApplyKick = Game.prototype._applyKickContact;
Game.prototype._applyKickContact = function (p, hit, isHeader) {
  const res = baseApplyKick.apply(this, arguments);
  const c = this._challenge;
  const isPass = !isHeader && p && p.kickKind === 'pass';
  if (c && c.mode !== 'dribble' && p && p.isUser && !isPass && !c.activeShot.launched) {
    c.activeShot = { launched: true, time: 0, resolved: false };
    c.msg = ''; c.msgTimer = 0;
  }
  return res;
};

const baseRequestKick = Game.prototype.requestKick;
Game.prototype.requestKick = function () {
  const c = this._challenge;
  if (c && c.mode !== 'dribble') {
    if (!c.activeShot || c.activeShot.launched || c.nextTimer > 0) return;
  }
  return baseRequestKick.call(this);
};

const baseRequestSlide = Game.prototype.requestSlide;
Game.prototype.requestSlide = function () {
  const c = this._challenge;
  if (c && c.mode !== 'dribble') return;
  return baseRequestSlide.call(this);
};

const baseRequestPass = Game.prototype.requestPass;
Game.prototype.requestPass = function (...args) {
  const c = this._challenge;
  if (c && c.mode !== 'dribble') return;
  return baseRequestPass.apply(this, args);
};

Game.prototype.goalExtra = function (team, scorer) {
  if (!this._challenge) return null;
  return challengeGoal(this, team, scorer);
};

// Ankle breakers add score in Dribble & Shoot (coins are handled by main.js).
if (typeof window !== 'undefined') {
  window.addEventListener('flare-ankle-breaker', () => {
    const g = window.__FLARE__ && window.__FLARE__.game;
    const c = g && g._challenge;
    if (!c || c.mode !== 'dribble') return;
    c.ankles++;
    c.score += 50;
    c.msg = 'ANKLE BREAKER! +50'; c.msgTimer = 1.2;
  });
}

if (typeof window !== 'undefined') {
  window.__flareModes = {
    ARC_MODES, getArcBest,
    setMode: (game, modeId, opts) => game && game.setGameMode && game.setGameMode(modeId, opts),
  };
}
