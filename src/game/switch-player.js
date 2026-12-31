// Player switching for the home team. Every home outfield player gets a gold
// aim arrow and a teal selector ring. Switch control (Q / Tab / SWITCH button)
// to the team mate nearest the ball. Control also moves to the receiving team
// mate after a pass, and to a home team mate who wins the ball. A floating teal
// marker shows the player you control.
import * as THREE from 'three';
import { FIELD } from './constants.js';
import { Game } from './game.js';

const GEO = {};
let sharedMat = null;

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

// Switch to the home outfield player nearest the ball. Passing an index picks
// that player directly (used by tests and callers that know the squad).
Game.prototype.switchPlayer = function (explicitIndex) {
  if (this.phase !== 'play' && this.phase !== 'kickoff') return null;
  if (explicitIndex != null && this.home[explicitIndex] && !this.home[explicitIndex].isKeeper) {
    return this._setUser(this.home[explicitIndex]);
  }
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
  return this._setUser(best);
};

// Reset control to the striker at the start of a new match / menu.
for (const method of ['startMatch', 'enterMenu']) {
  const base = Game.prototype[method];
  Game.prototype[method] = function (...args) {
    const res = base.apply(this, args);
    this._autoSwitchTo = null;
    this._setUser(this.home[0]);
    return res;
  };
}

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

function updateAutoSwitch(game) {
  if (game.phase !== 'play') { game._autoSwitchTo = null; return; }
  const u = game.user;
  if (!u) return;
  if (game._autoSwitchTo) {
    const target = game._autoSwitchTo;
    game._autoSwitchTo = null;
    if (target !== game.user && !target.isKeeper && game.home.includes(target)) {
      game._setUser(target);
    }
    return;
  }
  const b = game.ball;
  if (!b) return;
  // The user has the ball at their feet: keep control.
  const userD = Math.hypot(u.pos.x - b.pos.x, u.pos.y - b.pos.z);
  if (userD < 1.35 && b.pos.y < 1.12) return;
  // Only follow home possession once the ball is free to be played.
  if (b.lastTouchTeam !== 0 || b.kickLock > 0.02) return;
  let owner = null, ownerD = 1e9;
  for (const p of game.home) {
    if (p.isKeeper || p.state === 'slide' || p.state === 'stumble' || p.state === 'celebrate') continue;
    const d = Math.hypot(p.pos.x - b.pos.x, p.pos.y - b.pos.z);
    if (d < ownerD) { ownerD = d; owner = p; }
  }
  if (owner && owner !== u && ownerD < 1.15 && b.pos.y < 1.15) {
    game._setUser(owner);
  }
}

const baseStep = Game.prototype.step;
Game.prototype.step = function (dt) {
  const res = baseStep.call(this, dt);
  updateAutoSwitch(this);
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
