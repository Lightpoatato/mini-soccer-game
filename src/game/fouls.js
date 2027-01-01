// Fouls, free kicks and cards. A slide tackle that hits the player without
// touching the ball is a foul. The other team gets a free kick; a reckless foul
// on a player who had the ball earns a yellow card, and a second yellow is a red
// card. Sent-off players leave the pitch until the next match.
import { FIELD, TEAMS } from './constants.js';
import { Game } from './game.js';
import { clamp } from '../core/textures.js';
import { audio } from './audio.js';

const R = FIELD.BALL_R;

function ensureRefToast() {
  if (typeof document === 'undefined') return null;
  let t = document.getElementById('ref-toast');
  if (!t) {
    t = document.createElement('div');
    t.id = 'ref-toast';
    t.className = 'ref-toast hidden';
    document.body.appendChild(t);
  }
  return t;
}

function refToast(html, type, ms = 1500) {
  const t = ensureRefToast();
  if (!t) return;
  t.innerHTML = html;
  t.className = `ref-toast show ${type || ''}`;
  clearTimeout(refToast.timer);
  refToast.timer = setTimeout(() => { t.className = 'ref-toast hidden'; }, ms);
}

function announce(game, label) {
  const el = typeof document !== 'undefined' && document.querySelector('#phase-banner');
  if (!el) return;
  el.textContent = label;
  el.classList.add('show');
  clearTimeout(announce.timer);
  announce.timer = setTimeout(() => el.classList.remove('show'), 950);
}

function restoreSquads(game) {
  if (!game._rosterHome || !game._rosterAway) return;
  for (const p of [...game._rosterHome, ...game._rosterAway]) {
    if (p.sentOff) {
      p.sentOff = false;
      if (p.root && !p.root.parent) game.scene.add(p.root);
      if (p.blob && !p.blob.parent) game.scene.add(p.blob);
      p.root.visible = true;
      if (p.blob) p.blob.visible = true;
    }
    p.yellow = false;
    p._fouls = 0;
  }
  game.home = [...game._rosterHome];
  game.away = [...game._rosterAway];
  game.all = [...game.home, ...game.away];
  game.cards = { 0: { y: 0, r: 0 }, 1: { y: 0, r: 0 } };
}

const baseCreatePlayers = Game.prototype._createPlayers;
Game.prototype._createPlayers = function (...args) {
  const res = baseCreatePlayers.apply(this, args);
  this._rosterHome = [...this.home];
  this._rosterAway = [...this.away];
  this.cards = { 0: { y: 0, r: 0 }, 1: { y: 0, r: 0 } };
  for (const p of this.all) { p.yellow = false; p._fouls = 0; p.sentOff = false; }
  return res;
};

Game.prototype._awardFreeKick = function (team, x, z, label = 'FREE KICK') {
  if (this.phase !== 'play' || this._challenge) return false;
  const spotX = clamp(x, -FIELD.HALF_X + 2.0, FIELD.HALF_X - 2.0);
  const spotZ = clamp(z, -FIELD.HALF_Z + 2.0, FIELD.HALF_Z - 2.0);
  const list = team === 0 ? this.home : this.away;
  let taker = null, bestD = 1e9;
  for (const p of list) {
    if (p.isKeeper || p.sentOff) continue;
    const d = Math.hypot(p.pos.x - spotX, p.pos.y - spotZ);
    if (d < bestD) { bestD = d; taker = p; }
  }
  if (!taker) return false;
  const b = this.ball;
  b.heldBy = null;
  b.pos.set(spotX, R, spotZ);
  b.vel.set(0, 0, 0); b.omega.set(0, 0, 0);
  b.kickLock = 0; b.syncMesh();
  const attack = TEAMS[team].attackDir;
  const gx = attack * FIELD.HALF_X;
  const gz = spotZ >= 0 ? -1.6 : 1.6; // aim across goal, away from the middle
  let ax = gx - spotX, az = gz - spotZ;
  const distGoal = Math.hypot(ax, az);
  const al = Math.hypot(ax, az) || 1;
  ax /= al; az /= al;
  // From long range, look for a forward team mate to hit instead of shooting.
  let target = null;
  if (distGoal > 32) {
    let bestScore = -1e9;
    for (const m of list) {
      if (m === taker || m.isKeeper) continue;
      const md = Math.hypot(m.pos.x - spotX, m.pos.y - spotZ);
      if (md < 6 || md > 36) continue;
      const adv = (m.pos.x - spotX) * attack;
      const score = adv * 0.6 - Math.abs(md - 16) * 0.25;
      if (score > bestScore) { bestScore = score; target = m; }
    }
    if (target) {
      ax = target.pos.x + target.vel.x * 0.25 - spotX;
      az = target.pos.y + target.vel.y * 0.25 - spotZ;
      const l = Math.hypot(ax, az) || 1; ax /= l; az /= l;
    }
  }
  this.setPiece = {
    type: 'freekick', team, label, side: spotZ >= 0 ? 1 : -1,
    spot: { x: spotX, z: spotZ },
    takerTarget: {
      x: clamp(spotX - ax * 0.62, -FIELD.PLAYER_WALL_X, FIELD.PLAYER_WALL_X),
      z: clamp(spotZ - az * 0.62, -FIELD.PLAYER_WALL_Z, FIELD.PLAYER_WALL_Z),
    },
    taker, target,
    aim: { x: ax, z: az },
    phase: 'setup', t: 0, total: 0, released: false,
  };
  announce(this, label);
  return true;
};

function sendOff(game, p) {
  p.sentOff = true;
  const list = p.team === 0 ? game.home : game.away;
  const idx = list.indexOf(p);
  if (idx >= 0) list.splice(idx, 1);
  const ai = game.all.indexOf(p);
  if (ai >= 0) game.all.splice(ai, 1);
  if (p.ring) p.ring.visible = false;
  if (p.aimArrow) p.aimArrow.visible = false;
  if (p.root) p.root.visible = false;
  if (p.blob) p.blob.visible = false;
  if (game.user === p) {
    const repl = list
      .filter((q) => !q.isKeeper && !q.sentOff)
      .sort((a, b) => Math.hypot(a.pos.x - game.ball.pos.x, a.pos.y - game.ball.pos.z) - Math.hypot(b.pos.x - game.ball.pos.x, b.pos.y - game.ball.pos.z))[0];
    if (repl && game._setUser) game._setUser(repl);
  }
}

function recordCard(game, p, kind) {
  if (!game.cards) game.cards = { 0: { y: 0, r: 0 }, 1: { y: 0, r: 0 } };
  const teamCards = game.cards[p.team];
  let shown = kind;
  if (kind === 'yellow') {
    if (p.yellow) { shown = 'red'; } else { p.yellow = true; teamCards.y++; }
  }
  if (shown === 'red') {
    teamCards.r++;
    sendOff(game, p);
  }
  const teamName = p.team === 0 ? 'FLARE' : 'RIVALS';
  const sub = shown === 'red' && kind === 'yellow' ? 'SECOND YELLOW · RED CARD' : `${shown === 'red' ? 'RED CARD' : 'YELLOW CARD'} · ${p.name}`;
  refToast(`<i class="ref-card ${shown}"></i><span><b>${sub}</b><small>${teamName} · ${p.number}</small></span>`, shown, 1700);
  audio.foul();
}

function handleFoul(game, slider, victim) {
  if (game.phase !== 'play' || game.setPiece || !victim || victim.sentOff) return;
  const b = game.ball;
  const victimOnBall = !!victim.dribbleActive || Math.hypot(b.pos.x - victim.pos.x, b.pos.z - victim.pos.y) < 1.35;
  slider._fouls = (slider._fouls || 0) + 1;
  const reckless = slider.vel.length() > 6.2 || slider.stateTime < 0.45;
  const x = victim.pos.x, z = victim.pos.y;
  const oppTeam = 1 - slider.team;
  const card = victimOnBall || (reckless && slider._fouls >= 2) ? 'yellow' : null;
  // Card and free kick. A second yellow becomes a red inside recordCard.
  const gotCard = card ? (slider.yellow ? 'red' : 'yellow') : null;
  if (card) recordCard(game, slider, 'yellow');
  else refToast('<i class="ref-card none"></i><span><b>FOUL</b><small>FREE KICK</small></span>', 'none', 1100);
  audio.foul();
  if (gotCard === 'red' && slider.sentOff) {
    // slider left the pitch: the free kick is still taken by the other team
  }
  game._awardFreeKick(oppTeam, x, z, 'FREE KICK');
}

// Detect new slide hits on opponents that did not touch the ball first.
const baseSlideSweeps = Game.prototype._handleSlideSweeps;
Game.prototype._handleSlideSweeps = function (...args) {
  const before = new Map();
  if (this.phase === 'play' && !this.setPiece && !this._challenge) {
    for (const p of this.all) {
      if (p.state === 'slide') before.set(p, new Set(p.slideHitOpponents || []));
    }
  }
  const res = baseSlideSweeps.apply(this, args);
  if (before.size && this.phase === 'play' && !this.setPiece && !this._challenge) {
    for (const [p, oldSet] of before) {
      if (p.sentOff || p.slideHitBall) continue;
      for (const o of p.slideHitOpponents || []) {
        if (oldSet.has(o) || o.sentOff) continue;
        handleFoul(this, p, o);
        break;
      }
      if (this.setPiece) break;
    }
  }
  return res;
};

for (const method of ['startMatch', 'enterMenu']) {
  const base = Game.prototype[method];
  Game.prototype[method] = function (...args) {
    restoreSquads(this);
    const t = typeof document !== 'undefined' && document.getElementById('ref-toast');
    if (t) t.className = 'ref-toast hidden';
    return base.apply(this, args);
  };
}

export { restoreSquads };
