// Shooting charge, aim line, power bar above the player, SHOOT button label,
// first-play tutorial, control/camera preferences, ball indicator and sound
// settings. Everything is injected from this module so the large entry script
// does not need to change.
import * as THREE from 'three';
import { FIELD } from './constants.js';
import { Game } from './game.js';
import { audio } from './audio.js';

const PREF_KEY = 'flare-prefs-v1';
const TUT_KEY = 'flare-tutorial-done';
const CHARGE_MAX = 0.9;

export const prefs = {
  lefty: false, bigButtons: false, shake: true, camera: 'normal',
  sound: true, volume: 0.65,
};
try {
  const saved = JSON.parse(localStorage.getItem(PREF_KEY) || '{}');
  for (const k of Object.keys(prefs)) if (saved[k] !== undefined) prefs[k] = saved[k];
  if (!['normal', 'high', 'wide'].includes(prefs.camera)) prefs.camera = 'normal';
} catch (err) { /* private mode */ }
function savePrefs() { try { localStorage.setItem(PREF_KEY, JSON.stringify(prefs)); } catch (err) { /* ignore */ } }

export function applyPrefs() {
  if (typeof document === 'undefined') return;
  document.body.classList.toggle('lefty', !!prefs.lefty);
  document.body.classList.toggle('big-buttons', !!prefs.bigButtons);
  document.body.classList.toggle('no-shake', !prefs.shake);
  audio.setEnabled(!!prefs.sound);
  audio.setVolume(prefs.volume);
  const g = typeof window !== 'undefined' && window.__FLARE__ && window.__FLARE__.game;
  if (g) { g.cameraPrefs = prefs.camera; g.noShake = !prefs.shake; if (g.camSnap !== undefined) g.camSnap = Math.max(g.camSnap, 0); }
}

// ---------------------------------------------------------------- UI injection
let el = {};
function makeEl(tag, id, cls, html = '') {
  const n = document.createElement(tag);
  if (id) n.id = id;
  if (cls) n.className = cls;
  n.innerHTML = html;
  return n;
}

function ensureUI() {
  if (typeof document === 'undefined' || el.ready) return;
  const body = document.body;

  // Power bar above the controlled player
  el.power = makeEl('div', 'shot-power', 'shot-power hidden',
    '<span class="sp-label">POWER</span><div class="sp-track"><i></i></div>');
  body.appendChild(el.power);

  // Ball off-screen indicator
  el.ball = makeEl('div', 'ball-indicator', 'ball-indicator hidden', '<span class="bi-arrow">➤</span><span class="bi-text">BALL</span>');
  body.appendChild(el.ball);

  // Card toast
  el.card = makeEl('div', 'card-toast', 'card-toast hidden', '<i class="card-shape"></i><span class="card-text"></span>');
  body.appendChild(el.card);

  // Substitution toast
  el.subToast = makeEl('div', 'sub-toast', 'sub-toast hidden');
  body.appendChild(el.subToast);

  // Tutorial overlay
  el.tut = makeEl('div', 'tutorial', 'overlay modal-overlay hidden',
    '<div class="modal tutorial-modal"><div class="eyebrow">HOW TO PLAY</div>' +
    '<div class="tut-icon" id="tut-icon">🕹</div><h2 id="tut-title">MOVE</h2>' +
    '<p id="tut-text" class="tut-text"></p><div class="tut-dots" id="tut-dots"></div>' +
    '<div class="modal-actions row"><button class="btn btn-ghost" id="btn-tut-skip">SKIP</button>' +
    '<button class="btn btn-primary" id="btn-tut-next">NEXT</button></div></div>');
  body.appendChild(el.tut);
  let tutStep = 0;
  let tutDone = null;
  const steps = [
    { icon: '🕹', title: 'MOVE', text: 'Drag the joystick on the left to run. The camera follows the ball and the player nearest to it.' },
    { icon: '⚽', title: 'SHOOT', text: 'With the ball, hold SHOOT to fill the power bar above your player. Release to strike the ball. Short tap = soft shot, long hold = full power.' },
    { icon: '🎯', title: 'PASS AND SWITCH', text: 'Point the gold arrow at a team mate and press PASS. Without the ball, the same button becomes SWITCH and takes the nearest team mate.' },
    { icon: '⚡', title: 'SPRINT', text: 'Hold SPRINT to run faster. The white bar on the button shows your stamina. It refills when you slow down.' },
    { icon: '🦵', title: 'SLIDE TACKLE', text: 'Without the ball, SHOOT becomes SLIDE. Time it to win the ball. A slide that hits the player and not the ball is a foul.' },
    { icon: '🏆', title: 'READY', text: 'Score more goals than Rivals. Win Cup matches and score goals to earn coins for kits in the shop.' },
  ];
  const renderTut = () => {
    const s = steps[tutStep];
    el.tut.querySelector('#tut-icon').textContent = s.icon;
    el.tut.querySelector('#tut-title').textContent = s.title;
    el.tut.querySelector('#tut-text').textContent = s.text;
    el.tut.querySelector('#tut-dots').innerHTML = steps.map((_, i) => `<i class="${i === tutStep ? 'on' : ''}"></i>`).join('');
    el.tut.querySelector('#btn-tut-next').textContent = tutStep === steps.length - 1 ? 'PLAY' : 'NEXT';
  };
  const closeTut = () => {
    el.tut.classList.add('hidden');
    try { localStorage.setItem(TUT_KEY, '1'); } catch (err) { /* ignore */ }
    const cb = tutDone; tutDone = null;
    if (cb) cb();
  };
  el.tut.querySelector('#btn-tut-skip').addEventListener('click', closeTut);
  el.tut.querySelector('#btn-tut-next').addEventListener('click', () => {
    if (tutStep >= steps.length - 1) { closeTut(); return; }
    tutStep++; renderTut();
  });
  const showTutorial = (onDone) => {
    tutStep = 0; tutDone = onDone || null; renderTut();
    el.tut.classList.remove('hidden');
  };
  window.__flareShowTutorial = showTutorial;

  // Hold the first match behind the tutorial on first play.
  const btnPlay = document.querySelector('#btn-play');
  if (btnPlay) {
    let bypass = false;
    btnPlay.addEventListener('click', (e) => {
      let done = false;
      try { done = localStorage.getItem(TUT_KEY) === '1'; } catch (err) { done = true; }
      if (done || bypass) return;
      e.preventDefault(); e.stopImmediatePropagation();
      showTutorial(() => { bypass = true; btnPlay.click(); bypass = false; });
    }, true);
  }

  // Rename KICK to SHOOT everywhere on screen, including the dynamic button.
  const renameLabels = () => {
    const btnKickKey = document.querySelector('#btn-kick-key');
    if (btnKickKey && btnKickKey.textContent.trim() === 'KICK') btnKickKey.textContent = 'SHOOT';
    const btnKick = document.querySelector('#btn-kick');
    if (btnKick) {
      const label = btnKick.getAttribute('aria-label') || '';
      if (/kick/i.test(label)) btnKick.setAttribute('aria-label', label.replace(/kick/ig, 'shoot'));
    }
    const hint = document.querySelector('#desktop-hint');
    if (hint && /KICK/.test(hint.textContent)) hint.innerHTML = hint.innerHTML.replace(/\bkick\b/gi, 'shoot');
  };
  renameLabels();
  const btnKickKey = document.querySelector('#btn-kick-key');
  if (btnKickKey) new MutationObserver(renameLabels).observe(btnKickKey, { childList: true, characterData: true, subtree: true });
  document.addEventListener('DOMContentLoaded', () => {
    renameLabels();
    const tip = document.querySelector('#settings .menu-tip');
    if (tip) tip.innerHTML = tip.innerHTML.replace(/\bKICK\b/g, 'SHOOT').replace(/\bkick\b/gi, 'shoot');
    document.querySelectorAll('#settings .key-pill').forEach((n) => { if (n.textContent.trim() === 'KICK') n.textContent = 'SHOOT'; });
  });
  const fixStatic = () => {
    document.querySelectorAll('#settings .key-pill').forEach((n) => { if (n.textContent.trim() === 'KICK') n.textContent = 'SHOOT'; });
    const tip = document.querySelector('#settings .menu-tip');
    if (tip && /KICK|kick/.test(tip.textContent)) tip.innerHTML = tip.innerHTML.replace(/\bKICK\b/g, 'SHOOT').replace(/\bkick\b/gi, 'shoot');
    document.querySelectorAll('#settings li').forEach((li) => {
      if (/KICK|kick/.test(li.textContent)) li.innerHTML = li.innerHTML.replace(/\bKICK\b/g, 'SHOOT').replace(/\bkick\b/gi, 'shoot');
    });
  };
  fixStatic();

  // Extra settings: camera, controls, sound and tutorial
  const settingsBody = document.querySelector('#settings .settings-body');
  if (settingsBody) {
    const block = makeEl('div', 'plus-settings', 'panel-block plus-settings');
    block.innerHTML =
      '<div class="panel-label">CAMERA ANGLE</div>' +
      '<div class="segmented plus-row" data-pref="camera">' +
      '<button class="quality-btn" data-cam="normal">Normal</button>' +
      '<button class="quality-btn" data-cam="high">High</button>' +
      '<button class="quality-btn" data-cam="wide">Wide</button></div>' +
      '<div class="panel-label plus-gap">CONTROLS</div>' +
      '<div class="segmented plus-row" data-pref="lefty">' +
      '<button class="quality-btn" data-lefty="0">Right thumb</button>' +
      '<button class="quality-btn" data-lefty="1">Left thumb</button></div>' +
      '<div class="plus-toggles">' +
      '<button class="quality-btn plus-toggle" data-toggle="bigButtons">BIG BUTTONS</button>' +
      '<button class="quality-btn plus-toggle" data-toggle="shake">CAMERA SHAKE</button>' +
      '<button class="quality-btn plus-toggle" data-toggle="sound">MATCH SOUND</button>' +
      '</div>' +
      '<p class="panel-note">Left thumb moves the joystick to the right side and the action buttons to the left. Camera shake off gives a steady view.</p>' +
      '<div class="plus-row-end"><button class="btn btn-ghost plus-tut-btn" id="btn-replay-tutorial">HOW TO PLAY</button></div>';
    settingsBody.appendChild(block);
    const syncSettingsUI = () => {
      block.querySelectorAll('[data-cam]').forEach((b) => b.classList.toggle('active', b.dataset.cam === prefs.camera));
      block.querySelectorAll('[data-lefty]').forEach((b) => b.classList.toggle('active', (b.dataset.lefty === '1') === !!prefs.lefty));
      block.querySelectorAll('[data-toggle]').forEach((b) => {
        const k = b.dataset.toggle;
        const on = k === 'shake' ? prefs.shake : !!prefs[k];
        b.classList.toggle('active', on);
        b.textContent = (k === 'shake' ? 'CAMERA SHAKE ' : k === 'sound' ? 'MATCH SOUND ' : 'BIG BUTTONS ') + (on ? 'ON' : 'OFF');
      });
    };
    block.addEventListener('click', (e) => {
      const cam = e.target.closest('[data-cam]');
      const lefty = e.target.closest('[data-lefty]');
      const tog = e.target.closest('[data-toggle]');
      if (cam) prefs.camera = cam.dataset.cam;
      else if (lefty) prefs.lefty = lefty.dataset.lefty === '1';
      else if (tog) {
        const k = tog.dataset.toggle;
        if (k === 'shake') prefs.shake = !prefs.shake; else prefs[k] = !prefs[k];
      } else if (e.target.closest('#btn-replay-tutorial')) {
        if (window.__flareShowTutorial) window.__flareShowTutorial(null);
        return;
      } else return;
      savePrefs(); syncSettingsUI(); applyPrefs();
      const g = window.__FLARE__ && window.__FLARE__.game;
      if (g && prefs.camera === 'wide') g.camSnap = false;
    });
    syncSettingsUI();
    window.__flareSyncPrefs = syncSettingsUI;
  }
  el.ready = true;
}
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', ensureUI);
  else ensureUI();
  applyPrefs();
}

// ---------------------------------------------------------------- aim line + power bar
let aimLine = null;
function ensureAimLine(game) {
  if (aimLine) return aimLine;
  const scene = game.scene;
  if (!scene) return null;
  const mat = new THREE.MeshBasicMaterial({
    color: 0x3dffe7, transparent: true, opacity: 0.72, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -5, side: THREE.DoubleSide,
  });
  const geo = new THREE.BufferGeometry();
  // shaft + arrow head, local +X is the aim direction, total length 2.6 m
  const verts = new Float32Array([
    0.55, 0, 0.09, 2.0, 0, 0.09, 0.55, 0, -0.09,
    2.0, 0, 0.09, 2.0, 0, -0.09, 0.55, 0, -0.09,
    2.0, 0, 0.38, 2.62, 0, 0.0, 2.0, 0, -0.38,
  ]);
  geo.setAttribute('position', new THREE.BufferAttribute(verts, 3));
  const mesh = new THREE.Mesh(geo, mat);
  mesh.layers.set(1); mesh.renderOrder = 6; mesh.visible = false;
  scene.add(mesh);
  aimLine = mesh;
  return aimLine;
}

const _proj = new THREE.Vector3();
const baseUpdateAimVisual = Game.prototype._updateAimVisual;
Game.prototype._updateAimVisual = function () {
  baseUpdateAimVisual.call(this);
  const u = this.user, line = ensureAimLine(this);
  if (!line) return;
  const inMatch = (this.phase === 'play' || this.phase === 'kickoff') && u && !u.sentOff;
  const b = this.ball;
  const near = u && b && Math.hypot(b.pos.x - u.pos.x, b.pos.z - u.pos.y) < 3.1 && b.pos.y < 1.3;
  const charging = !!(this._shotCharge && this._shotCharge.active);
  const show = inMatch && (near || charging) && u.state !== 'slide' && u.state !== 'celebrate' && !this.setPiece;
  line.visible =!!show;
  if (show) {
    const dir = charging && this._userAim ? this._userAim() : (this.aimDir || { x: Math.cos(u.facing), z: Math.sin(u.facing) });
    const ang = Math.atan2(dir.z, dir.x);
    const c = charging ? (this._shotCharge.t / CHARGE_MAX) : 0;
    const len = 0.9 + 0.35 * Math.min(1, c);
    line.position.set(u.pos.x, 0.056, u.pos.y);
    line.rotation.y = -ang;
    line.scale.set(len, 1, 1 + c * 0.45);
    line.material.color.setHex(c > 0.72 ? 0xffd27a : c > 0.3 ? 0xffb066 : 0x3dffe7);
    line.material.opacity = 0.62 + 0.3 * Math.min(1, c);
  }
};

// ---------------------------------------------------------------- shot charge
Game.prototype.requestKick = function () {
  if (this.phase !== 'play') return;
  const u = this.user;
  if (!u || !u.canKick) return;
  const hasBall = this.userHasBallNow ? this.userHasBallNow() : false;
  if (!hasBall) { this.pending.kick = true; return; }
  if (this._shotCharge && this._shotCharge.active) return;
  this._shotCharge = { active: true, t: 0 };
  this._queuedShotPower = 0.62;
};

function updateCharge(game, dt, pre) {
  const u = game.user;
  const c = game._shotCharge;
  if (!c || !c.active) return;
  if (game.phase !== 'play' || !u || u.sentOff || u.state === 'slide' || u.state === 'stumble' || u.state === 'celebrate') {
    c.active = false; return;
  }
  if (pre) {
    if (!game.input.kickHeld) {
      // released: hand one normal kick request to the base step, or head/volley
      // the ball if it is in the air near the player.
      c.active = false;
      game._queuedShotPower = 0.62 + 0.38 * Math.min(1, c.t / CHARGE_MAX);
      game._shotReleaseAt = c.t;
      if (game._tryAerialShot && game._tryAerialShot(game._queuedShotPower)) return;
      game.pending.kick = true;
      return;
    }
    c.t = Math.min(CHARGE_MAX, c.t + dt);
    u.kickPower = 0.62 + 0.38 * Math.min(1, c.t / CHARGE_MAX);
  }
}

const baseStep = Game.prototype.step;
Game.prototype.step = function (dt) {
  const wasCharging = !!(this._shotCharge && this._shotCharge.active);
  updateCharge(this, dt, true);
  const res = baseStep.call(this, dt);
  const u = this.user;
  if (u && this._queuedShotPower != null) {
    // if the base step started the kick this tick, use the charged power
    if (u.state === 'kick' && u.kickKind !== 'pass' && !this._shotPowerApplied) {
      u.kickPower = Math.max(u.kickPower, this._queuedShotPower);
      this._shotPowerApplied = true;
    }
  }
  if (!wasCharging && u && u.state !== 'kick') this._shotPowerApplied = false;
  if (u && u.state !== 'kick' && !(this._shotCharge && this._shotCharge.active)) this._queuedShotPower = null;
  return res;
};

const baseStartMatch = Game.prototype.startMatch;
Game.prototype.startMatch = function (...args) {
  this._shotCharge = null; this._queuedShotPower = null; this._shotPowerApplied = false;
  return baseStartMatch.apply(this, args);
};
const baseEnterMenu = Game.prototype.enterMenu;
Game.prototype.enterMenu = function (...args) {
  this._shotCharge = null; this._queuedShotPower = null; this._shotPowerApplied = false;
  return baseEnterMenu.apply(this, args);
};

// ---------------------------------------------------------------- per-frame visuals
const baseUpdateVisual = Game.prototype.updateVisual;
Game.prototype.updateVisual = function (dtReal) {
  this.cameraPrefs = prefs.camera;
  this.noShake = !prefs.shake;
  const res = baseUpdateVisual.call(this, dtReal);
  if (typeof document === 'undefined') return res;
  ensureUI();
  const u = this.user, cam = this.camera;
  cam.updateMatrixWorld(true);
  const charging = !!(this._shotCharge && this._shotCharge.active);
  const ch = charging ? Math.min(1, this._shotCharge.t / CHARGE_MAX) : 0;

  // power bar above the player
  if (el.power) {
    const showPower = charging && u && this.phase === 'play';
    el.power.classList.toggle('hidden', !showPower);
    if (showPower) {
      _proj.set(u.pos.x, 2.55 + u.airY, u.pos.y).project(cam);
      const x = (_proj.x * 0.5 + 0.5) * window.innerWidth;
      const y = (-_proj.y * 0.5 + 0.5) * window.innerHeight;
      el.power.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
      el.power.style.setProperty('--fill', ch.toFixed(3));
      el.power.classList.toggle('full', ch >= 0.985);
      el.power.classList.toggle('mid', ch > 0.45 && ch < 0.985);
    }
  }
  // ring + button hint while charging
  const btn = document.querySelector('#btn-kick');
  if (btn) {
    btn.classList.toggle('charging', charging);
    if (charging) btn.style.setProperty('--shot-deg', `${Math.round(ch * 360)}deg`);
  }
  const sub = document.querySelector('#btn-kick-sub');
  if (sub) {
    const holding = this.userHasBallNow ? this.userHasBallNow() : false;
    const want = charging ? 'release' : holding ? 'hold = power' : 'tackle';
    if (sub.textContent !== want) sub.textContent = want;
  }
  // crowd level follows the match mood
  audio.setCrowd(this.phase === 'goal' ? 1 : this.phase === 'menu' || this.phase === 'ended' ? 0.15 : 0.45);

  // ball off-screen indicator
  if (el.ball) {
    const b = this.ball;
    const inMatch = (this.phase === 'play' || this.phase === 'kickoff') && b;
    let show = false;
    if (inMatch) {
      _proj.set(b.pos.x, b.pos.y + 0.3, b.pos.z).project(cam);
      const vx = _proj.x, vy = _proj.y;
      const behind = _proj.z > 1;
      const out = behind || vx < -0.9 || vx > 0.9 || vy < -0.86 || vy > 0.82;
      if (out) {
        show = true;
        const W = window.innerWidth, H = window.innerHeight;
        let dx = vx - 0, dy = -(vy - 0);
        if (behind) { dx = -dx; dy = -dy; }
        if (Math.abs(dx) + Math.abs(dy) < 1e-4) dx = 1;
        const sx = (vx * 0.5 + 0.5) * W, sy = (-vy * 0.5 + 0.5) * H;
        let px = sx, py = sy;
        const mx = W * 0.08, myT = H * 0.16, myB = H * 0.22;
        if (behind) { px = vx >= 0 ? W - mx : mx; py = vy >= 0 ? myT : H - myB; }
        px = Math.max(mx, Math.min(W - mx, px));
        py = Math.max(myT, Math.min(H - myB, py));
        const ang = Math.atan2(dy, dx);
        el.ball.style.transform = `translate(${px.toFixed(0)}px, ${py.toFixed(0)}px) translate(-50%, -50%)`;
        el.ball.querySelector('.bi-arrow').style.transform = `rotate(${ang}rad)`;
        const dist = Math.hypot(b.pos.x - (u ? u.pos.x : 0), b.pos.z - (u ? u.pos.y : 0));
        el.ball.querySelector('.bi-text').textContent = dist > 24 ? 'BALL' : '';
      }
    }
    el.ball.classList.toggle('hidden', !show);
  }
  return res;
};

// Expose for tests and other modules
Game.prototype.getShotCharge = function () { return this._shotCharge ? Math.min(1, this._shotCharge.t / CHARGE_MAX) : 0; };
export { CHARGE_MAX, ensureUI };
