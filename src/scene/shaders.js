// Wspólne efekty shaderów: "skan" budujący makietę, przesuwający się połysk i proceduralne okna.
import * as THREE from 'three';

export const shared = {
  uTime: { value: 0 },
  uReveal: { value: 0 }, // promień fali budującej makietę [m]
  uSweep: { value: -400 }, // pozycja pasa połysku [m]
  uOrigin: { value: new THREE.Vector2(0, 0) },
};

const HASH = /* glsl */ `
float smHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
`;

/**
 * Dokleja do materiału fizycznego: odsłanianie (skan), połysk, opcjonalnie okna/drzwi.
 * opts.pattern: true dla budynków (wymaga atrybutów aKind, aTop, aSeed)
 * opts.stripes: true dla pól uprawnych (rysunek bruzd)
 * opts.sweep: siła połysku
 */
export function patchMaterial(mat, opts = {}) {
  const { pattern = false, stripes = false, sweep = 0.5, rim = 1.6 } = opts;
  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared);
    shader.uniforms.uSweepGain = { value: sweep };
    shader.uniforms.uRimGain = { value: rim };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWPos;
        varying vec3 vWNormal;
        ${pattern ? 'attribute float aKind; attribute float aTop; attribute float aSeed; varying float vKind; varying float vTop; varying float vSeed;' : ''}`
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vec4 wp = vec4(transformed, 1.0);
          vec3 wn = objectNormal;
          #ifdef USE_INSTANCING
            wp = instanceMatrix * wp;
            wn = mat3(instanceMatrix) * wn;
          #endif
          vWPos = (modelMatrix * wp).xyz;
          vWNormal = normalize(mat3(modelMatrix) * wn);
          ${pattern ? 'vKind = aKind; vTop = aTop; vSeed = aSeed;' : ''}
        }`
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        ${HASH}
        uniform float uTime; uniform float uReveal; uniform float uSweep; uniform vec2 uOrigin;
        uniform float uSweepGain; uniform float uRimGain;
        varying vec3 vWPos; varying vec3 vWNormal;
        ${pattern ? 'varying float vKind; varying float vTop; varying float vSeed;' : ''}`
      )
      .replace(
        'void main() {',
        `void main() {
        float smDist = length(vWPos.xz - uOrigin);
        float smCut = (uReveal - smDist) * 0.55;
        if (vWPos.y > smCut) discard;
        float smRim = 1.0 - smoothstep(0.0, 1.0, smCut - vWPos.y);
        float smWin = 0.0; float smLit = 0.0; float smDoor = 0.0; float smRoof = 0.0;
        vec3 smN = normalize(vWNormal);
        ${pattern ? PATTERN : ''}`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        ${pattern ? 'diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.035), smWin); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.62, smDoor); diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.55, smRoof);' : ''}
        ${stripes ? 'diffuseColor.rgb *= 0.75 + 0.25 * smoothstep(0.35, 0.5, abs(fract(dot(vWPos.xz, vec2(0.38, 0.92)) / 2.2) - 0.5) * 2.0);' : ''}`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        ${pattern ? 'roughnessFactor = mix(roughnessFactor, 0.04, smWin); roughnessFactor = mix(roughnessFactor, 0.22, smDoor); roughnessFactor = mix(roughnessFactor, 0.55, smRoof);' : ''}`
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `#include <metalnessmap_fragment>
        ${pattern ? 'metalnessFactor = mix(metalnessFactor, 1.0, smWin);' : ''}`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          float smFres = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.0);
          float s = dot(vWPos.xz, vec2(0.857, 0.514)) - uSweep;
          float smSweep = exp(-s * s / 60.0);
          totalEmissiveRadiance += vec3(smSweep * uSweepGain * (0.35 + smFres));
          totalEmissiveRadiance += vec3(smRim * uRimGain);
          totalEmissiveRadiance += vec3(0.86, 0.9, 1.0) * smLit * 0.9;
        }`
      );
  };
  mat.customProgramCacheKey = () => `sm-${pattern}-${stripes}-${sweep}-${rim}`;
  return mat;
}

// Okna bloków, okna domów, bramy garaży, ciemniejsze dachy.
const PATTERN = /* glsl */ `
  if (abs(smN.y) < 0.35) {
    vec2 t = normalize(vec2(-smN.z, smN.x));
    float u = dot(vWPos.xz, t);
    float v = vWPos.y;
    if (vKind < 0.5) {
      float cu = fract(u / 3.1); float cv = fract((v - 1.4) / 2.8);
      vec2 cell = vec2(floor(u / 3.1), floor((v - 1.4) / 2.8));
      smWin = step(0.2, cu) * step(cu, 0.8) * step(0.26, cv) * step(cv, 0.86) * step(1.4, v) * step(v, vTop - 0.8);
      smLit = smWin * step(0.93, smHash(cell + floor(vSeed * 100.0 + 0.5) * 0.01)) * (0.75 + 0.25 * sin(uTime * 0.6 + vSeed * 7.0 + cell.x));
    } else if (vKind < 1.5) {
      float cu = fract(u / 3.0);
      smDoor = step(0.08, cu) * step(cu, 0.92) * step(v, 2.15);
      smDoor *= 0.75 + 0.25 * step(0.5, fract(v * 4.0));
    } else if (vKind < 2.5) {
      float cu = fract(u / 3.8); float cv = fract((v - 0.9) / 2.9);
      vec2 cell = vec2(floor(u / 3.8), floor((v - 0.9) / 2.9));
      smWin = step(0.32, cu) * step(cu, 0.68) * step(0.25, cv) * step(cv, 0.78) * step(0.9, v) * step(v, vTop - 0.3);
      smLit = smWin * step(0.88, smHash(cell + floor(vSeed * 100.0 + 0.5) * 0.01));
    }
  } else if (smN.y > 0.5) {
    smRoof = vKind > 3.5 ? 0.35 + 0.35 * step(0.5, fract(vWPos.y * 3.0)) : 0.25;
  }
`;

// Materiał cieni z tym samym skanem: cień pojawia się dopiero razem z budynkiem.
export function revealDepthMaterial() {
  const m = new THREE.MeshDepthMaterial({ depthPacking: THREE.RGBADepthPacking });
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWPos;')
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vec4 wp = vec4(transformed, 1.0);
          #ifdef USE_INSTANCING
            wp = instanceMatrix * wp;
          #endif
          vWPos = (modelMatrix * wp).xyz;
        }`
      );
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uReveal; uniform vec2 uOrigin; varying vec3 vWPos;')
      .replace('void main() {', 'void main() {\n if (vWPos.y > (uReveal - length(vWPos.xz - uOrigin)) * 0.55) discard;');
  };
  m.customProgramCacheKey = () => 'sm-depth';
  return m;
}

// Materiał linii krawędzi (rysunek architektoniczny), z tym samym skanem i połyskiem.
export function edgeMaterial(opacity = 0.28) {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { ...shared, uOpacity: { value: opacity } },
    vertexShader: /* glsl */ `
      varying vec3 vWPos;
      void main(){
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uReveal; uniform float uSweep; uniform vec2 uOrigin; uniform float uOpacity;
      varying vec3 vWPos;
      void main(){
        float d = length(vWPos.xz - uOrigin);
        float cut = (uReveal - d) * 0.55;
        // linie pojawiają się odrobinę przed bryłą: najpierw rysunek, potem materiał
        if (vWPos.y > cut + 3.0) discard;
        float s = dot(vWPos.xz, vec2(0.857, 0.514)) - uSweep;
        float sweep = exp(-s * s / 40.0);
        float lead = 1.0 - smoothstep(0.0, 6.0, cut - vWPos.y);
        float a = uOpacity + sweep * 0.7 + lead * 0.6;
        gl_FragColor = vec4(vec3(0.92, 0.94, 0.97) * (1.0 + sweep * 1.5), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
