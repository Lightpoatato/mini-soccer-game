// Gamepad support for the standard mapping (Xbox, PlayStation, Switch Pro and
// most USB pads in Chrome, Edge, Firefox and Safari):
//   Left stick / D-pad ........ move and aim
//   A (bottom face button) .... shoot (hold = power) or slide tackle
//   B (right face button) ..... pass or switch player
//   X (left face button) ...... switch player
//   RB / RT / LT .............. sprint
//   Start ..................... pause / resume
//   D-pad in menus ............ move the highlight, A selects, B goes back
const DEAD = 0.2;

function getPads() {
  if (typeof navigator === 'undefined' || typeof navigator.getGamepads !== 'function') return [];
  try { return Array.from(navigator.getGamepads()).filter(Boolean); } catch (err) { return []; }
}

export function connectedGamepad() {
  for (const gp of getPads()) if (gp && gp.connected !== false) return gp;
  return null;
}

export function pollGamepad() {
  const gp = connectedGamepad();
  if (!gp) return null;
  const val = (i) => {
    const b = gp.buttons && gp.buttons[i];
    if (!b) return 0;
    const v = typeof b === 'number' ? b : (b.value ?? (b.pressed ? 1 : 0));
    return v > 0.5 ? 1 : 0;
  };
  const ax = (gp.axes && gp.axes[0]) || 0;
  const ay = (gp.axes && gp.axes[1]) || 0;
  let x = Math.abs(ax) > DEAD ? ax : 0;
  let y = Math.abs(ay) > DEAD ? -ay : 0; // stick up is +y, same as the keyboard
  if (val(15)) x += 1;
  if (val(14)) x -= 1;
  if (val(12)) y += 1;
  if (val(13)) y -= 1;
  const len = Math.hypot(x, y);
  if (len > 1) { x /= len; y /= len; }
  return {
    id: gp.id || 'Gamepad',
    x, y,
    a: val(0), b: val(1), xBtn: val(2), yBtn: val(3),
    lb: val(4), rb: val(5), lt: val(6), rt: val(7),
    back: val(8), start: val(9),
    up: !!(val(12) || y > 0.55), down: !!(val(13) || y < -0.55),
    left: !!(val(14) || x < -0.55), right: !!(val(15) || x > 0.55),
    sprint: !!(val(5) || val(6) || val(7)),
  };
}

// ---------------------------------------------------------------- settings panel
function esc(s) { return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

function syncPadStatus() {
  if (typeof document === 'undefined') return;
  const el = document.getElementById('pad-status');
  if (!el) return;
  const gp = connectedGamepad();
  el.textContent = gp ? 'CONNECTED' : 'NOT CONNECTED';
  el.classList.toggle('on', !!gp);
  el.title = gp ? (gp.id || '') : '';
}

function ensurePadUI() {
  if (typeof document === 'undefined' || document.getElementById('gamepad-settings')) { syncPadStatus(); return; }
  const body = document.querySelector('#settings .settings-body');
  if (!body) return;
  const block = document.createElement('div');
  block.id = 'gamepad-settings';
  block.className = 'panel-block pad-block';
  block.innerHTML =
    '<div class="panel-label">GAMEPAD <span id="pad-status" class="pad-status">NOT CONNECTED</span></div>' +
    '<ul class="pad-list">' +
      '<li><span class="key-pill">Left stick</span> move and aim</li>' +
      '<li><span class="key-pill">A</span> shoot (hold = power) or slide</li>' +
      '<li><span class="key-pill">B</span> pass or switch player</li>' +
      '<li><span class="key-pill">X</span> switch player</li>' +
      '<li><span class="key-pill">RT</span> sprint</li>' +
      '<li><span class="key-pill">Start</span> pause / resume</li>' +
      '<li><span class="key-pill">D-pad</span> menus and movement</li>' +
    '</ul>' +
    '<p class="panel-note">Plug in a gamepad and press a button on it. In menus, the D-pad or left stick moves the highlight, A selects and B goes back. ' +
    'This uses the standard gamepad layout.</p>';
  body.appendChild(block);
  syncPadStatus();
}

if (typeof window !== 'undefined') {
  window.addEventListener('gamepadconnected', () => syncPadStatus());
  window.addEventListener('gamepaddisconnected', () => syncPadStatus());
  document.addEventListener('DOMContentLoaded', ensurePadUI);
  if (document.readyState !== 'loading') ensurePadUI();
  window.__flareGamepad = { poll: pollGamepad, connected: connectedGamepad, refresh: syncPadStatus };
}
