// Post-processing chain: GTAO -> velocity-free accumulation motion blur ->
// bloom -> filmic grade (ACES, contrast, saturation, split tone, vignette, grain).
import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { GTAOPass } from 'three/addons/postprocessing/GTAOPass.js';
import { AfterimagePass } from 'three/addons/postprocessing/AfterimagePass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';

const GradeShader = {
  name: 'FlareGradeShader',
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uExposure: { value: 1.04 },
    uContrast: { value: 1.08 },
    uSaturation: { value: 1.14 },
    uVignette: { value: 0.58 },
    uGrain: { value: 0.032 },
    uFlash: { value: 0.0 },
    uLetterbox: { value: 0.0 },
  },
  vertexShader: /* glsl */`
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
  `,
  fragmentShader: /* glsl */`
    precision highp float;
    uniform sampler2D tDiffuse;
    uniform float uTime, uExposure, uContrast, uSaturation, uVignette, uGrain, uFlash, uLetterbox;
    varying vec2 vUv;

    vec3 aces(vec3 x) {
      x = max(x, 0.0);
      return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0);
    }
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

    void main() {
      vec2 uv = vUv;
      vec2 c = uv - 0.5;
      float r2 = dot(c, c);

      // subtle lens chromatic aberration toward the corners
      vec2 ca = c * r2 * 0.012;
      vec3 col;
      col.r = texture2D(tDiffuse, uv + ca).r;
      col.g = texture2D(tDiffuse, uv).g;
      col.b = texture2D(tDiffuse, uv - ca).b;

      col *= uExposure;
      col = aces(col);
      // display gamma
      col = pow(col, vec3(1.0 / 2.2));

      // filmic split tone: teal shadows, warm highlights
      float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 shadowTint = vec3(-0.012, 0.006, 0.034);
      vec3 highlightTint = vec3(0.030, 0.010, -0.022);
      col += mix(shadowTint, highlightTint, smoothstep(0.08, 0.82, lum));

      // saturation + contrast
      lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(lum), col, uSaturation);
      col = (col - 0.5) * uContrast + 0.5 + 0.008;

      // vignette
      float vig = 1.0 - smoothstep(0.32, 0.95, length(c * vec2(1.0, 1.08)) * 1.42) * 0.62;
      col *= mix(1.0, vig, uVignette);

      // fine film grain, stronger in shadows, keeps gradients from banding
      float grain = hash(uv * vec2(1733.0, 977.0) + fract(uTime) * 41.0) - 0.5;
      col += grain * uGrain * (1.0 - lum * 0.55);

      // goal flash (soft warm bloom of the whole frame)
      col = mix(col, vec3(1.0, 0.96, 0.88), clamp(uFlash, 0.0, 1.0));

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

export class PostFX {
  constructor(renderer, scene, camera, quality) {
    this.renderer = renderer;
    this.scene = scene;
    this.camera = camera;
    this.quality = quality;
    this.composer = null;
    this.aoPass = null;
    this.afterimagePass = null;
    this.bloomPass = null;
    this.gradePass = null;
    this.motionBlurEnabled = true;
    this._forceHistoryReset = 0;
    this._w = 1; this._h = 1; this._pr = 1;
  }

  build(cssW, cssH, pixelRatio, quality) {
    this.dispose();
    this.quality = quality;
    this._w = cssW; this._h = cssH; this._pr = pixelRatio;
    const renderer = this.renderer;
    const w = Math.max(1, Math.round(cssW * pixelRatio));
    const h = Math.max(1, Math.round(cssH * pixelRatio));
    const rt = new THREE.WebGLRenderTarget(w, h, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
      samples: quality.msaa,
    });
    rt.texture.name = 'FlareComposer';
    const composer = new EffectComposer(renderer, rt);
    composer.setPixelRatio(pixelRatio);
    composer.setSize(cssW, cssH);
    this.composer = composer;

    composer.addPass(new RenderPass(this.scene, this.camera));

    if (quality.ao) {
      const ao = new GTAOPass(this.scene, this.camera, w, h);
      ao.output = GTAOPass.OUTPUT.Default;
      ao.blendIntensity = quality.blendIntensity;
      ao.updateGtaoMaterial({
        radius: quality.aoRadius,
        distanceExponent: 1.0,
        thickness: 1.0,
        scale: 1.0,
        samples: quality.aoSamples,
        distanceFallOff: 1.0,
        screenSpaceRadius: false,
      });
      ao.updatePdMaterial({
        lumaPhi: 10, depthPhi: 2, normalPhi: 3, radius: 4, radiusExponent: 1,
        rings: quality.aoRings, samples: quality.aoPdSamples,
      });
      // Hide transparent/additive helpers and sky so they never write AO depth.
      ao._overrideVisibility = function () {
        const cache = this._visibilityCache;
        cache.length = 0;
        this.scene.traverse((o) => {
          if (!o.visible) return;
          const m = o.material;
          const transparent = !!m && (Array.isArray(m) ? m.some((mm) => mm.transparent) : m.transparent);
          if (o.isPoints || o.isLine || o.isLine2 || o.isSprite || transparent || o.userData.noAO) {
            o.visible = false; cache.push(o);
          }
        });
      };
      ao._restoreVisibility = function () {
        const cache = this._visibilityCache;
        for (let i = 0; i < cache.length; i++) cache[i].visible = true;
        cache.length = 0;
      };
      composer.addPass(ao);
      this.aoPass = ao;
    }

    if (quality.afterimage) {
      const after = new AfterimagePass(0.3);
      composer.addPass(after);
      this.afterimagePass = after;
    }

    if (quality.bloom) {
      const bloom = new UnrealBloomPass(new THREE.Vector2(w, h), quality.bloomStrength, 0.58, 0.86);
      composer.addPass(bloom);
      this.bloomPass = bloom;
    }

    const grade = new ShaderPass(GradeShader);
    grade.material.depthTest = false;
    grade.material.depthWrite = false;
    composer.addPass(grade);
    this.gradePass = grade;
    return this;
  }

  setSize(cssW, cssH, pixelRatio) {
    this._w = cssW; this._h = cssH; this._pr = pixelRatio;
    if (!this.composer) return;
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(cssW, cssH);
  }

  resetHistory() { this._forceHistoryReset = 2; }

  setFlash(v) { if (this.gradePass) this.gradePass.uniforms.uFlash.value = v; }

  render(dt, time, motion = 0, flash = 0) {
    if (!this.composer) return;
    if (this.afterimagePass) {
      // Accumulation blur grows smoothly as the ball/players move fast.
      const damp = 0.035 + 0.5 * Math.min(1, Math.max(0, motion));
      this.afterimagePass.uniforms.damp.value = this._forceHistoryReset > 0 ? 0.02 : damp;
      if (this._forceHistoryReset > 0) this._forceHistoryReset--;
    }
    const g = this.gradePass.uniforms;
    g.uTime.value = time;
    g.uFlash.value = flash;
    this.composer.render(dt);
  }

  dispose() {
    if (!this.composer) return;
    for (const p of this.composer.passes) {
      if (p.dispose) { try { p.dispose(); } catch (e) { /* ignore */ } }
    }
    try { this.composer.dispose(); } catch (e) { /* ignore */ }
    this.composer = null;
    this.aoPass = null;
    this.afterimagePass = null;
    this.bloomPass = null;
    this.gradePass = null;
  }
}
