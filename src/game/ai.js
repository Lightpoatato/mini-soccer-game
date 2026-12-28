// Team AI for 3v3: goalkeepers hold their line and clear danger, outfield AI
// dribbles, shoots, passes, supports, chases, marks and occasionally slide-tackles
// or jumps for headers. All kicks still go through the contact-based kick state.
import { FIELD, TEAMS } from './constants.js';
import { clamp } from '../core/textures.js';

const _lead = { x: 0, z: 0 };

// Stride speed for a kick: the player steps through the ball even when it is
// rolling away along the aim line.
function kickLunge(ball, ax, az) {
  const along = ball.vel.x * ax + ball.vel.z * az;
  return 1.75 + clamp(along + 0.7, 0, 7.2);
}

function dist2(ax, az, bx, bz) { return Math.hypot(ax - bx, az - bz); }

function predictBall(ball, fromX, fromZ) {
  const d = dist2(ball.pos.x, ball.pos.z, fromX, fromZ);
  const lead = clamp(d / 11.5, 0.06, 0.42);
  _lead.x = ball.pos.x + ball.vel.x * lead;
  _lead.z = clamp(ball.pos.z + ball.vel.z * lead, -FIELD.GRASS_HALF_Z + 1, FIELD.GRASS_HALF_Z - 1);
  return _lead;
}

function setMoveTo(p, tx, tz, speed, stopDist = 0.28) {
  const dx = tx - p.pos.x, dz = tz - p.pos.y;
  const d = Math.hypot(dx, dz);
  if (d > stopDist) p.setMove(dx, dz, speed);
  else p.setMove(0, 0, 0);
}

export function updateAI(game, dt) {
  const { ball, home, away } = game;
  const all = [...home, ...away];
  const ballPos = ball.pos;
  const bx = ballPos.x, bz = ballPos.z, by = ballPos.y;
  const userP = home[0];
  const userBallD = userP ? Math.hypot(userP.pos.x - bx, userP.pos.y - bz) : 99;
  const userHasBall = !!userP && userBallD < 1.5 && by < 1.05;

  // nearest outfield player per team + overall owner
  let owner = null, ownerDist = 1e9;
  for (const p of all) {
    const d = Math.hypot(p.pos.x - bx, p.pos.y - bz);
    if (d < ownerDist) { ownerDist = d; owner = p; }
  }
  const ownerActive = owner && ownerDist < 1.32 && by < 1.3;
  const ownerTeam = ownerActive ? owner.team : -1;
  const nearestOut = {};
  for (const team of [0, 1]) {
    const list = team === 0 ? home : away;
    let best = null, bd = 1e9;
    for (const p of list) {
      if (p.isKeeper) continue;
      const d = Math.hypot(p.pos.x - bx, p.pos.y - bz);
      if (d < bd) { bd = d; best = p; }
    }
    nearestOut[team] = { p: best, d: bd };
  }

  for (const team of [0, 1]) {
    const list = team === 0 ? home : away;
    const info = TEAMS[team];
    const attack = info.attackDir;
    const ownGoalX = -attack * FIELD.HALF_X;
    const targetGoalX = attack * FIELD.HALF_X;
    for (const p of list) {
      if (p.isUser) continue;
      const ai = p.ai;
      ai.think -= dt;
      ai.cooldown = Math.max(0, ai.cooldown - dt);
      ai.passCooldown = Math.max(0, ai.passCooldown - dt);
      ai.tackleCooldown = Math.max(0, ai.tackleCooldown - dt);
      ai.kickCooldown = Math.max(0, ai.kickCooldown - dt);
      if (p.state !== 'idle' && p.state !== 'run') continue;

      const px = p.pos.x, pz = p.pos.y;
      const dBall = Math.hypot(bx - px, bz - pz);
      const pred = predictBall(ball, px, pz);
      const predX = pred.x, predZ = pred.z;

      // ---------------------------------------------------------- goalkeeper
      if (p.isKeeper) {
        const goalDx = bx - ownGoalX;
        const ballToGoal = Math.hypot(goalDx, bz);
        const gx = ownGoalX + attack * 1.25;
        let tx = gx;
        let tz = clamp(bz * 0.52, -2.3, 2.3);
        let speed = 5.5;
        let rushing = false;
        // rush out when the ball is loose / threatening and no defender is closer
        const nearestDef = nearestOut[team];
        const threat = ballToGoal < 7.5 && by < 1.2 && Math.abs(bx - ownGoalX) < 8.0;
        const everyoneElseD = nearestDef.p ? nearestDef.d : 99;
        if (threat && everyoneElseD > 1.7) {
          rushing = true;
          tx = clamp(predX, Math.min(ownGoalX + attack * 0.6, ownGoalX + attack * 6.2), Math.max(ownGoalX + attack * 0.6, ownGoalX + attack * 6.2));
          tz = clamp(predZ, -4.4, 4.4);
          speed = 5.9;
        }
        setMoveTo(p, tx, tz, speed, 0.12);
        // clear the ball with a contact kick when it is within reach
        if (dBall < 1.34 && by < 1.1 && ai.kickCooldown <= 0 && ai.think <= 0) {
          ai.think = 0.08;
          // do not kick the ball into our own net: clear it out toward the far half
          const aimX = attack * 1.0, aimZ = (bz > 0 ? -1 : 1) * (0.16 + Math.random() * 0.32);
          const aLen = Math.hypot(aimX, aimZ);
          const fwd = ((bx - px) * aimX + (bz - pz) * aimZ) / aLen;
          // only swing when the ball is in front of the clearing line and we are not flying past it
          const kx = aimX / aLen, kz = aimZ / aLen;
          const kAlong = ball.vel.x * kx + ball.vel.z * kz;
          const kLat = ball.vel.z * kx - ball.vel.x * kz;
          const canClear = dBall < 0.94 && kAlong > -6.0 && kAlong < 6.6 && Math.abs(kLat) < 3.0;
          if (canClear && fwd > 0.8 * dBall && p.speed < 6.4 && p.startKick(aimX, aimZ, 0.94, kickLunge(ball, kx, kz))) {
            ai.kickCooldown = 0.95; ai.intent = 'none';
            game.onAIAction?.(p, 'clear');
          }
        } else if (rushing && dBall < 1.0 && dBall > 0.5 && by > 0.8 && p.canJump && ai.kickCooldown <= 0) {
          p.ai.headerAim = { x: attack, z: (bz > 0 ? -0.35 : 0.35) };
          if (p.startJump()) ai.kickCooldown = 0.8;
        }
        continue;
      }

      // ---------------------------------------------------------- outfield
      const isClosest = nearestOut[team].p === p;
      // Home AI stays off the ball while the user has it at their feet.
      const onBall = isClosest && dBall < 1.32 && by < 1.05 && !(team === 0 && userHasBall);
      const distGoal = Math.hypot(targetGoalX - px, 0 - pz);

      // think tick: choose intent
      if (ai.think <= 0) {
        ai.think = 0.11 + Math.random() * 0.10;
        if (onBall) {
          // pressure from opponents
          let pressure = 99;
          for (const o of (team === 0 ? away : home)) {
            if (o.isKeeper) continue;
            pressure = Math.min(pressure, Math.hypot(o.pos.x - px, o.pos.y - pz));
          }
          // --- shoot?
          let wantShoot = false;
          if (distGoal < 9.8) wantShoot = true;
          else if (distGoal < 16.0 && Math.abs(pz) < 7.5 && Math.random() < 0.42) wantShoot = true;
          else if (ai.forceShoot && distGoal < 19) wantShoot = true;
          // --- pass?
          let wantPass = false;
          let mate = null;
          if (!wantShoot && ai.passCooldown <= 0) {
            const mates = (team === 0 ? home : away).filter((m) => m !== p && !m.isKeeper);
            let bestScore = -1e9;
            for (const m of mates) {
              const md = Math.hypot(m.pos.x - px, m.pos.y - pz);
              if (md < 4.2 || md > 19) continue;
              const advance = (m.pos.x - px) * attack; // positive when the mate is closer to goal
              const open = Math.hypot(m.pos.x - bx, m.pos.y - bz);
              // home AI prefers feeding the user when they are ahead
              const userBonus = (team === 0 && m.isUser && advance > 0.5) ? 3.0 : 0;
              const score = advance * 0.8 + Math.min(md, 14) * 0.15 + userBonus - Math.max(0, open - 6) * 0.2;
              if (score > bestScore) { bestScore = score; mate = m; }
            }
            if (mate) {
              const advance = (mate.pos.x - px) * attack;
              const teamDribblePossible = advance > 0.6 && Math.abs(pz) < 10.5;
              const pPass = pressure < 2.3 ? 0.55 : (teamDribblePossible ? 0.12 : 0.28);
              if (Math.random() < pPass) wantPass = true;
            }
          }
          if (wantShoot) {
            ai.intent = 'shoot';
            // aim at the corner away from where the keeper is standing
            const gk = (team === 0 ? away : home).find((q) => q.isKeeper);
            const side = gk && gk.pos.y > 0.2 ? -1 : (gk && gk.pos.y < -0.2 ? 1 : (Math.random() < 0.5 ? 1 : -1));
            const aimZ = side * (1.25 + Math.random() * 0.95);
            ai.aimX = targetGoalX - px;
            ai.aimZ = aimZ - pz;
            const l = Math.hypot(ai.aimX, ai.aimZ) || 1;
            ai.aimX /= l; ai.aimZ /= l;
            ai.power = clamp(0.8 + distGoal * 0.012, 0.8, 0.985);
            ai.curl = (Math.random() - 0.5) * 1.8;
          } else if (wantPass && mate) {
            ai.intent = 'pass';
            const lead = clamp(Math.hypot(mate.pos.x - px, mate.pos.y - pz) / 20, 0.12, 0.5);
            const tx = clamp(mate.pos.x + mate.vel.x * lead, -FIELD.HALF_X + 1.5, FIELD.HALF_X - 1.5);
            const tz = clamp(mate.pos.y + mate.vel.y * lead, -FIELD.HALF_Z + 1.2, FIELD.HALF_Z - 1.2);
            ai.aimX = tx - px; ai.aimZ = tz - pz;
            const l = Math.hypot(ai.aimX, ai.aimZ) || 1;
            const md = l;
            ai.aimX /= l; ai.aimZ /= l;
            ai.power = clamp(0.32 + md * 0.018, 0.32, 0.58);
            ai.curl = 0;
            ai.passTarget = mate;
          } else {
            ai.intent = 'dribble';
          }
        } else {
          ai.intent = 'none';
        }
      }

      // execute an on-ball kick intent the moment the ball is in reach
      if (onBall && (ai.intent === 'shoot' || ai.intent === 'pass') && ai.kickCooldown <= 0) {
        const ax = ai.aimX, az = ai.aimZ;
        const forwardness = ((bx - px) * ax + (bz - pz) * az); // ball must sit roughly in the swing arc
        const aligned = forwardness > 0.9 * dBall;
        const sp0 = p.vel.length();
        const velAlongAim = sp0 > 0.05 ? (p.vel.x * ax + p.vel.y * az) / sp0 : 1;
        // Plant the foot or arrive moving in the striking direction; otherwise
        // a fast sideways chase would carry the boot past the ball.
        const settled = sp0 < 2.3 || velAlongAim > 0.85;
        const bAlong = ball.vel.x * ax + ball.vel.z * az;
        const bLat = ball.vel.z * ax - ball.vel.x * az; // sideways drift relative to the kick line
        // A ball flying in from the side or arriving too fast passes the boot
        // before the swing arrives; let it slow down or come back into reach.
        const catchable = bAlong < 6.6 && bAlong > -6.0 && (Math.abs(bLat) < 2.4 || dBall < 0.62);
        if (dBall < 0.94 && aligned && settled && catchable) {
          if (p.startKick(ax, az, ai.power, kickLunge(ball, ax, az))) {
            p.ai.curl = ai.curl || 0;
            ai.kickCooldown = ai.intent === 'shoot' ? 0.95 : 0.75;
            if (ai.intent === 'pass') ai.passCooldown = 1.35;
            game.onAIAction?.(p, ai.intent);
            ai.intent = 'none';
            continue;
          }
        }
        // Walk around to a spot behind the ball on the aim line, braking into it.
        const setupX = clamp(bx - ax * 0.64, -FIELD.PLAYER_WALL_X + 0.02, FIELD.PLAYER_WALL_X - 0.02);
        const setupZ = clamp(bz - az * 0.64, -FIELD.PLAYER_WALL_Z + 0.02, FIELD.PLAYER_WALL_Z - 0.02);
        const setupDx = setupX - px, setupDz = setupZ - pz;
        const setupDist = Math.hypot(setupDx, setupDz);
        if (setupDist > 0.17) {
          setMoveTo(p, setupX, setupZ, setupDist > 0.9 ? 5.2 : 2.2, 0.06);
        } else {
          p.setMove(0, 0, 0); // brake on the spot; next ticks will settle and swing
          if (settled && (!aligned || dBall > 1.18)) {
            // ball rolled away or is not in the arc: dribble and reconsider
            ai.intent = 'dribble';
            ai.think = Math.min(ai.think, 0.08);
          }
        }
        continue;
      }

      // --- movement / positioning
      if (onBall) {
        if (ai.intent === 'shoot' || ai.intent === 'pass') {
          // step onto the ball until the kick triggers
          if (dBall > 1.05) setMoveTo(p, bx, bz, 5.4, 0.1);
          else setMoveTo(p, px + (bx - px) * 0.2, pz + (bz - pz) * 0.2, 2.2, 0.0);
        } else {
          // dribble toward goal: carry the ball on the lane to goal. The shared
          // dribble touches keep it near the feet; go and collect it if it is
          // loose or has slipped behind.
          const laneZ = clamp(pz * 0.55, -4.2, 4.2);
          const gx2 = targetGoalX - attack * 1.4;
          const dx = gx2 - px, dz = laneZ - pz;
          const d = Math.hypot(dx, dz) || 1;
          const ddx = dx / d, ddz = dz / d;
          const ahead = (bx - px) * ddx + (bz - pz) * ddz;
          if (dBall > 1.02 || (ahead < 0.15 && dBall < 0.95)) {
            const stepX = clamp(bx - ddx * 0.10, -FIELD.PLAYER_WALL_X, FIELD.PLAYER_WALL_X);
            const stepZ = clamp(bz - ddz * 0.10, -FIELD.PLAYER_WALL_Z, FIELD.PLAYER_WALL_Z);
            setMoveTo(p, stepX, stepZ, 6.25, 0.04);
          } else {
            p.setMove(ddx, ddz, 6.05);
          }
          // wall escape: when the ball is near a board, turn and knock it back
          // toward the open pitch instead of nudging it along the boards
          const nearWallX = Math.abs(bx) > FIELD.BALL_WALL_X - 0.55;
          const nearWallZ = Math.abs(bz) > FIELD.BALL_WALL_Z - 0.55;
          if ((nearWallX || nearWallZ) && dBall < 0.96 && ai.kickCooldown <= 0) {
            let ex = targetGoalX - bx, ez = clamp(bz * 0.3, -3.0, 3.0) - bz;
            const el = Math.hypot(ex, ez) || 1;
            ex /= el; ez /= el;
            const fwd = (bx - px) * ex + (bz - pz) * ez;
            const wAlong = ball.vel.x * ex + ball.vel.z * ez;
            const wLat = ball.vel.z * ex - ball.vel.x * ez;
            if (fwd > 0.82 * dBall && wAlong > -4.0 && wAlong < 6.0 && Math.abs(wLat) < 2.6 && p.speed < 5.6 && p.startKick(ex, ez, 0.5, kickLunge(ball, ex, ez))) {
              ai.kickCooldown = 0.9; ai.intent = 'none';
              game.onAIAction?.(p, 'clear');
              continue;
            }
          }
          // emergency shot if we have dribbled right up to the keeper
          if (distGoal < 8.0 && ai.kickCooldown <= 0 && dBall < 0.94) {
            const side = (p.isUser ? 1 : (Math.random() < 0.5 ? -1 : 1));
            const gk = (team === 0 ? away : home).find((q) => q.isKeeper);
            const s2 = gk && gk.pos.y > 0.2 ? -1 : (gk && gk.pos.y < -0.2 ? 1 : side);
            const az = s2 * (1.2 + Math.random() * 0.9);
            const ax = targetGoalX - px, azm = az - pz;
            const l = Math.hypot(ax, azm) || 1;
            const fwd = ((bx - px) * ax + (bz - pz) * azm) / l;
            const eAlong = (ball.vel.x * ax + ball.vel.z * azm) / l;
            const eLat = (ball.vel.z * ax - ball.vel.x * azm) / l;
            if (fwd > 0.82 * dBall && eAlong > -6.0 && eAlong < 6.6 && Math.abs(eLat) < 2.4 && p.startKick(ax / l, azm / l, 0.9, kickLunge(ball, ax / l, azm / l))) {
              p.ai.curl = (Math.random() - 0.5) * 1.5;
              ai.kickCooldown = 0.9; ai.intent = 'none';
              game.onAIAction?.(p, 'shoot');
              continue;
            }
          }
        }
        continue;
      }

      const teamInPossession = ownerTeam === team || (team === 0 && userHasBall);
      if (teamInPossession) {
        // support / cover while a teammate is on the ball
        if (team === 0) {
          // home midfielder: make a forward passing option, then crash the far post
          const user = home[0];
          let tx, tz;
          if (bx * attack > 9) {
            tx = clamp(FIELD.HALF_X - 3.2, -FIELD.HALF_X + 4, FIELD.HALF_X - 2.2);
            tz = bz > 0 ? -3.4 : 3.4;
          } else {
            tx = clamp(bx + attack * 4.4, -14, 16.2);
            tz = clamp(bz + (bz > 0.5 ? -5.4 : 5.4) + (Math.abs(bz) < 0.5 ? 4.0 : 0), -10.5, 10.5);
            if (user && Math.abs(tz - user.pos.y) < 2.5) tz = user.pos.y > 0 ? tz - 3.0 : tz + 3.0;
          }
          tz = clamp(tz, -10.5, 10.5);
          setMoveTo(p, tx, tz, 5.9, 0.55);
        } else {
          // away defender: stay goal-side of the ball as a safety valve
          const tx = clamp(bx + 5.6, -4, FIELD.HALF_X - 4.2);
          const tz = clamp(bz * 0.45, -7.5, 7.5);
          setMoveTo(p, tx, tz, 5.7, 0.5);
        }
        continue;
      }

      // team is defending or the ball is loose
      const user = home[0];
      let shouldChase = isClosest;
      // home AI must not fight the user for the ball: only chase if clearly closer
      if (team === 0 && user) {
        const dUser = Math.hypot(user.pos.x - bx, user.pos.y - bz);
        shouldChase = dBall + 0.45 < dUser;
        if ((ownerActive && owner === user) || userHasBall) shouldChase = false;
      }

      if (shouldChase) {
        const ownerIsOpponent = ownerActive && owner.team !== team;
        // slide tackle decision
        if (ownerIsOpponent && ai.tackleCooldown <= 0 && p.canSlide && dBall > 0.65 && dBall < 1.95) {
          const dxT = bx - px, dzT = bz - pz;
          const l = Math.hypot(dxT, dzT) || 1;
          // only slide if the ball is ahead of us or level, not behind
          const dotF = (dxT / l) * Math.cos(p.facing) + (dzT / l) * Math.sin(p.facing);
          if (dotF > 0.1 || dBall < 1.2) {
            if (p.startSlide(dxT / l, dzT / l)) {
              ai.tackleCooldown = 4.2; ai.intent = 'none';
              game.onAIAction?.(p, 'slide');
              continue;
            }
          }
        }
        // jump for a header when the ball is in the air nearby
        if (by > 0.8 && by < 2.35 && dBall < 1.3 && p.canJump && ai.kickCooldown <= 0) {
          // only if the ball is not clearly rolling on the floor
          p.ai.headerAim = { x: attack, z: (bz > 0 ? -0.35 : 0.35) + (Math.random() - 0.5) * 0.2 };
          if (p.startJump()) { ai.kickCooldown = 0.85; continue; }
        }
        setMoveTo(p, predX, predZ, team === 0 ? 6.35 : 6.55, 0.06);
      } else {
        // hold a covering position between the ball and our own goal
        const goalSideX = bx - attack * 5.2;
        let tx = clamp(goalSideX, -FIELD.HALF_X + 3.5, FIELD.HALF_X - 3.5);
        let tz = clamp(bz * 0.52, -7.0, 7.0);
        if (team === 0) {
          // the home midfielder covers the centre and stays available for a pass
          tx = clamp(bx - attack * 5.6, -15.5, 8.5);
          tz = clamp(bz * 0.5 + (Math.abs(bz) < 2 ? 0 : (bz > 0 ? -2.2 : 2.2)), -8.5, 8.5);
        }
        setMoveTo(p, tx, tz, 5.8, 0.45);
      }
    }
  }
}
