// Shadery dla maksymalnie realistycznej, czarno-srebrnej makiety architektonicznej:
// fala skanowania (uReveal), wędrujący połysk (uSweep), proceduralne mikrofaktury (tynk, kostka brukowa,
// blacha trapezowa, papa z pasami, żwir, piasek, siatka ogrodzeniowa) oraz cienie kontaktowe (AO).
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
 * opts.mode: 'none' | 'facade' | 'roof' | 'asphalt' | 'grass' | 'foliage' | 'concrete' | 'pavers' | 'gravel' | 'corrugated' | 'sand' | 'field'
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
          float plaster = smFbm(fuv * 1.8) * 0.10 - 0.05;
          // 3 kondygnacje mieszkalne po 2.75m nad cokołem 1.05m
          float hSeam = smoothstep(0.05, 0.0, abs(fract((vWPos.y - 1.05) / 2.75) - 0.5) * 2.0 - 0.965) * step(1.05, vWPos.y);
          float vSeam = smoothstep(0.045, 0.0, abs(fract(fuv.x / 3.1) - 0.5) * 2.0 - 0.978) * step(1.05, vWPos.y);
          // delikatne zacieki / patyna pod okapem attyki
          float topStreak = smoothstep(9.0, 9.75, vWPos.y) * (0.06 + 0.07 * smNoise(vec2(fuv.x * 2.4, vWPos.y * 0.8)));
          // ciemniejszy tynk mozaikowy cokołu piwnicznego (0..1.05 m)
          float plinthBand = 1.0 - smoothstep(0.98, 1.07, vWPos.y);
          float seamDark = max(hSeam * 0.12, vSeam * 0.07) + topStreak;
          diffuseColor.rgb *= (1.0 + plaster - seamDark);
          diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * 0.42, plinthBand * step(an.y, 0.4));
        }
      `;
      roughMod = /* glsl */ `
        {
          float g = smNoise(vWPos.xz * 2.6 + vWPos.y * 2.0);
          float plinthR = (1.0 - smoothstep(0.98, 1.07, vWPos.y)) * 0.22;
          roughnessFactor = clamp(roughnessFactor + (g - 0.5) * 0.15 + plinthR, 0.14, 0.94);
        }
      `;
    } else if (mode === 'roof') {
      colorMod = /* glsl */ `
        {
          float felt = smFbm(vWPos.xz * 0.55);
          // pasy papy termozgrzewalnej co ~1.0 m + zróżnicowanie łat na boksach garażowych
          float roll = smoothstep(0.90, 1.0, abs(fract(dot(vWPos.xz, vec2(0.982, 0.187))) - 0.5) * 2.0);
          float bayPatch = smHash(floor(vWPos.xz * vec2(0.16, 0.31))) * 0.16 - 0.08;
          diffuseColor.rgb *= 0.86 + felt * 0.24 + bayPatch - roll * 0.11;
        }
      `;
      roughMod = /* glsl */ `
        roughnessFactor = clamp(roughnessFactor + (smFbm(vWPos.xz * 0.9) - 0.5) * 0.26, 0.28, 0.96);
      `;
    } else if (mode === 'asphalt') {
      colorMod = /* glsl */ `
        {
          float grit = smNoise(vWPos.xz * 4.5) * 0.14 + smFbm(vWPos.xz * 0.24) * 0.17;
          diffuseColor.rgb *= 0.84 + grit;
        }
      `;
      roughMod = /* glsl */ `
        roughnessFactor = clamp(roughnessFactor + (smFbm(vWPos.xz * 0.38) - 0.5) * 0.24, 0.40, 0.96);
      `;
    } else if (mode === 'concrete') {
      colorMod = /* glsl */ `
        {
          float slab = smFbm(vWPos.xz * 0.75);
          vec2 ruv = vec2(dot(vWPos.xz, vec2(0.982, 0.187)), dot(vWPos.xz, vec2(-0.187, 0.982)));
          float joint = max(
            smoothstep(0.94, 1.0, abs(fract(ruv.x / 2.6) - 0.5) * 2.0),
            smoothstep(0.94, 1.0, abs(fract(ruv.y / 2.6) - 0.5) * 2.0)
          );
          diffuseColor.rgb *= 0.88 + slab * 0.22 - joint * 0.16;
        }
      `;
    } else if (mode === 'pavers') {
      colorMod = /* glsl */ `
        {
          vec2 puv = vWPos.xz * 4.5;
          vec2 row = floor(puv);
          puv.x += mod(row.y, 2.0) * 0.5;
          vec2 f = abs(fract(puv) - 0.5) * 2.0;
          float seam = smoothstep(0.82, 0.98, max(f.x, f.y));
          float tone = smHash(floor(puv)) * 0.14 - 0.07;
          diffuseColor.rgb *= (0.94 + tone) * (1.0 - seam * 0.22);
        }
      `;
    } else if (mode === 'gravel') {
      colorMod = /* glsl */ `
        {
          float pebbles = smNoise(vWPos.xz * 9.5) * 0.22 + smFbm(vWPos.xz * 0.65) * 0.18;
          diffuseColor.rgb *= 0.80 + pebbles;
        }
      `;
      roughMod = /* glsl */ `
        roughnessFactor = clamp(roughnessFactor + (smNoise(vWPos.xz * 7.0) - 0.5) * 0.2, 0.55, 0.98);
      `;
    } else if (mode === 'corrugated') {
      colorMod = /* glsl */ `
        {
          vec3 an = abs(smN);
          float coord = an.y > 0.7 ? dot(vWPos.xz, vec2(0.982, 0.187)) : (an.x > an.z ? vWPos.z : vWPos.x);
          float rib = sin(coord * 42.0) * 0.14;
          diffuseColor.rgb *= 0.94 + rib;
        }
      `;
    } else if (mode === 'sand') {
      colorMod = /* glsl */ `
        {
          float grain = smNoise(vWPos.xz * 12.0) * 0.12 + smFbm(vWPos.xz * 1.3) * 0.18;
          diffuseColor.rgb *= 0.88 + grain;
        }
      `;
    } else if (mode === 'grass') {
      colorMod = /* glsl */ `
        {
          float turf = smFbm(vWPos.xz * 0.22) * 0.34 + smNoise(vWPos.xz * 1.9) * 0.13;
          float micro = smNoise(vWPos.xz * 7.5) * 0.07;
          diffuseColor.rgb *= 0.74 + turf + micro;
        }
      `;
    } else if (mode === 'field') {
      colorMod = /* glsl */ `
        {
          float furrow = smoothstep(0.32, 0.52, abs(fract(dot(vWPos.xz, vec2(0.38, 0.92)) / 2.2) - 0.5) * 2.0);
          float patchN = smFbm(vWPos.xz * 0.05);
          diffuseColor.rgb *= (0.72 + 0.24 * furrow) * (0.82 + 0.32 * patchN);
        }
      `;
    } else if (mode === 'foliage') {
      colorMod = /* glsl */ `
        {
          float leaf = smFbm(vWPos.xz * 1.25 + vWPos.y * 0.95);
          float fine = smNoise(vWPos.xz * 4.8 + vWPos.y * 4.2) * 0.16;
          float topBoost = smoothstep(1.5, 13.5, vWPos.y) * 0.32 + max(0.0, smN.y) * 0.28;
          diffuseColor.rgb *= 0.58 + leaf * 0.42 + fine + topBoost;
        }
      `;
      roughMod = /* glsl */ `
        roughnessFactor = clamp(roughnessFactor + (smNoise(vWPos.xz * 2.8) - 0.5) * 0.22, 0.22, 0.86);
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
  mat.customProgramCacheKey = () => `sm-v3-${mode}-${sweep}-${rim}-${aoHeight}-${aoStrength}`;
  return mat;
}

// Antyaliasowana stalowa siatka ogrodzeniowa (oczka rombowe jak w ogrodzeniu przy parkingu na Street View!)
export function wireMeshMaterial() {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms: { ...shared },
    vertexShader: /* glsl */ `
      varying vec3 vWPos;
      varying vec2 vUv;
      varying float vViewDist;
      void main(){
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWPos = wp.xyz;
        vec4 mv = viewMatrix * wp;
        vViewDist = -mv.z;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      uniform float uReveal; uniform float uSweep; uniform vec2 uOrigin;
      varying vec3 vWPos; varying vec2 vUv; varying float vViewDist;
      void main(){
        float d = length(vWPos.xz - uOrigin);
        float cut = (uReveal - d) * 0.55;
        if (vWPos.y > cut) discard;

        // Oczka siatki plecionej ~6.5 cm z automatycznym wygładzaniem w oddali (brak mory!)
        float along = vUv.x;
        float up = vUv.y;
        vec2 dia = vec2(along + up, along - up) * 11.5;
        vec2 g = abs(fract(dia) - 0.5);
        vec2 fw = fwidth(dia) * 1.35 + 0.001;
        float w1 = 1.0 - smoothstep(0.055, 0.055 + fw.x, g.x);
        float w2 = 1.0 - smoothstep(0.055, 0.055 + fw.y, g.y);
        float wire = max(w1, w2);
        float farFade = smoothstep(22.0, 95.0, vViewDist);
        float alpha = mix(wire * 0.72, 0.16, farFade);
        if (alpha < 0.03) discard;

        float s = dot(vWPos.xz, vec2(0.857, 0.514)) - uSweep;
        float sweep = exp(-s * s / 55.0);
        float rim = 1.0 - smoothstep(0.0, 0.8, cut - vWPos.y);
        vec3 col = vec3(0.76, 0.80, 0.86) * (0.75 + sweep * 1.1) + vec3(rim * 1.2);
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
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
  m.customProgramCacheKey = () => 'sm-depth-v3';
  return m;
}

// Subtelny rysunek krawędzi architektonicznych (pojawia się tuż przed bryłą podczas skanu).
export function edgeMaterial(opacity = 0.18) {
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
