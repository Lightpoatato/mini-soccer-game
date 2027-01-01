// Player stats, collection save and stat effects.
// Aimed shots go where the stick points; the Shooting stat adds a small angle
// error. Pace changes run speed, Passing adds a small pass angle error, and
// Tackling improves slide reach, speed and recovery.
import * as THREE from 'three';
import { FIELD } from './constants.js';
import { Game } from './game.js';
import { Player } from './player.js';

const MARKET_KEY = 'flare-market-v1';
const R = FIELD.BALL_R;
export const MAX_UPGRADE = 12;

export const RARITIES = {
  starter: { key: 'starter', label: 'STARTER', dup: 0, order: 0 },
  bronze: { key: 'bronze', label: 'BRONZE', dup: 1, order: 1 },
  silver: { key: 'silver', label: 'SILVER', dup: 2, order: 2 },
  gold: { key: 'gold', label: 'GOLD', dup: 4, order: 3 },
  legend: { key: 'legend', label: 'LEGEND', dup: 8, order: 4 },
};

// id, name, rarity, direct price in coins and the four stats (1-99).
// Prices are tuned so a new player in the Winter Cup (double coins) earns about
// 250-320 coins a match: bronze after 1 match, silver in 2-3, a Gold pack in
// about 4 matches and a Legend player in about 9 matches.
export const PLAYERS = [
  { id: 'you', name: 'You', title: 'Academy Rookie', rarity: 'starter', price: 0, stats: { sho: 60, pac: 65, pas: 60, tac: 55 } },
  // Bronze 300
  { id: 'rory', name: 'Rory Flint', title: 'Street Striker', rarity: 'bronze', price: 300, stats: { sho: 66, pac: 64, pas: 58, tac: 48 } },
  { id: 'tariq', name: 'Tariq Bell', title: 'Wing Racer', rarity: 'bronze', price: 300, stats: { sho: 58, pac: 74, pas: 60, tac: 54 } },
  { id: 'gus', name: 'Gus Palmer', title: 'Pass Master', rarity: 'bronze', price: 300, stats: { sho: 62, pac: 60, pas: 68, tac: 50 } },
  { id: 'kenji', name: 'Kenji Sato', title: 'Pocket Rocket', rarity: 'bronze', price: 300, stats: { sho: 64, pac: 62, pas: 62, tac: 46 } },
  // Silver 750
  { id: 'elias', name: 'Elias Ward', title: 'Box Poacher', rarity: 'silver', price: 750, stats: { sho: 74, pac: 72, pas: 70, tac: 58 } },
  { id: 'noah', name: 'Noah Vance', title: 'Long Shot Ace', rarity: 'silver', price: 750, stats: { sho: 78, pac: 70, pas: 74, tac: 56 } },
  { id: 'leo', name: 'Leo Sable', title: 'Speed Merchant', rarity: 'silver', price: 750, stats: { sho: 74, pac: 80, pas: 68, tac: 62 } },
  { id: 'rico', name: 'Rico Alvarez', title: 'Clinical Finisher', rarity: 'silver', price: 750, stats: { sho: 80, pac: 68, pas: 66, tac: 60 } },
  // Gold 1400
  { id: 'jude', name: 'Jude Hart', title: 'Complete Forward', rarity: 'gold', price: 1400, stats: { sho: 86, pac: 84, pas: 80, tac: 70 } },
  { id: 'sora', name: 'Sora Kito', title: 'Golden Boot', rarity: 'gold', price: 1400, stats: { sho: 88, pac: 80, pas: 84, tac: 64 } },
  { id: 'mikael', name: 'Mikael Storm', title: 'Power Striker', rarity: 'gold', price: 1400, stats: { sho: 90, pac: 82, pas: 76, tac: 74 } },
  { id: 'andre', name: 'Andre Vale', title: 'Two-Way Star', rarity: 'gold', price: 1400, stats: { sho: 84, pac: 88, pas: 82, tac: 78 } },
  // Legend 2800
  { id: 'nova', name: 'Nova Reyes', title: 'Flare Legend', rarity: 'legend', price: 2800, stats: { sho: 96, pac: 92, pas: 90, tac: 80 } },
  { id: 'axel', name: 'Axel Kross', title: 'Night League King', rarity: 'legend', price: 2800, stats: { sho: 95, pac: 94, pas: 88, tac: 84 } },
];

export const CLEATS = [
  { id: 'none', name: 'Club Boots', blurb: 'Standard boots. No bonus.', price: 0, bonus: {}, color: 0x101522, css: '#59657a' },
  { id: 'blaze', name: 'Blaze Studs', blurb: 'Light boots for a quick first step.', price: 450, bonus: { sho: 3, pac: 3 }, color: 0xff7a45, css: '#ff7a45' },
  { id: 'ghost', name: 'Ghost Runners', blurb: 'Feather-light race boots.', price: 500, bonus: { pac: 5, pas: 1 }, color: 0xe8f1ff, css: '#e8f1ff' },
  { id: 'silk', name: 'Silk Touch', blurb: 'Soft leather for clean passing.', price: 500, bonus: { pas: 5, sho: 1 }, color: 0x3dffe7, css: '#3dffe7' },
  { id: 'iron', name: 'Iron Grip', blurb: 'Deep studs for strong slide tackles.', price: 550, bonus: { tac: 6, pac: 2 }, color: 0x9a6cff, css: '#9a6cff' },
  { id: 'golden', name: 'Golden Boots', blurb: 'Top boots. A boost to every stat.', price: 1600, bonus: { sho: 6, pac: 4, pas: 4, tac: 4 }, color: 0xffd24a, css: '#ffd24a' },
];

export const PACKS = [
  { id: 'bronze', name: 'Bronze Pack', price: 250, blurb: 'One player. Mostly bronze, a small chance of silver or gold.', odds: { bronze: 0.80, silver: 0.18, gold: 0.02, legend: 0 } },
  { id: 'silver', name: 'Silver Pack', price: 700, blurb: 'One player. Good odds for silver, with a shot at gold and legend.', odds: { bronze: 0.25, silver: 0.55, gold: 0.19, legend: 0.01 } },
  { id: 'gold', name: 'Gold Pack', price: 1200, blurb: 'One player. Mostly gold, with a real chance of a legend.', odds: { bronze: 0, silver: 0.30, gold: 0.58, legend: 0.12 } },
];

export const POINT_BUNDLES = [
  { id: 'p1', qty: 1, price: 100 },
  { id: 'p5', qty: 5, price: 450 },
];

function freshState() {
  return { owned: ['you'], active: 'you', cleats: ['none'], cleat: 'none', points: 0, upgrades: {}, packsOpened: 0 };
}

function validPlayer(id) { return PLAYERS.some((p) => p.id === id); }
function validCleat(id) { return CLEATS.some((c) => c.id === id); }

function loadState() {
  const base = freshState();
  try {
    const raw = localStorage.getItem(MARKET_KEY);
    if (!raw) return base;
    const d = JSON.parse(raw);
    if (!d || typeof d !== 'object') return base;
    const owned = new Set(['you']);
    if (Array.isArray(d.owned)) for (const id of d.owned) if (validPlayer(id)) owned.add(id);
    base.owned = PLAYERS.map((p) => p.id).filter((id) => owned.has(id));
    if (validPlayer(d.active) && owned.has(d.active)) base.active = d.active;
    const cleats = new Set(['none']);
    if (Array.isArray(d.cleats)) for (const id of d.cleats) if (validCleat(id)) cleats.add(id);
    base.cleats = CLEATS.map((c) => c.id).filter((id) => cleats.has(id));
    if (validCleat(d.cleat) && cleats.has(d.cleat)) base.cleat = d.cleat;
    if (Number.isFinite(d.points)) base.points = Math.max(0, Math.floor(d.points));
    if (Number.isFinite(d.packsOpened)) base.packsOpened = Math.max(0, Math.floor(d.packsOpened));
    if (d.upgrades && typeof d.upgrades === 'object') {
      for (const id of Object.keys(d.upgrades)) {
        if (!validPlayer(id)) continue;
        const up = d.upgrades[id] || {};
        const clean = {};
        for (const k of ['sho', 'pac', 'pas', 'tac']) {
          const n = Number(up[k]);
          if (Number.isFinite(n) && n > 0) clean[k] = Math.min(MAX_UPGRADE, Math.floor(n));
        }
        if (Object.keys(clean).length) base.upgrades[id] = clean;
      }
    }
  } catch (err) { /* private mode */ }
  return base;
}

export const state = loadState();
export function saveMarket() {
  try { localStorage.setItem(MARKET_KEY, JSON.stringify(state)); } catch (err) { /* ignore */ }
}
export function notifyMarket() {
  if (typeof window !== 'undefined') {
    try { window.dispatchEvent(new CustomEvent('flare-market-change')); } catch (err) { /* ignore */ }
  }
}

export function getProfile(id) { return PLAYERS.find((p) => p.id === id) || PLAYERS[0]; }
export function getCleat(id = state.cleat) { return CLEATS.find((c) => c.id === id) || CLEATS[0]; }

export function overallOf(st) {
  return Math.round(((st.sho || 0) + (st.pac || 0) + (st.pas || 0) + (st.tac || 0)) / 4);
}

export function baseStatsOf(profile) { return profile ? { ...profile.stats } : { sho: 60, pac: 60, pas: 60, tac: 60 }; }

export function effectiveStats(id) {
  const prof = getProfile(id);
  const up = state.upgrades[prof.id] || {};
  const cleat = getCleat();
  const bonus = (cleat && cleat.id !== 'none') ? cleat.bonus : {};
  const out = {};
  for (const k of ['sho', 'pac', 'pas', 'tac']) {
    out[k] = Math.min(99, (prof.stats[k] || 0) + (up[k] || 0) + (bonus[k] || 0));
  }
  return out;
}

export function overallFor(id) { return overallOf(effectiveStats(id)); }
export function activeProfile() { return getProfile(state.active); }
export function activeStats() { return effectiveStats(state.active); }
export function getUpgrades(id) { return state.upgrades[id] || {}; }

// ------------------------------------------------------------------ wallet
function getShop() {
  const F = typeof window !== 'undefined' && window.__FLARE__;
  return (F && F.clubShop) || null;
}
export function coinsNow() { const s = getShop(); return s ? s.coins : 0; }
export function spendCoins(amount) {
  const s = getShop();
  const n = Math.max(0, Math.round(amount));
  if (!s) return false;
  if (s.coins < n) return false;
  s.data.coins -= n;
  s.save();
  if (typeof document !== 'undefined') {
    const cc = document.getElementById('coin-count'); if (cc) cc.textContent = `${s.coins} coins`;
    const sc = document.getElementById('shop-coins'); if (sc) sc.textContent = String(s.coins);
  }
  return true;
}
export function addPoints(n) { state.points = Math.max(0, (state.points || 0) + Math.round(n)); saveMarket(); }

export function buyPlayer(id) {
  const prof = getProfile(id);
  if (!prof || prof.id === 'you') return { ok: false, reason: 'missing' };
  if (state.owned.includes(id)) return { ok: false, reason: 'owned' };
  if (coinsNow() < prof.price) return { ok: false, reason: 'coins' };
  spendCoins(prof.price);
  state.owned.push(id);
  state.owned = PLAYERS.map((p) => p.id).filter((pid) => state.owned.includes(pid));
  saveMarket();
  return { ok: true, player: prof };
}

export function selectPlayer(id) {
  if (!state.owned.includes(id)) return false;
  state.active = id;
  saveMarket();
  refreshActiveProfile();
  notifyMarket();
  return true;
}

export function openPack(packId) {
  const pack = PACKS.find((p) => p.id === packId);
  if (!pack) return { ok: false, reason: 'missing' };
  if (coinsNow() < pack.price) return { ok: false, reason: 'coins' };
  spendCoins(pack.price);
  let roll = Math.random();
  let rarity = 'bronze';
  for (const key of ['bronze', 'silver', 'gold', 'legend']) {
    if (roll < (pack.odds[key] || 0)) { rarity = key; break; }
    roll -= (pack.odds[key] || 0);
  }
  const pool = PLAYERS.filter((p) => p.rarity === rarity);
  const chosen = pool[Math.floor(Math.random() * pool.length)] || PLAYERS[1];
  let duplicate = state.owned.includes(chosen.id);
  let points = 0;
  if (duplicate) {
    points = RARITIES[rarity].dup;
    addPoints(points);
  } else {
    state.owned.push(chosen.id);
    state.owned = PLAYERS.map((p) => p.id).filter((pid) => state.owned.includes(pid));
  }
  state.packsOpened = (state.packsOpened || 0) + 1;
  saveMarket();
  return { ok: true, player: chosen, duplicate, points, rarity };
}

export function buyCleat(id) {
  const cleat = CLEATS.find((c) => c.id === id);
  if (!cleat) return { ok: false, reason: 'missing' };
  if (cleat.id === 'none') return { ok: false, reason: 'missing' };
  if (state.cleats.includes(id)) { state.cleat = id; saveMarket(); refreshActiveProfile(); notifyMarket(); return { ok: true, equipped: true }; }
  if (coinsNow() < cleat.price) return { ok: false, reason: 'coins' };
  spendCoins(cleat.price);
  state.cleats.push(id);
  state.cleats = CLEATS.map((c) => c.id).filter((cid) => state.cleats.includes(cid));
  state.cleat = id;
  saveMarket();
  refreshActiveProfile();
  return { ok: true, bought: true };
}

export function equipCleat(id) {
  if (!state.cleats.includes(id)) return false;
  state.cleat = id;
  saveMarket();
  refreshActiveProfile();
  notifyMarket();
  return true;
}

export function buyPoints(bundleId) {
  const bundle = POINT_BUNDLES.find((b) => b.id === bundleId);
  if (!bundle) return { ok: false, reason: 'missing' };
  if (coinsNow() < bundle.price) return { ok: false, reason: 'coins' };
  spendCoins(bundle.price);
  addPoints(bundle.qty);
  return { ok: true, qty: bundle.qty };
}

export function upgradeStat(id, statKey) {
  if (!state.owned.includes(id)) return { ok: false, reason: 'locked' };
  if (!['sho', 'pac', 'pas', 'tac'].includes(statKey)) return { ok: false, reason: 'stat' };
  if ((state.points || 0) < 1) return { ok: false, reason: 'points' };
  const up = state.upgrades[id] || (state.upgrades[id] = {});
  const lvl = up[statKey] || 0;
  if (lvl >= MAX_UPGRADE) return { ok: false, reason: 'max' };
  const prof = getProfile(id);
  const cleat = getCleat();
  const cleatBonus = (cleat.id !== 'none' && cleat.bonus[statKey]) || 0;
  if ((prof.stats[statKey] || 0) + lvl + cleatBonus >= 99) return { ok: false, reason: 'max' };
  up[statKey] = lvl + 1;
  state.points -= 1;
  saveMarket();
  refreshActiveProfile();
  notifyMarket();
  return { ok: true, stat: statKey, level: up[statKey] };
}

// ------------------------------------------------------------------ stat effects
function clamp01(v) { return Math.max(0, Math.min(1, v)); }
function triangle() { return Math.random() + Math.random() - 1; } // -1..1, centered on 0

export function shotErrorMax(sho) {
  const t = clamp01(((sho ?? 60) - 35) / (99 - 35));
  return 0.11 - 0.098 * t; // radians: weakest about 6.3 deg, best about 0.7 deg
}
export function shotErrorAngle(sho) { return triangle() * shotErrorMax(sho); }

export function passErrorMax(pas) {
  const t = clamp01(((pas ?? 60) - 35) / (99 - 35));
  return 0.078 - 0.068 * t; // weaker 4.5 deg, best about 0.6 deg
}
export function passErrorAngle(pas) { return triangle() * passErrorMax(pas); }

export function paceMult(pac) { return 0.95 + clamp01(((pac ?? 60) - 40) / 59) * 0.115; }
export function slideSpeedMult(tac) { return 0.92 + clamp01(((tac ?? 60) - 40) / 59) * 0.16; }
export function tackleReach(tac) { return 0.03 + clamp01(((tac ?? 60) - 40) / 59) * 0.30; }
export function slideCooldownFor(tac) { return 1.8 / (0.85 + clamp01(((tac ?? 60) - 40) / 59) * 0.30); }

function statsOf(p) {
  if (!p) return { sho: 60, pac: 60, pas: 60, tac: 60 };
  if (!p.stats) p.stats = baseStatsFor(p);
  return p.stats;
}
function baseStatsFor(p) {
  if (p.isKeeper) return { sho: 35, pac: 55, pas: 55, tac: 40 };
  const roleBase = p.role === 'def' ? 60 : p.role === 'mid' ? 62 : 64;
  const jitter = (p.index || 0) % 3;
  return {
    sho: roleBase - (p.role === 'def' ? 12 : 2) + jitter,
    pac: roleBase + 2 + (p.role === 'winger' ? 8 : 0),
    pas: roleBase + (p.role === 'mid' ? 6 : 0),
    tac: roleBase + (p.role === 'def' ? 10 : p.role === 'mid' ? 2 : -8) + jitter,
  };
}

// ------------------------------------------------------------------ apply selected player to the squad
const bootColor = new THREE.Color();
function applyCleatLook(p) {
  if (!p || !p.mats || !p.mats.boot) return;
  const cleat = getCleat();
  if (!p._bootCloned) { p.mats.boot = p.mats.boot.clone(); p._bootCloned = true; }
  bootColor.setHex(cleat.color).convertSRGBToLinear();
  p.mats.boot.color.copy(bootColor);
}

export function applyStrikerProfile(game) {
  if (!game) return;
  for (const p of game.all || []) statsOf(p);
  for (const arr of [game._benchHome, game._benchAway]) for (const p of arr || []) statsOf(p);
  const prof = activeProfile();
  const eff = effectiveStats(prof.id);
  const striker = (game.home || []).find((p) => p.team === 0 && p.index === 0) || (game.home && game.home[0]);
  if (striker) {
    striker.name = prof.name;
    striker.stats = eff;
    striker.profileId = prof.id;
    applyCleatLook(striker);
  }
  if (game.user) {
    if (!game.user.stats) game.user.stats = baseStatsFor(game.user);
    game.user.profileId = game.user.profileId || prof.id;
  }
}

function refreshActiveProfile() {
  const F = typeof window !== 'undefined' && window.__FLARE__;
  if (F && F.game) applyStrikerProfile(F.game);
  notifyMarket();
}

// ------------------------------------------------------------------ game wrappers
const baseCreatePlayers = Game.prototype._createPlayers;
Game.prototype._createPlayers = function (...args) {
  const res = baseCreatePlayers.apply(this, args);
  applyStrikerProfile(this);
  return res;
};

const baseStartMatch = Game.prototype.startMatch;
Game.prototype.startMatch = function (...args) {
  const res = baseStartMatch.apply(this, args);
  applyStrikerProfile(this);
  return res;
};

// Aiming: the stick says where the ball goes. No bending toward the ball.
Game.prototype._userAim = function () {
  const mx = this.input.moveX, my = this.input.moveY;
  const mag = Math.hypot(mx, my);
  if (mag > 0.25) return { x: my / mag, z: mx / mag };
  const f = this.user ? this.user.facing : 0;
  return { x: Math.cos(f), z: Math.sin(f) };
};

// User passes get a small angle error from the Passing stat.
const baseUserPass = Game.prototype._userPass;
Game.prototype._userPass = function (p, target, ax, az, power, along) {
  if (p && p.isUser) {
    const st = statsOf(p);
    const err = passErrorAngle(st.pas);
    const a = Math.atan2(az, ax) + err;
    p._lastPassError = err;
    return baseUserPass.call(this, p, target, Math.cos(a), Math.sin(a), power, along);
  }
  return baseUserPass.call(this, p, target, ax, az, power, along);
};

// User shots and headers: exact aim plus a small Shooting error. The ball
// direction ignores the foot contact normal and player side drift, so pointing
// at a corner sends the ball at that corner (or just past it for a weak shooter).
const baseApplyKick = Game.prototype._applyKickContact;
Game.prototype._applyKickContact = function (p, hit, isHeader) {
  const isPass = !isHeader && p && p.kickKind === 'pass';
  const isUser = !!(p && p.isUser && p.kickAim);
  let aimX = 0, aimZ = 0, isShot = false;
  if (isUser) {
    if (isPass) {
      aimX = p.kickAim.x; aimZ = p.kickAim.y;
    } else {
      const st = statsOf(p);
      const baseAng = Math.atan2(p.kickAim.y, p.kickAim.x);
      const err = shotErrorAngle(st.sho);
      const ang = baseAng + err;
      aimX = Math.cos(ang); aimZ = Math.sin(ang);
      p._lastShotError = err;
      p.facing = ang;
      p.kickAim.set(aimX, aimZ);
      isShot = true;
      if (this.aiStats && !isHeader) this.aiStats.userShots = (this.aiStats.userShots || 0) + 1;
    }
  }
  const res = baseApplyKick.call(this, p, hit, isHeader);
  if (isUser && (aimX !== 0 || aimZ !== 0)) {
    const b = this.ball;
    const hs = Math.hypot(b.vel.x, b.vel.z);
    if (hs > 0.01) {
      b.vel.x = aimX * hs;
      b.vel.z = aimZ * hs;
      // clean strike: no side spin, top spin aligned with the true ball path
      const power = isPass ? Math.max(0.16, Math.min(0.62, p.kickPower)) : Math.max(0.3, Math.min(1.0, p.kickPower));
      const top = isHeader
        ? 2.0 + Math.max(0.5, Math.min(1.0, p.ai.headerPower || 0.72)) * 6.5
        : isPass ? 2.0 + power * 3.0 : 2.5 + power * 6.5;
      b.omega.set(aimZ * top, 0, -aimX * top);
    }
  }
  return res;
};

// Pace: the controlled player runs faster or slower from their Pace stat.
const basePlayerUpdate = Player.prototype.update;
Player.prototype.update = function (dt) {
  let saved = 0, changed = false;
  if (this.isUser && this.stats) {
    const mult = paceMult(this.stats.pac);
    if (Math.abs(mult - 1) > 0.001) {
      saved = this.moveSpeed;
      this.moveSpeed = saved * mult;
      changed = true;
    }
  }
  const res = basePlayerUpdate.call(this, dt);
  if (changed) this.moveSpeed = saved;
  return res;
};

// Tackling: faster slide, longer reach on the ball and faster recovery.
const baseStartSlide = Player.prototype.startSlide;
Player.prototype.startSlide = function (dirX, dirZ) {
  const ok = baseStartSlide.call(this, dirX, dirZ);
  if (!ok) return ok;
  if (this.isUser) {
    const st = statsOf(this);
    const t = clamp01(((st.tac ?? 60) - 40) / 59);
    const boost = (slideSpeedMult(st.tac) - 1) * 10.4;
    this.vel.x += this.slideDir.x * boost;
    this.vel.y += this.slideDir.y * boost;
    this.slideCooldown = slideCooldownFor(st.tac);
    this._tackleReach = tackleReach(st.tac);
    this._tackleAssist = false;
  } else {
    this._tackleReach = 0;
  }
  return ok;
};

function closestOnSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 1e-9 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = Math.max(0, Math.min(1, t));
  const cx = ax + dx * t, cz = az + dz * t;
  return { d: Math.hypot(px - cx, pz - cz), cx, cz };
}

const baseSlideSweeps = Game.prototype._handleSlideSweeps;
Game.prototype._handleSlideSweeps = function (...args) {
  if (this.phase === 'play' && !this.setPiece) {
    const b = this.ball;
    if (b && b.pos.y < 0.98) {
      for (const p of this.all) {
        if (!p.isUser || p.state !== 'slide' || p.slideHitBall) continue;
        const reach = p._tackleReach || 0;
        if (reach <= 0.01) continue;
        const ax = p._prevX ?? p.pos.x, az = p._prevZ ?? p.pos.y;
        const bx = p.pos.x, bz = p.pos.y;
        const c = closestOnSeg(b.pos.x, b.pos.z, ax, az, bx, bz);
        const baseR = R + 0.5;
        const maxR = baseR + reach;
        if (c.d >= baseR - 0.02 && c.d <= maxR) {
          const ux = (b.pos.x - c.cx) / c.d, uz = (b.pos.z - c.cz) / c.d;
          const pull = c.d - (baseR - 0.04);
          b.pos.x -= ux * pull; b.pos.z -= uz * pull;
          if (b.syncMesh) b.syncMesh();
        }
      }
    }
  }
  return baseSlideSweeps.apply(this, args);
};

if (typeof window !== 'undefined') {
  window.__flareStats = {
    state, PLAYERS, CLEATS, PACKS, RARITIES,
    effectiveStats, overallFor, shotErrorMax, passErrorMax, paceMult, tackleReach,
    buyPlayer, selectPlayer, openPack, buyCleat, equipCleat, buyPoints, upgradeStat,
  };
}
