// Shared material helpers (subsurface-scattering look injected into PBR shaders).
import * as THREE from 'three';

export const SSS_LIGHT_TRAVEL = new THREE.Vector3(); // set from SUN_LIGHT_DIR in main (direction light travels)

/**
 * Adds a wrap + back-lit translucency term to a MeshStandard/Physical material.
 * It is an approximation of subsurface scattering, tuned to read clearly on skin
 * and on the white leather of the ball when the low sun is behind the subject.
 */
export function applySubsurface(material, { color = 0xff7a55, strength = 0.35, uniform, key = 'sss' } = {}) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSssLightDir = uniform;
    shader.uniforms.uSssColor = { value: new THREE.Color(color) };
    shader.uniforms.uSssStrength = { value: strength };
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\nuniform vec3 uSssLightDir;\nuniform vec3 uSssColor;\nuniform float uSssStrength;`)
      .replace('#include <opaque_fragment>', `
        {
          vec3 sssLightDirV = normalize((viewMatrix * vec4(-uSssLightDir, 0.0)).xyz);
          vec3 sssLook = normalize(-vViewPosition);
          float sssBack = pow(clamp(dot(sssLook, sssLightDirV), 0.0, 1.0), 2.2);
          float sssWrap = clamp(dot(normal, sssLightDirV) * 0.5 + 0.5, 0.0, 1.0);
          float sssRim = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.0);
          outgoingLight += uSssColor * (sssBack * 0.95 + sssWrap * 0.18 + sssRim * sssBack * 0.6) * uSssStrength;
        }
        #include <opaque_fragment>
      `);
  };
  material.customProgramCacheKey = () => key;
  material.needsUpdate = true;
  return material;
}
