// Botanicznie wierna, gładko cieniowana roślinność osiedla w Lasowicach Wielkich (zero kanciastych kryształów low-poly!):
// 1. Wierzby płaczące ('willow') z miękkimi kaskadami drobnych kęp listowia zwisających z łukowatych konarów;
// 2. Brzozy ('birch') z jasnymi, rozwidlonymi pniami i lekką wielowarstwową koroną;
// 3. Dojrzałe drzewa liściaste ('deciduous': lipy, klony, jesiony) z gęstymi organicznymi koronami;
// 4. Świerki ('spruce') z warstwowymi okółkami gałęzi do samej ziemi;
// 5. Sosny ('pine') w lesie za DK45;
// 6. Szpalery kolumnowych tuj pod wschodnimi ścianami bloków i wzdłuż Dino + gęste krzewy ozdobne.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchMaterial, revealDepthMaterial } from './shaders.js';
import { THUJA_ROWS, BUSH_CLUSTERS } from '../data/surveyDetail.js';

// Gładka, organicznie pofałdowana kępa liści (na bazie indeksowanej sfery ze współdzielonymi wierzchołkami!)
function leafyCluster(rx, ry, rz, segW, segH, seed) {
  const g = new THREE.SphereGeometry(1, segW, segH);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n =
      0.82 +
      0.16 * Math.sin(x * 3.8 + seed) * Math.cos(z * 3.5 - seed * 0.7) +
      0.12 * Math.sin(y * 5.2 + x * 3.1 + seed * 1.4) +
      0.08 * Math.cos(z * 7.4 + y * 6.1 + seed * 2.3);
    p.setXYZ(i, x * rx * n, y * ry * n, z * rz * n);
  }
  g.computeVertexNormals();
  return g;
}

function limbGeo(x1, y1, z1, x2, y2, z2, r1, r2) {
  const a = new THREE.Vector3(x1, y1, z1), b = new THREE.Vector3(x2, y2, z2);
  const c = new THREE.CylinderGeometry(r2, r1, a.distanceTo(b), 8);
  c.computeVertexNormals();
  c.applyMatrix4(
    new THREE.Matrix4().compose(
      a.clone().add(b).multiplyScalar(0.5),
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()),
      new THREE.Vector3(1, 1, 1)
    )
  );
  return c;
}

// 1. Wierzba płacząca (szerokie łukowate konary + puszysta kopuła + kaskady drobnych zwisających girland liści!)
function createWillowGeos() {
  const trunkParts = [
    limbGeo(0, 0, 0, 0.08, 3.3, -0.05, 0.36, 0.24),
    limbGeo(0.08, 2.9, -0.05, 1.75, 6.1, 0.65, 0.16, 0.08),
    limbGeo(0.08, 3.0, -0.05, -1.65, 6.3, -0.55, 0.16, 0.08),
    limbGeo(0.08, 2.8, -0.05, 0.45, 6.0, -1.75, 0.15, 0.08),
    limbGeo(0.08, 3.1, -0.05, -0.55, 6.2, 1.70, 0.15, 0.08),
  ];

  const crownParts = [];
  const domes = [
    [0, 7.6, 0, 2.3, 1.65, 2.2, 1.2],
    [1.65, 6.8, 0.65, 1.75, 1.35, 1.7, 2.5],
    [-1.65, 6.9, -0.55, 1.75, 1.35, 1.7, 3.8],
    [0.55, 6.7, -1.65, 1.7, 1.3, 1.7, 5.1],
    [-0.55, 6.8, 1.65, 1.7, 1.3, 1.7, 6.4],
    [1.1, 7.7, -1.0, 1.45, 1.2, 1.45, 7.7],
    [-1.1, 7.8, 1.0, 1.45, 1.2, 1.45, 9.0],
  ];
  for (const [x, y, z, rx, ry, rz, s] of domes) {
    const b = leafyCluster(rx, ry, rz, 14, 10, s);
    b.translate(x, y, z);
    crownParts.push(b);
  }

  // 16 miękkich girland złożonych z 4 kaskadowych pęczków liści każda (zamiast sztywnych sopli!)
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + (i % 2) * 0.12;
    const baseR = 2.05 + (i % 3) * 0.42;
    const topY = 6.2 + (i % 2) * 0.45;
    for (let k = 0; k < 4; k++) {
      const rOut = baseR + k * 0.16;
      const y = topY - k * 0.92;
      const radXZ = 0.58 - k * 0.08;
      const radY = 0.66 - k * 0.05;
      const tuft = leafyCluster(radXZ, radY, radXZ, 10, 8, 12 + i * 2.3 + k * 1.1);
      tuft.translate(Math.cos(a) * rOut, y, Math.sin(a) * rOut);
      crownParts.push(tuft);
    }
  }

  return { trunk: mergeGeometries(trunkParts, false), crown: mergeGeometries(crownParts, false) };
}

// 2. Brzoza (podwójny jasny pień + lekka wieloklastrowa korona)
function createBirchGeos() {
  const trunkParts = [
    limbGeo(0, 0, 0, 0.26, 5.2, 0.12, 0.17, 0.09),
    limbGeo(0.26, 5.1, 0.12, 0.52, 9.5, 0.24, 0.09, 0.04),
    limbGeo(0.04, 0.9, -0.04, -0.48, 5.4, -0.20, 0.14, 0.08),
    limbGeo(-0.48, 5.3, -0.20, -0.82, 8.8, -0.32, 0.08, 0.04),
  ];
  const specs = [
    [0.35, 8.6, 0.2, 1.45, 1.75, 1.4, 1.4],
    [-0.75, 7.9, -0.3, 1.35, 1.6, 1.35, 2.9],
    [1.15, 6.8, -0.5, 1.18, 1.35, 1.15, 4.1],
    [-1.25, 6.4, 0.55, 1.15, 1.3, 1.15, 5.6],
    [0.1, 10.2, 0.0, 1.15, 1.45, 1.1, 7.2],
    [0.65, 5.5, 0.85, 1.0, 1.15, 1.0, 8.8],
    [-0.4, 9.2, 0.6, 1.05, 1.2, 1.05, 10.3],
    [0.8, 7.6, 0.7, 1.0, 1.15, 1.0, 11.9],
  ];
  const crownParts = specs.map(([x, y, z, rx, ry, rz, s]) => {
    const b = leafyCluster(rx, ry, rz, 12, 9, s);
    b.translate(x, y, z);
    return b;
  });
  return { trunk: mergeGeometries(trunkParts, false), crown: mergeGeometries(crownParts, false) };
}

// 3. Drzewo liściaste (lipa / klon / jesion — 14 gładkich puszystych kęp listowia)
function createDeciduousGeos() {
  const trunkParts = [
    limbGeo(0, 0, 0, 0, 3.8, 0, 0.29, 0.16),
    limbGeo(0, 3.1, 0, 1.18, 5.3, 0.45, 0.12, 0.06),
    limbGeo(0, 3.3, 0, -1.08, 5.5, -0.50, 0.11, 0.06),
    limbGeo(0, 3.0, 0, 0.35, 5.1, -1.12, 0.11, 0.06),
    limbGeo(0, 3.4, 0, -0.45, 5.6, 1.08, 0.10, 0.05),
  ];
  const canopySpecs = [
    [0.0, 7.6, 0.0, 2.15, 1.75, 2.05, 1.1],
    [1.65, 6.3, 0.55, 1.65, 1.4, 1.6, 2.3],
    [-1.55, 6.5, -0.45, 1.75, 1.45, 1.65, 3.7],
    [0.55, 6.2, -1.6, 1.6, 1.35, 1.6, 4.9],
    [-0.65, 6.4, 1.55, 1.65, 1.4, 1.55, 6.2],
    [1.2, 7.9, -0.95, 1.5, 1.3, 1.4, 7.4],
    [-1.15, 8.0, 0.85, 1.45, 1.3, 1.45, 8.8],
    [2.05, 5.3, -0.5, 1.2, 1.0, 1.15, 10.1],
    [-1.95, 5.4, 0.65, 1.25, 1.0, 1.2, 11.4],
    [0.15, 9.0, -0.1, 1.35, 1.15, 1.3, 12.6],
    [0.85, 5.2, 1.45, 1.15, 0.98, 1.1, 13.9],
    [-0.85, 5.3, -1.35, 1.15, 0.98, 1.1, 15.2],
    [1.0, 8.4, 0.8, 1.15, 1.0, 1.15, 16.5],
    [-0.9, 8.5, -0.75, 1.15, 1.0, 1.15, 17.8],
  ];
  const crownParts = canopySpecs.map(([x, y, z, rx, ry, rz, s]) => {
    const b = leafyCluster(rx, ry, rz, 13, 10, s);
    b.translate(x, y, z);
    return b;
  });
  return { trunk: mergeGeometries(trunkParts, false), crown: mergeGeometries(crownParts, false) };
}

// 4. Świerk (gęsty stożek warstwowych gałęzi od samej ziemi)
function createSpruceGeos() {
  const trunk = limbGeo(0, 0, 0, 0, 9.6, 0, 0.21, 0.05);
  const crownParts = [];
  const tiers = 9;
  for (let i = 0; i < tiers; i++) {
    const f = i / (tiers - 1);
    const y = 1.25 + f * 8.0;
    const r = 2.2 * (1 - f * 0.80);
    const h = 0.95 * (1 - f * 0.35);
    const lobes = i < 6 ? 4 : 3;
    for (let k = 0; k < lobes; k++) {
      const a = i * 0.9 + (k / lobes) * Math.PI * 2;
      const b = leafyCluster(r * 0.74, h * 0.52, r * 0.70, 10, 7, 20 + i * 3.1 + k);
      b.translate(Math.cos(a) * r * 0.25, y, Math.sin(a) * r * 0.25);
      crownParts.push(b);
    }
  }
  const tip = new THREE.ConeGeometry(0.42, 1.35, 10);
  tip.computeVertexNormals();
  tip.translate(0, 9.7, 0);
  crownParts.push(tip);
  return { trunk, crown: mergeGeometries(crownParts, false) };
}

// 5. Sosna (wysoki pień + parasolowate piętra igliwia)
function createPineGeos() {
  const trunk = limbGeo(0, 0, 0, 0, 10.6, 0, 0.24, 0.09);
  const tiers = [
    [5.2, 2.25, 1.05, 0.18, -0.12, 1.5],
    [6.6, 2.05, 1.0, -0.16, 0.14, 2.9],
    [7.9, 1.80, 0.95, 0.12, 0.16, 4.3],
    [9.1, 1.50, 0.9, -0.1, -0.12, 5.7],
    [10.2, 1.18, 0.85, 0.06, 0.05, 7.1],
    [11.1, 0.80, 0.8, 0.0, 0.0, 8.4],
  ];
  const crownParts = [];
  for (const [y, r, h, ox, oz, seed] of tiers) {
    for (let k = 0; k < 3; k++) {
      const a = seed + (k * Math.PI * 2) / 3;
      const b = leafyCluster(r * 0.76, h * 0.52, r * 0.70, 10, 7, seed + k * 2.1);
      b.translate(ox + Math.cos(a) * r * 0.26, y + (k - 1) * 0.13, oz + Math.sin(a) * r * 0.26);
      crownParts.push(b);
    }
  }
  return { trunk, crown: mergeGeometries(crownParts, false) };
}

// 6. Kolumnowa tuja oraz krzew ozdobny (gładkie organiczne bryły)
function createThujaGeo() {
  const parts = [
    leafyCluster(0.45, 0.52, 0.45, 10, 8, 1.3),
    leafyCluster(0.40, 0.52, 0.40, 10, 8, 2.7),
    leafyCluster(0.32, 0.48, 0.32, 10, 8, 4.1),
    leafyCluster(0.20, 0.36, 0.20, 9, 7, 5.5),
  ];
  parts[0].translate(0, 0.48, 0);
  parts[1].translate(0, 0.98, 0);
  parts[2].translate(0, 1.44, 0);
  parts[3].translate(0, 1.78, 0);
  return mergeGeometries(parts, false);
}

function createBushGeo() {
  const parts = [
    leafyCluster(0.72, 0.50, 0.70, 11, 8, 3.1),
    leafyCluster(0.55, 0.42, 0.56, 10, 8, 5.4),
    leafyCluster(0.50, 0.40, 0.50, 10, 8, 7.8),
    leafyCluster(0.46, 0.38, 0.48, 10, 8, 9.2),
  ];
  parts[0].translate(0, 0.44, 0);
  parts[1].translate(0.42, 0.36, 0.22);
  parts[2].translate(-0.38, 0.35, -0.24);
  parts[3].translate(-0.15, 0.42, 0.38);
  return mergeGeometries(parts, false);
}

// The camera stays above or outside the forest. One cluster per tier is
// enough there. The trees along the flight path use the full models.
function createForestGeos(kind) {
  const pine = kind === 'pine';
  const evergreen = pine || kind === 'spruce';
  const trunk = limbGeo(0, 0, 0, 0, evergreen ? 10 : 7, 0, 0.22, 0.06);
  const parts = [];
  if (evergreen) {
    const tiers = pine ? 6 : 9;
    for (let i = 0; i < tiers; i++) {
      const t = i / (tiers - 1);
      const radius = 2.25 - t * (pine ? 1.45 : 1.81);
      const tuft = leafyCluster(radius, 0.66 - t * 0.2, radius, 7, 4, i);
      tuft.translate(0, (pine ? 5.2 : 1.25) + i * (pine ? 1.18 : 1), 0);
      parts.push(tuft);
    }
  } else {
    const birch = kind === 'birch';
    const width = birch ? 1.32 : 1.85;
    for (let i = 0; i < 6; i++) {
      const a = i * 2.4;
      const r = (birch ? 1.05 : 1.65) * (1 - i / 6);
      const tuft = leafyCluster(width, 1.65, width, 7, 5, i);
      tuft.translate(Math.cos(a) * r, 5.8 + i * (birch ? 0.85 : 0.62), Math.sin(a) * r);
      parts.push(tuft);
    }
  }
  return { trunk, crown: mergeGeometries(parts) };
}

export function buildTrees(treePts, randFn, forestPoints = []) {
  const group = new THREE.Group();
  const depthMat = revealDepthMaterial();

  const trunkMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0x24272e, metalness: 0.42, roughness: 0.80 }),
    { sweep: 0.18, aoHeight: 1.6, aoStrength: 0.55 }
  );
  const birchTrunkMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0xd5dae4, metalness: 0.62, roughness: 0.44 }),
    { sweep: 0.48, aoHeight: 1.2, aoStrength: 0.45 }
  );
  const deciduousMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0x989faa, metalness: 0.68, roughness: 0.56, clearcoat: 0.16 }),
    { mode: 'foliage', sweep: 0.34, aoHeight: 3.4, aoStrength: 0.48 }
  );
  const willowMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0xa2a9b5, metalness: 0.68, roughness: 0.54, clearcoat: 0.18 }),
    { mode: 'foliage', sweep: 0.36, aoHeight: 2.5, aoStrength: 0.46 }
  );
  const coniferMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0x6f7580, metalness: 0.66, roughness: 0.58, clearcoat: 0.14 }),
    { mode: 'foliage', sweep: 0.30, aoHeight: 3.6, aoStrength: 0.52 }
  );

  const buckets = { willow: [], birch: [], deciduous: [], spruce: [], pine: [] };
  const forest = { birch: [], deciduous: [], spruce: [], pine: [] };
  for (const pt of forestPoints) forest[pt[3]].push(pt);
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

  const batches = [];
  const frustum = new THREE.Frustum();
  const projection = new THREE.Matrix4();

  // Share the visible transforms between trunks and crowns. Keep the original
  // matrices for shadows, since trees outside the camera can still cast them.
  function cullTrees(camera, drawShadows) {
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(projection.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const { trunks, crowns, trees } of batches) {
      let count = 0;
      let changed = false;
      for (const tree of trees) {
        const visible = drawShadows || frustum.intersectsSphere(tree.bounds);
        if (visible !== tree.visible) changed = true;
        tree.visible = visible;
        if (!visible) continue;
        // The packed prefix is unchanged up to the first visibility change.
        if (changed) trunks.setMatrixAt(count, tree.matrix);
        count++;
      }
      trunks.count = crowns.count = count;
      if (changed) trunks.instanceMatrix.needsUpdate = true;
    }
  }

  const populate = (pts, geos, tMat, cMat) => {
    if (!pts.length) return;
    const trunks = new THREE.InstancedMesh(geos.trunk, tMat, pts.length);
    const crowns = new THREE.InstancedMesh(geos.crown, cMat, pts.length);
    crowns.instanceMatrix = trunks.instanceMatrix;
    trunks.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    geos.trunk.computeBoundingSphere();
    geos.crown.computeBoundingSphere();
    const sphere = geos.crown.boundingSphere.clone().union(geos.trunk.boundingSphere);
    const trees = [];
    batches.push({ trunks, crowns, trees });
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
      trees.push({ matrix: m4.clone(), bounds: sphere.clone().applyMatrix4(m4), visible: true });
    });
    // Keep conservative batch bounds even when just a few trees are visible.
    for (const im of [trunks, crowns]) {
      im.computeBoundingSphere();
      im.castShadow = true;
      im.receiveShadow = true;
      im.customDepthMaterial = depthMat;
      group.add(im);
    }
  };

  populate(buckets.willow, createWillowGeos(), trunkMat, willowMat);
  populate(forest.birch, createForestGeos('birch'), birchTrunkMat, deciduousMat);
  populate(buckets.birch, createBirchGeos(), birchTrunkMat, deciduousMat);
  populate(forest.deciduous, createForestGeos('deciduous'), trunkMat, deciduousMat);
  populate(buckets.deciduous, createDeciduousGeos(), trunkMat, deciduousMat);
  populate(forest.spruce, createForestGeos('spruce'), trunkMat, coniferMat);
  populate(buckets.spruce, createSpruceGeos(), trunkMat, coniferMat);
  populate(forest.pine, createForestGeos('pine'), trunkMat, coniferMat);
  populate(buckets.pine, createPineGeos(), trunkMat, coniferMat);

  // ---------- Szpalery tuj kolumnowych ----------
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

  return { group, cullTrees };
}
