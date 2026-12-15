// Renderer, światło, przelot kamery sterowany przewijaniem, postprocessing.
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { buildEstate, PLINTH } from './estate.js';
import { shared } from './shaders.js';

const FinalShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uGrain: { value: 0.05 }, uVignette: { value: 1.0 } },
  vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime; uniform float uGrain; uniform float uVignette;
    varying vec2 vUv;
    float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main(){
      vec2 c = vUv - 0.5;
      float r2 = dot(c, c);
      // delikatna aberracja chromatyczna przy krawędziach
      vec2 off = c * r2 * 0.012;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + off).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - off).b;
      // czerń i srebro: lekka desaturacja w stronę chłodnej szarości
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(col, vec3(l) * vec3(0.97, 0.99, 1.03), 0.85);
      col *= 1.0 - smoothstep(0.18, 0.75, r2 * 1.6) * 0.55 * uVignette;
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
  box(14, 6, [0, 12, 0], 2.2); // górny softbox
  box(2.2, 14, [-10, 4, 5], 5.5); // pasy boczne, dają srebrne "rysy" światła
  box(1.6, 14, [10, 3, -6], 3.5);
  box(16, 1.2, [0, 2.5, -11], 2.5);
  box(16, 1.2, [3, 1.2, 11], 1.4);
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(s, 0.035).texture;
  pm.dispose();
  return tex;
}

export function createWorld(canvas, { quality = 'high', reducedMotion = false } = {}) {
  const isLow = quality === 'low';
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', alpha: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, isLow ? 1.25 : 1.75));
  renderer.setSize(window.innerWidth, window.innerHeight, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.localClippingEnabled = true;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x000000);
  scene.fog = new THREE.FogExp2(0x000000, 0.0009);
  scene.environment = softboxEnvironment(renderer);

  const camera = new THREE.PerspectiveCamera(38, window.innerWidth / window.innerHeight, 0.3, 4000);

  // Makieta
  const estate = buildEstate({ quality });
  scene.add(estate.root);
  const L = estate.layout;
  const C = new THREE.Vector3(L.estateCenter[0], 0, L.estateCenter[1]);
  shared.uOrigin.value.set(C.x, C.z);

  // Światło
  scene.add(new THREE.HemisphereLight(0xdfe6ff, 0x050505, 0.35));
  const sun = new THREE.DirectionalLight(0xffffff, 2.6);
  sun.position.set(C.x - 160, 190, C.z - 120);
  sun.target.position.copy(C);
  sun.castShadow = true;
  sun.shadow.mapSize.setScalar(isLow ? 2048 : 4096);
  const sc = sun.shadow.camera;
  sc.left = -230; sc.right = 230; sc.top = 230; sc.bottom = -230; sc.near = 10; sc.far = 600;
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.35;
  scene.add(sun, sun.target);
  const rimLight = new THREE.DirectionalLight(0xcfd8ff, 1.1);
  rimLight.position.set(C.x + 200, 80, C.z + 220);
  scene.add(rimLight);

  // Samochody na głównej drodze (światła reflektorów łapią bloom)
  const cars = buildCars(L.roads, isLow ? 4 : 8);
  scene.add(cars.group);

  // Unoszący się pył w świetle
  const dust = buildDust(C, isLow ? 600 : 1400);
  scene.add(dust.points);

  // ---------- trasa przelotu ----------
  const gap = L.gaps[Math.min(1, L.gaps.length - 1)] || { north: [C.x, C.z - 50], south: [C.x, C.z + 30] };
  const gMid = [(gap.north[0] + gap.south[0]) / 2, (gap.north[1] + gap.south[1]) / 2];
  const pg = L.playground;
  const lane = [...L.lanes].sort((a, b) => Math.abs(a.x - pg[0]) - Math.abs(b.x - pg[0]))[0] || { x: C.x, z0: C.z + 50, z1: C.z + 110 };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);

  // Każdy punkt odpowiada jednej sekcji strony. shift: przesunięcie kadru (tekst po lewej/prawej).
  const keys = [
    { pos: V(C.x - 245, 192, C.z + 305), look: V(C.x + 12, 0, C.z + 10), shift: 0.14 }, // Start: cała makieta
    { pos: V(C.x - 165, 92, C.z - 150), look: V(C.x + 5, 0, C.z + 5), shift: 0.17 }, // O nas: bloki z lotu ptaka
    { pos: V(gap.north[0] - 4, 15, gap.north[1] - 58), look: V(gap.north[0], 7, gap.north[1] + 6), shift: -0.15 }, // Osiedle: podejście
    { pos: V(gMid[0], 7.4, gMid[1] - 6), look: V(gap.south[0], 4.6, gap.south[1] + 34), shift: 0.06 }, // Między blokami
    { pos: V(pg[0] - 15, 6.5, pg[1] - 14), look: V(pg[0] + 1, 0.8, pg[1] + 1), shift: 0 }, // Plac zabaw
    { pos: V(lane.x, 3.6, lane.z0 + (lane.z1 - lane.z0) * 0.4), look: V(lane.x + 0.5, 2.2, lane.z1 + 25), shift: -0.12 }, // Między garażami
    { pos: V(C.x + 175, 150, C.z + 255), look: V(C.x, 0, C.z - 5), shift: 0 }, // Kontakt: odlot
  ];
  const posCurve = new THREE.CatmullRomCurve3(keys.map((k) => k.pos), false, 'centripetal', 0.5);
  const lookCurve = new THREE.CatmullRomCurve3(keys.map((k) => k.look), false, 'centripetal', 0.5);
  const N = keys.length;

  // ---------- postprocessing ----------
  const size = new THREE.Vector2(window.innerWidth, window.innerHeight);
  const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: isLow ? 0 : 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.55, 0.65, 0.82);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const finalPass = new ShaderPass(FinalShader);
  composer.addPass(finalPass);

  // ---------- stan ----------
  let pathT = 0; // docelowa pozycja na trasie (0..N-1)
  let curT = 0;
  let intro = reducedMotion ? 1 : 0; // 0..1 animacja wejścia
  let motion = !reducedMotion;
  const pointer = new THREE.Vector2();
  const pointerS = new THREE.Vector2();
  let startMs = 0;
  let lastMs = 0;
  const tmpP = new THREE.Vector3(), tmpL = new THREE.Vector3();
  let shiftCur = keys[0].shift;
  let narrow = window.innerWidth < 900;
  shared.uReveal.value = reducedMotion ? 5000 : 0;

  window.addEventListener('pointermove', (e) => {
    pointer.set((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
  });

  function resize() {
    const w = window.innerWidth, h = window.innerHeight;
    narrow = w < 900;
    renderer.setSize(w, h, false);
    composer.setSize(w, h);
    camera.aspect = w / h;
    camera.fov = w < h ? 52 : 38;
    camera.updateProjectionMatrix();
  }
  window.addEventListener('resize', resize);

  function frame() {
    const now = performance.now();
    const dt = Math.min((now - lastMs) / 1000, 0.05);
    lastMs = now;
    const t = (now - startMs) / 1000;
    shared.uTime.value = t;
    finalPass.uniforms.uTime.value = t;

    // połysk przesuwający się po makiecie co kilka sekund
    if (motion) shared.uSweep.value = ((t * 95) % 1300) - 650 + C.x * 0.857 + C.z * 0.514;

    // płynne podążanie za przewijaniem
    const k = motion ? 1 - Math.exp(-dt * 3.2) : 1;
    curT += (pathT - curT) * k;
    const u = THREE.MathUtils.clamp(curT / (N - 1), 0, 1);
    posCurve.getPoint(u, tmpP);
    lookCurve.getPoint(u, tmpL);

    // w kadrze startowym: wolny obrót wokół makiety + najazd podczas intro
    const heroW = THREE.MathUtils.clamp(1 - curT * 1.2, 0, 1);
    if (heroW > 0) {
      const ang = (motion ? Math.sin(t * 0.07) * 0.14 : 0) * heroW;
      const off = tmpP.clone().sub(tmpL);
      off.applyAxisAngle(new THREE.Vector3(0, 1, 0), ang);
      const ie = 1 - Math.pow(1 - intro, 3);
      off.multiplyScalar(1 + (1 - ie) * 0.55 * heroW);
      off.y += (1 - ie) * 120 * heroW;
      tmpP.copy(tmpL).add(off);
    }

    camera.position.copy(tmpP);
    camera.lookAt(tmpL);
    if (motion) {
      pointerS.lerp(pointer, 1 - Math.exp(-dt * 2.5));
      camera.rotateY(-pointerS.x * 0.025);
      camera.rotateX(-pointerS.y * 0.015);
    }

    // przesunięcie kadru, żeby makieta nie chowała się pod tekstem
    const seg = Math.min(N - 2, Math.floor(curT));
    const f = THREE.MathUtils.smoothstep(curT - seg, 0, 1);
    const shiftTarget = narrow ? 0 : THREE.MathUtils.lerp(keys[seg].shift, keys[seg + 1].shift, f);
    shiftCur += (shiftTarget - shiftCur) * (1 - Math.exp(-dt * 4));
    const w = window.innerWidth, h = window.innerHeight;
    camera.setViewOffset(w, h, -shiftCur * w, 0, w, h);

    estate.update(t, dt);
    if (motion) {
      cars.update(dt);
      dust.update(t);
    }
    composer.render();
    requestAnimationFrame(frame);
  }

  resize();

  return {
    camera,
    layout: L,
    keysCount: N,
    center: C,
    start() {
      startMs = lastMs = performance.now();
      requestAnimationFrame(frame);
    },
    setPath(t) {
      pathT = THREE.MathUtils.clamp(t, 0, N - 1);
    },
    setIntro(v) {
      intro = v;
    },
    setReveal(r) {
      shared.uReveal.value = r;
    },
    setMotion(on) {
      motion = on;
      if (!on) {
        shared.uSweep.value = -99999;
        shared.uReveal.value = 5000;
        intro = 1;
      }
    },
    // kompilacja shaderów przed pierwszą klatką (bez szarpnięcia przy starcie)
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

  const body = new THREE.MeshPhysicalMaterial({ color: 0xd9dce0, metalness: 1, roughness: 0.15, clearcoat: 1 });
  const glass = new THREE.MeshPhysicalMaterial({ color: 0x050505, metalness: 1, roughness: 0.05 });
  const lamp = new THREE.MeshBasicMaterial({ color: new THREE.Color().setScalar(6), toneMapped: false });
  const tail = new THREE.MeshBasicMaterial({ color: new THREE.Color(1.4, 1.4, 1.5), toneMapped: false });
  const bodyGeo = new THREE.BoxGeometry(4.3, 0.8, 1.8);
  const cabGeo = new THREE.BoxGeometry(2.3, 0.6, 1.6);
  const lampGeo = new THREE.SphereGeometry(0.13, 8, 8);

  const list = [];
  for (let i = 0; i < count; i++) {
    const car = new THREE.Group();
    const b = new THREE.Mesh(bodyGeo, body);
    b.position.y = 0.75;
    b.castShadow = true;
    const c = new THREE.Mesh(cabGeo, glass);
    c.position.set(-0.3, 1.45, 0);
    car.add(b, c);
    for (const z of [-0.6, 0.6]) {
      const l = new THREE.Mesh(lampGeo, lamp);
      l.position.set(2.17, 0.8, z);
      const tl = new THREE.Mesh(lampGeo, tail);
      tl.position.set(-2.17, 0.85, z);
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
        const side = 1.9 * c.dir;
        c.car.position.set(p.x - Math.sin(p.a) * side, 0.07, p.z + Math.cos(p.a) * side);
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
        p.y += mod(uTime * (0.4 + aSeed * 0.6) + aSeed * 60.0, 60.0) - 30.0 + 30.0;
        p.y = mod(p.y, 60.0);
        p.z += cos(uTime * 0.12 + aSeed * 30.0) * 3.0;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = (1.0 + aSeed * 2.0) * uPx * (120.0 / -mv.z);
        vA = 0.35 * smoothstep(0.0, 8.0, p.y) * (1.0 - smoothstep(40.0, 60.0, p.y));
      }`,
    fragmentShader: /* glsl */ `
      varying float vA;
      void main(){
        float d = length(gl_PointCoord - 0.5);
        gl_FragColor = vec4(vec3(0.9, 0.93, 1.0), vA * smoothstep(0.5, 0.0, d));
      }`,
  });
  const points = new THREE.Points(g, mat);
  points.frustumCulled = false;
  return { points, update: (t) => (mat.uniforms.uTime.value = t) };
}

export { PLINTH };
