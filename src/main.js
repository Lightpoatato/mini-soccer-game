import * as THREE from 'three';
import './style.css';
import './winter.css';
import './game/loader.css';
import { QUALITY, detectDefaultQuality, FIELD, TEAMS, HOME_SKINS, AWAY_SKINS, BALL_SKINS, skinById } from './game/constants.js';
import { Shop, SHOP_CATALOG } from './game/shop.js';
import {
  makePitchTextures, makeBallTextures, makeCrowdTextures, makeAdTexture,
  makeBlobTexture, makeGlowTexture, makeFabricNormal, makeFlagTexture,
} from './core/textures.js';
import {
  createSky, buildProceduralEnvironment, createLights, createFloodlights,
  applyEnvironmentQuality, SUN_LIGHT_DIR,
} from './core/environment.js';
import { PlanarReflection } from './core/reflection.js';
import { createStadium } from './core/stadium.js';
import { PostFX } from './core/postfx.js';
import { ParticleSystem } from './core/particles.js';
import { Game } from './game/winter-game.js';
import { binds, hasBind, boundActions } from './game/keybinds.js';
import { pollGamepad } from './game/gamepad.js';
import { applyTheme, getTheme, setTheme, THEMES } from './game/striker-plus.js';
import { initHub } from './hub.js';

const APP_VERSION = typeof __APP_VERSION__ === 'string' ? __APP_VERSION__ : '1.1.0';
const APP_BUILD = typeof __APP_BUILD__ === 'string' ? __APP_BUILD__ : 'dev';
if (typeof window !== 'undefined') window.__FLARE_APP__ = { version: APP_VERSION, build: APP_BUILD };

const $ = (sel) => document.querySelector(sel);
const $$ = (sel) => Array.from(document.querySelectorAll(sel));
const STEP = 1 / 120;

const dom = {
  loading: $('#loading'), loaderError: $('#loader-error'), loaderText: $('#loader-text'), loaderClick: $('#loader-click'),
  canvas: $('#game-canvas'),
  menu: $('#menu'), btnPlay: $('#btn-play'),
  hud: $('#hud'), scoreHome: $('#score-home'), scoreAway: $('#score-away'), timer: $('#timer'), btnPause: $('#btn-pause'),
  touch: $('#touch'), joystick: $('#joystick'), stickZone: $('#stick-zone'), knob: $('#joystick-knob'),
  btnKick: $('#btn-kick'), btnPass: $('#btn-pass'), btnSprint: $('#btn-sprint'),
  btnKickKey: $('#btn-kick-key'), btnKickSub: $('#btn-kick-sub'),
  btnPassKey: $('#btn-pass-key'), btnPassSub: $('#btn-pass-sub'),
  rotate: $('#rotate'),
  desktopHint: $('#desktop-hint'),
  pause: $('#pause'), btnResume: $('#btn-resume'), btnRestart: $('#btn-restart'), btnQuit: $('#btn-quit'),
  end: $('#end'), endEyebrow: $('#end-eyebrow'), endTitle: $('#end-title'), endScore: $('#end-score'), endSub: $('#end-sub'), btnAgain: $('#btn-again'), btnEndMenu: $('#btn-end-menu'),
  goalBanner: $('#goal-banner'), goalTitle: $('#goal-title'), goalSub: $('#goal-sub'),
  phaseBanner: $('#phase-banner'),
  brandEvent: $('#brand-event'), menuEyebrow: $('#menu-eyebrow'), menuTagline: $('#menu-tagline'),
  factEvent: $('#fact-event'), eventNote: $('#event-note'),
  challengeHud: $('#challenge-hud'), chTitle: $('#ch-title'), chNote: $('#ch-note'),
  chCells: [0, 1, 2].map((i) => ({ box: $(`#ch-c${i}`), label: $(`#ch-l${i}`), value: $(`#ch-v${i}`) })),
  btnShop: $('#btn-shop'), coinCount: $('#coin-count'),
  shop: $('#shop'), shopTitle: $('#shop-title'), shopCoins: $('#shop-coins'), shopTabs: $('#shop-tabs'),
  shopGrid: $('#shop-grid'), shopStatus: $('#shop-status'), btnShopClose: $('#btn-shop-close'),
  settings: $('#settings'), btnSettings: $('#btn-settings'), btnSettingsPause: $('#btn-settings-pause'), btnSettingsClose: $('#btn-settings-close'),
};

const clubShop = new Shop();
let shopTab = 'home';
let shopMessage = '';
let toastTimer = 0;
window.__flareToast = (text, kind = '') => {
  const el = document.getElementById('flare-toast');
  if (!el) return;
  el.textContent = text;
  el.className = `flare-toast show${kind ? ` ${kind}` : ''}`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 1500);
};
window.addEventListener('flare-ankle-breaker', () => {
  const gain = clubShop.addCoins(5 * eventMult());
  if (!gain) return;
  syncCoins();
  window.__flareToast(`ANKLE BREAKER! +${gain}`, 'ankle');
  if (!dom.shop.classList.contains('hidden')) renderShop();
});
const shopDefaultNote = 'Earn coins in matches. Winter Cup goals and wins pay double. Kits equipped here are worn in Night League; the Winter Cup uses the frost event kits.';

const isTouch = (navigator.maxTouchPoints > 0) || window.matchMedia('(pointer: coarse)').matches || ('ontouchstart' in window);
if (isTouch) document.body.classList.add('touch');
else document.body.classList.add('desktop');

// Phones are played sideways. In portrait a full-screen rotate overlay pauses the
// game and hides the HUD/touch controls; rotating back resumes play.
let orientationBlocked = false;
let controlsReady = false; // false until the input state below exists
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
// Loading screen: it stays up until the first frame is ready, then waits for a click.
let loaderReady = false;
let loaderDismissed = false;
let loaderHideTimer = 0;
let padPrev = {};

const joy = { active: false, id: null, x: 0, y: 0, cx: 0, cy: 0, radius: 52 };
function updateJoyRadius() { joy.radius = window.innerHeight <= 440 ? 46 : 52; }
updateJoyRadius();
const keyInput = { x: 0, y: 0 };
const keys = new Set();
controlsReady = true;
let kickPointerId = null;
function anyKeyDown(action) {
  const list = binds[action];
  if (!list) return false;
  for (const c of list) if (keys.has(c)) return true;
  return false;
}

function resolveQuality(setting) {
  if (setting === 'auto') return detectDefaultQuality();
  return QUALITY[setting] ? setting : detectDefaultQuality();
}

function syncQualityButtons() {
  $$('.quality-btn[data-setting]').forEach((b) => b.classList.toggle('active', b.dataset.setting === qualitySetting));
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
  dom.loaderText.textContent = 'Painting the pitch…';
  textures = {
    pitch: makePitchTextures(aniso),
    pitchSnow: makePitchTextures(aniso, true),
    ball: makeBallTextures(aniso),
    crowd: makeCrowdTextures(4),
    ads: makeAdTexture(false),
    adsSnow: makeAdTexture(true),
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

  const loadout = clubShop.getLoadout();
  game = new Game({
    scene, camera, textures, particles, stadium, postfx, sssLight, qualityName,
    homeKit: loadout.homeKit, awayKit: loadout.awayKit, winter: loadout.winter, ballTint: loadout.ballTint,
    events: {
      onKickoff: () => { hideGoalBanner(); setScore(); showPhaseBanner('KICK OFF', 950); syncHud(); },
      onPlayStart: () => { showPhaseBanner('GO!', 600); },
      onGoal: (info) => handleGoal(info),
      onEnd: (info) => handleEnd(info),
      onEnterMenu: () => { showMenu(); },
      onKick: (p, type, power) => { /* hook for future audio */ },
      onTackle: () => {},
      onPost: () => {},
    },
  });
  bindUI();
  bindInput();
  syncHud();
  applyWeather(loadout.winter);
  syncEventUI();

  // expose a small debug handle for automated checks
  initHub({
    startGame: hubStartGame, openShop, openSettings,
    getEvent: () => clubShop.event, getCoins: () => clubShop.coins,
  });
  window.__flareUI = {
    startGame: hubStartGame, openShop, openSettings, syncCoins,
    getEvent: () => clubShop.event, getCoins: () => clubShop.coins, toast: window.__flareToast,
  };
  window.__FLARE__ = { game, renderer, scene, camera, postfx, stadium, particles, reflection, textures, clubShop, sky, lights, floodlights, get quality() { return qualityName; }, get theme() { return getTheme(); }, get mode() { return game.modeId || 'match'; } };

  lastFrame = performance.now() / 1000;
  requestAnimationFrame(frame);
}

function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));
}

// ------------------------------------------------------------------ loading screen
function setLoaderReady() {
  if (loaderReady || loaderDismissed) return;
  loaderReady = true;
  dom.loading.classList.add('ready');
  if (dom.loaderText) dom.loaderText.textContent = 'Ready';
  if (dom.loaderClick) {
    dom.loaderClick.textContent = document.body.classList.contains('touch') ? 'TAP ANYWHERE TO CONTINUE' : 'CLICK ANYWHERE TO CONTINUE';
    dom.loaderClick.classList.remove('hidden');
  }
}

function dismissLoader() {
  if (!loaderReady || loaderDismissed) return;
  loaderDismissed = true;
  window.clearTimeout(loaderHideTimer);
  dom.loading.classList.remove('ready');
  dom.loading.classList.add('leaving');
  loaderHideTimer = window.setTimeout(() => dom.loading.classList.add('hidden'), 260);
  lastFrame = performance.now() / 1000;
  simAcc = 0;
}

function bindLoader() {
  dom.loading.addEventListener('pointerdown', (e) => {
    if (!loaderReady || loaderDismissed) return;
    e.preventDefault();
    dismissLoader();
  });
  // Block game keys while loading. Enter, Space, A or Start continue.
  window.addEventListener('keydown', (e) => {
    if (loaderDismissed) return;
    e.stopImmediatePropagation();
    if (!loaderReady) { e.preventDefault(); return; }
    if (e.code === 'Enter' || e.code === 'NumpadEnter' || e.code === 'Space') {
      e.preventDefault();
      dismissLoader();
    }
  }, true);
}

window.__flareLoading = {
  get ready() { return loaderReady; },
  get dismissed() { return loaderDismissed; },
  dismiss: dismissLoader,
};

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

// ------------------------------------------------------------------ weather / event / shop
function applyWeather(winter) {
  if (!renderer || !scene || !lights) return;
  if (!lights._base) {
    lights._base = {
      sun: lights.sun.intensity, hemi: lights.hemi.intensity, fill: lights.fill.intensity,
      spots: lights.spots.map((s) => s.intensity),
    };
  }
  const base = lights._base;
  if (winter) {
    // Snow is bright: use lower, cooler light so the white pitch does not blow out.
    scene.fog.color.setHex(0x33445f); scene.fog.density = 0.0068;
    renderer.setClearColor(0x223247, 1);
    lights.sun.color.setHex(0xdfeaff); lights.sun.intensity = base.sun * 0.52;
    lights.hemi.color.setHex(0xcfe2ff); lights.hemi.groundColor.setHex(0x8296b0); lights.hemi.intensity = base.hemi * 0.72;
    lights.fill.intensity = base.fill * 0.6;
    lights.spots.forEach((s, i) => { s.intensity = base.spots[i] * 0.55; });
  } else {
    scene.fog.color.setHex(0x0f1a32); scene.fog.density = 0.0062;
    renderer.setClearColor(0x060a14, 1);
    lights.sun.color.setHex(0xffd6ad); lights.sun.intensity = base.sun;
    lights.hemi.color.setHex(0x7fa8ff); lights.hemi.groundColor.setHex(0x153226); lights.hemi.intensity = base.hemi;
    lights.fill.intensity = base.fill;
    lights.spots.forEach((s, i) => { s.intensity = base.spots[i]; });
  }
  applyThemeForEvent(winter);
}

function applyThemeForEvent(winter) {
  if (!sky || !lights || !scene || !renderer) return;
  applyTheme({
    theme: winter ? 'winter' : getTheme(), sky, lights, scene, floodlights, renderer,
    qualityName, winter,
  });
}

function syncThemeUI() {
  $$('.theme-btn').forEach((b) => b.classList.toggle('active', b.dataset.theme === getTheme()));
}

function eventMult() {
  const mode = game && game.modeId;
  if (mode && mode !== 'match') return 1;
  return clubShop.event === 'winter' ? 2 : 1;
}

function syncCoins() {
  dom.coinCount.textContent = `${clubShop.coins} coins`;
  dom.shopCoins.textContent = String(clubShop.coins);
}

function syncEventUI() {
  const winter = clubShop.event === 'winter';
  const mode = (game && game.modeId) || 'match';
  $$('.event-btn').forEach((b) => b.classList.toggle('active', b.dataset.event === clubShop.event));
  dom.brandEvent.textContent = mode === 'street' ? 'STREET 5S' : mode !== 'match' ? 'STRIKER ARC' : winter ? 'WINTER CUP' : 'NIGHT LEAGUE';
  dom.menuEyebrow.textContent = winter ? 'WINTER CUP · 11V11 FOOTBALL' : 'NIGHT LEAGUE · 11V11 FOOTBALL';
  if (dom.menuTagline) {
    dom.menuTagline.innerHTML = winter
      ? 'Winter Cup football. <b>Full-size 11-a-side.</b><br />A snow-covered pitch, falling snow, frost kits and double coins.'
      : 'Floodlit football. <b>Full-size 11-a-side.</b><br />A wet pitch, quick feet and one trophy on the line.';
  }
  if (dom.factEvent) dom.factEvent.textContent = winter ? 'Winter Cup' : 'Night League';
  dom.eventNote.textContent = winter
    ? 'Winter Cup: snow pitch, falling snow, frost kits for both teams. Goals and wins pay double coins.'
    : 'Night League: wet grass pitch under floodlights. Equip kits from the shop. Normal coin payouts.';
  dom.hud.classList.toggle('winter', winter && mode === 'match');
  syncCoins();
}

function applyLoadout() {
  const lo = clubShop.getLoadout();
  if (game) game.setLoadout(lo);
  applyWeather(lo.winter);
  syncEventUI();
}

function hexCss(hex) { return `#${hex.toString(16).padStart(6, '0')}`; }

function openShop() {
  shopTab = 'home';
  shopMessage = '';
  dom.shop.classList.remove('hidden');
  renderShop();
}

function closeShop() {
  dom.shop.classList.add('hidden');
}

function openSettings() {
  dom.settings.classList.remove('hidden');
}

function closeSettings() {
  dom.settings.classList.add('hidden');
}

function renderShop() {
  syncCoins();
  dom.shopTabs.innerHTML = SHOP_CATALOG.map((c) =>
    `<button class="quality-btn shop-tab${c.key === shopTab ? ' active' : ''}" data-tab="${c.key}">${c.label}</button>`).join('');
  const cat = SHOP_CATALOG.find((c) => c.key === shopTab) || SHOP_CATALOG[0];
  dom.shopTitle.textContent = shopTab === 'ball' ? 'BALL LOCKER' : 'KIT LOCKER';
  dom.shopStatus.textContent = shopMessage || shopDefaultNote;
  dom.shopGrid.innerHTML = cat.items.map((item) => {
    const owned = clubShop.isOwned(cat.key, item.id);
    const equipped = !item.event && clubShop.isEquipped(cat.key, item.id);
    let btn;
    if (item.event) btn = '<button class="shop-btn event" disabled>WINTER CUP KIT</button>';
    else if (equipped) btn = '<button class="shop-btn equipped" disabled>EQUIPPED</button>';
    else if (owned) btn = `<button class="shop-btn equip" data-buy="${cat.key}:${item.id}">EQUIP</button>`;
    else btn = `<button class="shop-btn buy" data-buy="${cat.key}:${item.id}">BUY · ${item.price}</button>`;
    const preview = cat.key === 'ball'
      ? `<div class="ball-preview" style="--ball-col:${item.colorCss}"><i></i></div>`
      : `<div class="kit-preview" style="--shirt:${hexCss(item.shirt)};--accent:${hexCss(item.accent)};--shorts:${hexCss(item.shorts)};--socks:${hexCss(item.socks)}"><span class="kp-shirt"></span><span class="kp-shorts"></span><span class="kp-socks"></span></div>`;
    return `<div class="shop-card${equipped ? ' is-equipped' : ''}${item.event ? ' is-event' : ''}">${preview}<div class="shop-name">${item.name}</div><div class="shop-blurb">${item.blurb}</div>${btn}</div>`;
  }).join('');
}

function handleShopClick(e) {
  const tab = e.target.closest('[data-tab]');
  if (tab) { shopTab = tab.dataset.tab; shopMessage = ''; renderShop(); return; }
  const buy = e.target.closest('[data-buy]');
  if (!buy) return;
  const [cat, id] = buy.dataset.buy.split(':');
  const res = clubShop.buy(cat, id);
  if (res.ok) {
    shopMessage = res.bought ? 'Unlocked! It is worn in Night League matches.' : 'Equipped for Night League matches.';
    applyLoadout();
    renderShop();
  } else if (res.reason === 'coins') {
    shopMessage = 'Not enough coins. Play matches to earn more.';
    renderShop();
  }
}

// ------------------------------------------------------------------ HUD / overlays
function syncHud() {
  if (!game) return;
  const inMatch = game.phase !== 'menu' && game.phase !== 'ended';
  const ch = inMatch && !!(game.getChallengeHud && game.getChallengeHud());
  dom.hud.classList.toggle('show', inMatch);
  dom.hud.classList.toggle('challenge', ch);
  if (dom.challengeHud) dom.challengeHud.classList.toggle('hidden', !ch);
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
  const ch = game.getChallengeHud ? game.getChallengeHud() : null;
  if (ch) {
    if (lastHud.chTitle !== ch.title) { dom.chTitle.textContent = ch.title; lastHud.chTitle = ch.title; }
    const note = ch.note || '';
    if (lastHud.chNote !== note) { dom.chNote.textContent = note; lastHud.chNote = note; }
    for (let i = 0; i < 3; i++) {
      const cell = ch.cells && ch.cells[i], el = dom.chCells[i];
      if (!el) continue;
      el.box.style.display = cell ? '' : 'none';
      if (!cell) continue;
      if (lastHud[`chL${i}`] !== cell[0]) { el.label.textContent = cell[0]; lastHud[`chL${i}`] = cell[0]; }
      const val = String(cell[1]);
      if (lastHud[`chV${i}`] !== val) { el.value.textContent = val; lastHud[`chV${i}`] = val; }
    }
  }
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
  dom.btnKick.classList.toggle('charged', charge > 0.05 && holdingBall());
  syncActionButtons();
  // sprint stamina meter on the SPRINT button
  const stamina = Math.max(0, Math.min(1, game.stamina ?? 1));
  dom.btnSprint.style.setProperty('--stamina', stamina.toFixed(3));
  dom.btnSprint.classList.toggle('sprinting', !!game.sprinting);
  dom.btnSprint.classList.toggle('exhausted', !!(game.sprintLocked || stamina < 0.2));
}

// With the ball KICK and PASS are active. Without the ball the same buttons
// become SLIDE and SWITCH. No jump, no separate buttons, no call for the ball.
function holdingBall() {
  return !!(game && game.userHasBallNow && game.userHasBallNow());
}

function syncActionButtons() {
  if (!game) return;
  const holding = holdingBall();
  if (lastHud.holding === holding) return;
  lastHud.holding = holding;
  dom.btnKickKey.textContent = holding ? 'KICK' : 'SLIDE';
  dom.btnKickSub.textContent = holding ? 'hold = power' : 'tackle';
  dom.btnKick.classList.toggle('slide-mode', !holding);
  dom.btnKick.setAttribute('aria-label', holding ? 'Kick the ball, hold for power' : 'Slide tackle');
  dom.btnPassKey.textContent = holding ? 'PASS' : 'SWITCH';
  dom.btnPassSub.textContent = holding ? 'to mate' : 'player';
  dom.btnPass.classList.toggle('switch-mode', !holding);
  dom.btnPass.setAttribute('aria-label', holding ? 'Pass the ball to the team mate on the aim arrow' : 'Switch to the team mate nearest the ball');
}

function kickAction(e) {
  if (!game) return false;
  if (holdingBall()) {
    kickPointerId = e?.pointerId ?? null;
    game.input.kickHeld = true;
    game.requestKick();
    return true;
  }
  game.requestSlide();
  return false;
}

function passAction() {
  if (!game) return;
  if (holdingBall()) game.requestPass();
  else game.switchPlayer();
}

function showMenu() {
  paused = false;
  hideGoalBanner();
  hidePhaseBanner();
  lastHud = {};
  dom.pause.classList.add('hidden');
  closeSettings();
  dom.end.classList.add('hidden');
  dom.menu.classList.remove('hidden');
  window.__flareHub?.onMenuShown?.();
  syncQualityButtons();
  syncEventUI();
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
  if (info.challenge) {
    dom.goalTitle.textContent = info.challenge.title || 'GOAL!';
    dom.goalSub.textContent = info.challenge.sub || '';
  } else {
    dom.goalTitle.textContent = info.ownGoal ? 'OWN GOAL!' : 'GOAL!';
    const sub = info.ownGoal
      ? `${info.teamName} · own goal by ${info.ownScorer || 'the defender'}`
      : `${info.teamName} · ${info.scorer}${info.isUserScorer && info.scorer !== 'You' ? ' (You)' : ''}`;
    let goalLine = `${sub} · ${info.home} – ${info.away}`;
    if (info.team === 0 && !info.ownGoal) {
      const gain = clubShop.addCoins(30 * eventMult());
      if (gain) { goalLine += ` · +${gain} coins`; syncCoins(); }
    }
    dom.goalSub.textContent = goalLine;
    dom.scoreHome.textContent = String(info.home);
    dom.scoreAway.textContent = String(info.away);
  }
  dom.goalBanner.classList.remove('show');
  void dom.goalBanner.offsetWidth;
  dom.goalBanner.classList.add('show');
  clearTimeout(goalTimer);
  goalTimer = setTimeout(() => dom.goalBanner.classList.remove('show'), 2600);
  dom.hud.classList.remove('goal-flash');
  void dom.hud.offsetWidth;
  dom.hud.classList.add('goal-flash');
  dom.btnKick.classList.remove('pressed');
  dom.btnSprint?.classList.remove('pressed');
  if (game) game.input.sprintHeld = false;
  kickPointerId = null;
  if (info.challenge) {
    syncCoins();
    if (!dom.shop.classList.contains('hidden')) renderShop();
  }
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
  closeSettings();
  dom.end.classList.remove('hidden');
  dom.menu.classList.add('hidden');
  dom.btnSprint?.classList.remove('pressed', 'sprinting', 'exhausted');
  dom.end.classList.remove('win', 'lose', 'draw');
  dom.end.classList.add(info.result);
  dom.btnAgain.textContent = 'PLAY AGAIN';
  if (info.challenge) {
    dom.endEyebrow.textContent = info.eyebrow || 'STRIKER ARC';
    dom.endTitle.textContent = info.title || 'FULL TIME';
    dom.endScore.innerHTML = info.scoreHtml || '';
    dom.endSub.textContent = info.sub || '';
    syncCoins();
    if (!dom.shop.classList.contains('hidden')) renderShop();
    syncHud();
    return;
  }
  const endMode = (game && game.modeId) || 'match';
  const endWinter = endMode === 'match' && clubShop.event === 'winter';
  dom.endEyebrow.textContent = endMode === 'street'
    ? 'FULL TIME · 5V5 STREET 5S'
    : endWinter ? 'FULL TIME · 11V11 WINTER CUP' : 'FULL TIME · 11V11 NIGHT LEAGUE';
  dom.endTitle.textContent = info.result === 'win' ? 'YOU WIN!' : info.result === 'lose' ? 'YOU LOSE' : 'DRAW';
  dom.endScore.innerHTML = `<span class="h">FLARE</span><b>${info.home}</b><i>:</i><b>${info.away}</b><span class="a">RIVALS</span>`;
  const endBase = info.result === 'win'
    ? (endWinter ? 'Winter Cup champions! The crowd is on its feet.' : endMode === 'street' ? 'Street 5s is yours. The crowd is on its feet.' : 'The night belongs to Flare FC. The crowd is on its feet.')
    : info.result === 'lose'
      ? 'Rivals took this one. Regroup and go again.'
      : 'An even match under the lights. One more?';
  const baseCoins = info.result === 'win' ? 120 : info.result === 'draw' ? 45 : 10;
  const earned = clubShop.addCoins(baseCoins * eventMult());
  dom.endSub.textContent = earned ? `${endBase} +${earned} coins.` : endBase;
  syncCoins();
  if (!dom.shop.classList.contains('hidden')) renderShop();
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

function hubStartGame(modeId = 'match', opts = {}) {
  if (!game) return;
  const mode = modeId || 'match';
  if (mode === 'match') {
    if (opts.event) clubShop.setEvent(opts.event);
    applyLoadout();
  } else {
    // Street 5s and Striker Arc challenges wear the equipped kits without snow.
    const lo = clubShop.getLoadout(true);
    game.setLoadout({ ...lo, winter: false });
    applyWeather(false);
  }
  game.setGameMode(mode, { cup: !!opts.cup });
  startMatch();
  syncEventUI();
  syncHud();
}

function startMatch() {
  paused = false;
  closeShop();
  closeSettings();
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
  closeSettings();
  releaseControls();
  hideGoalBanner();
  game.enterMenu();
  showMenu();
}

function releaseControls() {
  if (!controlsReady) return;
  keys.clear(); keyInput.x = 0; keyInput.y = 0;
  joy.active = false; joy.id = null; joy.x = 0; joy.y = 0;
  joyResetVisual();
  dom.btnSprint?.classList.remove('pressed', 'sprinting', 'exhausted');
  if (game) { game.input.kickHeld = false; game.input.sprintHeld = false; game.input.sprint = false; game.input.moveX = 0; game.input.moveY = 0; }
}

// ------------------------------------------------------------------ events / UI bindings
function bindUI() {
  dom.btnPlay?.addEventListener('click', startMatch);
  dom.btnPause.addEventListener('click', () => setPaused(true));
  dom.btnResume.addEventListener('click', () => setPaused(false));
  dom.btnRestart.addEventListener('click', () => { paused = false; startMatch(); });
  dom.btnQuit.addEventListener('click', quitToMenu);
  dom.btnAgain.addEventListener('click', startMatch);
  dom.btnEndMenu.addEventListener('click', quitToMenu);
  $$('.quality-btn[data-setting]').forEach((b) => {
    b.addEventListener('click', () => applyQuality(b.dataset.setting));
  });
  dom.btnShop?.addEventListener('click', openShop);
  dom.btnShopClose.addEventListener('click', closeShop);
  dom.btnSettings.addEventListener('click', openSettings);
  dom.btnSettingsPause.addEventListener('click', openSettings);
  dom.btnSettingsClose.addEventListener('click', closeSettings);
  dom.settings.addEventListener('click', (e) => { if (e.target === dom.settings) closeSettings(); });
  $$('.event-btn').forEach((b) => {
    b.addEventListener('click', () => { clubShop.setEvent(b.dataset.event); applyLoadout(); });
  });
  dom.shopTabs.addEventListener('click', handleShopClick);
  dom.shopGrid.addEventListener('click', handleShopClick);
  window.addEventListener('resize', onResize);
  window.addEventListener('orientationchange', () => setTimeout(onResize, 250));
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && game && (game.phase === 'play' || game.phase === 'kickoff' || game.phase === 'goal')) setPaused(true);
  });
  syncQualityButtons();
  syncThemeUI();
  $$('.theme-btn').forEach((b) => {
    b.addEventListener('click', () => {
      if (!setTheme(b.dataset.theme)) return;
      syncThemeUI();
      if (game && clubShop.event !== 'winter') applyWeather(false);
    });
  });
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
    (e) => { kickAction(e); },
    () => {
      kickPointerId = null;
      if (game) game.input.kickHeld = false;
    });
  press(dom.btnPass, () => { passAction(); });
  press(dom.btnSprint,
    () => { if (game) { game.input.sprintHeld = true; game.input.sprint = true; } },
    () => { if (game) { game.input.sprintHeld = false; game.input.sprint = anyKeyDown('sprint'); } });

  // ---- keyboard (bindings come from Settings -> Key Bindings)
  const updateKeys = () => {
    if (joy.active) return;
    let x = 0, y = 0;
    if (anyKeyDown('right')) x += 1;
    if (anyKeyDown('left')) x -= 1;
    if (anyKeyDown('up')) y += 1;
    if (anyKeyDown('down')) y -= 1;
    const len = Math.hypot(x, y);
    if (len > 1) { x /= len; y /= len; }
    keyInput.x = x; keyInput.y = y;
  };
  window.addEventListener('flare-keys-change', () => {
    updateKeys();
    if (game && !anyKeyDown('shoot')) game.input.kickHeld = false;
  });
  window.addEventListener('pointerdown', clearPadFocus, true);
  window.addEventListener('keydown', (e) => {
    if (!dom.settings.classList.contains('hidden')) {
      if (e.code === 'Escape') { e.preventDefault(); closeSettings(); }
      return;
    }
    if (!dom.shop.classList.contains('hidden')) {
      if (e.code === 'Escape') { e.preventDefault(); closeShop(); }
      return;
    }
    if (e.code === 'Escape' || hasBind('pause', e.code)) {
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
        if (!dom.menu.classList.contains('hidden')) {
          if (window.__flareHub?.pressPrimary?.()) e.preventDefault();
        } else if (!dom.end.classList.contains('hidden')) {
          e.preventDefault(); startMatch();
        }
      }
      return;
    }
    const acts = boundActions(e.code);
    const typing = e.target && /INPUT|TEXTAREA/.test(e.target.tagName);
    if (!typing && (acts.length || e.code === 'Tab')) e.preventDefault();
    keys.add(e.code);
    updateKeys();
    if (e.repeat) return;
    if (acts.includes('shoot')) {
      const kicked = kickAction();
      dom.btnKick.classList.add('pressed');
      if (!kicked) setTimeout(() => dom.btnKick.classList.remove('pressed'), 160);
    } else if (acts.includes('pass')) {
      passAction();
      dom.btnPass.classList.add('pressed');
      setTimeout(() => dom.btnPass.classList.remove('pressed'), 160);
    } else if (acts.includes('switch')) {
      game.switchPlayer();
    }
  });
  window.addEventListener('keyup', (e) => {
    keys.delete(e.code);
    if (hasBind('shoot', e.code) && !anyKeyDown('shoot')) {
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

// ------------------------------------------------------------------ gamepad / UI focus
function padEdges(pad) {
  const e = {};
  if (!pad) return e;
  for (const k of ['a', 'b', 'xBtn', 'start', 'up', 'down', 'left', 'right']) e[k] = !!pad[k] && !padPrev[k];
  return e;
}
function isShown(el) { return !!el && !el.classList.contains('hidden'); }
function topOverlay() {
  const tut = document.getElementById('tutorial');
  const market = document.getElementById('market');
  if (isShown(tut)) return tut;
  if (isShown(market)) return market;
  if (isShown(dom.settings)) return dom.settings;
  if (isShown(dom.shop)) return dom.shop;
  if (isShown(dom.pause)) return dom.pause;
  if (isShown(dom.end)) return dom.end;
  return null;
}
function overlayFocusables(ov) {
  const rev = ov.querySelector('#pack-reveal');
  const scope = rev && !rev.classList.contains('hidden') ? rev : ov;
  return Array.from(scope.querySelectorAll('button, [href], input, select, textarea'))
    .filter((n) => !n.disabled && !n.classList.contains('hidden') && n.offsetParent !== null);
}
function clearPadFocus() {
  if (typeof document === 'undefined') return;
  document.querySelectorAll('.pad-focus').forEach((n) => n.classList.remove('pad-focus'));
}
function padFocus(ov, dir) {
  const list = overlayFocusables(ov);
  if (!list.length) return;
  let i = list.indexOf(document.activeElement);
  if (i < 0) i = dir > 0 ? 0 : list.length - 1;
  else i = (i + dir + list.length) % list.length;
  clearPadFocus();
  const el = list[i];
  el.classList.add('pad-focus');
  try { el.focus({ preventScroll: false }); } catch (err) { el.focus(); }
}
function padDefault(ov, list) {
  const sel = ov.id === 'tutorial' ? '#btn-tut-next' : ov.id === 'end' ? '#btn-again' : ov.id === 'pause' ? '#btn-resume' : null;
  const el = sel ? ov.querySelector(sel) : null;
  return el && list.includes(el) ? el : list[0];
}
function padConfirm(ov) {
  const list = overlayFocusables(ov);
  if (!list.length) return;
  let el = document.activeElement;
  if (!el || !list.includes(el)) el = padDefault(ov, list);
  clearPadFocus();
  el.click();
}
function padBack(ov) {
  if (ov.id === 'tutorial') {
    const skip = document.getElementById('btn-tut-skip');
    if (skip) skip.click();
    return;
  }
  if (ov === dom.end) { dom.btnEndMenu.click(); return; }
  window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', key: 'Escape', bubbles: true }));
}
function handlePadUi(pad, edges) {
  if (!pad) return;
  if (!loaderDismissed) {
    if (loaderReady && (edges.a || edges.start)) dismissLoader();
    return;
  }
  if (orientationBlocked) return;
  const ov = topOverlay();
  if (ov) {
    if (edges.up || edges.left) padFocus(ov, -1);
    if (edges.down || edges.right) padFocus(ov, 1);
    if (edges.a) padConfirm(ov);
    else if (edges.b) padBack(ov);
    else if (edges.start) {
      if (ov === dom.pause) dom.btnResume.click();
      else if (ov === dom.end) dom.btnAgain.click();
      else if (ov.id === 'tutorial') { const n = document.getElementById('btn-tut-next'); if (n) n.click(); }
    }
    return;
  }
  if (game && game.phase === 'menu') {
    if (edges.a || edges.start) window.__flareHub?.pressPrimary?.();
    return;
  }
  if (edges.start && game) {
    if (paused) setPaused(false);
    else if (game.phase === 'play' || game.phase === 'kickoff' || game.phase === 'goal') setPaused(true);
    else if (game.phase === 'ended') dom.btnAgain.click();
  }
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

  // Gamepad: read it every frame so Start can resume a paused match.
  const pad = pollGamepad();
  const edges = padEdges(pad);
  const prevPad = padPrev;
  handlePadUi(pad, edges);
  padPrev = pad || {};

  // Portrait on a touch phone: rotate overlay is up; keep the simulation frozen.
  if (orientationBlocked) return;
  if (paused) return;

  const overlayOpen = !!topOverlay() || !loaderDismissed;
  const padPlay = !!pad && !overlayOpen && game && game.phase === 'play';
  if (padPlay) {
    if (edges.a) {
      kickAction();
      dom.btnKick.classList.add('pressed');
    }
    if (edges.b) {
      passAction();
      dom.btnPass.classList.add('pressed');
      setTimeout(() => dom.btnPass.classList.remove('pressed'), 160);
    }
    if (edges.xBtn) game.switchPlayer();
  }
  if (prevPad.a && !(pad && pad.a) && game) {
    game.input.kickHeld = false;
    dom.btnKick.classList.remove('pressed');
  }

  // combine inputs: joystick first, then gamepad stick, then keyboard
  let src = keyInput;
  if (joy.active) src = joy;
  else if (pad && (pad.x !== 0 || pad.y !== 0)) src = pad;
  // The camera is side-on with the pitch running left-right: right/left on the
  // stick moves along X, up/down moves along Z (up on screen is -Z).
  game.input.moveX = -src.y;
  game.input.moveY = src.x;
  game.input.sprint = !!(game.input.sprintHeld || anyKeyDown('sprint') || (pad && pad.sprint));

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

  if (++framesRendered === 1) setLoaderReady();
}

// ------------------------------------------------------------------ start
bindLoader();
boot().then(() => {
  booted = true;
  syncQualityButtons();
  setLoaderReady(); // also in portrait, where the frame loop stays frozen behind the rotate overlay
}).catch((err) => {
  console.error('[FLARE FC] boot failed', err);
  dom.loading.classList.add('error');
  dom.loaderText.textContent = 'Could not start the match.';
  dom.loaderError.textContent = err && err.message ? err.message : String(err);
  dom.loaderError.classList.remove('hidden');
});
