// Ball control and onside rule. Fast passes are trapped into a controlled first
// touch instead of bouncing off the player. A pass received in an offside
// position is called back with a free kick. High balls near the player can be
// headed or volleyed when the shoot button is released.
import { FIELD, TEAMS } from './constants.js';
import { Game } from './game.js';
import { clamp } from '../core/textures.js';

// Offside line for a team: the second-last opponent (keeper is usually the last)
// or the ball, whichever is further forward, plus a small tolerance.
export function offsideLineX(game, team) {
  const attack = TEAMS[team].attackDir;
  const opp = team === 0 ? game.away : game.home;
  const b = game.ball;
  // opponent positions in the attacking direction
  const xs = opp.filter((o) => !o.isKeeper && !o.sentOff).map((o) => o.pos.x * attack).sort((a, b2) => b2 - a);
  // second-last defender includes the keeper as the last man
  const allOpp = opp.filter((o) => !o.sentOff).map((o) => o.pos.x * attack).sort((a, b2) => b2 - a);
  const secondLast = allOpp.length >= 2 ? allOpp[1] : (xs[0] ?? -FIELD.HALF_X * attack * 0);
  const ballLine = b.pos.x * attack;
  const halfway = 0;
  const line = Math.max(secondLast, ballLine, halfway);
  return line * attack; // world X
}

export function isOffside(game, team, player) {
  if (!player || player.isKeeper || player.sentOff) return false;
  const attack = TEAMS[team].attackDir;
  const line = offsideLineX(game, team) * attack;
  const px = player.pos.x * attack;
  // must be in the opponent half and clearly beyond the line
  return px > 0.6 && px > line + 0.45;
}

// Mark the intended receiver as offside at the moment a pass is played.
const baseApplyKick = Game.prototype._applyKickContact;
Game.prototype._applyKickContact = function (p, hit, isHeader) {
  const res = baseApplyKick.call(this, p, hit, isHeader);
  const isPass = !isHeader && p.kickKind === 'pass';
  if ((!this.modeId || this.modeId === 'match') && isPass && p.kickPassTo) {
    const list = p.team === 0 ? this.home : this.away;
    const target = list.find((q) => q.name === p.kickPassTo);
    if (target && isOffside(this, p.team, target)) {
      this._offside = { team: p.team, player: target, passer: p, t: 0 };
    } else if (this._offside && this._offside.team === p.team) {
      this._offside = null;
    }
  }
  return res;
};

function stepOffside(game, dt) {
  if (game.modeId && game.modeId !== 'match') { game._offside = null; return; }
  const o = game._offside;
  if (!o) return;
  if (game.phase !== 'play' || game.setPiece) { game._offside = null; return; }
  o.t += dt;
  if (o.t > 3.2 || !o.player || o.player.sentOff) { game._offside = null; return; }
  const b = game.ball;
  // an opponent or a team mate other than the flagged receiver touched the ball
  const toucher = b.lastToucher;
  if (toucher && toucher !== o.passer && toucher !== o.player) {
    const flaggedBefore = b.lastTouchTeam === o.team;
    if (toucher.team !== o.team || !flaggedBefore) { game._offside = null; return; }
  }
  if (b.lastTouchTeam !== o.team && b.lastTouchTeam !== -1) { game._offside = null; return; }
  const d = Math.hypot(b.pos.x - o.player.pos.x, b.pos.z - o.player.pos.y);
  if (d < 1.18 && b.pos.y < 1.25) {
    // flagged receiver plays the ball
    const x = o.player.pos.x, z = o.player.pos.y;
    game._offside = null;
    if (game._awardFreeKick) game._awardFreeKick(1 - o.team, x, z, 'OFFSIDE');
  }
}

// First touch: trap a fast ball into a short push in the run direction.
function stepFirstTouch(game, dt) {
  game._firstTouchCd = Math.max(0, (game._firstTouchCd || 0) - dt);
  const u = game.user, b = game.ball;
  if (!u || !b || game.phase !== 'play' || game.setPiece || game._firstTouchCd > 0) return;
  if (u.sentOff || (u.state !== 'idle' && u.state !== 'run')) return;
  if (b.pos.y > 0.6 || b.kickLock > 0.02 || b.heldBy) return;
  const d = Math.hypot(b.pos.x - u.pos.x, b.pos.z - u.pos.y);
  if (d > 1.25) return;
  const speed = Math.hypot(b.vel.x, b.vel.z);
  // only fast incoming balls: slow dribbles stay under normal control
  const toward = (u.pos.x - b.pos.x) * b.vel.x + (u.pos.y - b.pos.z) * b.vel.z;
  if (speed < 4.2 || toward < speed * 0.25) return;
  const mx = game.input.moveX, my = game.input.moveY;
  const mag = Math.hypot(mx, my);
  let dx, dz;
  if (mag > 0.25) { dx = my / mag; dz = mx / mag; }
  else { dx = Math.cos(u.facing); dz = Math.sin(u.facing); }
  // Cushion the ball: kill the pace and nudge it into a playable pocket ahead.
  const wanted = Math.min(5.2, 2.2 + speed * 0.16);
  const nx = dx * 0.72 + u.vel.x * 0.14, nz = dz * 0.72 + u.vel.y * 0.14;
  const nl = Math.hypot(nx, nz) || 1;
  b.vel.x = (nx / nl) * wanted;
  b.vel.z = (nz / nl) * wanted;
  if (b.pos.y <= FIELD.BALL_R + 0.04) { b.pos.y = FIELD.BALL_R; b.vel.y = 0; }
  b.kickLock = 0;
  b.lastToucher = u; b.lastTouchTeam = u.team;
  u.dribbleHold = 0.34;
  u.touchCooldown = 0.12;
  game._firstTouchCd = 0.22;
  if (game.particles) {
    game.particles.emitDust(b.pos.x, 0.08, b.pos.z, 3, dx, dz, 0.35, [0.7, 0.72, 0.75]);
  }
}

// Header / volley when the ball arrives in the air near the user and the shoot
// button is released. Lower chest-height balls are volleyed; higher balls are
// headed with a jump.
Game.prototype._tryAerialShot = function (power = 0.8) {
  const u = this.user, b = this.ball;
  if (!u || !b || this.phase !== 'play' || this.setPiece) return false;
  const d = Math.hypot(b.pos.x - u.pos.x, b.pos.z - u.pos.y);
  if (d > 1.75 || b.pos.y < 0.55) return false;
  const aim = this._userAim ? this._userAim() : { x: Math.cos(u.facing), z: Math.sin(u.facing) };
  if (b.pos.y <= 1.45) {
    // volley: strike the ball in the air with the laces
    if (!u.canKick) return false;
    u.kickAim.set(aim.x, aim.z);
    u.facing = Math.atan2(aim.z, aim.x);
    u.kickCooldown = Math.max(u.kickCooldown || 0, 0.28);
    u.kickKind = 'kick';
    u.kickPassTo = null;
    u.ai.headerPower = clamp(0.62 + power * 0.34, 0.55, 1.0);
    this._applyKickContact(u, { px: b.pos.x, py: b.pos.y, pz: b.pos.z, nx: aim.x, ny: 0, nz: aim.z }, true);
    u.state = 'kick'; u.stateTime = 0.2; u.kickHit = true; u.kickPower = power;
    return true;
  }
  if (b.pos.y <= 2.75 && u.canJump) {
    u.kickAim.set(aim.x, aim.z);
    u.facing = Math.atan2(aim.z, aim.x);
    u.ai.headerAim = { x: aim.x, z: aim.z };
    u.ai.headerPower = clamp(0.6 + power * 0.36, 0.55, 1.0);
    return u.startJump();
  }
  return false;
};

// While a high ball is close to the user, treat it as playable so the context
// button stays SHOOT (not SLIDE) and a release can head or volley it.
const baseUserHasBallNow = Game.prototype.userHasBallNow;
Game.prototype.userHasBallNow = function () {
  if (baseUserHasBallNow.call(this)) return true;
  const u = this.user, b = this.ball;
  if (!u || !b || u.sentOff || this.phase !== 'play' || this.setPiece) return false;
  const d = Math.hypot(b.pos.x - u.pos.x, b.pos.z - u.pos.y);
  return d < 1.85 && b.pos.y > 0.55 && b.pos.y < 2.8 && b.kickLock <= 0.12;
};

const baseStep = Game.prototype.step;
Game.prototype.step = function (dt) {
  const res = baseStep.call(this, dt);
  if (this.phase === 'play') {
    stepOffside(this, dt);
    if (!this.setPiece) stepFirstTouch(this, dt);
  } else if (this.phase !== 'goal') {
    this._offside = null;
  }
  return res;
};

for (const method of ['startMatch', 'enterMenu']) {
  const base = Game.prototype[method];
  Game.prototype[method] = function (...args) {
    this._offside = null;
    this._firstTouchCd = 0;
    return base.apply(this, args);
  };
}

export { stepOffside };
