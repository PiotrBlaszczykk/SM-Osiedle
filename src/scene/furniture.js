// Maksymalnie realistyczne zagospodarowanie terenu osiedla (1:1 wg BDOT500, GESUT, Ortofotomapy i Street View):
// - Prawdziwe ogrodzenia ze stalowych ram z siatką rombową (północny parking, zachód przy DK45, ogród przy Dino, Osiedle 14, działki);
// - Pełne ogrodzenia z płyt betonowych (granica parkingu Dino ze Street View steps/94 oraz dziedziniec Petry);
// - Żelbetowe słupy oświetleniowe ŻN z ukośnymi wysięgnikami LED i przewodami linii napowietrznej + latarnie parkowe w punktach GESUT;
// - 4 komory ciepłownicze z podwójnymi włazami żeliwnymi (GESUT: c) + szafki energetyczne (e) + ławka przy parkingu;
// - 3 szczegółowe typy pojazdów (hatchback, kombi/SUV z relingami, biały furgon dostawczy) z kołami, felgami i lusterkami;
// - Utwardzone place, parkingi, betonowe aleje garażowe z trawiastymi wysepkami, chodniki z kostki, 5-częściowy żywopłot,
//   2 przeszklone wiaty przystankowe na DK45, składowisko opału przy Osiedle 14 oraz tablica reklamowa przy wjeździe.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchMaterial, wireMeshMaterial, revealDepthMaterial } from './shaders.js';
import {
  PAVED_PLAZAS,
  ESTATE_FOOTPATHS,
  TRIMMED_HEDGES,
  SURVEYED_FENCES,
  SURVEYED_LAMPS,
  UTILITY_STRUCTURES,
  PARKED_VEHICLES,
} from '../data/surveyDetail.js';

function strip(g) {
  if (!g.attributes.normal) g.computeVertexNormals();
  const ng = g.index ? g.toNonIndexed() : g;
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', ng.attributes.position);
  out.setAttribute('normal', ng.attributes.normal);
  return out;
}

function flatPoly(pts, y) {
  const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ShapeGeometry(shape);
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  return strip(g);
}

function ribbon(pts, width, y) {
  const pos = [];
  const hw = width / 2;
  const L = pts.length;
  const off = pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(L - 1, i + 1)];
    const dx = b[0] - a[0], dz = b[1] - a[1];
    const len = Math.hypot(dx, dz) || 1;
    return [(-dz / len) * hw, (dx / len) * hw];
  });
  for (let i = 0; i < L - 1; i++) {
    const p = pts[i], q = pts[i + 1], o1 = off[i], o2 = off[i + 1];
    const a = [p[0] + o1[0], y, p[1] + o1[1]], b = [p[0] - o1[0], y, p[1] - o1[1]];
    const c = [q[0] + o2[0], y, q[1] + o2[1]], d = [q[0] - o2[0], y, q[1] - o2[1]];
    pos.push(...a, ...c, ...b, ...b, ...c, ...d);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  const P = g.attributes.position.array;
  for (let i = 0; i < P.length; i += 9) {
    const ux = P[i + 3] - P[i], uz = P[i + 5] - P[i + 2], vx = P[i + 6] - P[i], vz = P[i + 8] - P[i + 2];
    if (uz * vx - ux * vz < 0) {
      for (let k = 0; k < 3; k++) { const t = P[i + 3 + k]; P[i + 3 + k] = P[i + 6 + k]; P[i + 6 + k] = t; }
    }
  }
  return g;
}

// 3 gładko wyprofilowane, realistyczne sylwetki pojazdów (hatchback, kombi/SUV z relingami, furgon dostawczy)
export function createVehicleVariants() {
  const buildVariant = ({ len, w, hoodX, winBotX, winTopX, roofBackX, tailX, hoodY, beltY, roofY, hasRails, isVan }) => {
    const bodyParts = [];

    const prof = new THREE.Shape();
    const hl = len / 2;
    prof.moveTo(-hl + 0.08, 0.24);
    prof.lineTo(hl - 0.10, 0.23);
    prof.quadraticCurveTo(hl + 0.04, 0.34, hl - 0.02, 0.56);
    prof.quadraticCurveTo(hl - 0.12, hoodY, hoodX, beltY - 0.03);
    prof.lineTo(winBotX, beltY);
    prof.lineTo(winTopX, roofY);
    prof.lineTo(roofBackX, roofY);
    prof.lineTo(tailX, beltY + 0.02);
    prof.quadraticCurveTo(-hl + 0.02, beltY - 0.10, -hl, 0.44);
    prof.closePath();

    const bodyW = w - 0.20;
    const ext = new THREE.ExtrudeGeometry(prof, {
      depth: bodyW,
      bevelEnabled: true,
      bevelThickness: 0.09,
      bevelSize: 0.07,
      bevelSegments: 3,
      curveSegments: 8,
    });
    ext.computeVertexNormals();
    ext.translate(0, 0, -bodyW / 2);
    bodyParts.push(strip(ext));

    for (const sgn of [-1, 1]) {
      const mir = new THREE.SphereGeometry(0.09, 8, 6);
      mir.scale(1.2, 0.75, 1.3);
      mir.computeVertexNormals();
      mir.translate(winBotX - 0.18, beltY + 0.06, sgn * (w / 2 + 0.04));
      bodyParts.push(strip(mir));
    }

    if (hasRails) {
      for (const sgn of [-1, 1]) {
        const rail = new THREE.BoxGeometry((winTopX - roofBackX) * 0.86, 0.04, 0.035);
        rail.translate((winTopX + roofBackX) / 2, roofY + 0.085, sgn * (w * 0.34));
        bodyParts.push(strip(rail));
      }
    }

    const cabShape = new THREE.Shape();
    const cBackBot = isVan ? winBotX - 0.95 : tailX + 0.12;
    const cBackTop = isVan ? winTopX - 0.68 : roofBackX + 0.10;
    cabShape.moveTo(cBackBot, beltY + 0.03);
    cabShape.lineTo(winBotX - 0.05, beltY + 0.01);
    cabShape.lineTo(winTopX - 0.04, roofY - 0.03);
    cabShape.lineTo(cBackTop, roofY - 0.03);
    cabShape.closePath();
    const cab = new THREE.ExtrudeGeometry(cabShape, {
      depth: w - 0.13,
      bevelEnabled: true,
      bevelThickness: 0.03,
      bevelSize: 0.02,
      bevelSegments: 2,
    });
    cab.computeVertexNormals();
    cab.translate(0, 0, -(w - 0.13) / 2);

    const tireParts = [], rimParts = [];
    const wb = len * 0.31;
    for (const [wx, wz] of [[wb, w / 2 - 0.07], [wb, -w / 2 + 0.07], [-wb, w / 2 - 0.07], [-wb, -w / 2 + 0.07]]) {
      const arch = new THREE.CylinderGeometry(0.36, 0.36, 0.24, 16);
      arch.rotateX(Math.PI / 2);
      arch.computeVertexNormals();
      arch.translate(wx, 0.33, wz * 0.94);
      tireParts.push(strip(arch));

      const t = new THREE.CylinderGeometry(0.32, 0.32, 0.22, 18);
      t.rotateX(Math.PI / 2);
      t.computeVertexNormals();
      t.translate(wx, 0.32, wz);
      tireParts.push(strip(t));

      const r = new THREE.CylinderGeometry(0.20, 0.20, 0.235, 14);
      r.rotateX(Math.PI / 2);
      r.computeVertexNormals();
      r.translate(wx, 0.32, wz);
      rimParts.push(strip(r));
    }
    const grille = new THREE.BoxGeometry(0.06, 0.18, w * 0.54);
    grille.translate(hl + 0.04, 0.44, 0);
    tireParts.push(strip(grille));

    const plateF = new THREE.BoxGeometry(0.04, 0.10, 0.48);
    plateF.translate(hl + 0.055, 0.34, 0);
    const plateR = new THREE.BoxGeometry(0.04, 0.10, 0.48);
    plateR.translate(-hl - 0.055, 0.42, 0);
    rimParts.push(strip(plateF), strip(plateR));

    return {
      bodyGeo: mergeGeometries([mergeGeometries(bodyParts, false), mergeGeometries(rimParts, false)], false),
      cabGeo: strip(cab),
      wheelGeo: mergeGeometries(tireParts, false),
    };
  };

  return {
    hatch: buildVariant({
      len: 4.12, w: 1.78,
      hoodX: 1.55, winBotX: 0.98, winTopX: 0.30, roofBackX: -1.28, tailX: -1.78,
      hoodY: 0.72, beltY: 0.86, roofY: 1.40,
      hasRails: false, isVan: false,
    }),
    wagon: buildVariant({
      len: 4.68, w: 1.84,
      hoodX: 1.78, winBotX: 1.10, winTopX: 0.36, roofBackX: -1.76, tailX: -2.16,
      hoodY: 0.76, beltY: 0.90, roofY: 1.46,
      hasRails: true, isVan: false,
    }),
    van: buildVariant({
      len: 5.16, w: 1.98,
      hoodX: 2.18, winBotX: 1.66, winTopX: 0.96, roofBackX: -2.38, tailX: -2.48,
      hoodY: 0.88, beltY: 1.04, roofY: 2.04,
      hasRails: false, isVan: true,
    }),
  };
}

// Zachowanie kompatybilności dla world.js
export function createCarParts() {
  return createVehicleVariants().wagon;
}

export function buildFurniture({ garageRows, roads, plinth, quality = 'high' }) {
  const group = new THREE.Group();
  const depthMat = revealDepthMaterial();

  const chromeMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0xe6ebf3, metalness: 0.95, roughness: 0.17, clearcoat: 0.9 }),
    { sweep: 0.7 }
  );
  const frameSteelMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0x7b828e, metalness: 0.84, roughness: 0.36 }),
    { sweep: 0.42, aoHeight: 0.6 }
  );
  const concretePoleMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0x9aa0ab, metalness: 0.38, roughness: 0.74 }),
    { mode: 'concrete', sweep: 0.32, aoHeight: 1.2 }
  );
  const darkMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0x1c1f26, metalness: 0.80, roughness: 0.36, clearcoat: 0.35 }),
    { sweep: 0.3, aoHeight: 1.0 }
  );
  const concreteMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0x383c44, metalness: 0.32, roughness: 0.75 }),
    { mode: 'concrete', sweep: 0.22 }
  );
  const paverMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0x4b505a, metalness: 0.34, roughness: 0.68 }),
    { mode: 'pavers', sweep: 0.28 }
  );
  const gravelMat = patchMaterial(
    new THREE.MeshStandardMaterial({ color: 0x343840, roughness: 0.88, metalness: 0.22 }),
    { mode: 'gravel', sweep: 0.20 }
  );
  const asphaltPlazaMat = patchMaterial(
    new THREE.MeshStandardMaterial({ color: 0x23262c, roughness: 0.82, metalness: 0.28 }),
    { mode: 'asphalt', sweep: 0.18 }
  );
  const curbMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0x8d939e, metalness: 0.52, roughness: 0.54 }),
    { sweep: 0.36 }
  );
  const hedgeMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0x626874, metalness: 0.58, roughness: 0.60 }),
    { mode: 'foliage', sweep: 0.30, aoHeight: 0.85 }
  );
  const wallFenceMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0x868c97, metalness: 0.38, roughness: 0.72 }),
    { mode: 'concrete', sweep: 0.36, aoHeight: 0.8 }
  );
  const lampGlowMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color(4.5, 4.7, 5.2),
    toneMapped: false,
  });
  const markingMat = patchMaterial(
    new THREE.MeshStandardMaterial({
      color: 0xd2d9e5,
      roughness: 0.52,
      metalness: 0.35,
      polygonOffset: true,
      polygonOffsetFactor: -4,
      polygonOffsetUnits: -4,
    }),
    { sweep: 0.35, rim: 0.6 }
  );

  // =========================================================================
  // 1. NAWIERZCHNIE UTWARDZONE: PLACE, PARKINGI, ALEJE GARAŻOWE I CHODNIKI Z KOSTKI
  // =========================================================================
  const concreteGeos = [];
  const gravelGeos = [];
  const asphaltGeos = [];
  const paverGeos = [];
  const curbGeos = [];
  const markingGeos = [];

  for (const pl of PAVED_PLAZAS) {
    if (pl.kind === 'parking_gravel') gravelGeos.push(flatPoly(pl.pts, 0.11));
    else if (pl.kind === 'asphalt') asphaltGeos.push(flatPoly(pl.pts, 0.11));
    else concreteGeos.push(flatPoly(pl.pts, 0.115));
  }

  // Trawiasta wysepka przed wejściem do Petry (widoczna na BDOT500 i Google Sat!)
  {
    const isl = new THREE.CylinderGeometry(4.8, 5.0, 0.18, 20);
    isl.scale(0.68, 1, 1.35);
    isl.rotateY(-0.22);
    isl.translate(-92.2, 0.12, 46.8);
    curbGeos.push(strip(isl));
  }

  // Betonowe aleje manewrowe między 3 rzędami garaży (tylko w alejach między rzędami, z zachowaniem trawiastych wysepek!)
  if (garageRows.length >= 3) {
    const skew = 0.188; // ~10.8 deg
    for (const [lx, lw, lz] of [[-29.2, 13.5, 79.2], [-9.4, 13.8, 82.6]]) {
      const slab = new THREE.BoxGeometry(lw, 0.08, 56.5);
      slab.rotateY(-skew);
      slab.translate(lx, 0.095, lz);
      concreteGeos.push(strip(slab));
    }
    // Krawężniki wokół zaokrąglonych trawiastych wysepek na północnych szczytach rzędów garaży (grid_orto_pg.png!)
    for (const [ix, iz, iw] of [[-37.2, 47.4, 6.4], [0.8, 54.8, 6.6]]) {
      const ring = new THREE.TorusGeometry(iw * 0.45, 0.14, 8, 20);
      ring.rotateX(Math.PI / 2);
      ring.translate(ix, 0.15, iz);
      curbGeos.push(strip(ring));
    }
  }

  // Wszystkie chodniki z kostki brukowej i alejki osiedlowe (w tym alejki V na placu zabaw!)
  for (const fp of ESTATE_FOOTPATHS) {
    paverGeos.push(ribbon(fp.pts, fp.w, 0.135));
  }

  // Pasy drogowe na DK45 + przejście dla pieszych na skrzyżowaniu płn. + linie parkingowe pod Dino
  const primary = roads.find((r) => r.kind === 'primary');
  if (primary) {
    const clipped = primary.pts.filter(([x, z]) => Math.abs(x - plinth.cx) < plinth.w / 2 + 25 && Math.abs(z - plinth.cz) < plinth.d / 2 + 25);
    if (clipped.length >= 2) {
      for (let i = 0; i < clipped.length - 1; i++) {
        const [x1, z1] = clipped[i], [x2, z2] = clipped[i + 1];
        const segLen = Math.hypot(x2 - x1, z2 - z1);
        const ang = Math.atan2(z2 - z1, x2 - x1);
        const nx = -Math.sin(ang) * 3.7, nz = Math.cos(ang) * 3.7;
        markingGeos.push(ribbon([[x1 + nx, z1 + nz], [x2 + nx, z2 + nz]], 0.15, 0.215));
        markingGeos.push(ribbon([[x1 - nx, z1 - nz], [x2 - nx, z2 - nz]], 0.15, 0.215));
        for (let d = 2; d < segLen - 3; d += 7.5) {
          const f1 = d / segLen, f2 = Math.min(1, (d + 3.0) / segLen);
          markingGeos.push(ribbon([[x1 + (x2 - x1) * f1, z1 + (z2 - z1) * f1], [x1 + (x2 - x1) * f2, z1 + (z2 - z1) * f2]], 0.14, 0.215));
        }
      }
    }
    // Pasy przejścia dla pieszych (zebra) przez DK45 na północy (widoczne na lasowice-wielkie-satelita.png!)
    for (let s = -2.8; s <= 2.8; s += 0.8) {
      const bar = new THREE.BoxGeometry(0.45, 0.02, 3.6);
      bar.rotateY(-0.26);
      bar.translate(-90.5 + s * 0.96, 0.22, -55.0 + s * 0.25);
      markingGeos.push(strip(bar));
    }
  }

  // Linie miejsc postojowych + 2 koperty dla niepełnosprawnych pod Dino (widoczne na Google Sat!)
  for (let i = 0; i < 11; i++) {
    const z = -2.0 + i * 2.85;
    const x = 123.5 - i * 0.54;
    const line = new THREE.BoxGeometry(4.8, 0.02, 0.12);
    line.rotateY(-0.19);
    line.translate(x, 0.135, z);
    markingGeos.push(strip(line));
  }
  for (const dx of [130.5, 134.2]) {
    const dis = new THREE.BoxGeometry(3.2, 0.02, 4.6);
    dis.rotateY(-0.19);
    dis.translate(dx, 0.135, -16.8 + (dx - 130.5) * 0.19);
    markingGeos.push(strip(dis));
  }

  const addStatic = (geos, mat, cast = false) => {
    if (!geos.length) return;
    const m = new THREE.Mesh(mergeGeometries(geos, false), mat);
    m.castShadow = cast;
    m.receiveShadow = true;
    if (cast) m.customDepthMaterial = depthMat;
    group.add(m);
  };
  addStatic(concreteGeos, concreteMat);
  addStatic(gravelGeos, gravelMat);
  addStatic(asphaltGeos, asphaltPlazaMat);
  addStatic(paverGeos, paverMat);
  addStatic(curbGeos, curbMat, true);
  addStatic(markingGeos, markingMat);

  // =========================================================================
  // 2. OGRODZENIA Z BDOT500 I STREET VIEW (ramy z siatką rombową + płoty betonowe)
  // =========================================================================
  const frameBoxes = [];
  const wallGeos = [];
  const meshPos = [], meshUv = [];

  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const Y = new THREE.Vector3(0, 1, 0);

  for (const fence of SURVEYED_FENCES) {
    const isWall = fence.kind === 'concrete_wall';
    const H = isWall ? 1.92 : 1.32;
    const spanTarget = isWall ? 2.05 : 2.45;

    for (let s = 0; s < fence.pts.length - 1; s++) {
      const [x1, z1] = fence.pts[s], [x2, z2] = fence.pts[s + 1];
      const totalLen = Math.hypot(x2 - x1, z2 - z1);
      if (totalLen < 0.5) continue;
      const panels = Math.max(1, Math.round(totalLen / spanTarget));
      const ang = Math.atan2(z2 - z1, x2 - x1);
      const qSeg = new THREE.Quaternion().setFromAxisAngle(Y, -ang);

      for (let i = 0; i < panels; i++) {
        const f0 = i / panels, f1 = (i + 1) / panels, fm = (i + 0.5) / panels;
        const ax = x1 + (x2 - x1) * f0, az = z1 + (z2 - z1) * f0;
        const bx = x1 + (x2 - x1) * f1, bz = z1 + (z2 - z1) * f1;
        const mx = x1 + (x2 - x1) * fm, mz = z1 + (z2 - z1) * fm;
        const pLen = totalLen / panels;

        if (isWall) {
          // Betonowy słupek teowy + 4 poziome płyty prefabrykowane (dokładnie jak płot przy Dino na steps/94!)
          const post = new THREE.BoxGeometry(0.14, H + 0.12, 0.16);
          post.rotateY(-ang);
          post.translate(ax, (H + 0.12) / 2 + 0.08, az);
          wallGeos.push(strip(post));

          for (let slab = 0; slab < 4; slab++) {
            const sy = 0.31 + slab * 0.46;
            const panel = new THREE.BoxGeometry(pLen - 0.08, 0.43, 0.07);
            panel.rotateY(-ang);
            panel.translate(mx, sy, mz);
            wallGeos.push(strip(panel));
          }
          if (i === panels - 1) {
            const endP = new THREE.BoxGeometry(0.14, H + 0.12, 0.16);
            endP.rotateY(-ang);
            endP.translate(bx, (H + 0.12) / 2 + 0.08, bz);
            wallGeos.push(strip(endP));
          }
        } else {
          // Stalowy słupek + prostokątna rama z kątownika + przezierna siatka rombowa (steps/68!)
          frameBoxes.push(new THREE.Matrix4().compose(new THREE.Vector3(ax, H / 2 + 0.12, az), qSeg, new THREE.Vector3(0.055, H + 0.08, 0.055)));
          if (i === panels - 1) {
            frameBoxes.push(new THREE.Matrix4().compose(new THREE.Vector3(bx, H / 2 + 0.12, bz), qSeg, new THREE.Vector3(0.055, H + 0.08, 0.055)));
          }
          // Górny i dolny pręt ramy stalowej
          frameBoxes.push(new THREE.Matrix4().compose(new THREE.Vector3(mx, H + 0.06, mz), qSeg, new THREE.Vector3(pLen - 0.08, 0.035, 0.035)));
          frameBoxes.push(new THREE.Matrix4().compose(new THREE.Vector3(mx, 0.24, mz), qSeg, new THREE.Vector3(pLen - 0.08, 0.030, 0.030)));

          // Tafla siatki plecionej wewnątrz ramy
          const y0 = 0.25, y1 = H + 0.05;
          meshPos.push(ax, y0, az, bx, y0, bz, bx, y1, bz, ax, y0, az, bx, y1, bz, ax, y1, az);
          meshUv.push(0, 0, pLen, 0, pLen, y1 - y0, 0, 0, pLen, y1 - y0, 0, y1 - y0);
        }
      }
    }
  }

  addStatic(wallGeos, wallFenceMat, true);

  if (frameBoxes.length) {
    const frames = new THREE.InstancedMesh(unitBox, frameSteelMat, frameBoxes.length);
    frameBoxes.forEach((m, i) => frames.setMatrixAt(i, m));
    frames.instanceMatrix.needsUpdate = true;
    frames.castShadow = true;
    frames.customDepthMaterial = depthMat;
    group.add(frames);
  }
  if (meshPos.length) {
    const mg = new THREE.BufferGeometry();
    mg.setAttribute('position', new THREE.Float32BufferAttribute(meshPos, 3));
    mg.setAttribute('uv', new THREE.Float32BufferAttribute(meshUv, 2));
    mg.computeVertexNormals();
    const wireMesh = new THREE.Mesh(mg, wireMeshMaterial());
    group.add(wireMesh);
  }

  // =========================================================================
  // 3. ŻYWOPŁOTY PRZYCIĘTE (gęste krzewiaste szpalery z miękkim liściastym reliefem)
  // =========================================================================
  const hedgeGeos = [];
  for (const h of TRIMMED_HEDGES) {
    for (let i = 0; i < h.pts.length - 1; i++) {
      const [x1, z1] = h.pts[i], [x2, z2] = h.pts[i + 1];
      const len = Math.hypot(x2 - x1, z2 - z1);
      const ang = Math.atan2(z2 - z1, x2 - x1);
      const count = Math.max(3, Math.round(len / 0.62));
      for (let k = 0; k < count; k++) {
        const f = count === 1 ? 0.5 : k / (count - 1);
        const hx = x1 + (x2 - x1) * f;
        const hz = z1 + (z2 - z1) * f;
        const tuft = new THREE.SphereGeometry(1, 9, 7);
        const p = tuft.attributes.position;
        const seed = k * 1.9 + i * 3.7;
        for (let vi = 0; vi < p.count; vi++) {
          const vx = p.getX(vi), vy = p.getY(vi), vz = p.getZ(vi);
          const flatTop = vy > 0.35 ? 0.35 + (vy - 0.35) * 0.35 : vy;
          const n = 0.88 + 0.14 * Math.sin(vx * 4.2 + seed) * Math.cos(vz * 3.9 - seed);
          p.setXYZ(vi, vx * 0.52 * n, flatTop * (h.h * 0.62) * n, vz * (h.w * 0.58) * n);
        }
        tuft.computeVertexNormals();
        tuft.rotateY(-ang);
        tuft.translate(hx, 0.08 + h.h * 0.52, hz);
        hedgeGeos.push(strip(tuft));
      }
    }
  }
  addStatic(hedgeGeos, hedgeMat, true);

  // =========================================================================
  // 4. SŁUPY ŻELBETOWE ŻN Z LINIĄ NAPOWIETRZNĄ + LATARNIE PARKOWE (GESUT!)
  // =========================================================================
  const concreteLamps = SURVEYED_LAMPS.filter((l) => l.kind === 'concrete_pole');
  const parkLamps = SURVEYED_LAMPS.filter((l) => l.kind !== 'concrete_pole');

  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), s1 = new THREE.Vector3(1, 1, 1), p3 = new THREE.Vector3();

  if (concreteLamps.length) {
    // Polski słup żelbetowy ŻN (wys. 7.4 m, lekko zbieżny prostokątny przekrój) + ukośny wysięgnik rurowy
    const znPost = (() => {
      const post = new THREE.BoxGeometry(0.22, 7.4, 0.16);
      post.translate(0, 3.7, 0);
      return strip(post);
    })();
    const znArm = (() => {
      const arm = new THREE.CylinderGeometry(0.028, 0.034, 1.55, 7);
      arm.rotateZ(-1.12);
      arm.translate(0.66, 7.05, 0);
      const brace = new THREE.CylinderGeometry(0.018, 0.02, 0.85, 6);
      brace.rotateZ(-0.78);
      brace.translate(0.34, 6.72, 0);
      return mergeGeometries([strip(arm), strip(brace)], false);
    })();
    const znHead = (() => {
      const h = new THREE.BoxGeometry(0.56, 0.11, 0.24);
      h.rotateZ(-0.14);
      h.translate(1.42, 7.36, 0);
      return strip(h);
    })();
    const znLed = (() => {
      const l = new THREE.BoxGeometry(0.42, 0.04, 0.17);
      l.rotateZ(-0.14);
      l.translate(1.42, 7.30, 0);
      return strip(l);
    })();

    const imPost = new THREE.InstancedMesh(znPost, concretePoleMat, concreteLamps.length);
    const imArm = new THREE.InstancedMesh(znArm, chromeMat, concreteLamps.length);
    const imHead = new THREE.InstancedMesh(znHead, darkMat, concreteLamps.length);
    const imLed = new THREE.InstancedMesh(znLed, lampGlowMat, concreteLamps.length);
    concreteLamps.forEach((l, i) => {
      q.setFromAxisAngle(Y, l.rot);
      p3.set(l.x, 0.10, l.z);
      m4.compose(p3, q, s1);
      imPost.setMatrixAt(i, m4);
      imArm.setMatrixAt(i, m4);
      imHead.setMatrixAt(i, m4);
      imLed.setMatrixAt(i, m4);
    });
    imPost.castShadow = true;
    imPost.customDepthMaterial = depthMat;
    group.add(imPost, imArm, imHead, imLed);

    // Przewody linii napowietrznej niskiego napięcia rozpięte ze zwisem między słupami ŻN (Street View!)
    const lineGroups = {};
    for (const l of concreteLamps) {
      if (!l.lineGroup) continue;
      (lineGroups[l.lineGroup] = lineGroups[l.lineGroup] || []).push(l);
    }
    const wireVerts = [];
    for (const poles of Object.values(lineGroups)) {
      for (let i = 0; i < poles.length - 1; i++) {
        const a = poles[i], b = poles[i + 1];
        const steps = 12;
        for (let k = 0; k < steps; k++) {
          const t0 = k / steps, t1 = (k + 1) / steps;
          const sag0 = Math.sin(t0 * Math.PI) * 0.52;
          const sag1 = Math.sin(t1 * Math.PI) * 0.52;
          wireVerts.push(
            a.x + (b.x - a.x) * t0, 6.85 - sag0, a.z + (b.z - a.z) * t0,
            a.x + (b.x - a.x) * t1, 6.85 - sag1, a.z + (b.z - a.z) * t1
          );
        }
      }
    }
    if (wireVerts.length) {
      const wg = new THREE.BufferGeometry();
      wg.setAttribute('position', new THREE.Float32BufferAttribute(wireVerts, 3));
      const wireLines = new THREE.LineSegments(
        wg,
        new THREE.LineBasicMaterial({ color: 0x767d8a, transparent: true, opacity: 0.45 })
      );
      group.add(wireLines);
    }
  }

  if (parkLamps.length) {
    const poleGeo = (() => {
      const p = new THREE.CylinderGeometry(0.055, 0.085, 4.6, 8);
      p.translate(0, 2.3, 0);
      const arm = new THREE.CylinderGeometry(0.035, 0.045, 0.95, 7);
      arm.rotateZ(-1.18);
      arm.translate(0.40, 4.52, 0);
      return mergeGeometries([strip(p), strip(arm)], false);
    })();
    const headGeo = (() => {
      const h = new THREE.BoxGeometry(0.46, 0.09, 0.20);
      h.translate(0.84, 4.70, 0);
      return strip(h);
    })();
    const ledGeo = (() => {
      const l = new THREE.BoxGeometry(0.36, 0.035, 0.14);
      l.translate(0.84, 4.65, 0);
      return strip(l);
    })();
    const poles = new THREE.InstancedMesh(poleGeo, chromeMat, parkLamps.length);
    const heads = new THREE.InstancedMesh(headGeo, darkMat, parkLamps.length);
    const leds = new THREE.InstancedMesh(ledGeo, lampGlowMat, parkLamps.length);
    parkLamps.forEach((l, i) => {
      q.setFromAxisAngle(Y, l.rot);
      p3.set(l.x, 0.10, l.z);
      m4.compose(p3, q, s1);
      poles.setMatrixAt(i, m4);
      heads.setMatrixAt(i, m4);
      leds.setMatrixAt(i, m4);
    });
    poles.castShadow = true;
    poles.customDepthMaterial = depthMat;
    group.add(poles, heads, leds);
  }

  // =========================================================================
  // 5. KOMORY CIEPŁOWNICZE (GESUT: c), SZAFKI ENERGETYCZNE, WIATY PRZYSTANKOWE I ŁAWKA PRZY PARKINGU
  // =========================================================================
  const utilConcrete = [], utilMetal = [], utilDark = [], utilGlass = [];

  for (const [cx, cz] of UTILITY_STRUCTURES.heatingChambers) {
    const slab = new THREE.BoxGeometry(2.15, 0.16, 1.65);
    slab.rotateY(-0.19);
    slab.translate(cx, 0.15, cz);
    utilConcrete.push(strip(slab));
    for (const off of [-0.52, 0.52]) {
      const lid = new THREE.CylinderGeometry(0.34, 0.34, 0.04, 14);
      lid.translate(cx + off * 0.98, 0.24, cz + off * 0.19);
      utilDark.push(strip(lid));
    }
  }

  for (const [ex, ez, erot] of UTILITY_STRUCTURES.electricCabinets) {
    const cab = new THREE.BoxGeometry(0.92, 1.28, 0.42);
    cab.rotateY(-erot);
    cab.translate(ex, 0.74, ez);
    utilMetal.push(strip(cab));
    const base = new THREE.BoxGeometry(0.98, 0.20, 0.48);
    base.rotateY(-erot);
    base.translate(ex, 0.18, ez);
    utilConcrete.push(strip(base));
  }

  // Drewniano-stalowa ławka tuż przy północnym ogrodzeniu i szafce energetycznej (dokładnie z steps/68/media_0.png!)
  {
    const bx = 25.4, bz = -43.2, brot = -0.19;
    const seat = new THREE.BoxGeometry(1.85, 0.06, 0.44);
    seat.rotateY(brot);
    seat.translate(bx, 0.54, bz);
    const back = new THREE.BoxGeometry(1.85, 0.34, 0.05);
    back.rotateY(brot);
    back.translate(bx + 0.04, 0.84, bz - 0.20);
    utilDark.push(strip(seat), strip(back));
    const cab2 = new THREE.BoxGeometry(0.84, 1.15, 0.38);
    cab2.rotateY(brot);
    cab2.translate(bx + 1.45, 0.66, bz + 0.22);
    utilMetal.push(strip(cab2));
  }

  // 2 przeszklone wiaty przystankowe autobusów PKS przy DK45 + słupki znaku D-15
  for (const [sx, sz, srot] of [[-93.8, -36.5, -1.84], [-104.2, -49.5, 1.30]]) {
    const qB = new THREE.Quaternion().setFromAxisAngle(Y, srot);
    const addPart = (arr, w, h, d, ox, oy, oz) => {
      const g = new THREE.BoxGeometry(w, h, d);
      g.applyMatrix4(new THREE.Matrix4().compose(
        new THREE.Vector3(sx, 0.14, sz).add(new THREE.Vector3(ox, oy, oz).applyQuaternion(qB)),
        qB,
        s1
      ));
      arr.push(strip(g));
    };
    addPart(utilDark, 3.6, 0.10, 1.65, 0, 2.32, 0);          // dach wiaty
    addPart(utilGlass, 3.4, 2.1, 0.05, 0, 1.18, -0.74);      // tylna szyba
    addPart(utilGlass, 0.05, 2.1, 1.45, -1.7, 1.18, 0);      // boczna szyba L
    addPart(utilGlass, 0.05, 2.1, 1.45, 1.7, 1.18, 0);       // boczna szyba P
    addPart(utilMetal, 2.6, 0.06, 0.38, 0, 0.48, -0.45);     // ławka w wiacie
    addPart(utilMetal, 0.06, 2.55, 0.06, 2.35, 1.28, 0.45);  // słupek znaku D-15
    addPart(utilMetal, 0.48, 0.58, 0.04, 2.35, 2.32, 0.45);  // tarcza znaku przystanku
  }

  // Duża dwusłupowa tablica reklamowa przy północnej drodze (widoczna w tle na steps/68!)
  {
    const b = new THREE.BoxGeometry(5.2, 2.45, 0.18);
    b.rotateY(0.28);
    b.translate(96.5, 3.25, -42.5);
    utilMetal.push(strip(b));
    for (const off of [-1.8, 1.8]) {
      const leg = new THREE.CylinderGeometry(0.09, 0.10, 3.4, 8);
      leg.translate(96.5 + off * 0.96, 1.75, -42.5 - off * 0.27);
      utilDark.push(strip(leg));
    }
  }

  // Pryzma kruszywa / opału na zapleczu gospodarczym Osiedle 14 ([18.5, 97.5] — ciemna hałda na Ortofotomapie!)
  {
    const heap = new THREE.IcosahedronGeometry(1, 2);
    const p = heap.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = Math.max(0, p.getY(i)), z = p.getZ(i);
      const n = 0.82 + 0.22 * Math.sin(x * 4.1 + z * 3.7);
      p.setXYZ(i, x * 4.6 * n, y * 1.45 * n, z * 5.4 * n);
    }
    heap.computeVertexNormals();
    heap.translate(17.8, 0.10, 97.2);
    utilDark.push(strip(heap));
  }

  addStatic(utilConcrete, concreteMat, true);
  addStatic(utilMetal, frameSteelMat, true);
  addStatic(utilDark, darkMat, true);
  addStatic(utilGlass, patchMaterial(new THREE.MeshPhysicalMaterial({ color: 0x0b0e14, metalness: 0.95, roughness: 0.08, transparent: true, opacity: 0.62 }), { sweep: 0.5 }), false);

  // =========================================================================
  // 6. ZAPARKOWANE POJAZDY (HATCHBACK, KOMBI/SUV, FURGON) W PRAWDZIWYCH MIEJSCACH
  // =========================================================================
  const variants = createVehicleVariants();
  const carSilverMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0xc2c8d4, metalness: 0.92, roughness: 0.19, clearcoat: 1.0 }),
    { sweep: 0.68, aoHeight: 0.65 }
  );
  const carDarkBodyMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0x363b45, metalness: 0.90, roughness: 0.22, clearcoat: 1.0 }),
    { sweep: 0.58, aoHeight: 0.65 }
  );
  const carWhiteBodyMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0xe6ebf3, metalness: 0.72, roughness: 0.24, clearcoat: 1.0 }),
    { sweep: 0.72, aoHeight: 0.65 }
  );
  const carGlassMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0x05070b, metalness: 1.0, roughness: 0.05, clearcoat: 1.0 }),
    { sweep: 0.55 }
  );
  const tireMat = patchMaterial(
    new THREE.MeshStandardMaterial({ color: 0x111216, roughness: 0.9, metalness: 0.1 }),
    { sweep: 0.05 }
  );

  for (const [vKey, geos] of Object.entries(variants)) {
    const list = PARKED_VEHICLES.filter((v) => (v[3] || 'hatch') === vKey);
    if (!list.length) continue;

    // Rozdział kolorystyczny w ramach czarno-srebrnej palety (jasne srebro/biel, średni tytan, głęboki grafit — jak prawdziwe auta na Street View!)
    const buckets = [[], [], []];
    list.forEach((item, idx) => {
      const bIdx = vKey === 'van' ? 2 : idx % 3;
      buckets[bIdx].push(item);
    });
    const bodyMats = [carSilverMat, carDarkBodyMat, carWhiteBodyMat];

    buckets.forEach((sub, bi) => {
      if (!sub.length) return;
      const bodies = new THREE.InstancedMesh(geos.bodyGeo, bodyMats[bi], sub.length);
      const cabs = new THREE.InstancedMesh(geos.cabGeo, carGlassMat, sub.length);
      const wheels = new THREE.InstancedMesh(geos.wheelGeo, tireMat, sub.length);
      sub.forEach(([x, z, rot], i) => {
        q.setFromAxisAngle(Y, rot);
        p3.set(x, 0.11, z);
        m4.compose(p3, q, s1);
        bodies.setMatrixAt(i, m4);
        cabs.setMatrixAt(i, m4);
        wheels.setMatrixAt(i, m4);
      });
      for (const im of [bodies, cabs, wheels]) {
        im.instanceMatrix.needsUpdate = true;
        im.castShadow = true;
        im.receiveShadow = true;
        im.customDepthMaterial = depthMat;
        group.add(im);
      }
    });
  }

  return { group };
}
