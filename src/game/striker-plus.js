// Striker Arc ideas on top of the Flare FC engine: Night / Dusk / Day themes,
// player-bent shots, a sweet-strike power window and the ankle-breaker reward.
// Imported last from winter-game.js so the patches wrap the finished engine.
import { Game } from './game.js';

// ------------------------------------------------------------------ themes
const THEME_KEY = 'flare-theme';
export const THEMES = {
  night: {
    label: 'Night',
    sky: { zenith: [0.010, 0.022, 0.072], mid: [0.030, 0.072, 0.175], horizon: [0.19, 0.16, 0.27], glow: [1, 1, 1], stars: 1, cloud: [0.035, 0.052, 0.115] },
    fog: 0x0f1a32, fogDensity: 0.0062, clear: 0x060a14,
    sun: 0xffd6ad, sunMul: 1, hemiSky: 0x7fa8ff, hemiGround: 0x153226, hemiMul: 1, fillMul: 1, spotsMul: 1, beam: 0.25,
  },
  dusk: {
    label: 'Dusk',
    sky: { zenith: [0.055, 0.035, 0.15], mid: [0.26, 0.10, 0.24], horizon: [0.98, 0.42, 0.20], glow: [1, 0.85, 0.7], stars: 0.5, cloud: [0.16, 0.08, 0.15] },
    fog: 0x3a1e2c, fogDensity: 0.006, clear: 0x1a0e1e,
    sun: 0xff9d5c, sunMul: 0.9, hemiSky: 0x9a6cff, hemiGround: 0x2a1820, hemiMul: 0.72, fillMul: 0.6, spotsMul: 0.75, beam: 0.16,
  },
  day: {
    label: 'Day',
    sky: { zenith: [0.16, 0.42, 0.80], mid: [0.42, 0.66, 0.93], horizon: [0.80, 0.89, 0.97], glow: [0.3, 0.32, 0.34], stars: 0, cloud: [0.82, 0.86, 0.92] },
    fog: 0xbfd8ee, fogDensity: 0.0042, clear: 0x9cc3e6,
    sun: 0xfff3df, sunMul: 1.05, hemiSky: 0xbfe0ff, hemiGround: 0x3a6a45, hemiMul: 1.15, fillMul: 1, spotsMul: 0.15, beam: 0.03,
  },
  winter: {
    label: 'Winter Cup',
    sky: { zenith: [0.03, 0.06, 0.12], mid: [0.16, 0.24, 0.36], horizon: [0.55, 0.65, 0.78], glow: [0.45, 0.5, 0.58], stars: 0.35, cloud: [0.30, 0.36, 0.46] },
    fog: 0x33445f, fogDensity: 0.0068, clear: 0x223247,
    sun: 0xdfeaff, sunMul: 0.52, hemiSky: 0xcfe2ff, hemiGround: 0x8296b0, hemiMul: 0.72, fillMul: 0.6, spotsMul: 0.55, beam: 0.2,
  },
};

export function getTheme() {
  try {
    const v = localStorage.getItem(THEME_KEY);
    if (v && THEMES[v] && v !== 'winter') return v;
  } catch (err) { /* storage blocked */ }
  return 'night';
}

export function setTheme(name) {
  if (!THEMES[name] || name === 'winter') return false;
  try { localStorage.setItem(THEME_KEY, name); } catch (err) { /* ignore */ }
  return true;
}

function setSkyTheme(sky, s) {
  const u = sky?.material?.uniforms;
  if (!u) return;
  u.uZenith.value.setRGB(s.zenith[0], s.zenith[1], s.zenith[2]);
  u.uMid.value.setRGB(s.mid[0], s.mid[1], s.mid[2]);
  u.uHorizon.value.setRGB(s.horizon[0], s.horizon[1], s.horizon[2]);
  u.uGlow.value.setRGB(s.glow[0], s.glow[1], s.glow[2]);
  u.uStars.value = s.stars;
  u.uCloudDark.value.setRGB(s.cloud[0], s.cloud[1], s.cloud[2]);
}

// Applies a theme preset to the scene. For the Winter Cup the existing weather
// lighting from main.js stays in place; only the sky, fog and beams are themed.
export function applyTheme({ theme = 'night', sky, lights, scene, floodlights, renderer, qualityName = 'medium', winter = false } = {}) {
  const p = THEMES[theme] || THEMES.night;
  setSkyTheme(sky, p.sky);
  if (scene?.fog) { scene.fog.color.setHex(p.fog); scene.fog.density = p.fogDensity; }
  try { renderer?.setClearColor(p.clear, 1); } catch (err) { /* ignore */ }
  if (!winter && lights) {
    if (!lights._base) {
      lights._base = {
        sun: lights.sun.intensity, hemi: lights.hemi.intensity, fill: lights.fill.intensity,
        spots: lights.spots.map((s) => s.intensity),
      };
    }
    const b = lights._base;
    lights.sun.color.setHex(p.sun); lights.sun.intensity = b.sun * p.sunMul;
    lights.hemi.color.setHex(p.hemiSky); lights.hemi.groundColor.setHex(p.hemiGround); lights.hemi.intensity = b.hemi * p.hemiMul;
    lights.fill.intensity = b.fill * p.fillMul;
    lights.spots.forEach((s, i) => { s.intensity = b.spots[i] * p.spotsMul; });
  }
  if (floodlights?.beams) {
    const op = theme === 'winter' ? p.beam : p.beam * (qualityName === 'low' ? 0.8 : 1);
    for (const beam of floodlights.beams) beam.material.uniforms.uOpacity.value = op;
  }
}

// ------------------------------------------------------------------ curve keys (Z = left, C = right)
const curveKeys = new Set();
function curveKeyInput() {
  let x = 0;
  if (curveKeys.has('KeyZ')) x -= 1;
  if (curveKeys.has('KeyC')) x += 1;
  return Math.max(-1, Math.min(1, x));
}
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyZ' || e.code === 'KeyC') {
      const t = e.target;
      if (t && /INPUT|TEXTAREA/.test(t.tagName)) return;
      curveKeys.add(e.code);
    }
  });
  window.addEventListener('keyup', (e) => { curveKeys.delete(e.code); });
  window.addEventListener('blur', () => curveKeys.clear());
}

function stickTilt(game) {
  const c = game._shotCharge;
  if (!c || !c.active) return null;
  if (game._curveBase == null) game._curveBase = game.input.moveY || 0;
  const tilt = (game.input.moveY || 0) - game._curveBase;
  if (Math.abs(tilt) < 0.16) return 0;
  return Math.max(-1, Math.min(1, Math.sign(tilt) * (0.35 + (Math.abs(tilt) - 0.16) * 1.6)));
}

export function currentCurve(game) {
  const key = curveKeyInput();
  const tilt = game ? stickTilt(game) : null;
  if (tilt != null) return Math.max(-1, Math.min(1, tilt + key));
  return game && game._curveVal != null ? Math.max(-1, Math.min(1, game._curveVal)) : key;
}

// ------------------------------------------------------------------ kick / sweet spot
const baseApplyKick = Game.prototype._applyKickContact;
Game.prototype._applyKickContact = function (p, hit, isHeader) {
  const res = baseApplyKick.apply(this, arguments);
  const isPass = !isHeader && p && p.kickKind === 'pass';
  if (p && p.isUser && !isPass && !isHeader) {
    const b = this.ball;
    const curve = this._pendingCurve || 0;
    const hs = Math.hypot(b.vel.x, b.vel.z);
    if (curve && hs > 0.01) {
      // side spin bends the flight; a small starting angle makes the bend read at once
      b.omega.y = -curve * 12;
      const ang = curve * 0.05;
      const c = Math.cos(ang), s = Math.sin(ang);
      const vx = b.vel.x * c - b.vel.z * s;
      const vz = b.vel.x * s + b.vel.z * c;
      b.vel.x = vx; b.vel.z = vz;
    }
    const power = p.kickPower;
    if (power >= 0.76 && power <= 0.88) {
      b.vel.x *= 1.06; b.vel.z *= 1.06;
      try { window.__flareToast?.('SWEET STRIKE!'); } catch (err) { /* ignore */ }
      const btn = typeof document !== 'undefined' ? document.getElementById('btn-kick') : null;
      if (btn) {
        btn.classList.add('sweet');
        setTimeout(() => btn.classList.remove('sweet'), 420);
      }
    }
    this._pendingCurve = 0;
  }
  return res;
};

// ------------------------------------------------------------------ ankle breaker + per-step input tracking
const baseStep = Game.prototype.step;
Game.prototype.step = function (dt) {
  const u0 = this.user;
  const chargingBefore = !!(this._shotCharge && this._shotCharge.active);
  if (chargingBefore && u0) {
    this._curveVal = currentCurve(this);
    if (!this.input.kickHeld) this._pendingCurve = this._curveVal;
  } else if (!chargingBefore) {
    this._curveBase = null;
    if (!(this._shotCharge && this._shotCharge.active)) this._curveVal = 0;
  }
  const res = baseStep.call(this, dt);
  // Charge released this tick: remember the curve for the kick that follows.
  if (chargingBefore && !(this._shotCharge && this._shotCharge.active) && this._curveVal != null) {
    this._pendingCurve = this._curveVal;
  }
  const u = this.user;
  if (u && this.phase === 'play' && this.timeLeft > 0) {
    // cooldowns
    this._ankleCd = Math.max(0, (this._ankleCd || 0) - dt);
    for (const p of this.all) {
      if (p._ankleCd > 0) p._ankleCd -= dt;
      else p._ankleCd = 0;
    }
    const hasBall = this.userHasBallNow ? this.userHasBallNow() : false;
    if (hasBall && u.state !== 'slide' && u.state !== 'stumble' && (u.speed || 0) >= 4.0 && this._ankleCd <= 0) {
      const fx = Math.cos(u.facing), fz = Math.sin(u.facing);
      for (const o of this.all) {
        if (o.team === u.team || o.sentOff) continue;
        if (o.state === 'slide' || o.state === 'stumble' || o.state === 'celebrate') continue;
        if ((o._ankleCd || 0) > 0) continue;
        const dx = o.pos.x - u.pos.x, dz = o.pos.z - u.pos.y;
        const d = Math.hypot(dx, dz);
        if (d < 0.2 || d > 1.12) continue;
        if ((dx * fx + dz * fz) / d < 0.55) continue;
        o.startStumble(fx, fz, 1.0);
        o._ankleCd = 2.4;
        this._ankleCd = 1.6;
        try { window.dispatchEvent(new CustomEvent('flare-ankle-breaker')); } catch (err) { /* ignore */ }
        break;
      }
    }
  }
  return res;
};
