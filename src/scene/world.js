// Renderer, światło studyjne o wysokiej rozdzielczości cieni, przelot kamery dopasowany do prawdziwego układu 3D i postprocessing.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { FXAAShader } from 'three/examples/jsm/shaders/FXAAShader.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { buildEstate, PLINTH } from './estate.js';
import { createVehicleVariants } from './furniture.js';
import { shared } from './shaders.js';

const FinalShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uGrain: { value: 0.032 }, uVignette: { value: 1.0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime; uniform float uGrain; uniform float uVignette;
    varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      vec2 off = c * r2 * 0.009;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + off).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - off).b;
      // monochromatyczna głęboka czerń i chłodne polerowane srebro
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(col, vec3(l) * vec3(0.97, 0.99, 1.03), 0.88);
      col *= 1.0 - smoothstep(0.2, 0.78, r2 * 1.55) * 0.50 * uVignette;
      col += (h(vUv * 1000.0 + fract(uTime) * 100.0) - 0.5) * uGrain;
      gl_FragColor = vec4(col, 1.0);
    }`,
};

function softboxEnvironment(renderer) {
  const s = new THREE.Scene();
  s.background = new THREE.Color(0x000000);
  const geo = new THREE.PlaneGeometry(1, 1);
  const box = (w, h, pos, intensity) => {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color().setScalar(intensity), side: THREE.DoubleSide }));
    m.scale.set(w, h, 1);
    m.position.set(...pos);
    m.lookAt(0, 0, 0);
    s.add(m);
  };
  box(14, 6, [0, 12, 0], 2.3);
  box(2.2, 14, [-10, 4, 5], 5.8);
  box(1.8, 14, [10, 3.5, -6], 3.8);
  box(16, 1.2, [0, 2.5, -11], 2.6);
  box(16, 1.2, [3, 1.2, 11], 1.5);
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(s, 0.032).texture;
  pm.dispose();
  return tex;
}

export function createWorld(canvas, { quality = 'high', reducedMotion = false, onCameraMove } = {}) {
  const isLow = quality === 'low';
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false });

  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  // Only the reveal changes the static geometry visible to the sun.
  renderer.shadowMap.autoUpdate = false;
  renderer.shadowMap.needsUpdate = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.localClippingEnabled = true;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  scene.fog = new THREE.FogExp2(0x000000, 0.00082);
  scene.environment = softboxEnvironment(renderer);

  const camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.3, 4000);

  // Realistyczna makieta
  const estate = buildEstate({ quality });
  scene.add(estate.root);
  const L = estate.layout;
  const C = new THREE.Vector3(L.estateCenter[0], 0, L.estateCenter[1]);
  shared.uOrigin.value.set(C.x, C.z);

  // The reveal continues well past the outermost shadow caster. Use the
  // same height slope as revealDepthMaterial to bound the last shadow update.
  const casters = new THREE.Box3();
  estate.root.traverse((object) => {
    if (object.castShadow) casters.expandByObject(object);
  });
  const shadowRevealEnd = Math.hypot(
    Math.max(C.x - casters.min.x, casters.max.x - C.x),
    Math.max(C.z - casters.min.z, casters.max.z - C.z)
  ) + casters.max.y / 0.55;

  // Oświetlenie studyjne (głębokie cienie w 1.2m wnękach loggii, pod daszkami klatek, na ramach ogrodzeń i huśtawkach)
  scene.add(new THREE.HemisphereLight(0xe4ecff, 0x050608, 0.42));
  const sun = new THREE.DirectionalLight(0xffffff, 2.85);
  sun.position.set(C.x - 155, 175, C.z - 115);
  sun.target.position.copy(C);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(isLow ? 2048 : 4096);
  const sc = sun.shadow.camera;
  sc.left = -195; sc.right = 195; sc.top = 195; sc.bottom = -195; sc.near = 10; sc.far = 560;
  sun.shadow.bias = -0.00028;
  sun.shadow.normalBias = 0.14;
  scene.add(sun, sun.target);

  const rimLight = new THREE.DirectionalLight(0xcfd9ff, 1.28);
  rimLight.position.set(C.x + 210, 76, C.z + 220);
  scene.add(rimLight);

  // Ruchome auta i dostawczaki na DK45
  const cars = buildCars(L.roads, isLow ? 4 : 9);
  cars.update(0);
  scene.add(cars.group);

  // Pył świetlny
  const dust = buildDust(C, isLow ? 500 : 1200);
  scene.add(dust.points);

  // ---------- trasa przelotu kamery (dopasowana do prawdziwych 3-kondygnacyjnych bloków i otwartego placu zabaw) ----------
  const gap = L.gaps[1] || L.gaps[0] || { north: [C.x, C.z - 35], south: [C.x, C.z + 20] };
  const gMid = [(gap.north[0] + gap.south[0]) / 2, (gap.north[1] + gap.south[1]) / 2];
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  const keys = [
    { pos: V(C.x - 220, 172, C.z + 278), look: V(C.x + 12, 0, C.z + 8), shift: 0.14 },            // Start: cała makieta (Petra, 4 bloki, skwer, garaże, Osiedle 14, Dino)
    { pos: V(C.x - 138, 74, C.z - 132), look: V(C.x + 8, 3.5, C.z + 4), shift: 0.17 },            // O nas: panorama od północy
    { pos: V(gap.north[0] - 2.5, 11.4, gap.north[1] - 44), look: V(gap.north[0] + 1, 4.8, gap.north[1] + 12), shift: -0.14 }, // Osiedle: nad siatką ogrodzenia, autami i słupami ŻN
    { pos: V(gMid[0] + 0.2, 4.9, gMid[1] - 7), look: V(gap.south[0] + 0.4, 3.4, gap.south[1] + 28), shift: 0.06 }, // Między blokami: głębokie loggie vs daszki klatek i tuje
    { pos: V(-1.5, 6.8, 45.6), look: V(23.5, -1.4, 38.6), shift: 0 },                               // Prawdziwy otwarty plac zabaw (huśtawki, zjeżdżalnia, piaskownica, ważka, wierzby i alejki V ponad kartą!)
    { pos: V(-28.6, 3.3, 56.5), look: V(-31.6, 1.7, 98.0), shift: -0.12 },                        // Aleja między rzędami garaży (blacha trapezowa, uchylony boks, zaparkowane auto)
    { pos: V(C.x + 158, 128, C.z + 228), look: V(C.x + 4, 2, C.z + 10), shift: 0 },               // Kontakt: odlot znad 2-kondygnacyjnej siedziby Osiedle 14 i Dino
  ];
  const posCurve = new THREE.CatmullRomCurve3(keys.map((k) => k.pos), false, 'centripetal', 0.5);
  const lookCurve = new THREE.CatmullRomCurve3(keys.map((k) => k.look), false, 'centripetal', 0.5);
  const N = keys.length;

  // ---------- postprocessing ----------
  // R11F_G11F_B10F keeps highlights above 1.0 for bloom at half the bandwidth
  // of RGBA16F. The canvas is opaque and no post effect reads alpha.
  const target = renderer.extensions.has('EXT_color_buffer_float')
    ? new THREE.WebGLRenderTarget(1, 1, { format: THREE.RGBFormat, type: THREE.UnsignedInt101111Type })
    : undefined;
  const composer = new EffectComposer(renderer, target);
  // Only the scene needs depth. OutputPass and FXAA swap twice per frame,
  // so the first write buffer always holds the tone-mapped sRGB image.
  composer.writeBuffer.depthBuffer = false;
  composer.writeBuffer.texture.format = THREE.RGBAFormat;
  composer.writeBuffer.texture.type = THREE.UnsignedByteType;
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(1, 1), 0.46, 0.60, 0.86);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const fxaa = new ShaderPass(FXAAShader);
  composer.addPass(fxaa);
  const finalPass = new ShaderPass(FinalShader);
  finalPass.needsSwap = false; // Writes directly to the screen.
  composer.addPass(finalPass);

  // ---------- stan ----------
  let pathT = 0;
  let curT = 0;
  let intro = reducedMotion ? 1 : 0;
  let motion = !reducedMotion;
  const pointer = new THREE.Vector2();
  const pointerS = new THREE.Vector2();
  let startMs = 0;
  let lastMs = 0;
  const tmpP = new THREE.Vector3(), tmpL = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  let shiftCur = keys[0].shift;
  let narrow = window.innerWidth < 900;
  shared.uReveal.value = reducedMotion ? 5000 : 0;
  let started = false;
  let pending = false;
  let pausedAt = null;

  function requestFrame() {
    if (!started || pending) return;
    pending = true;
    requestAnimationFrame(frame);
  }

  window.addEventListener('pointermove', (e) => {
    pointer.set((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
  });

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    narrow = w < 900;
    // Keep the 3D framebuffer within a fixed pixel budget on high-DPI screens.
    const pixels = isLow ? 1280 * 720 : 1920 * 1080;
    const scale = Math.min(window.devicePixelRatio, isLow ? 1.25 : 1.75, Math.sqrt(pixels / (w * h)));
    const width = Math.max(1, Math.round(w * scale));
    const height = Math.max(1, Math.round(h * scale));
    renderer.setSize(width, height, false);
    composer.setSize(width, height);
    // Bloom is blurred across five levels. Start at 1/3 of the scene width.
    bloom.setSize(width * 2 / 3, height * 2 / 3);
    fxaa.uniforms.resolution.value.set(1 / width, 1 / height);
    camera.aspect = w / h;
    camera.fov = w < h ? 52 : 38;
    camera.updateProjectionMatrix();
    requestFrame();
  }
  window.addEventListener('resize', resize);
  canvas.addEventListener('webglcontextrestored', () => {
    renderer.shadowMap.needsUpdate = true;
    requestFrame();
  });

  function frame() {
    pending = false;
    const now = pausedAt ?? performance.now();
    const dt = Math.min((now - lastMs) / 1000, 0.05);
    lastMs = now;
    const t = (now - startMs) / 1000;
    shared.uTime.value = t;
    finalPass.uniforms.uTime.value = t;

    if (motion) shared.uSweep.value = ((t * 95) % 1300) - 650 + C.x * 0.857 + C.z * 0.514;

    const k = motion ? 1 - Math.exp(-dt * 3.2) : 1;
    curT += (pathT - curT) * k;
    const u = THREE.MathUtils.clamp(curT / (N - 1), 0, 1);
    posCurve.getPoint(u, tmpP);
    lookCurve.getPoint(u, tmpL);

    const heroW = THREE.MathUtils.clamp(1 - curT * 1.2, 0, 1);
    if (heroW > 0) {
      const ang = (motion ? Math.sin(t * 0.07) * 0.14 : 0) * heroW;
      offset.subVectors(tmpP, tmpL).applyAxisAngle(up, ang);
      const ie = 1 - Math.pow(1 - intro, 3);
      offset.multiplyScalar(1 + (1 - ie) * 0.55 * heroW);
      offset.y += (1 - ie) * 120 * heroW;
      tmpP.copy(tmpL).add(offset);
    }

    camera.position.copy(tmpP);
    camera.lookAt(tmpL);
    if (motion) {
      pointerS.lerp(pointer, 1 - Math.exp(-dt * 2.5));
      camera.rotateY(-pointerS.x * 0.025);
      camera.rotateX(-pointerS.y * 0.015);
    }

    const seg = Math.min(N - 2, Math.floor(curT));
    const f = THREE.MathUtils.smoothstep(curT - seg, 0, 1);
    const shiftTarget = narrow ? 0 : THREE.MathUtils.lerp(keys[seg].shift, keys[seg + 1].shift, f);
    shiftCur += (shiftTarget - shiftCur) * (motion ? 1 - Math.exp(-dt * 4) : 1);
    const w = window.innerWidth, h = window.innerHeight;
    camera.setViewOffset(w, h, -shiftCur * w, 0, w, h);

    if (motion) {
      estate.update(t, dt);
      cars.update(dt);
      dust.update(t);
    }
    estate.cullTrees(camera, renderer.shadowMap.needsUpdate);
    composer.render();
    onCameraMove?.(camera.position);
    if (motion && pausedAt === null) requestFrame();
  }

  resize();

  return {
    camera,
    layout: L,
    keysCount: N,
    start() {
      startMs = lastMs = performance.now();
      started = true;
      requestFrame();
    },
    setPath(t) {
      if (pathT === t) return;
      pathT = t;
      if (pausedAt === null) requestFrame();
    },
    setPaused(paused) {
      if (paused) {
        pausedAt ??= performance.now();
      } else if (pausedAt !== null) {
        lastMs = performance.now();
        startMs += lastMs - pausedAt;
        pausedAt = null;
        requestFrame();
      }
    },
    setIntro(v) {
      if (motion) intro = v;
    },
    setReveal(r) {
      if (!motion || shared.uReveal.value === r) return;
      if (Math.min(shared.uReveal.value, r) < shadowRevealEnd) renderer.shadowMap.needsUpdate = true;
      shared.uReveal.value = r;
    },
    setMotion(on) {
      motion = on;
      requestFrame();
      if (!on) {
        shared.uSweep.value = -99999;
        renderer.shadowMap.needsUpdate = true;
        shared.uReveal.value = 5000;
        intro = 1;
      }
    },
    async warmup() {
      camera.position.copy(keys[0].pos);
      camera.lookAt(keys[0].look);
      if (renderer.compileAsync) await renderer.compileAsync(scene, camera);
    },
  };
}

function buildCars(roads, count) {
  const group = new THREE.Group();
  const rank = { primary: 4, secondary: 3, tertiary: 2, unclassified: 1, residential: 1 };
  const main = roads
    .filter((r) => rank[r.kind])
    .map((r) => {
      let len = 0;
      for (let i = 0; i < r.pts.length - 1; i++) len += Math.hypot(r.pts[i + 1][0] - r.pts[i][0], r.pts[i + 1][1] - r.pts[i][1]);
      return { ...r, len, score: rank[r.kind] * 1000 + len };
    })
    .sort((a, b) => b.score - a.score)[0];
  if (!main) return { group, update() {} };

  const pts = main.pts;
  const cum = [0];
  for (let i = 0; i < pts.length - 1; i++) cum.push(cum[i] + Math.hypot(pts[i + 1][0] - pts[i][0], pts[i + 1][1] - pts[i][1]));
  const total = cum[cum.length - 1];
  const at = (s) => {
    s = ((s % total) + total) % total;
    let i = 0;
    while (i < cum.length - 2 && cum[i + 1] < s) i++;
    const f = (s - cum[i]) / (cum[i + 1] - cum[i] || 1);
    const [x1, z1] = pts[i], [x2, z2] = pts[i + 1];
    return { x: x1 + (x2 - x1) * f, z: z1 + (z2 - z1) * f, a: Math.atan2(z2 - z1, x2 - x1) };
  };

  const variants = createVehicleVariants();
  const vList = [variants.hatch, variants.wagon, variants.hatch, variants.van];
  const body = new THREE.MeshPhysicalMaterial({ color: 0xd9dce2, metalness: 1, roughness: 0.14, clearcoat: 1 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x050609, metalness: 1, roughness: 0.04, clearcoat: 1 });
  const tire = new THREE.MeshStandardMaterial({ color: 0x111216, roughness: 0.9, metalness: 0.1 });
  const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color().setScalar(5.5), toneMapped: false });
  const tail = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.5, 1.6), toneMapped: false });
  const lampGeo = new THREE.SphereGeometry(0.11, 8, 8);

  const list = [];
  for (let i = 0; i < count; i++) {
    const vg = vList[i % vList.length];
    const car = new THREE.Group();
    const b = new THREE.Mesh(vg.bodyGeo, body);
    const c = new THREE.Mesh(vg.cabGeo, glass);
    const w = new THREE.Mesh(vg.wheelGeo, tire);
    car.add(b, c, w);
    const frontX = i % 4 === 3 ? 2.55 : 2.15;
    for (const z of [-0.62, 0.62]) {
      const l = new THREE.Mesh(lampGeo, lamp);
      l.position.set(frontX, 0.56, z);
      const tl = new THREE.Mesh(lampGeo, tail);
      tl.position.set(-frontX, 0.60, z);
      tl.scale.setScalar(0.7);
      car.add(l, tl);
    }
    const dir = i % 2 ? 1 : -1;
    list.push({ car, s: (total / count) * i, v: (11 + (i % 3) * 2.5) * dir, dir });
    group.add(car);
  }
  return {
    group,
    update(dt) {
      for (const c of list) {
        c.s += c.v * dt;
        const p = at(c.s);
        const side = 2.0 * c.dir;
        c.car.position.set(p.x - Math.sin(p.a) * side, 0.18, p.z + Math.cos(p.a) * side);
        c.car.rotation.y = -(p.a + (c.dir < 0 ? Math.PI : 0));
      }
    },
  };
}

function buildDust(C, count) {
  const g = new THREE.BufferGeometry();
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    pos[i * 3] = C.x + (Math.random() - 0.5) * 420;
    pos[i * 3 + 1] = Math.random() * 60;
    pos[i * 3 + 2] = C.z + (Math.random() - 0.5) * 420;
    seed[i] = Math.random();
  }
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uPx: { value: Math.min(window.devicePixelRatio, 2) } },
    vertexShader: /* glsl */ `
      attribute float aSeed; uniform float uTime; uniform float uPx; varying float vA;
      void main(){
        vec3 p = position;
        p.x += sin(uTime * 0.15 + aSeed * 40.0) * 3.0;
        p.y += mod(uTime * (0.4 + aSeed * 0.6) + aSeed * 60.0, 60.0);
        p.y = mod(p.y, 60.0);
        p.z += cos(uTime * 0.12 + aSeed * 30.0) * 3.0;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (1.0 + aSeed * 1.8) * uPx * (115.0 / -mv.z);
        vA = 0.28 * smoothstep(0.0, 8.0, p.y) * (1.0 - smoothstep(40.0, 60.0, p.y));
      }`,
    fragmentShader: /* glsl */ `
      varying float vA;
      void main(){
        float d = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(vec3(0.9, 0.94, 1.0), vA * smoothstep(0.5, 0.0, d));
      }`,
  });
  const points = new THREE.Points(g, mat);
  points.frustumCulled = false;
  return { points, update: (t) => (mat.uniforms.uTime.value = t) };
}

export { PLINTH };
