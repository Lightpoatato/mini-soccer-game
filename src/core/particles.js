// CPU-simulated, instanced billboard particles: confetti, grass kick-up, dust,
// sparks and crowd camera flashes. All shapes are drawn in the shader.
import * as THREE from 'three';
import { mulberry32, clamp } from './textures.js';

const PARTICLE_VERT = /* glsl */`
  attribute vec3 iOffset;
  attribute vec3 iColor;
  attribute vec2 iSize;
  attribute float iRot;
  attribute float iStretch;
  attribute float iKind;
  attribute float iAlpha;
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vKind;
  varying float vAlpha;
  void main() {
    vUv = uv;
    vColor = iColor;
    vKind = iKind;
    vAlpha = iAlpha;
    vec4 mv = viewMatrix * vec4(iOffset, 1.0);
    float c = cos(iRot), s = sin(iRot);
    vec2 p = position.xy; // plane covers -0.5..0.5
    vec2 rp = vec2(p.x * c - p.y * s, p.x * s + p.y * c);
    rp *= iSize;
    // sparks stretch along their local x axis so fast embers read as streaks
    rp.x *= mix(1.0, iStretch, step(2.5, iKind) * (1.0 - step(3.5, iKind)));
    mv.xy += rp;
    gl_Position = projectionMatrix * mv;
  }
`;
const PARTICLE_FRAG = /* glsl */`
  precision highp float;
  #define saturate(a) clamp(a, 0.0, 1.0)
  varying vec2 vUv;
  varying vec3 vColor;
  varying float vKind;
  varying float vAlpha;
  void main() {
    vec2 q = vUv - 0.5;
    float alpha = 0.0;
    vec3 col = vColor;
    if (vKind < 0.5) {
      // confetti rectangle with a bright fold
      vec2 a = abs(q);
      float inside = smoothstep(0.5, 0.43, a.x) * smoothstep(0.5, 0.41, a.y);
      float fold = 1.0 - smoothstep(0.0, 0.35, abs(q.x + q.y * 0.45));
      col = vColor * (0.72 + 0.5 * fold) + vec3(0.28) * pow(fold, 4.0);
      alpha = inside;
    } else if (vKind < 1.5) {
      // curved grass blade
      float bend = q.y * 0.42 * (q.y > 0.0 ? 1.0 : -1.0);
      float x = abs(q.x - bend * 0.5);
      float width = mix(0.11, 0.02, vUv.y);
      alpha = smoothstep(width + 0.05, width - 0.02, x) * smoothstep(0.0, 0.12, vUv.y) * smoothstep(1.0, 0.86, vUv.y);
      col = mix(vColor * 0.55, vColor * 1.18, vUv.y);
    } else if (vKind < 2.5) {
      // soft dust / mist puff
      float d = length(q) * 2.0;
      alpha = pow(saturate(1.0 - d), 2.2) * 0.9;
      col = vColor * (0.85 + 0.25 * (1.0 - d));
    } else if (vKind < 3.5) {
      // spark
      float d = length(q * vec2(1.0, 2.6)) * 2.0;
      alpha = pow(saturate(1.0 - d), 2.0);
      col = vColor * (1.4 + 2.6 * pow(saturate(1.0 - length(q) * 2.0), 3.0));
    } else if (vKind < 4.5) {
      // camera flash
      float d = length(q) * 2.0;
      alpha = pow(saturate(1.0 - d), 3.2);
      col = vColor * 3.0;
    } else {
      // snowflake: soft round flake with a brighter core
      float d = length(q) * 2.0;
      float core = saturate(1.0 - d);
      alpha = pow(core, 1.35);
      col = vColor * (1.0 + 0.4 * core);
    }
    alpha *= vAlpha;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(col, alpha);
  }
`;

class ParticlePool {
  constructor(scene, max, additive, killGround = false) {
    this.max = max;
    this.count = 0;
    this.additive = additive;
    this.killGround = killGround;
    this.rng = mulberry32(additive ? 991 : 557);

    const F = (n = 1) => new Float32Array(max * n);
    this.px = F(); this.py = F(); this.pz = F();
    this.vx = F(); this.vy = F(); this.vz = F();
    this.cr = F(); this.cg = F(); this.cb = F();
    this.sizeW = F(); this.sizeH = F();
    this.alpha = F(); this.life = F(); this.maxLife = F();
    this.rot = F(); this.rotVel = F(); this.stretch = F(); this.kind = F();
    this.gravity = F(); this.drag = F(); this.flutter = F(); this.seed = F();
    this.sway = F();

    const base = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = base.index;
    geo.setAttribute('position', base.attributes.position);
    geo.setAttribute('uv', base.attributes.uv);
    this.aOffset = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.aColor = new THREE.InstancedBufferAttribute(new Float32Array(max * 3), 3);
    this.aSize = new THREE.InstancedBufferAttribute(new Float32Array(max * 2), 2);
    this.aRot = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
    this.aStretch = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
    this.aKind = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
    this.aAlpha = new THREE.InstancedBufferAttribute(new Float32Array(max), 1);
    for (const a of [this.aOffset, this.aColor, this.aSize, this.aRot, this.aStretch, this.aKind, this.aAlpha]) {
      a.setUsage(THREE.DynamicDrawUsage);
    }
    geo.setAttribute('iOffset', this.aOffset);
    geo.setAttribute('iColor', this.aColor);
    geo.setAttribute('iSize', this.aSize);
    geo.setAttribute('iRot', this.aRot);
    geo.setAttribute('iStretch', this.aStretch);
    geo.setAttribute('iKind', this.aKind);
    geo.setAttribute('iAlpha', this.aAlpha);
    geo.instanceCount = 0;
    this.geometry = geo;

    const mat = new THREE.ShaderMaterial({
      vertexShader: PARTICLE_VERT,
      fragmentShader: PARTICLE_FRAG,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = additive ? 9 : 8;
    scene.add(this.mesh);
  }

  spawn(o) {
    if (this.count >= this.max) return false;
    const i = this.count++;
    this.px[i] = o.x; this.py[i] = o.y; this.pz[i] = o.z;
    this.vx[i] = o.vx; this.vy[i] = o.vy; this.vz[i] = o.vz;
    this.cr[i] = o.r; this.cg[i] = o.g; this.cb[i] = o.b;
    this.sizeW[i] = o.w; this.sizeH[i] = o.h;
    this.alpha[i] = o.a; this.life[i] = o.life; this.maxLife[i] = o.life;
    this.rot[i] = o.rot; this.rotVel[i] = o.rotVel; this.stretch[i] = o.stretch;
    this.kind[i] = o.kind; this.gravity[i] = o.gravity; this.drag[i] = o.drag;
    this.flutter[i] = o.flutter || 0; this.seed[i] = o.seed || 0; this.sway[i] = o.sway || 0;
    return true;
  }

  kill(i) {
    const j = --this.count;
    if (i === j) return;
    this.px[i] = this.px[j]; this.py[i] = this.py[j]; this.pz[i] = this.pz[j];
    this.vx[i] = this.vx[j]; this.vy[i] = this.vy[j]; this.vz[i] = this.vz[j];
    this.cr[i] = this.cr[j]; this.cg[i] = this.cg[j]; this.cb[i] = this.cb[j];
    this.sizeW[i] = this.sizeW[j]; this.sizeH[i] = this.sizeH[j];
    this.alpha[i] = this.alpha[j]; this.life[i] = this.life[j]; this.maxLife[i] = this.maxLife[j];
    this.rot[i] = this.rot[j]; this.rotVel[i] = this.rotVel[j]; this.stretch[i] = this.stretch[j];
    this.kind[i] = this.kind[j]; this.gravity[i] = this.gravity[j]; this.drag[i] = this.drag[j];
    this.flutter[i] = this.flutter[j]; this.seed[i] = this.seed[j]; this.sway[i] = this.sway[j];
  }

  update(dt) {
    let i = 0;
    while (i < this.count) {
      this.life[i] -= dt;
      if (this.life[i] <= 0) { this.kill(i); continue; }
      const k = this.kind[i];
      const dragK = Math.exp(-this.drag[i] * dt);
      this.vy[i] -= this.gravity[i] * dt;
      if (this.flutter[i] > 0) {
        const age = this.maxLife[i] - this.life[i];
        this.vx[i] += Math.sin(age * this.flutter[i] + this.seed[i]) * this.flutter[i] * 0.55 * dt;
        this.vz[i] += Math.cos(age * this.flutter[i] * 0.83 + this.seed[i] * 1.7) * this.flutter[i] * 0.45 * dt;
        this.vy[i] *= Math.exp(-1.9 * dt);
      }
      this.vx[i] *= dragK; this.vy[i] *= dragK; this.vz[i] *= dragK;
      if (this.sway[i] !== 0) {
        const age = this.maxLife[i] - this.life[i];
        this.vx[i] += Math.sin(age * 1.3 + this.seed[i]) * this.sway[i] * dt;
      }
      this.px[i] += this.vx[i] * dt; this.py[i] += this.vy[i] * dt; this.pz[i] += this.vz[i] * dt;
      // snow: the flake disappears as soon as it touches the ground
      if (this.killGround && this.py[i] <= 0.02) { this.kill(i); continue; }
      this.rot[i] += this.rotVel[i] * dt;
      // confetti and grass settle on the wet turf instead of sinking through
      if ((k < 1.5 || (k > 0.5 && k < 1.5)) && this.py[i] < 0.018) {
        this.py[i] = 0.018;
        if (this.vy[i] < -0.4) {
          this.vy[i] = -this.vy[i] * 0.28;
          this.vx[i] *= 0.68; this.vz[i] *= 0.68; this.rotVel[i] *= 0.55;
        } else {
          this.vy[i] = 0;
          this.vx[i] *= Math.exp(-5 * dt); this.vz[i] *= Math.exp(-5 * dt);
          // lay flat after landing
          this.sizeH[i] += (this.sizeW[i] * 0.28 - this.sizeH[i]) * Math.min(1, dt * 6);
          this.rotVel[i] *= Math.exp(-4 * dt);
        }
      }
      i++;
    }
    // write GPU buffers
    const off = this.aOffset.array, col = this.aColor.array, sz = this.aSize.array;
    const ar = this.aRot.array, ast = this.aStretch.array, ak = this.aKind.array, aa = this.aAlpha.array;
    for (let j = 0; j < this.count; j++) {
      off[j * 3] = this.px[j]; off[j * 3 + 1] = this.py[j]; off[j * 3 + 2] = this.pz[j];
      col[j * 3] = this.cr[j]; col[j * 3 + 1] = this.cg[j]; col[j * 3 + 2] = this.cb[j];
      sz[j * 2] = this.sizeW[j]; sz[j * 2 + 1] = this.sizeH[j];
      ar[j] = this.rot[j]; ast[j] = this.stretch[j]; ak[j] = this.kind[j];
      const t = this.life[j] / this.maxLife[j];
      const fadeIn = Math.min(1, (1 - t) * this.maxLife[j] / 0.07);
      const fadeOut = Math.min(1, t * this.maxLife[j] / (this.kind[j] > 1.5 && this.kind[j] < 2.5 ? 0.4 : 0.18));
      aa[j] = this.alpha[j] * clamp(Math.min(fadeIn, fadeOut));
    }
    this.geometry.instanceCount = this.count;
    this.aOffset.needsUpdate = true; this.aColor.needsUpdate = true; this.aSize.needsUpdate = true;
    this.aRot.needsUpdate = true; this.aStretch.needsUpdate = true; this.aKind.needsUpdate = true; this.aAlpha.needsUpdate = true;
  }

  clear() { this.count = 0; this.geometry.instanceCount = 0; }
}

const CONFETTI_COLORS = [
  [0.04, 0.85, 0.72], [1.0, 0.95, 0.85], [1.0, 0.32, 0.1], [1.0, 0.72, 0.18],
  [1.0, 0.12, 0.22], [0.28, 0.55, 1.0], [1.0, 0.28, 0.55], [0.65, 0.95, 0.3],
];
const GRASS_COLORS = [
  [0.16, 0.5, 0.13], [0.26, 0.62, 0.16], [0.4, 0.68, 0.2], [0.11, 0.38, 0.12], [0.58, 0.68, 0.24],
];
const SNOW_KICK_COLORS = [
  [0.9, 0.96, 1.0], [0.8, 0.9, 0.99], [1.0, 1.0, 1.0], [0.72, 0.86, 0.98],
];

export class ParticleSystem {
  constructor(scene) {
    this.soft = new ParticlePool(scene, 850, false);
    this.sparksPool = new ParticlePool(scene, 260, true);
    this.snowPool = new ParticlePool(scene, 720, false, true);
    this.rng = mulberry32(2027);
    this.scale = 1;
    this.time = 0;
    this.flashTimer = 0;
    this.winter = false;
    this.snowAcc = 0;
  }

  get count() { return this.soft.count + this.sparksPool.count + this.snowPool.count; }
  get snowCount() { return this.snowPool.count; }
  setScale(s) { this.scale = s; }
  clear() { this.soft.clear(); this.sparksPool.clear(); }

  // Winter weather: falling snow is turned on or off. Turning it off removes
  // every flake at once so no leftover snow remains.
  setSnow(on) {
    this.winter = !!on;
    if (!this.winter) { this.snowPool.clear(); this.snowAcc = 0; }
  }

  emitGrass(x, z, count, dirX = 0, dirZ = 0, power = 1) {
    const n = Math.max(1, Math.round(count * this.scale));
    const R = this.soft.rng;
    const palette = this.winter ? SNOW_KICK_COLORS : GRASS_COLORS;
    for (let i = 0; i < n; i++) {
      const c = palette[(R() * palette.length) | 0];
      const spread = 0.7 + power * 1.1;
      const speed = (1.2 + R() * 3.0) * (0.6 + power * 0.7);
      const vx = dirX * speed + (R() - 0.5) * spread * 2.0;
      const vz = dirZ * speed + (R() - 0.5) * spread * 2.0;
      this.soft.spawn({
        x: x + (R() - 0.5) * 0.35, y: 0.04 + R() * 0.08, z: z + (R() - 0.5) * 0.35,
        vx, vy: (1.4 + R() * 2.8) * (0.55 + power * 0.65), vz,
        r: c[0], g: c[1], b: c[2], w: 0.07 + R() * 0.1, h: 0.16 + R() * 0.18,
        a: 0.95, life: 0.55 + R() * 0.7, rot: R() * 6.28, rotVel: (R() - 0.5) * 14,
        stretch: 1, kind: 1, gravity: 10.5, drag: 0.55, flutter: 0, seed: R() * 6.28,
      });
    }
  }

  emitDust(x, y, z, count, dirX = 0, dirZ = 0, power = 1, color = [0.62, 0.57, 0.5]) {
    const n = Math.max(1, Math.round(count * this.scale));
    const R = this.soft.rng;
    for (let i = 0; i < n; i++) {
      const w = (0.32 + R() * 0.5) * (0.7 + power * 0.45);
      this.soft.spawn({
        x: x + (R() - 0.5) * 0.4, y: y + R() * 0.18, z: z + (R() - 0.5) * 0.4,
        vx: dirX * (0.5 + R() * 1.5) * power + (R() - 0.5) * 1.0,
        vy: 0.25 + R() * 0.7 * power, vz: dirZ * (0.5 + R() * 1.5) * power + (R() - 0.5) * 1.0,
        r: color[0], g: color[1], b: color[2], w, h: w * (0.8 + R() * 0.4),
        a: 0.16 + R() * 0.12, life: 0.55 + R() * 0.7, rot: R() * 6.28, rotVel: (R() - 0.5) * 1.4,
        stretch: 1, kind: 2, gravity: -0.2, drag: 1.5, flutter: 0, seed: R() * 6.28, sway: 0.35,
      });
    }
  }

  emitSparks(x, y, z, count, colors = [[1.0, 0.62, 0.22], [1.0, 0.85, 0.55]], power = 1) {
    const n = Math.max(1, Math.round(count * this.scale));
    const R = this.sparksPool.rng;
    for (let i = 0; i < n; i++) {
      const c = colors[(R() * colors.length) | 0];
      const a = R() * Math.PI * 2, sp = (1.6 + R() * 5.5) * power;
      this.sparksPool.spawn({
        x: x + (R() - 0.5) * 0.15, y: y + R() * 0.1, z: z + (R() - 0.5) * 0.15,
        vx: Math.cos(a) * sp, vy: 0.8 + R() * 3.4 * power, vz: Math.sin(a) * sp,
        r: c[0], g: c[1], b: c[2], w: 0.16 + R() * 0.2, h: 0.05 + R() * 0.06,
        a: 0.95, life: 0.22 + R() * 0.36, rot: Math.atan2(1, Math.cos(a)) * 0.4 + R() * 0.8,
        rotVel: (R() - 0.5) * 6, stretch: 2.4, kind: 3, gravity: 6.0, drag: 1.1, flutter: 0, seed: 0,
      });
    }
  }

  emitConfetti(x, y, z, count, power = 1, colorIndex = null) {
    const n = Math.max(1, Math.round(count * this.scale));
    const R = this.soft.rng;
    for (let i = 0; i < n; i++) {
      // 70% use the supplied colour family, the rest are mixed for sparkle
      const c = (colorIndex !== null && R() < 0.72)
        ? CONFETTI_COLORS[colorIndex[(R() * colorIndex.length) | 0]]
        : CONFETTI_COLORS[(R() * CONFETTI_COLORS.length) | 0];
      const a = R() * Math.PI * 2, sp = (0.8 + R() * 4.2) * power;
      this.soft.spawn({
        x: x + (R() - 0.5) * 1.3, y: y + R() * 0.8, z: z + (R() - 0.5) * 1.3,
        vx: Math.cos(a) * sp, vy: (3.6 + R() * 5.6) * (0.65 + power * 0.35), vz: Math.sin(a) * sp,
        r: c[0], g: c[1], b: c[2], w: 0.075 + R() * 0.07, h: 0.045 + R() * 0.05,
        a: 1.0, life: 3.2 + R() * 2.4, rot: R() * 6.28, rotVel: (R() - 0.5) * 12,
        stretch: 1, kind: 0, gravity: 3.3, drag: 1.15, flutter: 3.5 + R() * 5.5, seed: R() * 6.28,
      });
    }
  }

  emitCrowdSparkles(count, colors = [[1, 1, 1], [0.6, 0.85, 1], [1, 0.85, 0.5]]) {
    const n = Math.max(1, Math.round(count * this.scale));
    const R = this.sparksPool.rng;
    for (let i = 0; i < n; i++) {
      const c = colors[(R() * colors.length) | 0];
      const side = R() > 0.5 ? 1 : -1;
      this.sparksPool.spawn({
        x: (R() - 0.5) * 48, y: 3.2 + R() * 7.8, z: side * (16.5 + R() * 5.0),
        vx: (R() - 0.5) * 0.3, vy: 0.15 + R() * 0.6, vz: (R() - 0.5) * 0.3,
        r: c[0], g: c[1], b: c[2], w: 0.3 + R() * 0.45, h: 0.3 + R() * 0.45,
        a: 0.75, life: 0.28 + R() * 0.5, rot: 0, rotVel: 0, stretch: 1, kind: 4, gravity: 0.3, drag: 0.5, flutter: 0, seed: 0,
      });
    }
  }

  emitCameraFlash() {
    const R = this.sparksPool.rng;
    const side = R() > 0.5 ? 1 : -1;
    const c = [Math.random() > 0.35 ? 1.0 : 0.75, 0.95, 1.0];
    this.sparksPool.spawn({
      x: (R() - 0.5) * 46, y: 3.0 + R() * 7.2, z: side * (16.2 + R() * 5.0),
      vx: 0, vy: 0, vz: 0, r: c[0], g: c[1], b: c[2],
      w: 0.45 + R() * 0.35, h: 0.45 + R() * 0.35,
      a: 0.9, life: 0.16 + R() * 0.12, rot: 0, rotVel: 0, stretch: 1, kind: 4, gravity: 0, drag: 0, flutter: 0, seed: 0,
    });
  }

  _emitSnow(dt, focusX, focusZ) {
    const R = this.snowPool.rng;
    const rate = 78 * this.scale; // flakes per second
    this.snowAcc += rate * dt;
    const half = 27;
    let budget = Math.min(80, Math.floor(this.snowAcc));
    this.snowAcc -= budget;
    while (budget-- > 0) {
      if (!this.snowPool.spawn({
        x: focusX + (R() - 0.5) * half * 2, y: 8.5 + R() * 7.5, z: focusZ + (R() - 0.5) * half * 2,
        vx: -0.55 - R() * 0.7, vy: -(1.7 + R() * 1.7), vz: (R() - 0.5) * 0.5,
        r: 0.92 + R() * 0.08, g: 0.96 + R() * 0.04, b: 1.0,
        w: 0.07 + R() * 0.09, h: 0.07 + R() * 0.09,
        a: 0.72 + R() * 0.24, life: 16, rot: R() * 6.28, rotVel: (R() - 0.5) * 1.6,
        stretch: 1, kind: 6, gravity: 0.12, drag: 0.12, flutter: 0, seed: R() * 6.28, sway: 1.2 + R() * 1.5,
      })) break;
    }
  }

  // dt: simulation seconds. focus: world point under the camera, used to spawn snow around the view.
  update(dt, focus = null) {
    this.time += dt;
    this.soft.update(dt);
    this.sparksPool.update(dt);
    if (this.winter) {
      const fx = focus ? clamp(focus.x, -34, 34) : 0;
      const fz = focus ? clamp(focus.z, -26, 26) : 0;
      this._emitSnow(dt, fx, fz);
    }
    this.snowPool.update(dt);
    // idle crowd camera flashes keep the stands alive
    this.flashTimer -= dt;
    if (this.flashTimer <= 0) {
      this.flashTimer = 0.14 + this.rng() * 0.5;
      this.emitCameraFlash();
    }
  }
}
