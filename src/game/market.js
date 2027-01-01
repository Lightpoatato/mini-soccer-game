// Club Market UI: player collection, packs, cleats and upgrade points.
// Opens from the main menu as its own overlay, so it does not change the kit shop.
import {
  state, PLAYERS, CLEATS, PACKS, RARITIES, POINT_BUNDLES, MAX_UPGRADE,
  getProfile, getCleat, overallOf, effectiveStats, activeProfile, activeStats, overallFor,
  getUpgrades, coinsNow, buyPlayer, selectPlayer, openPack, buyCleat, equipCleat,
  buyPoints, upgradeStat,
} from './stats.js';
import './market.css';

const STAT_KEYS = ['sho', 'pac', 'pas', 'tac'];
const STAT_LABELS = { sho: 'SHO', pac: 'PAC', pas: 'PAS', tac: 'TAC' };
const TAB_NOTES = {
  players: 'Pick one player for your next match. Aim decides the shot. Shooting, Pace, Passing and Tackling change your errors and reach.',
  packs: 'Packs give one random player. If you already own that player, it turns into upgrade points.',
  cleats: 'Cleats add bonus stats to your active player. Buy one and it is equipped at once.',
  train: 'Spend upgrade points to add +1 to a stat. Max +12 per stat.',
};

let ui = {};
let tab = 'players';
let message = '';
let messageKind = '';
let lastPack = null;

function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function setMsg(text, kind = '') { message = text; messageKind = kind; }
function statLine(label, value) {
  return `<span class="pc-stat"><span>${label}</span><b>${value}</b></span>`;
}
function statMini(st) {
  return STAT_KEYS.map((k) => statLine(STAT_LABELS[k], st[k])).join('');
}
// Base stats plus training, without cleat bonuses (used on the market cards).
function trainedStats(id) {
  const prof = getProfile(id);
  const up = getUpgrades(id);
  const out = {};
  for (const k of STAT_KEYS) out[k] = Math.min(99, (prof.stats[k] || 0) + (up[k] || 0));
  return out;
}
function rarityLabel(key) { return (RARITIES[key] || RARITIES.bronze).label; }
function bonusChips(bonus) {
  return STAT_KEYS.filter((k) => bonus && bonus[k]).map((k) => `<span class="cleat-chip">+${bonus[k]} ${STAT_LABELS[k]}</span>`).join('');
}

// ---------------------------------------------------------------- menu pieces
function ensureMenuUI() {
  if (typeof document === 'undefined') return;
  if (document.getElementById('hub-root')) return;
  const actions = document.querySelector('#menu .menu-actions');
  if (!actions) return;

  if (!document.getElementById('btn-market')) {
    const btn = document.createElement('button');
    btn.id = 'btn-market';
    btn.type = 'button';
    btn.className = 'btn btn-ghost shop-open market-open';
    btn.innerHTML = '<span class="btn-icon">🛒</span> MARKET';
    btn.addEventListener('click', (e) => { e.preventDefault(); openMarket('players'); });
    const shopBtn = actions.querySelector('#btn-shop');
    if (shopBtn) actions.insertBefore(btn, shopBtn); else actions.appendChild(btn);
  }

  if (!document.getElementById('striker-card')) {
    const card = document.createElement('div');
    card.id = 'striker-card';
    card.className = 'striker-card';
    card.innerHTML =
      '<div class="striker-head"><span class="striker-label">YOUR STRIKER</span><span id="striker-ovr" class="striker-ovr"></span></div>' +
      '<div id="striker-name" class="striker-name"></div>' +
      '<div id="striker-stats" class="striker-stats"></div>' +
      '<button id="btn-change-player" class="striker-change" type="button">CHANGE</button>';
    const cup = actions.querySelector('#cup-card');
    if (cup) actions.insertBefore(card, cup); else actions.appendChild(card);
    card.querySelector('#btn-change-player').addEventListener('click', (e) => {
      e.preventDefault(); e.stopPropagation();
      openMarket('players');
    });
  }
  syncStrikerCard();
}

function syncStrikerCard() {
  if (typeof document === 'undefined') return;
  const prof = activeProfile();
  const st = activeStats();
  const ovr = overallOf(st);
  const nameEl = document.getElementById('striker-name');
  const ovrEl = document.getElementById('striker-ovr');
  const statsEl = document.getElementById('striker-stats');
  if (nameEl) nameEl.textContent = prof.name;
  if (ovrEl) ovrEl.innerHTML = `<b>${ovr}</b> OVR`;
  if (statsEl) statsEl.innerHTML = STAT_KEYS.map((k) => `<span class="striker-stat">${STAT_LABELS[k]} <b>${st[k]}</b></span>`).join('');
}

// ---------------------------------------------------------------- market overlay
function ensureUI() {
  if (typeof document === 'undefined' || ui.ready) return;
  ensureMenuUI();
  const root = document.createElement('div');
  root.id = 'market';
  root.className = 'overlay modal-overlay market-overlay hidden';
  root.innerHTML =
    '<div class="modal market-modal">' +
      '<div class="market-head"><div><div class="eyebrow">CLUB MARKET</div><h2>MARKET</h2></div>' +
        '<div class="market-wallets"><span class="shop-wallet">COINS <b id="market-coins">0</b></span>' +
        '<span class="shop-wallet points-wallet">POINTS <b id="market-points">0</b></span></div></div>' +
      '<div id="market-tabs" class="segmented market-tabs">' +
        '<button class="quality-btn" data-mtab="players">PLAYERS</button>' +
        '<button class="quality-btn" data-mtab="packs">PACKS</button>' +
        '<button class="quality-btn" data-mtab="cleats">CLEATS</button>' +
        '<button class="quality-btn" data-mtab="train">TRAIN</button>' +
      '</div>' +
      '<div id="market-body" class="market-body"></div>' +
      '<p id="market-note" class="panel-note market-note"></p>' +
      '<div class="modal-actions row"><button id="btn-market-close" class="btn btn-ghost" type="button">BACK</button></div>' +
      '<div id="pack-reveal" class="pack-reveal hidden"></div>' +
    '</div>';
  document.body.appendChild(root);
  ui.root = root;
  ui.coins = root.querySelector('#market-coins');
  ui.points = root.querySelector('#market-points');
  ui.tabs = root.querySelector('#market-tabs');
  ui.body = root.querySelector('#market-body');
  ui.note = root.querySelector('#market-note');
  ui.reveal = root.querySelector('#pack-reveal');
  root.addEventListener('click', handleClick);
  ui.ready = true;
  syncWallet();
  renderMarket();
}

function syncWallet() {
  if (!ui.ready) return;
  ui.coins.textContent = String(coinsNow());
  ui.points.textContent = String(state.points || 0);
  const cc = document.getElementById('coin-count'); if (cc) cc.textContent = `${coinsNow()} coins`;
  const sc = document.getElementById('shop-coins'); if (sc) sc.textContent = String(coinsNow());
  syncStrikerCard();
}

export function openMarket(startTab = 'players') {
  ensureUI();
  tab = startTab || 'players';
  setMsg('');
  hideReveal();
  ui.root.classList.remove('hidden');
  syncWallet();
  renderMarket();
}

export function closeMarket() {
  if (!ui.ready) return;
  ui.root.classList.add('hidden');
  hideReveal();
}

function hideReveal() {
  if (!ui.ready) return;
  lastPack = null;
  ui.reveal.classList.add('hidden');
  ui.reveal.innerHTML = '';
}

function showReveal(res) {
  lastPack = res;
  const prof = res.player;
  const rarity = res.rarity || prof.rarity;
  const st = trainedStats(prof.id);
  const ovr = overallOf(st);
  ui.reveal.innerHTML =
    `<div class="pr-inner"><div class="pr-eyebrow">${res.duplicate ? 'DUPLICATE PLAYER' : 'NEW PLAYER!'}</div>` +
    `<div class="pr-card rarity-${rarity}">` +
      `<div class="pr-top"><span>${rarityLabel(rarity)}</span><span>${ovr} OVR</span></div>` +
      `<div class="pr-name">${esc(prof.name)}</div><div class="pr-title">${esc(prof.title)}</div>` +
      `<div class="pr-stats">${statMini(st)}</div>` +
    '</div>' +
    `<p class="pr-note">${res.duplicate
      ? `Already owned. Converted to +${res.points} upgrade point${res.points === 1 ? '' : 's'}.`
      : 'Added to your collection. Select this player before your next match.'}</p>` +
    '<div class="pr-actions">' +
      (res.duplicate ? '' : `<button class="shop-btn select" type="button" data-reveal-select="${prof.id}">SELECT PLAYER</button>`) +
      '<button class="shop-btn pr-ok" type="button" data-reveal-close="1">CONTINUE</button>' +
    '</div></div>';
  ui.reveal.classList.remove('hidden');
}

function renderTabs() {
  ui.tabs.querySelectorAll('[data-mtab]').forEach((b) => b.classList.toggle('active', b.dataset.mtab === tab));
}

function renderPlayers() {
  const cards = PLAYERS.map((prof) => {
    const owned = state.owned.includes(prof.id);
    const active = state.active === prof.id;
    const st = trainedStats(prof.id);
    const ovr = overallOf(st);
    let btn;
    if (active) btn = '<button class="shop-btn equipped" type="button" disabled>SELECTED</button>';
    else if (owned) btn = `<button class="shop-btn select" type="button" data-select="${prof.id}">SELECT</button>`;
    else btn = `<button class="shop-btn buy" type="button" data-buy-player="${prof.id}">BUY · ${prof.price}</button>`;
    return `<div class="player-card rarity-${prof.rarity}${active ? ' is-active' : ''}${owned ? ' is-owned' : ''}">` +
      `<div class="pc-top"><span class="pc-rarity">${rarityLabel(prof.rarity)}</span><span class="pc-ovr">${ovr} OVR</span></div>` +
      `<div class="pc-name">${esc(prof.name)}</div><div class="pc-title">${esc(prof.title)}</div>` +
      `<div class="pc-stats">${statMini(st)}</div>${btn}</div>`;
  }).join('');
  return `<div class="market-grid">${cards}</div>`;
}

function renderPacks() {
  const cards = PACKS.map((pack) => {
    const odds = ['bronze', 'silver', 'gold', 'legend'].map((r) => {
      const pct = Math.round((pack.odds[r] || 0) * 100);
      return pct > 0 ? `<span class="pack-odd rarity-${r}">${pct}% ${rarityLabel(r)}</span>` : '';
    }).join('');
    return `<div class="pack-card ${pack.id}">` +
      `<div class="pack-art">${pack.id === 'gold' ? '🏆' : pack.id === 'silver' ? '🥈' : '📦'}</div>` +
      `<div class="pc-top"><span class="pc-name">${pack.name}</span><span class="pack-price">${pack.price} COINS</span></div>` +
      `<div class="shop-blurb">${pack.blurb}</div><div class="pack-odds">${odds}</div>` +
      `<button class="shop-btn buy" type="button" data-open-pack="${pack.id}">OPEN PACK · ${pack.price}</button></div>`;
  }).join('');
  return `<div class="market-grid">${cards}</div>`;
}

function renderCleats() {
  const cards = CLEATS.map((cleat) => {
    const owned = state.cleats.includes(cleat.id);
    const equipped = state.cleat === cleat.id;
    let btn;
    if (equipped) btn = '<button class="shop-btn equipped" type="button" disabled>EQUIPPED</button>';
    else if (owned) btn = `<button class="shop-btn select" type="button" data-equip-cleat="${cleat.id}">EQUIP</button>`;
    else btn = `<button class="shop-btn buy" type="button" data-buy-cleat="${cleat.id}">BUY · ${cleat.price}</button>`;
    return `<div class="player-card cleat-card${equipped ? ' is-equipped is-active' : ''}">` +
      `<div class="cleat-preview" style="--cc:${cleat.css}"><i></i></div>` +
      `<div class="pc-top"><span class="pc-name">${esc(cleat.name)}</span><span class="pack-price">${cleat.price ? `${cleat.price} COINS` : 'OWNED'}</span></div>` +
      `<div class="shop-blurb">${esc(cleat.blurb)}</div>` +
      `<div class="cleat-bonus">${cleat.id === 'none' ? '<span class="cleat-chip">NO BONUS</span>' : bonusChips(cleat.bonus)}</div>` +
      btn + '</div>';
  }).join('');
  return `<div class="market-grid">${cards}</div>`;
}

function renderTrain() {
  const cleat = getCleat();
  const cleatBonus = cleat.id === 'none' ? {} : cleat.bonus;
  const bundles = POINT_BUNDLES.map((b) =>
    `<button class="point-bundle" type="button" data-buy-points="${b.id}">+${b.qty} PT${b.qty > 1 ? 'S' : ''} · ${b.price} COINS</button>`).join('');
  const owned = PLAYERS.filter((p) => state.owned.includes(p.id));
  const cards = owned.map((prof) => {
    const eff = effectiveStats(prof.id);
    const ovr = overallOf(eff);
    const up = getUpgrades(prof.id);
    const rows = STAT_KEYS.map((k) => {
      const lvl = up[k] || 0;
      const bonus = cleatBonus[k] || 0;
      const atMax = lvl >= MAX_UPGRADE || (prof.stats[k] || 0) + lvl + bonus >= 99;
      const noPts = (state.points || 0) < 1;
      const disabled = atMax || noPts;
      const label = atMax ? 'MAX' : '+1 · 1 PT';
      const lvlTxt = lvl ? ` <em>+${lvl}</em>` : '';
      return `<div class="ts-row"><label>${STAT_LABELS[k]}</label>` +
        `<div class="ts-bar"><i style="width:${eff[k]}%"></i></div>` +
        `<span class="ts-val">${eff[k]}${lvlTxt}</span>` +
        `<button class="up-btn" type="button" data-upgrade="${prof.id}:${k}"${disabled ? ' disabled' : ''}>${label}</button></div>`;
    }).join('');
    return `<div class="train-card rarity-${prof.rarity}">` +
      `<div class="tc-head"><span class="pc-rarity">${rarityLabel(prof.rarity)}</span><b>${esc(prof.name)}</b><span class="tc-ovr">${ovr} OVR</span></div>` +
      `<div class="train-stats">${rows}</div></div>`;
  }).join('');
  return `<div class="train-top"><div class="train-pts">UPGRADE POINTS: ${state.points || 0}` +
    '<small>Duplicates from packs give points. Buy more below.</small></div>' +
    `<div class="point-bundles">${bundles}</div></div>` +
    `<div class="train-grid">${cards}</div>`;
}

function renderMarket() {
  if (!ui.ready) return;
  renderTabs();
  if (tab === 'packs') ui.body.innerHTML = renderPacks();
  else if (tab === 'cleats') ui.body.innerHTML = renderCleats();
  else if (tab === 'train') ui.body.innerHTML = renderTrain();
  else ui.body.innerHTML = renderPlayers();
  ui.note.textContent = message || (TAB_NOTES[tab] || '');
  ui.note.classList.toggle('is-error', messageKind === 'error');
  ui.note.classList.toggle('is-good', messageKind === 'good');
  syncWallet();
}

function handleClick(e) {
  const t = e.target;
  if (t === ui.root) { closeMarket(); return; }
  if (t.closest('#btn-market-close')) { closeMarket(); return; }
  if (t.closest('[data-reveal-close]')) { hideReveal(); renderMarket(); return; }
  const rsel = t.closest('[data-reveal-select]');
  if (rsel) {
    const id = rsel.dataset.revealSelect;
    if (selectPlayer(id)) {
      const prof = getProfile(id);
      setMsg(`${prof.name} is your striker for the next match.`, 'good');
    }
    hideReveal();
    tab = 'players';
    renderMarket();
    return;
  }
  const mt = t.closest('[data-mtab]');
  if (mt) { tab = mt.dataset.mtab; setMsg(''); hideReveal(); renderMarket(); return; }

  const buyP = t.closest('[data-buy-player]');
  if (buyP) {
    const res = buyPlayer(buyP.dataset.buyPlayer);
    if (res.ok) setMsg(`Unlocked ${res.player.name}! Press SELECT to use them in your next match.`, 'good');
    else setMsg(res.reason === 'coins' ? 'Not enough coins. Play matches or win the Cup to earn more.' : 'You already own this player.', 'error');
    renderMarket();
    return;
  }
  const sel = t.closest('[data-select]');
  if (sel) {
    const id = sel.dataset.select;
    if (selectPlayer(id)) {
      const prof = getProfile(id);
      setMsg(`${prof.name} is your striker for the next match.`, 'good');
    }
    renderMarket();
    return;
  }
  const packBtn = t.closest('[data-open-pack]');
  if (packBtn) {
    const res = openPack(packBtn.dataset.openPack);
    if (res.ok) {
      setMsg('');
      renderMarket();
      showReveal(res);
    } else {
      setMsg('Not enough coins. Play matches or win the Cup to earn more.', 'error');
      renderMarket();
    }
    return;
  }
  const buyC = t.closest('[data-buy-cleat]');
  if (buyC) {
    const res = buyCleat(buyC.dataset.buyCleat);
    if (res.ok) {
      const cleat = getCleat(buyC.dataset.buyCleat);
      setMsg(`${cleat.name} bought and equipped.`, 'good');
    } else setMsg('Not enough coins for these cleats.', 'error');
    renderMarket();
    return;
  }
  const eqC = t.closest('[data-equip-cleat]');
  if (eqC) {
    if (equipCleat(eqC.dataset.equipCleat)) {
      const cleat = getCleat(eqC.dataset.equipCleat);
      setMsg(`${cleat.name} equipped.`, 'good');
    }
    renderMarket();
    return;
  }
  const buyPt = t.closest('[data-buy-points]');
  if (buyPt) {
    const res = buyPoints(buyPt.dataset.buyPoints);
    if (res.ok) setMsg(`+${res.qty} upgrade point${res.qty > 1 ? 's' : ''} added.`, 'good');
    else setMsg('Not enough coins for upgrade points.', 'error');
    renderMarket();
    return;
  }
  const up = t.closest('[data-upgrade]');
  if (up) {
    const [id, stat] = up.dataset.upgrade.split(':');
    const res = upgradeStat(id, stat);
    if (res.ok) {
      const prof = getProfile(id);
      setMsg(`${prof.name}: ${STAT_LABELS[stat]} +1. Now level ${res.level}.`, 'good');
    } else if (res.reason === 'points') setMsg('No upgrade points left. Open packs for duplicates or buy points below.', 'error');
    else if (res.reason === 'max') setMsg('That stat is already at the maximum.', 'error');
    renderMarket();
    return;
  }
}

// Keyboard guard while the market is open: Escape closes it and game hotkeys do not fire.
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    if (!ui.ready || ui.root.classList.contains('hidden')) return;
    if (e.code === 'Escape') { e.preventDefault(); closeMarket(); }
    e.stopImmediatePropagation();
  }, true);
  window.addEventListener('flare-market-change', () => {
    syncStrikerCard();
    if (ui.ready && !ui.root.classList.contains('hidden') && !lastPack) renderMarket();
  });
}

// Update the tutorial words to explain stick aim and the market.
function patchTutorial() {
  if (typeof document === 'undefined') return;
  const title = document.getElementById('tut-title');
  const text = document.getElementById('tut-text');
  if (!title || !text) return;
  const t = title.textContent.trim();
  if (t === 'SHOOT') {
    const want = 'With the ball, hold SHOOT to fill the power bar. Point the stick where you want the ball to go, then release. Better players aim closer to where you point.';
    if (text.textContent !== want) text.textContent = want;
  } else if (t === 'READY') {
    const want = 'Score more goals than Rivals. Earn coins for the Market: sign players, open packs, buy cleats and train your striker.';
    if (text.textContent !== want) text.textContent = want;
  }
}

function bootUI() {
  ensureUI();
  patchTutorial();
  const obs = new MutationObserver(patchTutorial);
  obs.observe(document.body, { subtree: true, childList: true, characterData: true });
  setInterval(() => {
    if (!document.getElementById('hub-root')) {
      if (!document.getElementById('btn-market')) ensureMenuUI();
      if (document.getElementById('btn-market') && !document.getElementById('striker-card')) ensureMenuUI();
    }
    if (document.getElementById('striker-card')) syncStrikerCard();
    if (ui.ready && !ui.root.classList.contains('hidden')) syncWallet();
  }, 900);
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootUI);
  else bootUI();
}

if (typeof window !== 'undefined') window.__flareMarket = { openMarket, closeMarket, get tab() { return tab; } };
