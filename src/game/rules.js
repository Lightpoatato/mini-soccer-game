// Out-of-bounds rules and restarts. The pitch has no cage boards. When the ball
// fully crosses a touchline there is a throw-in. When it fully crosses a goal
// line outside the goal there is a corner or a goal kick. Each restart is taken
// by the nearest player: throw-ins use a two-handed throw, corners and goal
// kicks use the normal kick swing. Play resumes straight after the release.
import * as THREE from 'three';
import { FIELD, TEAMS } from './constants.js';
import { Game } from './game.js';
import { clamp } from '../core/textures.js';

const R = FIELD.BALL_R;
const SETUP_SPEED = 8.8;
const SETUP_TIMEOUT = 2.4;
const THROW_WINDUP = 0.24;
const THROW_SWING = 0.26;
const THROW_RELEASE = 0.07;
const KICK_CONTACT_T = 0.18;

function announceRestart(game, label) {
  if (game.events.onRestart) { game.events.onRestart(label); return; }
  const el = typeof document !== 'undefined' && document.querySelector('#phase-banner');
  if (!el) return;
  el.textContent = label;
  el.classList.add('show');
  clearTimeout(announceRestart.timer);
  announceRestart.timer = setTimeout(() => el.classList.remove('show'), 900);
}

function teamList(game, team) {
  return team === 0 ? game.home : game.away;
}

function nearestOutfield(game, team, x, z) {
  let best = null, bestD = 1e9;
  for (const p of teamList(game, team)) {
    if (p.isKeeper) continue;
    const d = Math.hypot(p.pos.x - x, p.pos.y - z);
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

// Pick an open team mate for a throw or a long restart. Prefer forward and open.
function pickRestartMate(game, team, taker, x, z) {
  const attack = TEAMS[team].attackDir;
  const mates = teamList(game, team);
  const opps = teamList(game, 1 - team);
  let best = null, bestScore = -1e9;
  for (const m of mates) {
    if (m === taker || m.isKeeper) continue;
    const dx = m.pos.x - x, dz = m.pos.y - z;
    const d = Math.hypot(dx, dz);
    if (d < 4 || d > 32) continue;
    let open = 99;
    for (const o of opps) {
      if (o.isKeeper) continue;
      const od = Math.hypot(o.pos.x - m.pos.x, o.pos.y - m.pos.y);
      if (od < open) open = od;
    }
    const infieldBonus = Math.abs(m.pos.y) < FIELD.HALF_Z - 1.0 ? 1.2 : -4.0;
    const score = dx * attack * 0.28 + Math.min(open, 8) * 0.55 - Math.abs(d - 12) * 0.08 + infieldBonus;
    if (score > bestScore) { bestScore = score; best = m; }
  }
  return best;
}

function throwTarget(game, sp) {
  const taker = sp.taker;
  let tx, tz;
  if (sp.target) {
    tx = sp.target.pos.x + sp.target.vel.x * 0.2;
    tz = sp.target.pos.y + sp.target.vel.y * 0.2;
  } else {
    const attack = TEAMS[sp.team].attackDir;
    tx = taker.pos.x + attack * 7;
    tz = -sp.side * 7;
  }
  return {
    x: clamp(tx, -FIELD.HALF_X + 1, FIELD.HALF_X - 1),
    z: clamp(tz, -FIELD.HALF_Z + 0.8, FIELD.HALF_Z - 0.8),
  };
}

function releaseThrow(game, sp) {
  const b = game.ball, taker = sp.taker;
  const fx = Math.cos(taker.facing), fz = Math.sin(taker.facing);
  b.pos.set(taker.pos.x + fx * 0.34, 1.98 + taker.airY, taker.pos.y + fz * 0.34);
  const tgt = throwTarget(game, sp);
  let dx = tgt.x - b.pos.x, dz = tgt.z - b.pos.z;
  const dist = Math.max(2.5, Math.min(Math.hypot(dx, dz), 30));
  if (Math.hypot(dx, dz) < 1e-3) { dx = fx; dz = fz; } else { dx /= Math.hypot(dx, dz); dz /= Math.hypot(dx, dz); }
  const horiz = clamp(6.4 + dist * 0.5, 8.0, 13.5);
  const flight = dist / horiz;
  const y0 = b.pos.y;
  const vy = clamp((0.75 - y0) / flight + 0.5 * FIELD.GRAVITY * flight, 1.0, 5.6);
  b.kick(
    new THREE.Vector3(dx * horiz, vy, dz * horiz),
    new THREE.Vector3(dz * 3.0, 0, -dx * 3.0),
  );
  b.kickLock = 0.16;
  b.lastKicker = taker;
  b.lastToucher = taker;
  b.lastTouchTeam = sp.team;
}

// Arms up and back for the wind-up, then swing forward together for the throw.
// e is -1 (arms back over the head) .. +1 (follow-through).
function applyThrowPose(p, e) {
  const back = Math.max(0, -e);
  const fwd = Math.max(0, e);
  const raise = 2.3 - 0.5 * fwd + 0.12 * back;
  p.shoulders[0].rotation.set(-raise, 0, -0.35 * back + 1.05 * fwd);
  p.shoulders[1].rotation.set(raise, 0, -0.35 * back + 1.05 * fwd);
  p.elbows[0].rotation.set(0, 0, 0.72 - 0.42 * fwd);
  p.elbows[1].rotation.set(0, 0, 0.72 - 0.42 * fwd);
  p.torsoPivot.rotation.set(0, 0, 0.12 * back - 0.24 * fwd);
  p.head.rotation.set(0, 0, -0.04 + 0.10 * fwd);
}

Game.prototype._startThrowIn = function (bx, bz) {
  const side = bz >= 0 ? 1 : -1;
  const last = this.ball.lastTouchTeam;
  const team = last === 0 ? 1 : 0;
  const sx = clamp(bx, -FIELD.HALF_X + 0.8, FIELD.HALF_X - 0.8);
  const ballZ = side * (FIELD.HALF_Z + 0.25);
  const taker = nearestOutfield(this, team, sx, side * (FIELD.HALF_Z + 0.7));
  if (!taker) return;
  this.ball.heldBy = null;
  this.ball.pos.set(sx, R, ballZ);
  this.ball.vel.set(0, 0, 0);
  this.ball.omega.set(0, 0, 0);
  this.ball.kickLock = 0;
  this.ball.syncMesh();
  const target = pickRestartMate(this, team, taker, sx, side * FIELD.HALF_Z);
  this.setPiece = {
    type: 'throw', team, label: 'THROW IN', side,
    spot: { x: sx, z: ballZ },
    takerTarget: { x: sx, z: side * (FIELD.HALF_Z + 0.72) },
    taker, target,
    aim: { x: 0, z: -side },
    phase: 'setup', t: 0, total: 0, released: false,
  };
  announceRestart(this, 'THROW IN');
};

Game.prototype._startCorner = function (side, zOut) {
  const team = side > 0 ? 0 : 1; // team attacking that goal line
  const signZ = zOut >= 0 ? 1 : -1;
  const cx = side * (FIELD.HALF_X - 0.35);
  const cz = signZ * (FIELD.HALF_Z - 0.35);
  const taker = nearestOutfield(this, team, cx, cz);
  if (!taker) return;
  this.ball.heldBy = null;
  this.ball.pos.set(cx, R, cz);
  this.ball.vel.set(0, 0, 0);
  this.ball.omega.set(0, 0, 0);
  this.ball.kickLock = 0;
  this.ball.syncMesh();
  let ax = side * (FIELD.HALF_X - 7.5) - cx;
  let az = -signZ * 2.6 - cz;
  const al = Math.hypot(ax, az) || 1;
  ax /= al; az /= al;
  this.setPiece = {
    type: 'corner', team, label: 'CORNER KICK', side: signZ,
    spot: { x: cx, z: cz },
    takerTarget: { x: clamp(cx - ax * 0.62, -FIELD.PLAYER_WALL_X, FIELD.PLAYER_WALL_X), z: clamp(cz - az * 0.62, -FIELD.PLAYER_WALL_Z, FIELD.PLAYER_WALL_Z) },
    taker, target: null,
    aim: { x: ax, z: az },
    phase: 'setup', t: 0, total: 0, released: false,
  };
  announceRestart(this, 'CORNER KICK');
};

Game.prototype._startGoalKick = function (side) {
  const team = side > 0 ? 1 : 0; // team defending that goal line
  const attack = TEAMS[team].attackDir;
  const gx = side * (FIELD.HALF_X - FIELD.GOAL_AREA_DEPTH + 0.5);
  const gz = 0;
  const keeper = teamList(this, team).find((p) => p.isKeeper);
  if (!keeper) return;
  keeper.state = 'idle'; keeper.stateTime = 0;
  keeper.gkActionDone = false; keeper.gkCooldown = 0;
  keeper.vel.set(0, 0, 0);
  this.ball.heldBy = null;
  this.ball.pos.set(gx, R, gz);
  this.ball.vel.set(0, 0, 0);
  this.ball.omega.set(0, 0, 0);
  this.ball.kickLock = 0;
  this.ball.syncMesh();
  const target = pickRestartMate(this, team, keeper, gx, gz);
  let ax, az;
  if (target) {
    ax = target.pos.x - gx; az = target.pos.y - gz;
  } else {
    ax = attack; az = (Math.random() - 0.5) * 0.5;
  }
  const al = Math.hypot(ax, az) || 1; ax /= al; az /= al;
  if (ax * attack < 0.35) {
    ax = attack * 0.85; az = (az >= 0 ? 1 : -1) * 0.4;
    const l = Math.hypot(ax, az) || 1; ax /= l; az /= l;
  }
  this.setPiece = {
    type: 'goalkick', team, label: 'GOAL KICK', side,
    spot: { x: gx, z: gz },
    takerTarget: { x: gx - ax * 0.62, z: gz - az * 0.62 },
    taker: keeper, target,
    aim: { x: ax, z: az },
    phase: 'setup', t: 0, total: 0, released: false,
  };
  announceRestart(this, 'GOAL KICK');
};

Game.prototype._checkOutOfBounds = function () {
  if (this.phase !== 'play' || this.setPiece || this._challenge) return;
  const b = this.ball;
  if (!b || b.heldBy) return;
  const overX = Math.abs(b.pos.x) - (FIELD.HALF_X + R);
  const overZ = Math.abs(b.pos.z) - (FIELD.HALF_Z + R);
  if (overX <= 0 && overZ <= 0) return;
  // A corner ball can pass both lines: use the line it crossed first (the deeper one).
  if (overX > 0 && (overZ <= 0 || overX >= overZ)) {
    const side = b.pos.x >= 0 ? 1 : -1;
    const teamAtEnd = side > 0 ? 0 : 1; // home attacks +X, away attacks -X
    const last = b.lastTouchTeam;
    if (last === teamAtEnd) this._startGoalKick(side);
    else this._startCorner(side, b.pos.z);
    return;
  }
  this._startThrowIn(b.pos.x, b.pos.z);
};

Game.prototype._stepSetPiece = function (dt) {
  const sp = this.setPiece;
  if (!sp) return;
  this.elapsed += dt;
  this.timeLeft -= dt;
  if (this.timeLeft <= 0) { this.timeLeft = 0; this.finishMatch(); return; }
  // Ignore buffered touch/keyboard actions while the ball is out of play.
  this.pending.kick = false; this.pending.pass = false; this.pending.slide = false; this.pending.jump = false;
  this.input.kickHeld = false;
  this.sprinting = false;
  sp.t += dt;
  sp.total += dt;
  const taker = sp.taker, ball = this.ball, aim = sp.aim;

  for (const p of this.all) {
    if (p === taker) continue;
    p.setMove(0, 0, 0);
    p.update(dt);
  }

  if (sp.phase === 'setup') {
    const dx = sp.takerTarget.x - taker.pos.x, dz = sp.takerTarget.z - taker.pos.y;
    const d = Math.hypot(dx, dz);
    if (d > 0.12) taker.setMove(dx / d, dz / d, SETUP_SPEED);
    else taker.setMove(0, 0, 0);
    taker.update(dt);
    ball.vel.set(0, 0, 0); ball.omega.set(0, 0, 0);
    if (sp.type === 'throw' && d < 0.8) {
      sp.phase = 'windup'; sp.t = 0;
      taker.setMove(0, 0, 0); taker.vel.set(0, 0, 0); taker.state = 'idle'; taker.stateTime = 0;
    } else if (sp.type !== 'throw' && d < 0.3) {
      sp.phase = 'windup'; sp.t = 0;
      taker.setMove(0, 0, 0); taker.vel.set(0, 0, 0); taker.state = 'idle'; taker.stateTime = 0;
    }
    // safety: never let a restart hang if the taker cannot reach the spot
    if (sp.t > SETUP_TIMEOUT) {
      taker.pos.x = sp.takerTarget.x; taker.pos.y = sp.takerTarget.z; taker.vel.set(0, 0, 0);
      taker.state = 'idle'; taker.stateTime = 0;
      sp.phase = 'windup'; sp.t = 0;
    }
    ball.syncMesh();
    return;
  }

  if (sp.type === 'throw') {
    taker.setMove(0, 0, 0);
    taker.facing = Math.atan2(-sp.side, 0); // face into the pitch
    taker.update(dt);
    taker.facing = Math.atan2(-sp.side, 0);
    taker.syncRoot();
    let e;
    if (sp.phase === 'windup') {
      const u = clamp(sp.t / THROW_WINDUP);
      e = -1 + 0.8 * u;
      if (sp.t >= THROW_WINDUP) { sp.phase = 'swing'; sp.t = 0; }
    } else if (sp.phase === 'swing') {
      const u = clamp(sp.t / THROW_SWING);
      e = -0.2 + 1.2 * (1 - (1 - u) * (1 - u));
      if (!sp.released && sp.t >= THROW_RELEASE) {
        releaseThrow(this, sp);
        sp.released = true;
      }
      if (sp.t >= THROW_SWING) { sp.phase = 'done'; sp.t = 0; }
    } else {
      e = 1;
      if (sp.t > 0.16) { this.setPiece = null; return; }
    }
    applyThrowPose(taker, e);
    if (!sp.released) {
      const fx = Math.cos(taker.facing), fz = Math.sin(taker.facing);
      ball.pos.set(taker.pos.x + fx * 0.16, 2.04 + taker.airY, taker.pos.y + fz * 0.16);
      ball.vel.set(0, 0, 0); ball.omega.set(0, 0, 0);
      ball.syncMesh();
    } else {
      ball.step(dt);
      this.drainBallEvents();
    }
    return;
  }

  // Corner kick and goal kick: place the ball, then swing the normal kick.
  if (sp.phase === 'windup') {
    taker.setMove(0, 0, 0); taker.vel.set(0, 0, 0); taker.moveActive = false;
    taker.facing = Math.atan2(aim.z, aim.x);
    taker.update(dt);
    if (sp.t >= 0.24) {
      sp.phase = 'kick'; sp.t = 0;
      taker.state = 'kick'; taker.stateTime = 0; taker.kickHit = true;
      taker.kickKind = 'clear';
      taker.kickPower = sp.type === 'corner' ? 0.64 : 0.8;
      taker.kickMoveSpeed = 2.4;
      taker.kickAim.set(aim.x, aim.z);
      taker.kickPassTo = sp.target ? sp.target.name : null;
      taker.kickCooldown = 0;
      taker.vel.set(0, 0, 0);
    }
    ball.step(dt);
    return;
  }

  if (sp.phase === 'kick') {
    taker.update(dt);
    if (!sp.released && (taker.stateTime >= KICK_CONTACT_T || taker.state !== 'kick')) {
      const b = this.ball;
      taker.kickHit = true;
      this._applyKickContact(taker, { px: b.pos.x, py: b.pos.y, pz: b.pos.z, nx: aim.x, ny: 0, nz: aim.z }, false);
      sp.released = true;
      // the ball is in play now: normal play takes over on the next step
      this.setPiece = null;
      ball.step(dt);
      this.drainBallEvents();
      return;
    }
    ball.step(dt);
    this.drainBallEvents();
    return;
  }

  if (sp.t > 0.3) this.setPiece = null;
};

const baseStep = Game.prototype.step;
Game.prototype.step = function (dt) {
  if (this.phase === 'play' && this.setPiece) {
    this._stepSetPiece(dt);
    return;
  }
  if (this.phase !== 'play' && this.setPiece) this.setPiece = null;
  const res = baseStep.call(this, dt);
  if (this.phase === 'play') this._checkOutOfBounds();
  return res;
};

// Clear any restart when a match, kickoff, goal or the menu resets play.
for (const method of ['startMatch', 'enterMenu', '_beginKickoff', 'finishMatch']) {
  const base = Game.prototype[method];
  Game.prototype[method] = function (...args) {
    this.setPiece = null;
    return base.apply(this, args);
  };
}
