// Real planar reflection: a mirrored camera renders the scene (without the
// pitch surface) into an HDR render target, which the wet grass shader samples
// in screen space with puddle masking and a small blur kernel.
import * as THREE from 'three';

export class PlanarReflection {
  constructor(renderer, width = 512, height = 288) {
    this.renderer = renderer;
    this.target = new THREE.WebGLRenderTarget(width, height, {
      type: THREE.HalfFloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: true,
      stencilBuffer: false,
      generateMipmaps: false,
    });
    this.target.texture.name = 'PitchReflection';
    this.virtualCamera = new THREE.PerspectiveCamera();
    this.virtualCamera.layers.set(0); // only world objects; pitch is layer 1, beams layer 2
    this.textureMatrix = new THREE.Matrix4();
    this.enabled = true;

    this._camPos = new THREE.Vector3();
    this._look = new THREE.Vector3();
    this._rot = new THREE.Matrix4();
    this._plane = new THREE.Plane();
    this._clip = new THREE.Vector4();
    this._q = new THREE.Vector4();
    this._size = new THREE.Vector2();
  }

  setSize(cssW, cssH, pixelRatio, scale) {
    const w = Math.max(128, Math.min(1440, Math.round(cssW * pixelRatio * scale)));
    const h = Math.max(128, Math.min(1440, Math.round(cssH * pixelRatio * scale)));
    this.target.setSize(w, h);
  }

  update(scene, camera) {
    if (!this.enabled) return;
    const renderer = this.renderer;
    const vc = this.virtualCamera;
    const camPos = this._camPos.setFromMatrixPosition(camera.matrixWorld);
    if (camPos.y <= 0.02) return;

    this._rot.extractRotation(camera.matrixWorld);
    this._look.set(0, 0, -1).applyMatrix4(this._rot).add(camPos);
    this._look.y *= -1;
    vc.position.set(camPos.x, -camPos.y, camPos.z);
    vc.up.set(0, 1, 0).applyMatrix4(this._rot);
    vc.up.y *= -1;
    vc.lookAt(this._look);
    vc.near = camera.near;
    vc.far = camera.far;
    vc.updateMatrixWorld(true);
    vc.projectionMatrix.copy(camera.projectionMatrix);
    vc.projectionMatrixInverse.copy(vc.projectionMatrix).invert();

    // Projective texture coordinates: clip space -> [0,1]
    this.textureMatrix.set(
      0.5, 0.0, 0.0, 0.5,
      0.0, 0.5, 0.0, 0.5,
      0.0, 0.0, 0.5, 0.5,
      0.0, 0.0, 0.0, 1.0,
    );
    this.textureMatrix.multiply(vc.projectionMatrix);
    this.textureMatrix.multiply(vc.matrixWorldInverse);

    // Oblique near plane clipping (Lengyel), so nothing below the turf leaks in.
    this._plane.setFromNormalAndCoplanarPoint(new THREE.Vector3(0, 1, 0), new THREE.Vector3(0, 0, 0));
    this._plane.applyMatrix4(vc.matrixWorldInverse);
    const clip = this._clip.set(this._plane.normal.x, this._plane.normal.y, this._plane.normal.z, this._plane.constant);
    const pm = vc.projectionMatrix;
    const q = this._q;
    q.x = (Math.sign(clip.x) + pm.elements[8]) / pm.elements[0];
    q.y = (Math.sign(clip.y) + pm.elements[9]) / pm.elements[5];
    q.z = -1.0;
    q.w = (1.0 + pm.elements[10]) / pm.elements[14];
    clip.multiplyScalar(2.0 / clip.dot(q));
    pm.elements[2] = clip.x;
    pm.elements[6] = clip.y;
    pm.elements[10] = clip.z + 1.0 - 0.003;
    pm.elements[14] = clip.w;

    const prevTarget = renderer.getRenderTarget();
    const prevXr = renderer.xr.enabled;
    const prevAutoUpdate = renderer.shadowMap.autoUpdate;
    renderer.xr.enabled = false;
    renderer.shadowMap.autoUpdate = false;
    renderer.setRenderTarget(this.target);
    renderer.state.buffers.depth.setMask(true);
    renderer.clear();
    renderer.render(scene, vc);
    renderer.setRenderTarget(prevTarget);
    renderer.xr.enabled = prevXr;
    renderer.shadowMap.autoUpdate = prevAutoUpdate;
  }

  dispose() {
    this.target.dispose();
  }
}

// Patch a MeshStandardMaterial so the wet parts of the pitch reflect the
// planar render target, with lighting-aware Fresnel and a puddle blur kernel.
export function patchPitchReflection(material, reflection, uniforms) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uReflectionMap = { value: reflection.target.texture };
    shader.uniforms.uTextureMatrix = { value: reflection.textureMatrix };
    shader.uniforms.uReflectionStrength = uniforms.uReflectionStrength;
    shader.uniforms.uSssLightDir = uniforms.uSssLightDir;
    shader.uniforms.uTime = uniforms.uTime;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nuniform mat4 uTextureMatrix;\nvarying vec4 vReflectCoord;\nvarying vec3 vPitchWorld;`)
      .replace('#include <project_vertex>', `#include <project_vertex>\nvec4 pitchWorld = modelMatrix * vec4(transformed, 1.0);\nvPitchWorld = pitchWorld.xyz;\nvReflectCoord = uTextureMatrix * pitchWorld;`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        uniform sampler2D uReflectionMap;
        uniform float uReflectionStrength;
        uniform vec3 uSssLightDir;
        uniform float uTime;
        varying vec4 vReflectCoord;
        varying vec3 vPitchWorld;
        float pitchHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float pitchNoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.0-2.0*f); return mix(mix(pitchHash(i),pitchHash(i+vec2(1,0)),f.x),mix(pitchHash(i+vec2(0,1)),pitchHash(i+vec2(1,1)),f.x),f.y); }
        float wetRipple(vec2 p){ return pitchNoise(p*3.1 + vec2(uTime*0.35, 0.0)) * 0.6 + pitchNoise(p*7.3 - vec2(0.0, uTime*0.5)) * 0.4; }
      `)
      .replace('#include <opaque_fragment>', `
        #ifdef USE_ROUGHNESSMAP
          float pitchWet = smoothstep(0.62, 0.14, roughnessFactor);
          float pitchRipple = wetRipple(vPitchWorld.xz * 0.9);
          vec2 ruv = vReflectCoord.xy / max(vReflectCoord.w, 0.0001);
          // rain-ripple distortion grows toward puddles; heat shimmer of wet surface
          ruv += (vec2(pitchNoise(vPitchWorld.xz * 5.0), pitchNoise(vPitchWorld.zx * 5.0 + 9.0)) - 0.5) * (0.0025 + pitchWet * 0.004) * vec2(1.0, 1.6);
          ruv += vec2(sin(vPitchWorld.z * 2.3 + uTime * 1.3), cos(vPitchWorld.x * 1.9 + uTime * 1.1)) * 0.0012 * pitchWet;
          float blur = mix(0.0055, 0.0012, pitchWet) * (0.7 + pitchRipple * 0.6);
          vec3 refl = texture2D(uReflectionMap, ruv).rgb * 0.34;
          refl += texture2D(uReflectionMap, ruv + vec2(blur, 0.0)).rgb * 0.165;
          refl += texture2D(uReflectionMap, ruv - vec2(blur, 0.0)).rgb * 0.165;
          refl += texture2D(uReflectionMap, ruv + vec2(0.0, blur * 1.8)).rgb * 0.165;
          refl += texture2D(uReflectionMap, ruv - vec2(0.0, blur * 1.8)).rgb * 0.165;
          vec3 pitchView = normalize(vViewPosition);
          float pitchFresnel = pow(1.0 - saturate(dot(pitchView, normal)), 3.2);
          vec3 pitchLook = normalize(-vViewPosition);
          float reflectAmount = pitchWet * (0.28 + 0.72 * pitchFresnel) * uReflectionStrength;
          // reflections tint slightly cool on damp turf, leaving room for the grass's own light
          outgoingLight = mix(outgoingLight, outgoingLight * 0.72 + refl * vec3(0.86, 0.94, 1.04), clamp(reflectAmount, 0.0, 0.9));
          // subsurface back-lit glow in the grass blades toward the low sun
          vec3 sssDir = normalize((viewMatrix * vec4(-uSssLightDir, 0.0)).xyz);
          float sssBack = pow(saturate(dot(pitchLook, sssDir)), 3.0);
          outgoingLight += vec3(0.32, 0.62, 0.16) * sssBack * (0.11 + 0.2 * pitchWet) * (0.6 + 0.4 * pitchRipple);
        #endif
        #include <opaque_fragment>
      `);
  };
  material.customProgramCacheKey = () => 'wet-pitch-reflection-v3';
}
