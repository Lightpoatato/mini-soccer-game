// Articulated footballer built from primitives, with procedural animation:
// idle, run (foot planting via sole grounding), kick wind-up / swing / follow,
// slide tackle, jump, stumble and celebration. The physics foot marker is driven
// by the same pose values as the visible leg, so contacts match the animation.
import * as THREE from 'three';
import { FIELD } from './constants.js';
import { applySubsurface } from '../core/materials.js';
import { makeNumberTexture, lerp, clamp, smoothstep } from '../core/textures.js';

export const HIP_Y = 0.90;
export const THIGH = 0.42;
export const SHIN = 0.42;
export const ANKLE_SOLE = 0.092;
export const FOOT_RADIUS = 0.17;
export const HEAD_RADIUS = 0.28;

export const KICK_WINDUP = 0.14;
export const KICK_CONTACT_START = 0.14;
export const KICK_CONTACT_END = 0.27;
export const KICK_FOLLOW_END = 0.46;
export const KICK_DUR = 0.66;
export const SLIDE_DUR = 0.86;
export const STUMBLE_DUR = 0.74;

const _v3 = new THREE.Vector3();
const _v3b = new THREE.Vector3();

// Shared rig assets: 22 players reuse the same geometries and team/kit materials,
// which keeps memory and shader compilation low on phones.
const GEO_CACHE = new Map();
const MAT_CACHE = new Map();
const NUM_MAT_CACHE = new Map();
function cg(key, make) {
  let g = GEO_CACHE.get(key);
  if (!g) { g = make(); GEO_CACHE.set(key, g); }
  return g;
}
function cm(key, make) {
  let m = MAT_CACHE.get(key);
  if (!m) { m = make(); MAT_CACHE.set(key, m); }
  return m;
}

function wrapAngle(a) {
  while (a > Math.PI) a -= Math.PI * 2;
  while (a < -Math.PI) a += Math.PI * 2;
  return a;
}

export class Player {
  constructor(scene, opts) {
    this.scene = scene;
    this.team = opts.team;
    this.index = opts.index;
    this.role = opts.role;
    this.isUser = !!opts.isUser;
    this.isKeeper = opts.role === 'gk';
    this.name = opts.name;
    this.number = opts.number;
    this.kit = opts.kit;
    this.skinCss = opts.skinCss || '#d9a37a';
    this.celebration = opts.celebration || 'wave'; // goal celebration style

    // physics / state
    this.pos = new THREE.Vector2(opts.x || 0, opts.z || 0);
    this.vel = new THREE.Vector2();
    this.facing = opts.facing ?? 0;
    this.state = 'idle';
    this.stateTime = 0;
    this.animPhase = Math.random() * Math.PI * 2;
    this.animClock = Math.random() * 10;
    this.airY = 0;
    this.airVel = 0;
    this.grounded = true;

    this.moveActive = false;
    this.moveDir = new THREE.Vector2(1, 0);
    this.moveSpeed = 6.8;
    this.sprintAgility = 1; // below 1 while sprinting: slower turn and lower acceleration
    this.aimAngle = this.facing;

    this.kickAim = new THREE.Vector2(1, 0);
    this.kickPower = 0.7;
    this.kickKind = 'kick'; // 'kick' | 'pass' | 'clear' | 'shoot'
    this.kickPassTo = null;
    this.kickMoveSpeed = 1.75; // momentum-preserving stride into the ball
    this.kickChargeStart = 0; // reserved for charge UI
    this.kickHit = false;
    this.kickCooldown = 0;
    this.slideCooldown = 0;
    this.slideDir = new THREE.Vector2(1, 0);
    this.slideHitBall = false;
    this.slideHitOpponents = new Set();
    this.jumpHeaderHit = false;
    this.headerCooldown = 0;
    this.celebrateTarget = new THREE.Vector2();
    this.celebrating = false;
    this.landPulse = 0;
    this.touchCooldown = 0;
    this.dribbleCooldown = 0;
    this.dribbleHold = 0;
    this.dribbleSide = 1;
    this.dribbleActive = false;
    this.dribbleDirX = 1;
    this.dribbleDirZ = 0;

    // foot / head markers for contact tests
    this.footWorld = [new THREE.Vector3(), new THREE.Vector3()];
    this.footSweepPrev = [new THREE.Vector3(), new THREE.Vector3()];
    this.headWorld = new THREE.Vector3();
    this.headSweepPrev = new THREE.Vector3();

    // AI scratch
    this.ai = { think: Math.random() * 0.15, mode: 'idle', cooldown: 0, target: new THREE.Vector2(), passCooldown: 0, tackleCooldown: 0, kickDelay: 0 };

    this._buildRig(opts);
    this._resetPoseCache();
    this._applyPose(0);
    this.syncRoot();
    this.refreshMarkers();
  }

  // ------------------------------------------------------------------ rig
  _buildRig(opts) {
    const scene = this.scene;
    const kit = this.kit;
    const skinColor = new THREE.Color(opts.skin ?? 0xd9a37a).convertSRGBToLinear();
    const shirtColor = new THREE.Color(kit.shirt).convertSRGBToLinear();
    const shirtDark = new THREE.Color(kit.shirtDark).convertSRGBToLinear();
    const shortsColor = new THREE.Color(kit.shorts).convertSRGBToLinear();
    const socksColor = new THREE.Color(kit.socks).convertSRGBToLinear();
    const accentColor = new THREE.Color(kit.accent).convertSRGBToLinear();
    const bootColor = new THREE.Color(opts.boot ?? 0x0e1119).convertSRGBToLinear();
    const hairColor = new THREE.Color(opts.hair ?? 0x1c130e).convertSRGBToLinear();

    const lowDetail = !!opts.lowDetail;
    const detailOK = !lowDetail || this.isUser;
    // The user gets private material copies so the locker can recolor the kit
    // at runtime without touching the shared team materials.
    const uKey = this.isUser ? 'u:' : '';
    const cloth = (name, color, extra = {}) => cm(`${uKey}cloth:${name}:${color.getHexString()}:${extra.roughness || 0.74}`, () => new THREE.MeshStandardMaterial({
      color, roughness: 0.74, metalness: 0.02, envMapIntensity: 0.48,
      normalMap: opts.fabricNormal || null, normalScale: new THREE.Vector2(0.35, 0.35), ...extra,
    }));
    this.mats = {
      skin: cm(`${uKey}skin:${skinColor.getHexString()}`, () => {
        const m = new THREE.MeshPhysicalMaterial({
          color: skinColor, roughness: 0.46, metalness: 0.0, sheen: 0.55, sheenRoughness: 0.55,
          sheenColor: new THREE.Color(1.0, 0.55, 0.38), clearcoat: 0.08, clearcoatRoughness: 0.55, envMapIntensity: 0.55,
        });
        applySubsurface(m, { color: 0xff6e4c, strength: 0.42, uniform: opts.sssLight, key: 'sss-skin-v2' });
        return m;
      }),
      shirt: cloth('shirt', shirtColor),
      shirtDark: cloth('shirtDark', shirtDark),
      shorts: cloth('shorts', shortsColor, { roughness: 0.8 }),
      socks: cloth('socks', socksColor, { roughness: 0.82 }),
      accent: cm(`${uKey}accent:${accentColor.getHexString()}`, () => new THREE.MeshStandardMaterial({ color: accentColor, roughness: 0.55, metalness: 0.05, envMapIntensity: 0.5 })),
      boot: cm(`${uKey}boot:${bootColor.getHexString()}`, () => new THREE.MeshStandardMaterial({ color: bootColor, roughness: 0.32, metalness: 0.18, envMapIntensity: 0.8 })),
      hair: cm(`${uKey}hair:${hairColor.getHexString()}`, () => new THREE.MeshStandardMaterial({ color: hairColor, roughness: 0.72, metalness: 0.0, envMapIntensity: 0.35 })),
      eye: cm('eye', () => new THREE.MeshStandardMaterial({ color: 0x0a0a0c, roughness: 0.25 })),
    };

    const add = (parent, geo, mat, x = 0, y = 0, z = 0, cast = true) => {
      const m = new THREE.Mesh(geo, mat);
      m.position.set(x, y, z);
      m.castShadow = cast;
      m.receiveShadow = false;
      parent.add(m);
      return m;
    };

    const root = new THREE.Group();
    this.root = root;
    scene.add(root);

    // ----- torso
    const torsoPivot = new THREE.Group();
    torsoPivot.position.set(0, 0.94, 0);
    root.add(torsoPivot);
    this.torsoPivot = torsoPivot;

    const torso = add(torsoPivot, cg('CapsuleGeometry(0.225, 0.27, 6, 16)', () => new THREE.CapsuleGeometry(0.225, 0.27, 6, 16)), this.mats.shirt, 0, 0.30, 0);
    torso.scale.set(0.70, 1.0, 1.08);
    // accent chest hoop and side panel
    if (detailOK) {
      const hoop = add(torsoPivot, cg('TorusGeometry(0.221, 0.019, 6, 24)', () => new THREE.TorusGeometry(0.221, 0.019, 6, 24)), this.mats.accent, 0, 0.175, 0, false);
      hoop.rotation.x = Math.PI / 2; hoop.scale.set(0.705, 1.085, 1.0);
      const collar = add(torsoPivot, cg('TorusGeometry(0.105, 0.024, 6, 18)', () => new THREE.TorusGeometry(0.105, 0.024, 6, 18)), this.mats.shirtDark, 0, 0.665, 0, false);
      collar.rotation.x = Math.PI / 2;
    }
    // shirt back panel slightly darker (reads as a jersey panel under the number)
    if (opts.number) {
      const numTex = makeNumberTexture(opts.number, opts.numberColor || '#f4f1e6');
      const numKey = `${opts.number}-${opts.numberColor || '#f4f1e6'}`;
      let numMat;
      if (this.isUser) {
        // private material so the locker can change the shirt number at runtime
        numMat = new THREE.MeshBasicMaterial({ map: numTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
      } else {
        numMat = NUM_MAT_CACHE.get(numKey);
        if (!numMat) {
          numMat = new THREE.MeshBasicMaterial({ map: numTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2 });
          NUM_MAT_CACHE.set(numKey, numMat);
        }
      }
      const back = add(torsoPivot, cg('PlaneGeometry(0.28, 0.28)', () => new THREE.PlaneGeometry(0.28, 0.28)), numMat, -0.166, 0.345, 0, false);
      back.rotation.y = -Math.PI / 2;
      back.userData.noAO = true;
      if (detailOK) {
        const front = add(torsoPivot, cg('PlaneGeometry(0.17, 0.17)', () => new THREE.PlaneGeometry(0.17, 0.17)), numMat, 0.163, 0.37, 0, false);
        front.rotation.y = Math.PI / 2;
        front.userData.noAO = true;
      }
      this.numberMat = numMat;
    }

    // ----- head
    if (detailOK) add(torsoPivot, cg('CylinderGeometry(0.058, 0.068, 0.12, 10)', () => new THREE.CylinderGeometry(0.058, 0.068, 0.12, 10)), this.mats.skin, 0.006, 0.66, 0);
    const head = new THREE.Group();
    head.position.set(0.012, 0.795, 0);
    torsoPivot.add(head);
    this.head = head;
    const skull = add(head, cg('SphereGeometry(0.132, 22, 16)', () => new THREE.SphereGeometry(0.132, 22, 16)), this.mats.skin, 0, 0, 0);
    skull.scale.set(0.95, 1.08, 0.90);
    if (detailOK) {
      const jaw = add(head, cg('SphereGeometry(0.092, 14, 10)', () => new THREE.SphereGeometry(0.092, 14, 10)), this.mats.skin, 0.034, -0.07, 0, false);
      jaw.scale.set(0.95, 0.82, 0.86);
      add(head, cg('SphereGeometry(0.024, 8, 6)', () => new THREE.SphereGeometry(0.024, 8, 6)), this.mats.skin, 0.132, -0.012, 0, false);
      for (const s of [-1, 1]) {
        add(head, cg('SphereGeometry(0.028, 8, 6)', () => new THREE.SphereGeometry(0.028, 8, 6)), this.mats.skin, 0.0, 0.0, s * 0.118, false);
        add(head, cg('SphereGeometry(0.0135, 8, 6)', () => new THREE.SphereGeometry(0.0135, 8, 6)), this.mats.eye, 0.117, 0.022, s * 0.046, false);
        // eyebrow
        const brow = add(head, cg('BoxGeometry(0.018, 0.012, 0.048)', () => new THREE.BoxGeometry(0.018, 0.012, 0.048)), this.mats.hair, 0.122, 0.055, s * 0.047, false);
        brow.rotation.x = s * -0.15;
      }
    }
    // hair cap (styles vary by scale/offset, plus optional top knot)
    const hair = add(head, cg('SphereGeometry(0.142, 18, 10, 0, Math.PI * 2, 0, 1.5)', () => new THREE.SphereGeometry(0.142, 18, 10, 0, Math.PI * 2, 0, 1.5)), this.mats.hair, -0.004, 0.018, 0, false);
    const hs = opts.hairStyle ?? 0;
    hair.scale.set(0.99, 1.06, 0.94);
    if (hs === 1) {
      const bun = add(head, cg('SphereGeometry(0.05, 10, 8)', () => new THREE.SphereGeometry(0.05, 10, 8)), this.mats.hair, -0.075, 0.125, 0, false);
      bun.scale.set(1, 0.9, 1);
    } else if (hs === 2) {
      hair.scale.set(1.03, 1.12, 1.0);
      const backHair = add(head, cg('SphereGeometry(0.115, 12, 8)', () => new THREE.SphereGeometry(0.115, 12, 8)), this.mats.hair, -0.055, -0.045, 0, false);
      backHair.scale.set(0.85, 0.9, 0.92);
    } else if (hs === 3) {
      // short mohawk strip
      const strip = add(head, cg('BoxGeometry(0.18, 0.055, 0.055)', () => new THREE.BoxGeometry(0.18, 0.055, 0.055)), this.mats.accent, -0.01, 0.155, 0, false);
      strip.rotation.x = 0.0;
    }

    // ----- arms
    this.shoulders = [];
    this.elbows = [];
    const armSide = [1, -1]; // side 0 = left (+z), side 1 = right (-z)
    for (let i = 0; i < 2; i++) {
      const zs = armSide[i];
      const shoulder = new THREE.Group();
      shoulder.position.set(0, 0.53, zs * 0.275);
      torsoPivot.add(shoulder);
      add(shoulder, cg('SphereGeometry(0.088, 12, 9)', () => new THREE.SphereGeometry(0.088, 12, 9)), this.mats.shirt, 0, 0, zs * -0.006);
      const upper = add(shoulder, cg('CapsuleGeometry(0.062, 0.19, 4, 10)', () => new THREE.CapsuleGeometry(0.062, 0.19, 4, 10)), this.mats.shirt, 0, -0.125, 0);
      upper.scale.set(0.95, 1, 1);
      if (detailOK) {
        const sleeve = add(shoulder, cg('CylinderGeometry(0.073, 0.071, 0.1, 10)', () => new THREE.CylinderGeometry(0.073, 0.071, 0.1, 10)), this.mats.shirt, 0, -0.105, 0, false);
        sleeve.scale.set(0.97, 1, 1);
      }
      const elbow = new THREE.Group();
      elbow.position.set(0, -0.275, 0);
      shoulder.add(elbow);
      if (detailOK) add(elbow, cg('SphereGeometry(0.06, 10, 8)', () => new THREE.SphereGeometry(0.06, 10, 8)), this.mats.skin, 0, 0, 0, false);
      add(elbow, cg('CapsuleGeometry(0.052, 0.165, 4, 9)', () => new THREE.CapsuleGeometry(0.052, 0.165, 4, 9)), this.mats.skin, 0, -0.12, 0);
      if (detailOK) add(elbow, cg('SphereGeometry(0.06, 10, 8)', () => new THREE.SphereGeometry(0.06, 10, 8)), this.mats.skin, 0.0, -0.245, 0);
      this.shoulders.push(shoulder);
      this.elbows.push(elbow);
    }

    // ----- legs
    this.hips = [];
    this.knees = [];
    this.ankles = [];
    this.footMarkers = [];
    const legSide = [1, -1];
    for (let i = 0; i < 2; i++) {
      const zs = legSide[i];
      const hip = new THREE.Group();
      hip.position.set(0, HIP_Y, zs * 0.115);
      root.add(hip);
      // shorts cuff follows the thigh
      add(hip, cg('CylinderGeometry(0.108, 0.115, 0.21, 12)', () => new THREE.CylinderGeometry(0.108, 0.115, 0.21, 12)), this.mats.shorts, 0, -0.075, 0);
      add(hip, cg('CapsuleGeometry(0.082, 0.24, 4, 10)', () => new THREE.CapsuleGeometry(0.082, 0.24, 4, 10)), this.mats.skin, 0, -0.235, 0);
      const knee = new THREE.Group();
      knee.position.set(0, -THIGH, 0);
      hip.add(knee);
      add(knee, cg('SphereGeometry(0.078, 10, 8)', () => new THREE.SphereGeometry(0.078, 10, 8)), this.mats.socks, 0, 0.0, 0);
      add(knee, cg('CylinderGeometry(0.072, 0.05, SHIN, 12)', () => new THREE.CylinderGeometry(0.072, 0.05, SHIN, 12)), this.mats.socks, 0, -SHIN / 2, 0);
      if (detailOK) {
        const band = add(knee, cg('TorusGeometry(0.071, 0.012, 6, 14)', () => new THREE.TorusGeometry(0.071, 0.012, 6, 14)), this.mats.accent, 0, -0.075, 0, false);
        band.rotation.x = Math.PI / 2;
      }
      const ankle = new THREE.Group();
      ankle.position.set(0, -SHIN, 0);
      knee.add(ankle);
      const boot = add(ankle, cg('CapsuleGeometry(0.06, 0.15, 4, 10)', () => new THREE.CapsuleGeometry(0.06, 0.15, 4, 10)), this.mats.boot, 0.06, -0.035, 0);
      boot.rotation.z = Math.PI / 2;
      if (detailOK) {
        const sole = add(ankle, cg('BoxGeometry(0.255, 0.028, 0.105)', () => new THREE.BoxGeometry(0.255, 0.028, 0.105)), this.mats.boot, 0.06, -0.093, 0, false);
        sole.position.set(0.06, -0.093, 0);
        add(ankle, cg('BoxGeometry(0.075, 0.02, 0.112)', () => new THREE.BoxGeometry(0.075, 0.02, 0.112)), this.mats.accent, 0.075, 0.012, 0, false);
      }
      const marker = new THREE.Object3D();
      marker.position.set(0.055, -0.042, 0);
      ankle.add(marker);
      this.hips.push(hip); this.knees.push(knee); this.ankles.push(ankle); this.footMarkers.push(marker);
    }

    // Low preset on phones: AI players keep their kit look but drop the smallest
    // meshes and cast shadows only from torso, head, shorts and shins.
    if (opts.lowDetail && !this.isUser) {
      this.root.traverse((o) => {
        if (!o.isMesh) return;
        const pg = o.geometry.parameters || {};
        const gt = o.geometry.type;
        if (gt === 'SphereGeometry' && pg.radius < 0.09) { o.visible = false; return; }
        if (!o.castShadow) return;
        const keep = (gt === 'CapsuleGeometry' && pg.radius >= 0.2)
          || (gt === 'SphereGeometry' && pg.radius >= 0.13)
          || (gt === 'CylinderGeometry' && pg.height >= 0.4)
          || (gt === 'CylinderGeometry' && pg.radiusTop >= 0.1);
        o.castShadow = keep;
      });
    }

    // ----- scene-level helpers: contact AO blob, selection ring
    const blobMat = cm(`blob:${this.team}`, () => new THREE.MeshBasicMaterial({ map: opts.blobTexture, transparent: true, opacity: 0.56, depthWrite: false, color: 0x000000 }));
    this.blob = new THREE.Mesh(cg('PlaneGeometry(1, 1)', () => new THREE.PlaneGeometry(1, 1)), blobMat);
    this.blob.rotation.x = -Math.PI / 2;
    this.blob.layers.set(1);
    this.blob.renderOrder = 1;
    scene.add(this.blob);

    if (this.isUser) {
      this.ring = new THREE.Group();
      const r1 = new THREE.Mesh(cg('TorusGeometry(0.48, 0.03, 8, 44)', () => new THREE.TorusGeometry(0.48, 0.03, 8, 44)), new THREE.MeshBasicMaterial({ color: 0x3dffe7, transparent: true, opacity: 0.9, depthWrite: false }));
      r1.rotation.x = -Math.PI / 2;
      const r2 = new THREE.Mesh(cg('TorusGeometry(0.61, 0.013, 6, 44)', () => new THREE.TorusGeometry(0.61, 0.013, 6, 44)), new THREE.MeshBasicMaterial({ color: 0xffb066, transparent: true, opacity: 0.55, depthWrite: false }));
      r2.rotation.x = -Math.PI / 2;
      this.ring.add(r1, r2);
      this.ring.position.y = 0.03;
      this.ring.layers.set(1);
      this.ring.traverse((o) => o.layers.set(1));
      this.ring.renderOrder = 2;
      scene.add(this.ring);

      // Aim arrow on the ground ring. It stays flat on the pitch and points in
      // the world aim direction (stick direction, or facing when the stick is free).
      const arrowShape = new THREE.Shape();
      arrowShape.moveTo(0.55, -0.11);
      arrowShape.lineTo(1.08, -0.11);
      arrowShape.lineTo(1.08, -0.32);
      arrowShape.lineTo(1.64, 0);
      arrowShape.lineTo(1.08, 0.32);
      arrowShape.lineTo(1.08, 0.11);
      arrowShape.lineTo(0.55, 0.11);
      arrowShape.closePath();
      const arrowGeo = new THREE.ShapeGeometry(arrowShape);
      arrowGeo.rotateX(-Math.PI / 2);
      const arrowOutlineMat = new THREE.MeshBasicMaterial({
        color: 0x052018, transparent: true, opacity: 0.62, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -4, side: THREE.DoubleSide,
      });
      const arrowMat = new THREE.MeshBasicMaterial({
        color: 0xffef9a, transparent: true, opacity: 0.98, depthWrite: false,
        polygonOffset: true, polygonOffsetFactor: -5, side: THREE.DoubleSide,
      });
      const arrowOutline = new THREE.Mesh(arrowGeo, arrowOutlineMat);
      arrowOutline.scale.set(1.15, 1, 1.15);
      arrowOutline.position.y = -0.004;
      arrowOutline.layers.set(1);
      arrowOutline.renderOrder = 3;
      const arrowMesh = new THREE.Mesh(arrowGeo, arrowMat);
      arrowMesh.layers.set(1);
      arrowMesh.renderOrder = 4;
      const aimArrow = new THREE.Group();
      aimArrow.add(arrowOutline, arrowMesh);
      aimArrow.position.set(this.pos.x, 0.048, this.pos.y);
      aimArrow.visible = false;
      aimArrow.layers.set(1);
      scene.add(aimArrow);
      this.aimArrow = aimArrow;
    }
  }

  // ------------------------------------------------------------------ queries
  get forwardX() { return Math.cos(this.facing); }
  get forwardZ() { return Math.sin(this.facing); }
  get speed() { return this.vel.length(); }
  get isFree() { return this.state === 'idle' || this.state === 'run'; }
  get canKick() { return this.isFree && this.kickCooldown <= 0; }
  get canSlide() { return this.isFree && this.slideCooldown <= 0 && this.airY <= 0.02; }
  get canJump() { return this.isFree && this.airY <= 0.02; }

  setMove(dirX, dirZ, speed) {
    const len = Math.hypot(dirX, dirZ);
    if (len > 0.01 && speed > 0.01) {
      this.moveDir.set(dirX / len, dirZ / len);
      this.moveSpeed = speed;
      this.moveActive = true;
    } else {
      this.moveActive = false;
    }
  }

  // ------------------------------------------------------------------ actions
  startKick(aimX, aimZ, power = null, lunge = null, mode = 'kick') {
    if (!this.canKick) return false;
    let len = Math.hypot(aimX, aimZ);
    if (len < 0.01) { aimX = Math.cos(this.facing); aimZ = Math.sin(this.facing); len = 1; }
    this.kickAim.set(aimX / len, aimZ / len);
    this.facing = Math.atan2(this.kickAim.y, this.kickAim.x);
    this.kickKind = mode;
    if (mode === 'pass') this.kickPower = power == null ? 0.4 : clamp(power, 0.16, 0.62);
    else this.kickPower = power == null ? 0.72 : clamp(power, 0.3, 1.0);
    // keep running momentum into the swing: a moving player strides through the ball.
    // A caller may ask for a faster stride (lunge) when the ball is rolling away.
    const fwdSpeed = Math.max(0, this.vel.x * this.kickAim.x + this.vel.y * this.kickAim.y);
    this.kickMoveSpeed = lunge != null ? clamp(lunge, 1.75, 9.4) : Math.max(1.75, fwdSpeed * 0.95 + 1.35);
    this.kickHit = false;
    this.state = 'kick';
    this.stateTime = 0;
    // freeze running phase at trigger so the blend-in starts from the current stride
    this._applyPose(0);
    this.syncRoot();
    this.refreshMarkers();
    for (let i = 0; i < 2; i++) this.footSweepPrev[i].copy(this.footWorld[i]);
    return true;
  }

  startSlide(dirX, dirZ) {
    if (!this.canSlide) return false;
    let len = Math.hypot(dirX, dirZ);
    if (len < 0.01) { dirX = Math.cos(this.facing); dirZ = Math.sin(this.facing); len = 1; }
    this.slideDir.set(dirX / len, dirZ / len);
    this.facing = Math.atan2(this.slideDir.y, this.slideDir.x);
    this.state = 'slide';
    this.stateTime = 0;
    this.slideHitBall = false;
    this.slideHitOpponents.clear();
    this.slideCooldown = 1.8;
    this.vel.set(this.slideDir.x * 10.4 + this.vel.x * 0.35, this.slideDir.y * 10.4 + this.vel.y * 0.35);
    this._applyPose(0);
    this.syncRoot();
    return true;
  }

  startJump() {
    if (!this.canJump) return false;
    this.state = 'jump';
    this.stateTime = 0;
    this.airVel = 5.05;
    this.airY = 0.001;
    this.grounded = false;
    this.jumpHeaderHit = false;
    this.headerCooldown = 0.25;
    this._applyPose(0);
    this.syncRoot();
    this.refreshMarkers();
    this.headSweepPrev.copy(this.headWorld);
    return true;
  }

  // Apply a locker striker profile to the user's rig at runtime: kit colours,
  // skin and hair tone, boot, shirt number and celebration style.
  applyLook(profile) {
    if (!this.isUser || !profile) return;
    const lin = (hex) => new THREE.Color(hex).convertSRGBToLinear();
    const kit = profile.kit || this.kit;
    this.kit = kit;
    if (this.mats) {
      if (kit.shirt != null) this.mats.shirt.color.copy(lin(kit.shirt));
      if (kit.shirtDark != null) this.mats.shirtDark.color.copy(lin(kit.shirtDark));
      if (kit.shorts != null) this.mats.shorts.color.copy(lin(kit.shorts));
      if (kit.socks != null) this.mats.socks.color.copy(lin(kit.socks));
      if (kit.accent != null) this.mats.accent.color.copy(lin(kit.accent));
      if (profile.skin != null) this.mats.skin.color.copy(lin(profile.skin));
      if (profile.boot != null) this.mats.boot.color.copy(lin(profile.boot));
      if (profile.hair != null) this.mats.hair.color.copy(lin(profile.hair));
    }
    if (profile.skin != null) this.skinCss = `#${profile.skin.toString(16).padStart(6, '0')}`;
    if (profile.number != null) this.number = profile.number;
    if (profile.number != null && this.numberMat) {
      const oldMap = this.numberMat.map;
      this.numberMat.map = makeNumberTexture(profile.number, profile.numberColor || '#fff6e6');
      this.numberMat.needsUpdate = true;
      if (oldMap && oldMap.dispose) oldMap.dispose();
    }
    if (profile.celebration) this.celebration = profile.celebration;
  }

  startStumble(dirX, dirZ, power = 1) {
    if (this.state === 'celebrate') return;
    let len = Math.hypot(dirX, dirZ) || 1;
    this.state = 'stumble';
    this.stateTime = 0;
    this.vel.x = (dirX / len) * 3.0 * power + this.vel.x * 0.35;
    this.vel.y = (dirZ / len) * 3.0 * power + this.vel.y * 0.35;
    this.kickHit = true;
    this.slideHitBall = true;
  }

  startCelebrate(tx, tz) {
    this.state = 'celebrate';
    this.stateTime = 0;
    this.celebrateTarget.set(tx, tz);
    this.celebrating = true;
    this.airY = 0; this.airVel = 0; this.grounded = true;
    this.moveActive = false;
    this.kickHit = true;
    this.slideHitBall = true;
  }

  resetTo(x, z, facing, state = 'idle') {
    this.pos.set(x, z);
    this.vel.set(0, 0);
    this.facing = facing;
    this.state = state;
    this.stateTime = 0;
    this.airY = 0; this.airVel = 0; this.grounded = true;
    this.moveActive = false;
    this.kickHit = false; this.slideHitBall = false; this.slideHitOpponents.clear();
    this.jumpHeaderHit = false;
    this.kickCooldown = 0; this.slideCooldown = 0; this.headerCooldown = 0;
    this.kickKind = 'kick'; this.kickPassTo = null;
    this.touchCooldown = 0; this.dribbleCooldown = 0; this.dribbleHold = 0; this.dribbleSide = 1; this.dribbleActive = false;
    this.dribbleDirX = 1; this.dribbleDirZ = 0;
    this.celebrating = false;
    this.animClock = Math.random() * 10;
    this.root.position.set(x, 0, z);
    this.root.rotation.y = -facing;
    this._applyPose(0);
    this.syncRoot();
    this.refreshMarkers();
    for (let i = 0; i < 2; i++) this.footSweepPrev[i].copy(this.footWorld[i]);
    this.headSweepPrev.copy(this.headWorld);
  }

  // ------------------------------------------------------------------ update
  update(dt) {
    this.animClock += dt;
    this.kickCooldown = Math.max(0, this.kickCooldown - dt);
    this.slideCooldown = Math.max(0, this.slideCooldown - dt);
    this.headerCooldown = Math.max(0, this.headerCooldown - dt);
    this.landPulse = Math.max(0, this.landPulse - dt * 4);
    this.stateTime += dt;

    const st = this.state;
    let tx = 0, tz = 0, accel = 38;
    let hasTarget = false;

    if (st === 'idle' || st === 'run') {
      if (this.moveActive) {
        tx = this.moveDir.x * this.moveSpeed; tz = this.moveDir.y * this.moveSpeed; hasTarget = true;
        accel = 44 * (this.sprintAgility ?? 1);
      } else { hasTarget = false; accel = 40; }
    } else if (st === 'jump') {
      if (this.moveActive) { tx = this.moveDir.x * 5.2; tz = this.moveDir.y * 5.2; hasTarget = true; accel = 15; }
      else { hasTarget = false; accel = 2; }
    } else if (st === 'kick') {
      const t = this.stateTime;
      // automatic step into the ball during wind-up and contact (the foot must reach it)
      const lunge = (t > 0.035 && t < 0.335) ? this.kickMoveSpeed : 0;
      tx = this.kickAim.x * lunge; tz = this.kickAim.y * lunge; hasTarget = lunge > 0; accel = 48;
      if (t < 0.10 && this.moveActive) { tx += this.moveDir.x * 0.7; tz += this.moveDir.y * 0.7; hasTarget = true; }
    } else if (st === 'slide') {
      // direct deceleration, no steering
      const sp = this.vel.length();
      if (sp > 0.01) {
        const dec = 8.8 * dt;
        const k = Math.max(0, sp - dec) / sp;
        this.vel.multiplyScalar(k);
      }
      accel = 0;
      // slight curve toward facing while sliding is locked
    } else if (st === 'stumble') {
      const sp = this.vel.length(); const dec = 7.5 * dt;
      if (sp > 0.01) this.vel.multiplyScalar(Math.max(0, sp - dec) / sp);
      accel = 0;
    } else if (st === 'celebrate') {
      const dx = this.celebrateTarget.x - this.pos.x, dz = this.celebrateTarget.y - this.pos.y;
      const dist = Math.hypot(dx, dz);
      if (dist > 0.75) {
        tx = (dx / dist) * 5.6; tz = (dz / dist) * 5.6; hasTarget = true; accel = 34;
      } else {
        // arrive: little hop-bounces in place
        hasTarget = false; accel = 38;
        if (this.stateTime > 0.4 && this.pos.distanceToSquared(this.celebrateTarget) > 0.01) {
          // gently settle inside the spot
          tx = dx * 3; tz = dz * 3; hasTarget = true;
        }
      }
    }

    if (accel > 0) {
      const dvx = (hasTarget ? tx : 0) - this.vel.x;
      const dvz = (hasTarget ? tz : 0) - this.vel.y;
      const dl = Math.hypot(dvx, dvz);
      const maxDv = accel * dt;
      if (dl > 1e-6) {
        const k = Math.min(1, maxDv / dl);
        this.vel.x += dvx * k; this.vel.y += dvz * k;
      }
    }

    // integrate position
    this.pos.x += this.vel.x * dt; this.pos.y += this.vel.y * dt;

    // keep players inside the caged pitch, right up to the boards
    const limX = FIELD.PLAYER_WALL_X, limZ = FIELD.PLAYER_WALL_Z;
    if (this.pos.x > limX) { this.pos.x = limX; if (this.vel.x > 0) this.vel.x *= 0.2; }
    if (this.pos.x < -limX) { this.pos.x = -limX; if (this.vel.x < 0) this.vel.x *= 0.2; }
    if (this.pos.y > limZ) { this.pos.y = limZ; if (this.vel.y > 0) this.vel.y *= 0.2; }
    if (this.pos.y < -limZ) { this.pos.y = -limZ; if (this.vel.y < 0) this.vel.y *= 0.2; }

    // vertical motion (jump)
    if (!this.grounded || this.airY > 0) {
      this.airVel -= 14.0 * dt;
      this.airY += this.airVel * dt;
      if (this.airY <= 0) {
        const impact = -this.airVel;
        this.airY = 0; this.airVel = 0; this.grounded = true;
        if (impact > 2.0) this.landPulse = 1;
        if (this.state === 'jump') { this.state = 'idle'; this.stateTime = 0; }
      }
    }

    // facing
    if (st === 'idle' || st === 'run' || st === 'jump') {
      const sp = this.vel.length();
      if (this.moveActive && (sp > 0.35 || st === 'jump')) {
        const targetYaw = Math.atan2(this.moveDir.y, this.moveDir.x);
        const delta = wrapAngle(targetYaw - this.facing);
        const rate = this.isUser ? Math.max(11, 15 * (this.sprintAgility ?? 1)) : 11;
        this.facing += clamp(delta, -rate * dt, rate * dt);
      }
    } else if (st === 'celebrate') {
      if (hasTarget && (Math.abs(this.vel.x) + Math.abs(this.vel.y)) > 0.4) {
        const targetYaw = Math.atan2(this.vel.y, this.vel.x);
        const delta = wrapAngle(targetYaw - this.facing);
        this.facing += clamp(delta, -10 * dt, 10 * dt);
      }
    }

    // animation phase
    if (st === 'idle' || st === 'run' || st === 'jump') {
      const sp = this.vel.length();
      this.animPhase += dt * (Math.PI * 2) * (Math.max(sp, 0.0001) / 2.35);
    } else if (st === 'celebrate') {
      const sp = Math.max(this.vel.length(), 2.5);
      this.animPhase += dt * (Math.PI * 2) * (sp / 2.35);
    }

    // state transitions
    if (st === 'kick' && this.stateTime >= KICK_DUR) {
      this.state = 'idle'; this.stateTime = 0; this.kickCooldown = 0.10;
    } else if (st === 'slide' && this.stateTime >= SLIDE_DUR) {
      this.state = 'idle'; this.stateTime = 0;
    } else if (st === 'stumble' && this.stateTime >= STUMBLE_DUR) {
      this.state = 'idle'; this.stateTime = 0;
      this.kickCooldown = Math.max(this.kickCooldown, 0.1);
    } else if (st === 'idle' || st === 'run') {
      const moving = this.vel.lengthSq() > 0.06 && this.moveActive;
      this.state = moving ? 'run' : 'idle';
    }

    this._applyPose(dt);
    this.syncRoot();
    this.refreshMarkers();
  }

  syncRoot() {
    this.root.position.set(this.pos.x, this.airY + this._groundOffset, this.pos.y);
    this.root.rotation.y = -this.facing;
  }

  refreshMarkers() {
    this.root.updateMatrixWorld(true);
    for (let i = 0; i < 2; i++) this.footMarkers[i].getWorldPosition(this.footWorld[i]);
    this.head.getWorldPosition(this.headWorld);
  }

  // ------------------------------------------------------------------ animation
  _resetPoseCache() {
    this._groundOffset = 0.035;
  }

  // foot height helper for grounding: angles in local sagittal plane (+forward)
  _soleY(hip, knee, flatten) {
    const kneeY = HIP_Y - THIGH * Math.cos(hip);
    const shinAngle = hip - knee;
    const ankleY = kneeY - SHIN * Math.cos(shinAngle);
    const alpha = shinAngle * (1 - flatten);
    const yHeel = -ANKLE_SOLE * Math.cos(alpha);
    const yToe = 0.15 * Math.sin(alpha) - ANKLE_SOLE * Math.cos(alpha);
    return ankleY + Math.min(yHeel, yToe);
  }

  _applyPose(dt) {
    const st = this.state;
    const t = this.stateTime;
    const clock = this.animClock;
    const sp = clamp(this.vel.length() / 7.0, 0, 1.15);
    const sideSign = [1, -1];

    // running cycle values (used directly in run, and as blend source/target for actions)
    const runA = 0.22 + 0.42 * Math.min(sp, 1);
    const runBase = 0.14 + 0.1 * Math.min(sp, 1);
    const phase = this.animPhase;
    const runLeg = (i) => {
      const ph = phase + (i === 0 ? 0 : Math.PI);
      const hip = runA * Math.sin(ph) + 0.04 * sp;
      const sw = Math.max(0, Math.cos(ph));
      const sta = Math.max(0, -Math.cos(ph));
      const knee = runBase + (0.72 + 0.6 * Math.min(sp, 1)) * Math.pow(sw, 1.15) + 0.10 * sta;
      return { hip, knee };
    };

    let hip = [0, 0], knee = [0, 0];
    let shZ = [0, 0], shX = [0, 0], elZ = [0.28, 0.28];
    let leanZ = -0.02, twistY = 0, rollX = 0;
    let headY = 0, headZ = 0.02;
    let flatten = 0.82;

    const idleBreath = Math.sin(clock * 2.0);
    const runPose = () => {
      for (let i = 0; i < 2; i++) {
        const r = runLeg(i);
        hip[i] = r.hip; knee[i] = r.knee;
      }
      const armSwing = 0.48 + 0.52 * Math.min(sp, 1);
      const sinP = Math.sin(phase);
      shZ[0] = -armSwing * sinP;
      shZ[1] = armSwing * sinP;
      elZ[0] = 0.55 + 0.3 * Math.min(sp, 1);
      elZ[1] = 0.55 + 0.3 * Math.min(sp, 1);
      shX[0] = -sideSign[0] * (0.11 + 0.05 * Math.min(sp, 1));
      shX[1] = -sideSign[1] * (0.11 + 0.05 * Math.min(sp, 1));
      leanZ = -(0.06 + 0.11 * Math.min(sp, 1));
      twistY = 0.13 * Math.min(sp, 1) * sinP;
      rollX = 0.025 * Math.sin(phase) * Math.min(sp, 1);
      headY = -twistY * 0.75;
      headZ = 0.06 + 0.05 * Math.min(sp, 1);
    };
    const idlePose = () => {
      hip[0] = 0.035; hip[1] = 0.02;
      knee[0] = 0.09 + 0.025 * idleBreath; knee[1] = 0.08 + 0.025 * idleBreath;
      const sway = Math.sin(clock * 1.1);
      shZ[0] = 0.06 + 0.035 * idleBreath; shZ[1] = -0.04 - 0.03 * idleBreath;
      shX[0] = -0.13 - 0.025 * idleBreath; shX[1] = 0.13 + 0.025 * idleBreath;
      elZ[0] = 0.34 + 0.05 * idleBreath; elZ[1] = 0.30 + 0.05 * idleBreath;
      leanZ = -0.025 + 0.012 * sway;
      twistY = 0.03 * sway;
      rollX = 0.012 * sway;
      headY = -0.04 * sway;
      headZ = 0.02;
    };

    if (st === 'idle' || st === 'run') {
      if (this.vel.lengthSq() > 0.12) runPose(); else idlePose();
    } else if (st === 'kick') {
      const blend = smoothstep(0, 0.07, t);          // blend from frozen run pose
      const recover = smoothstep(KICK_FOLLOW_END, KICK_DUR, t);
      // target kick pose
      let hipK, kneeK, tLean, tTwist, contactAmt = 0, lungeAmt;
      if (t < KICK_WINDUP) {
        const u = smoothstep(0, KICK_WINDUP, t);
        hipK = lerp(0.0, -0.88, u); kneeK = lerp(0.22, 1.22, u);
        tLean = lerp(-0.08, 0.06, u); tTwist = 0.16 * u; contactAmt = -0.25 * u;
      } else if (t < KICK_CONTACT_END) {
        const u = clamp((t - KICK_WINDUP) / (KICK_CONTACT_END - KICK_WINDUP));
        const e = Math.pow(u, 0.82);
        hipK = lerp(-0.88, 0.74, e); kneeK = lerp(1.22, 0.10, e);
        tLean = lerp(0.06, -0.32, e); tTwist = lerp(0.16, -0.26, e); contactAmt = lerp(-0.25, 1.0, e);
      } else if (t < KICK_FOLLOW_END) {
        const u = smoothstep(KICK_CONTACT_END, KICK_FOLLOW_END, t);
        hipK = lerp(0.74, 1.18, u); kneeK = lerp(0.10, 0.42, u);
        tLean = lerp(-0.32, -0.2, u); tTwist = lerp(-0.26, -0.1, u); contactAmt = lerp(1.0, 0.55, u);
      } else {
        const u = smoothstep(KICK_FOLLOW_END, KICK_DUR, t);
        hipK = lerp(1.18, 0.02, u); kneeK = lerp(0.42, 0.14, u);
        tLean = lerp(-0.2, -0.06, u); tTwist = lerp(-0.1, 0.0, u); contactAmt = lerp(0.55, 0.0, u);
      }
      lungeAmt = smoothstep(0.02, 0.33, t);
      // source = frozen run pose, target = kick pose
      const rR = runLeg(1), rL = runLeg(0);
      const kHipR = lerp(rR.hip, hipK, blend), kKneeR = lerp(rR.knee, kneeK, blend);
      const kHipL = lerp(rL.hip, -0.2 + 0.04 * Math.sin(t * 14), blend);
      const kKneeL = lerp(rL.knee, 0.34 + 0.14 * lungeAmt, blend);
      hip[1] = lerp(kHipR, rR.hip, recover);
      knee[1] = lerp(kKneeR, rR.knee, recover);
      hip[0] = lerp(kHipL, rL.hip, recover);
      knee[0] = lerp(kKneeL, rL.knee, recover);
      leanZ = lerp(lerp(-0.1, tLean, blend), -0.07, recover);
      twistY = lerp(tTwist * blend, 0, recover);
      rollX = lerp(0.05 * blend * contactAmt, 0, recover);
      // arms: opposite arm punches forward, kicking-side arm pulls back for balance
      shZ[0] = lerp(lerp(-0.2, 0.25 + 0.95 * contactAmt, blend), 0.1, recover);
      shZ[1] = lerp(lerp(0.2, -0.15 - 0.65 * contactAmt, blend), -0.1, recover);
      shX[0] = -sideSign[0] * lerp(0.2, 0.42, blend);
      shX[1] = -sideSign[1] * lerp(0.2, 0.36 + 0.15 * Math.max(0, contactAmt), blend);
      elZ[0] = lerp(0.5, 0.72, blend); elZ[1] = lerp(0.5, 0.65, blend);
      headY = 0.1 * contactAmt; headZ = 0.08;
      flatten = lerp(0.72, 0.22, blend) * (1 - recover) + 0.7 * recover;
      hip = [lerp(hip[0], rL.hip, recover), lerp(hip[1], rR.hip, recover)];
      knee = [lerp(knee[0], rL.knee, recover), lerp(knee[1], rR.knee, recover)];
    } else if (st === 'slide') {
      const e = smoothstep(0, 0.1, t) * (1 - smoothstep(0.76, SLIDE_DUR, t) * 0.72);
      const slideP = { hipR: 1.28, kneeR: 0.08, hipL: 0.18, kneeL: 1.55 };
      hip[1] = lerp(0.05, slideP.hipR, e); knee[1] = lerp(0.25, slideP.kneeR, e);
      hip[0] = lerp(0.0, slideP.hipL, e); knee[0] = lerp(0.25, slideP.kneeL, e);
      leanZ = 0.55 * e;
      rollX = 0.16 * e;
      twistY = -0.12 * e;
      shX[0] = -sideSign[0] * (0.18 + 0.9 * e); shX[1] = -sideSign[1] * (0.18 + 0.65 * e);
      shZ[0] = 0.35 * e; shZ[1] = 0.25 * e;
      elZ[0] = 0.3 + 0.2 * e; elZ[1] = 0.3 + 0.25 * e;
      headZ = -0.34 * e; headY = 0.08 * e;
      flatten = lerp(0.75, 0.42, e);
    } else if (st === 'jump') {
      const tuck = smoothstep(0, 0.14, t) * (1 - 0.55 * smoothstep(0.3, 0.75, t));
      hip[0] = 0.15 + 0.48 * tuck; hip[1] = 0.1 + 0.58 * tuck;
      knee[0] = 0.25 + 0.82 * tuck; knee[1] = 0.25 + 0.95 * tuck;
      leanZ = -0.06 - 0.08 * tuck; twistY = 0.06 * tuck; rollX = 0;
      shX[0] = -sideSign[0] * (0.2 + 1.3 * tuck); shX[1] = -sideSign[1] * (0.2 + 1.3 * tuck);
      shZ[0] = 0.35 * tuck; shZ[1] = 0.2 * tuck;
      elZ[0] = 0.55; elZ[1] = 0.55;
      headZ = 0.02; flatten = 0.35;
    } else if (st === 'stumble') {
      const e = smoothstep(0, 0.12, t) * (1 - smoothstep(0.5, STUMBLE_DUR, t));
      hip[0] = 0.08 + 0.25 * e; hip[1] = -0.05 - 0.25 * e;
      knee[0] = 0.3 + 0.35 * e; knee[1] = 0.3 + 0.4 * e;
      leanZ = -0.45 * e + 0.07 * Math.sin(t * 24) * e;
      rollX = 0.16 * Math.sin(t * 15 + 0.6) * e;
      twistY = 0.18 * Math.sin(t * 17) * e;
      shX[0] = -sideSign[0] * (0.15 + (0.8 + 0.35 * Math.sin(t * 25)) * e);
      shX[1] = -sideSign[1] * (0.15 + (0.8 + 0.35 * Math.cos(t * 23)) * e);
      shZ[0] = 0.2 * Math.sin(t * 21) * e; shZ[1] = 0.2 * Math.cos(t * 19) * e;
      elZ[0] = 0.45; elZ[1] = 0.45; headZ = 0.1; flatten = 0.82;
    } else if (st === 'celebrate') {
      const style = this.celebration || 'wave';
      const wave = Math.sin(clock * 9.0);
      const hop = Math.abs(Math.sin(clock * 9.0));
      if (style === 'cross') {
        // crossed-arm power pose: wide stance and arms folded over the chest
        hip[0] = 0.08 + 0.04 * Math.sin(clock * 3.2); hip[1] = -0.06 - 0.04 * Math.sin(clock * 3.2);
        knee[0] = 0.28 + 0.1 * hop; knee[1] = 0.22 + 0.1 * hop;
        shX[0] = -0.32; shX[1] = 0.32;
        shZ[0] = 0.92; shZ[1] = 0.92;
        elZ[0] = 1.95; elZ[1] = 1.95;
        leanZ = 0.04 * Math.sin(clock * 1.8); rollX = 0; twistY = 0.16 * Math.sin(clock * 1.8);
        headZ = -0.05 * hop; flatten = 0.7;
      } else if (style === 'siu') {
        // leaping jump with arms driven down and back, then a little spin
        hip[0] = 0.34 * hop + 0.05; hip[1] = -0.28 * hop - 0.02;
        knee[0] = 0.35 + 0.55 * hop; knee[1] = 0.3 + 0.45 * hop;
        shX[0] = -(0.55 + 0.25 * hop); shX[1] = 0.55 + 0.25 * hop;
        shZ[0] = -0.55 - 0.35 * hop; shZ[1] = 0.55 + 0.35 * hop;
        elZ[0] = 0.18; elZ[1] = 0.18;
        leanZ = -0.12 * hop; rollX = 0.05 * Math.sin(clock * 4.5); twistY = 0.3 * Math.sin(clock * 3.1);
        headZ = 0.08 * hop; flatten = 0.5;
      } else if (style === 'point') {
        // one arm points to the sky, the other hand rests on the hip
        hip[0] = 0.06 + 0.18 * wave; hip[1] = 0.04 - 0.18 * wave;
        knee[0] = 0.2 + 0.3 * Math.max(0, wave); knee[1] = 0.2 + 0.3 * Math.max(0, -wave);
        shX[0] = -2.62 + 0.08 * wave; shX[1] = 0.42;
        shZ[0] = 0.1; shZ[1] = 0.36; elZ[0] = 0.04 + 0.05 * hop; elZ[1] = 1.25;
        leanZ = -0.05; rollX = 0.05 * Math.sin(phase); twistY = 0.18 * Math.sin(clock * 2.2);
        headZ = -0.12; flatten = 0.62;
      } else if (style === 'samba') {
        // samba hop: hips sway, knees bounce and arms swing low and wide
        hip[0] = 0.24 * Math.sin(clock * 8.2) + 0.08; hip[1] = 0.24 * Math.sin(clock * 8.2 + 1.6) + 0.04;
        knee[0] = 0.34 + 0.4 * Math.max(0, Math.cos(clock * 8.2)); knee[1] = 0.34 + 0.4 * Math.max(0, -Math.cos(clock * 8.2));
        shX[0] = -(1.15 + 0.45 * wave); shX[1] = 1.15 - 0.45 * wave;
        shZ[0] = 0.35 + 0.25 * wave; shZ[1] = -0.35 + 0.25 * wave;
        elZ[0] = 0.75 + 0.4 * wave; elZ[1] = 0.75 - 0.4 * wave;
        leanZ = 0.05 * hop; rollX = 0.12 * Math.sin(clock * 4.1); twistY = 0.35 * Math.sin(clock * 8.2);
        headZ = 0.06 * Math.sin(clock * 8.2); flatten = 0.62;
      } else if (style === 'zen') {
        // hovering meditation: tucked legs, arms resting out on the knees
        hip[0] = 1.15; hip[1] = 1.15; knee[0] = 1.55; knee[1] = 1.55;
        shX[0] = -0.72; shX[1] = 0.72; shZ[0] = 0.16; shZ[1] = 0.16;
        elZ[0] = 0.62 + 0.15 * Math.sin(clock * 2.6); elZ[1] = 0.62 - 0.15 * Math.sin(clock * 2.6);
        leanZ = 0.02; rollX = 0.04 * Math.sin(clock * 1.4); twistY = 0; headZ = 0.06; flatten = 0.9;
      } else {
        // running/stomping legs with raised, waving arms
        for (let i = 0; i < 2; i++) {
          const ph = phase + (i === 0 ? 0 : Math.PI);
          hip[i] = 0.5 * Math.sin(ph) + 0.05;
          knee[i] = 0.22 + 0.85 * Math.pow(Math.max(0, Math.cos(ph)), 1.1);
        }
        shX[0] = -(2.35 + 0.2 * wave + 0.15 * hop);
        shX[1] = 2.35 - 0.2 * wave + 0.15 * hop;
        shZ[0] = 0.25 + 0.18 * wave; shZ[1] = -0.15 + 0.18 * wave;
        elZ[0] = 0.2 + 0.2 * (0.5 + 0.5 * wave); elZ[1] = 0.2 + 0.2 * (0.5 - 0.5 * wave);
        leanZ = 0.05 * hop; rollX = 0.06 * Math.sin(phase); twistY = 0.12 * Math.sin(phase);
        headZ = -0.06 + 0.05 * hop; flatten = 0.55;
      }
    }

    // apply joints
    for (let i = 0; i < 2; i++) {
      this.hips[i].rotation.z = hip[i];
      this.knees[i].rotation.z = -knee[i];
      const shin = hip[i] - knee[i];
      this.ankles[i].rotation.z = -shin * flatten;
    }
    this.torsoPivot.rotation.set(rollX, twistY, leanZ);
    this.head.rotation.set(0, headY, headZ);
    // shoulders: X raises sideways; Z swings forward/back; elbows bend forward
    for (let i = 0; i < 2; i++) {
      this.shoulders[i].rotation.set(shX[i], 0, shZ[i]);
      this.elbows[i].rotation.set(0, 0, elZ[i]);
    }

    // sole grounding: shift the whole body vertically so the lowest boot stays on the turf
    let minSole = Infinity;
    for (let i = 0; i < 2; i++) minSole = Math.min(minSole, this._soleY(hip[i], knee[i], flatten));
    let ground = Math.max(0, -minSole) + 0.004;
    // celebration bounce adds an extra hop on top of grounding; some styles
    // jump higher or hover above the turf
    if (st === 'celebrate') {
      const hop = Math.max(0, Math.sin(this.animClock * 9.0));
      if (this.celebration === 'siu') ground += hop * 0.26;
      else if (this.celebration === 'zen') ground += 0.2 + 0.06 * Math.sin(this.animClock * 2.6);
      else ground += hop * 0.085;
    }
    this._groundOffset = ground;

    // follow-up contact AO blob and selection ring (world space, scene-level)
    if (this.blob) {
      const h = this.airY + Math.abs((st === 'celebrate') ? Math.sin(this.animClock * 9.0) * 0.085 : 0);
      const size = 1.25 + (st === 'slide' ? 0.35 : 0) + (st === 'kick' ? 0.12 : 0);
      this.blob.position.set(this.pos.x, 0.016, this.pos.y);
      this.blob.scale.set(size, size, 1);
      this.blob.material.opacity = 0.58 / (1 + h * 1.8);
      if (this.ring) {
        this.ring.position.set(this.pos.x, 0.032, this.pos.y);
        const rs = 1 + 0.035 * Math.sin(clock * 4.0);
        this.ring.scale.setScalar(rs);
        this.ring.rotation.y = clock * 0.35;
      }
      if (this.aimArrow) {
        this.aimArrow.position.set(this.pos.x, 0.048, this.pos.y);
        this.aimArrow.rotation.y = -(this.aimAngle ?? this.facing);
      }
    }
  }
}
