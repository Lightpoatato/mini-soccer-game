// Goalkeeper training. Adds four animated keeper actions (block/parry, catch,
// punch, kick out) and a dedicated keeper AI. The base goalkeeper AI is skipped
// while the keeper is in one of these states, so every keeper on the pitch uses
// the new logic. Ball contact is resolved here for the custom states; the kick
// out reuses the normal kick swing so the foot contact stays physical.
import { FIELD } from './constants.js';
import { Player } from './player.js';
import { Game } from './game.js';
import { clamp, smoothstep } from '../core/textures.js';

const GK_BLOCK_DUR = 0.55;
const GK_CATCH_DUR = 0.62;
const GK_PUNCH_DUR = 0.52;
const GK_HOLD_BEFORE_KICK = 0.44;

// ------------------------------------------------------------------ player actions
Player.prototype.startGkBlock = function (dive = 0) {
  this.state = 'gk_block';
  this.stateTime = 0;
  this.gkDive = dive;
  this.gkActionDone = false;
  this.moveActive = false;
  if (dive) this.vel.y += dive * 2.6; // small lateral dive across the goal
  return true;
};

Player.prototype.startGkCatch = function (high = false) {
  this.state = 'gk_catch';
  this.stateTime = 0;
  this.gkHigh = !!high;
  this.gkActionDone = false;
  this.moveActive = false;
  return true;
};

Player.prototype.startGkPunch = function () {
  this.state = 'gk_punch';
  this.stateTime = 0;
  this.gkActionDone = false;
  this.moveActive = false;
  return true;
};

// Keep the keeper's arms, torso and legs in shape for each keeper action.
function applyKeeperPose(p, gk) {
  const t = p.stateTime;
  const clock = p.animClock || 0;
  if (gk === 'gk_ready') {
    const sway = Math.sin(clock * 2.2);
    // ready stance: knees soft, arms out and slightly forward
    p.shoulders[0].rotation.set(-0.95 - 0.06 * sway, 0, 0.42);
    p.shoulders[1].rotation.set(0.95 + 0.06 * sway, 0, 0.42);
    p.elbows[0].rotation.set(0, 0, 0.95 + 0.08 * sway);
    p.elbows[1].rotation.set(0, 0, 0.95 - 0.08 * sway);
    p.torsoPivot.rotation.set(0, 0.02 * sway, -0.10);
    p.head.rotation.set(0, 0, 0.05);
    return;
  }
  if (gk === 'gk_catch') {
    const e = smoothstep(0, 0.10, t) * (1 - smoothstep(GK_CATCH_DUR - 0.16, GK_CATCH_DUR, t));
    const high = p.gkHigh ? 1 : 0;
    const reach = 1.35 + 0.5 * high + 0.25 * e;
    p.shoulders[0].rotation.set(-0.45, 0, reach);
    p.shoulders[1].rotation.set(0.45, 0, reach);
    p.elbows[0].rotation.set(0, 0, 0.38 - 0.16 * e);
    p.elbows[1].rotation.set(0, 0, 0.38 - 0.16 * e);
    p.torsoPivot.rotation.set(0, 0, -0.15 - 0.12 * e);
    p.head.rotation.set(0, 0, 0.08);
    p.hips[0].rotation.z = 0.18 * e;
    p.hips[1].rotation.z = 0.18 * e;
    p.knees[0].rotation.z = -0.34 * e;
    p.knees[1].rotation.z = -0.34 * e;
    return;
  }
  if (gk === 'gk_punch') {
    const e = smoothstep(0, 0.08, t) * (1 - smoothstep(GK_PUNCH_DUR - 0.18, GK_PUNCH_DUR, t));
    // right arm (index 1) punches up and forward; other arm balances
    p.shoulders[1].rotation.set(-0.55, 0, 0.45 + 1.95 * e);
    p.elbows[1].rotation.set(0, 0, 0.85 - 0.75 * e);
    p.shoulders[0].rotation.set(-1.15, 0, 0.35 + 0.25 * e);
    p.elbows[0].rotation.set(0, 0, 0.9);
    p.torsoPivot.rotation.set(0, 0.12 * e, -0.06 + 0.12 * e);
    p.head.rotation.set(0, -0.10 * e, 0.02);
    return;
  }
  if (gk === 'gk_block') {
    const e = smoothstep(0, 0.09, t) * (1 - smoothstep(GK_BLOCK_DUR - 0.16, GK_BLOCK_DUR, t));
    const dive = p.gkDive || 0;
    // star shape: both arms stretched wide to block the shot
    p.shoulders[0].rotation.set(-1.15 - 1.05 * e, 0, 0.30);
    p.shoulders[1].rotation.set(1.15 + 1.05 * e, 0, 0.30);
    p.elbows[0].rotation.set(0, 0, 0.18);
    p.elbows[1].rotation.set(0, 0, 0.18);
    p.torsoPivot.rotation.set(-dive * 0.60 * e, 0, -0.06 - 0.24 * e);
    p.head.rotation.set(0, -dive * 0.20 * e, -0.10 * e);
    p.hips[0].rotation.z = 0.25 * e;
    p.hips[1].rotation.z = 0.25 * e;
    p.knees[0].rotation.z = -0.45 * e;
    p.knees[1].rotation.z = -0.45 * e;
    p.root.position.y = p.airY + Math.max(0.02, (p._groundOffset || 0.035) - 0.08 * e);
    return;
  }
}

// Drive keeper custom states through the normal player physics and idle/run
// animation, then apply the keeper pose on top. Keepers always face the pitch.
const basePlayerUpdate = Player.prototype.update;
Player.prototype.update = function (dt) {
  if (!this.isKeeper) return basePlayerUpdate.call(this, dt);
  const gk = this.state;
  if (!gk || gk === 'idle' || gk === 'run' || !gk.startsWith('gk_')) {
    return basePlayerUpdate.call(this, dt);
  }
  this.gkCooldown = Math.max(0, (this.gkCooldown || 0) - dt);
  const savedMove = this.moveActive;
  this.state = gk === 'gk_ready' ? (this.moveActive ? 'run' : 'idle') : 'idle';
  if (gk !== 'gk_ready') this.moveActive = false;
  basePlayerUpdate.call(this, dt);
  if (gk !== 'gk_ready') this.moveActive = savedMove;
  this.state = gk;
  this.facing = this.team === 0 ? 0 : Math.PI;
  applyKeeperPose(this, gk);
  this.syncRoot();
  this.refreshMarkers();
};

// ------------------------------------------------------------------ keeper AI
function keeperTeamInfo(k) {
  const attack = k.team === 0 ? 1 : -1;
  return { attack, ownGoalX: -attack * FIELD.HALF_X };
}

// Kick the ball out: find an open team mate upfield and strike the ball with
// the normal kick swing so the foot must reach it.
function kickOut(game, k) {
  const b = game.ball;
  const { attack } = keeperTeamInfo(k);
  const teamList = k.team === 0 ? game.home : game.away;
  const oppList = k.team === 0 ? game.away : game.home;
  let mate = null, best = -1e9;
  for (const m of teamList) {
    if (m === k || m.isKeeper) continue;
    const dx = m.pos.x - k.pos.x, dz = m.pos.y - k.pos.y;
    const dist = Math.hypot(dx, dz);
    if (dist < 9 || dist > 46) continue;
    const fwd = dx * attack;
    if (fwd < -1) continue;
    let oppD = 99;
    for (const o of oppList) {
      if (o.isKeeper) continue;
      const od = Math.hypot(o.pos.x - m.pos.x, o.pos.y - m.pos.y);
      if (od < oppD) oppD = od;
    }
    const score = fwd * 0.28 + Math.min(oppD, 9) * 0.65 - Math.abs(dz) * 0.04;
    if (score > best) { best = score; mate = m; }
  }
  let ax, az;
  if (mate) {
    ax = mate.pos.x + mate.vel.x * 0.28 - k.pos.x;
    az = mate.pos.y + mate.vel.y * 0.28 - k.pos.y;
  } else {
    ax = attack; az = (Math.random() - 0.5) * 0.8;
  }
  const l = Math.hypot(ax, az) || 1; ax /= l; az /= l;
  if (ax * attack < 0.25) {
    ax = attack * 0.7; az = (az >= 0 ? 1 : -1) * 0.7;
    const ll = Math.hypot(ax, az) || 1; ax /= ll; az /= ll;
  }
  if (b.heldBy === k) b.heldBy = null;
  // place the ball at the kicking foot
  b.pos.set(
    clamp(k.pos.x + ax * 0.58, -FIELD.BALL_WALL_X + 0.6, FIELD.BALL_WALL_X - 0.6),
    FIELD.BALL_R,
    clamp(k.pos.y + az * 0.58, -FIELD.BALL_WALL_Z + 0.6, FIELD.BALL_WALL_Z - 0.6),
  );
  b.vel.set(0, 0, 0); b.omega.set(0, 0, 0); b.kickLock = 0;
  b.lastToucher = k; b.lastTouchTeam = k.team; b.lastKicker = k;
  b.syncMesh();
  k.state = 'idle'; k.stateTime = 0;
  k.kickCooldown = 0; k.kickHit = false;
  k.kickPassTo = mate ? mate.name : null;
  const pd = mate ? Math.hypot(mate.pos.x - k.pos.x, mate.pos.y - k.pos.y) : 30;
  const power = pd < 22 ? 0.56 : 0.72;
  const started = k.startKick(ax, az, power, 2.5, 'clear');
  if (!started) { k.state = 'gk_ready'; }
  k.gkCooldown = 0.6;
  game.onAIAction?.(k, 'clear');
}

function keeperThink(game, k) {
  const b = game.ball;
  if (!b || b.heldBy) return;
  const { attack, ownGoalX } = keeperTeamInfo(k);
  const bx = b.pos.x, bz = b.pos.z, by = b.pos.y;
  const vx = b.vel.x, vz = b.vel.z;
  const speed = b.vel.length();
  const gxLine = ownGoalX + attack * 1.15;
  const distBall = Math.hypot(bx - k.pos.x, bz - k.pos.y);
  const dxGoal = Math.abs(bx - ownGoalX);
  const movingToGoal = vx * attack < -2.0;

  let tx = gxLine;
  let tz = clamp(bz * (dxGoal < 18 ? 0.55 : 0.34), -4.8, 4.8);
  let spd = 5.9;

  // Shot toward goal: move to where the ball will cross the keeper line.
  if (movingToGoal) {
    const tLine = (gxLine - bx) / vx;
    if (tLine > -0.05 && tLine < 1.4) {
      const zAt = bz + vz * tLine;
      if (Math.abs(zAt) < FIELD.GOAL_HALF_Z + 4.2) {
        tx = gxLine + attack * Math.min(0.55, Math.max(0, tLine) * 0.8);
        tz = clamp(zAt, -FIELD.GOAL_HALF_Z - 0.9, FIELD.GOAL_HALF_Z + 0.9);
        spd = 8.4;
      }
    }
  }

  // Claim a loose ball in the penalty area when the keeper can get there first.
  const inBox = dxGoal < FIELD.PENALTY_DEPTH && Math.abs(bz) < FIELD.PENALTY_HALF_Z;
  if (!movingToGoal && inBox && by < 1.7 && distBall < 7.5) {
    const oppList = k.team === 0 ? game.away : game.home;
    let oppD = 1e9;
    for (const o of oppList) {
      if (o.isKeeper) continue;
      const d = Math.hypot(o.pos.x - bx, o.pos.y - bz);
      if (d < oppD) oppD = d;
    }
    const loose = !b.lastKicker || b.lastTouchTeam === k.team || Math.hypot(vx, vz) > 2.0;
    if (loose && distBall <= oppD + 0.5) {
      const lead = clamp(distBall / 7.2, 0, 0.35);
      tx = clamp(bx + vx * lead, ownGoalX + attack * 0.55, ownGoalX + attack * 10.5);
      tz = clamp(bz + vz * lead, -FIELD.PENALTY_HALF_Z + 1, FIELD.PENALTY_HALF_Z - 1);
      spd = 7.0;
    }
  }

  const mx = tx - k.pos.x, mz = tz - k.pos.y;
  const md = Math.hypot(mx, mz);
  if (md > 0.16) k.setMove(mx, mz, spd); else k.setMove(0, 0, 0);

  if ((k.gkCooldown || 0) > 0) return;
  const towardsGoal = vx * attack < -1.2;
  // Ball at the keeper's feet: kick it out straight away.
  if (distBall < 1.1 && by < 0.7 && speed < 6.0) {
    kickOut(game, k);
    return;
  }
  // Catch: a ball that reaches the arms and is not a rocket shot.
  if (distBall < 1.55 && by < 2.05 && speed < 14.5) {
    k.startGkCatch(by > 1.15);
    return;
  }
  // Punch: a high ball or cross near the keeper.
  if (distBall < 2.1 && by > 1.25 && by < 3.0) {
    k.startGkPunch();
    return;
  }
  // Block / dive: a fast shot that is coming at the goal.
  if (distBall < 2.2 && by < 2.5 && speed > 12.5 && towardsGoal) {
    k.startGkBlock(Math.sign(bz - k.pos.y) || (Math.random() < 0.5 ? -1 : 1));
    return;
  }
}

function processKeeperAction(game, k) {
  const b = game.ball;
  const { attack } = keeperTeamInfo(k);
  const t = k.stateTime;

  if (k.state === 'gk_catch') {
    if (!k.gkActionDone && t >= 0.06 && t <= GK_CATCH_DUR - 0.08) {
      const d = Math.hypot(b.pos.x - k.pos.x, b.pos.z - k.pos.y);
      if (d < 1.75 && b.pos.y < 2.6 && !b.heldBy) {
        k.gkActionDone = true;
        b.heldBy = k;
        b.vel.set(0, 0, 0); b.omega.set(0, 0, 0);
        b.kickLock = 1;
        b.lastToucher = k; b.lastTouchTeam = k.team;
        b.pos.set(k.pos.x + Math.cos(k.facing) * 0.52, 0.92 + k.airY, k.pos.y + Math.sin(k.facing) * 0.52);
        b.syncMesh();
        game.particles?.emitDust(b.pos.x, 0.3, b.pos.z, 4, attack, 0, 0.4, [0.7, 0.75, 0.8]);
        k.gkCooldown = 0.25;
      }
    }
    if (b.heldBy === k && t >= GK_HOLD_BEFORE_KICK) {
      kickOut(game, k);
    } else if (t >= GK_CATCH_DUR) {
      k.state = 'gk_ready'; k.stateTime = 0; k.gkCooldown = 0.3;
    }
    return;
  }

  if (k.state === 'gk_punch') {
    if (!k.gkActionDone && t >= 0.08 && t <= GK_PUNCH_DUR - 0.08) {
      const d = Math.hypot(b.pos.x - k.pos.x, b.pos.z - k.pos.y);
      if (d < 2.0 && b.pos.y > 0.55 && b.pos.y < 3.1) {
        k.gkActionDone = true;
        let ax = attack * 0.82;
        let az = (b.pos.z >= 0 ? 1 : -1) * 0.55 + (Math.random() - 0.5) * 0.15;
        if (ax * attack < 0.2) ax = attack * 0.5;
        const l = Math.hypot(ax, az) || 1; ax /= l; az /= l;
        const sp = 13.5 + Math.random() * 2.5;
        b.vel.set(ax * sp + b.vel.x * 0.1, 4.0, az * sp + b.vel.z * 0.1);
        b.omega.set(az * 4, 0, -ax * 4);
        b.kickLock = 0.34;
        b.lastKicker = k; b.lastToucher = k; b.lastTouchTeam = k.team;
        game.particles?.emitDust(b.pos.x, b.pos.y, b.pos.z, 5, ax, az, 0.6, [0.75, 0.8, 0.85]);
        game.shake = Math.max(game.shake || 0, 0.07);
        k.gkCooldown = 0.35;
      }
    }
    if (t >= GK_PUNCH_DUR) { k.state = 'gk_ready'; k.stateTime = 0; k.gkCooldown = 0.3; }
    return;
  }

  if (k.state === 'gk_block') {
    if (!k.gkActionDone && t >= 0.02 && t <= GK_BLOCK_DUR - 0.08) {
      const d = Math.hypot(b.pos.x - k.pos.x, b.pos.z - k.pos.y);
      if (d < 2.05 && b.pos.y < 2.7 && !b.heldBy) {
        k.gkActionDone = true;
        // parry: push the ball upfield and away from the goal mouth
        const side = (b.pos.z >= 0 ? 1 : -1) * (1 - Math.min(1, Math.abs(b.pos.z) / FIELD.GOAL_HALF_Z)) * 0.75;
        let ax = attack * 0.72;
        let az = side + (Math.random() - 0.5) * 0.25;
        if (Math.abs(az) < 0.2) az = 0.35 * (Math.random() < 0.5 ? -1 : 1);
        const l = Math.hypot(ax, az) || 1; ax /= l; az /= l;
        const sp = 9.0 + Math.random() * 3.5;
        b.vel.set(ax * sp + b.vel.x * 0.15, Math.max(1.4, Math.abs(b.vel.y) * 0.25 + 1.2), az * sp + b.vel.z * 0.15);
        b.kickLock = 0.34;
        b.lastKicker = k; b.lastToucher = k; b.lastTouchTeam = k.team;
        game.particles?.emitDust(b.pos.x, b.pos.y, b.pos.z, 5, ax, az, 0.55, [0.7, 0.75, 0.8]);
        game.shake = Math.max(game.shake || 0, 0.08);
        k.gkCooldown = 0.4;
      }
    }
    if (t >= GK_BLOCK_DUR) { k.state = 'gk_ready'; k.stateTime = 0; k.gkCooldown = 0.35; }
  }
}

function runKeepers(game) {
  const ball = game.ball;
  if (!ball) return;
  if (game.phase !== 'play') {
    for (const p of game.all) {
      if (!p.isKeeper) continue;
      if (p.state === 'idle' || p.state === 'run') { p.state = 'gk_ready'; p.stateTime = 0; }
      p.gkCooldown = 0;
    }
    if (ball.heldBy) ball.heldBy = null;
    return;
  }
  for (const k of game.all) {
    if (!k.isKeeper) continue;
    if (k.state === 'idle' || k.state === 'run') { k.state = 'gk_ready'; k.stateTime = 0; }
    if (k.state === 'gk_ready') keeperThink(game, k);
    else if (k.state.startsWith('gk_')) processKeeperAction(game, k);
  }
  // Keep a caught ball in the keeper's hands.
  if (ball.heldBy) {
    const k = ball.heldBy;
    if (k.state === 'gk_catch') {
      ball.pos.set(
        k.pos.x + Math.cos(k.facing) * 0.52,
        0.92 + k.airY,
        k.pos.y + Math.sin(k.facing) * 0.52,
      );
      ball.vel.set(0, 0, 0);
      ball.kickLock = 1;
      ball.syncMesh();
    } else {
      ball.heldBy = null;
    }
  }
}

// Start every keeper in the trained ready state and clear any held ball when a
// new match, kickoff or menu formation is placed.
const basePlaceFormation = Game.prototype._placeFormation;
Game.prototype._placeFormation = function () {
  basePlaceFormation.call(this);
  if (this.ball) this.ball.heldBy = null;
  for (const p of this.all) {
    if (!p.isKeeper) continue;
    p.state = 'gk_ready';
    p.stateTime = 0;
    p.vel.set(0, 0);
    p.gkCooldown = 0;
    p.gkActionDone = false;
  }
};

// Run keeper logic after the normal match step (imported after switch-player,
// so this also wraps its step logic).
const baseStep = Game.prototype.step;
Game.prototype.step = function (dt) {
  const res = baseStep.call(this, dt);
  runKeepers(this);
  return res;
};
