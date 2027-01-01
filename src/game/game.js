// Match orchestration: full 11v11 (4-3-3, you as centre forward), contact-based
// kicking/tackling/headers, passing, scoring, clock, kickoffs, goal celebrations
// with slow-mo and camera cut, plus the broadcast follow camera.
import * as THREE from 'three';
import { FIELD, TEAMS, FORMATION_433, formationSpot } from './constants.js';
import { Player, FOOT_RADIUS, HEAD_RADIUS, KICK_CONTACT_START, KICK_CONTACT_END } from './player.js';
import { Ball } from './ball.js';
import { updateAI } from './ai.js';
import { clamp, lerp, smoothstep } from '../core/textures.js';

const R = FIELD.BALL_R;
const DRIBBLE_RADIUS = 1.08;
const DRIBBLE_RETAIN_RADIUS = 1.6;
const DRIBBLE_ORBIT_RADIUS = 0.94;
const DRIBBLE_LEAD_MIN = 0.54;
const DRIBBLE_LEAD_MAX = 0.70;
const USER_SPEED = 7.15;
const SPRINT_MULT = 1.30; // sprint speed while stamina lasts (1.25-1.35)
const SPRINT_DURATION = 2.4; // seconds of full sprint stamina
const SPRINT_REFILL = 3.2; // seconds to refill from empty
const SPRINT_AGILITY = 0.82; // lower acceleration and turn rate while sprinting
const GOAL_DURATION = 3.9;
const CONFETTI_HOME = [0, 1, 2, 3, 7];
const CONFETTI_AWAY = [4, 3, 1, 6, 2];
const SPARK_WARM = [[1.0, 0.66, 0.26], [1.0, 0.88, 0.6], [1.0, 0.45, 0.2]];
const SPARK_POST = [[1.0, 0.9, 0.7], [0.75, 0.88, 1.0], [1.0, 0.55, 0.25]];

function gkKit(teamKit, numberColor) {
  return {
    shirt: teamKit.gkShirt, shirtDark: 0x12151f, shorts: teamKit.gkShorts, socks: teamKit.gkSocks,
    accent: teamKit.accent, numberColor,
  };
}

// swept sphere (foot / head) against a ball sphere; returns first contact in [0,1]
function sweepPointSphere(ax, ay, az, bx, by, bz, cx, cy, cz, radius) {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const mx = ax - cx, my = ay - cy, mz = az - cz;
  const C = mx * mx + my * my + mz * mz - radius * radius;
  if (C <= 0) {
    const len = Math.hypot(-mx, -my, -mz) || 1;
    return { t: 0, px: ax, py: ay, pz: az, nx: -mx / len, ny: -my / len, nz: -mz / len };
  }
  const A = dx * dx + dy * dy + dz * dz;
  if (A < 1e-10) return null;
  const B = 2 * (mx * dx + my * dy + mz * dz);
  const disc = B * B - 4 * A * C;
  if (disc < 0) return null;
  const t = (-B - Math.sqrt(disc)) / (2 * A);
  if (t < 0 || t > 1) return null;
  const px = ax + dx * t, py = ay + dy * t, pz = az + dz * t;
  const nx = cx - px, ny = cy - py, nz = cz - pz;
  const l = Math.hypot(nx, ny, nz) || 1;
  return { t, px, py, pz, nx: nx / l, ny: ny / l, nz: nz / l };
}

function closestOnSeg2D(px, pz, ax, az, bx, bz) {
  const dx = bx - ax, dz = bz - az;
  const l2 = dx * dx + dz * dz;
  let t = l2 > 1e-9 ? ((px - ax) * dx + (pz - az) * dz) / l2 : 0;
  t = clamp(t, 0, 1);
  const cx = ax + dx * t, cz = az + dz * t;
  return { d: Math.hypot(px - cx, pz - cz), cx, cz, t };
}

export class Game {
  constructor({ scene, camera, textures, particles, stadium, postfx, sssLight, events = {}, qualityName = 'medium' }) {
    this.scene = scene;
    this.lowDetail = qualityName === 'low';
    this.camera = camera;
    this.textures = textures;
    this.particles = particles;
    this.stadium = stadium;
    this.postfx = postfx;
    this.sssLight = sssLight;
    this.events = events;

    this.input = { moveX: 0, moveY: 0, kickHeld: false, sprintHeld: false, sprint: false, curve: 0 };
    this.pending = { kick: false, slide: false, jump: false, pass: false };
    this.callTimer = 0;
    this.stamina = 1;
    this.sprinting = false;
    this.sprintLocked = false;
    this.aimDir = { x: 1, z: 0 };
    this.aimAngle = 0;
    this.matchCoins = 0;
    this.passTarget = null;
    this.profile = null;
    this.stats = { speed: 1, shot: 1, curve: 1, dribble: 0 };
    this.aiStats = this._freshStats();

    this.scores = [0, 0];
    this.timeLeft = FIELD.MATCH_TIME;
    this.phase = 'menu';
    this.kickoffTimer = 0;
    this.goalTime = 0;
    this.goalSlowTimer = 0;
    this.goalScorer = null;
    this.goalTeam = 0;
    this.goalBannerDone = false;
    this.nextBurst = 0;
    this.flash = 0;
    this.time = 0;
    this.realTime = 0;
    this.elapsed = 0;
    this.motionSmooth = 0;
    this.shake = 0;
    this.camSnap = true;
    this.camPos = new THREE.Vector3(24, 10, 18);
    this.camLook = new THREE.Vector3(0, 1, 0);
    this._tmpVec = new THREE.Vector3();

    this._createPlayers();
    this.ball = new Ball(scene, textures, sssLight, textures.blob);
    this._createPassMarker();
    this._resetAIState();
    this.enterMenu();
  }

  _freshStats() {
    return { passes: 0, userPasses: 0, clears: 0, shots: 0, ownGoals: 0, safetyAdjusts: 0, passLog: [] };
  }

  _createPlayers() {
    // [name, number, skin, hair, boot, hairStyle]
    const homePlayers = [
      ['You', 10, 0xd9a37a, 0x24160f, 0x101522, 0],
      ['Juno', 7, 0x915f3d, 0x0e0b09, 0x1b2440, 1],
      ['Rafa', 11, 0xf0c29d, 0x5a3a24, 0xf2f3f6, 2],
      ['Kai', 6, 0xb97b52, 0x1a110d, 0x101522, 0],
      ['Milo', 8, 0x6f4a33, 0x0c0b0a, 0xf2f3f6, 3],
      ['Theo', 14, 0xe2b48c, 0x2b1b12, 0x1b2440, 1],
      ['Owen', 3, 0xd9a37a, 0x3a2415, 0x101522, 2],
      ['Zane', 4, 0x8a5738, 0x0e0b09, 0xf2f3f6, 0],
      ['Iker', 5, 0xc68d63, 0x24160f, 0x101522, 3],
      ['Luca', 2, 0x5e3a25, 0x0c0b0a, 0x1b2440, 1],
      ['Nico', 1, 0xf0c29d, 0x5a3a24, 0x22160e, 2],
    ];
    const awayPlayers = [
      ['Vega', 9, 0xb97b52, 0x1a110d, 0x1d1f2a, 3],
      ['Dante', 11, 0x6f4a33, 0x0c0b0a, 0xf2f3f6, 0],
      ['Rio', 7, 0xdca57a, 0x2b1b12, 0x1d1f2a, 2],
      ['Rook', 4, 0x8a5738, 0x0e0b09, 0x1d1f2a, 1],
      ['Soren', 8, 0xe2b48c, 0x5a3a24, 0xf2f3f6, 0],
      ['Ari', 10, 0xf7d7b5, 0x3a2415, 0x1d1f2a, 3],
      ['Bram', 3, 0xd9a37a, 0x24160f, 0xf2f3f6, 2],
      ['Knox', 5, 0x5e3a25, 0x0c0b0a, 0x1d1f2a, 0],
      ['Enzo', 6, 0xb97b52, 0x1a110d, 0xf2f3f6, 1],
      ['Taro', 2, 0xf0c29d, 0x2b1b12, 0x1d1f2a, 2],
      ['Dax', 1, 0xe2b48c, 0x2b1b12, 0x1b1d27, 1],
    ];
    this.home = [];
    this.away = [];
    this.all = [];
    for (const team of [0, 1]) {
      const kit = TEAMS[team];
      const squad = team === 0 ? homePlayers : awayPlayers;
      for (let i = 0; i < FORMATION_433.length; i++) {
        const [name, number, skin, hair, boot, hairStyle] = squad[i];
        const role = FORMATION_433[i].role;
        const isGK = role === 'gk';
        const numberColor = isGK ? (team === 0 ? '#101522' : '#f4f1e6') : '#fff6e6';
        const opts = {
          team, index: i, role,
          kit: isGK ? gkKit(kit, team === 0 ? '#101522' : '#130f22') : kit,
          name, number, isUser: team === 0 && i === 0,
          skin, skinCss: `#${skin.toString(16).padStart(6, '0')}`, hair, boot, hairStyle, numberColor,
          fabricNormal: this.textures.fabric, blobTexture: this.textures.blob, sssLight: this.sssLight,
          lowDetail: this.lowDetail, x: 0, z: 0, facing: team === 0 ? 0 : Math.PI,
        };
        const p = new Player(this.scene, opts);
        const slot = formationSpot(team, i, {});
        p.homeSlot = { x: slot.x, z: slot.z, role: slot.role };
        if (team === 0) this.home.push(p); else this.away.push(p);
        this.all.push(p);
      }
    }
    this.user = this.home[0];
  }

  _createPassMarker() {
    // Gold ground ring under the teammate selected by the aim arrow.
    const mat = new THREE.MeshBasicMaterial({
      color: 0xffe27a, transparent: true, opacity: 0.92, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, side: THREE.DoubleSide,
    });
    const outer = new THREE.Mesh(new THREE.TorusGeometry(0.88, 0.065, 8, 42), mat);
    outer.rotation.x = -Math.PI / 2;
    const inner = new THREE.Mesh(new THREE.TorusGeometry(0.66, 0.022, 6, 36), mat);
    inner.rotation.x = -Math.PI / 2;
    outer.layers.set(1); inner.layers.set(1);
    outer.renderOrder = 5; inner.renderOrder = 5;
    const marker = new THREE.Group();
    marker.add(outer, inner);
    marker.position.y = 0.042;
    marker.layers.set(1);
    marker.visible = false;
    this.scene.add(marker);
    this.passMarker = marker;
    this.passMarkerMat = mat;
  }

  _resetSprint() {
    this.stamina = 1;
    this.sprinting = false;
    this.sprintLocked = false;
    this.input.sprintHeld = false;
    this.input.sprint = false;
    if (this.user) {
      this.user.sprintAgility = 1;
      this.user.aimAngle = this.user.facing;
      if (this.user.ai) this.user.ai.curl = 0;
    }
    this.passTarget = null;
  }

  // Locker striker profile: kit/celebration look plus small stat effects.
  // pace -> run speed, shooting -> kick power, dribble -> tighter magnet orbit,
  // curve -> stronger bend on the ball.
  setProfile(profile) {
    this.profile = profile || null;
    const s = (profile && profile.stats) || { sho: 86, pac: 86, dri: 86, cur: 86 };
    this.stats = {
      speed: 1 + (s.pac - 86) * 0.0025,
      shot: 1 + (s.sho - 86) * 0.0035,
      curve: 1 + (s.cur - 86) * 0.008,
      dribble: (s.dri - 86) * 0.004,
    };
    if (this.user && profile) this.user.applyLook(profile);
  }

  _resetAIState() {
    for (const p of this.all) {
      if (p.isUser) continue;
      p.ai.think = 0.05 + Math.random() * 0.1;
      p.ai.intent = 'none';
      p.ai.passTarget = null;
      p.ai.shootBias = Math.random();
      p.ai.cooldown = 0; p.ai.passCooldown = 0; p.ai.tackleCooldown = 0; p.ai.kickCooldown = 0; p.ai.ankleCooldown = 0;
      p.ai.curl = 0; p.ai.aimX = 1; p.ai.aimZ = 0; p.ai.power = 0.6; p.ai.forceShoot = false;
      p.ai.headerAim = null;
    }
  }

  // ------------------------------------------------------------------ flow
  _placeFormation() {
    const spot = {};
    for (const team of [0, 1]) {
      const list = team === 0 ? this.home : this.away;
      const facing = team === 0 ? 0 : Math.PI;
      for (const p of list) {
        formationSpot(team, p.index, spot);
        let x = spot.x, z = spot.z;
        // Kickoff: both teams start in their own half; the user's striker is
        // closest to the centre spot and the AI centre forward waits just behind.
        if (p.index === 0) { x = team === 0 ? -1.0 : 2.4; z = team === 0 ? 0.12 : -0.25; }
        else if (p.index === 1) { x = team === 0 ? -2.6 : 2.8; z = -7.2; }
        else if (p.index === 2) { x = team === 0 ? -2.6 : 2.8; z = 7.2; }
        p.resetTo(x, z, facing, 'idle');
      }
    }
  }

  enterMenu() {
    this.phase = 'menu';
    this.scores = [0, 0];
    this.timeLeft = FIELD.MATCH_TIME;
    this.goalScorer = null;
    this.nextBurst = 0;
    this.flash = 0;
    this.callTimer = 0;
    this.pending.pass = false;
    this._resetSprint();
    this.aiStats = this._freshStats();
    this._resetAIState();
    this._placeFormation();
    this.ball.reset(0, 0);
    this.particles.clear();
    this.postfx.resetHistory();
    this.camSnap = true;
    this.events.onEnterMenu?.();
  }

  startMatch() {
    this.scores = [0, 0];
    this.matchCoins = 0;
    this.timeLeft = FIELD.MATCH_TIME;
    this.elapsed = 0;
    this.phase = 'kickoff';
    this.kickoffTimer = 1.25;
    this.goalScorer = null;
    this.goalTime = 0; this.goalSlowTimer = 0;
    this.flash = 0;
    this.callTimer = 0;
    this._resetSprint();
    this.aiStats = this._freshStats();
    this._resetAIState();
    this.pending.kick = false; this.pending.slide = false; this.pending.jump = false; this.pending.pass = false;
    this.input.kickHeld = false;
    this._placeFormation();
    this.ball.reset(0, 0);
    this.particles.clear();
    this.postfx.resetHistory();
    this.camSnap = true;
    this.events.onKickoff?.();
  }

  _beginKickoff() {
    this.phase = 'kickoff';
    this.kickoffTimer = 1.2;
    this.callTimer = 0;
    this._resetSprint();
    this._resetAIState();
    this.pending.kick = false; this.pending.slide = false; this.pending.jump = false; this.pending.pass = false;
    this.input.kickHeld = false;
    this._placeFormation();
    this.ball.reset(0, 0);
    this.particles.clear();
    this.postfx.resetHistory();
    this.camSnap = true;
    this.events.onKickoff?.();
  }

  finishMatch() {
    if (this.phase === 'ended') return;
    this.phase = 'ended';
    this.input.kickHeld = false;
    this.input.sprintHeld = false; this.input.sprint = false;
    this.sprinting = false;
    if (this.user) this.user.sprintAgility = 1;
    this.passTarget = null;
    if (this.user && this.user.aimArrow) this.user.aimArrow.visible = false;
    if (this.passMarker) this.passMarker.visible = false;
    for (const p of this.all) { p.setMove(0, 0, 0); p.state = 'idle'; p.moveActive = false; }
    this.postfx.resetHistory();
    const result = this.scores[0] > this.scores[1] ? 'win' : (this.scores[0] < this.scores[1] ? 'lose' : 'draw');
    const reward = result === 'win' ? 80 : result === 'draw' ? 35 : 10;
    this.matchCoins = (this.matchCoins || 0) + reward;
    this.events.onCoins?.(reward, result === 'win' ? 'WIN BONUS' : result === 'draw' ? 'DRAW BONUS' : 'MATCH BONUS');
    this.events.onEnd?.({ home: this.scores[0], away: this.scores[1], result, coins: this.matchCoins });
  }

  requestKick() { if (this.phase === 'play') this.pending.kick = true; }
  requestSlide() { if (this.phase === 'play') this.pending.slide = true; }
  requestJump() { if (this.phase === 'play') this.pending.jump = true; }
  requestPass() { if (this.phase === 'play') this.pending.pass = true; }

  // The user's pass is a quick one-touch pass: aim at the best mate and strike the
  // ball at the feet directly, so a sideways or backward-angled pass still works.
  _userPass(p, target, ax, az, power, along) {
    const b = this.ball;
    p.kickKind = 'pass'; p.kickPower = power; p.kickAim.set(ax, az);
    p.kickPassTo = target ? target.name : null;
    p.facing = Math.atan2(az, ax); p.ai.curl = 0;
    p.kickCooldown = Math.max(p.kickCooldown || 0, 0.12);
    this._applyKickContact(p, { px: b.pos.x, py: b.pos.y, pz: b.pos.z, nx: ax, ny: 0, nz: az }, false);
    p.kickKind = 'kick'; p.kickPassTo = null;
  }

  // Aim direction shown by the arrow: stick direction when the stick is held,
  // otherwise the way the player faces. Used by the arrow, the receiver marker
  // and the pass selection, for touch and keyboard alike.
  _userAimDir() {
    const mx = this.input.moveX, my = this.input.moveY;
    const mag = Math.hypot(mx, my);
    if (mag > 0.12) return { x: my / mag, z: mx / mag };
    const f = this.user.facing;
    return { x: Math.cos(f), z: Math.sin(f) };
  }

  _updateAimState() {
    const aim = this._userAimDir();
    this.aimDir = aim;
    this.aimAngle = Math.atan2(aim.z, aim.x);
    if (this.user) this.user.aimAngle = this.aimAngle;
    this.passTarget = this._bestPassTargetForUser(aim);
  }

  // Pick the mate that best fits the aim arrow. Teammates inside a 45 degree
  // cone around the arrow are scored by angle first, then distance and how open
  // they are. If nobody is inside the cone, return null so the pass goes into
  // space along the arrow.
  _bestPassTargetForUser(aim = this._userAimDir()) {
    const u = this.user;
    const cone = Math.cos(Math.PI / 4); // about 45 degrees each side of the arrow
    let best = null, bestScore = -1e9;
    for (const m of this.home) {
      if (m === u || m.isKeeper) continue;
      const dx = m.pos.x - u.pos.x, dz = m.pos.y - u.pos.y;
      const md = Math.hypot(dx, dz);
      if (md < 2.2 || md > 42) continue;
      const dot = clamp((dx * aim.x + dz * aim.z) / md, -1, 1);
      if (dot < cone) continue;
      let open = 99;
      for (const o of this.away) open = Math.min(open, Math.hypot(o.pos.x - m.pos.x, o.pos.y - m.pos.y));
      const score = dot * 20 - md * 0.045 + Math.min(open, 8) * 0.28;
      if (score > bestScore) { bestScore = score; best = m; }
    }
    return best;
  }

  _updateAimVisual() {
    const inMatch = this.phase === 'play' || this.phase === 'kickoff';
    if (this.user && this.user.aimArrow) this.user.aimArrow.visible = inMatch;
    const marker = this.passMarker;
    if (!marker) return;
    const t = this.passTarget, u = this.user, b = this.ball;
    const nearBall = u && b && Math.hypot(b.pos.x - u.pos.x, b.pos.z - u.pos.y) < 2.3 && b.pos.y < 1.15;
    if (inMatch && t && nearBall) {
      marker.visible = true;
      marker.position.set(t.pos.x, 0.042, t.pos.y);
      const pulse = 1 + 0.055 * Math.sin(this.realTime * 7.5);
      marker.scale.setScalar(pulse);
      marker.rotation.y = this.realTime * 0.8;
      if (this.passMarkerMat) this.passMarkerMat.opacity = 0.76 + 0.2 * Math.sin(this.realTime * 7.5);
    } else {
      marker.visible = false;
    }
  }

  getTimeScale() { return this.phase === 'goal' && this.goalSlowTimer > 0 ? 0.4 : 1.0; }

  _userAim() {
    const mx = this.input.moveX, my = this.input.moveY;
    const mag = Math.hypot(mx, my);
    let x, z;
    if (mag > 0.25) { x = my / mag; z = mx / mag; }
    else { x = Math.cos(this.user.facing); z = Math.sin(this.user.facing); }
    // Light aim assist: if the ball sits close to the chosen line, bend the
    // swing toward it so a running kick connects. The foot still has to reach it.
    const u = this.user, b = this.ball;
    const dx = b.pos.x - u.pos.x, dz = b.pos.z - u.pos.y;
    const dist = Math.hypot(dx, dz);
    if (dist > 0.05 && dist < 2.05 && b.pos.y < 1.2) {
      const bx = dx / dist, bz = dz / dist;
      const dot = x * bx + z * bz;
      if (dot > 0.55) {
        const w = (mag > 0.25 ? 0.72 : 0.86) * smoothstep(0.55, 0.93, dot);
        x += (bx - x) * w; z += (bz - z) * w;
        const l = Math.hypot(x, z) || 1;
        x /= l; z /= l;
      }
    }
    return { x, z };
  }

  // ------------------------------------------------------------------ simulation
  step(dt) {
    switch (this.phase) {
      case 'menu':
        for (const p of this.all) { p.setMove(0, 0, 0); p.update(dt); }
        break;
      case 'kickoff':
        this._updateAimState();
        this.kickoffTimer -= dt;
        for (const p of this.all) { p.setMove(0, 0, 0); p.update(dt); }
        this.ball.pos.set(0, R, 0); this.ball.syncMesh();
        if (this.kickoffTimer <= 0) {
          this.phase = 'play';
          this.events.onPlayStart?.();
        }
        break;
      case 'play':
        this._stepPlay(dt);
        break;
      case 'goal':
        this._stepGoal(dt);
        break;
      case 'ended':
        for (const p of this.all) { p.setMove(0, 0, 0); if (p.state !== 'celebrate') p.update(dt); else p.update(dt); }
        this.ball.step(dt);
        this.drainBallEvents();
        break;
      default: break;
    }
  }

  _stepGoal(dt) {
    for (const p of this.all) {
      p.setMove(0, 0, 0); // celebrate state steers itself; everyone else idles
      p.update(dt);
    }
    this.ball.step(dt);
    this.drainBallEvents();
  }

  _stepPlay(dt) {
    const all = this.all, user = this.user;
    this.callTimer = Math.max(0, this.callTimer - dt);
    this._updateAimState();
    for (const p of all) {
      p._prevX = p.pos.x; p._prevZ = p.pos.y;
      p.touchCooldown = Math.max(0, (p.touchCooldown || 0) - dt);
      p.dribbleCooldown = Math.max(0, (p.dribbleCooldown || 0) - dt);
      p.dribbleHold = Math.max(0, (p.dribbleHold || 0) - dt);
      if (p.ai) p.ai.ankleCooldown = Math.max(0, (p.ai.ankleCooldown || 0) - dt);
    }

    // ---- user movement + sprint stamina
    const mx = this.input.moveX, my = this.input.moveY;
    const mag = Math.hypot(mx, my);
    if (this.sprintLocked && this.stamina >= 0.35) this.sprintLocked = false;
    const wantsSprint = !!this.input.sprint && mag > 0.05 && (user.state === 'idle' || user.state === 'run');
    const sprinting = wantsSprint && !this.sprintLocked && this.stamina > 0;
    this.sprinting = sprinting;
    if (sprinting) {
      this.stamina = Math.max(0, this.stamina - dt / SPRINT_DURATION);
      if (this.stamina <= 0) { this.sprinting = false; this.sprintLocked = true; }
    } else {
      this.stamina = Math.min(1, this.stamina + dt / SPRINT_REFILL);
    }
    user.sprintAgility = this.sprinting ? SPRINT_AGILITY : 1;
    if (mag > 0.05) {
      const n = Math.max(1, mag);
      const speed = USER_SPEED * this.stats.speed * (this.sprinting ? SPRINT_MULT : 1);
      user.setMove(my / n, mx / n, speed * Math.min(1, mag));
    } else {
      user.setMove(0, 0, 0);
    }

    // ---- buffered actions for the user
    if (this.pending.kick) {
      this.pending.kick = false;
      if (user.canKick) {
        const aim = this._userAim();
        // stride speed follows a ball rolling along (or toward) the chosen line
        const along = this.ball.vel.x * aim.x + this.ball.vel.z * aim.z;
        user.ai.curl = 0;
        user.kickStickBase = mx; // stick position at kick start; extra sideways tilt bends the shot
        user.startKick(aim.x, aim.z, 0.62, 1.75 + clamp(along + 0.7, 0, 7.2));
      }
    }
    if (this.pending.pass) {
      this.pending.pass = false;
      const b = this.ball;
      const dBall = Math.hypot(b.pos.x - user.pos.x, b.pos.z - user.pos.y);
      if (user.canKick && dBall < 1.55 && b.pos.y < 1.05) {
        const aim = this.aimDir;
        const target = this.passTarget;
        if (target) {
          const pd = Math.hypot(target.pos.x - user.pos.x, target.pos.y - user.pos.y);
          const lead = clamp(pd / 22, 0.10, 0.38);
          const tx = clamp(target.pos.x + target.vel.x * lead, -FIELD.BALL_WALL_X + 0.8, FIELD.BALL_WALL_X - 0.8);
          const tz = clamp(target.pos.y + target.vel.y * lead, -FIELD.BALL_WALL_Z + 0.8, FIELD.BALL_WALL_Z - 0.8);
          let ax = tx - user.pos.x, az = tz - user.pos.y;
          const al = Math.hypot(ax, az) || 1;
          ax /= al; az /= al;
          const power = clamp(0.26 + pd * 0.0125, 0.30, 0.58);
          const along = b.vel.x * ax + b.vel.z * az;
          this._userPass(user, target, ax, az, power, along);
        } else {
          // No teammate near the aim line: pass into space along the arrow.
          const ax = aim.x, az = aim.z;
          const power = 0.44;
          const along = b.vel.x * ax + b.vel.z * az;
          this._userPass(user, null, ax, az, power, along);
        }
      } else {
        // No ball at the feet: ask the nearest teammate to play it forward to us.
        this.callTimer = 2.2;
        this.events.onCall?.();
      }
    }
    if (this.pending.slide) {
      this.pending.slide = false;
      if (user.canSlide) {
        let ax, az;
        if (mag > 0.35) { ax = my / mag; az = mx / mag; } else { ax = Math.cos(user.facing); az = Math.sin(user.facing); }
        user.startSlide(ax, az);
      }
    }
    if (this.pending.jump) {
      this.pending.jump = false;
      if (user.canJump) user.startJump();
    }
    // hold-to-power + curve: while KICK stays down, power ramps up to contact.
    // Pushing the stick further left or right than at kick start bends the
    // strike (Q/R on a keyboard also bend it). The stick at kick start still
    // sets the aim line, so a normal diagonal run does not add unwanted curve.
    if (user.state === 'kick' && this.input.kickHeld) {
      user.kickPower = clamp(0.62 + user.stateTime * 1.35, 0.62, 1.0);
      const tilt = mx - (user.kickStickBase || 0);
      const stickCurve = Math.abs(tilt) > 0.2 ? clamp(tilt * 1.5, -1, 1) : 0;
      const targetCurl = clamp(stickCurve + (this.input.curve || 0), -1, 1);
      const cur = user.ai.curl || 0;
      user.ai.curl = cur + (targetCurl - cur) * Math.min(1, 12 * dt);
    }

    // ---- AI decisions
    updateAI(this, dt);

    // ---- integrate players
    for (const p of all) p.update(dt);

    // ---- player vs player
    this._resolvePlayerCollisions();

    // ---- ball physics + static collisions
    this.ball.step(dt);
    this.drainBallEvents();

    // ---- contacts (kick sweeps, slide, headers, dribbling)
    this._handleKickSweeps();
    this._handleSlideSweeps();
    this._handleHeaderSweeps();
    this._handleDribbles(dt);
    this._checkAnkleBreaks();

    // remember effector positions for next substep's swept tests
    for (const p of all) {
      p.footSweepPrev[0].copy(p.footWorld[0]);
      p.footSweepPrev[1].copy(p.footWorld[1]);
      p.headSweepPrev.copy(p.headWorld);
    }

    // ---- goal + clock
    if (this._checkGoal()) return;
    this.timeLeft -= dt;
    this.elapsed += dt;
    if (this.timeLeft <= 0) {
      this.timeLeft = 0;
      this.finishMatch();
    }
  }

  _resolvePlayerCollisions() {
    const all = this.all;
    const status = [];
    for (const p of all) status.push({ px: p.pos.x, pz: p.pos.y });
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i], b = all[j];
        // a sliding player passes through the normal body collision; the slide
        // sweep below turns a touch into a stumble / clean tackle instead
        if (a.state === 'slide' || b.state === 'slide') continue;
        const dx = b.pos.x - a.pos.x, dz = b.pos.y - a.pos.y;
        const dist = Math.hypot(dx, dz);
        const minD = 0.82;
        if (dist < minD) {
          let nx, nz;
          if (dist > 1e-4) { nx = dx / dist; nz = dz / dist; } else { nx = 1; nz = 0; }
          const overlap = minD - dist;
          a.pos.x -= nx * overlap * 0.5; a.pos.y -= nz * overlap * 0.5;
          b.pos.x += nx * overlap * 0.5; b.pos.y += nz * overlap * 0.5;
          const rvn = (b.vel.x - a.vel.x) * nx + (b.vel.y - a.vel.y) * nz;
          if (rvn < 0) {
            const imp = -rvn * 0.56;
            a.vel.x -= nx * imp; a.vel.y -= nz * imp;
            b.vel.x += nx * imp; b.vel.y += nz * imp;
          }
          // keep rigs / markers coherent after separation
          a.syncRoot(); a.refreshMarkers();
          b.syncRoot(); b.refreshMarkers();
        }
      }
    }
    // hard clamp again
    const limX = FIELD.PLAYER_WALL_X, limZ = FIELD.PLAYER_WALL_Z;
    for (const p of all) {
      p.pos.x = clamp(p.pos.x, -limX, limX);
      p.pos.y = clamp(p.pos.y, -limZ, limZ);
    }
  }

  _handleKickSweeps() {
    const ball = this.ball;
    for (const p of this.all) {
      if (p.state !== 'kick' || p.kickHit) continue;
      const t = p.stateTime;
      if (t < KICK_CONTACT_START || t > KICK_CONTACT_END + 0.035) continue;
      const a = p.footSweepPrev[1], b = p.footWorld[1];
      // Passes use a slightly wider inside-foot sweep so a pass aimed at a
      // teammate to the side still connects with a ball at the user's feet.
      const sweepR = FOOT_RADIUS + R + (p.kickKind === 'pass' ? 0.26 : 0);
      const hit = sweepPointSphere(a.x, a.y, a.z, b.x, b.y, b.z, ball.pos.x, ball.pos.y, ball.pos.z, sweepR);
      if (!hit) continue;
      p.kickHit = true;
      this._applyKickContact(p, hit, false);
    }
  }

  _applyKickContact(p, hit, isHeader) {
    const ball = this.ball;
    const aimX = p.kickAim.x, aimZ = p.kickAim.y;
    const nh = Math.hypot(hit.nx, hit.nz);
    const nx = nh > 1e-4 ? hit.nx / nh : aimX;
    const nz = nh > 1e-4 ? hit.nz / nh : aimZ;
    let dirX = aimX * 0.80 + nx * 0.12 + Math.cos(p.facing) * 0.08;
    let dirZ = aimZ * 0.80 + nz * 0.12 + Math.sin(p.facing) * 0.08;
    const dl = Math.hypot(dirX, dirZ) || 1;
    dirX /= dl; dirZ /= dl;

    const isPass = !isHeader && p.kickKind === 'pass';
    let power = isPass ? clamp(p.kickPower, 0.16, 0.62) : clamp(p.kickPower, 0.3, 1.0);
    if (isHeader) power = clamp(p.ai.headerPower || 0.72, 0.5, 1.0);
    const pro = p.isUser && !isHeader && !isPass ? this.stats : null;
    if (pro) power = clamp(power * pro.shot, 0.3, 1.12);
    // Sweet spot: timing the held KICK so contact lands at 76-88% charge adds
    // a little extra power to the user's shot.
    let sweet = false;
    if (p.isUser && !isHeader && !isPass) {
      const charge = clamp((p.kickPower - 0.62) / 0.38, 0, 1);
      sweet = charge >= 0.76 && charge <= 0.88;
    }
    // A pass is a lower, controlled kick; power kicks, shots and clearances keep
    // the original full-strength ball physics.
    let speed = isHeader ? 8.2 + 22.5 * power : isPass ? 5.0 + 16.0 * power : 9.5 + 22.5 * power;
    if (sweet) speed *= 1.06;
    const carry = Math.max(0, p.vel.x * dirX + p.vel.y * dirZ) * (isPass ? 0.28 : 0.42);
    const lateralV = p.vel.y * dirX - p.vel.x * dirZ; // player's sideways motion relative to aim
    const total = speed + carry;
    const vy = isHeader ? (1.7 + power * 1.8) : isPass ? (0.28 + power * 0.5) : (1.7 + power * 2.9);
    const curlMul = p.isUser && !isPass && pro ? pro.curve : 1;
    const spinY = clamp(lateralV * (isPass ? 0.55 : 1.35) + (p.ai.curl || 0) * 8.5 * power * curlMul, -18, 18);
    if (p.isUser && !isHeader) p.ai.curl = 0;
    const topSpin = isHeader ? 2.0 + power * 6.5 : isPass ? 2.0 + power * 3.0 : 2.5 + power * 6.5;
    const newVel = new THREE.Vector3(
      dirX * total + p.vel.x * 0.16,
      vy,
      dirZ * total + p.vel.y * 0.16,
    );
    const spin = new THREE.Vector3(dirZ * topSpin, spinY, -dirX * topSpin);
    ball.kick(newVel, spin);
    ball.kickLock = isPass ? 0.26 : 0.32;
    ball.lastKicker = p; ball.lastToucher = p; ball.lastTouchTeam = p.team;

    const stats = this.aiStats;
    if (stats) {
      if (isPass) {
        if (p.isUser) stats.userPasses++;
        else stats.passes++;
        stats.passLog.push({ from: p.name, team: p.team, to: p.kickPassTo || '', time: Math.round(this.elapsed * 10) / 10 });
        if (stats.passLog.length > 80) stats.passLog.shift();
      } else if (!isHeader && p.kickKind === 'clear' && !p.isUser) stats.clears++;
      else if (!isHeader && p.kickKind === 'shoot' && !p.isUser) stats.shots++;
    }

    const cx = hit.px, cz = hit.pz;
    if (isHeader) {
      this.particles.emitDust(cx, 0.2, cz, 5, dirX, dirZ, 0.55, [0.72, 0.72, 0.68]);
      this.shake = Math.max(this.shake, 0.08 + power * 0.07);
      this.events.onKick?.(p, 'header', power);
    } else {
      this.particles.emitGrass(ball.pos.x, ball.pos.z, (isPass ? 7 : 14) + power * (isPass ? 9 : 20), dirX, dirZ, 0.6 + power * 0.7);
      this.particles.emitDust(cx, 0.12, cz, 4 + power * 7, dirX, dirZ, 0.5 + power * 0.5, [0.55, 0.52, 0.44]);
      if (!isPass) this.particles.emitSparks(cx, 0.22, cz, 3 + Math.round(power * 6), SPARK_WARM, 0.6 + power * 0.6);
      if (sweet) {
        this.particles.emitSparks(cx, 0.3, cz, 9, SPARK_WARM, 1.15);
        this.events.onToast?.('SWEET STRIKE!');
      }
      this.shake = Math.max(this.shake, (isPass ? 0.025 : 0.05) + power * (isPass ? 0.05 : 0.10));
      this.events.onKick?.(p, isPass ? 'pass' : 'kick', power);
    }
  }

  _handleSlideSweeps() {
    const ball = this.ball;
    for (const p of this.all) {
      if (p.state !== 'slide') continue;
      const ax = p._prevX ?? p.pos.x, az = p._prevZ ?? p.pos.y;
      const bx = p.pos.x, bz = p.pos.y;

      // --- slide into the ball
      if (!p.slideHitBall && ball.pos.y < 0.98) {
        const c = closestOnSeg2D(ball.pos.x, ball.pos.z, ax, az, bx, bz);
        const rSum = R + 0.5;
        if (c.d < rSum) {
          p.slideHitBall = true;
          const dx = p.slideDir.x, dz = p.slideDir.y;
          const sp = 8.4 + p.vel.length() * 0.55;
          const lateral = (ball.pos.x - p.pos.x) * dz - (ball.pos.z - p.pos.y) * dx;
          const spinY = clamp(lateral * 9.0, -10, 10);
          const top = 4.2;
          ball.kick(
            new THREE.Vector3(dx * sp + ball.vel.x * 0.12, 1.2 + Math.min(0.8, p.vel.length() * 0.06), dz * sp + ball.vel.z * 0.12),
            new THREE.Vector3(dz * top, spinY, -dx * top),
          );
          ball.pos.y = Math.max(ball.pos.y, R + 0.01);
          ball.kickLock = 0.36;
          ball.lastKicker = p; ball.lastToucher = p; ball.lastTouchTeam = p.team;
          this.particles.emitGrass(ball.pos.x, ball.pos.z, 34, dx, dz, 1.15);
          this.particles.emitDust(c.cx, 0.14, c.cz, 10, dx, dz, 0.9);
          this.particles.emitSparks(ball.pos.x, 0.25, ball.pos.z, 6, SPARK_WARM, 0.9);
          this.shake = Math.max(this.shake, 0.12);
          this.events.onKick?.(p, 'slide', 0.7);
        }
      }

      // --- slide tackle through an opponent
      if (p.stateTime < 0.68) {
        const opponents = p.team === 0 ? this.away : this.home;
        for (const o of opponents) {
          if (p.slideHitOpponents.has(o) || o.state === 'celebrate' || o.state === 'stumble') continue;
          if (o.airY > 0.5) continue;
          const c = closestOnSeg2D(o.pos.x, o.pos.y, ax, az, bx, bz);
          if (c.d < 0.80) {
            p.slideHitOpponents.add(o);
            o.startStumble(p.slideDir.x, p.slideDir.y, 0.95);
            // loose ball pops out toward the slide if it is close to the tackle
            if (Math.hypot(ball.pos.x - o.pos.x, ball.pos.z - o.pos.y) < 1.1 && Math.hypot(ball.pos.x - p.pos.x, ball.pos.z - p.pos.y) < 1.5) {
              ball.vel.x += p.slideDir.x * 2.4; ball.vel.z += p.slideDir.y * 2.4;
              ball.vel.y = Math.max(ball.vel.y, 0.8);
            }
            this.particles.emitGrass(o.pos.x, o.pos.y, 16, p.slideDir.x, p.slideDir.y, 0.85);
            this.particles.emitDust(o.pos.x, 0.2, o.pos.y, 6, p.slideDir.x, p.slideDir.y, 0.7);
            this.shake = Math.max(this.shake, 0.14);
            this.events.onTackle?.(p, o);
          }
        }
      }
    }
  }

  _handleHeaderSweeps() {
    const ball = this.ball;
    for (const p of this.all) {
      if (p.state !== 'jump' || p.jumpHeaderHit) continue;
      const a = p.headSweepPrev, b = p.headWorld;
      const hit = sweepPointSphere(a.x, a.y, a.z, b.x, b.y, b.z, ball.pos.x, ball.pos.y, ball.pos.z, HEAD_RADIUS + R);
      if (!hit) continue;
      p.jumpHeaderHit = true;
      if (ball.pos.y < 0.85) continue; // too low for a header: let it bounce off the body instead
      let ax, az;
      if (p.isUser) {
        const mx = this.input.moveX, my = this.input.moveY;
        const mag = Math.hypot(mx, my);
        if (mag > 0.3) { ax = my / mag; az = mx / mag; }
        else {
          const gx = FIELD.HALF_X, distG = Math.max(1, Math.hypot(gx - p.pos.x, -p.pos.y));
          ax = (gx - p.pos.x) / distG; az = (0 - p.pos.y) / distG;
        }
      } else {
        const h = p.ai.headerAim || { x: TEAMS[p.team].attackDir, z: 0 };
        const l = Math.hypot(h.x, h.z) || 1;
        ax = h.x / l; az = h.z / l;
      }
      p.kickAim.set(ax, az);
      p.facing = Math.atan2(az, ax);
      p.ai.headerPower = 0.72;
      this._applyKickContact(p, hit, true);
    }
  }

  _handleDribbles(dt = 1 / 120) {
    const ball = this.ball;
    const user = this.user;
    const userNearBall = Math.hypot(ball.pos.x - user.pos.x, ball.pos.z - user.pos.y) < 1.42;

    // ---- pick one player to carry the ball with dribbling touches
    let controller = null;
    if (ball.pos.y <= R + 0.07 && ball.vel.y <= 0.9 && ball.kickLock <= 0) {
      let bestD = 1e9;
      for (const p of this.all) {
        if (p.state !== 'idle' && p.state !== 'run') continue;
        if (p.airY > 0.03 || p.isKeeper) continue;
        if (!p.moveActive || p.speed < 0.85) continue;
        if (!p.isUser && p.ai && (p.ai.intent === 'shoot' || p.ai.intent === 'pass' || p.ai.intent === 'clear')) continue;
        if (!p.isUser) {
          const attack = TEAMS[p.team].attackDir;
          // AI ball carriers only push the ball upfield, never toward their own line.
          if (p.moveDir.x * attack < 0.05) continue;
          // Home AI never takes the ball away from the user's feet.
          if (p.team === 0 && userNearBall) continue;
        }
        const d = Math.hypot(ball.pos.x - p.pos.x, ball.pos.z - p.pos.y);
        // A player who just had the ball keeps a short claim while turning.
        const reach = (p.dribbleHold || 0) > 0 ? DRIBBLE_RETAIN_RADIUS : DRIBBLE_RADIUS;
        if (d > reach) continue;
        if (p.isUser) { controller = p; break; } // the user always gets first claim
        if (d < bestD) { bestD = d; controller = p; }
      }
    }
    for (const p of this.all) p.dribbleActive = (p === controller);

    if (controller) {
      const p = controller;
      p.dribbleHold = 0.32;
      let dx = ball.pos.x - p.pos.x, dz = ball.pos.z - p.pos.y;
      let dist = Math.hypot(dx, dz);

      // Soft magnet: while the stick is held the ball stays in a tight orbit just
      // ahead of the feet and turns with the player, even through sharp cuts and
      // reversals. It stops once the stick is released, so the ball rolls on.
      // Sprinting slightly loosens the orbit and steering as a cost of extra speed.
      const sprintDribble = p.isUser && this.sprinting;
      const orbitR = Math.max(0.78, DRIBBLE_ORBIT_RADIUS + (sprintDribble ? 0.12 : 0) - (p.isUser ? this.stats.dribble : 0));
      if (dist > orbitR) {
        const nx = dx / dist, nz = dz / dist;
        const pull = Math.min(1, 18 * dt);
        const nd = dist - (dist - orbitR) * pull;
        ball.pos.x = p.pos.x + nx * nd;
        ball.pos.z = p.pos.y + nz * nd;
        const vOut = ball.vel.x * nx + ball.vel.z * nz;
        if (vOut > 0) {
          const damp = Math.min(1, 10 * dt);
          ball.vel.x -= nx * vOut * damp;
          ball.vel.z -= nz * vOut * damp;
        }
        dx = ball.pos.x - p.pos.x; dz = ball.pos.z - p.pos.y; dist = nd;
      }

      // On a sharp turn (or if the ball slips away), touch at once so the ball
      // changes direction with the player instead of running off.
      const turnDot = p.moveDir.x * (p.dribbleDirX || 0) + p.moveDir.y * (p.dribbleDirZ || 0);
      const sharpTurn = turnDot < 0.72;
      p.dribbleDirX = p.moveDir.x; p.dribbleDirZ = p.moveDir.y;
      if (sharpTurn || (dist > 1.02 && (p.dribbleCooldown || 0) > 0.06)) p.dribbleCooldown = 0;

      const minD = 0.585;
      if (dist < minD) {
        // keep the ball just outside the legs
        let nx, nz;
        if (dist > 1e-4) { nx = dx / dist; nz = dz / dist; } else { nx = p.moveDir.x; nz = p.moveDir.y; }
        const overlap = minD - dist;
        ball.pos.x += nx * overlap; ball.pos.z += nz * overlap;
        dx = ball.pos.x - p.pos.x; dz = ball.pos.z - p.pos.y; dist = minD;
      }

      if ((p.dribbleCooldown || 0) <= 0) {
        const speed = p.speed;
        const dirX = p.moveDir.x, dirZ = p.moveDir.y;
        // alternate feet: tap the ball a little to the left and right of the run line
        p.dribbleSide = -(p.dribbleSide || 1);
        const lead = clamp(DRIBBLE_LEAD_MIN + speed * 0.018 + (sprintDribble ? 0.06 : 0), DRIBBLE_LEAD_MIN, DRIBBLE_LEAD_MAX + (sprintDribble ? 0.08 : 0));
        const side = 0.12 * p.dribbleSide;
        const tx = p.pos.x + dirX * lead + (-dirZ) * side;
        const tz = p.pos.y + dirZ * lead + (dirX) * side;
        // steer the ball gently toward that spot ahead of the feet
        const steer = sprintDribble ? 5.2 : 6.4;
        let cx = (tx - ball.pos.x) * steer, cz = (tz - ball.pos.z) * steer;
        const cl = Math.hypot(cx, cz);
        const maxCorr = (dist > 0.96 ? 4.2 : 2.4) * (sprintDribble ? 0.82 : 1);
        if (cl > maxCorr) { cx *= maxCorr / cl; cz *= maxCorr / cl; }
        // small toe touch: forward with the run plus a light side nudge
        const push = 0.22 + speed * 0.010;
        const nudge = 0.26 * p.dribbleSide;
        ball.vel.x = p.vel.x + dirX * push + (-dirZ) * nudge + cx;
        ball.vel.z = p.vel.y + dirZ * push + (dirX) * nudge + cz;
        if (ball.pos.y <= R + 0.035) ball.vel.y = 0;
        ball.omega.x = ball.vel.z / R;
        ball.omega.z = -ball.vel.x / R;
        p.dribbleCooldown = 0.12;

        // Safety net: an AI touch must always keep the ball moving upfield.
        if (!p.isUser) {
          const attack = TEAMS[p.team].attackDir;
          const minFwd = Math.abs(p.vel.x) * 0.22 + 1.0;
          const vFwd = ball.vel.x * attack;
          if (vFwd < minFwd) {
            ball.vel.x += (minFwd - vFwd) * attack;
            if (this.aiStats) this.aiStats.safetyAdjusts++;
          }
        }
        ball.lastToucher = p; ball.lastTouchTeam = p.team;
      }
    }

    // ---- ordinary physical body contacts for players not carrying the ball
    if (ball.pos.y > 0.98) return;
    for (const p of this.all) {
      if (p === controller) continue;
      const st = p.state;
      if (st !== 'idle' && st !== 'run') continue;
      if (p.team === 0 && !p.isUser && userNearBall) continue; // teammates leave the user's ball alone
      if (!p.isUser) {
        if (p.ai && (p.ai.intent === 'shoot' || p.ai.intent === 'pass' || p.ai.intent === 'clear')) continue;
        const attack = TEAMS[p.team].attackDir;
        const ownGoalX = -attack * FIELD.HALF_X;
        const inOwnThird = (p.pos.x - ownGoalX) * attack < (FIELD.HALF_X * 2 / 3);
        // AI bodies never knock the ball toward their own goal line, and a
        // defender backpedalling toward its own goal does not bump the ball.
        if (inOwnThird) continue;
        if (p.moveDir.x * attack < 0.05) continue;
      }
      const dx = ball.pos.x - p.pos.x, dz = ball.pos.z - p.pos.y;
      const dist = Math.hypot(dx, dz);
      const minD = 0.585;
      if (dist >= minD) continue;
      let nx, nz;
      if (dist > 1e-4) { nx = dx / dist; nz = dz / dist; } else { nx = Math.cos(p.facing); nz = Math.sin(p.facing); }
      const overlap = minD - dist;
      ball.pos.x += nx * overlap; ball.pos.z += nz * overlap;
      if ((p.touchCooldown || 0) > 0) continue;
      const rvx = ball.vel.x - p.vel.x, rvz = ball.vel.z - p.vel.y;
      const vn = rvx * nx + rvz * nz;
      if (vn >= 0.08) continue;
      // soft body contact: reflects the closing speed with low restitution
      const e = 0.14;
      const j = -(1 + e) * vn;
      ball.vel.x += nx * j + p.vel.x * 0.05;
      ball.vel.z += nz * j + p.vel.y * 0.05;
      const push = Math.min(0.9, p.vel.length() * 0.1);
      ball.vel.x += nx * push * 0.4; ball.vel.z += nz * push * 0.4;
      ball.omega.x += nz * j * 0.35; ball.omega.z -= nx * j * 0.35;
      p.touchCooldown = 0.085;
      ball.lastToucher = p; ball.lastTouchTeam = p.team;
      if (j > 2.0) {
        this.particles.emitDust(ball.pos.x, 0.08, ball.pos.z, 2, nx, nz, 0.4, [0.6, 0.56, 0.48]);
        this.particles.emitGrass(ball.pos.x, ball.pos.z, 3, nx, nz, 0.4);
      }
    }
  }

  // Ankle breaker: the user carries the ball past a close defender at speed.
  // The defender stumbles and the user earns a small coin reward.
  _checkAnkleBreaks() {
    const p = this.user;
    if (!p || !p.dribbleActive || p.speed < 4.0) return;
    const b = this.ball;
    if (Math.hypot(b.pos.x - p.pos.x, b.pos.z - p.pos.y) > 1.5) return;
    for (const o of this.away) {
      if (o.isKeeper) continue;
      if (o.state !== 'idle' && o.state !== 'run') continue;
      if ((o.ai.ankleCooldown || 0) > 0) continue;
      const dx = o.pos.x - p.pos.x, dz = o.pos.y - p.pos.y;
      const d = Math.hypot(dx, dz);
      if (d > 1.12) continue;
      const ahead = dx * p.moveDir.x + dz * p.moveDir.y;
      if (ahead < 0.15) continue;
      o.startStumble(p.moveDir.x, p.moveDir.y, 0.8);
      o.ai.ankleCooldown = 2.4;
      this.particles.emitSparks(o.pos.x, 0.75, o.pos.y, 8, SPARK_WARM, 0.9);
      this.statsAnkles = (this.statsAnkles || 0) + 1;
      this.events.onCoins?.(5, 'ANKLE BREAKER!');
    }
  }

  _checkGoal() {
    const b = this.ball;
    if (Math.abs(b.pos.z) >= FIELD.GOAL_HALF_Z - 0.05 || b.pos.y >= FIELD.GOAL_H - 0.04) return false;
    const overPlus = b.pos.x > FIELD.HALF_X + R * 0.9;     // into the +X goal -> home scores
    const overMinus = b.pos.x < -FIELD.HALF_X - R * 0.9;   // into the -X goal -> away scores
    if (!overPlus && !overMinus) return false;
    const team = overPlus ? 0 : 1;
    const ownGoal = !!(b.lastKicker && b.lastKicker.team !== team);
    this._triggerGoal(team, ownGoal);
    return true;
  }

  _triggerGoal(team, ownGoal) {
    const attack = TEAMS[team].attackDir;
    const outfield = (team === 0 ? this.home : this.away).filter((p) => !p.isKeeper);
    let scorer = this.ball.lastKicker;
    if (!scorer || scorer.team !== team || scorer.isKeeper) {
      // own goal or unknown: credit the nearest attacker
      let bd = 1e9;
      for (const p of outfield) {
        const d = Math.hypot(p.pos.x - this.ball.pos.x, p.pos.y - this.ball.pos.z);
        if (d < bd) { bd = d; scorer = p; }
      }
    }
    if (ownGoal && this.aiStats) this.aiStats.ownGoals++;
    this.scores[team] += 1;
    this.goalTeam = team;
    this.goalScorer = scorer;
    if (team === 0) {
      const userGoal = !ownGoal && scorer.isUser;
      const reward = userGoal ? 25 : 10;
      this.matchCoins = (this.matchCoins || 0) + reward;
      this.events.onCoins?.(reward, userGoal ? 'GOAL' : 'FLARE GOAL');
    }
    this.phase = 'goal';
    this.goalTime = 0;
    this.goalSlowTimer = 1.45;
    this.nextBurst = 0;
    this.flash = 0.55;
    this.camSnap = true;
    this.postfx.resetHistory();

    // celebration target: a corner flag area in the attacking half
    let tx = attack * FIELD.HALF_X * 0.78;
    let tz = scorer.pos.y >= 0 ? FIELD.HALF_Z * 0.70 : -FIELD.HALF_Z * 0.70;
    if (Math.hypot(scorer.pos.x - tx, scorer.pos.y - tz) < 5.0) tz = -tz;
    scorer.startCelebrate(tx, tz);
    const mates = outfield.filter((p) => p !== scorer);
    let k = 0;
    for (const m of mates) {
      k++;
      const ox = clamp(tx - attack * (1.15 + 0.38 * k), -FIELD.PLAYER_WALL_X + 1, FIELD.PLAYER_WALL_X - 1);
      const oz = clamp(tz + (k % 2 === 0 ? 1 : -1) * (1.45 + (k % 5) * 0.55), -FIELD.HALF_Z + 3.0, FIELD.HALF_Z - 3.0);
      m.startCelebrate(ox, oz);
    }
    // camera angle begins ahead of the scorer's run
    this.goalCamAngle = Math.atan2(tz - scorer.pos.y, tx - scorer.pos.x) + 0.62;
    this.goalScorerStart = { x: scorer.pos.x, z: scorer.pos.y, tx, tz };

    // opening celebration burst
    const colourSet = team === 0 ? CONFETTI_HOME : CONFETTI_AWAY;
    this.particles.emitConfetti(scorer.pos.x, 1.2, scorer.pos.y, 95, 1.15, colourSet);
    this.particles.emitConfetti(attack * FIELD.HALF_X * 0.72, 0.9, FIELD.HALF_Z * 0.14, 45, 1.0, colourSet);
    this.particles.emitConfetti(attack * FIELD.HALF_X * 0.72, 0.9, -FIELD.HALF_Z * 0.14, 45, 1.0, colourSet);
    this.particles.emitConfetti(0, 5.6, FIELD.HALF_Z * 0.38, 50, 0.75, colourSet);
    this.particles.emitConfetti(0, 5.6, -FIELD.HALF_Z * 0.38, 50, 0.75, colourSet);
    this.particles.emitCrowdSparkles(110, team === 0 ? [[0.5, 1.0, 0.92], [1, 1, 1], [1.0, 0.82, 0.55]] : [[1.0, 0.58, 0.62], [1, 1, 1], [1.0, 0.86, 0.5]]);
    this.particles.emitGrass(scorer.pos.x, scorer.pos.y, 26, 0, 0, 0.75);
    this.particles.emitSparks(attack * FIELD.HALF_X * 0.94, 1.0, 0, 24, SPARK_WARM, 1.15);
    this.shake = Math.max(this.shake, 0.22);

    this.events.onGoal?.({
      team, teamName: TEAMS[team].name, scorer: scorer.name, isUserScorer: scorer.isUser, ownGoal,
      ownScorer: ownGoal && this.ball.lastKicker ? this.ball.lastKicker.name : null,
      home: this.scores[0], away: this.scores[1],
    });
  }

  drainBallEvents() {
    const ev = this.ball.events;
    if (!ev.length) return;
    for (const e of ev) {
      if (e.type === 'bounce') {
        if (e.speed > 1.8) {
          const n = Math.min(18, Math.round(e.speed * 1.4));
          this.particles.emitDust(e.x, 0.06, e.z, Math.ceil(n * 0.5), 0, 0, 0.5, [0.6, 0.55, 0.47]);
          this.particles.emitGrass(e.x, e.z, n, 0, 0, 0.55);
          this.particles.emitSparks(e.x, 0.1, e.z, e.speed > 7 ? 4 : 1, SPARK_WARM, 0.55);
          this.shake = Math.max(this.shake, Math.min(0.12, e.speed * 0.01));
        }
      } else if (e.type === 'board') {
        const n = Math.min(20, 5 + Math.round(e.speed * 1.5));
        this.particles.emitDust(e.x, 0.2, e.z, 7, 0, 0, 0.75, [0.62, 0.58, 0.52]);
        this.particles.emitGrass(e.x, e.z, 8, 0, 0, 0.5);
        this.particles.emitSparks(e.x, e.y, e.z, Math.ceil(n * 0.6), SPARK_WARM, 0.9);
        this.shake = Math.max(this.shake, Math.min(0.13, e.speed * 0.012));
      } else if (e.type === 'post') {
        this.particles.emitSparks(e.x, e.y, e.z, 20, SPARK_POST, 1.15);
        this.particles.emitDust(e.x, e.y, e.z, 5, 0, 0, 0.7, [0.8, 0.82, 0.86]);
        this.shake = Math.max(this.shake, 0.2);
        this.events.onPost?.();
      } else if (e.type === 'net') {
        this.particles.emitDust(e.x, e.y, e.z, 5, 0, 0, 0.55, [0.62, 0.64, 0.68]);
        this.particles.emitGrass(e.x, e.z, 5, 0, 0, 0.4);
        this.shake = Math.max(this.shake, 0.05);
      }
    }
    ev.length = 0;
  }

  // ------------------------------------------------------------------ presentation
  updateVisual(dtReal) {
    this.realTime += dtReal;
    this.time += dtReal;
    if (this.goalSlowTimer > 0) this.goalSlowTimer = Math.max(0, this.goalSlowTimer - dtReal);
    this.flash = Math.max(0, this.flash - dtReal * 2.1);

    // goal celebration timeline (real seconds)
    if (this.phase === 'goal') {
      this.goalTime += dtReal;
      const thresholds = [0.35, 0.8, 1.35, 1.9, 2.45, 3.0];
      if (this.nextBurst < thresholds.length && this.goalTime >= thresholds[this.nextBurst]) {
        this.nextBurst++;
        this._goalBurst();
      }
      if (this.goalTime >= GOAL_DURATION) {
        if (this.timeLeft <= 0) this.finishMatch();
        else this._beginKickoff();
      }
    }

    // particles run on simulation time (so they slow down with the goal slow-mo)
    const simDt = dtReal * this.getTimeScale();
    this.particles.update(this.phase === 'ended' ? dtReal : simDt);

    // stadium ambience
    const celebration = this.phase === 'goal' ? clamp(1 - smoothstep(GOAL_DURATION - 0.9, GOAL_DURATION, this.goalTime)) : 0;
    this.stadium.update(this.realTime, celebration);

    // aim arrow, receiver ring and camera
    this._updateAimVisual();
    this._updateCamera(dtReal);

    // motion blur metric (0..~1.1)
    let maxP = 0;
    for (const p of this.all) maxP = Math.max(maxP, p.speed);
    let target = clamp(this.ball.speed / 34 * 0.68 + maxP / 8 * 0.3, 0, 1.0);
    if (this.phase === 'goal') target = Math.max(target, 0.85);
    if (this.phase === 'menu' || this.phase === 'ended') target *= 0.35;
    this.motionSmooth += (target - this.motionSmooth) * (1 - Math.exp(-6 * dtReal));
    // decay shake
    this.shake *= Math.exp(-9 * dtReal);
  }

  _goalBurst() {
    const attack = TEAMS[this.goalTeam].attackDir;
    const colourSet = this.goalTeam === 0 ? CONFETTI_HOME : CONFETTI_AWAY;
    const s = this.goalScorer;
    const r = Math.random;
    const kinds = [
      () => this.particles.emitConfetti((r() - 0.5) * FIELD.HALF_X * 0.95, 5.2, (r() > 0.5 ? 1 : -1) * FIELD.HALF_Z * 0.38, 34, 0.85, colourSet),
      () => this.particles.emitConfetti(s.pos.x + (r() - 0.5) * 4, 1.0, s.pos.y + (r() - 0.5) * 4, 42, 1.0, colourSet),
      () => this.particles.emitConfetti(attack * FIELD.HALF_X * (0.56 + r() * 0.24), 1.2, (r() - 0.5) * FIELD.HALF_Z * 0.42, 36, 0.95, colourSet),
      () => this.particles.emitCrowdSparkles(28, this.goalTeam === 0 ? [[0.5, 1.0, 0.92], [1, 1, 1], [1.0, 0.82, 0.55]] : [[1.0, 0.58, 0.62], [1, 1, 1], [1.0, 0.86, 0.5]]),
      () => this.particles.emitGrass(s.pos.x + (r() - 0.5) * 1.6, s.pos.y + (r() - 0.5) * 1.6, 12, r() - 0.5, r() - 0.5, 0.55),
      () => this.particles.emitSparks(attack * FIELD.HALF_X * (0.6 + r() * 0.2), 2.2 + r() * 2.5, (r() - 0.5) * FIELD.HALF_Z * 0.24, 16, SPARK_WARM, 1.0),
    ];
    kinds[this.nextBurst % kinds.length]();
  }

  _updateCamera(dtReal) {
    const cam = this.camera;
    let px, py, pz, lx, ly, lz, fov, damp;
    if (this.phase === 'menu' || this.phase === 'ended') {
      const a = this.realTime * 0.055 + 0.7;
      px = Math.cos(a) * 47; py = 17.5; pz = Math.sin(a) * 47;
      lx = 0; ly = 1.2; lz = 0; fov = 42; damp = 2.2;
    } else if (this.phase === 'goal' && this.goalScorer) {
      const s = this.goalScorer;
      const a = this.goalCamAngle + this.goalTime * 0.42;
      const radius = 5.0 + Math.min(1.4, this.goalTime * 0.35);
      px = clamp(s.pos.x + Math.cos(a) * radius, -FIELD.BALL_WALL_X, FIELD.BALL_WALL_X);
      pz = clamp(s.pos.y + Math.sin(a) * radius, -FIELD.PLAYER_WALL_Z + 0.3, FIELD.PLAYER_WALL_Z - 0.3);
      py = 2.15 + Math.sin(this.goalTime * 1.3) * 0.14 + Math.min(1.1, this.goalTime * 0.28);
      lx = s.pos.x; ly = 0.95 + s.airY * 0.4; lz = s.pos.y;
      fov = 44; damp = 6.5;
    } else {
      // broadcast follow camera behind the user, looking toward the opponent goal.
      // The target follows the player across the whole playable area (to the goal
      // line, behind the goal and into the corners), and stays on the player's z
      // line so the character is always inside the frame, even on a tall phone.
      const u = this.user, b = this.ball;
      const aspect = cam.aspect || 1.6;
      const portrait = aspect < 0.82;
      const wide = !portrait && aspect >= 1.85; // phone held sideways: wider view of the pitch
      const back = portrait ? 13.5 : wide ? 15.2 : 11.6;
      const height = portrait ? 10.6 : wide ? 10.4 : 7.7;
      const lead = wide ? 1.7 : 1.3;
      // A small bounded ball bias keeps the framing lively without moving the
      // player off centre. Lateral (z) follows the player exactly.
      const biasX = clamp((b.pos.x - u.pos.x) * 0.22, -1.3, 1.3);
      const anchorX = clamp(u.pos.x + biasX, -FIELD.PLAYER_WALL_X, FIELD.PLAYER_WALL_X);
      const anchorZ = clamp(u.pos.y, -FIELD.PLAYER_WALL_Z, FIELD.PLAYER_WALL_Z);
      // Camera stays in front of the end stands and inside the side stands.
      const camMinX = -(FIELD.GRASS_HALF_X + 0.7), camMaxX = FIELD.GRASS_HALF_X + 0.7;
      px = clamp(anchorX - back, camMinX, camMaxX);
      py = height;
      pz = anchorZ;
      lx = clamp(anchorX + lead, -FIELD.PLAYER_WALL_X - 0.4, FIELD.PLAYER_WALL_X + 0.4);
      ly = 0.85;
      lz = anchorZ;
      fov = portrait ? 62 : wide ? 56 : 49;
      damp = 11.0;
      if (this.phase === 'kickoff') damp = 4.0;
    }
    if (this.camSnap) {
      this.camPos.set(px, py, pz); this.camLook.set(lx, ly, lz);
      this.camSnap = false;
      cam.position.copy(this.camPos);
      cam.lookAt(this.camLook);
      if (Math.abs(cam.fov - fov) > 0.01) { cam.fov = fov; cam.updateProjectionMatrix(); }
    } else {
      const k = 1 - Math.exp(-damp * dtReal);
      this.camPos.lerp(this._tmpVec.set(px, py, pz), k);
      this.camLook.lerp(this._tmpVec.set(lx, ly, lz), Math.min(1, k * 1.15));
      cam.position.copy(this.camPos);
      if (this.shake > 0.002) {
        const s = this.shake;
        cam.position.x += Math.sin(this.realTime * 93) * s * 0.55;
        cam.position.y += Math.sin(this.realTime * 117 + 1.3) * s * 0.45;
        cam.position.z += Math.cos(this.realTime * 87 + 0.4) * s * 0.55;
      }
      cam.lookAt(this.camLook);
      const nf = cam.fov + (fov - cam.fov) * (1 - Math.exp(-5 * dtReal));
      if (Math.abs(nf - cam.fov) > 0.005) { cam.fov = nf; cam.updateProjectionMatrix(); }
    }
  }
}
