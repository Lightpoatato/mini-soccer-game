// Ball physics: gravity, quadratic drag, Magnus lift from spin, bounces with
// restitution and friction-driven spin, rolling resistance and rolling spin.
// The ball always decelerates smoothly on the ground; it never stops dead.
import * as THREE from 'three';
import { FIELD } from './constants.js';
import { applySubsurface } from '../core/materials.js';
import { makeBallTextures } from '../core/textures.js';

const R = FIELD.BALL_R;
const G = FIELD.GRAVITY;
const REST = 0.62;
const ROLL_DECEL = 1.12;
const BOARD_REST = 0.56;
const NET_REST = 0.16;
const DRAG_K = 0.0074;
const MAGNUS_K = 0.0088;
const MU_BOUNCE = 0.36;

const _v = new THREE.Vector3();
const _vt = new THREE.Vector3();
const _n = new THREE.Vector3();
const _axis = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _rc = new THREE.Vector3();
const _closest = new THREE.Vector3();
const _ab = new THREE.Vector3();

export class Ball {
  constructor(scene, textures, sssLightUniform, blobTexture) {
    this.pos = new THREE.Vector3(0, R, 0);
    this.vel = new THREE.Vector3();
    this.omega = new THREE.Vector3(); // rad/s, world space
    this.quat = new THREE.Quaternion();
    this.lastKicker = null;
    this.lastToucher = null;
    this.lastTouchTeam = -1;
    this.kickLock = 0; // dribble touches pause after a kick/header/slide so the ball can get away
    this.events = []; // { type:'bounce'|'board'|'post'|'net', speed, x,y,z }

    const geo = new THREE.SphereGeometry(R, 40, 28);
    const mat = new THREE.MeshPhysicalMaterial({
      map: textures.ball.map,
      normalMap: textures.ball.normalMap,
      normalScale: new THREE.Vector2(1.15, 1.15),
      roughnessMap: textures.ball.roughnessMap,
      roughness: 1.0,
      metalness: 0.0,
      clearcoat: 0.42,
      clearcoatRoughness: 0.28,
      envMapIntensity: 1.0,
      sheen: 0.25,
      sheenRoughness: 0.5,
      sheenColor: new THREE.Color(0xffe8d8),
    });
    applySubsurface(mat, { color: 0xff6a3a, strength: 0.2, uniform: sssLightUniform, key: 'sss-ball-v1' });
    this.material = mat;
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.castShadow = true;
    this.mesh.receiveShadow = false;
    this.mesh.position.copy(this.pos);
    scene.add(this.mesh);

    // grounded contact AO blob
    this.blob = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: blobTexture, transparent: true, opacity: 0.62, depthWrite: false, color: 0x000000 }),
    );
    this.blob.rotation.x = -Math.PI / 2;
    this.blob.position.set(0, 0.014, 0);
    this.blob.layers.set(1);
    this.blob.renderOrder = 1;
    scene.add(this.blob);
  }

  reset(x = 0, z = 0) {
    this.pos.set(x, R, z);
    this.vel.set(0, 0, 0);
    this.omega.set(0, 0, 0);
    this.quat.identity();
    this.lastKicker = null;
    this.lastToucher = null;
    this.lastTouchTeam = -1;
    this.kickLock = 0;
    this.events.length = 0;
    this.syncMesh();
  }

  get speed() { return this.vel.length(); }
  get horizontalSpeed() { return Math.hypot(this.vel.x, this.vel.z); }

  // Swap the procedural ball skin: redraws the panel maps with the skin palette
  // and updates the ball surface properties (metalness, clearcoat, emissive).
  applySkin(skin) {
    if (!skin || !skin.palette) return;
    const maps = makeBallTextures(8, skin.palette);
    const mat = this.material;
    const old = [mat.map, mat.normalMap, mat.roughnessMap];
    mat.map = maps.map;
    mat.normalMap = maps.normalMap;
    mat.roughnessMap = maps.roughnessMap;
    mat.metalness = skin.metalness ?? 0;
    mat.clearcoat = skin.clearcoat ?? 0.42;
    mat.emissive.setHex(skin.emissive ?? 0x000000);
    mat.emissiveIntensity = skin.emissive ? 0.55 : 0;
    mat.needsUpdate = true;
    for (const t of old) if (t && t !== maps.map) t.dispose?.();
  }

  // Apply a contact impulse at a point on the ball: linear velocity change plus
  // spin set directly by the kick/header/slide.
  kick(velocity, spin) {
    this.vel.copy(velocity);
    this.omega.copy(spin);
    // a tiny lift keeps pure rolling contacts from grinding instantly
    if (this.vel.y < 0.01 && this.pos.y <= R + 0.002) this.vel.y = Math.max(this.vel.y, 0.05);
  }

  addSpin(dw) { this.omega.add(dw); }

  step(dt) {
    this.kickLock = Math.max(0, this.kickLock - dt);
    // two physics substeps keep the fast ball from tunnelling and give crisp bounces
    const sub = 2;
    const h = dt / sub;
    for (let s = 0; s < sub; s++) {
      const prevX = this.pos.x, prevZ = this.pos.z;
      const speed = this.vel.length();

      // ---- forces: gravity + quadratic air drag + Magnus
      const mx = this.omega.y * this.vel.z - this.omega.z * this.vel.y;
      const my = this.omega.z * this.vel.x - this.omega.x * this.vel.z;
      const mz = this.omega.x * this.vel.y - this.omega.y * this.vel.x;
      this.vel.x += (-DRAG_K * speed * this.vel.x + MAGNUS_K * mx) * h;
      this.vel.y += (-G - DRAG_K * speed * this.vel.y + MAGNUS_K * my) * h;
      this.vel.z += (-DRAG_K * speed * this.vel.z + MAGNUS_K * mz) * h;

      // spin decays slowly in the air
      this.omega.multiplyScalar(Math.exp(-0.26 * h));

      this.pos.addScaledVector(this.vel, h);

      // ---- ground contact
      if (this.pos.y <= R) {
        this.pos.y = R;
        if (this.vel.y < 0) {
          const vn = -this.vel.y;
          const impact = vn;
          // contact-point slip velocity: v + omega x (0,-R,0)
          _vt.set(this.vel.x + this.omega.z * R, 0, this.vel.z - this.omega.x * R);
          if (impact > 0.38) {
            // real bounce: restitution on normal, Coulomb-limited friction on tangent
            const jn = (1 + REST) * vn;
            const jtMax = MU_BOUNCE * jn;
            const slip = _vt.length();
            if (slip > 1e-5) {
              const jt = Math.min(jtMax, slip / 3.5);
              const fx = (-_vt.x / slip) * jt, fz = (-_vt.z / slip) * jt;
              this.vel.x += fx; this.vel.z += fz;
              // angular impulse: dOmega = (5 / (2R)) * (-fz, 0, fx)
              this.omega.x += (5 / (2 * R)) * (-fz);
              this.omega.z += (5 / (2 * R)) * (fx);
            }
            this.vel.y = vn * REST;
            this.omega.y *= Math.exp(-1.4 * h);
            if (impact > 1.2) {
              this.events.push({ type: 'bounce', speed: impact, x: this.pos.x, y: R, z: this.pos.z });
            }
          } else {
            this.vel.y = 0;
          }
        }
        // rolling: constant deceleration to a stop, with spin locked to translation
        if (Math.abs(this.vel.y) < 0.24) {
          this.vel.y = 0;
          const hs = Math.hypot(this.vel.x, this.vel.z);
          if (hs > 1e-4) {
            const k = Math.max(0, hs - ROLL_DECEL * h) / hs;
            this.vel.x *= k; this.vel.z *= k;
            const tx = this.vel.z / R, tz = -this.vel.x / R;
            const blend = Math.min(1, 22 * h);
            this.omega.x += (tx - this.omega.x) * blend;
            this.omega.z += (tz - this.omega.z) * blend;
            this.omega.y *= Math.exp(-2.4 * h);
          } else {
            // fully at rest: let residual spin die out (no teleporting stop mid-bounce)
            this.vel.x = 0; this.vel.z = 0;
            const d = Math.exp(-7 * h);
            this.omega.x *= d; this.omega.z *= d; this.omega.y *= Math.exp(-4 * h);
          }
        }
      }

      // ---- static collisions: boards, goal frame, nets
      this._collide(prevX, prevZ, h);

      // ---- orientation from angular velocity
      const w = this.omega.length();
      if (w > 1e-5) {
        _axis.copy(this.omega).multiplyScalar(1 / w);
        _q.setFromAxisAngle(_axis, Math.min(w, 70) * h);
        this.quat.premultiply(_q).normalize();
      }
    }
    this.syncMesh();
  }

  _collide(prevX, prevZ, h) {
    const p = this.pos, v = this.vel;
    const halfZ = FIELD.GOAL_HALF_Z, gx = FIELD.HALF_X, nx = FIELD.NET_X;

    // Which end zone are we in?
    const goalSide = p.x > 0 ? 1 : -1;
    const inGoalMouth = Math.abs(p.z) < halfZ - R * 0.35;
    const behindLine = Math.abs(p.x) > gx;

    // --- side boards (run the length of the pitch)
    if (Math.abs(p.z) > FIELD.BALL_WALL_Z && Math.abs(p.x) < FIELD.BOARD_X + 0.2) {
      const s = Math.sign(p.z); // current side
      // Do not apply side boards inside the net box; nets have their own walls.
      const insideNetX = Math.abs(p.x) > gx && Math.abs(p.x) < nx + 0.3;
      if (!insideNetX || Math.abs(p.z) > halfZ + R + 0.05) {
        const limit = FIELD.BALL_WALL_Z;
        if ((s > 0 && p.z > limit) || (s < 0 && p.z < -limit)) {
          if ((s > 0 && v.z > 0) || (s < 0 && v.z < 0)) {
            const imp = Math.abs(v.z);
            v.z = -v.z * BOARD_REST; v.x *= 0.94; v.y *= 0.96; this.omega.y *= -0.5;
            if (imp > 2.5) this.events.push({ type: 'board', speed: imp, x: p.x, y: p.y, z: p.z });
          }
          p.z = s * limit;
        }
      }
    }

    // --- end boards behind the goals (gap for the goal mouth)
    if (Math.abs(p.x) > FIELD.BALL_WALL_X) {
      const s = Math.sign(p.x);
      const zOutside = Math.abs(p.z) > halfZ - 0.06;
      // Goal depth interior is handled by the net below. Only check z on the way in.
      if (zOutside || Math.abs(p.x) > nx + R * 0.5) {
        // allow entry into the goal mouth; only block outside the mouth when crossing end board
        if (zOutside && Math.abs(p.x) > FIELD.BALL_WALL_X) {
          if ((s > 0 && v.x > 0) || (s < 0 && v.x < 0)) {
            const imp = Math.abs(v.x);
            v.x = -v.x * BOARD_REST; v.z *= 0.94; v.y *= 0.96; this.omega.y *= -0.5;
            if (imp > 2.5) this.events.push({ type: 'board', speed: imp, x: p.x, y: p.y, z: p.z });
          }
          p.x = s * FIELD.BALL_WALL_X;
        }
      }
    }

    // --- net box behind each goal line
    if (behindLine && Math.abs(p.x) < nx + 0.6) {
      const s = Math.sign(p.x);
      const prevAbsZ = Math.abs(prevZ);
      const absZ = Math.abs(p.z);
      // side nets: solid wall at |z| = halfZ, separating inside (goal) from outside
      const wasInside = prevAbsZ < halfZ;
      const NET_SIDE = halfZ; // plane
      if (wasInside) {
        if (absZ > NET_SIDE - R) {
          // clamp ball inside the net
          p.z = Math.sign(p.z) * (NET_SIDE - R);
          if (v.z * Math.sign(p.z) > 0) {
            const imp = Math.abs(v.z);
            v.z = -v.z * NET_REST; v.x *= 0.35; v.y *= 0.5;
            if (imp > 2) this.events.push({ type: 'net', speed: imp, x: p.x, y: p.y, z: p.z });
          }
        }
        // top net
        if (p.y > FIELD.GOAL_H - R) {
          p.y = FIELD.GOAL_H - R;
          if (v.y > 0) { v.y = -v.y * NET_REST; v.x *= 0.5; v.z *= 0.5; }
        }
      } else {
        // outside the net: keep the ball on the outside of the side netting
        if (absZ < NET_SIDE + R && absZ < halfZ + R + 0.4) {
          // if it was outside and drifts in, push it back out
          p.z = Math.sign(p.z || prevZ) * (NET_SIDE + R);
          if (v.z * Math.sign(p.z) < 0) {
            v.z = -v.z * 0.25; v.x *= 0.7;
          }
        }
      }
      // back net
      if (p.x * s > nx - R) {
        p.x = s * (nx - R);
        if (v.x * s > 0) {
          const imp = Math.abs(v.x);
          v.x = -v.x * NET_REST; v.z *= 0.35; v.y *= 0.5;
          if (imp > 2) this.events.push({ type: 'net', speed: imp, x: p.x, y: p.y, z: p.z });
        }
      }
      // heavy damping inside the net so the ball settles into the back of the goal
      if (inGoalMouth && p.x * s > gx + R) {
        const damp = Math.exp(-2.6 * h);
        v.x *= damp; v.z *= Math.exp(-1.6 * h); this.omega.multiplyScalar(Math.exp(-2.0 * h));
      }
    }

    // --- posts and crossbar (sphere vs capsule segments)
    for (const sx of [-1, 1]) {
      const px = sx * gx;
      // only test near this goal
      if (Math.abs(p.x - px) > 1.4) continue;
      for (const sz of [-1, 1]) {
        _closest.set(px, Math.min(FIELD.GOAL_H, Math.max(0, p.y)), sz * halfZ);
        this._sphereSegment(p, v, px, 0, sz * halfZ, px, FIELD.GOAL_H, sz * halfZ, FIELD.POST_R);
      }
      // crossbar
      this._sphereSegment(p, v, px, FIELD.GOAL_H, -halfZ, px, FIELD.GOAL_H, halfZ, FIELD.POST_R + 0.008);
    }
  }

  _sphereSegment(p, v, ax, ay, az, bx, by, bz, radius) {
    _ab.set(bx - ax, by - ay, bz - az);
    const len2 = _ab.lengthSq();
    let t = len2 > 1e-8 ? ((p.x - ax) * _ab.x + (p.y - ay) * _ab.y + (p.z - az) * _ab.z) / len2 : 0;
    t = Math.max(0, Math.min(1, t));
    _closest.set(ax + _ab.x * t, ay + _ab.y * t, az + _ab.z * t);
    _n.subVectors(p, _closest);
    const dist = _n.length();
    const minDist = R + radius;
    if (dist < minDist && dist > 1e-6) {
      _n.multiplyScalar(1 / dist);
      p.addScaledVector(_n, minDist - dist);
      const vn = v.dot(_n);
      if (vn < 0) {
        const imp = -vn;
        v.addScaledVector(_n, -(1 + 0.58) * vn);
        v.multiplyScalar(0.985);
        this.omega.y += (Math.random() - 0.5) * 2.0;
        if (imp > 1.0) this.events.push({ type: 'post', speed: imp, x: p.x, y: p.y, z: p.z });
      }
    }
  }

  syncMesh() {
    this.mesh.position.copy(this.pos);
    this.mesh.quaternion.copy(this.quat);
    const h = Math.max(0, this.pos.y - R);
    const s = R * 4.9 * (1 + h * 0.28);
    this.blob.scale.set(s, s, 1);
    this.blob.position.set(this.pos.x, 0.014, this.pos.z);
    this.blob.material.opacity = 0.62 / (1 + h * 1.25);
  }

  // used by AI and tests to estimate where the ball will be
  predict(px, pz, t) {
    return [px + this.vel.x * t, pz + this.vel.z * t];
  }
}
