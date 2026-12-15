// Maksymalnie realistyczna architektura 3D osiedla w Lasowicach Wielkich (wierna Street View, BDOT500 i Ortofotomapie):
// - 4 zespolone 3-kondygnacyjne bloki z prawdziwymi wgłębionymi loggiami 3D (1.22 m głębokości), ukośnym podziałem ścian szczytowych,
//   trójspadowymi daszkami nad 12 klatkami schodowymi, półpiętrowymi oknami klatek, rynnami, kominami, antenami i masztem na Bloku C;
// - 3 szeregi garaży z właściwą orientacją boksów, blachą trapezową i łatami papy;
// - Prawdziwa 2-kondygnacyjna siedziba SM (Osiedle 14) ze skrzydłami i wiatą śmietnikową;
// - Restauracja/Motel Petra z wysokim dachem wielospadowym, lukarnami, pergolami i naziemną fotowoltaiką;
// - Market Dino z dwuspadowym dachem, dwoma polami fotowoltaiki na zachodniej połaci oraz Paczkomatem InPost;
// - Wszystkie okoliczne domy, budynki gospodarcze, szklarnie działkowe i basen przy posesji 140.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchMaterial, edgeMaterial, revealDepthMaterial } from './shaders.js';
import { UNIFIED_BLOCKS, SPECIAL_OSM_IDS, EXTRA_BUILDINGS } from '../data/surveyDetail.js';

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

function makePlacer(o) {
  const c = Math.cos(o.a), s = Math.sin(o.a);
  const qBase = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -o.a);
  return (u, y, v, sx, sy, sz, rotX = 0, rotY = 0) => {
    const p = new THREE.Vector3(o.cx + u * c - v * s, y, o.cz + u * s + v * c);
    const q = qBase.clone();
    if (rotY) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY));
    if (rotX) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), rotX));
    return new THREE.Matrix4().compose(p, q, new THREE.Vector3(sx, sy, sz));
  };
}

// Układ współrzędnych dla pojedynczej ściany p1 -> p2 (patrząc z zewnątrz na ścianę: +u w prawo, +y w górę, +n na zewnątrz)
function makeWallFrame(p1, p2) {
  const dx = p2[0] - p1[0], dz = p2[1] - p1[1];
  const len = Math.hypot(dx, dz) || 1;
  const tx = dx / len, tz = dz / len;
  const nx = dz / len, nz = -dx / len; // normalna zewnętrzna dla obrysu CCW
  const ux = -tx, uz = -tz;            // +u od p2 (lewo) do p1 (prawo)
  const cx = (p1[0] + p2[0]) / 2, cz = (p1[1] + p2[1]) / 2;
  const basis = new THREE.Matrix4().makeBasis(
    new THREE.Vector3(ux, 0, uz),
    new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(nx, 0, nz)
  );
  const qBase = new THREE.Quaternion().setFromRotationMatrix(basis);

  const mat = (u, y, nOff, sx, sy, sz, rotX = 0, rotY = 0) => {
    const p = new THREE.Vector3(cx + u * ux + nOff * nx, y, cz + u * uz + nOff * nz);
    const q = qBase.clone();
    if (rotY) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), rotY));
    if (rotX) q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), rotX));
    return new THREE.Matrix4().compose(p, q, new THREE.Vector3(sx, sy, sz));
  };

  const boxGeo = (u, y, nOff, sx, sy, sz) => {
    const g = new THREE.BoxGeometry(sx, sy, sz);
    g.applyMatrix4(mat(u, y, nOff, 1, 1, 1));
    return strip(g);
  };

  const pt = (u, y, nOff) => [cx + u * ux + nOff * nx, y, cz + u * uz + nOff * nz];

  return { len, cx, cz, nx, nz, ux, uz, mat, boxGeo, pt, qBase };
}

function triGeo(tris) {
  const pos = [];
  for (const [a, b, c] of tris) pos.push(...a, ...b, ...c);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return strip(g);
}

// Dach dwuspadowy z okapem
function gableRoofGeo(o, eave, pitch = 0.42, over = 0.5) {
  const hw = o.w / 2 + over, hd = o.d / 2 + over;
  const ridge = eave + (o.d / 2) * pitch * 2;
  const c = Math.cos(o.a), s = Math.sin(o.a);
  const P = (u, v, y) => [o.cx + u * c - v * s, y, o.cz + u * s + v * c];
  const A = P(-hw, -hd, eave), B = P(hw, -hd, eave), C = P(hw, hd, eave), D = P(-hw, hd, eave);
  const R1 = P(-hw, 0, ridge), R2 = P(hw, 0, ridge);
  const raw = [[A, B, R2], [A, R2, R1], [C, D, R1], [C, R1, R2], [D, A, R1], [B, C, R2], [A, D, C], [A, C, B]];
  const center = [o.cx, eave + (ridge - eave) * 0.28, o.cz];
  const fixed = raw.map(([p, q, t]) => {
    const e1 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], e2 = [t[0] - p[0], t[1] - p[1], t[2] - p[2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const m = [(p[0] + q[0] + t[0]) / 3 - center[0], (p[1] + q[1] + t[1]) / 3 - center[1], (p[2] + q[2] + t[2]) / 3 - center[2]];
    return n[0] * m[0] + n[1] * m[1] + n[2] * m[2] < 0 ? [p, t, q] : [p, q, t];
  });
  return { geo: triGeo(fixed), ridge };
}

// Dach czterospadowy (kopertowy) dla Petry i pawilonów
function hipRoofGeo(o, eave, ridgeH, over = 0.65) {
  const hw = o.w / 2 + over, hd = o.d / 2 + over;
  const ridgeHalf = Math.max(0.4, hw - hd * 0.85);
  const ridge = eave + ridgeH;
  const c = Math.cos(o.a), s = Math.sin(o.a);
  const P = (u, v, y) => [o.cx + u * c - v * s, y, o.cz + u * s + v * c];
  const A = P(-hw, -hd, eave), B = P(hw, -hd, eave), C = P(hw, hd, eave), D = P(-hw, hd, eave);
  const R1 = P(-ridgeHalf, 0, ridge), R2 = P(ridgeHalf, 0, ridge);
  const raw = [[A, B, R2], [A, R2, R1], [C, D, R1], [C, R1, R2], [D, A, R1], [B, C, R2], [A, D, C], [A, C, B]];
  const center = [o.cx, eave + ridgeH * 0.25, o.cz];
  const fixed = raw.map(([p, q, t]) => {
    const e1 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], e2 = [t[0] - p[0], t[1] - p[1], t[2] - p[2]];
    const n = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const m = [(p[0] + q[0] + t[0]) / 3 - center[0], (p[1] + q[1] + t[1]) / 3 - center[1], (p[2] + q[2] + t[2]) / 3 - center[2]];
    return n[0] * m[0] + n[1] * m[1] + n[2] * m[2] < 0 ? [p, t, q] : [p, q, t];
  });
  return { geo: triGeo(fixed), ridge };
}

const rand = (seed) => {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
};

export function buildArchitecture({ allBuildings, garageRows, quality = 'high' }) {
  const group = new THREE.Group();
  const depthMat = revealDepthMaterial();
  const high = quality !== 'low';

  // ---------- Materiały PBR (czarno-srebrna paleta architektoniczna) ----------
  const facadeMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({
      color: 0xd2d6de,
      metalness: 0.72,
      roughness: 0.37,
      clearcoat: 0.34,
      clearcoatRoughness: 0.28,
      envMapIntensity: 1.2,
      side: THREE.DoubleSide,
    }),
    { mode: 'facade', sweep: 0.54, aoHeight: 2.2, aoStrength: 0.54 }
  );

  // Drugi odcień elewacji (ukośne trójkąty na ścianach szczytowych bloków i piony klatek ze Street View!)
  const accentFacadeMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({
      color: 0x9ca2ae,
      metalness: 0.76,
      roughness: 0.42,
      clearcoat: 0.28,
      envMapIntensity: 1.1,
      side: THREE.DoubleSide,
    }),
    { mode: 'facade', sweep: 0.46, aoHeight: 2.2, aoStrength: 0.54 }
  );

  const trimMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({
      color: 0xeef2f8,
      metalness: 0.96,
      roughness: 0.16,
      clearcoat: 0.92,
      clearcoatRoughness: 0.1,
      envMapIntensity: 1.5,
    }),
    { sweep: 0.72, rim: 1.8 }
  );

  const corrugatedMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({
      color: 0xc2c7d1,
      metalness: 0.90,
      roughness: 0.26,
      clearcoat: 0.65,
      envMapIntensity: 1.35,
    }),
    { mode: 'corrugated', sweep: 0.62, aoHeight: 1.1, aoStrength: 0.45 }
  );

  const roofMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({
      color: 0x262930,
      metalness: 0.36,
      roughness: 0.80,
      side: THREE.DoubleSide,
    }),
    { mode: 'roof', sweep: 0.24, rim: 0.9 }
  );

  const gableRoofMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({
      color: 0x454a54,
      metalness: 0.78,
      roughness: 0.34,
      clearcoat: 0.42,
      side: THREE.DoubleSide,
    }),
    { mode: 'corrugated', sweep: 0.44, rim: 1.1 }
  );

  const darkMetalMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({
      color: 0x1a1d23,
      metalness: 0.86,
      roughness: 0.30,
      clearcoat: 0.52,
      side: THREE.DoubleSide,
    }),
    { sweep: 0.38, aoHeight: 1.4, aoStrength: 0.5 }
  );

  const glassMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({
      color: 0x05070b,
      metalness: 0.98,
      roughness: 0.05,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 1.75,
    }),
    { sweep: 0.65, rim: 0.8 }
  );

  const litGlassMat = patchMaterial(
    new THREE.MeshStandardMaterial({
      color: 0xdce4f2,
      emissive: 0xcbd5e6,
      emissiveIntensity: 0.65,
      roughness: 0.18,
      metalness: 0.2,
    }),
    { sweep: 0.2, rim: 0.4 }
  );

  const facadeGeos = [];
  const accentGeos = [];
  const roofGeos = [];
  const gableGeos = [];
  const darkGeos = [];

  const trimBoxes = [];
  const corrugatedBoxes = [];
  const darkBoxes = [];
  const glassBoxes = [];
  const litBoxes = [];

  // Pomocnik: realistyczne okno z białą/srebrną ramą, słupkiem, parapetem, cofniętą szybą i opcjonalną roletą
  const addWindow = (wf, u, y, w, h, isLit = false, hasShutter = false, twoPane = true, depthOff = 0) => {
    darkBoxes.push(wf.mat(u, y, depthOff + 0.01, w + 0.08, h + 0.08, 0.05));
    (isLit ? litBoxes : glassBoxes).push(wf.mat(u, y, depthOff + 0.03, w - 0.1, h - 0.1, 0.04));
    const ft = 0.065;
    trimBoxes.push(wf.mat(u, y + h / 2 - ft / 2, depthOff + 0.045, w, ft, 0.06));
    trimBoxes.push(wf.mat(u, y - h / 2 + ft / 2, depthOff + 0.045, w, ft, 0.06));
    trimBoxes.push(wf.mat(u - w / 2 + ft / 2, y, depthOff + 0.045, ft, h, 0.06));
    trimBoxes.push(wf.mat(u + w / 2 - ft / 2, y, depthOff + 0.045, ft, h, 0.06));
    if (twoPane) {
      trimBoxes.push(wf.mat(u + (w > 1.35 ? 0.08 : 0), y, depthOff + 0.048, 0.055, h - ft * 2, 0.06));
    }
    trimBoxes.push(wf.mat(u, y - h / 2 - 0.035, depthOff + 0.09, w + 0.16, 0.045, 0.18, 0.12));
    if (hasShutter) {
      trimBoxes.push(wf.mat(u, y + h / 2 + 0.06, depthOff + 0.07, w + 0.06, 0.14, 0.13));
      corrugatedBoxes.push(wf.mat(u, y + h * 0.24, depthOff + 0.055, w - 0.08, h * 0.44, 0.03));
    }
  };

  // =========================================================================
  // 1. CZTERY ZESPOLONE 3-KONDYGNACYJNE BLOKI MIESZKALNE (ul. Osiedle 1-12)
  // =========================================================================
  const PLINTH_H = 1.05;
  const STORY_H = 2.75;
  const BLOCK_H = PLINTH_H + STORY_H * 3 + 0.45; // 9.75 m (dokładnie 3 piętra + cokół piwniczny!)
  const LOGGIA_D = 1.22;

  UNIFIED_BLOCKS.forEach((blk, bi) => {
    const rnd = rand(101 + bi * 73);
    const R = blk.ring;

    const wfSample = makeWallFrame(R[7], R[8]);
    const inX = -wfSample.nx * LOGGIA_D;
    const inZ = -wfSample.nz * LOGGIA_D;

    const coreRing = R.map((p, idx) =>
      [0, 1, 7, 8, 9].includes(idx) ? [p[0] + inX, p[1] + inZ] : [p[0], p[1]]
    );
    facadeGeos.push(extrudePoly(coreRing, BLOCK_H - 0.05));

    roofGeos.push(extrudePoly(R, 0.10, BLOCK_H - 0.08));
    for (let i = 0; i < R.length; i++) {
      const wf = makeWallFrame(R[i], R[(i + 1) % R.length]);
      trimBoxes.push(wf.mat(0, BLOCK_H + 0.03, 0.04, wf.len + 0.16, 0.11, 0.34));
      darkBoxes.push(wf.mat(0, BLOCK_H - 0.05, 0.07, wf.len + 0.12, 0.05, 0.24));
    }

    // --- A. ŚCIANY SZCZYTOWE PÓŁNOCNA (v[1]->v[2]) I POŁUDNIOWA (v[6]->v[7]) ---
    for (const [iA, iB, isNorth] of [[1, 2, true], [6, 7, false]]) {
      const wf = makeWallFrame(R[iA], R[iB]);
      const pTL = wf.pt(-wf.len / 2 + 0.04, BLOCK_H - 0.08, 0.025);
      const pBL = wf.pt(-wf.len / 2 + 0.04, PLINTH_H, 0.025);
      const pBR = wf.pt(wf.len / 2 - 0.04, PLINTH_H, 0.025);
      accentGeos.push(triGeo([[pTL, pBL, pBR]]));

      addWindow(wf, 0.2, 0.56, 0.82, 0.44, false, false, false);
      trimBoxes.push(wf.mat(-2.4, 0.62, 0.04, 0.44, 0.48, 0.08));

      for (const sgn of [-1, 1]) {
        const ru = sgn * (wf.len / 2 - 0.24);
        trimBoxes.push(wf.mat(ru, BLOCK_H / 2, 0.08, 0.10, BLOCK_H - 0.1, 0.10));
        for (const by of [1.5, 4.2, 6.9, 9.2]) {
          darkBoxes.push(wf.mat(ru, by, 0.08, 0.15, 0.05, 0.14));
        }
      }
      if (isNorth && blk.hasRadioMast) {
        const mu = wf.len / 2 - 1.1;
        for (const [ox, oz] of [[-0.22, -0.5], [0.22, -0.5], [0, -0.88]]) {
          trimBoxes.push(wf.mat(mu + ox, BLOCK_H + 1.85, oz, 0.055, 3.7, 0.055));
        }
        for (let h = 0.5; h <= 3.3; h += 0.7) {
          trimBoxes.push(wf.mat(mu, BLOCK_H + h, -0.64, 0.52, 0.04, 0.46));
        }
        trimBoxes.push(wf.mat(mu - 0.9, BLOCK_H + 0.55, -0.45, 0.72, 0.78, 0.12, -0.18, 0.35));
      }
    }

    // --- B. ZACHODNIA ELEWACJA Z PRAWDZIWYMI WGŁĘBIONYMI LOGGIAMI ---
    const westSegs = [[0, 1], [9, 0], [7, 8]];
    westSegs.forEach(([iA, iB], si) => {
      const wf = makeWallFrame(R[iA], R[iB]);
      const L = wf.len;

      const pierW = L * 0.255;
      const openSpan = L - pierW * 2;
      facadeGeos.push(wf.boxGeo(-L / 2 + pierW / 2, BLOCK_H / 2, -LOGGIA_D / 2, pierW, BLOCK_H, LOGGIA_D));
      facadeGeos.push(wf.boxGeo(L / 2 - pierW / 2, BLOCK_H / 2, -LOGGIA_D / 2, pierW, BLOCK_H, LOGGIA_D));
      facadeGeos.push(wf.boxGeo(0, PLINTH_H + (STORY_H * 3) / 2, -LOGGIA_D / 2, 0.26, STORY_H * 3, LOGGIA_D));
      facadeGeos.push(wf.boxGeo(0, PLINTH_H / 2, -LOGGIA_D / 2, openSpan + 0.08, PLINTH_H, LOGGIA_D));
      facadeGeos.push(wf.boxGeo(0, BLOCK_H - 0.24, -LOGGIA_D / 2, openSpan + 0.08, 0.48, LOGGIA_D));

      for (let f = 0; f < 3; f++) {
        const floorY = PLINTH_H + f * STORY_H;
        facadeGeos.push(wf.boxGeo(0, floorY + 0.08, -LOGGIA_D / 2, openSpan + 0.06, 0.20, LOGGIA_D + 0.04));
        trimBoxes.push(wf.mat(0, floorY + 0.08, 0.04, openSpan + 0.08, 0.06, 0.10));

        const winY = floorY + STORY_H * 0.50;
        for (const sgn of [-1, 1]) {
          const wu = sgn * (L / 2 - pierW * 0.50);
          addWindow(wf, wu, winY, 1.48, 1.36, rnd() > 0.87, rnd() > 0.72, true, 0);
        }

        for (const lsgn of [-1, 1]) {
          const lu = lsgn * (openSpan * 0.25 + 0.06);
          const bayW = openSpan * 0.5 - 0.18;
          addWindow(wf, lu - lsgn * 0.48, floorY + 1.16, 0.86, 2.06, rnd() > 0.86, false, false, -LOGGIA_D);
          addWindow(wf, lu + lsgn * 0.62, winY + 0.04, 1.16, 1.32, rnd() > 0.88, false, true, -LOGGIA_D);

          const railBase = floorY + 0.18;
          const railTop = floorY + 1.12;
          trimBoxes.push(wf.mat(lu, railTop, -0.04, bayW, 0.055, 0.07));
          trimBoxes.push(wf.mat(lu, railBase + 0.05, -0.04, bayW, 0.045, 0.05));

          if (f === 0 || rnd() > 0.52) {
            const matArr = f === 0 || rnd() > 0.45 ? darkBoxes : corrugatedBoxes;
            matArr.push(wf.mat(lu, (railBase + railTop) / 2, -0.05, bayW - 0.08, 0.84, 0.04));
          } else {
            const bars = 9;
            for (let b = 0; b <= bars; b++) {
              const bu = lu - bayW * 0.46 + (bayW * 0.92 * b) / bars;
              trimBoxes.push(wf.mat(bu, (railBase + railTop) / 2, -0.04, 0.03, 0.88, 0.03));
            }
          }
        }
      }

      for (const pu of [-L * 0.37, -L * 0.13, L * 0.13, L * 0.37]) {
        addWindow(wf, pu, 0.55, 0.74, 0.42, false, false, false, 0);
      }

      if (si !== 1) {
        trimBoxes.push(wf.mat(L * 0.36, BLOCK_H - 1.35, 0.26, 0.62, 0.68, 0.10, -0.14, 0.42));
      }
    });

    // --- C. WSCHODNIA ELEWACJA WEJŚCIOWA (3 klatki schodowe na blok) ---
    const eastSegs = [[2, 3], [3, 4], [5, 6]];
    eastSegs.forEach(([iA, iB], si) => {
      const wf = makeWallFrame(R[iA], R[iB]);
      const L = wf.len;

      accentGeos.push(wf.boxGeo(0, PLINTH_H + (BLOCK_H - PLINTH_H) / 2, 0.015, 2.55, BLOCK_H - PLINTH_H - 0.05, 0.04));

      facadeGeos.push(wf.boxGeo(0, 0.22, 0.65, 2.35, 0.44, 1.30));
      facadeGeos.push(wf.boxGeo(0, 0.11, 1.42, 2.35, 0.22, 0.34));
      trimBoxes.push(wf.mat(1.08, 0.72, 0.72, 0.045, 0.65, 1.15));
      trimBoxes.push(wf.mat(-1.08, 0.72, 0.72, 0.045, 0.65, 1.15));

      darkBoxes.push(wf.mat(0, 1.48, 0.04, 1.36, 2.12, 0.10));
      glassBoxes.push(wf.mat(-0.18, 1.56, 0.095, 0.34, 1.45, 0.03));
      trimBoxes.push(wf.mat(0.42, 1.45, 0.095, 0.05, 0.24, 0.04));
      trimBoxes.push(wf.mat(0.86, 1.52, 0.05, 0.18, 0.28, 0.05));
      trimBoxes.push(wf.mat(-0.92, 2.15, 0.05, 0.34, 0.32, 0.04));

      // Trójspadowy daszek nad wejściem
      const cY = 2.68, cTop = 3.16, cW = 1.28, cD = 1.34;
      const FL = wf.pt(-cW, cY, cD), FR = wf.pt(cW, cY, cD);
      const BL = wf.pt(-cW, cY, 0.02), BR = wf.pt(cW, cY, 0.02);
      const RL = wf.pt(-cW * 0.45, cTop, 0.04), RR = wf.pt(cW * 0.45, cTop, 0.04);
      darkGeos.push(
        triGeo([
          [FL, FR, RR], [FL, RR, RL],
          [BL, FL, RL],
          [FR, BR, RR],
          [FL, BL, BR], [FL, BR, FR],
        ])
      );
      trimBoxes.push(wf.mat(0, cY - 0.03, cD * 0.5, cW * 2 + 0.06, 0.07, cD + 0.04));

      for (const ly of [3.68, 6.22, 8.76]) {
        addWindow(wf, 0, ly, 1.16, 0.74, rnd() > 0.75, false, true, 0.02);
      }

      const cols = [
        [-L * 0.38, 1.52, true],
        [-L * 0.21, 1.06, false],
        [L * 0.21, 1.06, false],
        [L * 0.38, 1.52, true],
      ];
      for (let f = 0; f < 3; f++) {
        const wy = PLINTH_H + f * STORY_H + STORY_H * 0.50;
        for (const [wu, ww, twoP] of cols) {
          addWindow(wf, wu, wy, ww, 1.36, rnd() > 0.88, rnd() > 0.74, twoP, 0);
        }
      }
      for (const [wu] of cols) {
        addWindow(wf, wu, 0.54, 0.72, 0.40, false, false, false, 0);
      }

      if (si === 1) {
        const ru = wf.len / 2 - 0.16;
        trimBoxes.push(wf.mat(ru, BLOCK_H / 2, 0.08, 0.10, BLOCK_H - 0.1, 0.10));
      }
    });

    // --- D. DETALE DACHU BLOKU: 6 murowanych kominów wentylacyjnych, wyłazy i maszty anten RTV ---
    const dirX = (R[6][0] - R[2][0]) / 3, dirZ = (R[6][1] - R[2][1]) / 3;
    const baseCX = (R[1][0] + R[2][0]) / 2, baseCZ = (R[1][1] + R[2][1]) / 2;
    const blockAng = Math.atan2(dirZ, dirX);
    const roofPlacer = makePlacer({ cx: baseCX, cz: baseCZ, a: blockAng });

    for (let ci = 0; ci < 6; ci++) {
      const along = 5.2 + ci * 8.6;
      const side = (ci >= 4 ? -1.1 : 0.6) + (ci % 2 ? 0.85 : -0.85);
      const cg = new THREE.BoxGeometry(0.56, 1.02, 1.48);
      cg.applyMatrix4(roofPlacer(along, BLOCK_H + 0.48, side, 1, 1, 1));
      facadeGeos.push(strip(cg));
      darkBoxes.push(roofPlacer(along, BLOCK_H + 1.02, side, 0.70, 0.08, 1.62));
      darkBoxes.push(roofPlacer(along, BLOCK_H + 0.76, side, 0.60, 0.18, 1.36));

      if (high && ci % 2 === 0) {
        trimBoxes.push(roofPlacer(along + 0.65, BLOCK_H + 1.65, side, 0.04, 2.3, 0.04));
        trimBoxes.push(roofPlacer(along + 0.65, BLOCK_H + 2.55, side, 0.95, 0.03, 0.04));
        trimBoxes.push(roofPlacer(along + 0.65, BLOCK_H + 2.35, side, 0.65, 0.03, 0.55));
      }
    }
    darkBoxes.push(roofPlacer(14.0, BLOCK_H + 0.18, -1.8, 0.92, 0.28, 0.92));
    darkBoxes.push(roofPlacer(39.0, BLOCK_H + 0.18, -2.6, 0.92, 0.28, 0.92));
  });

  // =========================================================================
  // 2. TRZY SZEREGI GARAŻY (z dokładną orientacją bram wg Ortofotomapy!)
  // =========================================================================
  const GAR_H = 2.95;
  garageRows.forEach((g, gi) => {
    facadeGeos.push(extrudePoly(g.r, GAR_H));
    roofGeos.push(extrudePoly(g.r, 0.10, GAR_H - 0.03));

    const o = g.o;
    const s = Math.sin(o.a);
    const vPointsEast = -s > 0;
    const eastSign = vPointsEast ? 1 : -1;
    const westSign = -eastSign;

    const place = makePlacer(o);
    const isDouble = o.d > 9.5;
    const doorSides = isDouble ? [westSign, eastSign] : gi === 0 ? [eastSign] : [westSign];

    if (isDouble) {
      trimBoxes.push(place(0, GAR_H + 0.18, 0, o.w + 0.1, 0.28, 0.30));
    }
    for (const sgn of [-1, 1]) {
      trimBoxes.push(place(0, GAR_H + 0.06, sgn * (o.d / 2 - 0.12), o.w + 0.14, 0.12, 0.30));
      darkBoxes.push(place(0, GAR_H - 0.08, sgn * (o.d / 2 + 0.06), o.w + 0.12, 0.07, 0.09));
    }

    const bayCount = Math.max(6, Math.round(o.w / 3.05));
    const bayW = (o.w - 0.5) / bayCount;
    const u0 = -o.w / 2 + 0.25;
    const rnd = rand(500 + gi * 97);

    for (const sgn of doorSides) {
      const vFace = sgn * (o.d / 2);
      for (let i = 0; i < bayCount; i++) {
        const uMid = u0 + (i + 0.5) * bayW;
        trimBoxes.push(place(u0 + i * bayW, GAR_H * 0.5, vFace + sgn * 0.04, 0.18, GAR_H, 0.12));
        darkBoxes.push(place(uMid, 1.24, vFace + sgn * 0.02, bayW - 0.24, 2.32, 0.08));
        const doorArr = rnd() > 0.32 ? corrugatedBoxes : darkBoxes;
        const tilt = gi === 1 && i === 3 && sgn === westSign ? -0.18 : 0;
        doorArr.push(place(uMid, 1.22 + (tilt ? 0.12 : 0), vFace + sgn * (tilt ? 0.22 : 0.06), bayW - 0.34, 2.22, 0.06, tilt));
        trimBoxes.push(place(uMid, 0.96, vFace + sgn * 0.11, 0.18, 0.07, 0.06));
        darkBoxes.push(place(uMid, GAR_H - 0.26, vFace + sgn * 0.05, 0.34, 0.14, 0.06));
        darkBoxes.push(place(u0 + i * bayW, GAR_H + 0.08, 0, 0.07, 0.04, o.d - 0.18));
      }
      trimBoxes.push(place(u0 + bayCount * bayW, GAR_H * 0.5, vFace + sgn * 0.04, 0.18, GAR_H, 0.12));
    }
  });

  // =========================================================================
  // 3. SIEDZIBA SPÓŁDZIELNI / DOM WESELNY — ul. OSIEDLE 14 (2-kond. + skrzydła!)
  // =========================================================================
  const hqMain = allBuildings.find((b) => b.id === 426005323);
  const hqWing1 = allBuildings.find((b) => b.id === 455950277);
  const hqWing2 = allBuildings.find((b) => b.id === 455950259);
  if (hqMain) {
    const H_HQ = 6.75;
    facadeGeos.push(extrudePoly(hqMain.r, H_HQ));
    roofGeos.push(extrudePoly(hqMain.r, 0.10, H_HQ - 0.04));
    for (let i = 0; i < hqMain.r.length; i++) {
      const wf = makeWallFrame(hqMain.r[i], hqMain.r[(i + 1) % hqMain.r.length]);
      trimBoxes.push(wf.mat(0, H_HQ + 0.04, 0.03, wf.len + 0.12, 0.12, 0.28));
      if (wf.len > 11) {
        for (const wy of [1.85, 4.75]) {
          for (const wu of [-5.2, -2.0, 1.6, 4.8]) {
            if (wy < 2.5 && Math.abs(wu - 1.6) < 0.5 && wf.nx > 0) continue;
            addWindow(wf, wu, wy, 1.32, 1.28, wy < 2.5 && wu < 0, false, true, 0);
          }
        }
        if (wf.nx > 0) {
          facadeGeos.push(wf.boxGeo(1.6, 0.20, 0.65, 2.2, 0.40, 1.3));
          darkBoxes.push(wf.mat(1.6, 1.45, 0.05, 1.3, 2.1, 0.08));
          trimBoxes.push(wf.mat(1.6, 2.72, 0.68, 2.4, 0.12, 1.42));
        }
      }
    }
    const pHQ = makePlacer(hqMain.o);
    const hqChim = new THREE.BoxGeometry(0.65, 1.1, 0.95);
    hqChim.applyMatrix4(pHQ(-2.5, H_HQ + 0.55, 0.6, 1, 1, 1));
    facadeGeos.push(strip(hqChim));
    darkBoxes.push(pHQ(-2.5, H_HQ + 1.12, 0.6, 0.78, 0.08, 1.08));
  }
  for (const w of [hqWing1, hqWing2]) {
    if (!w) continue;
    facadeGeos.push(extrudePoly(w.r, 3.65));
    roofGeos.push(extrudePoly(w.r, 0.10, 3.62));
    for (let i = 0; i < w.r.length; i++) {
      const wf = makeWallFrame(w.r[i], w.r[(i + 1) % w.r.length]);
      trimBoxes.push(wf.mat(0, 3.70, 0.03, wf.len + 0.1, 0.10, 0.24));
    }
  }

  // =========================================================================
  // 4. RESTAURACJA / MOTEL PETRA (ul. Osiedle 13) + PAWILON + FOTOWOLTAIKA
  // =========================================================================
  const petra = allBuildings.find((b) => b.id === 426005379);
  const petraGaz = allBuildings.find((b) => b.id === 455950290);
  if (petra) {
    const EAVE = 5.75;
    facadeGeos.push(extrudePoly(petra.r, EAVE));
    const hip = hipRoofGeo(petra.o, EAVE - 0.1, 5.1, 0.75);
    gableGeos.push(hip.geo);
    const pP = makePlacer(petra.o);
    trimBoxes.push(pP(0, hip.ridge + 0.06, 0, petra.o.w * 0.46, 0.14, 0.18));
    darkBoxes.push(pP(-3.2, hip.ridge + 0.55, 0.8, 0.75, 1.3, 0.75));
    darkBoxes.push(pP(4.1, hip.ridge + 0.55, -0.7, 0.75, 1.3, 0.75));

    for (const du of [-6.8, 0, 6.8]) {
      for (const sgn of [-1, 1]) {
        const dv = sgn * (petra.o.d * 0.28);
        corrugatedBoxes.push(pP(du, EAVE + 1.65, dv, 2.1, 1.55, 2.2));
        darkBoxes.push(pP(du, EAVE + 2.48, dv, 2.35, 0.14, 2.45));
        glassBoxes.push(pP(du, EAVE + 1.58, dv + sgn * 1.12, 1.15, 0.95, 0.06));
        glassBoxes.push(pP(du, 1.85, sgn * (petra.o.d / 2 + 0.04), 1.55, 1.55, 0.07));
        trimBoxes.push(pP(du, 1.02, sgn * (petra.o.d / 2 + 0.08), 1.72, 0.06, 0.16));
        glassBoxes.push(pP(du, 4.25, sgn * (petra.o.d / 2 + 0.04), 1.40, 1.30, 0.07));
      }
    }
    for (const tv of [-2.8, 2.8]) {
      trimBoxes.push(pP(petra.o.w / 2 + 1.65, 3.05, tv, 3.2, 0.10, 4.1));
      trimBoxes.push(pP(petra.o.w / 2 + 3.1, 1.52, tv - 1.8, 0.10, 3.0, 0.10));
      trimBoxes.push(pP(petra.o.w / 2 + 3.1, 1.52, tv + 1.8, 0.10, 3.0, 0.10));
    }
  }
  if (petraGaz) {
    facadeGeos.push(extrudePoly(petraGaz.r, 2.9));
    gableGeos.push(hipRoofGeo(petraGaz.o, 2.85, 1.85, 0.45).geo);
  }
  {
    const pvPlacer = makePlacer({ cx: -84.5, cz: 71.8, a: 0.26 });
    for (let i = 0; i < 14; i++) {
      const u = -13.0 + i * 2.0;
      darkBoxes.push(pvPlacer(u, 1.45, 0, 1.88, 0.06, 2.45, 0.48));
      trimBoxes.push(pvPlacer(u, 1.45, 0, 1.94, 0.04, 2.50, 0.48));
      if (i % 2 === 0) {
        trimBoxes.push(pvPlacer(u, 0.72, -0.7, 0.08, 1.4, 0.08));
        trimBoxes.push(pvPlacer(u, 0.42, 0.7, 0.08, 0.8, 0.08));
      }
    }
  }

  // =========================================================================
  // 5. MARKET DINO (ul. Osiedle 143) Z DACHEM DWUSPADOWYM, PV I PACZKOMATEM
  // =========================================================================
  const dino = allBuildings.find((b) => b.id === 1023983316);
  if (dino) {
    const o = dino.o;
    const EAVE = 4.65;
    facadeGeos.push(extrudePoly(dino.r, EAVE));
    const roof = gableRoofGeo(o, EAVE - 0.05, 0.36, 0.65);
    gableGeos.push(roof.geo);

    const s = Math.sin(o.a);
    const westSign = -s > 0 ? -1 : 1;
    const place = makePlacer(o);
    trimBoxes.push(place(0, roof.ridge + 0.05, 0, o.w + 1.25, 0.12, 0.18));

    const slopeAng = Math.atan(0.36) * westSign;
    for (const blockCenterU of [-7.2, 6.8]) {
      for (let r = 0; r < 3; r++) {
        const vOff = westSign * (1.8 + r * 1.95);
        const yOff = roof.ridge - Math.abs(vOff) * 0.36 + 0.14;
        for (let col = -3; col <= 3; col++) {
          const u = blockCenterU + col * 1.72;
          darkBoxes.push(place(u, yOff, vOff, 1.62, 0.06, 1.78, slopeAng));
          trimBoxes.push(place(u, yOff - 0.01, vOff, 1.68, 0.04, 1.84, slopeAng));
        }
      }
    }

    const uEnt = -o.w * 0.30;
    glassBoxes.push(place(uEnt, 1.65, westSign * (o.d / 2 + 0.05), 9.5, 2.9, 0.08));
    litBoxes.push(place(uEnt, 3.55, westSign * (o.d / 2 + 0.12), 7.2, 0.55, 0.12));
    darkBoxes.push(place(uEnt, 3.20, westSign * (o.d / 2 + 1.1), 10.4, 0.16, 2.2));
    glassBoxes.push(place(uEnt + 8.5, 1.25, westSign * (o.d / 2 + 1.3), 4.2, 2.2, 2.1));
    trimBoxes.push(place(uEnt + 8.5, 2.38, westSign * (o.d / 2 + 1.3), 4.4, 0.08, 2.3));
  }

  {
    const pm = makePlacer({ cx: 113.4, cz: 23.8, a: 1.76 });
    corrugatedBoxes.push(pm(0, 1.18, 0, 6.6, 2.28, 0.74));
    trimBoxes.push(pm(0, 2.36, 0.14, 6.85, 0.09, 1.05));
    darkBoxes.push(pm(0, 1.18, 0.39, 0.72, 2.18, 0.05));
    litBoxes.push(pm(0, 1.38, 0.42, 0.42, 0.34, 0.04));
  }

  // =========================================================================
  // 6. BRAKUJĄCE BUDYNKI Z MAPY ZASADNICZEJ BDOT500 (wiata śmietnikowa, szklarnie, nowe domy)
  // =========================================================================
  for (const eb of EXTRA_BUILDINGS) {
    const p = makePlacer(eb);
    if (eb.roof === 'trash_shelter') {
      const back = new THREE.BoxGeometry(eb.w, eb.eave, 0.22);
      back.translate(0, eb.eave / 2, -eb.d / 2 + 0.11);
      const left = new THREE.BoxGeometry(0.22, eb.eave, eb.d);
      left.translate(-eb.w / 2 + 0.11, eb.eave / 2, 0);
      const right = new THREE.BoxGeometry(0.22, eb.eave, eb.d);
      right.translate(eb.w / 2 - 0.11, eb.eave / 2, 0);
      const m = mergeGeometries([strip(back), strip(left), strip(right)], false);
      m.applyMatrix4(p(0, 0, 0, 1, 1, 1));
      facadeGeos.push(m);

      corrugatedBoxes.push(p(0, eb.eave + 0.14, 0, eb.w + 0.5, 0.08, eb.d + 0.6, 0.11));
      for (const bu of [-1.35, -0.45, 0.45, 1.35]) {
        darkBoxes.push(p(bu, 0.62, -0.25, 0.76, 1.15, 0.95));
        trimBoxes.push(p(bu, 1.23, -0.25, 0.80, 0.08, 1.00, 0.06));
      }
      trimBoxes.push(p(-eb.w * 0.24, 1.05, eb.d / 2, eb.w * 0.46, 1.85, 0.05));
      trimBoxes.push(p(eb.w * 0.26, 1.05, eb.d / 2 + 0.35, eb.w * 0.46, 1.85, 0.05, 0, -0.45));
      continue;
    }

    if (eb.roof === 'greenhouse') {
      glassBoxes.push(p(0, eb.eave * 0.48, 0, eb.w, eb.eave * 0.95, eb.d));
      for (let s = -eb.w / 2; s <= eb.w / 2 + 0.01; s += eb.w / 4) {
        trimBoxes.push(p(s, eb.eave * 0.5, 0, 0.05, eb.eave, eb.d + 0.04));
      }
      trimBoxes.push(p(0, eb.eave + 0.28, 0, eb.w + 0.06, 0.06, 0.06));
      continue;
    }

    const bodyGeo = new THREE.BoxGeometry(eb.w, eb.eave, eb.d);
    bodyGeo.translate(0, eb.eave / 2, 0);
    bodyGeo.applyMatrix4(p(0, 0, 0, 1, 1, 1));
    (eb.bright ? accentGeos : facadeGeos).push(strip(bodyGeo));

    if (eb.roof === 'gable') {
      const r = gableRoofGeo(eb, eb.eave, eb.pitch || 0.4, 0.45);
      gableGeos.push(r.geo);
      trimBoxes.push(p(0, r.ridge + 0.04, 0, eb.w + 0.95, 0.10, 0.14));
      if (eb.house) {
        darkBoxes.push(p(eb.w * 0.2, r.ridge + 0.45, 0.4, 0.72, 1.2, 0.65));
        for (const wy of [1.65, 3.95]) {
          for (const wu of [-eb.w * 0.28, 0, eb.w * 0.28]) {
            glassBoxes.push(p(wu, wy, eb.d / 2 + 0.04, 1.25, 1.25, 0.06));
            trimBoxes.push(p(wu, wy - 0.66, eb.d / 2 + 0.08, 1.38, 0.05, 0.14));
            glassBoxes.push(p(wu, wy, -eb.d / 2 - 0.04, 1.25, 1.25, 0.06));
          }
        }
      }
    } else if (eb.roof === 'mono') {
      corrugatedBoxes.push(p(0, eb.eave + 0.12, 0, eb.w + 0.35, 0.10, eb.d + 0.4, 0.07));
    } else {
      trimBoxes.push(p(0, eb.eave + 0.06, 0, eb.w + 0.16, 0.10, eb.d + 0.16));
    }
  }

  {
    const hatch = new THREE.CylinderGeometry(1.35, 1.42, 0.24, 20);
    hatch.translate(18.6, 0.16, 81.8);
    darkGeos.push(strip(hatch));
  }

  // =========================================================================
  // 7. OKOLICZNE DOMY JEDNORODZINNE Z OSM (nr 140 z basenem, 141 z PV, 139, 137, altanki)
  // =========================================================================
  allBuildings.forEach((b, hi) => {
    if (SPECIAL_OSM_IDS.has(b.id)) return;
    const rnd = rand(b.id + hi * 19);
    const small = b.area < 48;
    const is140 = b.addr === '140';
    const eave = small ? 2.65 : is140 ? 6.1 : rnd() > 0.5 ? 5.6 : 3.6;
    facadeGeos.push(extrudePoly(b.r, eave));

    const o = b.o;
    const place = makePlacer(o);

    if (!small && o.w < 42) {
      const roof = is140 ? hipRoofGeo(o, eave - 0.05, 3.6, 0.65) : gableRoofGeo(o, eave, 0.43, 0.52);
      gableGeos.push(roof.geo);
      trimBoxes.push(place(0, roof.ridge + 0.04, 0, is140 ? o.w * 0.5 : o.w + 1.05, 0.12, 0.16));
      darkBoxes.push(place(o.w * 0.18, roof.ridge + 0.45, o.d * 0.12, 0.72, 1.25, 0.66));

      const winCount = Math.max(2, Math.min(5, Math.floor(o.w / 3.4)));
      const levels = eave > 5 ? [1.65, 4.15] : [1.65];
      for (const wy of levels) {
        for (let i = 0; i < winCount; i++) {
          const u = -o.w / 2 + 1.4 + ((o.w - 2.8) * (i + 0.5)) / winCount;
          for (const sgn of [-1, 1]) {
            (rnd() > 0.9 ? litBoxes : glassBoxes).push(place(u, wy, sgn * (o.d / 2 + 0.03), 1.25, 1.22, 0.07));
            trimBoxes.push(place(u, wy - 0.64, sgn * (o.d / 2 + 0.08), 1.40, 0.06, 0.15));
          }
        }
      }
    } else {
      roofGeos.push(extrudePoly(b.r, 0.12, eave));
    }
  });

  {
    const pool = makePlacer({ cx: 107.5, cz: -74.5, a: 0.19 });
    trimBoxes.push(pool(0, 0.14, 0, 6.2, 0.10, 11.4));
    glassBoxes.push(pool(0, 0.18, 0, 4.8, 0.08, 9.8));
  }
  {
    const pv141 = makePlacer({ cx: 183.5, cz: 12.5, a: 0.19 });
    for (let c = -2; c <= 2; c++) {
      darkBoxes.push(pv141(c * 1.8, 1.25, 0, 1.68, 0.06, 2.8, 0.45));
      trimBoxes.push(pv141(c * 1.8, 1.24, 0, 1.74, 0.04, 2.86, 0.45));
    }
  }

  // =========================================================================
  // 8. SCALANIE BRYŁ BAZOWYCH + INSTANCJONOWANIE DETALI 3D
  // =========================================================================
  const addMerged = (geos, mat, withEdges = false, edgeOp = 0.17) => {
    if (!geos.length) return;
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    mesh.customDepthMaterial = depthMat;
    group.add(mesh);
    if (withEdges) {
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(merged, 34), edgeMaterial(edgeOp));
      group.add(edges);
    }
  };

  addMerged(facadeGeos, facadeMat, true, 0.17);
  addMerged(accentGeos, accentFacadeMat, false);
  addMerged(roofGeos, roofMat, false);
  addMerged(gableGeos, gableRoofMat, true, 0.15);
  addMerged(darkGeos, darkMetalMat, false);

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

  addInstances(trimBoxes, trimMat, true, true);
  addInstances(corrugatedBoxes, corrugatedMat, true, true);
  addInstances(darkBoxes, darkMetalMat, true, true);
  addInstances(glassBoxes, glassMat, false, true);
  addInstances(litBoxes, litGlassMat, false, false);

  return { group };
}
