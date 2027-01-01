import * as THREE from 'three';
import './style.css';
import { QUALITY, detectDefaultQuality, FIELD, TEAMS } from './game/constants.js';
import {
  makePitchTextures, makeBallTextures, makeCrowdTextures, makeAdTexture,
  makeBlobTexture, makeGlowTexture, makeFabricNormal, makeFlagTexture,
} from './core/textures.js';
import {
  createSky, buildProceduralEnvironment, createLights, createFloodlights,
  applyEnvironmentQuality, applyThemeToScene, THEME_PRESETS, SUN_LIGHT_DIR,
} from './core/environment.js';
import { BALL_SKINS, STRIKERS, loadLocker, saveLocker } from './game/locker.js';
import { PlanarReflection } from './core/reflection.js';
import { createStadium } from './core/stadium.js';
import { PostFX } from './core/postfx.js';
import { ParticleSystem } from './core/particles.js';
import { Game } from './game/game.js';

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));
const STEP = 1 / 120;

const dom = {
  loading: $('#loading'), loaderError: $('#loader-error'), loaderText: $('#loader-text'),
  canvas: $('#game-canvas'),
  menu: $('#menu'), btnPlay: $('#btn-play'),
  hud: $('#hud'), scoreHome: $('#score-home'), scoreAway: $('#score-away'), timer: $('#timer'), btnPause: $('#btn-pause'),
  touch: $('#touch'), joystick: $('#joystick'), stickZone: $('#stick-zone'), knob: $('#joystick-knob'),
  btnKick: $('#btn-kick'), btnSlide: $('#btn-slide'), btnJump: $('#btn-jump'), btnPass: $('#btn-pass'), btnSprint: $('#btn-sprint'),
  rotate: $('#rotate'),
  desktopHint: $('#desktop-hint'),
  pause: $('#pause'), btnResume: $('#btn-resume'), btnRestart: $('#btn-restart'), btnQuit: $('#btn-quit'),
  end: $('#end'), endTitle: $('#end-title'), endScore: $('#end-score'), endSub: $('#end-sub'), btnAgain: $('#btn-again'), btnEndMenu: $('#btn-end-menu'),
  goalBanner: $('#goal-banner'), goalTitle: $('#goal-title'), goalSub: $('#goal-sub'),
  phaseBanner: $('#phase-banner'), toast: $('#toast'),
  menuCoins: $('#menu-coins'), btnLocker: $('#btn-locker'), btnLockerPause: $('#btn-locker-pause'),
  locker: $('#locker'), lockerCoins: $('#locker-coins'), lockerGrid: $('#locker-grid'),
  lockerTabs: $$('.locker-tab'), btnLockerClose: $('#btn-locker-close'),
};

// Locker wallet (coins, ball skins, strikers) and match theme persist locally.
const lockerSave = loadLocker();
let themeName = localStorage.getItem('flare-theme') || 'night';
if (!THEME_PRESETS[themeName]) themeName = 'night';
let toastTimer = null;

const isTouch = (navigator.maxTouchPoints > 0) || window.matchMedia('(pointer: coarse)').matches || ('ontouchstart' in window);
if (isTouch) document.body.classList.add('touch');
else document.body.classList.add('desktop');

// Phones are played sideways. In portrait a full-screen rotate overlay pauses the
// game and hides the HUD/touch controls; rotating back resumes play.
let orientationBlocked = false;
function updateOrientation() {
  const nowBlocked = isTouch && window.innerHeight > window.innerWidth;
  const changed = nowBlocked !== orientationBlocked;
  orientationBlocked = nowBlocked;
  document.body.classList.toggle('portrait-blocked', orientationBlocked);
  if (changed && orientationBlocked) releaseControls();
  if (changed && !orientationBlocked && game) { game.camSnap = true; lastFrame = performance.now() / 1000; simAcc = 0; }
  return changed;
}
updateOrientation();

// ------------------------------------------------------------------ app state
let renderer, scene, camera, game, postfx, reflection, stadium, particles, lights, sky, floodlights, timeUniform;
let textures, sssLight;
let paused = false;
let booted = false;
let framesRendered = 0;
let simAcc = 0;
let lastFrame = 0;
let qualitySetting = localStorage.getItem('flare-quality') || 'auto';
let qualityName = 'medium';
let quality = QUALITY.medium;
let goalTimer = null, phaseTimer = null, lastHud = {};

const joy = { active: false, id: null, x: 0, y: 0, cx: 0, cy: 0, radius: 52 };
function updateJoyRadius() { joy.radius = window.innerHeight <= 440 ? 46 : 52; }
updateJoyRadius();
const keyInput = { x: 0, y: 0 };
const keys = new Set();
let kickPointerId = null;

function resolveQuality(setting) {
  if (setting === 'auto') return detectDefaultQuality();
  return QUALITY[setting] ? setting : detectDefaultQuality();
}

function syncQualityButtons() {
  $$('.quality-row .quality-btn').forEach((b) => b.classList.toggle('active', b.dataset.setting === qualitySetting));
}

// ------------------------------------------------------------------ boot
async function boot() {
  if (!window.WebGL2RenderingContext) throw new Error('This browser does not support WebGL 2.');
  renderer = new THREE.WebGLRenderer({
    canvas: dom.canvas, antialias: false, alpha: false, stencil: false,
    powerPreference: 'high-performance', preserveDrawingBuffer: false,
  });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setClearColor(0x060a14, 1);

  qualityName = resolveQuality(qualitySetting);
  quality = QUALITY[qualityName];
  const pr = Math.min(window.devicePixelRatio || 1, quality.dpr);
  renderer.setPixelRatio(pr);
  renderer.setSize(window.innerWidth, window.innerHeight, false);

  scene = new THREE.Scene();
  scene.fog = new THREE.FogExp2(0x0f1a32, 0.0062);
  camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.12, 280);
  camera.layers.enable(1); // pitch / AO blobs / rings
  camera.layers.enable(2); // light shafts + lamp pools
  camera.position.set(20, 10, 18);

  dom.loaderText.textContent = 'Painting the pitch…';
  await nextFrame();
  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  textures = {
    pitch: makePitchTextures(aniso),
    ball: makeBallTextures(aniso),
    crowd: makeCrowdTextures(4),
    ads: makeAdTexture(),
    blob: makeBlobTexture(),
    glow: makeGlowTexture(),
    fabric: makeFabricNormal(),
    flag: makeFlagTexture(),
  };

  dom.loaderText.textContent = 'Lighting the floodlights…';
  await nextFrame();
  sky = createSky(scene);
  buildProceduralEnvironment(renderer, scene);
  lights = createLights(scene, quality);
  floodlights = createFloodlights(scene, quality);
  sssLight = { value: SUN_LIGHT_DIR.clone().multiplyScalar(-1) }; // direction the sunlight travels
  timeUniform = { value: 0 };

  dom.loaderText.textContent = 'Building the stadium…';
  await nextFrame();
  reflection = new PlanarReflection(renderer, 512, 288);
  reflection.setSize(window.innerWidth, window.innerHeight, pr, quality.reflection);
  stadium = createStadium({ scene, textures, reflection, sssLightDir: sssLight, timeUniform, ansio: aniso });
  particles = new ParticleSystem(scene);
  particles.setScale(quality.particles);
  postfx = new PostFX(renderer, scene, camera, quality);
  postfx.build(window.innerWidth, window.innerHeight, pr, quality);

  game = new Game({
    scene, camera, textures, particles, stadium, postfx, sssLight, qualityName,
    events: {
      onKickoff: () => { hideGoalBanner(); setScore(); showPhaseBanner('KICK OFF', 950); syncHud(); },
      onPlayStart: () => { showPhaseBanner('GO!', 600); },
      onGoal: (info) => handleGoal(info),
      onEnd: (info) => handleEnd(info),
      onEnterMenu: () => { showMenu(); },
      onCoins: (amount, label) => addCoins(amount, label),
      onToast: (text) => showToast(text),
      onKick: (p, type, power) => { /* hook for future audio */ },
      onTackle: () => {},
      onPost: () => {},
    },
  });
  bindUI();
  bindInput();
  syncHud();
  applyTheme(themeName);
  applyLockerSelections();
  syncCoins();

  // expose a small debug handle for automated checks
  window.__FLARE__ = {
    game, renderer, scene, camera, postfx, stadium, particles, reflection, textures,
    sky, lights, floodlights,
    get quality() { return qualityName; },
    get locker() { return lockerSave; },
    get theme() { return themeName; },
    applyTheme,
  };

  lastFrame = performance.now() / 1000;
  requestAnimationFrame(frame);
}

function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
}

// ------------------------------------------------------------------ quality / resize
function applyQuality(setting) {
  qualitySetting = setting;
  localStorage.setItem('flare-quality', setting);
  qualityName = resolveQuality(setting);
  quality = QUALITY[qualityName];
  syncQualityButtons();
  if (!renderer) return;
  const pr = Math.min(window.devicePixelRatio || 1, quality.dpr);
  renderer.setPixelRatio(pr);
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  camera.aspect = window.innerWidth / window.innerHeight;
  camera.updateProjectionMatrix();
  postfx.build(window.innerWidth, window.innerHeight, pr, quality);
  reflection.setSize(window.innerWidth, window.innerHeight, pr, quality.reflection);
  particles.setScale(quality.particles);
  applyEnvironmentQuality(lights, quality);
  for (const b of floodlights.beams) b.material.uniforms.uOpacity.value = quality.name === 'low' ? 0.19 : 0.25;
  simAcc = 0;
}

function onResize() {
  const changed = updateOrientation();
  updateJoyRadius();
  if (!renderer) return;
  const w = window.innerWidth, h = window.innerHeight;
  const pr = Math.min(window.devicePixelRatio || 1, quality.dpr);
  renderer.setPixelRatio(pr);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  postfx.setSize(w, h, pr);
  reflection.setSize(w, h, pr, quality.reflection);
  simAcc = 0;
  if (game && changed) game.camSnap = true;
}

// ------------------------------------------------------------------ HUD / overlays
function syncHud() {
  if (!game) return;
  const inMatch = game.phase !== 'menu' && game.phase !== 'ended';
  dom.hud.classList.toggle('show', inMatch);
  dom.touch.classList.toggle('show', inMatch && isTouch);
  dom.desktopHint.classList.toggle('show', inMatch && !isTouch);
  if (!inMatch) {
    dom.menu.classList.toggle('hidden', game.phase === 'ended');
  }
}

function setScore() {
  dom.scoreHome.textContent = String(game.scores[0]);
  dom.scoreAway.textContent = String(game.scores[1]);
}

function updateHud() {
  const t = Math.max(0, Math.ceil(game.timeLeft));
  const text = `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
  if (lastHud.timer !== text) { dom.timer.textContent = text; lastHud.timer = text; }
  dom.timer.classList.toggle('low', game.timeLeft <= 15 && game.phase === 'play');
  if (lastHud.sh !== game.scores[0] || lastHud.sa !== game.scores[1]) {
    lastHud.sh = game.scores[0]; lastHud.sa = game.scores[1];
    dom.scoreHome.textContent = String(game.scores[0]);
    dom.scoreAway.textContent = String(game.scores[1]);
  }
  // hold-to-power ring on the kick button
  const user = game.user;
  let charge = 0;
  if (user && user.state === 'kick') charge = Math.max(0, Math.min(1, (user.kickPower - 0.62) / 0.38));
  dom.btnKick.style.setProperty('--deg', `${Math.round(charge * 360)}deg`);
  dom.btnKick.classList.toggle('charged', charge > 0.05);
  dom.btnKick.classList.toggle('sweet', charge >= 0.76 && charge <= 0.88);
  // sprint stamina meter on the SPRINT button
  const stamina = Math.max(0, Math.min(1, game.stamina ?? 1));
  dom.btnSprint.style.setProperty('--stamina', stamina.toFixed(3));
  dom.btnSprint.classList.toggle('sprinting', !!game.sprinting);
  dom.btnSprint.classList.toggle('exhausted', !!(game.sprintLocked || stamina < 0.2));
}

function showMenu() {
  paused = false;
  hideGoalBanner();
  hidePhaseBanner();
  lastHud = {};
  dom.pause.classList.add('hidden');
  dom.end.classList.add('hidden');
  dom.menu.classList.remove('hidden');
  syncQualityButtons();
  syncCoins();
  syncHud();
  lastFrame = performance.now() / 1000;
  simAcc = 0;
}

function hideGoalBanner() {
  clearTimeout(goalTimer);
  dom.goalBanner.classList.remove('show');
}

function handleGoal(info) {
  const homeSide = info.team === 0;
  dom.goalBanner.classList.toggle('away', !homeSide);
  dom.goalTitle.textContent = info.ownGoal ? 'OWN GOAL!' : 'GOAL!';
  const sub = info.ownGoal
    ? `${info.teamName} · own goal by ${info.ownScorer || 'the defender'}`
    : `${info.teamName} · ${info.scorer}${info.isUserScorer && info.scorer !== 'You' ? ' (You)' : ''}`;
  dom.goalSub.textContent = `${sub} · ${info.home} – ${info.away}`;
  dom.goalBanner.classList.remove('show');
  void dom.goalBanner.offsetWidth;
  dom.goalBanner.classList.add('show');
  clearTimeout(goalTimer);
  goalTimer = setTimeout(() => dom.goalBanner.classList.remove('show'), 2600);
  dom.scoreHome.textContent = String(info.home);
  dom.scoreAway.textContent = String(info.away);
  dom.hud.classList.remove('goal-flash');
  void dom.hud.offsetWidth;
  dom.hud.classList.add('goal-flash');
  dom.btnKick.classList.remove('pressed', 'sweet');
  dom.btnSprint?.classList.remove('pressed');
  if (game) game.input.sprintHeld = false;
  kickPointerId = null;
}

function showPhaseBanner(text, ms = 800) {
  clearTimeout(phaseTimer);
  dom.phaseBanner.textContent = text;
  dom.phaseBanner.classList.add('show');
  phaseTimer = setTimeout(() => dom.phaseBanner.classList.remove('show'), ms);
}
function hidePhaseBanner() {
  clearTimeout(phaseTimer);
  dom.phaseBanner.classList.remove('show');
}

function handleEnd(info) {
  hideGoalBanner();
  hidePhaseBanner();
  paused = false;
  dom.btnKick.classList.remove('pressed');
  kickPointerId = null;
  dom.pause.classList.add('hidden');
  dom.end.classList.remove('hidden');
  dom.menu.classList.add('hidden');
  dom.btnSprint?.classList.remove('pressed', 'sprinting', 'exhausted');
  dom.end.classList.remove('win', 'lose', 'draw');
  dom.end.classList.add(info.result);
  dom.endTitle.textContent = info.result === 'win' ? 'YOU WIN!' : info.result === 'lose' ? 'YOU LOSE' : 'DRAW';
  dom.endScore.innerHTML = `<span class="h">FLARE</span><b>${info.home}</b><i>:</i><b>${info.away}</b><span class="a">RIVALS</span>`;
  dom.endSub.textContent = (info.result === 'win'
    ? 'Flare FC takes the night. The crowd is on its feet.'
    : info.result === 'lose'
      ? 'Rivals took this one. Regroup and go again.'
      : 'An even match under the lights. One more?')
    + (info.coins ? ` +${info.coins} coins earned.` : '');
  syncCoins();
  syncHud();
}

function setPaused(value) {
  if (!game) return;
  const canPause = game.phase === 'play' || game.phase === 'kickoff' || game.phase === 'goal';
  if (value && !canPause) return;
  paused = !!value;
  dom.pause.classList.toggle('hidden', !paused);
  dom.btnResume.textContent = 'RESUME';
  if (paused) {
    releaseControls();
    dom.btnKick.classList.remove('pressed');
  } else {
    lastFrame = performance.now() / 1000;
    simAcc = 0;
  }
}

function startMatch() {
  paused = false;
  dom.menu.classList.add('hidden');
  dom.end.classList.add('hidden');
  dom.pause.classList.add('hidden');
  hideGoalBanner();
  releaseControls();
  lastHud = {};
  simAcc = 0;
  lastFrame = performance.now() / 1000;
  game.startMatch();
  syncHud();
}

function quitToMenu() {
  paused = false;
  releaseControls();
  hideGoalBanner();
  game.enterMenu();
  showMenu();
}

function releaseControls() {
  keys.clear(); keyInput.x = 0; keyInput.y = 0;
  joy.active = false; joy.id = null; joy.x = 0; joy.y = 0;
  joyResetVisual();
  dom.btnSprint?.classList.remove('pressed', 'sprinting', 'exhausted');
  if (game) { game.input.kickHeld = false; game.input.sprintHeld = false; game.input.sprint = false; game.input.moveX = 0; game.input.moveY = 0; }
}

// ------------------------------------------------------------------ theme / coins / locker
function applyTheme(name) {
  themeName = THEME_PRESETS[name] ? name : 'night';
  try { localStorage.setItem('flare-theme', themeName); } catch (err) { /* ignore */ }
  $$('.theme-btn').forEach((b) => b.classList.toggle('active', b.dataset.theme === themeName));
  if (!sky || !lights) return;
  applyThemeToScene(themeName, { scene, sky, lights, floodlights, qualityName });
}

function currentBall() {
  return BALL_SKINS.find((b) => b.id === lockerSave.ball) || BALL_SKINS[0];
}

function currentStriker() {
  return STRIKERS.find((s) => s.id === lockerSave.striker) || STRIKERS[0];
}

function applyLockerSelections() {
  if (!game) return;
  game.ball.applySkin(currentBall());
  game.setProfile(currentStriker());
}

function syncCoins() {
  if (dom.menuCoins) dom.menuCoins.textContent = String(lockerSave.coins);
  if (dom.lockerCoins) dom.lockerCoins.textContent = String(lockerSave.coins);
}

function addCoins(amount, label) {
  if (!amount) return;
  lockerSave.coins += amount;
  saveLocker(lockerSave);
  syncCoins();
  if (label) showToast(`${label} +${amount} coins`);
  if (!dom.locker.classList.contains('hidden')) renderLocker();
}

function showToast(text, ms = 1600) {
  if (!dom.toast) return;
  clearTimeout(toastTimer);
  dom.toast.textContent = text;
  dom.toast.classList.add('show');
  toastTimer = setTimeout(() => dom.toast.classList.remove('show'), ms);
}

let lockerTab = 'balls';

function openLocker() {
  renderLocker();
  dom.locker.classList.remove('hidden');
}

function closeLocker() {
  dom.locker.classList.add('hidden');
}

function swatchStyle(a, b, c) {
  return `background: radial-gradient(circle at 34% 30%, #ffffff 0%, ${a} 28%, ${b} 72%, ${c || b} 100%);`;
}

function renderLocker() {
  syncCoins();
  dom.lockerTabs.forEach((t) => t.classList.toggle('active', t.dataset.ltab === lockerTab));
  const grid = dom.lockerGrid;
  grid.innerHTML = '';
  if (lockerTab === 'balls') {
    for (const skin of BALL_SKINS) {
      const owned = lockerSave.unlockedBalls.includes(skin.id);
      const eq = lockerSave.ball === skin.id;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `locker-card${eq ? ' equipped' : owned ? ' owned' : ''}`;
      card.dataset.id = skin.id;
      card.innerHTML = `
        <div class="locker-swatch" style="${swatchStyle(skin.swatchA, skin.swatchB, skin.swatchC)}"></div>
        <div class="locker-name">${skin.name}</div>
        <div class="locker-desc">Procedural panel ball skin with its own shine and finish.</div>
        <div class="locker-foot"><span class="locker-cost">${owned ? 'Owned' : `🪙 ${skin.cost}`}</span><span class="locker-tag">${eq ? 'EQUIPPED' : owned ? 'EQUIP' : 'BUY'}</span></div>`;
      card.addEventListener('click', () => {
        if (owned) {
          if (lockerSave.ball === skin.id) return;
          lockerSave.ball = skin.id;
          saveLocker(lockerSave);
          game.ball.applySkin(skin);
          renderLocker();
        } else if (lockerSave.coins >= skin.cost) {
          lockerSave.coins -= skin.cost;
          lockerSave.unlockedBalls.push(skin.id);
          lockerSave.ball = skin.id;
          saveLocker(lockerSave);
          game.ball.applySkin(skin);
          showToast(`UNLOCKED ${skin.name}`);
          renderLocker();
        } else {
          showToast(`NEED ${skin.cost - lockerSave.coins} MORE COINS`);
        }
      });
      grid.appendChild(card);
    }
  } else {
    for (const sk of STRIKERS) {
      const owned = lockerSave.unlockedStrikers.includes(sk.id);
      const eq = lockerSave.striker === sk.id;
      const card = document.createElement('button');
      card.type = 'button';
      card.className = `locker-card${eq ? ' equipped' : owned ? ' owned' : ''}`;
      card.dataset.id = sk.id;
      card.innerHTML = `
        <div class="locker-swatch" style="${swatchStyle(sk.swatchShirt, sk.swatchShorts, sk.swatchAccent)}"><span style="color:${sk.numberColor}">${sk.number}</span></div>
        <div class="locker-name">${sk.name}</div>
        <div class="locker-stats">SHO ${sk.stats.sho} · PAC ${sk.stats.pac} · DRI ${sk.stats.dri} · CUR ${sk.stats.cur} · ${sk.ovr} OVR</div>
        <div class="locker-desc">${sk.desc}</div>
        <div class="locker-foot"><span class="locker-cost">${owned ? 'Owned' : `🪙 ${sk.cost}`}</span><span class="locker-tag">${eq ? 'EQUIPPED' : owned ? 'EQUIP' : 'BUY'}</span></div>`;
      card.addEventListener('click', () => {
        if (owned) {
          if (lockerSave.striker === sk.id) return;
          lockerSave.striker = sk.id;
          saveLocker(lockerSave);
          game.setProfile(sk);
          renderLocker();
        } else if (lockerSave.coins >= sk.cost) {
          lockerSave.coins -= sk.cost;
          lockerSave.unlockedStrikers.push(sk.id);
          lockerSave.striker = sk.id;
          saveLocker(lockerSave);
          game.setProfile(sk);
          showToast(`UNLOCKED ${sk.name}`);
          renderLocker();
        } else {
          showToast(`NEED ${sk.cost - lockerSave.coins} MORE COINS`);
        }
      });
      grid.appendChild(card);
    }
  }
}

// ------------------------------------------------------------------ events / UI bindings
function bindUI() {
  dom.btnPlay.addEventListener('click', startMatch);
  dom.btnLocker?.addEventListener('click', openLocker);
  dom.btnLockerPause?.addEventListener('click', openLocker);
  dom.btnLockerClose?.addEventListener('click', closeLocker);
  dom.locker?.addEventListener('click', (e) => { if (e.target === dom.locker) closeLocker(); });
  dom.lockerTabs.forEach((t) => t.addEventListener('click', () => { lockerTab = t.dataset.ltab; renderLocker(); }));
  $$('.theme-btn').forEach((b) => b.addEventListener('click', () => applyTheme(b.dataset.theme)));
  dom.btnPause.addEventListener('click', () => setPaused(true));
  dom.btnResume.addEventListener('click', () => setPaused(false));
  dom.btnRestart.addEventListener('click', () => { paused = false; startMatch(); });
  dom.btnQuit.addEventListener('click', quitToMenu);
  dom.btnAgain.addEventListener('click', startMatch);
  dom.btnEndMenu.addEventListener('click', quitToMenu);
  $$('.quality-row .quality-btn').forEach((b) => {
    b.addEventListener('click', () => applyQuality(b.dataset.setting));
  });
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', () => setTimeout(onResize, 250));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && game && (game.phase === 'play' || game.phase === 'kickoff' || game.phase === 'goal')) setPaused(true);
  });
  syncQualityButtons();
}

// ------------------------------------------------------------------ touch controls
function joyResetVisual() {
  dom.joystick.style.left = '';
  dom.joystick.style.top = '';
  dom.joystick.style.bottom = '';
  dom.joystick.classList.remove('active');
  dom.knob.style.transform = 'translate(-50%, -50%)';
}

function bindInput() {
  // ---- dynamic on-screen joystick (left half, lower area)
  const zone = dom.stickZone;
  zone.addEventListener('pointerdown', (e) => {
    if (joy.active || paused) return;
    if (!game || game.phase !== 'play') return;
    e.preventDefault();
    const zr = zone.getBoundingClientRect();
    const margin = 62;
    const cx = Math.max(zr.left + margin, Math.min(zr.right - margin, e.clientX));
    const cy = Math.max(zr.top + margin, Math.min(zr.bottom - margin, e.clientY));
    joy.active = true; joy.id = e.pointerId; joy.cx = cx; joy.cy = cy; joy.x = 0; joy.y = 0;
    try { zone.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    dom.joystick.style.left = `${cx - zr.left}px`;
    dom.joystick.style.top = `${cy - zr.top}px`;
    dom.joystick.style.bottom = 'auto';
    dom.joystick.classList.add('active');
    dom.knob.style.transform = 'translate(-50%, -50%)';
  });
  const moveJoy = (e) => {
    if (!joy.active || e.pointerId !== joy.id) return;
    e.preventDefault();
    let dx = e.clientX - joy.cx, dy = e.clientY - joy.cy;
    const len = Math.hypot(dx, dy);
    const max = joy.radius;
    if (len > max) { dx = (dx / len) * max; dy = (dy / len) * max; }
    joy.x = dx / max; joy.y = -dy / max;
    // small deadzone keeps a resting thumb from steering
    const mag = Math.hypot(joy.x, joy.y);
    if (mag < 0.13) { joy.x = 0; joy.y = 0; }
    dom.knob.style.transform = `translate(calc(-50% + ${dx}px), calc(-50% + ${dy}px))`;
  };
  const endJoy = (e) => {
    if (!joy.active || (e.pointerId !== undefined && e.pointerId !== joy.id)) return;
    joy.active = false; joy.id = null; joy.x = 0; joy.y = 0;
    joyResetVisual();
  };
  zone.addEventListener('pointermove', moveJoy);
  zone.addEventListener('pointerup', endJoy);
  zone.addEventListener('pointercancel', endJoy);
  zone.addEventListener('lostpointercapture', endJoy);

  // ---- action buttons: pointer events work for multi-touch (thumb + buttons together)
  const press = (el, onDown, onUp) => {
    el.addEventListener('pointerdown', (e) => {
      if (paused) return;
      e.preventDefault();
      if (el.setPointerCapture) { try { el.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ } }
      el.classList.add('pressed');
      onDown(e);
    });
    const up = (e) => {
      el.classList.remove('pressed');
      onUp?.(e);
    };
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('lostpointercapture', up);
    el.addEventListener('contextmenu', (e) => e.preventDefault());
  };
  press(dom.btnKick,
    (e) => {
      kickPointerId = e.pointerId;
      if (!game) return;
      game.input.kickHeld = true;
      game.requestKick();
    },
    () => {
      kickPointerId = null;
      if (game) game.input.kickHeld = false;
    });
  press(dom.btnSlide, () => { if (game) game.requestSlide(); });
  press(dom.btnJump, () => { if (game) game.requestJump(); });
  press(dom.btnPass, () => { if (game) game.requestPass(); });
  press(dom.btnSprint,
    () => { if (game) { game.input.sprintHeld = true; game.input.sprint = true; } },
    () => { if (game) { game.input.sprintHeld = false; game.input.sprint = keys.has('ShiftLeft') || keys.has('ShiftRight'); } });

  // ---- keyboard
  const MOVE_KEYS = ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'];
  const GAME_KEYS = new Set([...MOVE_KEYS, 'Space', 'ShiftLeft', 'ShiftRight', 'KeyE', 'KeyJ', 'KeyK', 'KeyC', 'KeyF', 'KeyX', 'KeyQ', 'KeyR']);
  const updateKeys = () => {
    if (joy.active) return;
    let x = 0, y = 0;
    if (keys.has('KeyD') || keys.has('ArrowRight')) x += 1;
    if (keys.has('KeyA') || keys.has('ArrowLeft')) x -= 1;
    if (keys.has('KeyW') || keys.has('ArrowUp')) y += 1;
    if (keys.has('KeyS') || keys.has('ArrowDown')) y -= 1;
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    keyInput.x = x; keyInput.y = y;
  };
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (game && (game.phase === 'play' || game.phase === 'kickoff' || game.phase === 'goal')) {
        e.preventDefault();
        setPaused(!paused);
      }
      return;
    }
    if (paused) return;
    const inPlay = game && game.phase === 'play';
    if (!inPlay) {
      // let Enter start the match from the menu / end screen
      if ((e.code === 'Enter' || e.code === 'NumpadEnter') && !e.repeat) {
        if (!dom.menu.classList.contains('hidden') || !dom.end.classList.contains('hidden')) {
          e.preventDefault(); startMatch();
        }
      }
      return;
    }
    if (GAME_KEYS.has(e.code) && !(e.target && /INPUT|TEXTAREA/.test(e.target.tagName))) e.preventDefault();
    keys.add(e.code);
    updateKeys();
    if (e.repeat) return;
    if (e.code === 'Space') {
      game.input.kickHeld = true;
      game.requestKick();
      dom.btnKick.classList.add('pressed');
    } else if (e.code === 'KeyK' || e.code === 'KeyC') {
      game.requestSlide();
    } else if (e.code === 'KeyE' || e.code === 'KeyJ') {
      game.requestJump();
    } else if (e.code === 'KeyF' || e.code === 'KeyX') {
      game.requestPass();
      dom.btnPass.classList.add('pressed');
      setTimeout(() => dom.btnPass.classList.remove('pressed'), 160);
    }
  });
  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
    if (e.code === 'Space') {
      if (game) game.input.kickHeld = false;
      dom.btnKick.classList.remove('pressed');
    }
    updateKeys();
  });
  window.addEventListener('blur', () => {
    releaseControls();
    dom.btnKick.classList.remove('pressed');
    if (game && (game.phase === 'play' || game.phase === 'kickoff' || game.phase === 'goal')) setPaused(true);
  });
  window.addEventListener('contextmenu', (e) => { if (isTouch) e.preventDefault(); });
}

// ------------------------------------------------------------------ main loop
function frame(nowMs) {
  requestAnimationFrame(frame);
  if (!booted) return;
  const now = nowMs / 1000;
  let dt = now - lastFrame;
  lastFrame = now;
  if (!Number.isFinite(dt) || dt <= 0) dt = 1 / 60;
  if (dt > 0.05) dt = 0.05; // clamp after slow frames / tab switches

  // Portrait on a touch phone: rotate overlay is up; keep the simulation frozen.
  if (orientationBlocked) return;
  if (paused) return;

  // combine inputs: joystick has priority over keyboard
  const src = joy.active ? joy : keyInput;
  game.input.moveX = src.x;
  game.input.moveY = src.y;
  game.input.sprint = !!(game.input.sprintHeld || keys.has('ShiftLeft') || keys.has('ShiftRight'));
  // Q bends the shot left, R bends it right while a kick is charging.
  game.input.curve = (keys.has('KeyR') ? 1 : 0) - (keys.has('KeyQ') ? 1 : 0);

  const scale = game.getTimeScale();
  simAcc += dt * scale;
  let steps = 0;
  while (simAcc >= STEP && steps < 8) {
    game.step(STEP);
    simAcc -= STEP;
    steps++;
  }
  if (simAcc > STEP * 6) simAcc = 0;

  game.updateVisual(dt);

  const t = game.realTime;
  timeUniform.value = t;
  sky.position.copy(camera.position);
  sky.material.uniforms.uTime.value = t;
  floodlights.update(t);

  updateHud();

  // Phone Low preset: update the planar reflection and shadow map every other
  // frame. High/Medium keep both every frame. The ball, players and camera are
  // still simulated and drawn every frame.
  const alternateFx = !quality.shadowsEveryFrame;
  const fxFrame = !alternateFx || (framesRendered % 2 === 0);
  if (alternateFx) renderer.shadowMap.autoUpdate = false;
  else renderer.shadowMap.autoUpdate = true;
  renderer.shadowMap.needsUpdate = fxFrame;
  if (fxFrame) reflection.update(scene, camera);
  postfx.render(dt, t, game.motionSmooth, game.flash);

  if (++framesRendered === 1) {
    dom.loading.classList.add('hidden');
  }
}

// ------------------------------------------------------------------ start
boot().then(() => {
  booted = true;
  syncQualityButtons();
}).catch((err) => {
  console.error('[FLARE FC] boot failed', err);
  dom.loading.classList.add('error');
  dom.loaderText.textContent = 'Could not start the match.';
  dom.loaderError.textContent = String(err && err.message ? err.message : err);
  dom.loaderError.classList.remove('hidden');
});
