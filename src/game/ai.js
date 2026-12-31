// Team AI for full 11v11 (4-3-3). Two jobs: play good football with the ball
// (progressive passing, runs into space, crosses, sensible shots) and defend as
// a team (press the ball, cover, mark runners, keep the 4-3-3 shape).
// Safety rules kept from before:
//  - an AI with the ball in its own third facing its own goal clears/passes upfield
//  - AI never aims a pass, clearance, shot, dribble touch or slide toward its own goal
//  - home AI never takes the ball from the user's feet
import { FIELD, TEAMS } from './constants.js';
import { clamp } from '../core/textures.js';
import {
  kickLunge, interceptPoint, nearestOppDist, setMoveTo, choosePassTarget,
  prepareClear, preparePass, prepareShoot, separateTarget, formationTarget, assignMarks,
} from './ai-utils.js';

const OWN_THIRD_DEPTH = FIELD.HALF_X * 2 / 3;

export function updateAI(game, dt) {
  const { ball, home, away } = game;
  const all = game.all || [...home, ...away];
  const bx = ball.pos.x, bz = ball.pos.z, by = ball.pos.y;
  const userP = game.user || home[0];
  const userBallD = userP ? Math.hypot(userP.pos.x - bx, userP.pos.y - bz) : 99;
  const userHasBall = !!userP && userBallD < 1.5 && by < 1.06;
  const userWantsBall = (game.callTimer || 0) > 0;

  // overall owner (nearest player when the ball is in control range)
  let owner = null, ownerDist = 1e9;
  for (const p of all) {
    const d = Math.hypot(p.pos.x - bx, p.pos.y - bz);
    if (d < ownerDist) { ownerDist = d; owner = p; }
  }
  const ownerActive = !!owner && ownerDist < 1.42 && by < 1.28 && ball.kickLock <= 0.03;
  const ownerTeam = ownerActive ? owner.team : -1;
  const hasBallTeam = ownerActive ? ownerTeam : (userHasBall ? 0 : -1);
  const ownerIsUser = ownerActive && owner === userP;

  const teamData = [];
  for (const team of [0, 1]) {
    const list = team === 0 ? home : away;
    const oppList = team === 0 ? away : home;
    const attack = TEAMS[team].attackDir;
    const ownGoalX = -attack * FIELD.HALF_X;
    const targetGoalX = attack * FIELD.HALF_X;
    const sorted = list
      .filter((p) => !p.isKeeper)
      .sort((a, b) => Math.hypot(a.pos.x - bx, a.pos.y - bz) - Math.hypot(b.pos.x - bx, b.pos.y - bz));
    const defending = hasBallTeam >= 0 && hasBallTeam !== team;
    // A pass in flight: the intended receiver goes to meet the ball.
    const lastKicker = ball.lastKicker;
    const passToName = lastKicker && lastKicker.kickKind === 'pass' ? lastKicker.kickPassTo : null;
    const receiver = !ownerActive && passToName && lastKicker.team === team
      ? list.find((q) => !q.isKeeper && q.name === passToName) || null : null;
    teamData.push({
      team, list, oppList, attack, ownGoalX, targetGoalX, sorted, defending, receiver,
      marks: defending ? assignMarks(list, oppList, ownerActive ? owner : null, ownGoalX) : null,
    });
  }

  for (const td of teamData) {
    const { team, list, oppList, attack, ownGoalX, targetGoalX, sorted, defending, marks, receiver } = td;
    const presser = sorted[0] || null;
    const cover = sorted[1] || null;
    const nearestOutD = presser ? Math.hypot(presser.pos.x - bx, presser.pos.y - bz) : 99;

    for (const p of list) {
      if (p.isUser) continue;
      const ai = p.ai;
      ai.think -= dt;
      ai.cooldown = Math.max(0, ai.cooldown - dt);
      ai.passCooldown = Math.max(0, ai.passCooldown - dt);
      ai.tackleCooldown = Math.max(0, ai.tackleCooldown - dt);
      ai.tackleThink = Math.max(0, (ai.tackleThink || 0) - dt);
      ai.kickCooldown = Math.max(0, ai.kickCooldown - dt);
      // A kick that missed the ball: retry soon instead of waiting out the cooldown.
      if (p.state === 'kick' && p.stateTime > 0.34 && !p.kickHit && ai.kickCooldown > 0.12) ai.kickCooldown = 0.12;
      if (p.state !== 'idle' && p.state !== 'run') continue;

      const px = p.pos.x, pz = p.pos.y;
      const dBall = Math.hypot(bx - px, bz - pz);

      // ---------------------------------------------------------- goalkeeper
      if (p.isKeeper) {
        const ballToGoal = Math.hypot(bx - ownGoalX, bz);
        const gx = ownGoalX + attack * 1.35;
        let tx = gx;
        let tz = clamp(bz * (ballToGoal < 22 ? 0.38 : 0.28), -FIELD.GOAL_HALF_Z - 0.5, FIELD.GOAL_HALF_Z + 0.5);
        let speed = 5.7;
        let rushing = false;
        const inPenaltyArea = Math.abs(bx - ownGoalX) < FIELD.PENALTY_DEPTH + 0.3 && Math.abs(bz) < FIELD.PENALTY_HALF_Z + 0.3;
        const threat = ballToGoal < 16 && by < 1.3 && inPenaltyArea;
        const canClaim = inPenaltyArea && by < 0.9 && ballToGoal < 14 && dBall + 0.4 < nearestOutD;
        if ((threat || canClaim) && nearestOutD > 1.6) {
          rushing = true;
          const ip = interceptPoint(ball, px, pz, 6.0);
          const minX = Math.min(ownGoalX + attack * 0.5, ownGoalX + attack * 9.5);
          const maxX = Math.max(ownGoalX + attack * 0.5, ownGoalX + attack * 9.5);
          tx = clamp(ip.x, minX, maxX);
          tz = clamp(ip.z, -9.0, 9.0);
          speed = 6.2;
        }
        setMoveTo(p, tx, tz, speed, 0.12);
        if (dBall < 1.36 && by < 1.12 && ai.kickCooldown <= 0 && ai.think <= 0) {
          ai.think = 0.10;
          // Choose a short pass to an open team mate, or a long clearance.
          const oppPressure = nearestOppDist(p, oppList);
          let mate = null;
          if (oppPressure > 3.4 && ai.passCooldown <= 0) {
            mate = choosePassTarget(p, team, list, oppList, px, pz, attack, false, userP);
          }
          if (mate && Math.random() < 0.72) {
            const md = Math.hypot(mate.pos.x - px, mate.pos.y - pz);
            let ax = mate.pos.x + mate.vel.x * 0.2 - px, az = mate.pos.y + mate.vel.y * 0.2 - pz;
            const l = Math.hypot(ax, az) || 1; ax /= l; az /= l;
            const fwd = (bx - px) * ax + (bz - pz) * az;
            const kAlong = ball.vel.x * ax + ball.vel.z * az;
            const kLat = ball.vel.z * ax - ball.vel.x * az;
            if (dBall < 1.04 && fwd > 0.75 * dBall && kAlong > -5.5 && kAlong < 7.0 && Math.abs(kLat) < 3.0 && p.speed < 6.5) {
              p.kickPassTo = mate.name;
              if (p.startKick(ax, az, clamp(0.30 + md * 0.011, 0.34, 0.58), kickLunge(ball, ax, az), 'pass')) {
                ai.kickCooldown = 1.0; ai.passCooldown = 1.4; ai.intent = 'none';
                game.onAIAction?.(p, 'pass');
                continue;
              }
            }
          }
          // Long clearance upfield, aimed toward a forward team mate when there is one.
          let aimX = attack, aimZ = (bz > 0 ? -1 : 1) * (0.14 + Math.random() * 0.28);
          const clearMate = choosePassTarget(p, team, list, oppList, px, pz, attack, false, userP);
          if (clearMate) {
            const dx = clearMate.pos.x - px, dz = clearMate.pos.y - pz;
            const l = Math.hypot(dx, dz) || 1;
            if ((dx / l) * attack > 0.2) { aimX = dx / l; aimZ = dz / l; }
          }
          const aLen = Math.hypot(aimX, aimZ) || 1;
          const kx = aimX / aLen, kz = aimZ / aLen;
          const fwd = (bx - px) * kx + (bz - pz) * kz;
          const kAlong = ball.vel.x * kx + ball.vel.z * kz;
          const kLat = ball.vel.z * kx - ball.vel.x * kz;
          const canClear = dBall < 1.0 && kAlong > -6.0 && kAlong < 7.0 && Math.abs(kLat) < 3.2;
          if (canClear && fwd > 0.8 * dBall && p.speed < 6.5) {
            p.kickPassTo = null;
            if (p.startKick(kx, kz, 0.95, kickLunge(ball, kx, kz), 'clear')) {
              ai.kickCooldown = 0.9; ai.intent = 'none';
              game.onAIAction?.(p, 'clear');
            }
          }
        } else if (rushing && dBall < 1.0 && dBall > 0.5 && by > 0.85 && p.canJump && ai.kickCooldown <= 0) {
          p.ai.headerAim = { x: attack, z: (bz > 0 ? -0.35 : 0.35) };
          if (p.startJump()) ai.kickCooldown = 0.8;
        }
        continue;
      }

      // ---------------------------------------------------------- outfield
      const isClosest = presser === p;
      const userBallGuard = team === 0 && userHasBall;
      const onBall = isClosest && dBall < 1.40 && by < 1.05 && !userBallGuard;
      const fromOwnGoal = (px - ownGoalX) * attack;
      const inOwnThird = fromOwnGoal < OWN_THIRD_DEPTH;
      const nearOwnGoal = fromOwnGoal < 28;
      const facingOwnGoal = Math.cos(p.facing) * attack < -0.15;
      const distGoal = Math.hypot(targetGoalX - px, 0 - pz);

      // A player who just won the ball decides quickly.
      if (onBall && (ai.intent === 'none' || ai.intent === 'dribble') && ai.think > 0.07) ai.think = 0.07;

      // pressure from the nearest opponent
      let pressure = 99, pressOpp = null;
      for (const o of oppList) {
        if (o.isKeeper) continue;
        const d = Math.hypot(o.pos.x - px, o.pos.y - pz);
        if (d < pressure) { pressure = d; pressOpp = o; }
      }

      // ---- safety-first decisions made every tick:
      // 1) any AI with the ball in its own third facing its own goal clears/passes forward
      // 2) under pressure near its own goal it clears upfield at once
      if (onBall && inOwnThird && facingOwnGoal) {
        if (ai.intent !== 'clear') {
          const mate = choosePassTarget(p, team, list, oppList, px, pz, attack, false, userP);
          prepareClear(p, attack, px, bz, pressOpp, mate);
          ai.passTarget = null;
        }
        ai.think = Math.min(ai.think, 0.05);
      } else if (onBall && nearOwnGoal && pressure < 3.0) {
        if (ai.intent !== 'clear') {
          const mate = choosePassTarget(p, team, list, oppList, px, pz, attack, false, userP);
          prepareClear(p, attack, px, bz, pressOpp, mate);
        }
        ai.think = Math.min(ai.think, 0.05);
      }

      // think tick: choose an intent
      if (ai.think <= 0) {
        ai.think = 0.12 + Math.random() * 0.10;
        if (onBall) {
          if (ai.intent === 'clear' && !(inOwnThird || nearOwnGoal)) ai.intent = 'none';
          if (ai.intent === 'clear' && nearOwnGoal && (facingOwnGoal || pressure < 3.0)) {
            // stay on the clearance
          } else if (ai.intent !== 'clear') {
            const central = Math.abs(pz);
            const angleOK = central < 5.0 + distGoal * 0.5;
            let wantShoot = false;
            if (distGoal < 11.5) wantShoot = angleOK || distGoal < 7;
            else if (distGoal < 19 && angleOK && Math.random() < 0.8) wantShoot = true;
            else if (distGoal < 27 && central < 10 && Math.random() < 0.42) wantShoot = true;
            else if (distGoal < 36 && central < 8 && Math.random() < 0.12) wantShoot = true;
            else if (ai.forceShoot && distGoal < 36) wantShoot = true;

            let mate = null, wantPass = false;
            if (!wantShoot && ai.passCooldown <= 0) {
              mate = choosePassTarget(p, team, list, oppList, px, pz, attack, userWantsBall, userP);
              if (mate) {
                const called = team === 0 && userWantsBall && mate.isUser;
                const inBox = (targetGoalX - px) * attack < 15 && central < 14;
                let pPass = 0.52;
                if (called) pPass = 1.0;
                else if (pressure < 3.2) pPass = 0.92;
                else if (inOwnThird) pPass = 0.80;
                else if (inBox && Math.abs(pz) > 10) pPass = 0.78; // cross from a wide area
                else if (mate.vel.x * attack > 1.2 && Math.hypot(mate.pos.x - px, mate.pos.y - pz) > 8) pPass = 0.74;
                if (called || Math.random() < pPass) wantPass = true;
              }
            }

            if (wantShoot) {
              prepareShoot(p, attack, targetGoalX, px, pz, distGoal, oppList);
            } else if (wantPass && mate) {
              preparePass(p, mate, px, pz, attack, oppList);
            } else if (mate && pressure < 1.8 && Math.random() < 0.7) {
              preparePass(p, mate, px, pz, attack, oppList);
            } else if (nearOwnGoal && pressure < 2.4) {
              prepareClear(p, attack, px, bz, pressOpp, mate);
            } else {
              ai.intent = 'dribble';
              ai.passTarget = null;
            }
          }
        } else if (!(ai.intent === 'clear' && dBall < 2.2 && nearOwnGoal)) {
          ai.intent = 'none';
          ai.passTarget = null;
        }
      }

      // ---- execute a kick intent (shoot / pass / clear) through the foot sweep
      const kicking = ai.intent === 'shoot' || ai.intent === 'pass' || ai.intent === 'clear';
      const canWork = kicking && ai.kickCooldown <= 0 && !userBallGuard && by < 1.15 && (
        onBall || dBall < 1.3 || (ai.intent === 'clear' && dBall < 2.2 && (inOwnThird || nearOwnGoal))
      );
      if (canWork) {
        const ax = ai.aimX, az = ai.aimZ;
        const forwardness = (bx - px) * ax + (bz - pz) * az;
        const aligned = forwardness > 0.84 * dBall;
        const sp0 = p.vel.length();
        const velAlongAim = sp0 > 0.05 ? (p.vel.x * ax + p.vel.y * az) / sp0 : 1;
        const settled = sp0 < 3.2 || velAlongAim > 0.76;
        const bAlong = ball.vel.x * ax + ball.vel.z * az;
        const bLat = ball.vel.z * ax - ball.vel.x * az;
        const catchable = bAlong < 7.2 && bAlong > -6.0 && (Math.abs(bLat) < 2.7 || dBall < 0.64);
        if (dBall < 0.94 && aligned && settled && catchable) {
          const mode = ai.intent === 'pass' ? 'pass' : ai.intent === 'shoot' ? 'shoot' : 'clear';
          p.kickPassTo = ai.intent === 'pass' && ai.passTarget ? ai.passTarget.name : null;
          if (p.startKick(ax, az, ai.power, kickLunge(ball, ax, az), mode)) {
            p.ai.curl = ai.curl || 0;
            ai.kickCooldown = mode === 'shoot' ? 0.95 : mode === 'clear' ? 0.8 : 0.7;
            if (mode === 'pass') { ai.passCooldown = 0.9; ai.passTarget = null; }
            ai.forceShoot = false;
            game.onAIAction?.(p, mode);
            ai.intent = 'none';
            ai.think = 0.09 + Math.random() * 0.08;
            continue;
          }
        }
        // Walk around to a spot behind the ball on the aim line, braking into it.
        const setupX = clamp(bx - ax * 0.56, -FIELD.PLAYER_WALL_X + 0.02, FIELD.PLAYER_WALL_X - 0.02);
        const setupZ = clamp(bz - az * 0.56, -FIELD.PLAYER_WALL_Z + 0.02, FIELD.PLAYER_WALL_Z - 0.02);
        const setupDx = setupX - px, setupDz = setupZ - pz;
        const setupDist = Math.hypot(setupDx, setupDz);
        if (setupDist > 0.17) {
          setMoveTo(p, setupX, setupZ, setupDist > 0.9 ? 5.4 : 2.3, 0.06);
        } else {
          p.setMove(0, 0, 0); // brake on the spot; next ticks will settle and swing
          if (settled && (!aligned || dBall > 1.22)) {
            if (ai.intent !== 'clear') {
              ai.intent = 'dribble'; ai.passTarget = null;
              ai.think = Math.min(ai.think, 0.08);
            } else {
              ai.think = Math.min(ai.think, 0.05);
            }
          }
        }
        continue;
      }

      // ---- movement with the ball (dribble)
      if (onBall) {
        // Carry the ball upfield toward goal. Bend the run around the presser and
        // keep a forward component at all times.
        const laneZ = clamp(pz * 0.45, -FIELD.HALF_Z * 0.30, FIELD.HALF_Z * 0.30);
        const tx = targetGoalX - attack * 2.0;
        let dx = tx - px, dz = laneZ - pz;
        if (pressOpp && pressure < 4.2 && (pressOpp.pos.x - px) * attack > -0.5) {
          const side = (pz - pressOpp.pos.y) >= 0 ? 1 : -1;
          dz += side * (4.2 - pressure) * 1.3;
          if (Math.abs(pz + dz) > FIELD.HALF_Z - 5) dz = -Math.sign(pz || 1) * 3.0;
        }
        const d = Math.hypot(dx, dz) || 1;
        let ddx = dx / d, ddz = dz / d;
        if (ddx * attack < 0.15) {
          ddx = attack * 0.30;
          ddz = (dz >= 0 ? 1 : -1) * 0.95;
          const l = Math.hypot(ddx, ddz) || 1;
          ddx /= l; ddz /= l;
        }
        const ahead = (bx - px) * ddx + (bz - pz) * ddz;
        if (ahead > 0.15 && dBall < 1.18) {
          p.setMove(ddx, ddz, team === 0 ? 6.15 : 6.35);
        } else {
          const stepX = clamp(bx - ddx * 0.72, -FIELD.PLAYER_WALL_X, FIELD.PLAYER_WALL_X);
          const stepZ = clamp(bz - ddz * 0.72, -FIELD.PLAYER_WALL_Z, FIELD.PLAYER_WALL_Z);
          setMoveTo(p, stepX, stepZ, 6.2, 0.05);
        }

        // wall escape: knock the ball upfield toward the open pitch instead of
        // nudging it along the boards
        const nearWallX = Math.abs(bx) > FIELD.BALL_WALL_X - 0.55;
        const nearWallZ = Math.abs(bz) > FIELD.BALL_WALL_Z - 0.55;
        if ((nearWallX || nearWallZ) && dBall < 0.96 && ai.kickCooldown <= 0) {
          let ex = targetGoalX - bx;
          let ez = -bz * 0.45 + (bz >= 0 ? -3.0 : 3.0);
          let el = Math.hypot(ex, ez) || 1;
          ex /= el; ez /= el;
          if (ex * attack < 0.2) {
            ex = attack * 0.2; ez = bz >= 0 ? -1 : 1;
            el = Math.hypot(ex, ez) || 1; ex /= el; ez /= el;
          }
          const fwd = (bx - px) * ex + (bz - pz) * ez;
          const wAlong = ball.vel.x * ex + ball.vel.z * ez;
          const wLat = ball.vel.z * ex - ball.vel.x * ez;
          if (fwd > 0.82 * dBall && wAlong > -4.0 && wAlong < 6.4 && Math.abs(wLat) < 2.6 && p.speed < 5.8) {
            p.kickPassTo = null;
            if (p.startKick(ex, ez, 0.62, kickLunge(ball, ex, ez), 'clear')) {
              ai.kickCooldown = 0.9; ai.intent = 'none';
              game.onAIAction?.(p, 'clear');
              continue;
            }
          }
        }

        // emergency shot when dribbling right up to the keeper
        if (distGoal < 12.0 && ai.kickCooldown <= 0 && dBall < 0.94) {
          const gk = oppList.find((q) => q.isKeeper);
          const side = gk && gk.pos.y > 0.5 ? -1 : gk && gk.pos.y < -0.5 ? 1 : (Math.random() < 0.5 ? -1 : 1);
          const gz = side * (1.2 + Math.random() * 1.0);
          let ex = targetGoalX - px, ez = gz - pz;
          const el = Math.hypot(ex, ez) || 1;
          const fwd = ((bx - px) * ex + (bz - pz) * ez) / el;
          const eAlong = (ball.vel.x * ex + ball.vel.z * ez) / el;
          const eLat = (ball.vel.z * ex - ball.vel.x * ez) / el;
          if (fwd > 0.82 * dBall && eAlong > -6.0 && eAlong < 6.8 && Math.abs(eLat) < 2.4) {
            p.kickPassTo = null;
            if (p.startKick(ex / el, ez / el, 0.9, kickLunge(ball, ex / el, ez / el), 'shoot')) {
              p.ai.curl = (Math.random() - 0.5) * 1.5;
              ai.kickCooldown = 0.9; ai.intent = 'none';
              game.onAIAction?.(p, 'shoot');
              continue;
            }
          }
        }
        continue;
      }

      // ---- off the ball: chase, press/cover, mark, or take up team shape
      let chase = false;
      if (!ownerActive) {
        // loose ball: the intended receiver goes for it, otherwise the nearest
        // player goes and the second nearest follows if close
        chase = isClosest || (p === cover && dBall < 12);
        if (receiver && p === receiver) chase = true;
        // a player does not chase their own pass / clearance straight away
        const justKicked = p === ball.lastKicker && (ball.kickLock > 0.01 || ai.kickCooldown > 0.15 || ai.passCooldown > 0.25);
        if (justKicked && p !== receiver) chase = false;
        if (team === 0 && userP && userBallD < 2.4 && dBall > userBallD - 0.3) chase = false;
        if (userHasBall) chase = false;
        // Home AI leaves the loose ball to the user when the user is right there.
        if (team === 0 && userP && chase && userBallD < 4.5 && userBallD < dBall + 0.4) chase = false;
      } else if (defending) {
        // press the carrier with our closest AI player; the user counts as a presser
        if (p === presser) {
          const userPressing = team === 0 && userP && userBallD < 4.5;
          chase = !(userPressing && dBall > userBallD + 0.4);
        }
        if (p === cover && ownerActive) {
          // double up near our own goal when the ball is dangerous
          const dangerBall = Math.hypot(bx - ownGoalX, bz);
          if (dangerBall < 22 && dBall < 9) chase = true;
        }
        if (team === 0 && userHasBall) chase = false;
        if (team === 0 && ownerIsUser) chase = false;
      }

      if (chase) {
        const ownerIsOpponent = ownerActive && owner.team !== team;
        // slide tackle decision: only slide upfield or square so a contact can
        // never knock the ball toward our own goal line
        if (ownerIsOpponent && ai.tackleCooldown <= 0 && p.canSlide && dBall > 0.7 && dBall < 1.75 && ai.tackleThink <= 0) {
          ai.tackleThink = 0.55 + Math.random() * 0.45;
          // slide only when the ball is in our half or near our goal, and not on
          // every chance: a slide knocks the ball loose, so use it with care
          const inOurHalf = (bx - ownGoalX) * attack < FIELD.HALF_X * 0.6;
          const nearOurGoal = Math.hypot(bx - ownGoalX, bz) < 32;
          if ((inOurHalf || nearOurGoal) && Math.random() < 0.4) {
            const dxT = bx - px, dzT = bz - pz;
            const l = Math.hypot(dxT, dzT) || 1;
            const nx = dxT / l, nz = dzT / l;
            const dotF = nx * Math.cos(p.facing) + nz * Math.sin(p.facing);
            if (nx * attack > 0.12 && (dotF > 0.1 || dBall < 1.2)) {
              if (p.startSlide(nx, nz)) {
                ai.tackleCooldown = 5.5; ai.intent = 'none';
                game.onAIAction?.(p, 'slide');
                continue;
              }
            }
          }
        }
        // jump for a header when the ball is in the air nearby (aim is upfield)
        if (by > 0.8 && by < 2.35 && dBall < 1.3 && p.canJump && ai.kickCooldown <= 0) {
          p.ai.headerAim = { x: attack, z: (bz > 0 ? -0.35 : 0.35) + (Math.random() - 0.5) * 0.2 };
          if (p.startJump()) { ai.kickCooldown = 0.85; continue; }
        }
        const chaseSpeed = (team === 0 ? 6.25 : 6.45) + (p === presser ? 0.15 : 0);
        const ip = interceptPoint(ball, px, pz, chaseSpeed, attack);
        setMoveTo(p, ip.x, ip.z, chaseSpeed, 0.06);
        continue;
      }

      // team shape with the ball / without the ball
      const teamPoss = hasBallTeam === team || (!ownerActive && ball.lastTouchTeam === team && !userHasBall);
      if (teamPoss) {
        const carrier = ownerActive && owner && owner.team === team ? owner : (team === 0 && userHasBall ? userP : null);
        const userOnBall = team === 0 && (userHasBall || ownerIsUser);
        const ft = formationTarget(p, attack, bx, bz, true, userP, userOnBall, list, carrier, oppList);
        setMoveTo(p, ft.x, ft.z, team === 0 ? 6.0 : 6.15, 0.55);
        continue;
      }

      const ft = formationTarget(p, attack, bx, bz, false, userP, false, list, null, oppList);
      let tx = ft.x, tz = ft.z;
      if (defending) {
        if (p === cover && ownerActive) {
          // cover the space between the ball and our goal
          const dxg = ownGoalX - bx, dzg = 0 - bz;
          const lg = Math.hypot(dxg, dzg) || 1;
          const cx = bx + (dxg / lg) * 5.0, cz = bz + (dzg / lg) * 5.0;
          const w = Math.hypot(bx - ownGoalX, bz) < 30 ? 0.8 : 0.45;
          tx += (cx - tx) * w; tz += (cz - tz) * w;
        } else if (marks && marks.has(p)) {
          const o = marks.get(p);
          let dgx = ownGoalX - o.pos.x, dgz = -o.pos.y;
          const lg = Math.hypot(dgx, dgz) || 1;
          dgx /= lg; dgz /= lg;
          const mx = o.pos.x + dgx * 2.1 + o.vel.x * 0.12;
          const mz = o.pos.y + dgz * 2.1 + o.vel.y * 0.12;
          const w = Math.hypot(o.pos.x - ownGoalX, o.pos.y) < 28 ? 0.82 : 0.45;
          tx += (mx - tx) * w; tz += (mz - tz) * w;
        }
        tx = clamp(tx, -FIELD.PLAYER_WALL_X + 1.4, FIELD.PLAYER_WALL_X - 1.4);
        tz = clamp(tz, -FIELD.PLAYER_WALL_Z + 1.4, FIELD.PLAYER_WALL_Z - 1.4);
        const s = separateTarget(p, tx, tz, list, 4.8);
        tx = s.x; tz = s.z;
        setMoveTo(p, tx, tz, team === 0 ? 5.9 : 6.05, 0.45);
      } else {
        // loose ball and not chasing: hold shape and shade toward the ball side
        setMoveTo(p, tx, tz, team === 0 ? 5.9 : 6.05, 0.45);
      }
    }
  }
}
