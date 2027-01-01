// Keyboard bindings: stored in localStorage and edited in Settings. One action
// can hold several keys (the defaults keep the old alternates). Picking a new
// key swaps it with any action that already uses it.

const KEY = 'flare-keys-v1';

export const BIND_ACTIONS = [
  { id: 'up', label: 'MOVE UP' },
  { id: 'down', label: 'MOVE DOWN' },
  { id: 'left', label: 'MOVE LEFT' },
  { id: 'right', label: 'MOVE RIGHT' },
  { id: 'shoot', label: 'SHOOT / SLIDE' },
  { id: 'pass', label: 'PASS / SWITCH' },
  { id: 'sprint', label: 'SPRINT' },
  { id: 'switch', label: 'SWITCH PLAYER' },
  { id: 'pause', label: 'PAUSE' },
];

export const DEFAULT_BINDS = {
  up: ['KeyW', 'ArrowUp'],
  down: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  shoot: ['Space'],
  pass: ['KeyF', 'KeyX'],
  sprint: ['ShiftLeft', 'ShiftRight'],
  switch: ['KeyQ', 'Tab'],
  pause: ['Escape', 'KeyP'],
};

const SPECIAL = {
  Space: 'SPACE', ShiftLeft: 'L SHIFT', ShiftRight: 'R SHIFT', ControlLeft: 'L CTRL', ControlRight: 'R CTRL',
  AltLeft: 'L ALT', AltRight: 'R ALT', Escape: 'ESC', Enter: 'ENTER', NumpadEnter: 'NUM ENTER', Tab: 'TAB',
  Backspace: 'BACKSPACE', CapsLock: 'CAPS', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
  Backquote: '`', Minus: '-', Equal: '=', BracketLeft: '[', BracketRight: ']', Backslash: '\\', Semicolon: ';',
  Quote: "'", Comma: ',', Period: '.', Slash: '/', Delete: 'DEL', Home: 'HOME', End: 'END', PageUp: 'PG UP',
  PageDown: 'PG DN', Insert: 'INS', ContextMenu: 'MENU',
};

export function keyLabel(code) {
  if (!code) return '—';
  if (SPECIAL[code]) return SPECIAL[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `NUM ${code.slice(6)}`;
  return code.toUpperCase();
}

function loadBinds() {
  const saved = {};
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (raw && typeof raw === 'object') {
      for (const a of BIND_ACTIONS) {
        if (!Array.isArray(raw[a.id])) continue;
        const list = [];
        for (const c of raw[a.id]) {
          if (typeof c === 'string' && c.length > 0 && c.length < 32 && !list.includes(c)) list.push(c);
        }
        if (list.length) saved[a.id] = list;
      }
    }
  } catch (err) { /* private mode */ }
  const out = {};
  const used = new Set();
  // Saved keys win over the defaults.
  for (const a of BIND_ACTIONS) {
    if (!saved[a.id]) continue;
    const list = saved[a.id].filter((c) => !used.has(c));
    if (!list.length) continue;
    for (const c of list) used.add(c);
    out[a.id] = list;
  }
  // Actions without saved keys keep all their default keys (main key + alternates).
  for (const a of BIND_ACTIONS) {
    if (out[a.id]) continue;
    const list = DEFAULT_BINDS[a.id].filter((c) => !used.has(c));
    if (list.length) { out[a.id] = list; for (const c of list) used.add(c); }
  }
  // Anything still empty (all defaults taken) gets a spare key.
  for (const a of BIND_ACTIONS) {
    if (out[a.id]) continue;
    const spare = ['F1', 'F2', 'F3', 'F4', 'F5', 'F6', 'F7', 'F8', 'F9', 'F10', 'F11', 'F12', 'KeyZ', 'KeyC', 'KeyV', 'KeyB', 'KeyN', 'KeyM', 'Digit1', 'Digit2', 'Digit3', 'Digit4'];
    const pick = spare.find((c) => !used.has(c)) || DEFAULT_BINDS[a.id][0];
    out[a.id] = [pick];
    used.add(pick);
  }
  return out;
}

export const binds = loadBinds();

function saveBinds() { try { localStorage.setItem(KEY, JSON.stringify(binds)); } catch (err) { /* ignore */ } }
function notifyBinds() {
  if (typeof window !== 'undefined') {
    try { window.dispatchEvent(new CustomEvent('flare-keys-change')); } catch (err) { /* ignore */ }
  }
}

export function hasBind(action, code) { return !!(binds[action] && binds[action].includes(code)); }
export function boundActions(code) {
  const out = [];
  for (const a of BIND_ACTIONS) if (binds[a.id] && binds[a.id].includes(code)) out.push(a.id);
  return out;
}
export function keyText(action) { return (binds[action] || []).map(keyLabel).join(' / '); }

export function setBind(action, code) {
  if (!binds[action] || typeof code !== 'string' || !code) return false;
  const old = binds[action][0] || DEFAULT_BINDS[action][0];
  // Swap with any other action that already uses this key.
  for (const a of BIND_ACTIONS) {
    if (a.id === action) continue;
    const i = binds[a.id].indexOf(code);
    if (i < 0) continue;
    binds[a.id].splice(i, 1);
    if (!binds[a.id].length) binds[a.id] = [old];
  }
  binds[action] = [code];
  saveBinds();
  notifyBinds();
  return true;
}

export function resetBinds() {
  for (const a of BIND_ACTIONS) binds[a.id] = [...DEFAULT_BINDS[a.id]];
  saveBinds();
  notifyBinds();
}

// ---------------------------------------------------------------- UI
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

let capturing = null;
const ui = {};

function syncKeyButtons() {
  if (!ui.block) return;
  ui.block.querySelectorAll('[data-bind]').forEach((b) => {
    const id = b.dataset.bind;
    const on = capturing === id;
    b.classList.toggle('capturing', on);
    b.textContent = on ? 'PRESS A KEY…' : keyText(id);
  });
}

function endCapture() {
  if (!capturing) return;
  capturing = null;
  syncKeyButtons();
  if (document.activeElement && document.activeElement.classList.contains('keybind-btn')) document.activeElement.blur();
}

function startCapture(id) {
  capturing = id;
  syncKeyButtons();
}

function pills(action) { return binds[action].map((c) => `<span class="key-pill">${esc(keyLabel(c))}</span>`).join(' '); }

function syncHints() {
  if (typeof document === 'undefined') return;
  const hint = document.getElementById('desktop-hint');
  if (hint) {
    const kbds = (action) => `<kbd>${esc(keyLabel(binds[action][0]))}</kbd>`;
    hint.innerHTML =
      `<span>${kbds('up')}${kbds('left')}${kbds('down')}${kbds('right')} move</span>` +
      `<span>${kbds('shoot')} shoot <i>or slide</i></span>` +
      `<span>${kbds('sprint')} sprint</span>` +
      `<span>${kbds('pass')} pass / switch</span>` +
      `<span>${kbds('pause')} pause</span>`;
  }
  document.querySelectorAll('#settings .controls-card .ctrl-col').forEach((col) => {
    const label = col.querySelector('.panel-label');
    const ul = col.querySelector('ul');
    if (!label || !ul || !/KEYBOARD/i.test(label.textContent)) return;
    ul.innerHTML =
      `<li>${pills('up')} ${pills('left')} ${pills('down')} ${pills('right')} to move</li>` +
      `<li>${pills('shoot')} shoot (hold = power) or slide tackle</li>` +
      `<li>${pills('pass')} pass or switch player</li>` +
      `<li>${pills('sprint')} sprint</li>` +
      `<li>${pills('switch')} switch player without the ball</li>` +
      `<li>${pills('pause')} pause</li>`;
  });
}

function ensureUI() {
  if (typeof document === 'undefined' || ui.block) return;
  const body = document.querySelector('#settings .settings-body');
  if (!body) return;
  const block = document.createElement('div');
  block.id = 'keybind-settings';
  block.className = 'panel-block keybind-block';
  block.innerHTML =
    '<div class="panel-label">KEY BINDINGS</div>' +
    '<div class="keybind-grid">' +
      BIND_ACTIONS.map((a) => `<div class="keybind-row"><span class="keybind-label">${esc(a.label)}</span>` +
        `<button class="keybind-btn" type="button" data-bind="${a.id}">${esc(keyText(a.id))}</button></div>`).join('') +
    '</div>' +
    '<p class="panel-note">Click a key, then press the new key. Esc cancels. A key can only belong to one action.</p>' +
    '<div class="plus-row-end"><button class="btn btn-ghost plus-tut-btn" id="btn-reset-binds" type="button">RESET KEYS</button></div>';
  const plus = body.querySelector('#plus-settings');
  if (plus && plus.nextSibling) body.insertBefore(block, plus.nextSibling);
  else body.appendChild(block);
  ui.block = block;
  block.addEventListener('click', (e) => {
    const key = e.target.closest('[data-bind]');
    if (key) { startCapture(key.dataset.bind); return; }
    if (e.target.closest('#btn-reset-binds')) { endCapture(); resetBinds(); }
  });
  syncKeyButtons();
  syncHints();
}

if (typeof window !== 'undefined') {
  // Capture the next key while a binding button is waiting for input.
  window.addEventListener('keydown', (e) => {
    if (!capturing) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.repeat) return;
    if (e.code === 'Escape') { endCapture(); return; }
    if (e.ctrlKey || e.altKey || e.metaKey) return; // wait for a plain key
    const action = capturing;
    endCapture();
    setBind(action, e.code);
  }, true);
  window.addEventListener('pointerdown', (e) => {
    if (capturing && !(e.target && e.target.closest && e.target.closest('.keybind-btn'))) endCapture();
  }, true);
  window.addEventListener('flare-keys-change', () => {
    syncKeyButtons();
    syncHints();
  });
  document.addEventListener('DOMContentLoaded', ensureUI);
  if (document.readyState !== 'loading') ensureUI();
  window.__flareKeybinds = { binds, setBind, resetBinds, keyLabel, keyText };
}

export { ensureUI as ensureKeybindUI, syncHints };
