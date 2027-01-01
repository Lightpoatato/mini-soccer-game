// Sky dome, procedural HDR environment (PMREM), lights and volumetric floodlights.
import * as THREE from 'three';
import { makeGlowTexture } from './textures.js';
import { FIELD } from '../game/constants.js';

export const SUN_VISUAL_DIR = new THREE.Vector3(0.58, 0.22, 0.76).normalize();
export const SUN_LIGHT_DIR = new THREE.Vector3(0.55, 0.52, 0.72).normalize();

// ------------------------------------------------------------------ sky shader
const SKY_VERT = /* glsl */`
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww; // keep sky at the far plane
  }
`;
const SKY_FRAG = /* glsl */`
  precision highp float;
  varying vec3 vDir;
  uniform vec3 uSunDir;
  uniform float uTime;
  uniform vec3 uZenith;
  uniform vec3 uMid;
  uniform vec3 uHorizon;
  uniform vec3 uBaseCol;
  uniform vec3 uSunCol;
  uniform float uGlow;
  uniform float uStars;

  float hash21(vec2 p) {
    p = fract(p * vec2(234.34, 435.345));
    p += dot(p, p + 34.23);
    return fract(p.x * p.y);
  }
  float vnoise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    float a = hash21(i), b = hash21(i + vec2(1.0, 0.0));
    float c = hash21(i + vec2(0.0, 1.0)), d = hash21(i + vec2(1.0, 1.0));
    return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
  }
  float fbm(vec2 p) {
    float s = 0.0, a = 0.5;
    for (int i = 0; i < 5; i++) { s += a * vnoise(p); p = p * 2.03 + vec2(13.1, 7.7); a *= 0.5; }
    return s;
  }
  void main() {
    vec3 d = normalize(vDir);
    vec3 sd = normalize(uSunDir);
    float h = d.y;
    float az = max(dot(normalize(vec3(d.x, 0.0001, d.z)), normalize(vec3(sd.x, 0.0001, sd.z))), 0.0);

    vec3 col = mix(uHorizon, uMid, smoothstep(0.0, 0.26, h));
    col = mix(col, uZenith, smoothstep(0.16, 0.8, h));

    // warm glow on the sun's side, cool haze on the other (theme controlled)
    float lowBand = exp(-max(h, 0.0) * 8.5);
    col += uSunCol * pow(az, 5.0) * lowBand * 0.62 * uGlow;
    col += uSunCol * vec3(0.95, 0.45, 0.25) * pow(az, 2.0) * lowBand * 0.22 * uGlow;
    col += vec3(0.12, 0.35, 0.65) * pow(1.0 - az, 2.5) * lowBand * 0.22;

    // sun disc and halo
    float sdv = max(dot(d, sd), 0.0);
    col += uSunCol * pow(sdv, 1400.0) * 34.0;
    col += uSunCol * pow(sdv, 36.0) * 0.95 * uGlow;
    col += uSunCol * pow(sdv, 6.0) * 0.20 * uGlow;

    // drifting cloud deck, warmed near the sun
    float cloud = 0.0;
    if (h > 0.005) {
      vec2 cuv = d.xz / (h + 0.16) * 1.05 + vec2(uTime * 0.004, 0.0);
      float n = fbm(cuv * 1.35 + vec2(3.2, 1.4));
      cloud = smoothstep(0.50, 0.78, n) * smoothstep(0.01, 0.18, h) * (1.0 - smoothstep(0.5, 0.95, h));
      vec3 ccol = mix(uMid * 0.9 + vec3(0.012), uHorizon * 1.05 + uSunCol * 0.16, pow(az, 2.2));
      ccol += uSunCol * pow(sdv, 10.0) * 1.3 * uGlow;
      ccol += uMid * 0.35 * smoothstep(0.5, 0.85, h);
      col = mix(col, ccol, cloud * 0.82);
    }

    // stars (sparse, twinkling) only high in the sky and away from clouds
    vec2 suv = vec2(atan(d.z, d.x) * 74.0, asin(clamp(d.y, -1.0, 1.0)) * 128.0);
    vec2 cell = floor(suv);
    float rnd = hash21(cell);
    float starCore = pow(max(0.0, 1.0 - length(fract(suv) - 0.5) * 2.3), 7.0);
    float tw = 0.65 + 0.35 * sin(uTime * 2.2 + rnd * 50.0);
    float star = step(0.975, rnd) * starCore * tw;
    col += vec3(0.72, 0.84, 1.0) * star * 2.4 * smoothstep(0.10, 0.42, h) * (1.0 - cloud) * uStars;

    // horizon base below the field
    col = mix(uBaseCol, col, smoothstep(-0.10, 0.0, h));
    gl_FragColor = vec4(col, 1.0);
  }
`;

export function createSky(scene) {
  const geo = new THREE.SphereGeometry(10, 48, 32);
  const mat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERT,
    fragmentShader: SKY_FRAG,
    uniforms: {
      uSunDir: { value: SUN_VISUAL_DIR.clone() },
      uTime: { value: 0 },
      uZenith: { value: new THREE.Vector3(0.010, 0.022, 0.072) },
      uMid: { value: new THREE.Vector3(0.030, 0.072, 0.175) },
      uHorizon: { value: new THREE.Vector3(0.19, 0.16, 0.27) },
      uBaseCol: { value: new THREE.Vector3(0.010, 0.016, 0.030) },
      uSunCol: { value: new THREE.Vector3(1.0, 0.55, 0.24) },
      uGlow: { value: 1.0 },
      uStars: { value: 1.0 },
    },
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;
  mesh.userData.noAO = true;
  mesh.userData.noReflection = false;
  mesh.layers.set(0);
  scene.add(mesh);
  return mesh;
}

// ------------------------------------------------------------------ HDR environment
function pureSkyColor(dx, dy, dz, out) {
  const h = dy;
  const sd = SUN_VISUAL_DIR;
  const az = Math.max(0, (dx * sd.x + dz * sd.z) / Math.hypot(dx, dz, 1e-6) / Math.hypot(sd.x, sd.z));
  const t = Math.min(1, Math.max(0, h / 0.8));
  const horizonMix = Math.min(1, Math.max(0, h / 0.26));
  const zMix = Math.min(1, Math.max(0, (h - 0.16) / 0.64));
  // horizon -> mid -> zenith
  let r = 0.19 + (0.03 - 0.19) * horizonMix;
  let g = 0.16 + (0.072 - 0.16) * horizonMix;
  let b = 0.27 + (0.175 - 0.27) * horizonMix;
  r += (0.010 - r) * zMix; g += (0.022 - g) * zMix; b += (0.072 - b) * zMix;
  const lowBand = Math.exp(-Math.max(0, h) * 8.5);
  r += 1.0 * Math.pow(az, 5) * lowBand * 1.15 + 0.12 * Math.pow(1 - az, 2.5) * lowBand * 0.22;
  g += 0.36 * Math.pow(az, 5) * lowBand * 1.15 + 0.35 * Math.pow(1 - az, 2.5) * lowBand * 0.22;
  b += 0.12 * Math.pow(az, 5) * lowBand * 1.15 + 0.65 * Math.pow(1 - az, 2.5) * lowBand * 0.22;
  const sdv = Math.max(0, dx * sd.x + dy * sd.y + dz * sd.z);
  const sun = Math.pow(sdv, 60) * 6 + Math.pow(sdv, 8) * 0.5;
  r += sun; g += sun * 0.48; b += sun * 0.22;
  if (dy < 0) {
    const k = Math.min(1, -dy / 0.08);
    r *= 1 - k * 0.85; g *= 1 - k * 0.85; b *= 1 - k * 0.85;
  }
  out[0] = r; out[1] = g; out[2] = b;
}

export function buildProceduralEnvironment(renderer, scene) {
  const W = 256, H = 128;
  const data = new Float32Array(W * H * 4);
  const col = [0, 0, 0];
  // Four cool floodlight banks in the HDR environment give crisp specular highlights.
  const banks = [
    [0.55, 0.55, 0.62], [0.55, 0.55, -0.62], [-0.55, 0.55, 0.62], [-0.55, 0.55, -0.62],
  ].map((v) => new THREE.Vector3(...v).normalize());
  for (let y = 0; y < H; y++) {
    const theta = (y / (H - 1) - 0.5) * Math.PI; // -pi/2 .. pi/2 (lat -90 at top row -> -pi/2)
    const lat = -theta;
    const cl = Math.cos(lat), sl = Math.sin(lat);
    for (let x = 0; x < W; x++) {
      const lon = (x / W) * Math.PI * 2 - Math.PI;
      const dx = cl * Math.cos(lon), dy = sl, dz = cl * Math.sin(lon);
      pureSkyColor(dx, dy, dz, col);
      for (const bk of banks) {
        const d = Math.max(0, dx * bk.x + dy * bk.y + dz * bk.z);
        const glow = Math.pow(d, 90) * 26 + Math.pow(d, 10) * 0.55;
        col[0] += glow * 0.82; col[1] += glow * 0.9; col[2] += glow * 1.0;
      }
      const i = (y * W + x) * 4;
      data[i] = Math.max(0, col[0]); data[i + 1] = Math.max(0, col[1]); data[i + 2] = Math.max(0, col[2]); data[i + 3] = 1;
    }
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.FloatType);
  tex.mapping = THREE.EquirectangularReflectionMapping;
  tex.colorSpace = THREE.LinearSRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.RepeatWrapping;
  tex.needsUpdate = true;

  const pmrem = new THREE.PMREMGenerator(renderer);
  pmrem.compileEquirectangularShader();
  const target = pmrem.fromEquirectangular(tex);
  scene.environment = target.texture;
  scene.environmentIntensity = 0.9;
  tex.dispose();
  pmrem.dispose();
  return target;
}

// ------------------------------------------------------------------ lights
export function createLights(scene, quality) {
  const sun = new THREE.DirectionalLight(0xffd6ad, 2.9);
  sun.position.copy(SUN_LIGHT_DIR).multiplyScalar(88);
  sun.target.position.set(0, 0, 0);
  sun.castShadow = true;
  sun.shadow.mapSize.set(quality.shadow, quality.shadow);
  sun.shadow.camera.left = -FIELD.HALF_X - 9;
  sun.shadow.camera.right = FIELD.HALF_X + 9;
  sun.shadow.camera.top = FIELD.HALF_Z + 7;
  sun.shadow.camera.bottom = -FIELD.HALF_Z - 7;
  sun.shadow.camera.near = 4;
  sun.shadow.camera.far = 180;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.035;
  sun.shadow.radius = 3.5;
  sun.shadow.blurSamples = 12;
  scene.add(sun, sun.target);

  const hemi = new THREE.HemisphereLight(0x7fa8ff, 0x153226, 0.78);
  scene.add(hemi);

  // cool bounce from opposite the sun
  const fill = new THREE.DirectionalLight(0x6ea6ff, 0.55);
  fill.position.set(-40, 24, -30);
  scene.add(fill);

  // two real spotlights from the camera-side floodlight corner(s)
  const spots = [];
  const mkSpot = (x, z, tx, tz, intensity = 900) => {
    const s = new THREE.SpotLight(0xdfeaff, intensity, 130, 0.72, 0.85, 1.5);
    s.position.set(x, 27.5, z);
    s.target.position.set(tx, 0.5, tz);
    scene.add(s, s.target);
    spots.push(s);
  };
  mkSpot(-27, -36, -9, -4, 1350);
  mkSpot(27, -36, 9, -4, 1350);

  return { sun, hemi, fill, spots };
}

function updateShadowQuality(lights, quality) {
  const sun = lights.sun;
  sun.shadow.mapSize.set(quality.shadow, quality.shadow);
  if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  sun.shadow.needsUpdate = true;
}

// ------------------------------------------------------------------ floodlights + god rays
function makeLampTexture() {
  const W = 192, H = 80;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#05070c'; ctx.fillRect(0, 0, W, H);
  const cols = 6, rows = 3;
  for (let r = 0; r < rows; r++) for (let j = 0; j < cols; j++) {
    const x = 8 + j * ((W - 16) / cols), y = 7 + r * ((H - 14) / rows);
    const w = (W - 16) / cols - 5, h = (H - 14) / rows - 5;
    const g = ctx.createRadialGradient(x + w / 2, y + h / 2, 1, x + w / 2, y + h / 2, w * 0.72);
    g.addColorStop(0, '#ffffff'); g.addColorStop(0.55, '#e8f2ff'); g.addColorStop(1, '#7fa8e8');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.roundRect(x, y, w, h, 3); ctx.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function cylinderBetween(a, b, radius, mat) {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = dir.length();
  const geo = new THREE.CylinderGeometry(radius, radius * 1.15, len, 8);
  const m = new THREE.Mesh(geo, mat);
  m.position.copy(a).addScaledVector(dir, 0.5);
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return m;
}

const BEAM_VERT = /* glsl */`
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  void main() {
    vUv = uv;
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vWorldPos = wp.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;
const BEAM_FRAG = /* glsl */`
  precision highp float;
  varying vec2 vUv;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  uniform vec3 uColor;
  uniform float uOpacity;
  uniform float uTime;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 45758.5); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  void main() {
    vec3 V = normalize(cameraPosition - vWorldPos);
    float facing = abs(dot(normalize(vWorldNormal), V));
    float edge = pow(facing, 1.7);
    float along = smoothstep(0.0, 0.16, vUv.y) * smoothstep(1.0, 0.62, vUv.y);
    float dust = 0.7 + 0.3 * noise(vec2(vUv.x * 9.0 + uTime * 0.05, vUv.y * 7.0 - uTime * 0.12));
    float rays = 0.72 + 0.28 * sin(vUv.x * 65.0 + sin(vUv.y * 9.0 + uTime * 0.11) * 2.0);
    float a = edge * along * dust * rays * uOpacity;
    gl_FragColor = vec4(uColor * a, a);
  }
`;

export function createFloodlights(scene, quality) {
  const group = new THREE.Group();
  scene.add(group);
  const glowTex = makeGlowTexture();
  const lampTex = makeLampTexture();
  const steel = new THREE.MeshStandardMaterial({ color: 0x1a2334, roughness: 0.55, metalness: 0.65, envMapIntensity: 0.8 });
  const housing = new THREE.MeshStandardMaterial({ color: 0x0e1420, roughness: 0.5, metalness: 0.55 });
  const lampMat = new THREE.MeshStandardMaterial({
    color: 0x02040a, emissive: 0xffffff, emissiveMap: lampTex, emissiveIntensity: 6.0, roughness: 0.35, metalness: 0.0,
  });
  const beamMat = (color) => new THREE.ShaderMaterial({
    vertexShader: BEAM_VERT, fragmentShader: BEAM_FRAG,
    uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: 0.26 }, uTime: { value: 0 } },
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
  });
  const focusX = FIELD.HALF_X * 0.44, focusZ = FIELD.HALF_Z * 0.34;
  const corners = [
    { sx: 1, sz: 1, focus: new THREE.Vector3(focusX, 0.7, -focusZ) },
    { sx: 1, sz: -1, focus: new THREE.Vector3(focusX, 0.7, focusZ) },
    { sx: -1, sz: 1, focus: new THREE.Vector3(-focusX, 0.7, -focusZ) },
    { sx: -1, sz: -1, focus: new THREE.Vector3(-focusX, 0.7, focusZ) },
  ];
  const beams = [];
  const masts = [];
  const mastH = 23.2;
  for (let i = 0; i < corners.length; i++) {
    const c = corners[i];
    const mastBase = new THREE.Vector3(c.sx * FIELD.MAST_X, 0, c.sz * FIELD.MAST_Z);
    const mastTop = new THREE.Vector3(c.sx * (FIELD.MAST_X - 0.35), mastH - 0.1, c.sz * (FIELD.MAST_Z - 0.55));
    const head = new THREE.Vector3(c.sx * (FIELD.MAST_X - 2.2), mastH - 0.25, c.sz * (FIELD.MAST_Z - 1.9));
    // mast + arm
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.34, mastH, 8), steel);
    mast.position.set(mastBase.x, mastH / 2, mastBase.z);
    mast.castShadow = false;
    group.add(mast);
    group.add(cylinderBetween(mastTop, head, 0.11, steel));
    // head panel, aimed at its focus point
    const panel = new THREE.Group();
    panel.position.copy(head);
    panel.lookAt(c.focus.clone().setY(2.0));
    const box = new THREE.Mesh(new THREE.BoxGeometry(5.8, 2.5, 0.3), housing);
    box.position.z = -0.16;
    panel.add(box);
    const lamps = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 2.15), lampMat);
    lamps.position.z = 0.02;
    panel.add(lamps);
    group.add(panel);
    // glow sprites
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({
      map: glowTex, color: 0xbfd8ff, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false, fog: false,
    }));
    sprite.scale.setScalar(11.5);
    sprite.position.copy(head).add(new THREE.Vector3(-c.sx * 0.5, 0, -c.sz * 0.5));
    sprite.userData.noAO = true;
    group.add(sprite);

    // Volumetric light shaft (god ray) from the lamp bank to the turf.
    const dir = new THREE.Vector3().subVectors(c.focus, head);
    const len = dir.length();
    dir.normalize();
    const coneGeo = new THREE.ConeGeometry(15.5, len, 36, 1, true);
    const mat = beamMat(0xb9d4ff);
    mat.uniforms.uOpacity.value = quality.name === 'low' ? 0.16 : 0.21;
    const cone = new THREE.Mesh(coneGeo, mat);
    cone.position.copy(head).addScaledVector(dir, len / 2);
    cone.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.clone().negate());
    cone.layers.set(2); // light shafts are skipped by reflection and AO passes
    cone.frustumCulled = false;
    cone.renderOrder = 6;
    cone.userData.noAO = true;
    cone.userData.noReflection = true;
    group.add(cone);
    beams.push(cone);
    masts.push(mast);
    // cool halo on the turf where the beam lands
    const pool = new THREE.Mesh(
      new THREE.CircleGeometry(15.0, 32),
      new THREE.MeshBasicMaterial({ map: glowTex, color: 0x8fb6ee, transparent: true, opacity: 0.085, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }),
    );
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(c.focus.x, 0.025, c.focus.z);
    pool.layers.set(2);
    pool.userData.noAO = true;
    pool.renderOrder = 2;
    group.add(pool);
  }

  const update = (time) => {
    for (const b of beams) b.material.uniforms.uTime.value = time;
  };
  return { group, beams, masts, update, glowTex, lampTex };
}

export function applyEnvironmentQuality(lights, quality) {
  updateShadowQuality(lights, quality);
}

// ------------------------------------------------------------------ match themes
export const THEME_PRESETS = {
  night: {
    sky: { zenith: [0.010, 0.022, 0.072], mid: [0.030, 0.072, 0.175], horizon: [0.19, 0.16, 0.27], base: [0.010, 0.016, 0.030], sun: [1.0, 0.55, 0.24], glow: 1.0, stars: 1.0 },
    fog: 0x0f1a32, env: 0.9,
    sunColor: 0xffd6ad, sunInt: 2.9, hemiSky: 0x7fa8ff, hemiGround: 0x153226, hemiInt: 0.78,
    fillColor: 0x6ea6ff, fillInt: 0.55, spotInt: 1350,
    beamColor: 0xb9d4ff, beam: 0.26, beamLow: 0.19,
  },
  dusk: {
    sky: { zenith: [0.07, 0.04, 0.20], mid: [0.34, 0.11, 0.30], horizon: [0.95, 0.46, 0.24], base: [0.06, 0.03, 0.08], sun: [1.0, 0.62, 0.32], glow: 1.25, stars: 0.35 },
    fog: 0x3b1f32, env: 0.78,
    sunColor: 0xffb37a, sunInt: 3.0, hemiSky: 0xffc2d6, hemiGround: 0x2a1a33, hemiInt: 0.72,
    fillColor: 0x9a7bff, fillInt: 0.4, spotInt: 900,
    beamColor: 0xffe3c4, beam: 0.12, beamLow: 0.09,
  },
  day: {
    sky: { zenith: [0.07, 0.32, 0.72], mid: [0.26, 0.58, 0.90], horizon: [0.72, 0.87, 0.97], base: [0.42, 0.60, 0.74], sun: [1.0, 0.96, 0.82], glow: 0.3, stars: 0.0 },
    fog: 0x9fc9e8, env: 1.0,
    sunColor: 0xfff2dd, sunInt: 3.3, hemiSky: 0xdff2ff, hemiGround: 0x2d6b3a, hemiInt: 0.95,
    fillColor: 0xa9c8ff, fillInt: 0.35, spotInt: 380,
    beamColor: 0xffffff, beam: 0.0, beamLow: 0.0,
  },
};

export function applyThemeToScene(name, { scene, sky, lights, floodlights, qualityName = 'medium' }) {
  const t = THEME_PRESETS[name] || THEME_PRESETS.night;
  const u = sky?.material?.uniforms;
  if (u) {
    u.uZenith.value.set(...t.sky.zenith);
    u.uMid.value.set(...t.sky.mid);
    u.uHorizon.value.set(...t.sky.horizon);
    u.uBaseCol.value.set(...t.sky.base);
    u.uSunCol.value.set(...t.sky.sun);
    u.uGlow.value = t.sky.glow;
    u.uStars.value = t.sky.stars;
  }
  if (scene?.fog) scene.fog.color.setHex(t.fog);
  if (scene && 'environmentIntensity' in scene) scene.environmentIntensity = t.env;
  if (lights) {
    lights.sun.color.setHex(t.sunColor); lights.sun.intensity = t.sunInt;
    lights.hemi.color.setHex(t.hemiSky); lights.hemi.groundColor.setHex(t.hemiGround); lights.hemi.intensity = t.hemiInt;
    lights.fill.color.setHex(t.fillColor); lights.fill.intensity = t.fillInt;
    for (const s of lights.spots || []) s.intensity = t.spotInt;
  }
  if (floodlights) {
    const op = qualityName === 'low' ? t.beamLow : t.beam;
    for (const b of floodlights.beams || []) {
      b.material.uniforms.uColor.value.setHex(t.beamColor);
      b.material.uniforms.uOpacity.value = op;
    }
    for (const m of floodlights.masts || []) m.visible = true;
  }
  return t;
}
