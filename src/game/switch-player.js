// Player switching for the home team. Every home outfield player gets a gold
// aim arrow and a teal selector ring. A floating teal marker shows the player
// you control. The ball path is predicted live: when the ball rolls loose or a
// pass goes astray, control moves to the team mate who can reach the ball first.
import * as THREE from 'three';
import { FIELD } from './constants.js';
import { Game } from './game.js';

const GEO = {};
let sharedMat = null;

const BALL_REACH = 1.6; // how close the user must be to the ball to hold it
const INTERCEPT_SPEED = 6.9; // run speed used to test who reaches the ball first
const INTERCEPT_REACH = 0.62; // leg and body reach when taking the ball

function sharedMaterials() {
  if (sharedMat) return sharedMat;
  sharedMat = {
    ringMain: new THREE.MeshBasicMaterial({ color: 0x3dffe7, transparent: true, opacity: 0.9, depthWrite: false }),
    ringOuter: new THREE.MeshBasicMaterial({ color: 0xffb066, transparent: true, opacity: 0.55, depthWrite: false }),
    arrowOutline: new THREE.MeshBasicMaterial({
      color: 0x052018, transparent: true, opacity: 0.62, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -4, side: THREE.DoubleSide,
    }),
    arrow: new THREE.MeshBasicMaterial({
      color: 0xffef9a, transparent: true, opacity: 0.98, depthWrite: false,
      polygonOffset: true, polygonOffsetFactor: -5, side: THREE.DoubleSide,
    }),
    marker: new THREE.MeshBasicMaterial({ color: 0x3dffe7, transparent: true, opacity: 0.95, depthWrite: false }),
  };
  return sharedMat;
}

function ensureSelector(p) {
  if (!p.ring) {
    const m = sharedMaterials();
    if (!GEO.ringMain) GEO.ringMain = new THREE.TorusGeometry(0.48, 0.03, 8, 44);
    if (!GEO.ringOuter) GEO.ringOuter = new THREE.TorusGeometry(0.61, 0.013, 6, 44);
    const ring = new THREE.Group();
    const r1 = new THREE.Mesh(GEO.ringMain, m.ringMain); r1.rotation.x = -Math.PI / 2;
    const r2 = new THREE.Mesh(GEO.ringOuter, m.ringOuter); r2.rotation.x = -Math.PI / 2;
    ring.add(r1, r2);
    ring.position.set(p.pos.x, 0.032, p.pos.y);
    ring.layers.set(1);
    ring.traverse((o) => o.layers.set(1));
    ring.renderOrder = 2;
    ring.visible = false;
    p.scene.add(ring);
    p.ring = ring;
  }
  if (!p.aimArrow) {
    const m = sharedMaterials();
    if (!GEO.arrow) {
      const s = new THREE.Shape();
      s.moveTo(0.55, -0.11); s.lineTo(1.08, -0.11); s.lineTo(1.08, -0.32); s.lineTo(1.64, 0);
      s.lineTo(1.08, 0.32); s.lineTo(1.08, 0.11); s.lineTo(0.55, 0.11); s.closePath();
      GEO.arrow = new THREE.ShapeGeometry(s);
      GEO.arrow.rotateX(-Math.PI / 2);
      GEO.arrowOutline = GEO.arrow.clone();
    }
    const outline = new THREE.Mesh(GEO.arrowOutline, m.arrowOutline);
    outline.scale.set(1.15, 1, 1.15); outline.position.y = -0.004;
    outline.layers.set(1); outline.renderOrder = 3;
    const mesh = new THREE.Mesh(GEO.arrow, m.arrow);
    mesh.layers.set(1); mesh.renderOrder = 4;
    const arrow = new THREE.Group();
    arrow.add(outline, mesh);
    arrow.position.set(p.pos.x, 0.048, p.pos.y);
    arrow.visible = false;
    arrow.layers.set(1);
    p.scene.add(arrow);
    p.aimArrow = arrow;
  }
}

function resetAI(p) {
  if (!p.ai) return;
  p.ai.intent = 'none';
  p.ai.passTarget = null;
  p.ai.think = 0.08 + Math.random() * 0.06;
  p.ai.forceShoot = false;
  p.ai.headerAim = null;
}

// Give every home outfielder the selector visuals once the squad is built.
const baseCreatePlayers = Game.prototype._createPlayers;
Game.prototype._createPlayers = function () {
  baseCreatePlayers.call(this);
  for (const p of this.home) {
    if (p.isKeeper) continue;
    ensureSelector(p);
    if (!p.isUser) { p.ring.visible = false; p.aimArrow.visible = false; }
  }
};

Game.prototype._ensureUserMarker = function () {
  if (this._userMarker) return this._userMarker;
  const scene = this.home[0] && this.home[0].scene;
  if (!scene) return null;
  const m = sharedMaterials();
  if (!GEO.marker) {
    GEO.marker = new THREE.ConeGeometry(0.28, 0.5, 4);
    GEO.marker.rotateX(Math.PI);
  }
  const marker = new THREE.Mesh(GEO.marker, m.marker);
  marker.layers.set(1);
  marker.renderOrder = 8;
  marker.visible = false;
  scene.add(marker);
  this._userMarker = marker;
  return marker;
};

// Make one home player the controlled player. The old user hands over to the
// AI, and the new user gets the ring, arrow and marker.
Game.prototype._setUser = function (p) {
  if (!p || p.isKeeper) return this.user;
  const old = this.user;
  if (old === p) {
    if (p.ring) p.ring.visible = true;
    return p;
  }
  if (old) {
    old.isUser = false;
    old.sprintAgility = 1;
    if (old.ring) old.ring.visible = false;
    if (old.aimArrow) old.aimArrow.visible = false;
    resetAI(old);
  }
  p.isUser = true;
  p.sprintAgility = 1;
  p.aimAngle = p.facing;
  resetAI(p);
  if (p.ring) p.ring.visible = true;
  const inMatch = this.phase === 'play' || this.phase === 'kickoff';
  if (p.aimArrow) p.aimArrow.visible = inMatch;
  this.user = p;
  this.passTarget = null;
  this.sprinting = false;
  this.pending.kick = false; this.pending.slide = false; this.pending.jump = false; this.pending.pass = false;
  this.aimDir = { x: Math.cos(p.facing), z: Math.sin(p.facing) };
  return p;
};

// True when the controlled player is on the ball: close, low, the ball is free
// to play, and no other player is nearer to it.
export function userHasBall(game) {
  const u = game.user, b = game.ball;
  if (!u || !b) return false;
  if (b.pos.y > 1.15 || b.kickLock > 0.06) return false;
  const d = Math.hypot(b.pos.x - u.pos.x, b.pos.z - u.pos.y);
  if (d > BALL_REACH) return false;
  const all = game.all || [...game.home, ...game.away];
  let nearD = 1e9;
  for (const p of all) {
    if (p.state === 'celebrate' || p.state === 'stumble') continue;
    const pd = Math.hypot(p.pos.x - b.pos.x, p.pos.y - b.pos.z);
    if (pd < nearD) nearD = pd;
  }
  return d <= nearD + 0.08;
}

Game.prototype.userHasBallNow = function () {
  return userHasBall(this);
};

// Switch to the home outfield player nearest the ball. Passing an index picks
// that player directly (used by tests and callers that know the squad). When
// the user holds the ball this does nothing: the button is PASS then.
Game.prototype.switchPlayer = function (explicitIndex) {
  if (this.phase !== 'play' && this.phase !== 'kickoff') return null;
  if (explicitIndex != null && this.home[explicitIndex] && !this.home[explicitIndex].isKeeper) {
    return this._setUser(this.home[explicitIndex]);
  }
  if (userHasBall(this)) return null;
  const cur = this.user;
  const bx = this.ball.pos.x, bz = this.ball.pos.z;
  let best = null, bestD = 1e9;
  for (const p of this.home) {
    if (p === cur || p.isKeeper) continue;
    if (p.state === 'stumble' || p.state === 'celebrate') continue;
    const d = Math.hypot(p.pos.x - bx, p.pos.y - bz);
    if (d < bestD) { bestD = d; best = p; }
  }
  if (!best) return null;
  this._switchLock = 1.1; // let the player stay on the chosen man for a moment
  this._autoSwitchHold = 0.25;
  return this._setUser(best);
};

// Reset control to the striker at the start of a new match / menu.
for (const method of ['startMatch', 'enterMenu']) {
  const base = Game.prototype[method];
  Game.prototype[method] = function (...args) {
    const res = base.apply(this, args);
    this._autoSwitchTo = null;
    this._switchLock = 0;
    this._autoSwitchHold = 0;
    this._setUser(this.home[0]);
    return res;
  };
}

// A pass only works with the ball at the user's feet. There is no call for a
// pass: without the ball this action is SWITCH, handled by the caller.
Game.prototype.requestPass = function () {
  if (this.phase !== 'play') return;
  this.callTimer = 0;
  if (userHasBall(this)) this.pending.pass = true;
};

// Auto switch: after the user makes a pass, control goes to the intended team
// mate. When a home team mate wins or receives the ball, control goes to that
// player too, so the user never has to press SWITCH after a pass.
const baseUserPass = Game.prototype._userPass;
Game.prototype._userPass = function (p, target, ...rest) {
  const res = baseUserPass.call(this, p, target, ...rest);
  if (p === this.user && target && target !== this.user && !target.isKeeper) {
    this._autoSwitchTo = target;
  }
  return res;
};

// Predict the ball path for the next seconds with rolling friction, gravity,
// bounces and board rebounds. Returns points at fixed time steps.
function predictBallPath(ball, maxT = 1.8, step = 0.09) {
  let x = ball.pos.x, y = ball.pos.y, z = ball.pos.z;
  let vx = ball.vel.x, vy = ball.vel.y, vz = ball.vel.z;
  const R = FIELD.BALL_R, G = FIELD.GRAVITY;
  const pts = [];
  for (let t = step; t <= maxT + 1e-6; t += step) {
    vy -= G * step;
    y += vy * step;
    if (y < R) {
      y = R;
      vy = vy < -1.4 ? -vy * 0.62 : 0;
    }
    const sp = Math.hypot(vx, vz);
    if (sp > 1e-4) {
      const drag = (y > R + 0.05 ? 0.06 : 1.12) * step; // rolling friction on the ground
      const k = Math.max(0, sp - drag) / sp;
      vx *= k; vz *= k;
    }
    x += vx * step;
    z += vz * step;
    if (Math.abs(z) > FIELD.BALL_WALL_Z) {
      z = Math.sign(z) * FIELD.BALL_WALL_Z;
      vz *= -0.56;
    }
    if (Math.abs(x) > FIELD.BALL_WALL_X) {
      x = Math.sign(x) * FIELD.BALL_WALL_X;
      vx *= -0.56;
    }
    pts.push({ t, x, z, y });
  }
  return pts;
}

// Earliest time a player at (px, pz) can meet the predicted ball path.
function interceptFor(px, pz, pts, speed = INTERCEPT_SPEED) {
  for (const pt of pts) {
    if (pt.y > 1.6) continue;
    const reach = speed * Math.max(0, pt.t - 0.12) + INTERCEPT_REACH;
    if (Math.hypot(pt.x - px, pt.z - pz) <= reach) return { t: pt.t, x: pt.x, z: pt.z };
  }
  return null;
}

// Home outfield player who can reach the predicted ball first.
function pickInterceptor(game, pts) {
  let best = null, bestT = 1e9;
  for (const p of game.home) {
    if (p.isKeeper) continue;
    if (p.state === 'slide' || p.state === 'stumble' || p.state === 'celebrate') continue;
    const hit = interceptFor(p.pos.x, p.pos.y, pts);
    if (!hit) continue;
    const t = hit.t + (p === game.user ? 0.05 : 0); // keep the current man on ties
    if (t < bestT) { bestT = t; best = { player: p, t: hit.t, hit }; }
  }
  return best;
}

// Home team mate who currently has the ball under control.
function homeOnBall(game) {
  const b = game.ball;
  if (!b || b.pos.y > 1.15 || b.kickLock > 0.03 || b.lastTouchTeam !== 0) return null;
  let best = null, bestD = 1.15;
  for (const p of game.home) {
    if (p.isKeeper || p.state === 'slide' || p.state === 'stumble' || p.state === 'celebrate') continue;
    const d = Math.hypot(p.pos.x - b.pos.x, p.pos.y - b.pos.z);
    if (d < bestD) { bestD = d; best = p; }
  }
  return best;
}

function updateAutoSwitch(game, dt) {
  game._switchLock = Math.max(0, (game._switchLock || 0) - dt);
  game._autoSwitchHold = Math.max(0, (game._autoSwitchHold || 0) - dt);
  if (game.phase !== 'play') { game._autoSwitchTo = null; return; }
  const u = game.user;
  if (!u) return;
  const b = game.ball;
  if (!b) return;
  if (game._autoSwitchTo) {
    const target = game._autoSwitchTo;
    game._autoSwitchTo = null;
    if (target !== u && !target.isKeeper && game.home.includes(target)) {
      game._setUser(target);
      game._autoSwitchHold = 0.35;
    }
    return;
  }
  // The user has the ball at their feet: keep control.
  if (userHasBall(game)) return;
  if (game._switchLock > 0) return;
  // A home team mate is on the ball: take that player.
  const owner = homeOnBall(game);
  if (owner && owner !== u) {
    if (game._autoSwitchHold <= 0) {
      game._setUser(owner);
      game._autoSwitchHold = 0.3;
    }
    return;
  }
  if (game._autoSwitchHold > 0) return;

  // Find who is closest to the ball right now.
  const all = game.all || [...game.home, ...game.away];
  let near = null, nearD = 1e9;
  for (const p of all) {
    if (p.isKeeper) continue;
    const d = Math.hypot(p.pos.x - b.pos.x, p.pos.y - b.pos.z);
    if (d < nearD) { nearD = d; near = p; }
  }
  const controlled = near && nearD < 1.2 && b.pos.y < 1.2 && b.kickLock <= 0.03;
  if (controlled && near.team === 0 && near !== u) {
    game._setUser(near);
    game._autoSwitchHold = 0.3;
    return;
  }
  // An opponent has the ball: stay on the user until the ball comes loose.
  if (controlled && near.team === 1) return;

  // Loose ball, rolling ball or a bad pass: predict the path live and take the
  // home player who can meet the ball first, so the user can run and grab it.
  const pts = predictBallPath(b, 1.8, 0.09);
  const best = pickInterceptor(game, pts);
  if (!best || best.player === u) return;
  const userHit = interceptFor(u.pos.x, u.pos.y, pts);
  const sooner = !userHit || best.t + 0.12 < userHit.t;
  if (best.t <= 1.45 && sooner) {
    game._setUser(best.player);
    game._autoSwitchHold = 0.4;
  }
}

const baseStep = Game.prototype.step;
Game.prototype.step = function (dt) {
  const res = baseStep.call(this, dt);
  updateAutoSwitch(this, dt);
  this.callTimer = 0; // the call-for-pass action is removed
  this.userHasBall = userHasBall(this);
  return res;
};

// Keep the floating marker above the controlled player and update the arrow
// visibility through the base aim visual update.
const baseUpdateAimVisual = Game.prototype._updateAimVisual;
Game.prototype._updateAimVisual = function () {
  baseUpdateAimVisual.call(this);
  const u = this.user;
  const marker = this._ensureUserMarker();
  if (!marker || !u) return;
  const inMatch = this.phase === 'play' || this.phase === 'kickoff';
  marker.visible = inMatch;
  if (inMatch) {
    marker.position.set(u.pos.x, 2.45 + Math.sin(this.realTime * 5.2) * 0.09, u.pos.y);
    marker.rotation.y = this.realTime * 1.5;
  }
};
