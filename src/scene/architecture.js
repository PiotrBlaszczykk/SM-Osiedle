// Realistyczna geometria architektoniczna 3D: bloki z balkonami, wnękami okiennymi, klatkami i detalami dachów,
// szeregi garaży z prawdziwymi boksami i ryflowanymi bramami, domy jednorodzinne z kominami i Dino z panelami PV.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchMaterial, edgeMaterial, revealDepthMaterial } from './shaders.js';

function strip(g) {
  const ng = g.index ? g.toNonIndexed() : g;
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', ng.attributes.position);
  if (!ng.attributes.normal) ng.computeVertexNormals();
  out.setAttribute('normal', ng.attributes.normal);
  return out;
}

function extrudePoly(r, h, y0 = 0) {
  const shape = new THREE.Shape(r.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  if (y0) g.translate(0, y0, 0);
  return strip(g);
}

// Tworzy obrys ściany attyki (pusty w środku) dla realnie zagłębionego dachu
function parapetPoly(r, h, y0, inset = 0.38) {
  const cx = r.reduce((s, p) => s + p[0], 0) / r.length;
  const cz = r.reduce((s, p) => s + p[1], 0) / r.length;
  const shape = new THREE.Shape(r.map(([x, z]) => new THREE.Vector2(x, -z)));
  const inner = r.map(([x, z]) => {
    const dx = x - cx, dz = z - cz;
    const len = Math.hypot(dx, dz) || 1;
    const k = Math.max(0.2, (len - inset) / len);
    return new THREE.Vector2(cx + dx * k, -(cz + dz * k));
  });
  const hole = new THREE.Path(inner);
  shape.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  g.translate(0, y0, 0);
  return strip(g);
}

// Dach dwuspadowy z okapem i kalenicą
function gableRoofGeo(o, eave, pitch = 0.44, over = 0.55) {
  const hw = o.w / 2 + over, hd = o.d / 2 + over;
  const ridge = eave + (o.d / 2) * pitch * 2;
  const c = Math.cos(o.a), s = Math.sin(o.a);
  const P = (u, v, y) => [o.cx + u * c - v * s, y, o.cz + u * s + v * c];
  const A = P(-hw, -hd, eave), B = P(hw, -hd, eave), C = P(hw, hd, eave), D = P(-hw, hd, eave);
  const R1 = P(-hw, 0, ridge), R2 = P(hw, 0, ridge);
  const tris = [[A, B, R2], [A, R2, R1], [C, D, R1], [C, R1, R2], [D, A, R1], [B, C, R2], [A, D, C], [A, C, B]];
  const center = [o.cx, eave + (ridge - eave) * 0.3, o.cz];
  const pos = [];
  for (let [p, q, t] of tris) {
    const e1 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], e2 = [t[0] - p[0], t[1] - p[1], t[2] - p[2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const m = [(p[0] + q[0] + t[0]) / 3 - center[0], (p[1] + q[1] + t[1]) / 3 - center[1], (p[2] + q[2] + t[2]) / 3 - center[2]];
    if (n[0] * m[0] + n[1] * m[1] + n[2] * m[2] < 0) [q, t] = [t, q];
    pos.push(...p, ...q, ...t);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return { geo: strip(g), ridge };
}

// Generator macierzy do szybkiego instancjonowania detali architektonicznych w lokalnym układzie OBB budynku
function makePlacer(o) {
  const c = Math.cos(o.a), s = Math.sin(o.a);
  const qBase = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -o.a);
  const tmpQ = new THREE.Quaternion();
  const tmpS = new THREE.Vector3();
  const tmpP = new THREE.Vector3();
  return (u, y, v, sx, sy, sz, rotX = 0, rotY = 0) => {
    tmpP.set(o.cx + u * c - v * s, y, o.cz + u * s + v * c);
    tmpQ.copy(qBase);
    if (rotY) tmpQ.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY));
    if (rotX) tmpQ.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), rotX));
    tmpS.set(sx, sy, sz);
    return new THREE.Matrix4().compose(tmpP, tmpQ, tmpS);
  };
}

const rand = (seed) => {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
};

export function buildArchitecture({ blocks, garages, houses, other, garageRows, quality = 'high' }) {
  const group = new THREE.Group();
  const depthMat = revealDepthMaterial();
  const high = quality !== 'low';

  // ---------- Materiały PBR (czarno-srebrna paleta architektoniczna) ----------
  const facadeMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({
      color: 0xd0d4dc,
      metalness: 0.74,
      roughness: 0.36,
      clearcoat: 0.35,
      clearcoatRoughness: 0.28,
      envMapIntensity: 1.2,
      side: THREE.DoubleSide,
    }),
    { mode: 'facade', sweep: 0.55, aoHeight: 2.3, aoStrength: 0.52 }
  );

  const trimMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({
      color: 0xecf0f7,
      metalness: 0.96,
      roughness: 0.16,
      clearcoat: 0.92,
      clearcoatRoughness: 0.1,
      envMapIntensity: 1.5,
    }),
    { sweep: 0.72, aoHeight: 1.2, aoStrength: 0.3 }
  );

  const darkMetalMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({
      color: 0x292d35,
      metalness: 0.88,
      roughness: 0.28,
      clearcoat: 0.45,
      clearcoatRoughness: 0.22,
      envMapIntensity: 1.35,
    }),
    { sweep: 0.42, aoHeight: 1.4, aoStrength: 0.45 }
  );

  const glassMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({
      color: 0x05070b,
      metalness: 1.0,
      roughness: 0.04,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 2.0,
    }),
    { sweep: 0.65, rim: 1.2 }
  );

  const litGlassMat = patchMaterial(
    new THREE.MeshStandardMaterial({
      color: 0xe6edf8,
      emissive: new THREE.Color(0xcbd7ee),
      emissiveIntensity: 0.85,
      metalness: 0.25,
      roughness: 0.18,
    }),
    { sweep: 0.25, rim: 1.0 }
  );

  const roofMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({
      color: 0x2c3037,
      metalness: 0.42,
      roughness: 0.64,
      clearcoat: 0.15,
    }),
    { mode: 'roof', sweep: 0.24 }
  );

  const gableRoofMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({
      color: 0x525864,
      metalness: 0.78,
      roughness: 0.34,
      clearcoat: 0.38,
      side: THREE.DoubleSide,
    }),
    { mode: 'roof', sweep: 0.48 }
  );

  const glowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(3.4, 3.6, 4.1),
    toneMapped: false,
  });

  // Zbiorniki na bazowe bryły
  const facadeGeos = [];
  const roofGeos = [];
  const gableGeos = [];

  // Zbiorniki macierzy instancji (każda kategoria = 1 draw call dla tysięcy detali 3D!)
  const trimBoxes = [];
  const darkBoxes = [];
  const concreteBoxes = [];
  const glassBoxes = [];
  const litBoxes = [];
  const glowBoxes = [];

  const BLOCK_H = 11.4; // 4 kondygnacje (parter + 3 piętra) + cokół

  // ---------- 1. BLOKI MIESZKALNE (ul. Osiedle 1–12) ----------
  blocks.forEach((b, bi) => {
    const rnd = rand(1000 + bi * 97);
    facadeGeos.push(extrudePoly(b.r, BLOCK_H));
    // Attyka + lekko zagłębiony dach
    facadeGeos.push(parapetPoly(b.r, 0.56, BLOCK_H, 0.42));
    roofGeos.push(extrudePoly(b.r, 0.08, BLOCK_H - 0.02));

    const o = b.o;
    const place = makePlacer(o);
    const halfW = o.w / 2;
    const halfD = o.d / 2;
    const westSign = -Math.sin(o.a) < 0 ? 1 : -1;
    const eastSign = -westSign;

    // Obróbka blacharska attyki (srebrna listwa po obwodzie dachu)
    trimBoxes.push(place(0, BLOCK_H + 0.58, halfD - 0.2, o.w + 0.14, 0.09, 0.46));
    trimBoxes.push(place(0, BLOCK_H + 0.58, -halfD + 0.2, o.w + 0.14, 0.09, 0.46));
    trimBoxes.push(place(halfW - 0.2, BLOCK_H + 0.58, 0, 0.46, 0.09, o.d + 0.14));
    trimBoxes.push(place(-halfW + 0.2, BLOCK_H + 0.58, 0, 0.46, 0.09, o.d + 0.14));

    // Kominy wentylacyjne + nadbudówka wyłazu dachowego + maszt antenowy
    const chimCount = Math.max(2, Math.floor(o.w / 5.5));
    for (let k = 0; k < chimCount; k++) {
      const u = -halfW + 2.5 + ((o.w - 5.0) * (k + 0.5)) / chimCount;
      concreteBoxes.push(place(u, BLOCK_H + 0.65, 0.4 * westSign, 1.35, 1.3, 0.68));
      darkBoxes.push(place(u, BLOCK_H + 1.35, 0.4 * westSign, 1.5, 0.1, 0.82));
      trimBoxes.push(place(u, BLOCK_H + 1.44, 0.4 * westSign, 1.15, 0.06, 0.52));
    }
    // Wyłaz dachowy / wentylatornia
    concreteBoxes.push(place(0, BLOCK_H + 0.52, -1.6 * westSign, 2.6, 1.05, 2.2));
    darkBoxes.push(place(0, BLOCK_H + 1.08, -1.6 * westSign, 2.8, 0.08, 2.4));
    // Smukły maszt antenowy na dachu
    if (bi % 2 === 0) {
      trimBoxes.push(place(halfW - 3.2, BLOCK_H + 1.9, 0.2, 0.06, 3.6, 0.06));
      trimBoxes.push(place(halfW - 3.2, BLOCK_H + 3.2, 0.2, 0.9, 0.04, 0.04));
      trimBoxes.push(place(halfW - 3.2, BLOCK_H + 2.7, 0.2, 0.65, 0.04, 0.04));
    }

    // Gzymsy międzykondygnacyjne (subtelne poziome listwy na elewacji)
    for (const fy of [0.96, BLOCK_H - 0.15]) {
      trimBoxes.push(place(0, fy, halfD + 0.04, o.w + 0.06, 0.1, 0.1));
      trimBoxes.push(place(0, fy, -halfD - 0.04, o.w + 0.06, 0.1, 0.1));
    }

    // Okna 3D, balkony (od zachodu) i klatki schodowe (od wschodu)
    const baySpacing = 3.05;
    const bays = Math.max(3, Math.floor((o.w - 2.0) / baySpacing));
    const startU = -((bays - 1) * baySpacing) / 2;
    const floors = [1.55, 4.15, 6.75, 9.35];

    // Środkowy bay na wschodniej elewacji = klatka schodowa
    const stairBay = Math.floor(bays / 2);

    for (let i = 0; i < bays; i++) {
      const u = startU + i * baySpacing;

      // --- ELEWACJA ZACHODNIA: okna 3D + prawdziwe balkony 3D ---
      const hasBalcony = i % 2 === 1;
      for (let f = 0; f < floors.length; f++) {
        const y = floors[f];
        const vFace = westSign * halfD;

        if (hasBalcony && f > 0) {
          // Płyta balkonowa wysunięta o 1.25 m
          const bDepth = 1.22;
          const bWidth = 2.65;
          const vMid = westSign * (halfD + bDepth / 2);
          const vOuter = westSign * (halfD + bDepth - 0.05);
          concreteBoxes.push(place(u, y - 0.32, vMid, bWidth, 0.18, bDepth));
          // Ścianki boczne / barierka z poziomą poręczą chromowaną i pionowymi słupkami
          trimBoxes.push(place(u, y + 0.72, vOuter, bWidth + 0.04, 0.06, 0.06));
          trimBoxes.push(place(u, y - 0.14, vOuter, bWidth, 0.05, 0.05));
          // Półprzezroczysta ciemna płyta osłonowa balustrady
          darkBoxes.push(place(u, y + 0.28, vOuter - westSign * 0.03, bWidth - 0.14, 0.72, 0.05));
          // Słupki boczne balustrady
          for (const du of [-bWidth / 2 + 0.06, 0, bWidth / 2 - 0.06]) {
            trimBoxes.push(place(u + du, y + 0.29, vOuter, 0.05, 0.86, 0.05));
          }
          // Boczne ramy balkonu
          trimBoxes.push(place(u - bWidth / 2 + 0.04, y + 0.72, vMid, 0.05, 0.06, bDepth));
          trimBoxes.push(place(u + bWidth / 2 - 0.04, y + 0.72, vMid, 0.05, 0.06, bDepth));
          darkBoxes.push(place(u - bWidth / 2 + 0.04, y + 0.28, vMid, 0.05, 0.72, bDepth - 0.08));
          darkBoxes.push(place(u + bWidth / 2 - 0.04, y + 0.28, vMid, 0.05, 0.72, bDepth - 0.08));

          // Drzwi balkonowe + okno (szkło + rama + szpros)
          const isLit = rnd() > 0.9;
          (isLit ? litBoxes : glassBoxes).push(place(u, y + 0.68, vFace + westSign * 0.04, 1.92, 1.88, 0.08));
          trimBoxes.push(place(u, y + 1.62, vFace + westSign * 0.08, 2.02, 0.08, 0.12));
          trimBoxes.push(place(u - 0.98, y + 0.68, vFace + westSign * 0.08, 0.08, 1.94, 0.12));
          trimBoxes.push(place(u + 0.98, y + 0.68, vFace + westSign * 0.08, 0.08, 1.94, 0.12));
          trimBoxes.push(place(u + 0.15, y + 0.68, vFace + westSign * 0.08, 0.06, 1.88, 0.1));
        } else {
          // Okno 3D z parapetem, ramą i podziałem (szprosem)
          const winW = 1.72, winH = 1.38;
          const wy = y + 0.86;
          const isLit = rnd() > 0.91;
          (isLit ? litBoxes : glassBoxes).push(place(u, wy, vFace + westSign * 0.03, winW, winH, 0.07));
          // Parapet zewnętrzny (srebrny)
          trimBoxes.push(place(u, wy - winH / 2 - 0.04, vFace + westSign * 0.11, winW + 0.22, 0.08, 0.22));
          // Nadproże i boki ościeżnicy
          trimBoxes.push(place(u, wy + winH / 2 + 0.03, vFace + westSign * 0.07, winW + 0.12, 0.07, 0.12));
          trimBoxes.push(place(u - winW / 2 - 0.03, wy, vFace + westSign * 0.07, 0.07, winH + 0.1, 0.12));
          trimBoxes.push(place(u + winW / 2 + 0.03, wy, vFace + westSign * 0.07, 0.07, winH + 0.1, 0.12));
          // Pionowy słupek okna
          trimBoxes.push(place(u, wy, vFace + westSign * 0.07, 0.055, winH, 0.1));
        }
      }

      // --- ELEWACJA WSCHODNIA: wejście do klatki z daszkiem + pionowe przeszklenie + okna ---
      const vEast = eastSign * halfD;
      if (i === stairBay) {
        // Daszek wejściowy nad klatką + ścianki boczne + schodki + drzwi + lampa LED
        concreteBoxes.push(place(u, 2.58, vEast + eastSign * 0.82, 2.6, 0.16, 1.65));
        trimBoxes.push(place(u, 2.6, vEast + eastSign * 1.64, 2.64, 0.18, 0.06));
        concreteBoxes.push(place(u - 1.24, 1.3, vEast + eastSign * 0.72, 0.12, 2.55, 1.4));
        concreteBoxes.push(place(u + 1.24, 1.3, vEast + eastSign * 0.72, 0.12, 2.55, 1.4));
        // Schodki wejściowe
        concreteBoxes.push(place(u, 0.14, vEast + eastSign * 0.65, 2.35, 0.28, 1.3));
        concreteBoxes.push(place(u, 0.07, vEast + eastSign * 1.45, 2.35, 0.14, 0.4));
        // Drzwi klatki z przeszkleniem i podświetleniem
        darkBoxes.push(place(u, 1.22, vEast + eastSign * 0.05, 1.6, 2.15, 0.1));
        glassBoxes.push(place(u, 1.38, vEast + eastSign * 0.09, 0.9, 1.4, 0.05));
        glowBoxes.push(place(u, 2.42, vEast + eastSign * 0.55, 0.55, 0.06, 0.14));

        // Pionowy pas przeszklenia klatki schodowej (3 piętra)
        litBoxes.push(place(u, 6.9, vEast + eastSign * 0.04, 1.55, 7.6, 0.07));
        trimBoxes.push(place(u - 0.8, 6.9, vEast + eastSign * 0.08, 0.09, 7.7, 0.14));
        trimBoxes.push(place(u + 0.8, 6.9, vEast + eastSign * 0.08, 0.09, 7.7, 0.14));
        for (const ty of [3.2, 4.9, 6.6, 8.3, 10.0, 10.75]) {
          trimBoxes.push(place(u, ty, vEast + eastSign * 0.09, 1.66, 0.08, 0.15));
        }
      } else {
        for (let f = 0; f < floors.length; f++) {
          const wy = floors[f] + 0.86;
          const winW = 1.68, winH = 1.36;
          const isLit = rnd() > 0.91;
          (isLit ? litBoxes : glassBoxes).push(place(u, wy, vEast + eastSign * 0.03, winW, winH, 0.07));
          trimBoxes.push(place(u, wy - winH / 2 - 0.04, vEast + eastSign * 0.11, winW + 0.22, 0.08, 0.22));
          trimBoxes.push(place(u, wy + winH / 2 + 0.03, vEast + eastSign * 0.07, winW + 0.12, 0.07, 0.12));
          trimBoxes.push(place(u - winW / 2 - 0.03, wy, vEast + eastSign * 0.07, 0.07, winH + 0.1, 0.12));
          trimBoxes.push(place(u + winW / 2 + 0.03, wy, vEast + eastSign * 0.07, 0.07, winH + 0.1, 0.12));
          trimBoxes.push(place(u, wy, vEast + eastSign * 0.07, 0.055, winH, 0.1));
        }
      }
    }

    // Okienka piwniczne w cokole (na obu długich elewacjach)
    for (let i = 0; i < bays; i++) {
      if (i === stairBay) continue;
      const u = startU + i * baySpacing;
      darkBoxes.push(place(u, 0.52, westSign * (halfD + 0.03), 1.0, 0.42, 0.08));
      darkBoxes.push(place(u, 0.52, eastSign * (halfD + 0.03), 1.0, 0.42, 0.08));
    }
  });

  // ---------- 2. SZEREGI GARAŻY (3 równoległe rzędy, środkowy dwustronny!) ----------
  const sortedGarages = [...garageRows].sort((a, b) => a.cx - b.cx);
  const middleGarageId = sortedGarages.length >= 3 ? sortedGarages[1].id : null;
  const westGarageId = sortedGarages.length >= 1 ? sortedGarages[0].id : null;
  const eastGarageId = sortedGarages.length >= 3 ? sortedGarages[sortedGarages.length - 1].id : null;

  const GAR_H = 2.82;
  garages.forEach((b) => {
    facadeGeos.push(extrudePoly(b.r, GAR_H));
    const o = b.o;
    const place = makePlacer(o);
    const halfW = o.w / 2;
    const halfD = o.d / 2;
    const westSign = -Math.sin(o.a) < 0 ? 1 : -1;
    const eastSign = -westSign;

    const isDouble = b.id === middleGarageId || o.d > 9.5;
    const faces = isDouble
      ? [westSign, eastSign]
      : b.id === westGarageId
      ? [eastSign]
      : b.id === eastGarageId
      ? [westSign]
      : [eastSign];

    // Płyta dachowa z okapem + srebrna obróbka blacharska / rynna
    roofGeos.push(extrudePoly(b.r, 0.14, GAR_H));
    for (const sgn of [westSign, eastSign]) {
      trimBoxes.push(place(0, GAR_H + 0.12, sgn * (halfD + 0.12), o.w + 0.3, 0.16, 0.24));
    }
    if (isDouble) {
      // Środkowa attyka dzieląca dwustronny szereg garaży (jak na satelicie!)
      concreteBoxes.push(place(0, GAR_H + 0.26, 0, o.w + 0.1, 0.34, 0.32));
      trimBoxes.push(place(0, GAR_H + 0.45, 0, o.w + 0.16, 0.07, 0.38));
    }

    // Indywidualne boksy garażowe co ~3.15 m z filarami i ryflowanymi bramami 3D
    const bayW = 3.15;
    const bays = Math.max(2, Math.floor((o.w - 0.6) / bayW));
    const actualBayW = (o.w - 0.5) / bays;
    const u0 = -o.w / 2 + 0.25;

    for (const sgn of faces) {
      const vFace = sgn * halfD;
      // Filary między boksami + rynny spustowe
      for (let i = 0; i <= bays; i++) {
        const uEdge = u0 + i * actualBayW;
        concreteBoxes.push(place(uEdge, GAR_H / 2, vFace + sgn * 0.14, 0.26, GAR_H, 0.28));
        if (i % 4 === 0) {
          trimBoxes.push(place(uEdge + 0.14, GAR_H / 2, vFace + sgn * 0.24, 0.08, GAR_H, 0.08));
        }
      }

      // Bramy garażowe 3D (rama + panel + poziome przetłoczenia + klamka + lampka nad wybranymi)
      for (let i = 0; i < bays; i++) {
        const uMid = u0 + (i + 0.5) * actualBayW;
        const doorW = actualBayW - 0.42;
        const doorH = 2.18;
        // Ościeżnica bramy
        trimBoxes.push(place(uMid, doorH + 0.05, vFace + sgn * 0.09, doorW + 0.12, 0.09, 0.14));
        // Płyta bramy uchylnej (ciemny grafitowy metal)
        darkBoxes.push(place(uMid, doorH / 2, vFace + sgn * 0.03, doorW, doorH, 0.08));
        // Prawdziwe poziome żebra/ryfle 3D na bramie
        const ribCount = high ? 6 : 4;
        for (let r = 0; r < ribCount; r++) {
          const ry = 0.24 + (r * (doorH - 0.42)) / (ribCount - 1);
          trimBoxes.push(place(uMid, ry, vFace + sgn * 0.075, doorW - 0.12, 0.045, 0.045));
        }
        // Klamka
        trimBoxes.push(place(uMid, 0.96, vFace + sgn * 0.11, 0.18, 0.06, 0.07));
        // Lampa nad co 3. boksem (subtelny blask w alejce)
        if (i % 3 === 1) {
          darkBoxes.push(place(uMid, GAR_H - 0.24, vFace + sgn * 0.14, 0.26, 0.14, 0.14));
          glowBoxes.push(place(uMid, GAR_H - 0.28, vFace + sgn * 0.16, 0.2, 0.06, 0.08));
        }
        // Dylatacja dachu między boksami
        darkBoxes.push(place(u0 + i * actualBayW, GAR_H + 0.16, 0, 0.08, 0.06, o.d - 0.2));
      }
    }
  });

  // ---------- 3. DINO, OSIEDLE 14, PETRA I OKOLICZNE DOMY ----------
  other.forEach((b, idx) => {
    const o = b.o;
    const place = makePlacer(o);
    const isMarket = b.kind === 'supermarket';
    const h = isMarket ? 5.6 : 5.4;
    facadeGeos.push(extrudePoly(b.r, h));
    facadeGeos.push(parapetPoly(b.r, 0.55, h, 0.4));
    roofGeos.push(extrudePoly(b.r, 0.08, h - 0.02));
    trimBoxes.push(place(0, h + 0.56, o.d / 2 - 0.2, o.w + 0.1, 0.08, 0.44));
    trimBoxes.push(place(0, h + 0.56, -o.d / 2 + 0.2, o.w + 0.1, 0.08, 0.44));

    if (isMarket) {
      // Panele fotowoltaiczne na dachu marketu Dino (widoczne na Google Maps!)
      const cols = Math.max(4, Math.floor((o.w - 4) / 2.2));
      for (const rv of [-o.d * 0.22, o.d * 0.22]) {
        for (let c = 0; c < cols; c++) {
          const u = -o.w / 2 + 2.4 + (c * (o.w - 4.8)) / Math.max(1, cols - 1);
          darkBoxes.push(place(u, h + 0.42, rv, 1.75, 0.07, 1.15, 0.28));
          trimBoxes.push(place(u, h + 0.42, rv, 1.8, 0.05, 1.2, 0.28));
        }
      }
      // Witryna wejściowa marketu
      glassBoxes.push(place(0, 1.65, o.d / 2 + 0.04, Math.min(o.w * 0.55, 14), 2.8, 0.08));
      trimBoxes.push(place(0, 3.3, o.d / 2 + 0.9, Math.min(o.w * 0.6, 15), 0.16, 1.8));
    } else if (idx < 6) {
      // Okna na budynkach usługowych (np. Osiedle 14)
      const count = Math.max(2, Math.floor(o.w / 3.8));
      for (let i = 0; i < count; i++) {
        const u = -o.w / 2 + 2 + ((o.w - 4) * (i + 0.5)) / count;
        glassBoxes.push(place(u, 2.2, o.d / 2 + 0.03, 1.5, 1.4, 0.07));
        trimBoxes.push(place(u, 1.46, o.d / 2 + 0.09, 1.68, 0.07, 0.18));
      }
    }
  });

  houses.forEach((b, hi) => {
    const rnd = rand(b.id + hi * 17);
    const small = b.area < 45;
    const eave = small ? 2.65 : rnd() > 0.52 ? 5.8 : 3.5;
    facadeGeos.push(extrudePoly(b.r, eave));

    const o = b.o;
    const place = makePlacer(o);

    if (!small && o.w < 42) {
      const roof = gableRoofGeo(o, eave, 0.43, 0.55);
      gableGeos.push(roof.geo);
      // Srebrna kalenica + komin 3D
      trimBoxes.push(place(0, roof.ridge + 0.04, 0, o.w + 1.15, 0.12, 0.16));
      concreteBoxes.push(place(o.w * 0.18, roof.ridge + 0.35, o.d * 0.12, 0.72, 1.4, 0.62));
      darkBoxes.push(place(o.w * 0.18, roof.ridge + 1.08, o.d * 0.12, 0.86, 0.09, 0.76));

      // Okna 3D w domach
      const winCount = Math.max(2, Math.min(5, Math.floor(o.w / 3.4)));
      const levels = eave > 5 ? [1.65, 4.2] : [1.65];
      for (const wy of levels) {
        for (let i = 0; i < winCount; i++) {
          const u = -o.w / 2 + 1.4 + ((o.w - 2.8) * (i + 0.5)) / winCount;
          for (const sgn of [-1, 1]) {
            const isLit = rnd() > 0.9;
            (isLit ? litBoxes : glassBoxes).push(place(u, wy, sgn * (o.d / 2 + 0.03), 1.25, 1.25, 0.07));
            trimBoxes.push(place(u, wy - 0.65, sgn * (o.d / 2 + 0.09), 1.4, 0.07, 0.16));
          }
        }
      }
    } else {
      roofGeos.push(extrudePoly(b.r, 0.12, eave));
    }
  });

  // ---------- 4. Scalanie bazowych brył + instancjonowanie detali 3D ----------
  const addMerged = (geos, mat, withEdges = false) => {
    if (!geos.length) return;
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.customDepthMaterial = depthMat;
    group.add(mesh);
    if (withEdges) {
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(merged, 32), edgeMaterial(0.18));
      group.add(edges);
    }
  };

  addMerged(facadeGeos, facadeMat, true);
  addMerged(roofGeos, roofMat, false);
  addMerged(gableGeos, gableRoofMat, true);

  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const addInstances = (matrices, mat, castShadow = true, receiveShadow = true) => {
    if (!matrices.length) return;
    const im = new THREE.InstancedMesh(unitBox, mat, matrices.length);
    for (let i = 0; i < matrices.length; i++) im.setMatrixAt(i, matrices[i]);
    im.instanceMatrix.needsUpdate = true;
    im.castShadow = castShadow;
    im.receiveShadow = receiveShadow;
    if (castShadow) im.customDepthMaterial = depthMat;
    group.add(im);
  };

  addInstances(concreteBoxes, facadeMat, true, true);
  addInstances(trimBoxes, trimMat, true, true);
  addInstances(darkBoxes, darkMetalMat, true, true);
  addInstances(glassBoxes, glassMat, false, true);
  addInstances(litBoxes, litGlassMat, false, false);
  addInstances(glowBoxes, glowMat, false, false);

  return { group };
}
