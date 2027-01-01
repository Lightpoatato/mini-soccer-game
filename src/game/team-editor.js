// Team editor: choose the starting XI from the players you own in the Market.
// Lineup picks are saved on this device and applied to the home squad on every
// match start. The goalkeeper stays automatic.
import { Game } from './game.js';
import {
  state, PLAYERS, getProfile, effectiveStats, overallOf, selectPlayer,
} from './stats.js';
import { openMarket } from './market.js';
import './team-editor.css';

const LINEUP_KEY = 'flare-lineup-v1';
const SLOT_META = [
  { pos: 'ST', name: 'Striker' },
  { pos: 'LW', name: 'Left wing' },
  { pos: 'RW', name: 'Right wing' },
  { pos: 'CM', name: 'Centre mid' },
  { pos: 'CM', name: 'Centre mid' },
  { pos: 'CM', name: 'Centre mid' },
  { pos: 'LB', name: 'Left back' },
  { pos: 'CB', name: 'Centre back' },
  { pos: 'CB', name: 'Centre back' },
  { pos: 'RB', name: 'Right back' },
];
const ROWS = [[0], [1, 2], [3, 4, 5], [6, 7, 8, 9]]; // GK (index 10) is drawn separately
const GK = { name: 'Nico', ovr: 62 };

function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }
function shortName(name) {
  const parts = String(name || '').trim().split(/\s+/);
  return (parts.length > 1 ? parts[parts.length - 1] : parts[0] || '').toUpperCase();
}

// ------------------------------------------------------------------ storage
function syncStriker(arr, active) {
  if (!state.owned.includes(active)) return arr;
  const i = arr.indexOf(active);
  if (i === 0) return arr;
  const old = arr[0] || null;
  if (i > 0) arr[i] = old;
  arr[0] = active;
  return arr;
}

function loadLineup() {
  const base = Array(10).fill(null);
  try {
    const raw = localStorage.getItem(LINEUP_KEY);
    if (raw) {
      const d = JSON.parse(raw);
      const src = Array.isArray(d?.slots) ? d.slots : Array.isArray(d) ? d : [];
      const used = new Set();
      for (let i = 0; i < 10; i++) {
        const id = src[i];
        if (typeof id === 'string' && state.owned.includes(id) && !used.has(id)) {
          base[i] = id; used.add(id);
        }
      }
    }
  } catch (err) { /* storage blocked */ }
  return syncStriker(base, state.active);
}

let lineup = loadLineup();
function saveLineup() {
  try { localStorage.setItem(LINEUP_KEY, JSON.stringify({ slots: lineup })); } catch (err) { /* ignore */ }
}
function notifyLineup() {
  if (typeof window !== 'undefined') {
    try { window.dispatchEvent(new CustomEvent('flare-lineup-change')); } catch (err) { /* ignore */ }
  }
}

export function getLineup() { return [...lineup]; }
export function getTeamOverall() {
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    let id = lineup[i];
    if (i === 0) id = id || state.active;
    if (id && state.owned.includes(id)) sum += overallOf(effectiveStats(id));
    else sum += 60;
  }
  return Math.round(sum / 10);
}
export function slotOfPlayer(id) { return lineup.indexOf(id); }

// Put a player into a slot. If the player is already in another slot, the two
// players swap places so no player is picked twice.
export function assignSlot(slot, id, opts = {}) {
  if (!Number.isInteger(slot) || slot < 0 || slot > 9) return false;
  if (!state.owned.includes(id)) return false;
  // The active striker always leads the line at ST.
  if (slot > 0 && id === state.active) return 'active';
  const arr = [...lineup];
  const prevIdx = arr.indexOf(id);
  const cur = arr[slot] || null;
  arr[slot] = id;
  if (prevIdx >= 0 && prevIdx !== slot) arr[prevIdx] = cur;
  lineup = arr;
  saveLineup();
  if (slot === 0 && !opts.skipSelect) {
    syncing = true;
    try { selectPlayer(id); } finally { syncing = false; }
  }
  applyLineup(typeof window !== 'undefined' ? window.__FLARE__?.game : null);
  notifyLineup();
  return true;
}

export function clearSlot(slot) {
  if (!Number.isInteger(slot) || slot <= 0 || slot > 9) return false;
  lineup[slot] = null;
  saveLineup();
  applyLineup(typeof window !== 'undefined' ? window.__FLARE__?.game : null);
  notifyLineup();
  return true;
}

// ------------------------------------------------------------------ apply to the match squad
export function applyLineup(game) {
  if (!game) return;
  const full = game._rosterHome || game.home;
  if (!full || !full.length) return;
  for (const p of full) {
    if (p._teOrigName === undefined) {
      p._teOrigName = p.name;
      p._teOrigStats = p.stats ? { ...p.stats } : null;
    }
  }
  for (let slot = 1; slot <= 9; slot++) {
    const p = full.find((q) => q.index === slot) || full[slot];
    if (!p || p.isKeeper) continue;
    const id = lineup[slot];
    if (id && state.owned.includes(id)) {
      const prof = getProfile(id);
      p.name = prof.name;
      p.stats = effectiveStats(id);
      p.profileId = id;
    } else {
      p.name = p._teOrigName;
      if (p._teOrigStats) p.stats = { ...p._teOrigStats };
      p.profileId = null;
    }
  }
  const p0 = full.find((q) => q.index === 0) || full[0];
  const id0 = lineup[0] || state.active;
  if (p0 && id0 && state.owned.includes(id0)) {
    const prof = getProfile(id0);
    p0.name = prof.name;
    p0.stats = effectiveStats(id0);
    p0.profileId = id0;
  }
}

const baseCreatePlayers = Game.prototype._createPlayers;
Game.prototype._createPlayers = function (...args) {
  const res = baseCreatePlayers.apply(this, args);
  for (const p of this.home || []) {
    if (p._teOrigName === undefined) {
      p._teOrigName = p.name;
      p._teOrigStats = p.stats ? { ...p.stats } : null;
    }
  }
  applyLineup(this);
  return res;
};

const baseStartMatch = Game.prototype.startMatch;
Game.prototype.startMatch = function (...args) {
  const res = baseStartMatch.apply(this, args);
  applyLineup(this);
  return res;
};

// ------------------------------------------------------------------ overlay UI
let ui = {};
let selectedSlot = 0;
let message = '';
let syncing = false;

const SLOT_ROWS = ROWS;

function ensureUI() {
  if (typeof document === 'undefined' || ui.ready) return;
  const root = document.createElement('div');
  root.id = 'team-editor';
  root.className = 'overlay modal-overlay hidden';
  root.innerHTML =
    '<div class="modal team-modal">' +
      '<div class="te-head"><div><div class="eyebrow">COMPETITIVE · STARTING XI</div><h2>TEAM EDITOR</h2></div>' +
        '<div class="te-ovr"><small>TEAM OVR</small><b id="te-ovr">--</b></div></div>' +
      '<p class="te-note">Pick a position, then choose one of your players. The goalkeeper is automatic. New players come from the Market.</p>' +
      '<div class="te-body">' +
        '<div class="te-pitch" id="te-pitch"></div>' +
        '<div class="te-side">' +
          '<div class="te-pick-head"><span id="te-slot-label">STRIKER</span><span id="te-slot-info"></span>' +
            '<button id="te-clear" class="te-clear" type="button">CLEAR</button></div>' +
          '<div class="te-players" id="te-players"></div>' +
        '</div>' +
      '</div>' +
      '<p class="te-msg" id="te-msg"></p>' +
      '<div class="modal-actions row"><button id="te-close" class="btn btn-ghost" type="button">BACK</button>' +
        '<button id="te-market" class="btn btn-ghost" type="button">OPEN MARKET</button></div>' +
    '</div>';
  document.body.appendChild(root);
  ui = {
    ready: true, root,
    pitch: root.querySelector('#te-pitch'), players: root.querySelector('#te-players'),
    ovr: root.querySelector('#te-ovr'), label: root.querySelector('#te-slot-label'),
    info: root.querySelector('#te-slot-info'), clear: root.querySelector('#te-clear'),
    msg: root.querySelector('#te-msg'),
  };
  root.addEventListener('click', onClick);
  window.addEventListener('keydown', (e) => {
    if (!ui.ready || ui.root.classList.contains('hidden')) return;
    if (e.code === 'Escape') { e.preventDefault(); closeTeamEditor(); }
    e.stopImmediatePropagation();
  }, true);
}

function slotName(i) {
  if (i === 10) return GK.name;
  const id = lineup[i] || (i === 0 ? state.active : null);
  if (!id) return '';
  return getProfile(id).name;
}

function slotHtml(i, meta) {
  const id = lineup[i] || (i === 0 ? state.active : null);
  const prof = id ? getProfile(id) : null;
  const ovr = prof ? overallOf(effectiveStats(prof.id)) : '--';
  const label = prof ? shortName(prof.name) : 'EMPTY';
  const cls = `te-slot${i === selectedSlot ? ' active' : ''}${prof ? ' has-player' : ''}`;
  return `<button type="button" class="${cls}" data-slot="${i}" aria-label="${meta.name}">` +
    `<small>${meta.pos}</small><b>${label}</b><em>${ovr}</em></button>`;
}

function renderEditor() {
  if (!ui.ready) return;
  const rows = SLOT_ROWS.map((row) =>
    `<div class="te-row">${row.map((i) => slotHtml(i, SLOT_META[i])).join('')}</div>`).join('');
  ui.pitch.innerHTML = rows +
    '<div class="te-row te-row-gk"><div class="te-slot is-gk is-locked"><small>GK</small><b>' + GK.name.toUpperCase() + '</b><em>AUTO</em></div></div>';
  ui.ovr.textContent = String(getTeamOverall());
  const sel = SLOT_META[selectedSlot];
  ui.label.textContent = `${sel.pos} · ${sel.name.toUpperCase()}`;
  const selId = lineup[selectedSlot] || (selectedSlot === 0 ? state.active : null);
  if (selId) {
    const p = getProfile(selId);
    ui.info.textContent = `${p.name} · ${overallOf(effectiveStats(p.id))} OVR`;
  } else {
    ui.info.textContent = 'Empty · default squad player';
  }
  ui.clear.classList.toggle('hidden', !lineup[selectedSlot] || selectedSlot === 0);
  const owned = PLAYERS.filter((p) => state.owned.includes(p.id));
  ui.players.innerHTML = owned.map((p) => {
    const slot = lineup.indexOf(p.id);
    const st = effectiveStats(p.id);
    const ovr = overallOf(st);
    const tag = slot >= 0 ? `<span class="te-tag${slot === selectedSlot ? ' here' : ''}">${SLOT_META[slot].pos}</span>` : '';
    return `<button type="button" class="te-pcard${slot === selectedSlot ? ' is-sel' : ''}" data-player="${p.id}">` +
      `<span class="te-pc-top"><b>${esc(p.name)}</b>${tag}</span>` +
      `<span class="te-pc-sub"><em>${ovr} OVR</em><span>${esc(p.title)}</span></span>` +
      `<span class="te-pc-stats">SHO ${st.sho} · PAC ${st.pac} · PAS ${st.pas} · TAC ${st.tac}</span></button>`;
  }).join('');
  ui.msg.textContent = message || 'Changes are saved on this device.';
  ui.msg.classList.toggle('is-good', !!message);
}

function onClick(e) {
  const slotBtn = e.target.closest('[data-slot]');
  if (slotBtn) {
    selectedSlot = Number(slotBtn.dataset.slot);
    message = '';
    renderEditor();
    return;
  }
  const playerBtn = e.target.closest('[data-player]');
  if (playerBtn) {
    const id = playerBtn.dataset.player;
    const res = assignSlot(selectedSlot, id);
    if (res === true) {
      const prof = getProfile(id);
      message = `${prof.name} is now your ${SLOT_META[selectedSlot].pos}.`;
      renderEditor();
    } else if (res === 'active') {
      message = `${getProfile(id).name} is your striker and always starts at ST.`;
      renderEditor();
    }
    return;
  }
  if (e.target.closest('#te-clear')) {
    if (clearSlot(selectedSlot)) {
      message = `${SLOT_META[selectedSlot].pos} uses the default squad player.`;
      renderEditor();
    }
    return;
  }
  if (e.target.closest('#te-market')) {
    closeTeamEditor();
    openMarket('players');
    return;
  }
  if (e.target.closest('#te-close') || e.target === ui.root) {
    closeTeamEditor();
  }
}

export function openTeamEditor() {
  if (typeof document === 'undefined') return;
  ensureUI();
  selectedSlot = 0;
  message = '';
  renderEditor();
  ui.root.classList.remove('hidden');
  const first = ui.root.querySelector('.te-slot');
  if (first) first.focus({ preventScroll: true });
}

export function closeTeamEditor() {
  if (!ui.ready) return;
  ui.root.classList.add('hidden');
}

function bootUI() {
  if (typeof document === 'undefined') return;
  ensureUI();
  window.addEventListener('flare-market-change', () => {
    if (!syncing && state.active && lineup[0] !== state.active) {
      syncing = true;
      try {
        const arr = [...lineup];
        const old = arr.indexOf(state.active);
        const prev0 = arr[0] || null;
        if (old > 0) arr[old] = prev0;
        arr[0] = state.active;
        lineup = arr;
        saveLineup();
      } finally { syncing = false; }
      applyLineup(window.__FLARE__?.game);
      notifyLineup();
    }
    if (ui.ready && !ui.root.classList.contains('hidden')) renderEditor();
  });
  window.addEventListener('flare-lineup-change', () => {
    if (ui.ready && !ui.root.classList.contains('hidden')) renderEditor();
  });
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bootUI);
  else bootUI();
}

if (typeof window !== 'undefined') {
  window.__flareTeamEditor = {
    open: openTeamEditor, close: closeTeamEditor, getLineup, assignSlot, clearSlot,
    getTeamOverall, slotOfPlayer, applyLineup,
  };
}
