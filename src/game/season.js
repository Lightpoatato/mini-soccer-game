// Squad, stamina, substitutions and the Flare Cup season. Adds a small bench for
// each team, tiredness for every player, two substitutions per team in the
// second half, and a three-match cup with coin rewards and a trophy.
import { FIELD, TEAMS } from './constants.js';
import { Player } from './player.js';
import { Game } from './game.js';

const CUP_KEY = 'flare-cup-v1';
const BENCH_SIZE = 3;
const MAX_SUBS = 2;
const HALF_TIME = 60; // 2:00 match, second half after 60 seconds

// ---------------------------------------------------------------- cup state
function freshCup() { return { round: 0, points: 0, results: [], trophies: 0, done: false, champion: false }; }
let cup = freshCup();
try {
  const saved = JSON.parse(localStorage.getItem(CUP_KEY) || 'null');
  if (saved && typeof saved === 'object') {
    cup = freshCup();
    if (Number.isFinite(saved.round)) cup.round = Math.max(0, Math.min(2, saved.round | 0));
    if (Number.isFinite(saved.points)) cup.points = Math.max(0, saved.points | 0);
    if (Array.isArray(saved.results)) cup.results = saved.results.slice(-3).map(String);
    if (Number.isFinite(saved.trophies)) cup.trophies = Math.max(0, saved.trophies | 0);
    cup.done = !!saved.done;
    cup.champion = !!saved.champion;
  }
} catch (err) { /* storage blocked */ }
function saveCup() {
  try { localStorage.setItem(CUP_KEY, JSON.stringify(cup)); } catch (err) { /* ignore */ }
  if (typeof window !== 'undefined') {
    try { window.dispatchEvent(new Event('flare-cup-change')); } catch (err) { /* ignore */ }
  }
}
function resetCup() { cup = freshCup(); saveCup(); }

function ensureCupUI() {
  if (typeof document === 'undefined' || document.getElementById('cup-card')) return;
  if (document.getElementById('hub-root')) return;
  const actions = document.querySelector('#menu .menu-actions');
  if (!actions) return;
  const card = document.createElement('div');
  card.id = 'cup-card';
  card.className = 'cup-card';
  card.innerHTML =
    '<div class="cup-top"><span class="cup-title">🏆 FLARE CUP</span><span id="cup-status" class="cup-status"></span></div>' +
    '<div id="cup-dots" class="cup-dots"></div>' +
    '<button id="btn-new-cup" class="cup-reset" type="button">NEW CUP</button>';
  actions.appendChild(card);
  card.querySelector('#btn-new-cup').addEventListener('click', (e) => {
    e.preventDefault(); e.stopPropagation();
    resetCup(); syncCupUI();
  });
}
function syncCupUI() {
  if (typeof document === 'undefined') return;
  ensureCupUI();
  const status = document.getElementById('cup-status');
  const dots = document.getElementById('cup-dots');
  if (status) {
    status.textContent = cup.done
      ? (cup.champion ? `CHAMPIONS · ${cup.points} PTS` : `RUN OVER · ${cup.points} PTS`)
      : `MATCH ${cup.round + 1} OF 3 · ${cup.points} PTS`;
  }
  if (dots) {
    dots.innerHTML = [0, 1, 2].map((i) => {
      const r = cup.results[i];
      const cls = r === 'W' ? 'win' : r === 'D' ? 'draw' : r === 'L' ? 'lose' : 'todo';
      return `<i class="${cls}">${r || (i + 1)}</i>`;
    }).join('') + (cup.trophies ? `<span class="cup-trophies">🏆 ×${cup.trophies}</span>` : '');
  }
}

// ---------------------------------------------------------------- stamina + bench
const AI_DRAIN = 16; // seconds of hard running for a full AI stamina bar
const AI_REFILL = 24;

const baseCreatePlayers = Game.prototype._createPlayers;
Game.prototype._createPlayers = function (...args) {
  const res = baseCreatePlayers.apply(this, args);
  for (const p of this.all) p.stamina = 1;
  this._createBench();
  this.subsUsed = { 0: 0, 1: 0 };
  this._aiSubTimes = [66, 92];
  this._cupCounted = false;
  return res;
};

Game.prototype._createBench = function () {
  const defs = {
    0: [{ name: 'Finn', number: 17 }, { name: 'Otto', number: 18 }, { name: 'Remy', number: 19 }],
    1: [{ name: 'Cato', number: 17 }, { name: 'Nils', number: 18 }, { name: 'Yuri', number: 19 }],
  };
  const slotIdx = [1, 3, 6]; // winger, midfielder, defender
  const make = (team) => {
    const squad = team === 0 ? this.home : this.away;
    return defs[team].slice(0, BENCH_SIZE).map((d, k) => {
      const tpl = squad[slotIdx[k]] || squad[1];
      const p = new Player(this.scene, {
        team, index: tpl.index, role: tpl.role, kit: tpl.kit, name: d.name, number: d.number,
        isUser: false, skin: parseInt((tpl.skinCss || '#d9a37a').slice(1), 16), skinCss: tpl.skinCss,
        hair: 0x24160f, boot: 0x101522, hairStyle: k % 4, numberColor: '#fff6e6',
        fabricNormal: this.textures.fabric, blobTexture: this.textures.blob, sssLight: this.sssLight,
        lowDetail: this.lowDetail, x: -70, z: -70, facing: 0,
      });
      p.root.visible = false;
      if (p.blob) p.blob.visible = false;
      p.bench = true;
      p.benchIn = false;
      p.stamina = 1;
      p.index = tpl.index;
      p.role = tpl.role;
      p.homeSlot = tpl.homeSlot;
      p.numberColor = '#fff6e6';
      return p;
    });
  };
  this._benchHome = make(0);
  this._benchAway = make(1);
  this.bench = { 0: [...this._benchHome], 1: [...this._benchAway] };
};

function resetSubs(game) {
  // hide and restore every bench player
  for (const p of [...(game._benchHome || []), ...(game._benchAway || [])]) {
    p.root.visible = false;
    if (p.blob) p.blob.visible = false;
    p.bench = true; p.benchIn = false; p.stamina = 1; p.sentOff = false;
    p.resetTo(-70, -70, 0, 'idle');
    p.root.visible = false; if (p.blob) p.blob.visible = false;
  }
  game.bench = { 0: [...(game._benchHome || [])], 1: [...(game._benchAway || [])] };
  // restore the original 11 for both teams (sent-off and subbed players return)
  if (game._rosterHome && game._rosterAway) {
    for (const p of [...game._rosterHome, ...game._rosterAway]) {
      p.sentOff = false; p.yellow = false; p._fouls = 0; p.benchIn = false; p.stamina = 1;
      p.root.visible = true;
      if (p.blob) p.blob.visible = true;
      if (!p.root.parent) game.scene.add(p.root);
      if (p.blob && !p.blob.parent) game.scene.add(p.blob);
    }
    game.home = [...game._rosterHome];
    game.away = [...game._rosterAway];
    game.all = [...game.home, ...game.away];
    for (const p of game.all) p.stamina = 1;
  }
  game.subsUsed = { 0: 0, 1: 0 };
  game._aiSubTimes = [66, 92];
  game.subsUsed = { 0: 0, 1: 0 };
}

Game.prototype.makeSub = function (team, outPlayer = null, auto = false) {
  if (this.modeId && this.modeId !== 'match') return { ok: false, reason: 'mode' };
  if (this.phase !== 'play' && this.phase !== 'kickoff' && this.phase !== 'paused') return { ok: false, reason: 'phase' };
  if (this.elapsed < HALF_TIME) return { ok: false, reason: 'second half' };
  if ((this.subsUsed[team] || 0) >= MAX_SUBS) return { ok: false, reason: 'limit' };
  const list = team === 0 ? this.home : this.away;
  const bench = this.bench[team].filter((p) => p.bench && !p.sentOff);
  if (!bench.length) return { ok: false, reason: 'no bench' };
  let out = outPlayer;
  if (!out) {
    const cands = list.filter((p) => !p.isKeeper && !p.sentOff && p !== this.user && (p.stamina ?? 1) < 0.999);
    cands.sort((a, b) => (a.stamina ?? 1) - (b.stamina ?? 1));
    out = cands[0] || null;
  }
  if (!out || out.isKeeper || out.sentOff || out === this.user) return { ok: false, reason: 'no tired player' };
  if (auto && (out.stamina ?? 1) > 0.72) return { ok: false, reason: 'fresh' };
  const inP = bench.find((p) => p.role === out.role) || bench[0];
  // remove from bench
  const bi = this.bench[team].indexOf(inP); if (bi >= 0) this.bench[team].splice(bi, 1);
  inP.bench = false; inP.benchIn = true;
  inP.team = team;
  inP.index = out.index; inP.role = out.role; inP.homeSlot = out.homeSlot;
  inP.isKeeper = false;
  const kit = team === 0 ? this.homeKit : this.awayKit;
  if (kit && inP.setKit) inP.setKit(kit);
  inP.root.visible = true;
  if (inP.blob) inP.blob.visible = true;
  inP.resetTo(out.pos.x, out.pos.y, out.facing, 'idle');
  inP.stamina = 1;
  inP.ai.think = 0.1; inP.ai.intent = 'none'; inP.ai.passTarget = null; inP.ai.cooldown = 0; inP.ai.kickCooldown = 0;
  // replace the tired player
  const li = list.indexOf(out); if (li >= 0) list[li] = inP;
  const ai = this.all.indexOf(out); if (ai >= 0) this.all[ai] = inP;
  out.root.visible = false;
  if (out.blob) out.blob.visible = false;
  if (out.ring) out.ring.visible = false;
  if (out.aimArrow) out.aimArrow.visible = false;
  out.benchIn = false; out.subbedOut = true;
  this.subsUsed[team]++;
  if (this.user === out && this._setUser) this._setUser(inP);
  showSubToast(`SUB · ${out.name} ➜ ${inP.name}${team === 0 ? '' : ' (RIVALS)'}`);
  return { ok: true, out: out.name, in: inP.name, team };
};

function showSubToast(text) {
  if (typeof document === 'undefined') return;
  let t = document.getElementById('sub-toast');
  if (!t) { t = document.createElement('div'); t.id = 'sub-toast'; t.className = 'sub-toast hidden'; document.body.appendChild(t); }
  t.textContent = text;
  t.classList.remove('hidden');
  clearTimeout(showSubToast.timer);
  showSubToast.timer = setTimeout(() => t.classList.add('hidden'), 1900);
}

function ensurePauseUI() {
  if (typeof document === 'undefined') return;
  let pause = document.getElementById('pause');
  let actions = pause && pause.querySelector('.modal-actions');
  if (actions && !document.getElementById('btn-subs')) {
    const btn = document.createElement('button');
    btn.id = 'btn-subs'; btn.className = 'btn btn-ghost'; btn.type = 'button';
    actions.insertBefore(btn, actions.querySelector('#btn-restart'));
    btn.addEventListener('click', () => {
      const g = window.__FLARE__ && window.__FLARE__.game;
      if (!g) return;
      const res = g.makeSub(0);
      if (!res.ok && typeof window !== 'undefined') {
        const el = document.getElementById('pause-note');
        if (el) el.textContent = res.reason === 'second half' ? 'Substitutions open in the second half.' : res.reason === 'limit' ? 'No substitutions left.' : 'No tired player to replace.';
      }
      syncPauseUI();
    });
    const note = document.createElement('p');
    note.id = 'pause-note'; note.className = 'panel-note pause-note';
    actions.appendChild(note);
  }
  let subs = document.getElementById('btn-subs');
  if (subs && !subs.dataset.ready) subs.dataset.ready = '1';
  // Refresh the button as soon as the pause panel opens.
  if (pause && !pause._subsObserver) {
    pause._subsObserver = new MutationObserver(() => {
      if (!pause.classList.contains('hidden')) syncPauseUI();
    });
    pause._subsObserver.observe(pause, { attributes: true, attributeFilter: ['class'] });
  }
}

function syncPauseUI() {
  if (typeof document === 'undefined') return;
  ensurePauseUI();
  const btn = document.getElementById('btn-subs');
  if (!btn) return;
  const g = window.__FLARE__ && window.__FLARE__.game;
  if (!g) return;
  const left = MAX_SUBS - (g.subsUsed?.[0] || 0);
  const secondHalf = g.elapsed >= HALF_TIME;
  const mode = g.modeId || 'match';
  if (mode !== 'match') {
    btn.textContent = mode === 'street' ? 'NO SUBS · 5V5' : 'NO SUBS · CHALLENGE';
    btn.disabled = true;
    btn.classList.add('is-disabled');
    return;
  }
  btn.textContent = !secondHalf ? 'SUBS · 2ND HALF' : left > 0 ? `SUBSTITUTE · ${left} LEFT` : 'NO SUBS LEFT';
  btn.disabled = !secondHalf || left <= 0;
  btn.classList.toggle('is-disabled', btn.disabled);
}

// Player update wrapper: tired AI players lose a little top speed.
const basePlayerUpdate = Player.prototype.update;
Player.prototype.update = function (dt) {
  const p = this;
  let savedSpeed = 0, slowed = false;
  if (!p.isUser && p.moveActive && (p.stamina ?? 1) < 0.16) {
    savedSpeed = p.moveSpeed; slowed = true;
    p.moveSpeed = savedSpeed * 0.86;
  }
  const res = basePlayerUpdate.call(this, dt);
  if (slowed) p.moveSpeed = savedSpeed;
  return res;
};

// ---------------------------------------------------------------- step hooks
const baseStep = Game.prototype.step;
Game.prototype.step = function (dt) {
  const res = baseStep.call(this, dt);
  if (this.phase === 'play') {
    const u = this.user;
    if (u && !u.sentOff) u.stamina = this.stamina;
    for (const p of this.all) {
      if (p.isUser) continue;
      const st = p.state;
      if (st === 'run' && p.speed > 5.8) p.stamina = Math.max(0, (p.stamina ?? 1) - dt / AI_DRAIN);
      else p.stamina = Math.min(1, (p.stamina ?? 1) + dt / AI_REFILL);
    }
    // AI substitutions in the second half (11v11 League matches only)
    while ((!this.modeId || this.modeId === 'match') && this._aiSubTimes.length && this.elapsed >= this._aiSubTimes[0]) {
      this._aiSubTimes.shift();
      if ((this.subsUsed[1] || 0) < MAX_SUBS) this.makeSub(1, null, true);
    }
    // keep control on a player who is still on the pitch
    if (u && u.sentOff && this.home.length) {
      const repl = this.home.find((p) => !p.isKeeper && !p.sentOff);
      if (repl && this._setUser) this._setUser(repl);
    }
  }
  return res;
};

// ---------------------------------------------------------------- match flow + cup
function countCup(game) {
  if (game._cupCounted || !game._cupMatch) return;
  game._cupCounted = true;
  if (cup.done) return;
  const home = game.scores[0], away = game.scores[1];
  const win = home > away, draw = home === away;
  cup.results.push(win ? 'W' : draw ? 'D' : 'L');
  cup.points += win ? 3 : draw ? 1 : 0;
  let bonus = win ? 70 : draw ? 30 : 10;
  let finalLine = '';
  if (cup.round >= 2) {
    cup.done = true;
    cup.champion = cup.points >= 7;
    if (cup.champion) { cup.trophies++; bonus += 150; finalLine = ' 🏆 FLARE CUP CHAMPIONS! +150 bonus.'; }
    else finalLine = ` Cup run over: ${cup.points} points. 7 points wins the Cup.`;
  } else {
    cup.round++;
    finalLine = ` Cup match ${cup.round} of 3 done. ${cup.points} points.`;
  }
  let earned = 0;
  const shop = typeof window !== 'undefined' && window.__FLARE__ && window.__FLARE__.clubShop;
  if (shop) {
    const mult = shop.event === 'winter' ? 2 : 1;
    earned = shop.addCoins(bonus * mult);
    const cc = document.getElementById('coin-count'); if (cc) cc.textContent = `${shop.coins} coins`;
    const sc = document.getElementById('shop-coins'); if (sc) sc.textContent = String(shop.coins);
  }
  saveCup(); syncCupUI();
  const sub = typeof document !== 'undefined' && document.getElementById('end-sub');
  if (sub) sub.textContent += ` Cup bonus: +${earned || bonus} coins.${finalLine}`;
}

const baseFinish = Game.prototype.finishMatch;
Game.prototype.finishMatch = function (...args) {
  const before = this.phase;
  const res = baseFinish.apply(this, args);
  if (before !== 'ended' && this.phase === 'ended') countCup(this);
  return res;
};

const baseStartMatch = Game.prototype.startMatch;
Game.prototype.startMatch = function (...args) {
  if (this._cupMatch && cup.done) { resetCup(); syncCupUI(); }
  resetSubs(this);
  this._cupCounted = false;
  ensureCupUI(); syncCupUI();
  return baseStartMatch.apply(this, args);
};

// New match / menu resets: hide toast and refresh UI.
if (typeof window !== 'undefined') {
  const refresh = () => { ensureCupUI(); syncCupUI(); syncPauseUI(); };
  setInterval(refresh, 450);
  document.addEventListener('DOMContentLoaded', refresh);
  const baseEnterMenu = Game.prototype.enterMenu;
  Game.prototype.enterMenu = function (...args) {
    const res = baseEnterMenu.apply(this, args);
    refresh();
    return res;
  };
}

export { cup, syncCupUI, resetCup };
