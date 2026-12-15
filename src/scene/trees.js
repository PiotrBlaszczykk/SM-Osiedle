// Botanicznie wierna roślinność osiedla w Lasowicach Wielkich (5 gatunków drzew + szpalery tuj + krzewy):
// 1. Wierzby płaczące ('willow') ze zwisającymi kaskadami gałęzi nad placem zabaw i przy ul. Osiedle (Street View!);
// 2. Brzozy ('birch') z jasnymi, rozwidlonymi pniami i ażurową koroną (wjazd w ul. Osiedle na Street View!);
// 3. Dojrzałe drzewa liściaste ('deciduous': lipy, klony, jesiony) wzdłuż północnej drogi i przy garażach;
// 4. Świerki ('spruce') o gęstym stożkowym pokroju do samej ziemi (szpaler zachodni z BDOT500 i ogród przy Dino);
// 5. Sosny ('pine') w lesie za DK45;
// 6. Szpalery kolumnowych tuj pod wschodnimi ścianami bloków (sv_east_facade.png!) i wzdłuż Dino + kępy krzewów.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchMaterial, revealDepthMaterial } from './shaders.js';
import { THUJA_ROWS, BUSH_CLUSTERS } from '../data/surveyDetail.js';

function strip(g) {
  const ng = g.index ? g.toNonIndexed() : g;
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', ng.attributes.position);
  if (!ng.attributes.normal) ng.computeVertexNormals();
  out.setAttribute('normal', ng.attributes.normal);
  return out;
}

function organicBlob(rx, ry, rz, detail, seed) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n =
      0.84 +
      0.16 * Math.sin(x * 3.5 + seed) * Math.cos(z * 3.2 - seed * 0.7) +
      0.11 * Math.sin(y * 4.6 + x * 2.7 + seed * 1.3) +
      0.06 * Math.cos(z * 6.3 + y * 5.2 + seed * 2.1);
    p.setXYZ(i, x * rx * n, y * ry * n, z * rz * n);
  }
  g.computeVertexNormals();
  return strip(g);
}

function limbGeo(x1, y1, z1, x2, y2, z2, r1, r2) {
  const a = new THREE.Vector3(x1, y1, z1), b = new THREE.Vector3(x2, y2, z2);
  const c = new THREE.CylinderGeometry(r2, r1, a.distanceTo(b), 6);
  c.applyMatrix4(
    new THREE.Matrix4().compose(
      a.clone().add(b).multiplyScalar(0.5),
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()),
      new THREE.Vector3(1, 1, 1)
    )
  );
  return strip(c);
}

// 1. Wierzba płacząca (szerokie konary + kopuła + 16 zwisających pionowych zasłon listowia!)
function createWillowGeos() {
  const trunkParts = [
    limbGeo(0, 0, 0, 0.1, 3.2, -0.05, 0.36, 0.24),
    limbGeo(0.1, 2.9, -0.05, 1.85, 6.2, 0.65, 0.16, 0.08),
    limbGeo(0.1, 3.0, -0.05, -1.75, 6.4, -0.55, 0.16, 0.08),
    limbGeo(0.1, 2.8, -0.05, 0.45, 6.1, -1.85, 0.15, 0.08),
    limbGeo(0.1, 3.1, -0.05, -0.55, 6.3, 1.80, 0.15, 0.08),
  ];

  const crownParts = [];
  // Górna kopuła korony
  const domes = [
    [0, 7.8, 0, 2.6, 1.8, 2.5, 1.2],
    [1.8, 6.9, 0.7, 2.0, 1.5, 1.9, 2.5],
    [-1.8, 7.0, -0.6, 2.0, 1.5, 1.9, 3.8],
    [0.6, 6.8, -1.8, 1.9, 1.4, 1.9, 5.1],
    [-0.6, 6.9, 1.8, 1.9, 1.4, 1.9, 6.4],
  ];
  for (const [x, y, z, rx, ry, rz, s] of domes) {
    const b = organicBlob(rx, ry, rz, 2, s);
    b.translate(x, y, z);
    crownParts.push(b);
  }
  // Charakterystyczne długie, zwisające warkocze wierzby płaczącej
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + (i % 2) * 0.14;
    const rad = 2.35 + (i % 3) * 0.48;
    const h = 2.1 + (i % 3) * 0.35;
    const yMid = 4.35 + (i % 2) * 0.45;
    const strand = organicBlob(0.58, h, 0.54, 1, 10 + i * 1.7);
    strand.translate(Math.cos(a) * rad, yMid, Math.sin(a) * rad);
    crownParts.push(strand);
  }

  return { trunk: mergeGeometries(trunkParts, false), crown: mergeGeometries(crownParts, false) };
}

// 2. Brzoza (smukły podwójny jasny pień + lekka wysoka korona)
function createBirchGeos() {
  const trunkParts = [
    limbGeo(0, 0, 0, 0.28, 5.2, 0.12, 0.18, 0.09),
    limbGeo(0.28, 5.1, 0.12, 0.55, 9.6, 0.25, 0.09, 0.04),
    limbGeo(0.04, 0.9, -0.04, -0.52, 5.4, -0.22, 0.14, 0.08),
    limbGeo(-0.52, 5.3, -0.22, -0.85, 8.9, -0.35, 0.08, 0.04),
  ];
  const specs = [
    [0.4, 8.6, 0.2, 1.55, 1.95, 1.45, 1.4],
    [-0.8, 7.9, -0.3, 1.45, 1.75, 1.40, 2.9],
    [1.2, 6.8, -0.5, 1.25, 1.45, 1.20, 4.1],
    [-1.3, 6.4, 0.6, 1.20, 1.40, 1.20, 5.6],
    [0.1, 10.4, 0.0, 1.20, 1.55, 1.15, 7.2],
    [0.7, 5.5, 0.9, 1.05, 1.25, 1.05, 8.8],
  ];
  const crownParts = specs.map(([x, y, z, rx, ry, rz, s]) => {
    const b = organicBlob(rx, ry, rz, 2, s);
    b.translate(x, y, z);
    return b;
  });
  return { trunk: mergeGeometries(trunkParts, false), crown: mergeGeometries(crownParts, false) };
}

// 3. Drzewo liściaste (lipa / klon / jesion)
function createDeciduousGeos() {
  const trunkParts = [
    limbGeo(0, 0, 0, 0, 3.8, 0, 0.30, 0.16),
    limbGeo(0, 3.1, 0, 1.20, 5.3, 0.45, 0.12, 0.06),
    limbGeo(0, 3.3, 0, -1.10, 5.5, -0.50, 0.11, 0.06),
    limbGeo(0, 3.0, 0, 0.35, 5.1, -1.15, 0.11, 0.06),
    limbGeo(0, 3.4, 0, -0.45, 5.6, 1.10, 0.10, 0.05),
  ];
  const canopySpecs = [
    [0.0, 7.7, 0.0, 2.3, 1.9, 2.2, 1.1],
    [1.7, 6.3, 0.6, 1.8, 1.5, 1.7, 2.3],
    [-1.6, 6.5, -0.5, 1.9, 1.55, 1.8, 3.7],
    [0.6, 6.2, -1.65, 1.7, 1.45, 1.7, 4.9],
    [-0.7, 6.4, 1.6, 1.75, 1.5, 1.65, 6.2],
    [1.25, 7.9, -1.0, 1.6, 1.4, 1.5, 7.4],
    [-1.2, 8.0, 0.9, 1.55, 1.4, 1.55, 8.8],
    [2.15, 5.2, -0.5, 1.3, 1.1, 1.25, 10.1],
    [-2.05, 5.3, 0.7, 1.35, 1.1, 1.3, 11.4],
    [0.15, 9.1, -0.1, 1.45, 1.2, 1.4, 12.6],
    [0.9, 5.1, 1.5, 1.25, 1.05, 1.2, 13.9],
  ];
  const crownParts = canopySpecs.map(([x, y, z, rx, ry, rz, s]) => {
    const b = organicBlob(rx, ry, rz, 2, s);
    b.translate(x, y, z);
    return b;
  });
  return { trunk: mergeGeometries(trunkParts, false), crown: mergeGeometries(crownParts, false) };
}

// 4. Świerk (gęsty, smukły stożek gałęzi od samej ziemi do ostrego wierzchołka)
function createSpruceGeos() {
  const trunk = limbGeo(0, 0, 0, 0, 9.6, 0, 0.22, 0.05);
  const crownParts = [];
  const tiers = 8;
  for (let i = 0; i < tiers; i++) {
    const f = i / (tiers - 1);
    const y = 1.35 + f * 7.9;
    const r = 2.25 * (1 - f * 0.80);
    const h = 1.05 * (1 - f * 0.35);
    const lobes = i < 5 ? 4 : 3;
    for (let k = 0; k < lobes; k++) {
      const a = i * 0.9 + (k / lobes) * Math.PI * 2;
      const b = organicBlob(r * 0.76, h * 0.56, r * 0.72, 1, 20 + i * 3.1 + k);
      b.translate(Math.cos(a) * r * 0.26, y, Math.sin(a) * r * 0.26);
      crownParts.push(b);
    }
  }
  const tip = new THREE.ConeGeometry(0.46, 1.45, 7);
  tip.translate(0, 9.75, 0);
  crownParts.push(strip(tip));
  return { trunk, crown: mergeGeometries(crownParts, false) };
}

// 5. Sosna (wysoki goły pień + parasolowate piętra igliwia u góry)
function createPineGeos() {
  const trunk = limbGeo(0, 0, 0, 0, 10.6, 0, 0.25, 0.09);
  const tiers = [
    [5.2, 2.30, 1.1, 0.18, -0.12, 1.5],
    [6.6, 2.10, 1.05, -0.16, 0.14, 2.9],
    [7.9, 1.85, 1.0, 0.12, 0.16, 4.3],
    [9.1, 1.55, 0.95, -0.1, -0.12, 5.7],
    [10.2, 1.20, 0.9, 0.06, 0.05, 7.1],
    [11.1, 0.82, 0.85, 0.0, 0.0, 8.4],
  ];
  const crownParts = [];
  for (const [y, r, h, ox, oz, seed] of tiers) {
    for (let k = 0; k < 3; k++) {
      const a = seed + (k * Math.PI * 2) / 3;
      const b = organicBlob(r * 0.78, h * 0.55, r * 0.72, 1, seed + k * 2.1);
      b.translate(ox + Math.cos(a) * r * 0.26, y + (k - 1) * 0.13, oz + Math.sin(a) * r * 0.26);
      crownParts.push(b);
    }
  }
  return { trunk, crown: mergeGeometries(crownParts, false) };
}

// 6. Kolumnowa tuja (~1.9 m, pod wschodnimi ścianami bloków ze Street View!) oraz krzew ozdobny
function createThujaGeo() {
  const parts = [
    organicBlob(0.46, 0.55, 0.46, 1, 1.3),
    organicBlob(0.40, 0.55, 0.40, 1, 2.7),
    organicBlob(0.28, 0.48, 0.28, 1, 4.1),
  ];
  parts[0].translate(0, 0.52, 0);
  parts[1].translate(0, 1.12, 0);
  parts[2].translate(0, 1.62, 0);
  return mergeGeometries(parts, false);
}

function createBushGeo() {
  const parts = [
    organicBlob(0.75, 0.52, 0.72, 1, 3.1),
    organicBlob(0.56, 0.44, 0.58, 1, 5.4),
    organicBlob(0.52, 0.42, 0.52, 1, 7.8),
  ];
  parts[0].translate(0, 0.46, 0);
  parts[1].translate(0.42, 0.38, 0.22);
  parts[2].translate(-0.38, 0.36, -0.24);
  return mergeGeometries(parts, false);
}

export function buildTrees(treePts, randFn) {
  const group = new THREE.Group();
  const depthMat = revealDepthMaterial();

  const trunkMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0x25282f, metalness: 0.45, roughness: 0.78 }),
    { sweep: 0.18, aoHeight: 1.5, aoStrength: 0.55 }
  );
  const birchTrunkMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0xd5dae4, metalness: 0.65, roughness: 0.42 }),
    { sweep: 0.48, aoHeight: 1.2, aoStrength: 0.45 }
  );
  const deciduousMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0x9aa0aa, metalness: 0.72, roughness: 0.52, clearcoat: 0.18 }),
    { mode: 'foliage', sweep: 0.36, aoHeight: 3.4, aoStrength: 0.48 }
  );
  const willowMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0xa8afba, metalness: 0.74, roughness: 0.48, clearcoat: 0.22 }),
    { mode: 'foliage', sweep: 0.40, aoHeight: 2.6, aoStrength: 0.44 }
  );
  const coniferMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0x727883, metalness: 0.72, roughness: 0.54, flatShading: true, clearcoat: 0.16 }),
    { mode: 'foliage', sweep: 0.32, aoHeight: 3.6, aoStrength: 0.52 }
  );

  const buckets = { willow: [], birch: [], deciduous: [], spruce: [], pine: [] };
  for (const pt of treePts) {
    const kind = buckets[pt[3]] ? pt[3] : pt[0] < -95 && randFn() > 0.38 ? 'pine' : 'deciduous';
    buckets[kind].push(pt);
  }

  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const tilt = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const Y = new THREE.Vector3(0, 1, 0);
  const X = new THREE.Vector3(1, 0, 0);

  const populate = (pts, geos, tMat, cMat) => {
    if (!pts.length) return;
    const trunks = new THREE.InstancedMesh(geos.trunk, tMat, pts.length);
    const crowns = new THREE.InstancedMesh(geos.crown, cMat, pts.length);
    pts.forEach(([x, z, s], i) => {
      q.setFromAxisAngle(Y, randFn() * Math.PI * 2);
      tilt.setFromAxisAngle(X, (randFn() - 0.5) * 0.06);
      q.multiply(tilt);
      const sy = s * (0.90 + randFn() * 0.24);
      const sxz = s * (0.90 + randFn() * 0.22);
      sc.set(sxz, sy, sxz);
      pos.set(x, 0.05, z);
      m4.compose(pos, q, sc);
      trunks.setMatrixAt(i, m4);
      crowns.setMatrixAt(i, m4);
    });
    for (const im of [trunks, crowns]) {
      im.instanceMatrix.needsUpdate = true;
      im.castShadow = true;
      im.receiveShadow = true;
      im.customDepthMaterial = depthMat;
      group.add(im);
    }
  };

  populate(buckets.willow, createWillowGeos(), trunkMat, willowMat);
  populate(buckets.birch, createBirchGeos(), birchTrunkMat, deciduousMat);
  populate(buckets.deciduous, createDeciduousGeos(), trunkMat, deciduousMat);
  populate(buckets.spruce, createSpruceGeos(), trunkMat, coniferMat);
  populate(buckets.pine, createPineGeos(), trunkMat, coniferMat);

  // ---------- Szpalery tuj kolumnowych (sv_east_facade.png + Dino!) ----------
  const thujaMatrices = [];
  for (const row of THUJA_ROWS) {
    for (let i = 0; i < row.count; i++) {
      const f = row.count === 1 ? 0.5 : i / (row.count - 1);
      const x = row.from[0] + (row.to[0] - row.from[0]) * f;
      const z = row.from[1] + (row.to[1] - row.from[1]) * f;
      const hScale = (row.h / 1.9) * (0.94 + randFn() * 0.12);
      q.setFromAxisAngle(Y, randFn() * Math.PI * 2);
      sc.set(0.92 + randFn() * 0.14, hScale, 0.92 + randFn() * 0.14);
      pos.set(x, 0.08, z);
      thujaMatrices.push(new THREE.Matrix4().compose(pos, q, sc));
    }
  }
  if (thujaMatrices.length) {
    const thujas = new THREE.InstancedMesh(createThujaGeo(), coniferMat, thujaMatrices.length);
    thujaMatrices.forEach((mat, i) => thujas.setMatrixAt(i, mat));
    thujas.instanceMatrix.needsUpdate = true;
    thujas.castShadow = true;
    thujas.receiveShadow = true;
    thujas.customDepthMaterial = depthMat;
    group.add(thujas);
  }

  // ---------- Kępy krzewów osiedlowych i działkowych ----------
  if (BUSH_CLUSTERS.length) {
    const bushes = new THREE.InstancedMesh(createBushGeo(), deciduousMat, BUSH_CLUSTERS.length);
    BUSH_CLUSTERS.forEach(([x, z, s], i) => {
      q.setFromAxisAngle(Y, randFn() * Math.PI * 2);
      sc.set(s * (0.9 + randFn() * 0.25), s * (0.85 + randFn() * 0.25), s * (0.9 + randFn() * 0.25));
      pos.set(x, 0.08, z);
      bushes.setMatrixAt(i, m4.compose(pos, q, sc));
    });
    bushes.instanceMatrix.needsUpdate = true;
    bushes.castShadow = true;
    bushes.receiveShadow = true;
    bushes.customDepthMaterial = depthMat;
    group.add(bushes);
  }

  return { group };
}
