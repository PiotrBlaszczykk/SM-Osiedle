// Shadery dla realistycznej, czarno-srebrnej makiety architektonicznej:
// fala skanowania (uReveal), wędrujący połysk (uSweep), proceduralne mikrofaktury i cienie kontaktowe (AO).
import * as THREE from 'three';

export const shared = {
  uTime: { value: 0 },
  uReveal: { value: 0 }, // promień fali budującej makietę [m]
  uSweep: { value: -400 }, // pozycja pasa połysku [m]
  uOrigin: { value: new THREE.Vector2(0, 0) },
};

const NOISE_GLSL = /* glsl */ `
float smHash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float smNoise(vec2 p){
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(smHash(i), smHash(i + vec2(1.0, 0.0)), u.x),
    mix(smHash(i + vec2(0.0, 1.0)), smHash(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
float smFbm(vec2 p){
  float v = 0.0;
  v += 0.55 * smNoise(p);
  v += 0.30 * smNoise(p * 2.13 + vec2(13.7, 5.2));
  v += 0.15 * smNoise(p * 4.71 + vec2(3.1, 19.4));
  return v;
}
`;

/**
 * Dokleja do materiału fizycznego: odsłanianie (skan), pas srebrnego połysku,
 * cienie kontaktowe przy gruncie i proceduralną mikrofakturę powierzchni.
 *
 * opts.mode: 'none' | 'facade' | 'roof' | 'asphalt' | 'grass' | 'foliage' | 'concrete' | 'field'
 * opts.aoHeight: wysokość zanikania cienia kontaktowego przy gruncie [m]
 */
export function patchMaterial(mat, opts = {}) {
  const {
    mode = 'none',
    sweep = 0.48,
    rim = 1.5,
    aoHeight = 0.0,
    aoStrength = 0.52,
  } = opts;

  mat.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared);
    shader.uniforms.uSweepGain = { value: sweep };
    shader.uniforms.uRimGain = { value: rim };
    shader.uniforms.uAoHeight = { value: aoHeight };
    shader.uniforms.uAoStrength = { value: aoStrength };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vWPos;
        varying vec3 vWNormal;`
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
        }`
      );

    let colorMod = '';
    let roughMod = '';

    if (mode === 'facade') {
      colorMod = /* glsl */ `
        {
          vec3 an = abs(smN);
          vec2 fuv = an.x > an.z ? vWPos.zy : vWPos.xy;
          float plaster = smFbm(fuv * 1.4) * 0.11 - 0.055;
          // subtelne spoiny płyt elewacyjnych i gzymsy międzykondygnacyjne
          float hSeam = smoothstep(0.06, 0.0, abs(fract((vWPos.y - 0.95) / 2.85) - 0.5) * 2.0 - 0.96);
          float vSeam = smoothstep(0.05, 0.0, abs(fract(fuv.x / 3.0) - 0.5) * 2.0 - 0.975) * step(0.95, vWPos.y);
          // ciemniejszy tynk cokołu (piwnica)
          float plinthBand = 1.0 - smoothstep(0.82, 1.02, vWPos.y);
          float seamDark = max(hSeam * 0.14, vSeam * 0.08);
          diffuseColor.rgb *= (1.0 + plaster - seamDark);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.56, plinthBand * step(an.y, 0.4));
        }
      `;
      roughMod = /* glsl */ `
        {
          float g = smNoise(vWPos.xz * 2.2 + vWPos.y * 1.7);
          roughnessFactor = clamp(roughnessFactor + (g - 0.5) * 0.14, 0.12, 0.92);
        }
      `;
    } else if (mode === 'roof') {
      colorMod = /* glsl */ `
        {
          float felt = smFbm(vWPos.xz * 0.55);
          float strips = smoothstep(0.92, 1.0, abs(fract(vWPos.x * 0.5) - 0.5) * 2.0);
          diffuseColor.rgb *= 0.86 + felt * 0.24 - strips * 0.1;
        }
      `;
      roughMod = /* glsl */ `
        roughnessFactor = clamp(roughnessFactor + (smFbm(vWPos.xz * 0.8) - 0.5) * 0.25, 0.25, 0.95);
      `;
    } else if (mode === 'asphalt') {
      colorMod = /* glsl */ `
        {
          float grit = smNoise(vWPos.xz * 3.8) * 0.14 + smFbm(vWPos.xz * 0.22) * 0.16;
          diffuseColor.rgb *= 0.84 + grit;
        }
      `;
      roughMod = /* glsl */ `
        roughnessFactor = clamp(roughnessFactor + (smFbm(vWPos.xz * 0.35) - 0.5) * 0.22, 0.42, 0.96);
      `;
    } else if (mode === 'concrete') {
      colorMod = /* glsl */ `
        {
          float slab = smFbm(vWPos.xz * 0.7);
          float joint = max(
            smoothstep(0.95, 1.0, abs(fract(vWPos.x / 2.4) - 0.5) * 2.0),
            smoothstep(0.95, 1.0, abs(fract(vWPos.z / 2.4) - 0.5) * 2.0)
          );
          diffuseColor.rgb *= 0.88 + slab * 0.2 - joint * 0.14;
        }
      `;
    } else if (mode === 'grass') {
      colorMod = /* glsl */ `
        {
          float turf = smFbm(vWPos.xz * 0.18) * 0.34 + smNoise(vWPos.xz * 1.6) * 0.12;
          diffuseColor.rgb *= 0.76 + turf;
        }
      `;
    } else if (mode === 'field') {
      colorMod = /* glsl */ `
        {
          float furrow = smoothstep(0.32, 0.52, abs(fract(dot(vWPos.xz, vec2(0.38, 0.92)) / 2.4) - 0.5) * 2.0);
          float patchN = smFbm(vWPos.xz * 0.045);
          diffuseColor.rgb *= (0.72 + 0.24 * furrow) * (0.82 + 0.32 * patchN);
        }
      `;
    } else if (mode === 'foliage') {
      colorMod = /* glsl */ `
        {
          float leaf = smFbm(vWPos.xz * 0.95 + vWPos.y * 0.7);
          float topBoost = smoothstep(2.0, 14.0, vWPos.y) * 0.35 + max(0.0, smN.y) * 0.28;
          diffuseColor.rgb *= 0.62 + leaf * 0.42 + topBoost;
        }
      `;
      roughMod = /* glsl */ `
        roughnessFactor = clamp(roughnessFactor + (smNoise(vWPos.xz * 2.1) - 0.5) * 0.22, 0.22, 0.85);
      `;
    }

    const aoSnippet =
      aoHeight > 0
        ? `float smAo = mix(1.0 - uAoStrength, 1.0, smoothstep(0.0, uAoHeight, max(0.0, vWPos.y)));
           diffuseColor.rgb *= smAo;`
        : '';

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        ${NOISE_GLSL}
        uniform float uTime; uniform float uReveal; uniform float uSweep; uniform vec2 uOrigin;
        uniform float uSweepGain; uniform float uRimGain;
        uniform float uAoHeight; uniform float uAoStrength;
        varying vec3 vWPos; varying vec3 vWNormal;`
      )
      .replace(
        'void main() {',
        `void main() {
        float smDist = length(vWPos.xz - uOrigin);
        float smCut = (uReveal - smDist) * 0.55;
        if (vWPos.y > smCut) discard;
        float smRim = 1.0 - smoothstep(0.0, 1.0, smCut - vWPos.y);
        vec3 smN = normalize(vWNormal);`
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        ${colorMod}
        ${aoSnippet}`
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `#include <roughnessmap_fragment>
        ${roughMod}`
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
        {
          float smFres = pow(1.0 - abs(dot(normal, normalize(vViewPosition))), 2.2);
          float s = dot(vWPos.xz, vec2(0.857, 0.514)) - uSweep;
          float smSweep = exp(-s * s / 68.0);
          totalEmissiveRadiance += vec3(0.95, 0.97, 1.0) * (smSweep * uSweepGain * (0.32 + smFres));
          totalEmissiveRadiance += vec3(smRim * uRimGain);
        }`
      );
  };
  mat.customProgramCacheKey = () => `sm-v2-${mode}-${sweep}-${rim}-${aoHeight}-${aoStrength}`;
  return mat;
}

// Materiał cieni z tym samym skanem: cień pojawia się razem z bryłą.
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
  m.customProgramCacheKey = () => 'sm-depth-v2';
  return m;
}

// Subtelny rysunek krawędzi architektonicznych (pojawia się tuż przed bryłą podczas skanu).
export function edgeMaterial(opacity = 0.2) {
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
        if (vWPos.y > cut + 3.0) discard;
        float s = dot(vWPos.xz, vec2(0.857, 0.514)) - uSweep;
        float sweep = exp(-s * s / 42.0);
        float lead = 1.0 - smoothstep(0.0, 6.0, cut - vWPos.y);
        float a = uOpacity + sweep * 0.65 + lead * 0.55;
        gl_FragColor = vec4(vec3(0.94, 0.96, 1.0) * (1.0 + sweep * 1.4), a);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
