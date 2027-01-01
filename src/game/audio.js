// Synthesized match audio: crowd bed, kicks, whistle, post, goal roar and tackles.
// No audio files are needed: every sound is built from short Web Audio buffers and
// oscillators. The audio context starts on the first tap, click or key press.
import { Game } from './game.js';

const A = {
  ctx: null, master: null, crowdGain: null, enabled: true, volume: 0.65,
  noiseBuf: null, ready: false,
};

function makeNoise(ctx, seconds = 2.5) {
  const len = Math.floor(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    last = (last + 0.02 * white) / 1.02; // brown-ish noise for a warm crowd
    d[i] = last * 3.2 + white * 0.12;
  }
  return buf;
}

export function ensureAudio() {
  if (typeof window === 'undefined') return null;
  if (A.ctx) { if (A.ctx.state === 'suspended') A.ctx.resume().catch(() => {}); return A; }
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  try {
    const ctx = new AC();
    A.ctx = ctx;
    A.master = ctx.createGain();
    A.master.gain.value = A.enabled ? A.volume : 0;
    A.master.connect(ctx.destination);
    A.noiseBuf = makeNoise(ctx, 2.5);

    // looping crowd bed: brown noise through a soft band-pass with a slow swell
    const src = ctx.createBufferSource();
    src.buffer = A.noiseBuf; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 520; bp.Q.value = 0.55;
    const g = ctx.createGain(); g.gain.value = 0.055;
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.13;
    const lfoGain = ctx.createGain(); lfoGain.gain.value = 0.018;
    lfo.connect(lfoGain).connect(g.gain);
    src.connect(bp).connect(g).connect(A.master);
    src.start(); lfo.start();
    A.crowdGain = g;
    A.ready = true;
  } catch (err) {
    A.ctx = null; A.ready = false;
  }
  return A;
}

function tone(freq, dur, type = 'sine', gain = 0.3, slideTo = null, delay = 0) {
  if (!A.ready || !A.enabled) return;
  const ctx = A.ctx, t0 = ctx.currentTime + delay;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t0);
  if (slideTo) o.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  o.connect(g).connect(A.master);
  o.start(t0); o.stop(t0 + dur + 0.02);
}

function noiseBurst(dur, freq, gain = 0.3, q = 0.8, delay = 0) {
  if (!A.ready || !A.enabled) return;
  const ctx = A.ctx, t0 = ctx.currentTime + delay;
  const src = ctx.createBufferSource(); src.buffer = A.noiseBuf;
  src.playbackRate.value = 0.8 + Math.random() * 0.5;
  const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain();
  g.gain.setValueAtTime(0.0001, t0);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t0 + 0.012);
  g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  src.connect(f).connect(g).connect(A.master);
  src.start(t0, Math.random() * 1.5, dur + 0.05);
}

export const audio = {
  ensure: ensureAudio,
  get enabled() { return A.enabled; },
  setEnabled(v) {
    A.enabled = !!v;
    if (A.master) A.master.gain.value = A.enabled ? A.volume : 0;
  },
  setVolume(v) {
    A.volume = Math.max(0, Math.min(1, v));
    if (A.master && A.enabled) A.master.gain.value = A.volume;
  },
  setCrowd(level) {
    if (!A.crowdGain) return;
    A.crowdGain.gain.setTargetAtTime(0.045 + level * 0.11, A.ctx.currentTime, 0.35);
  },
  kick(power = 0.7, type = 'kick', isUser = false) {
    if (!A.enabled) return;
    const g = (isUser ? 0.42 : 0.26) * (0.55 + power * 0.65);
    if (type === 'pass') {
      tone(150, 0.09, 'triangle', g * 0.55, 75);
      noiseBurst(0.06, 1100, g * 0.3, 1.1);
    } else if (type === 'header') {
      tone(115, 0.1, 'sine', g * 0.8, 60);
      noiseBurst(0.05, 700, g * 0.24, 1.2);
    } else if (type === 'slide') {
      noiseBurst(0.22, 1900, g * 0.25, 0.7);
      tone(80, 0.12, 'sine', g * 0.7, 45);
    } else {
      tone(135, 0.13, 'sine', g, 52);
      tone(260, 0.05, 'triangle', g * 0.4, 120);
      noiseBurst(0.08, 1500 + power * 700, g * 0.42, 0.9);
    }
  },
  bounce(speed) {
    if (!A.enabled || speed < 2) return;
    const g = Math.min(0.2, 0.035 + speed * 0.012);
    tone(120, 0.07, 'sine', g, 65);
    noiseBurst(0.04, 850, g * 0.25, 1.0);
  },
  post() {
    if (!A.enabled) return;
    tone(660, 0.5, 'triangle', 0.3, 610);
    tone(1010, 0.35, 'sine', 0.16, 990);
    noiseBurst(0.05, 3200, 0.14, 2.2);
  },
  net() {
    if (!A.enabled) return;
    noiseBurst(0.18, 2400, 0.14, 0.8);
    tone(140, 0.12, 'sine', 0.16, 80);
  },
  tackle() {
    if (!A.enabled) return;
    tone(90, 0.18, 'sine', 0.34, 45);
    noiseBurst(0.16, 900, 0.24, 0.7);
  },
  foul() {
    if (!A.enabled) return;
    this.whistle(0.34);
    tone(85, 0.16, 'sine', 0.28, 45, 0.06);
  },
  whistle(dur = 0.5) {
    if (!A.enabled) return;
    // short referee whistle: two close high tones with a small trill
    const ctx = A.ctx, t0 = ctx.currentTime;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.16, t0 + 0.015);
    g.gain.setValueAtTime(0.16, t0 + dur * 0.75);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    const lfo = ctx.createOscillator(); lfo.frequency.value = 32;
    const lg = ctx.createGain(); lg.gain.value = 38;
    lfo.connect(lg);
    for (const f of [2380, 2660]) {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f;
      lg.connect(o.frequency);
      o.connect(g); o.start(t0); o.stop(t0 + dur + 0.02);
    }
    g.connect(A.master);
    lfo.start(t0); lfo.stop(t0 + dur + 0.02);
  },
  goal(home = true) {
    if (!A.enabled) return;
    this.whistle(0.28);
    // crowd roar swell
    const ctx = A.ctx, t0 = ctx.currentTime + 0.12;
    const src = ctx.createBufferSource(); src.buffer = A.noiseBuf; src.loop = true;
    const bp = ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.setValueAtTime(420, t0);
    bp.frequency.linearRampToValueAtTime(900, t0 + 0.5); bp.Q.value = 0.5;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(home ? 0.34 : 0.22, t0 + 0.28);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 2.7);
    src.connect(bp).connect(g).connect(A.master);
    src.start(t0, 0.2); src.stop(t0 + 2.9);
    // bright triad stab under the roar
    const root = home ? 392 : 311;
    tone(root, 0.55, 'triangle', 0.11, null, 0.1);
    tone(root * 1.25, 0.55, 'triangle', 0.09, null, 0.14);
    tone(root * 1.5, 0.65, 'triangle', 0.08, null, 0.18);
  },
};

// Resume audio after the first gesture on any device.
if (typeof window !== 'undefined') {
  window.__flareAudio = audio;
  const wake = () => { ensureAudio(); window.removeEventListener('pointerdown', wake, true); window.removeEventListener('keydown', wake, true); };
  window.addEventListener('pointerdown', wake, true);
  window.addEventListener('keydown', wake, true);
}

// ---- engine hooks
const baseApply = Game.prototype._applyKickContact;
Game.prototype._applyKickContact = function (p, hit, isHeader) {
  const res = baseApply.call(this, p, hit, isHeader);
  if (typeof window === 'undefined' || !A.ctx) return res;
  const isPass = !isHeader && p.kickKind === 'pass';
  const type = isHeader ? 'header' : isPass ? 'pass' : p.kickKind === 'shoot' || p.kickKind === 'kick' ? 'kick' : 'clear';
  const power = isHeader ? (p.ai.headerPower || 0.72) : p.kickPower;
  audio.kick(power, type === 'clear' ? 'kick' : type, p === this.user);
  return res;
};

const baseDrain = Game.prototype.drainBallEvents;
Game.prototype.drainBallEvents = function () {
  const ev = this.ball && this.ball.events;
  if (ev && ev.length && typeof window !== 'undefined' && A.ctx) {
    for (const e of ev) {
      if (e.type === 'bounce' && e.speed > 2) audio.bounce(e.speed);
      else if (e.type === 'post') audio.post();
      else if (e.type === 'net') audio.net();
    }
  }
  return baseDrain.call(this);
};

const baseGoal = Game.prototype._triggerGoal;
Game.prototype._triggerGoal = function (team, ownGoal) {
  const res = baseGoal.call(this, team, ownGoal);
  if (typeof window !== 'undefined' && A.ctx) audio.goal(team === 0);
  return res;
};

const baseStartMatch = Game.prototype.startMatch;
Game.prototype.startMatch = function (...args) {
  const res = baseStartMatch.apply(this, args);
  if (typeof window !== 'undefined' && A.ctx) setTimeout(() => audio.whistle(0.45), 120);
  return res;
};
const baseKickoff = Game.prototype._beginKickoff;
Game.prototype._beginKickoff = function (...args) {
  const res = baseKickoff.apply(this, args);
  if (typeof window !== 'undefined' && A.ctx) audio.whistle(0.4);
  return res;
};
const baseFinish = Game.prototype.finishMatch;
Game.prototype.finishMatch = function (...args) {
  const wasEnded = this.phase === 'ended';
  const res = baseFinish.apply(this, args);
  if (!wasEnded && typeof window !== 'undefined' && A.ctx) setTimeout(() => audio.whistle(0.75), 60);
  return res;
};
