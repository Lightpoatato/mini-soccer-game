// Team AI for full 11v11 (4-3-3). Goalkeepers hold their line and clear danger.
// Outfield AI carries the ball upfield, shoots, passes to the user and to each
// other, clears under pressure near its own goal, supports and spreads out.
// Safety rules:
//  - an AI with the ball in its own third facing its own goal clears/passes upfield
//  - AI never aims a pass, clearance, shot, dribble touch or slide toward its own goal
//  - home AI never takes the ball from the user's feet
import { FIELD, TEAMS, FORMATION_433 } from './constants.js';
import { clamp } from '../core/textures.js';

const _lead = { x: 0, z: 0 };
const OWN_THIRD_DEPTH = FIELD.HALF_X * 2 / 3;

// Stride speed for a kick: the player steps through the ball even when it is
// rolling away along the aim line.
function kickLunge(ball, ax, az) {
  const along = ball.vel.x * ax + ball.vel.z * az;
  return 1.75 + clamp(along + 0.7, 0, 7.2);
}

function predictBall(ball, fromX, fromZ) {
  const d = Math.hypot(ball.pos.x - fromX, ball.pos.z - fromZ);
  const lead = clamp(d / 15.0, 0.05, 0.45);
  _lead.x = clamp(ball.pos.x + ball.vel.x * lead, -FIELD.BALL_WALL_X, FIELD.BALL_WALL_X);
  _lead.z = clamp(ball.pos.z + ball.vel.z * lead, -FIELD.BALL_WALL_Z, FIELD.BALL_WALL_Z);
  return _lead;
}

function setMoveTo(p, tx, tz, speed, stopDist = 0.28) {
  const dx = tx - p.pos.x, dz = tz - p.pos.y;
  const d = Math.hypot(dx, dz);
  if (d > stopDist) p.setMove(dx, dz, speed);
  else p.setMove(0, 0, 0);
}

// Pick who an AI carrier should pass to. Passes always have a forward or level
// target (never backward toward our own goal line). On the home team the user
// gets a bonus, and a called-for ball goes straight to the user when legal.
function choosePassTarget(p, team, list, oppList, px, pz, attack, userWantsBall, userP) {
  const userLegal = (m, md) => team === 0 && m && m.isUser && md >= 6 && md <= 38 && (m.pos.x - px) * attack >= 0.8;
  let best = null, bestScore = -1e9;
  for (const m of list) {
    if (m === p || m.isKeeper) continue;
    const dx = m.pos.x - px, dz = m.pos.y - pz;
    const md = Math.hypot(dx, dz);
    if (md < 6 || md > 38) continue;
    const advance = dx * attack;
    if (advance < 0.8) continue; // no backward passes
    if (team === 0 && m.isUser && userWantsBall && userLegal(m, md)) return m;
    let open = 99;
    for (const o of oppList) open = Math.min(open, Math.hypot(o.pos.x - m.pos.x, o.pos.y - m.pos.y));
    let score = advance * 0.58 + Math.min(md, 22) * 0.16 + Math.min(open, 9) * 1.20 - Math.max(0, 6 - open) * 1.8;
    if (team === 0 && m.isUser) score += userWantsBall ? 16 : (open > 3.5 ? 10.5 : 8.5);

    if (m.role === 'winger' && advance > 3) score += 1.0;
    if (m.role === 'mid' && open > 3.5) score += 0.4;
    if (score > bestScore) { bestScore = score; best = m; }
  }
  return best;
}

function prepareClear(p, attack, px, bz, pressOpp) {
  const ai = p.ai;
  ai.intent = 'clear';
  ai.passTarget = null;
  ai.kickKind = 'clear';
  // Clear upfield, away from the nearest presser and toward a safe side.
  let side = bz >= 0 ? 1 : -1;
  if (pressOpp && Math.abs(pressOpp.pos.y - bz) < 4.0) side = bz >= 0 ? -1 : 1;
  const ax = attack, az = side * (0.16 + Math.random() * 0.22);
  const l = Math.hypot(ax, az) || 1;
  ai.aimX = ax / l; ai.aimZ = az / l;
  ai.power = 0.94;
  ai.curl = 0;
}

function preparePass(p, mate, px, pz, attack) {
  const ai = p.ai;
  ai.intent = 'pass';
  ai.passTarget = mate;
  ai.kickKind = 'pass';
  const pd = Math.hypot(mate.pos.x - px, mate.pos.y - pz);
  const lead = clamp(pd / 24, 0.10, 0.42);
  const tx = clamp(mate.pos.x + mate.vel.x * lead, -FIELD.BALL_WALL_X + 0.8, FIELD.BALL_WALL_X - 0.8);
  const tz = clamp(mate.pos.y + mate.vel.y * lead, -FIELD.BALL_WALL_Z + 0.8, FIELD.BALL_WALL_Z - 0.8);
  let ax = tx - px, az = tz - pz;
  const l = Math.hypot(ax, az) || 1;
  ax /= l; az /= l;
  // Small accuracy scatter; passes to the user are a little more precise.
  const err = (Math.random() - 0.5) * (mate.isUser ? 0.055 : 0.105);
  const c = Math.cos(err), s = Math.sin(err);
  let nx = ax * c - az * s, nz = ax * s + az * c;
  // Never point a pass toward our own goal line.
  if (nx * attack < 0.07) {
    nx = attack * 0.07; nz = nz >= 0 ? 1 : -1;
    const l2 = Math.hypot(nx, nz) || 1; nx /= l2; nz /= l2;
  }
  ai.aimX = nx; ai.aimZ = nz;
  ai.power = clamp(0.24 + pd * 0.0105, 0.28, 0.55);
  ai.curl = 0;
}

function prepareShoot(p, attack, targetGoalX, px, pz, distGoal, oppList) {
  const ai = p.ai;
  ai.intent = 'shoot';
  ai.passTarget = null;
  ai.kickKind = 'shoot';
  const gk = oppList.find((q) => q.isKeeper);
  let side = gk && gk.pos.y > 0.6 ? -1 : gk && gk.pos.y < -0.6 ? 1 : (Math.random() < 0.5 ? 1 : -1);
  const aimZ = side * (FIELD.GOAL_HALF_Z * 0.46 + Math.random() * FIELD.GOAL_HALF_Z * 0.36);
  let ax = targetGoalX - px, az = aimZ - pz;
  const l = Math.hypot(ax, az) || 1;
  ai.aimX = ax / l; ai.aimZ = az / l;
  ai.power = clamp(0.80 + distGoal * 0.007, 0.82, 0.985);
  ai.curl = (Math.random() - 0.5) * 1.5;
}

// Simple same-team separation: push a formation target away from any mate's
// current position within minSep metres, so players hold their lanes and never
// bunch up on the ball or each other.
const _sep = { x: 0, z: 0 };
function separateTarget(p, tx, tz, mates, minSep = 6.4) {
  for (let iter = 0; iter < 2; iter++) {
    for (const m of mates) {
      if (!m || m === p || m.isKeeper) continue;
      const dx = tx - m.pos.x, dz = tz - m.pos.y;
      const d = Math.hypot(dx, dz);
      if (d >= minSep) continue;
      let ux, uz;
      if (d > 0.05) { ux = dx / d; uz = dz / d; }
      else {
        const a = (p.index - m.index) * 1.3 + (p.index % 2 ? 0.6 : -0.6);
        ux = Math.cos(a); uz = Math.sin(a);
      }
      const push = Math.min(minSep - d, 3.5) * 0.8;
      tx = clamp(tx + ux * push, -FIELD.PLAYER_WALL_X + 1.4, FIELD.PLAYER_WALL_X - 1.4);
      tz = clamp(tz + uz * push, -FIELD.PLAYER_WALL_Z + 1.4, FIELD.PLAYER_WALL_Z - 1.4);
    }
  }
  _sep.x = tx; _sep.z = tz;
  return _sep;
}

// Formation target in world space. Every AI has a 4-3-3 home slot; the whole
// team slides with the ball (up when attacking, back when defending), holds
// its lanes, separates from mates, and offers for a pass with a short run into
// open space when a teammate has the ball.
function formationTarget(p, attack, bx, bz, teamPoss, userP, userOnBall = false, mates = null, carrier = null, oppList = null) {
  const f = FORMATION_433[p.index] || FORMATION_433[0];
  const HX = FIELD.HALF_X, HZ = FIELD.HALF_Z;
  const slot = p.homeSlot;
  const baseWorldX = slot ? slot.x : f.x * HX * attack;
  const baseXf = (baseWorldX * attack) / HX;
  const baseZ = slot ? slot.z : f.z * HZ;
  const ballAdv = clamp((bx * attack) / HX, -1, 1); // +1 near opponent goal, -1 near own goal
  let xf = baseXf;
  let zf = baseZ;
  if (p.role === 'def') {
    xf = clamp(baseXf + ballAdv * 0.16, -0.85, -0.20);
    zf = baseZ * 0.92 + bz * 0.08; // back four hold their lanes
  } else if (p.role === 'mid') {
    xf = clamp(baseXf + ballAdv * 0.32, -0.52, 0.34);
    zf = baseZ * 0.86 + bz * 0.14;
  } else if (p.role === 'winger') {
    xf = clamp(baseXf + ballAdv * 0.30 + (teamPoss ? 0.10 : 0), -0.08, 0.78);
    zf = baseZ * 0.96 + bz * 0.04; // hold width
  } else { // striker (AI centre forward)
    xf = clamp(baseXf + ballAdv * 0.34 + (teamPoss ? 0.12 : 0), -0.06, 0.82);
    zf = clamp(bz * 0.26, -HZ * 0.22, HZ * 0.22);
  }
  let tx = clamp(xf * HX * attack, -FIELD.PLAYER_WALL_X + 1.4, FIELD.PLAYER_WALL_X - 1.4);
  let tz = clamp(zf, -FIELD.PLAYER_WALL_Z + 1.4, FIELD.PLAYER_WALL_Z - 1.4);

  // Offer for the ball: when a teammate has it, midfielders and forwards make a
  // short run into open space ahead of the carrier, away from the nearest marker.
  // The run is capped so the 4-3-3 shape stays intact.
  if (teamPoss && carrier && carrier !== p && p.role !== 'def') {
    const dc = Math.hypot(tx - carrier.pos.x, tz - carrier.pos.y);
    if (dc > 5.0 && dc < 30) {
      let runX = attack * (p.role === 'winger' || p.role === 'st' ? 3.0 : 2.0);
      let runZ = 0;
      if (oppList) {
        let nopp = 99, nx = 0, nz = 0;
        for (const o of oppList) {
          if (o.isKeeper) continue;
          const odx = o.pos.x - p.pos.x, odz = o.pos.y - p.pos.y;
          const od = Math.hypot(odx, odz);
          if (od < nopp) { nopp = od; nx = odx / (od || 1); nz = odz / (od || 1); }
        }
        if (nopp < 6.0) {
          const push = Math.min(3.0, (6.0 - nopp) * 0.8);
          runX -= nx * push * 0.8; runZ -= nz * push * 1.0;
        }
      }
      const rl = Math.hypot(runX, runZ) || 1;
      if (rl > 5.0) { runX *= 5.0 / rl; runZ *= 5.0 / rl; }
      tx = clamp(tx + runX, -FIELD.PLAYER_WALL_X + 1.4, FIELD.PLAYER_WALL_X - 1.4);
      tz = clamp(tz + runZ, -FIELD.PLAYER_WALL_Z + 1.4, FIELD.PLAYER_WALL_Z - 1.4);
    }
  }

  if (teamPoss && userP) {
    // While the user is dribbling, teammates stay out of the forward lane so
    // they never run into the user or the ball. They offer width and support.
    if (userOnBall) {
      const relX = (tx - userP.pos.x) * attack;
      const relZ = tz - userP.pos.y;
      if (relX > -1.5 && relX < 8.5 && Math.abs(relZ) < 4.8) {
        const side = relZ >= 0 ? 1 : -1;
        tz = clamp(userP.pos.y + side * (5.4 + (p.index % 3) * 0.7), -FIELD.PLAYER_WALL_Z + 1.4, FIELD.PLAYER_WALL_Z - 1.4);
      }
      const ddx = tx - userP.pos.x, ddz = tz - userP.pos.y;
      const dd = Math.hypot(ddx, ddz);
      if (dd < 4.4) {
        if (p.role === 'def') {
          tx = clamp(userP.pos.x - attack * 4.6, -FIELD.PLAYER_WALL_X + 1.4, FIELD.PLAYER_WALL_X - 1.4);
        } else if (dd > 0.01) {
          tx = userP.pos.x + (ddx / dd) * 4.6;
        }
        tz = clamp(userP.pos.y + ((dd > 0.01 ? ddz / dd : (relZ >= 0 ? 1 : -1))) * 4.6, -FIELD.PLAYER_WALL_Z + 1.4, FIELD.PLAYER_WALL_Z - 1.4);
        tx = clamp(tx, -FIELD.PLAYER_WALL_X + 1.4, FIELD.PLAYER_WALL_X - 1.4);
      }
    }
    // Leave room around the user, and let forwards/wingers run ahead as outlets.
    if (attack > 0) {
      if (p.role === 'winger' || p.role === 'st') {
        if ((tx - userP.pos.x) * attack < 5.5) tx = clamp(userP.pos.x + attack * 5.5, -FIELD.PLAYER_WALL_X + 1.4, FIELD.PLAYER_WALL_X - 1.4);
      }
    }
    const dux = tx - userP.pos.x, duz = tz - userP.pos.y;
    const du = Math.hypot(dux, duz);
    if (du < 4.0 && p.role !== 'def') {
      if (du > 0.01) { tx += (dux / du) * (4.0 - du); tz += (duz / du) * (4.0 - du); }
      else tz += 4.0;
      tx = clamp(tx, -FIELD.PLAYER_WALL_X + 1.4, FIELD.PLAYER_WALL_X - 1.4);
      tz = clamp(tz, -FIELD.PLAYER_WALL_Z + 1.4, FIELD.PLAYER_WALL_Z - 1.4);
    }
  }
  // Keep at least a few metres between same-team targets.
  if (mates && mates.length) {
    const s = separateTarget(p, tx, tz, mates, 6.4);
    tx = s.x; tz = s.z;
  }
  return { x: tx, z: tz };
}

export function updateAI(game, dt) {
  const { ball, home, away } = game;
  const all = game.all || [...home, ...away];
  const bx = ball.pos.x, bz = ball.pos.z, by = ball.pos.y;
  const userP = home[0];
  const userBallD = userP ? Math.hypot(userP.pos.x - bx, userP.pos.y - bz) : 99;
  const userHasBall = !!userP && userBallD < 1.5 && by < 1.06;
  const userWantsBall = (game.callTimer || 0) > 0;

  // overall owner + nearest outfield player per team (including the user)
  let owner = null, ownerDist = 1e9;
  for (const p of all) {
    const d = Math.hypot(p.pos.x - bx, p.pos.y - bz);
    if (d < ownerDist) { ownerDist = d; owner = p; }
  }
  const ownerActive = !!owner && ownerDist < 1.42 && by < 1.28 && ball.kickLock <= 0.03;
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
    const oppList = team === 0 ? away : home;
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
        const ballToGoal = Math.hypot(bx - ownGoalX, bz);
        const gx = ownGoalX + attack * 1.35;
        let tx = gx;
        let tz = clamp(bz * 0.35, -FIELD.GOAL_HALF_Z - 0.6, FIELD.GOAL_HALF_Z + 0.6);
        let speed = 5.7;
        let rushing = false;
        const nearestDef = nearestOut[team];
        const everyoneElseD = nearestDef.p ? nearestDef.d : 99;
        const inPenaltyArea = Math.abs(bx - ownGoalX) < FIELD.PENALTY_DEPTH + 0.3 && Math.abs(bz) < FIELD.PENALTY_HALF_Z + 0.3;
        const threat = ballToGoal < 15 && by < 1.25 && inPenaltyArea;
        if (threat && everyoneElseD > 1.8) {
          rushing = true;
          const minX = Math.min(ownGoalX + attack * 0.5, ownGoalX + attack * 9.0);
          const maxX = Math.max(ownGoalX + attack * 0.5, ownGoalX + attack * 9.0);
          tx = clamp(predX, minX, maxX);
          tz = clamp(predZ, -8.5, 8.5);
          speed = 6.0;
        }
        setMoveTo(p, tx, tz, speed, 0.12);
        // Clear with a contact kick when the ball is within reach. Always upfield,
        // never toward our own net.
        if (dBall < 1.36 && by < 1.12 && ai.kickCooldown <= 0 && ai.think <= 0) {
          ai.think = 0.08;
          const aimX = attack * 1.0, aimZ = (bz > 0 ? -1 : 1) * (0.14 + Math.random() * 0.28);
          const aLen = Math.hypot(aimX, aimZ) || 1;
          const kx = aimX / aLen, kz = aimZ / aLen;
          const fwd = (bx - px) * kx + (bz - pz) * kz;
          const kAlong = ball.vel.x * kx + ball.vel.z * kz;
          const kLat = ball.vel.z * kx - ball.vel.x * kz;
          const canClear = dBall < 0.98 && kAlong > -6.0 && kAlong < 7.0 && Math.abs(kLat) < 3.2;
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
      const isClosest = nearestOut[team].p === p;
      const userBallGuard = team === 0 && userHasBall;
      const onBall = isClosest && dBall < 1.40 && by < 1.05 && !userBallGuard;
      const fromOwnGoal = (px - ownGoalX) * attack;
      const inOwnThird = fromOwnGoal < OWN_THIRD_DEPTH;
      const nearOwnGoal = fromOwnGoal < 28;
      const facingOwnGoal = Math.cos(p.facing) * attack < -0.15;
      const distGoal = Math.hypot(targetGoalX - px, 0 - pz);

      // A player who just won the ball decides quickly, so passes/shots are not
      // delayed while an old off-ball think timer runs down.
      if (onBall && (ai.intent === 'none' || ai.intent === 'dribble') && ai.think > 0.07) ai.think = 0.07;

      // pressure from the nearest opponent
      let pressure = 99, pressOpp = null;
      for (const o of oppList) {
        if (o.isKeeper) continue;
        const d = Math.hypot(o.pos.x - px, o.pos.y - pz);
        if (d < pressure) { pressure = d; pressOpp = o; }
      }

      // ---- safety-first decisions made every tick (not just on the think tick):
      // 1) any AI with the ball in its own third facing its own goal must clear/pass forward
      // 2) under pressure near its own goal it clears upfield at once
      if (onBall && inOwnThird && facingOwnGoal) {
        if (ai.intent !== 'clear') { prepareClear(p, attack, px, bz, pressOpp); ai.passTarget = null; }
        ai.think = Math.min(ai.think, 0.05);
      } else if (onBall && nearOwnGoal && pressure < 3.0) {
        if (ai.intent !== 'clear') { prepareClear(p, attack, px, bz, pressOpp); }
        ai.think = Math.min(ai.think, 0.05);
      }

      // think tick: choose an intent
      if (ai.think <= 0) {
        ai.think = 0.12 + Math.random() * 0.10;
        if (onBall) {
          // keep a safety clearance unless the danger has gone
          if (ai.intent === 'clear' && !(inOwnThird || nearOwnGoal)) ai.intent = 'none';
          if (ai.intent === 'clear' && nearOwnGoal && (facingOwnGoal || pressure < 3.0)) {
            // stay on the clearance
          } else if (ai.intent !== 'clear') {
            // --- shoot?
            let wantShoot = false;
            const central = Math.abs(pz);
            if (distGoal < 13) wantShoot = true;
            else if (distGoal < 24 && central < 12 && Math.random() < 0.44) wantShoot = true;
            else if (distGoal < 35 && central < 8.5 && Math.random() < 0.16) wantShoot = true;
            else if (ai.forceShoot && distGoal < 36) wantShoot = true;

            let mate = null;
            let wantPass = false;
            if (!wantShoot && ai.passCooldown <= 0) {
              mate = choosePassTarget(p, team, list, oppList, px, pz, attack, userWantsBall, userP);
              if (mate) {
                const called = team === 0 && userWantsBall && mate.isUser;
                const pPass = called ? 1.0 : (pressure < 3.3 ? 0.82 : (inOwnThird ? 0.62 : (team === 0 && mate.isUser ? 0.84 : 0.56)));
                // do not force a pass when hemmed in next to our own goal: clear instead
                if (called || Math.random() < pPass) wantPass = true;
              }
            }

            if (wantShoot) {
              prepareShoot(p, attack, targetGoalX, px, pz, distGoal, oppList);
            } else if (wantPass && mate) {
              preparePass(p, mate, px, pz, attack);
            } else if (nearOwnGoal && pressure < 2.2) {
              prepareClear(p, attack, px, bz, pressOpp);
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
        const aligned = forwardness > 0.9 * dBall;
        const sp0 = p.vel.length();
        const velAlongAim = sp0 > 0.05 ? (p.vel.x * ax + p.vel.y * az) / sp0 : 1;
        const settled = sp0 < 2.4 || velAlongAim > 0.82;
        const bAlong = ball.vel.x * ax + ball.vel.z * az;
        const bLat = ball.vel.z * ax - ball.vel.x * az;
        const catchable = bAlong < 6.8 && bAlong > -6.0 && (Math.abs(bLat) < 2.6 || dBall < 0.62);
        if (dBall < 0.94 && aligned && settled && catchable) {
          const mode = ai.intent === 'pass' ? 'pass' : ai.intent === 'shoot' ? 'shoot' : 'clear';
          p.kickPassTo = ai.intent === 'pass' && ai.passTarget ? ai.passTarget.name : null;
          if (p.startKick(ax, az, ai.power, kickLunge(ball, ax, az), mode)) {
            p.ai.curl = ai.curl || 0;
            ai.kickCooldown = mode === 'shoot' ? 0.95 : mode === 'clear' ? 0.8 : 0.7;
            if (mode === 'pass') { ai.passCooldown = 1.1; ai.passTarget = null; }
            ai.forceShoot = false;
            game.onAIAction?.(p, mode);
            ai.intent = 'none';
            ai.think = 0.09 + Math.random() * 0.08;
            continue;
          }
        }
        // Walk around to a spot behind the ball on the aim line, braking into it.
        const setupX = clamp(bx - ax * 0.64, -FIELD.PLAYER_WALL_X + 0.02, FIELD.PLAYER_WALL_X - 0.02);
        const setupZ = clamp(bz - az * 0.64, -FIELD.PLAYER_WALL_Z + 0.02, FIELD.PLAYER_WALL_Z - 0.02);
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
        // Carry the ball forward toward goal on a central lane. The heading always
        // has a forward component; an AI carrier never moves toward its own goal.
        const laneZ = clamp(pz * 0.5, -FIELD.HALF_Z * 0.28, FIELD.HALF_Z * 0.28);
        const tx = targetGoalX - attack * 2.0;
        let dx = tx - px, dz = laneZ - pz;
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
          // get back behind the ball on the upfield lane before touching it again
          const stepX = clamp(bx - ddx * 0.72, -FIELD.PLAYER_WALL_X, FIELD.PLAYER_WALL_X);
          const stepZ = clamp(bz - ddz * 0.72, -FIELD.PLAYER_WALL_Z, FIELD.PLAYER_WALL_Z);
          setMoveTo(p, stepX, stepZ, 6.2, 0.05);
        }

        // wall escape: when the ball is near a board, knock it upfield toward the
        // open pitch instead of nudging it along the boards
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

        // emergency shot if we have dribbled right up to the keeper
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

      // ---- off the ball: support in possession, chase/tackle or hold shape
      const teamInPossession = ownerTeam === team || (team === 0 && userHasBall);
      if (teamInPossession) {
        const userOnBall = team === 0 && (userHasBall || (ownerActive && owner === userP));
        const carrier = ownerActive && owner && owner.team === team ? owner : (team === 0 && userHasBall ? userP : null);
        const ft = formationTarget(p, attack, bx, bz, true, userP, userOnBall, list, carrier, oppList);
        setMoveTo(p, ft.x, ft.z, team === 0 ? 6.0 : 6.15, 0.55);
        continue;
      }

      let shouldChase = isClosest;
      if (team === 0 && userP) {
        // Home AI must not fight the user for the ball, and only the nearest
        // home outfield player chases: the rest hold their 4-3-3 shape.
        const dUser = Math.hypot(userP.pos.x - bx, userP.pos.y - bz);
        shouldChase = isClosest && dBall + 0.35 < dUser;
        if ((ownerActive && owner === userP) || userHasBall) shouldChase = false;
      }

      if (shouldChase) {
        const ownerIsOpponent = ownerActive && owner.team !== team;
        // slide tackle decision: only slide upfield or square so a contact can
        // never knock the ball toward our own goal line
        if (ownerIsOpponent && ai.tackleCooldown <= 0 && p.canSlide && dBall > 0.65 && dBall < 2.0) {
          const dxT = bx - px, dzT = bz - pz;
          const l = Math.hypot(dxT, dzT) || 1;
          const nx = dxT / l, nz = dzT / l;
          const dotF = nx * Math.cos(p.facing) + nz * Math.sin(p.facing);
          if (nx * attack > 0.12 && (dotF > 0.1 || dBall < 1.2)) {
            if (p.startSlide(nx, nz)) {
              ai.tackleCooldown = 4.2; ai.intent = 'none';
              game.onAIAction?.(p, 'slide');
              continue;
            }
          }
        }
        // jump for a header when the ball is in the air nearby (header aim is upfield)
        if (by > 0.8 && by < 2.35 && dBall < 1.3 && p.canJump && ai.kickCooldown <= 0) {
          p.ai.headerAim = { x: attack, z: (bz > 0 ? -0.35 : 0.35) + (Math.random() - 0.5) * 0.2 };
          if (p.startJump()) { ai.kickCooldown = 0.85; continue; }
        }
        setMoveTo(p, predX, predZ, team === 0 ? 6.25 : 6.45, 0.06);
      } else {
        const ft = formationTarget(p, attack, bx, bz, false, userP, false, list, null, oppList);
        setMoveTo(p, ft.x, ft.z, team === 0 ? 5.8 : 5.95, 0.45);
      }
    }
  }
}
