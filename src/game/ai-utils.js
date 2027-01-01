// Shared helpers for the team AI: ball interception, pass/shoot/clear
// preparation, formation shape with runs, and marking assignments.
import { FIELD, FORMATION_433 } from './constants.js';
import { clamp } from '../core/textures.js';

const _lead = { x: 0, z: 0 };
const _sep = { x: 0, z: 0 };

// Stride speed for a kick: the player steps through the ball even when it is
// rolling away along the aim line.
export function kickLunge(ball, ax, az) {
  const along = ball.vel.x * ax + ball.vel.z * az;
  return 1.75 + clamp(along + 0.7, 0, 7.2);
}

// Earliest point where a player at (fromX, fromZ) can meet the rolling ball.
// Searches along the ball path so a defender goal-side of the ball runs at it
// (not away from it). Includes a simple rolling-friction estimate.
export function interceptPoint(ball, fromX, fromZ, speed = 6.2, attack = 0) {
  const bx = ball.pos.x, bz = ball.pos.z;
  const vx = ball.vel.x, vz = ball.vel.z;
  const sp = Math.hypot(vx, vz);
  const tStop = sp > 0.01 ? sp / 1.12 : 0;
  let tx = clamp(bx + vx * 0.25, -FIELD.BALL_WALL_X, FIELD.BALL_WALL_X);
  let tz = clamp(bz + vz * 0.25, -FIELD.BALL_WALL_Z, FIELD.BALL_WALL_Z);
  if (sp > 0.05) {
    for (let t = 0.05; t <= 1.8; t += 0.05) {
      const tt = Math.min(t, tStop);
      const dist = sp * tt - 0.56 * tt * tt;
      const px = clamp(bx + (vx / sp) * dist, -FIELD.BALL_WALL_X, FIELD.BALL_WALL_X);
      const pz = clamp(bz + (vz / sp) * dist, -FIELD.BALL_WALL_Z, FIELD.BALL_WALL_Z);
      if (Math.hypot(px - fromX, pz - fromZ) <= speed * t) { tx = px; tz = pz; break; }
    }
  }
  if (attack) tx = clamp(tx + attack * 0.22, -FIELD.BALL_WALL_X, FIELD.BALL_WALL_X);
  _lead.x = tx; _lead.z = tz;
  return _lead;
}

// Distance from a point to a line segment on the pitch (lane blocking check).
export function segDist(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 1e-6 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = clamp(t, 0, 1);
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

export function laneOpen(ax, az, bx, bz, oppList, radius = 1.6) {
  let min = 99;
  for (const o of oppList) {
    if (o.isKeeper) continue;
    const d = segDist(o.pos.x, o.pos.y, ax, az, bx, bz);
    if (d < min) min = d;
  }
  return min;
}

export function nearestOppDist(p, oppList) {
  let d = 99;
  for (const o of oppList) {
    if (o.isKeeper) continue;
    const od = Math.hypot(o.pos.x - p.pos.x, o.pos.y - p.pos.y);
    if (od < d) d = od;
  }
  return d;
}

export function setMoveTo(p, tx, tz, speed, stopDist = 0.28) {
  const dx = tx - p.pos.x, dz = tz - p.pos.y;
  const d = Math.hypot(dx, dz);
  if (d > stopDist) p.setMove(dx, dz, speed);
  else p.setMove(0, 0, 0);
}

// Pick who an AI carrier should pass to. Passes always have a forward or level
// target (never backward toward our own goal line). Score favours progressive
// passes with an open lane, open receivers, running team mates and crosses into
// the box from wide areas. The user gets a bonus on the home team, and a called
// ball goes straight to the user when legal.
export function choosePassTarget(p, team, list, oppList, px, pz, attack, userWantsBall, userP) {
  const targetGoalX = attack * FIELD.HALF_X;
  let best = null, bestScore = -1e9;
  for (const m of list) {
    if (m === p || m.isKeeper) continue;
    const dx = m.pos.x - px, dz = m.pos.y - pz;
    const md = Math.hypot(dx, dz);
    if (md < 5 || md > 36) continue;
    const advance = dx * attack;
    // Forward or level passes near our own goal; in the opponent half a safe
    // square or short backward pass is allowed to keep possession.
    const canBack = px * attack > 0;
    if (advance < (canBack ? -14 : 0.5)) continue;
    // Never aim a pass at a team mate who is already offside.
    const oppXs = oppList.filter((o) => !o.sentOff).map((o) => o.pos.x * attack).sort((a, b) => b - a);
    const secondLast = oppXs.length >= 2 ? oppXs[1] : (oppXs[0] ?? 0);
    const offLine = Math.max(secondLast, px * attack);
    if (m.pos.x * attack > 0.6 && m.pos.x * attack > offLine + 0.4) continue;
    if (team === 0 && m.isUser && userWantsBall && md >= 5 && md <= 38) return m;

    // Lead point: where the mate should meet the ball.
    const lead = clamp(md / 22, 0.12, 0.55);
    let lx = m.pos.x + m.vel.x * lead * 1.25;
    let lz = m.pos.y + m.vel.y * lead * 1.25;
    if (m.vel.x * attack > 1.2) lx += attack * clamp(md * 0.1, 0.7, 3.2);
    lx = clamp(lx, -FIELD.BALL_WALL_X + 1, FIELD.BALL_WALL_X - 1);
    lz = clamp(lz, -FIELD.BALL_WALL_Z + 1, FIELD.BALL_WALL_Z - 1);
    const lane = Math.min(8, laneOpen(px, pz, lx, lz, oppList));
    let open = 99;
    for (const o of oppList) {
      if (o.isKeeper) continue;
      open = Math.min(open, Math.hypot(o.pos.x - m.pos.x, o.pos.y - m.pos.y));
    }
    let score = advance * 0.62 + Math.min(md, 24) * 0.12 + Math.min(open, 9) * 1.25 + lane * 1.35;
    if (lane < 1.5) score -= 15;
    if (open < 2.4) score -= 6;
    if (m.vel.x * attack > 1.2) score += 2.2;
    if (m.role === 'winger' && advance > 3) score += 1.2;
    if (m.role === 'st' && advance > 2) score += 0.8;
    if (m.role === 'mid' && open > 3.5) score += 0.6;
    // cross into the box from a wide area
    if (Math.abs(pz) > 17 && Math.abs(m.pos.y) < 12 && (targetGoalX - m.pos.x) * attack < 17) score += 7;
    // supporters close to the carrier are a safe outlet
    if (md < 12 && lane > 2.5) score += 1.0;
    if (team === 0 && m.isUser) score += userWantsBall ? 16 : (lane > 2.5 ? 1.2 : 0);
    if (score > bestScore) { bestScore = score; best = m; }
  }
  return best;
}

export function prepareClear(p, attack, px, bz, pressOpp, mate) {
  const ai = p.ai;
  ai.intent = 'clear';
  ai.passTarget = null;
  ai.kickKind = 'clear';
  let side = bz >= 0 ? 1 : -1;
  if (pressOpp && Math.abs(pressOpp.pos.y - bz) < 4.0) side = bz >= 0 ? -1 : 1;
  let ax = attack, az = side * (0.16 + Math.random() * 0.22);
  if (mate) {
    // long clearance toward a forward team mate so some one can chase it
    const dx = mate.pos.x - px, dz = mate.pos.y - bz;
    const l = Math.hypot(dx, dz) || 1;
    const fx = dx / l, fz = dz / l;
    if (fx * attack > 0.2) { ax = fx; az = fz; }
  }
  const l = Math.hypot(ax, az) || 1;
  ai.aimX = ax / l; ai.aimZ = az / l;
  ai.power = 0.94;
  ai.curl = 0;
}

export function preparePass(p, mate, px, pz, attack, oppList) {
  const ai = p.ai;
  ai.intent = 'pass';
  ai.passTarget = mate;
  ai.kickKind = 'pass';
  const pd = Math.hypot(mate.pos.x - px, mate.pos.y - pz);
  const lead = clamp(pd / 22, 0.12, 0.50);
  let tx = mate.pos.x + mate.vel.x * lead;
  let tz = mate.pos.y + mate.vel.y * lead;
  // through ball into the space ahead of a running mate
  if (mate.vel.x * attack > 1.0) tx += attack * clamp(pd * 0.12, 0.8, 3.6);
  tx = clamp(tx, -FIELD.BALL_WALL_X + 0.8, FIELD.BALL_WALL_X - 0.8);
  tz = clamp(tz, -FIELD.BALL_WALL_Z + 0.8, FIELD.BALL_WALL_Z - 0.8);
  let ax = tx - px, az = tz - pz;
  const l = Math.hypot(ax, az) || 1;
  ax /= l; az /= l;
  // Accuracy scatter; passes to the user are more precise.
  const pressure = nearestOppDist(p, oppList);
  const spread = mate.isUser ? 0.045 : (pressure < 3 ? 0.11 : 0.075);
  const err = (Math.random() - 0.5) * spread;
  const c = Math.cos(err), s = Math.sin(err);
  let nx = ax * c - az * s, nz = ax * s + az * c;
  // In our own half never point a pass toward our own goal line. In the
  // opponent half a short backward pass is safe, so keep the aim.
  if (px * attack < 0 && nx * attack < 0.07) {
    nx = attack * 0.07; nz = nz >= 0 ? Math.abs(nz) + 0.4 : -Math.abs(nz) - 0.4;
    const l2 = Math.hypot(nx, nz) || 1; nx /= l2; nz /= l2;
  }
  ai.aimX = nx; ai.aimZ = nz;
  ai.power = clamp(0.26 + pd * 0.0105 + (mate.vel.x * attack > 1 ? 0.03 : 0), 0.30, 0.60);
  ai.curl = 0;
}

export function prepareShoot(p, attack, targetGoalX, px, pz, distGoal, oppList) {
  const ai = p.ai;
  ai.intent = 'shoot';
  ai.passTarget = null;
  ai.kickKind = 'shoot';
  const gk = oppList.find((q) => q.isKeeper);
  const half = FIELD.GOAL_HALF_Z * 0.86;
  let side;
  if (Math.abs(pz) > 6) side = pz > 0 ? -1 : 1; // wide angle: far post
  else if (gk) side = gk.pos.y >= 0 ? -1 : 1;   // central: away from the keeper
  else side = Math.random() < 0.5 ? 1 : -1;
  const aimZ = side * half * (0.55 + Math.random() * 0.4);
  let ax = targetGoalX - px, az = aimZ - pz;
  const l = Math.hypot(ax, az) || 1;
  ai.aimX = ax / l; ai.aimZ = az / l;
  ai.power = clamp(0.82 + distGoal * 0.006, 0.84, 1.0);
  ai.curl = (Math.random() - 0.5) * 1.4 + (pz > 0 ? -0.35 : 0.35);
}

// Simple same-team separation: push a formation target away from any mate's
// current position within minSep metres, so players hold their lanes and never
// bunch up on the ball or each other.
export function separateTarget(p, tx, tz, mates, minSep = 6.2) {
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
// team slides with the ball, holds its lanes, separates from mates, and offers
// for a pass with a run into open space when a team mate has the ball.
export function formationTarget(p, attack, bx, bz, teamPoss, userP, userOnBall = false, mates = null, carrier = null, oppList = null) {
  const f = FORMATION_433[p.index] || FORMATION_433[0];
  const HX = FIELD.HALF_X, HZ = FIELD.HALF_Z;
  const slot = p.homeSlot;
  const baseWorldX = slot ? slot.x : f.x * HX * attack;
  const baseXf = (baseWorldX * attack) / HX;
  const baseZ = slot ? slot.z : f.z * HZ;
  const ballAdv = clamp((bx * attack) / HX, -1, 1);
  let xf = baseXf;
  let zf = baseZ;
  if (p.role === 'def') {
    xf = clamp(baseXf * 0.92 + ballAdv * 0.30 + (teamPoss ? 0.06 : -0.04), -0.84, -0.12);
    zf = baseZ * 0.88 + bz * 0.12; // back four hold their lanes
  } else if (p.role === 'mid') {
    xf = clamp(baseXf * 0.85 + ballAdv * 0.48 + (teamPoss ? 0.10 : 0), -0.46, 0.46);
    zf = baseZ * 0.82 + bz * 0.18;
  } else if (p.role === 'winger') {
    xf = clamp(baseXf * 0.80 + ballAdv * 0.52 + (teamPoss ? 0.14 : -0.02), -0.05, 0.88);
    zf = baseZ * 0.94 + bz * 0.06; // hold width
  } else { // striker (AI centre forward)
    xf = clamp(baseXf * 0.80 + ballAdv * 0.56 + (teamPoss ? 0.14 : 0), -0.05, 0.90);
    zf = clamp(bz * 0.22 + baseZ * 0.7, -HZ * 0.20, HZ * 0.20);
  }
  let tx = clamp(xf * HX * attack, -FIELD.PLAYER_WALL_X + 1.4, FIELD.PLAYER_WALL_X - 1.4);
  let tz = clamp(zf, -FIELD.PLAYER_WALL_Z + 1.4, FIELD.PLAYER_WALL_Z - 1.4);

  // Offer for the ball: when a team mate has it, midfielders and forwards make
  // a run into open space ahead of the carrier, away from the nearest marker.
  if (teamPoss && carrier && carrier !== p && p.role !== 'def') {
    const dc = Math.hypot(tx - carrier.pos.x, tz - carrier.pos.y);
    if (dc > 4.5 && dc < 34) {
      const runLen = p.role === 'st' ? 6.2 : p.role === 'winger' ? 5.3 : 3.8;
      let runX = attack * runLen;
      let runZ = p.role === 'winger' ? (tz >= 0 ? 1 : -1) * 1.4 : 0;

      if (oppList) {
        let nopp = 99, nx = 0, nz = 0;
        for (const o of oppList) {
          if (o.isKeeper) continue;
          const odx = o.pos.x - p.pos.x, odz = o.pos.y - p.pos.y;
          const od = Math.hypot(odx, odz);
          if (od < nopp) { nopp = od; nx = odx / (od || 1); nz = odz / (od || 1); }
        }
        if (nopp < 7.0) {
          const push = Math.min(4.0, (7.0 - nopp) * 0.85);
          runX -= nx * push * 0.7; runZ -= nz * push * 1.15;
        }
      }
      const rl = Math.hypot(runX, runZ) || 1;
      const cap = 6.8;
      if (rl > cap) { runX *= cap / rl; runZ *= cap / rl; }
      tx = clamp(tx + runX, -FIELD.PLAYER_WALL_X + 1.4, FIELD.PLAYER_WALL_X - 1.4);
      tz = clamp(tz + runZ, -FIELD.PLAYER_WALL_Z + 1.4, FIELD.PLAYER_WALL_Z - 1.4);
    }
  }

  // Final third: the striker attacks the penalty spot, the far winger holds the
  // width and the advanced midfielders arrive at the edge of the box, so a
  // winger with the ball always has a cross or a cut-back option.
  if (teamPoss && ballAdv > 0.62) {
    if (p.role === 'st') {
      tx = clamp((HX - 9.5) * attack, -FIELD.PLAYER_WALL_X + 1.4, FIELD.PLAYER_WALL_X - 1.4);
      tz = clamp(bz * 0.35, -11, 11);
    } else if (p.role === 'winger' && p !== carrier) {
      const side = baseZ >= 0 ? 1 : -1;
      tz = clamp(side * HZ * 0.78, -FIELD.PLAYER_WALL_Z + 1.4, FIELD.PLAYER_WALL_Z - 1.4);
    } else if (p.role === 'mid' && p.index >= 4) {
      tx = clamp((HX - 18) * attack, -FIELD.PLAYER_WALL_X + 1.4, FIELD.PLAYER_WALL_X - 1.4);
      tz = clamp(bz * 0.30 + (baseZ >= 0 ? 8 : -8), -FIELD.PLAYER_WALL_Z + 1.4, FIELD.PLAYER_WALL_Z - 1.4);
    }
  }

  if (teamPoss && userP) {
    // While the user is dribbling, team mates stay out of the forward lane so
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
  // Stay onside: hold the run on the last defender or the ball, whichever is
  // further forward, so attackers are free to receive a pass.
  if (teamPoss && oppList && oppList.length) {
    const oppXs = oppList.filter((o) => !o.sentOff).map((o) => o.pos.x * attack).sort((a, b) => b - a);
    const secondLast = oppXs.length >= 2 ? oppXs[1] : (oppXs[0] ?? 0);
    const line = Math.max(secondLast, bx * attack, 0);
    if (tx * attack > line + 0.55) tx = (line + 0.55) * attack;
    tx = clamp(tx, -FIELD.PLAYER_WALL_X + 1.4, FIELD.PLAYER_WALL_X - 1.4);
  }
  if (mates && mates.length) {
    const s = separateTarget(p, tx, tz, mates, 6.2);
    tx = s.x; tz = s.z;
  }
  return { x: tx, z: tz };
}

// Assign each opponent in our half to the nearest free defender/midfielder so
// the team marks runners instead of only watching the ball.
export function assignMarks(teamList, oppList, carrier, ownGoalX) {
  const marks = new Map();
  if (!teamList || !oppList) return marks;
  const opps = oppList
    .filter((o) => !o.isKeeper && o !== carrier)
    .sort((a, b) => Math.hypot(a.pos.x - ownGoalX, a.pos.y) - Math.hypot(b.pos.x - ownGoalX, b.pos.y));
  const taken = new Set();
  for (const o of opps) {
    const danger = Math.hypot(o.pos.x - ownGoalX, o.pos.y);
    if (danger > 48) continue;
    let best = null, bd = 17;
    for (const p of teamList) {
      if (p.isKeeper || p.isUser || taken.has(p)) continue;
      const d = Math.hypot(p.pos.x - o.pos.x, p.pos.y - o.pos.y);
      if (d < bd) { bd = d; best = p; }
    }
    if (best) { marks.set(best, o); taken.add(best); }
  }
  return marks;
}
