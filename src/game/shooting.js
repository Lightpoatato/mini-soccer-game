// Running-shot fix. When the user shoots while running, the dribble ball sits a
// little ahead and to the side of the feet. The kick swing travels along the aim
// line, so the ball used to roll on before the foot arrived. During the short
// wind-up, guide the ball into the striking spot in front of the kicking foot
// and keep the stride speed at least the ball speed, so the swing meets it.
import { FIELD } from './constants.js';
import { Game } from './game.js';

const GUIDE_TIME = 0.23; // keep the ball on the strike spot through the contact window (0.14-0.27 s)

function guideRunningShot(game, dt) {
  const u = game.user, b = game.ball;
  if (!u || !b || game.phase !== 'play') return;
  if (u.state !== 'kick' || u.kickKind === 'pass' || u.kickHit) return;
  const t = u.stateTime;
  if (t > GUIDE_TIME) return;
  const dx = b.pos.x - u.pos.x, dz = b.pos.z - u.pos.y;
  const d = Math.hypot(dx, dz);
  if (b.heldBy || b.pos.y > 0.85 || b.kickLock > 0.05 || d > 2.15) return;
  const kx = u.kickAim.x, kz = u.kickAim.y;

  // Move the ball onto the strike line in front of the player. The pull is firm
  // so a late change of aim still brings the ball into the swing.
  const lead = 0.62 + Math.min(0.18, u.speed * 0.02);
  const tx = u.pos.x + kx * lead;
  const tz = u.pos.y + kz * lead;
  const k = 1 - Math.exp(-55 * dt);
  b.pos.x += (tx - b.pos.x) * k;
  b.pos.z += (tz - b.pos.z) * k;

  // Match the runner's speed, plus a light push, so the ball waits for the swing.
  const wantVx = u.vel.x * 0.9 + kx * 0.35;
  const wantVz = u.vel.y * 0.9 + kz * 0.35;
  const kv = 1 - Math.exp(-40 * dt);
  b.vel.x += (wantVx - b.vel.x) * kv;
  b.vel.z += (wantVz - b.vel.z) * kv;
  if (b.pos.y <= FIELD.BALL_R + 0.04) { b.pos.y = FIELD.BALL_R; b.vel.y = 0; }
  b.omega.x = b.vel.z / FIELD.BALL_R;
  b.omega.z = -b.vel.x / FIELD.BALL_R;
  b.syncMesh();

  // Never slow the stride below the ball speed, even at full sprint.
  if (u._shotKick) {
    const fwd = Math.max(0, u.vel.x * kx + u.vel.y * kz);
    const ballAlong = Math.max(0, b.vel.x * kx + b.vel.z * kz);
    const need = Math.min(11.4, Math.max(1.75, fwd + 0.9, ballAlong + 1.0));
    if (u.kickMoveSpeed < need) u.kickMoveSpeed = need;
    u.facing = Math.atan2(kz, kx);
  }
}

const baseStep = Game.prototype.step;
Game.prototype.step = function (dt) {
  const wasKick = !!(this.user && this.user.state === 'kick');
  const res = baseStep.call(this, dt);
  const u = this.user;
  if (u) {
    if (u.state === 'kick' && !wasKick) u._shotKick = true;
    if (u.state !== 'kick') u._shotKick = false;
    if (u._shotKick) guideRunningShot(this, dt);
  }
  return res;
};
