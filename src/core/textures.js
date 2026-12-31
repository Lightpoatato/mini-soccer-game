// Procedural texture factory. Every image used by the scene is drawn here from
// noise and canvas operations: no external image files are loaded.
import * as THREE from 'three';
import { FIELD } from '../game/constants.js';

// ---------------------------------------------------------------- utilities
export function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const smoothstep = (a, b, x) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};

function ihash(ix, iy, seed = 0) {
  let n = Math.imul(ix | 0, 374761393) ^ Math.imul(iy | 0, 668265263) ^ Math.imul(seed | 0, 1442695041);
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967295;
}

export function vnoise(x, y, seed = 0) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = ihash(ix, iy, seed), b = ihash(ix + 1, iy, seed);
  const c = ihash(ix, iy + 1, seed), d = ihash(ix + 1, iy + 1, seed);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uy);
}

export function fbm(x, y, oct = 4, seed = 0) {
  let amp = 0.5, f = 1, sum = 0, norm = 0;
  for (let i = 0; i < oct; i++) {
    sum += amp * vnoise(x * f, y * f, seed + i * 17);
    norm += amp; amp *= 0.5; f *= 2.03;
  }
  return sum / norm;
}

// periodic noise for wrapping canvas regions
function pnoise(x, y, period, seed = 0) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const wrap = (v) => ((v % period) + period) % period;
  const a = ihash(wrap(ix), wrap(iy), seed), b = ihash(wrap(ix + 1), wrap(iy), seed);
  const c = ihash(wrap(ix), wrap(iy + 1), seed), d = ihash(wrap(ix + 1), wrap(iy + 1), seed);
  return lerp(lerp(a, b, ux), lerp(c, d, ux), uy);
}

function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}

function canvasTexture(canvas, { srgb = true, repeat = false, aniso = 4 } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

function rgb(r, g, b, a = 1) {
  return `rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${a})`;
}

function buildNormalFromHeights(heights, w, h, strength, wrap = false) {
  const cv = makeCanvas(w, h);
  const ctx = cv.getContext('2d');
  const img = ctx.createImageData(w, h);
  const d = img.data;
  const at = (x, y) => {
    if (wrap) { x = ((x % w) + w) % w; y = Math.max(0, Math.min(h - 1, y)); }
    else { x = Math.max(0, Math.min(w - 1, x)); y = Math.max(0, Math.min(h - 1, y)); }
    return heights[y * w + x];
  };
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const dx = (at(x + 1, y) - at(x - 1, y)) * strength;
      const dy = (at(x, y + 1) - at(x, y - 1)) * strength;
      // tangent space normal (OpenGL +Y up). Canvas y grows downward, so flip dy.
      let nx = -dx, ny = dy, nz = 1;
      const inv = 1 / Math.hypot(nx, ny, nz);
      nx *= inv; ny *= inv; nz *= inv;
      const i = (y * w + x) * 4;
      d[i] = (nx * 0.5 + 0.5) * 255;
      d[i + 1] = (ny * 0.5 + 0.5) * 255;
      d[i + 2] = (nz * 0.5 + 0.5) * 255;
      d[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  return cv;
}

// ---------------------------------------------------------------- pitch
export function makePitchTextures(maxAniso = 8, snow = false) {
  // Match the grass mesh aspect (115 m x 74.4 m) so markings keep true proportions.
  const W = 2048, H = Math.round(2048 * (FIELD.GRASS_HALF_Z * 2) / (FIELD.GRASS_HALF_X * 2));
  const rng = mulberry32(1337);
  const cv = makeCanvas(W, H);
  const ctx = cv.getContext('2d');
  const halfX = FIELD.GRASS_HALF_X, halfZ = FIELD.GRASS_HALF_Z;
  const px = (x) => ((x + halfX) / (halfX * 2)) * W;
  const py = (z) => ((z + halfZ) / (halfZ * 2)) * H;
  const sx = W / (halfX * 2), sy = H / (halfZ * 2);
  const mx = (m) => m * sx;

  // mowing stripes: alternating bands 5m wide, with subtle cross shimmer
  const bands = 14;
  const bw = W / bands;
  for (let i = 0; i < bands; i++) {
    const g = ctx.createLinearGradient(i * bw, 0, (i + 1) * bw, 0);
    if (i % 2 === 0) {
      g.addColorStop(0, '#1a5c25'); g.addColorStop(0.5, '#22722e'); g.addColorStop(1, '#1b5f27');
    } else {
      g.addColorStop(0, '#2c8438'); g.addColorStop(0.5, '#379442'); g.addColorStop(1, '#2b8136');
    }
    ctx.fillStyle = g;
    ctx.fillRect(i * bw, 0, bw + 1, H);
  }

  // large scale colour mottling (procedural noise canvas stretched over pitch)
  const nw = 200, nh = 122;
  const nc = makeCanvas(nw, nh), nctx = nc.getContext('2d');
  const nimg = nctx.createImageData(nw, nh);
  for (let y = 0; y < nh; y++) {
    for (let x = 0; x < nw; x++) {
      const n = fbm(x * 0.06, y * 0.06, 5, 11);
      const n2 = fbm(x * 0.16, y * 0.16, 3, 41);
      const i = (y * nw + x) * 4;
      const v = n * 0.7 + n2 * 0.3;
      nimg.data[i] = 10 + v * 54;
      nimg.data[i + 1] = 40 + v * 92;
      nimg.data[i + 2] = 14 + v * 30;
      nimg.data[i + 3] = 78;
    }
  }
  nctx.putImageData(nimg, 0, 0);
  ctx.save();
  ctx.globalAlpha = 0.55;
  ctx.globalCompositeOperation = 'overlay';
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(nc, 0, 0, W, H);
  ctx.restore();

  // worn / muddy zones: centre and in front of both goals
  const wear = (wx, wz, rx, rz, alpha = 0.32, col = '36,30,14') => {
    ctx.save();
    ctx.translate(px(wx), py(wz));
    ctx.scale(rx * sx, rz * sy);
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    g.addColorStop(0, `rgba(${col},${alpha})`);
    g.addColorStop(0.55, `rgba(${col},${alpha * 0.55})`);
    g.addColorStop(1, `rgba(${col},0)`);
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill();
    ctx.restore();
  };
  wear(0, 0, 11.5, 11.5, 0.2);
  wear(FIELD.HALF_X - 3.8, 0, 5.6, 9.0, 0.42);
  wear(-(FIELD.HALF_X - 3.8), 0, 5.6, 9.0, 0.42);
  wear(FIELD.HALF_X - FIELD.PENALTY_SPOT, 0, 3.6, 3.6, 0.22);
  wear(-(FIELD.HALF_X - FIELD.PENALTY_SPOT), 0, 3.6, 3.6, 0.22);

  // grass blades / fibres
  const palette = ['#4aa049', '#3e9140', '#69ad4c', '#18541f', '#236a2a', '#8fb64f', '#2c7b34'];
  ctx.save();
  for (let i = 0; i < 23000; i++) {
    const x = rng() * W, y = rng() * H;
    const len = 3 + rng() * 9;
    const ang = -Math.PI / 2 + (rng() - 0.5) * 0.9;
    ctx.strokeStyle = palette[(rng() * palette.length) | 0];
    ctx.globalAlpha = 0.1 + rng() * 0.3;
    ctx.lineWidth = 0.8 + rng() * 1.3;
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(ang) * len, y + Math.sin(ang) * len); ctx.stroke();
  }
  ctx.restore();

  // snow cover: thick white-blue blanket with drifts, packed areas and sparkle
  if (snow) {
    ctx.save();
    const sg = ctx.createLinearGradient(0, 0, W, H);
    sg.addColorStop(0, '#b4c7dc'); sg.addColorStop(0.45, '#d2e0f0'); sg.addColorStop(1, '#acc0d6');
    ctx.fillStyle = sg; ctx.fillRect(0, 0, W, H);
    const sw = 240, sh = 146;
    const sc = makeCanvas(sw, sh), sctx2 = sc.getContext('2d');
    const simg = sctx2.createImageData(sw, sh);
    for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) {
      const n = fbm(x * 0.055, y * 0.055, 5, 211);
      const n2 = fbm(x * 0.17, y * 0.17, 3, 37);
      const v = n * 0.72 + n2 * 0.28;
      const i = (y * sw + x) * 4;
      const shade = 205 - (1 - v) * 50;
      simg.data[i] = shade - 12; simg.data[i + 1] = shade - 4; simg.data[i + 2] = shade + 12;
      simg.data[i + 3] = 255;
    }
    sctx2.putImageData(simg, 0, 0);
    ctx.globalAlpha = 0.72; ctx.drawImage(sc, 0, 0, W, H); ctx.globalAlpha = 1;
    // packed, trodden snow in front of both goals and around the centre spot
    const packed = (wx, wz, rx, rz, alpha = 0.34) => {
      ctx.save(); ctx.translate(px(wx), py(wz)); ctx.scale(rx * sx, rz * sy);
      const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
      g.addColorStop(0, `rgba(140,166,198,${alpha})`);
      g.addColorStop(0.6, `rgba(150,176,206,${alpha * 0.5})`);
      g.addColorStop(1, 'rgba(160,184,212,0)');
      ctx.fillStyle = g; ctx.beginPath(); ctx.arc(0, 0, 1, 0, Math.PI * 2); ctx.fill(); ctx.restore();
    };
    packed(0, 0, 12, 11, 0.4);
    packed(FIELD.HALF_X - 4, 0, 6, 9, 0.42);
    packed(-(FIELD.HALF_X - 4), 0, 6, 9, 0.42);
    // sparkling ice grains
    for (let i = 0; i < 5200; i++) {
      const x = rng() * W, y = rng() * H, r = 0.8 + rng() * 1.8;
      ctx.fillStyle = rng() > 0.55 ? 'rgba(240,248,255,0.55)' : 'rgba(120,150,186,0.3)';
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
    }
    ctx.restore();
  }

  // subtle painted centre emblem (star + orbit) under the markings
  ctx.save();
  ctx.translate(px(0), py(0));
  ctx.globalAlpha = 0.13;
  ctx.strokeStyle = snow ? '#2f6fb0' : '#f2fff8'; ctx.fillStyle = snow ? '#2f6fb0' : '#f2fff8';
  ctx.lineWidth = mx(0.35);
  ctx.beginPath(); ctx.arc(0, 0, mx(5.8), 0, Math.PI * 2); ctx.stroke();
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 === 0 ? mx(4.4) : mx(1.8);
    const a = -Math.PI / 2 + i * Math.PI / 5;
    if (i === 0) ctx.moveTo(Math.cos(a) * r, Math.sin(a) * r); else ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  ctx.closePath(); ctx.fill();
  ctx.restore();

  // ---- pitch markings ----
  const lw = mx(0.12);
  const line = (x1, z1, x2, z2, w = 0.12) => {
    ctx.lineWidth = mx(w); ctx.beginPath(); ctx.moveTo(px(x1), py(z1)); ctx.lineTo(px(x2), py(z2)); ctx.stroke();
  };
  const rect = (x1, z1, x2, z2, w = 0.12) => {
    ctx.lineWidth = mx(w); ctx.beginPath();
    ctx.moveTo(px(x1), py(z1)); ctx.lineTo(px(x2), py(z1)); ctx.lineTo(px(x2), py(z2));
    ctx.lineTo(px(x1), py(z2)); ctx.closePath(); ctx.stroke();
  };
  const circle = (cx, cz, r, w = 0.12, a0 = 0, a1 = Math.PI * 2) => {
    ctx.lineWidth = mx(w); ctx.beginPath();
    ctx.ellipse(px(cx), py(cz), r * sx, r * sy, 0, a0, a1); ctx.stroke();
  };
  const paint = snow ? 'rgba(34,86,146,0.9)' : 'rgba(247,249,245,0.95)';
  ctx.strokeStyle = paint;
  ctx.fillStyle = paint;
  ctx.lineJoin = 'miter';
  const HX = FIELD.HALF_X, HZ = FIELD.HALF_Z;
  // outer boundary (inset so paint sits inside the line)
  rect(-HX, -HZ, HX, HZ, 0.14);
  // halfway line
  line(0, -HZ, 0, HZ, 0.12);
  // centre circle + spot (9.15 m radius)
  circle(0, 0, FIELD.CENTRE_R, 0.12);
  ctx.beginPath(); ctx.ellipse(px(0), py(0), mx(0.24), mx(0.24) * (sy / sx), 0, 0, Math.PI * 2); ctx.fill();
  // full-size penalty areas, goal areas, penalty spots and arcs at both ends
  const boxFront = HX - FIELD.PENALTY_DEPTH;
  const arcHalf = Math.acos((HX - FIELD.PENALTY_DEPTH - (HX - FIELD.PENALTY_SPOT)) / FIELD.CENTRE_R);
  for (const s of [-1, 1]) {
    rect(s * boxFront, -FIELD.PENALTY_HALF_Z, s * HX, FIELD.PENALTY_HALF_Z, 0.12);
    rect(s * (HX - FIELD.GOAL_AREA_DEPTH), -FIELD.GOAL_AREA_HALF_Z, s * HX, FIELD.GOAL_AREA_HALF_Z, 0.12);
    const spotX = s * (HX - FIELD.PENALTY_SPOT);
    ctx.beginPath();
    ctx.ellipse(px(spotX), py(0), mx(0.22), mx(0.22) * (sy / sx), 0, 0, Math.PI * 2);
    ctx.fill();
    // penalty arc: the part of the 9.15 m circle outside the penalty area
    const arc0 = s > 0 ? Math.PI - arcHalf : -arcHalf;
    const arc1 = s > 0 ? Math.PI + arcHalf : arcHalf;
    ctx.beginPath();
    ctx.ellipse(px(spotX), py(0), FIELD.CENTRE_R * sx, FIELD.CENTRE_R * sy, 0, arc0, arc1);
    ctx.stroke();
  }
  // corner arcs (1 m)
  const cr = FIELD.CORNER_R;
  for (const sxg of [-1, 1]) for (const szg of [-1, 1]) {
    const start = sxg > 0 ? Math.PI : (szg > 0 ? Math.PI * 1.5 : 0);
    const end = sxg > 0 ? start + szg * Math.PI * 0.5 : start + Math.PI * 0.5;
    ctx.beginPath();
    ctx.ellipse(px(sxg * HX), py(szg * HZ), cr * sx, cr * sy, 0, start, end);
    ctx.stroke();
  }
  // a few grass strokes over the paint so the lines look dyed into the turf
  ctx.save();
  for (let i = 0; i < 2600; i++) {
    const x = rng() * W, y = rng() * H;
    ctx.strokeStyle = snow
      ? (rng() > 0.5 ? 'rgba(255,255,255,0.4)' : 'rgba(140,172,208,0.25)')
      : (rng() > 0.5 ? 'rgba(38,118,48,0.35)' : 'rgba(70,150,72,0.28)');
    ctx.lineWidth = 1 + rng();
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + (rng() - 0.5) * 5, y - 3 - rng() * 6); ctx.stroke();
  }
  ctx.restore();

  // slightly blur the whole canvas through a scaled copy to soften aliasing
  const soft = makeCanvas(W, H), sctx = soft.getContext('2d');
  sctx.filter = 'blur(0.45px)';
  sctx.drawImage(cv, 0, 0);
  const albedo = canvasTexture(soft, { srgb: true, aniso: maxAniso });

  // ---- matching normal + roughness maps ----
  const W2 = 1024, H2 = Math.round(1024 * H / W);
  const low = makeCanvas(W2, H2), lctx = low.getContext('2d');
  lctx.drawImage(soft, 0, 0, W2, H2);
  const lumData = lctx.getImageData(0, 0, W2, H2).data;

  const wetCv = makeCanvas(W2, H2), wctx = wetCv.getContext('2d');
  const wimg = wctx.createImageData(W2, H2);
  const heights = new Float32Array(W2 * H2);
  const rough = new Uint8Array(W2 * H2);
  for (let y = 0; y < H2; y++) {
    for (let x = 0; x < W2; x++) {
      const idx = y * W2 + x;
      const lum = (lumData[idx * 4] * 0.3 + lumData[idx * 4 + 1] * 0.59 + lumData[idx * 4 + 2] * 0.11) / 255;
      const u = x / W2, v = y / H2;
      const n1 = fbm(u * 3.1 + 2.0, v * 1.9 + 5.0, 4, 73);     // puddle placement
      const n2 = fbm(u * 6.0, v * 3.8, 3, 97);
      const wetField = n1 * 0.8 + n2 * 0.2;
      const wet = snow ? 0 : smoothstep(0.55, 0.68, wetField) * 0.92;
      // fine height: fibre noise + albedo brightness (paint sits a hair low, wet turf flattens)
      const fibre = fbm(u * 130, v * 80, 3, 21) * 0.5 + fbm(u * 55 + 9, v * 34, 2, 53) * 0.5;
      heights[idx] = (lum * 0.45 + fibre * 0.55) * (1 - wet * 0.55) + (lum > 0.8 ? 0.06 : 0);
      const r = snow
        ? 0.88 + (fibre - 0.5) * 0.1
        : lerp(0.76 + (1 - lum) * 0.08 + (fibre - 0.5) * 0.08, 0.06 + (1 - n2) * 0.07, wet);
      rough[idx] = Math.round(clamp(r) * 255);
      const i = idx * 4;
      wimg.data[i] = 4; wimg.data[i + 1] = 18; wimg.data[i + 2] = 16;
      wimg.data[i + 3] = Math.round(wet * 96);
    }
  }
  wctx.putImageData(wimg, 0, 0);
  const roughCv = makeCanvas(W2, H2), rctx = roughCv.getContext('2d');
  const rimg = rctx.createImageData(W2, H2);
  for (let i = 0; i < W2 * H2; i++) {
    rimg.data[i * 4] = rough[i]; rimg.data[i * 4 + 1] = rough[i]; rimg.data[i * 4 + 2] = rough[i]; rimg.data[i * 4 + 3] = 255;
  }
  rctx.putImageData(rimg, 0, 0);
  const normalCv = buildNormalFromHeights(heights, W2, H2, 3.1, false);

  // darken wet patches in the albedo (snow stays bright and dry)
  if (!snow) sctx.drawImage(wetCv, 0, 0, W, H);
  albedo.needsUpdate = true;

  const normalMap = canvasTexture(normalCv, { srgb: false, aniso: maxAniso });
  const roughnessMap = canvasTexture(roughCv, { srgb: false, aniso: maxAniso });
  return { albedo, normalMap, roughnessMap, wetCanvas: wetCv };
}

// ---------------------------------------------------------------- ball
export function makeBallTextures(maxAniso = 8) {
  const W = 512, H = 256;
  const seeds = [];
  const N = 34;
  for (let i = 0; i < N; i++) {
    const y = 1 - (i + 0.5) * (2 / N);
    const r = Math.sqrt(Math.max(0, 1 - y * y));
    const th = i * Math.PI * (3 - Math.sqrt(5));
    seeds.push([Math.cos(th) * r, y, Math.sin(th) * r]);
  }
  // give the poles a seed so panels cap the ball cleanly
  seeds.push([0, 1, 0], [0, -1, 0]);
  const heights = new Float32Array(W * H);
  const cv = makeCanvas(W, H), ctx = cv.getContext('2d');
  const img = ctx.createImageData(W, H);
  const roughCv = makeCanvas(W, H), rctx = roughCv.getContext('2d');
  const rimg = rctx.createImageData(W, H);

  for (let y = 0; y < H; y++) {
    const v = (y + 0.5) / H;
    const lat = (0.5 - v) * Math.PI;
    const cl = Math.cos(lat), sl = Math.sin(lat);
    for (let x = 0; x < W; x++) {
      const u = (x + 0.5) / W;
      const lon = u * Math.PI * 2;
      const px = cl * Math.cos(lon), py = sl, pz = cl * Math.sin(lon);
      let best = -9, second = -9, bi = 0;
      for (let s = 0; s < seeds.length; s++) {
        const d = px * seeds[s][0] + py * seeds[s][1] + pz * seeds[s][2];
        if (d > best) { second = best; best = d; bi = s; } else if (d > second) { second = d; }
      }
      const ang1 = Math.acos(clamp(best, -1, 1));
      const ang2 = Math.acos(clamp(second, -1, 1));
      const seamDist = ang2 - ang1;
      const seam = 1 - smoothstep(0.03, 0.085, seamDist); // 1 at seam, 0 in panel
      const bulge = smoothstep(0.0, 0.55, ang1);
      const grain = fbm(u * 14, v * 7, 3, 5) * 0.08 + 0.96;

      // colour layout: classic white panels with teal / navy / flare orange accents
      let col = [244, 241, 232];
      const kind = bi % 10;
      if (kind === 1 || kind === 6) col = [16, 38, 72];
      else if (kind === 3 || kind === 8) col = [10, 186, 168];
      else if (kind === 5) col = [255, 106, 58];
      else if (kind === 9) col = [255, 190, 92];
      let r = col[0] * grain, g = col[1] * grain, b = col[2] * grain;
      // panel centre highlight, edge shading
      const hl = 0.88 + 0.16 * (1 - bulge);
      r *= hl; g *= hl; b *= hl;
      // seams: deep navy stitched groove
      r = lerp(r, 9, seam * 0.93); g = lerp(g, 18, seam * 0.93); b = lerp(b, 36, seam * 0.93);
      // thin accent stitching next to seams on white panels
      const stitch = (1 - smoothstep(0.085, 0.13, seamDist)) * (1 - seam) * 0.25;
      g += stitch * 40; b += stitch * 55;
      const i = (y * W + x) * 4;
      img.data[i] = clamp(r, 0, 255); img.data[i + 1] = clamp(g, 0, 255); img.data[i + 2] = clamp(b, 0, 255); img.data[i + 3] = 255;

      const height = 1 - seam * 0.85 - bulge * 0.22 + fbm(u * 90, v * 45, 2, 5) * 0.07;
      heights[y * W + x] = height;
      let ro = 0.32 + (grain - 0.9) * 0.45;
      if (kind !== 0) ro += 0.08;
      ro = lerp(ro, 0.72, seam);
      const rv = clamp(ro) * 255;
      rimg.data[i] = rv; rimg.data[i + 1] = rv; rimg.data[i + 2] = rv; rimg.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  rctx.putImageData(rimg, 0, 0);
  const normalCv = buildNormalFromHeights(heights, W, H, 1.7, true);
  return {
    map: canvasTexture(cv, { srgb: true, repeat: true, aniso: maxAniso }),
    normalMap: canvasTexture(normalCv, { srgb: false, repeat: true, aniso: maxAniso }),
    roughnessMap: canvasTexture(roughCv, { srgb: false, repeat: true, aniso: maxAniso }),
  };
}

// ---------------------------------------------------------------- crowd
export function makeCrowdTextures(maxAniso = 4) {
  const W = 512, H = 512;
  const rng = mulberry32(4242);
  const cv = makeCanvas(W, H), ctx = cv.getContext('2d');
  ctx.fillStyle = '#0a1120'; ctx.fillRect(0, 0, W, H);
  // concrete terraces behind the crowd
  for (let y = 0; y < H; y += 16) {
    ctx.fillStyle = y % 32 === 0 ? 'rgba(30,42,66,0.85)' : 'rgba(16,24,42,0.85)';
    ctx.fillRect(0, y, W, 9);
  }
  const shirts = ['#13d9c2', '#0f7c8a', '#ff4d63', '#ffd166', '#f1f3f7', '#3557a8', '#8f5cff', '#ff8a3d', '#19233a', '#e8e2d2', '#2a9d8f'];
  const skins = ['#f2c8a0', '#dca57a', '#b77a52', '#8a5738', '#5e3a25', '#f7d7b5', '#c68d63'];
  const rows = 12, cols = 26;
  for (let r = 0; r < rows; r++) {
    const y = 16 + r * 41;
    for (let c = 0; c < cols; c++) {
      const x = 10 + c * 19.6 + (r % 2) * 9 + (rng() - 0.5) * 5;
      const yy = y + (rng() - 0.5) * 5;
      const shirt = shirts[(rng() * shirts.length) | 0];
      const skin = skins[(rng() * skins.length) | 0];
      const lean = (rng() - 0.5) * 4;
      // body
      ctx.fillStyle = shirt; ctx.globalAlpha = 0.85 + rng() * 0.15;
      ctx.beginPath(); ctx.roundRect(x - 7 + lean, yy + 4, 14, 22, 5); ctx.fill();
      // arms (some raised)
      ctx.strokeStyle = rng() > 0.82 ? skin : shirt; ctx.lineWidth = 3.5; ctx.lineCap = 'round';
      const raised = rng() > 0.82;
      ctx.beginPath();
      if (raised) { ctx.moveTo(x - 6 + lean, yy + 9); ctx.lineTo(x - 11, yy - 6); ctx.moveTo(x + 6 + lean, yy + 9); ctx.lineTo(x + 11, yy - 6); }
      else { ctx.moveTo(x - 6 + lean, yy + 9); ctx.lineTo(x - 9, yy + 23); ctx.moveTo(x + 6 + lean, yy + 9); ctx.lineTo(x + 9, yy + 23); }
      ctx.stroke();
      // head
      ctx.fillStyle = skin;
      ctx.beginPath(); ctx.arc(x + lean, yy - 1, 6.3, 0, Math.PI * 2); ctx.fill();
      // hair / cap
      ctx.fillStyle = rng() > 0.5 ? '#1a1410' : shirts[(rng() * shirts.length) | 0];
      ctx.beginPath(); ctx.arc(x + lean, yy - 3, 6.2, Math.PI, Math.PI * 2); ctx.fill();
    }
  }
  ctx.globalAlpha = 1;
  // atmospheric shading: darker at back and gaps
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(4,8,18,0.55)'); g.addColorStop(0.35, 'rgba(4,8,18,0.1)'); g.addColorStop(1, 'rgba(4,8,18,0.25)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // speckle noise
  for (let i = 0; i < 3800; i++) {
    ctx.fillStyle = rng() > 0.5 ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.12)';
    ctx.fillRect(rng() * W, rng() * H, 1 + rng() * 2, 1 + rng() * 2);
  }
  const albedo = canvasTexture(cv, { srgb: true, repeat: true, aniso: maxAniso });

  // normal + roughness from a downsampled luminance + noise
  const N = 256;
  const low = makeCanvas(N, N), lctx = low.getContext('2d');
  lctx.drawImage(cv, 0, 0, N, N);
  const d = lctx.getImageData(0, 0, N, N).data;
  const heights = new Float32Array(N * N);
  const roughCv = makeCanvas(N, N), rctx = roughCv.getContext('2d');
  const rimg = rctx.createImageData(N, N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    const lum = (d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11) / 255;
    heights[i] = lum * 0.6 + fbm(x * 0.12, y * 0.12, 3, 12) * 0.4;
    const r = Math.round((0.74 + fbm(x * 0.2, y * 0.2, 2, 33) * 0.2) * 255);
    rimg.data[i * 4] = r; rimg.data[i * 4 + 1] = r; rimg.data[i * 4 + 2] = r; rimg.data[i * 4 + 3] = 255;
  }
  rctx.putImageData(rimg, 0, 0);
  const normalCv = buildNormalFromHeights(heights, N, N, 2.8, true);
  return {
    albedo,
    normalMap: canvasTexture(normalCv, { srgb: false, repeat: true, aniso: 2 }),
    roughnessMap: canvasTexture(roughCv, { srgb: false, repeat: true, aniso: 2 }),
  };
}

// ---------------------------------------------------------------- ads / signage
export function makeAdTexture(winter = false) {
  const W = 1536, H = 96;
  const cv = makeCanvas(W, H), ctx = cv.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, W, 0);
  g.addColorStop(0, winter ? '#0c1c34' : '#071224'); g.addColorStop(0.5, winter ? '#16365a' : '#0b1f38'); g.addColorStop(1, winter ? '#0c1c34' : '#071224');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  const panels = winter ? [
    { t: 'FLARE FC', c: '#a9ecff', bg: 'rgba(12,60,92,0.9)' },
    { t: 'WINTER CUP', c: '#ffffff', bg: 'rgba(36,92,150,0.9)' },
    { t: 'VOLT ENERGY', c: '#ffd166', bg: 'rgba(44,32,8,0.9)' },
    { t: 'FROST • 11V11', c: '#bfe9ff', bg: 'rgba(10,40,74,0.9)' },
  ] : [
    { t: 'FLARE FC', c: '#1ff0d6', bg: 'rgba(10,58,66,0.9)' },
    { t: 'NIGHT LEAGUE', c: '#ffffff', bg: 'rgba(120,20,44,0.9)' },
    { t: 'VOLT ENERGY', c: '#ffd166', bg: 'rgba(44,32,8,0.9)' },
    { t: 'KICK IT • 11V11', c: '#ff8a4c', bg: 'rgba(14,32,64,0.9)' },
  ];
  const pw = W / panels.length;
  panels.forEach((p, i) => {
    const x = i * pw;
    ctx.fillStyle = p.bg; ctx.fillRect(x + 4, 5, pw - 8, H - 10);
    ctx.fillStyle = p.c; ctx.fillRect(x + 4, 5, 8, H - 10);
    ctx.fillRect(x + pw - 12, 5, 8, H - 10);
    ctx.font = 'italic 900 56px "Arial Black", "Trebuchet MS", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.shadowColor = p.c; ctx.shadowBlur = 14;
    ctx.fillStyle = p.c; ctx.fillText(p.t, x + pw / 2 + 4, H / 2 + 4);
    ctx.shadowBlur = 0;
  });
  return canvasTexture(cv, { srgb: true, repeat: true, aniso: 4 });
}

// ---------------------------------------------------------------- utility sprites
export function makeBlobTexture() {
  const S = 128;
  const cv = makeCanvas(S, S), ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(0,0,0,0.78)');
  g.addColorStop(0.45, 'rgba(0,0,0,0.5)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  const t = canvasTexture(cv, { srgb: false, aniso: 2 });
  return t;
}

export function makeGlowTexture() {
  const S = 128;
  const cv = makeCanvas(S, S), ctx = cv.getContext('2d');
  const g = ctx.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.18, 'rgba(255,255,255,0.75)');
  g.addColorStop(0.5, 'rgba(255,255,255,0.2)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, S, S);
  return canvasTexture(cv, { srgb: false, aniso: 2 });
}

const numberCache = new Map();
export function makeNumberTexture(number, colorCss = '#ffffff') {
  const key = `${number}-${colorCss}`;
  if (numberCache.has(key)) return numberCache.get(key);
  const S = 128;
  const cv = makeCanvas(S, S), ctx = cv.getContext('2d');
  ctx.clearRect(0, 0, S, S);
  ctx.font = '900 92px "Arial Black", "Trebuchet MS", sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.lineWidth = 10; ctx.strokeStyle = 'rgba(4,12,26,0.9)';
  ctx.strokeText(String(number), S / 2, S / 2 + 6);
  ctx.fillStyle = colorCss; ctx.fillText(String(number), S / 2, S / 2 + 6);
  const t = canvasTexture(cv, { srgb: true, aniso: 4 });
  numberCache.set(key, t);
  return t;
}

// simple repeating fabric/hair micro normal for shirts and skin
export function makeFabricNormal() {
  const N = 64;
  const heights = new Float32Array(N * N);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    heights[y * N + x] = (pnoise(x * 0.5, y * 0.5, N * 2, 9) - 0.5) * 0.4 + ((x + y) % 2 ? 0.3 : -0.3) + 0.5;
  }
  const cv = buildNormalFromHeights(heights, N, N, 1.2, true);
  return canvasTexture(cv, { srgb: false, repeat: true, aniso: 2 });
}

// red/white corner flag canvas
export function makeFlagTexture() {
  const W = 128, H = 96;
  const cv = makeCanvas(W, H), ctx = cv.getContext('2d');
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#ff5a70' : '#f6f3ea';
    ctx.fillRect(i * W / 4, 0, W / 4 + 1, H);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.fillRect(0, H - 14, W, 14);
  return canvasTexture(cv, { srgb: true, aniso: 4 });
}
