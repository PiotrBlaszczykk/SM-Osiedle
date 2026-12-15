// Realistyczne wielokoronowe drzewa liściaste (z pniami i gałęziami) oraz warstwowe sosny (las przy DK45)
// w czarno-srebrnej estetyce architektonicznej — renderowane wydajnie przez InstancedMesh.
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { patchMaterial, revealDepthMaterial } from './shaders.js';

function strip(g) {
  const ng = g.index ? g.toNonIndexed() : g;
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', ng.attributes.position);
  if (!ng.attributes.normal) ng.computeVertexNormals();
  out.setAttribute('normal', ng.attributes.normal);
  return out;
}

// Organiczna bryła klastra listowia (gęstsza, naturalna sylwetka z delikatnym modelowaniem światła)
function organicBlob(rx, ry, rz, detail, seed) {
  const g = new THREE.IcosahedronGeometry(1, detail);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const n =
      0.85 +
      0.15 * Math.sin(x * 3.4 + seed) * Math.cos(z * 3.1 - seed * 0.7) +
      0.1 * Math.sin(y * 4.5 + x * 2.6 + seed * 1.3) +
      0.06 * Math.cos(z * 6.2 + y * 5.4 + seed * 2.1);
    p.setXYZ(i, x * rx * n, y * ry * n, z * rz * n);
  }
  g.computeVertexNormals();
  return strip(g);
}

// 1. Drzewo liściaste (rozgałęziony pień + wieloklastrowa korona)
function createDeciduousGeos() {
  const trunkParts = [];
  const main = new THREE.CylinderGeometry(0.14, 0.28, 3.8, 7);
  main.translate(0, 1.9, 0);
  trunkParts.push(strip(main));

  // 4 główne konary
  const branches = [
    [0, 3.1, 0, 1.15, 5.2, 0.45, 0.11],
    [0, 3.3, 0, -1.05, 5.4, -0.5, 0.1],
    [0, 3.0, 0, 0.35, 5.0, -1.1, 0.1],
    [0, 3.4, 0, -0.45, 5.5, 1.05, 0.09],
  ];
  for (const [x1, y1, z1, x2, y2, z2, r] of branches) {
    const a = new THREE.Vector3(x1, y1, z1), b = new THREE.Vector3(x2, y2, z2);
    const c = new THREE.CylinderGeometry(r * 0.55, r, a.distanceTo(b), 6);
    c.applyMatrix4(
      new THREE.Matrix4().compose(
        a.clone().add(b).multiplyScalar(0.5),
        new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), b.clone().sub(a).normalize()),
        new THREE.Vector3(1, 1, 1)
      )
    );
    trunkParts.push(strip(c));
  }

  // 11 nieregularnych klastrów listowia układających się w naturalną koronę
  const canopySpecs = [
    [0.0, 7.6, 0.0, 2.25, 1.85, 2.15, 1.1],
    [1.65, 6.2, 0.55, 1.75, 1.45, 1.65, 2.3],
    [-1.55, 6.4, -0.45, 1.85, 1.5, 1.75, 3.7],
    [0.55, 6.1, -1.6, 1.65, 1.4, 1.65, 4.9],
    [-0.65, 6.3, 1.55, 1.7, 1.45, 1.6, 6.2],
    [1.2, 7.8, -0.95, 1.55, 1.35, 1.45, 7.4],
    [-1.15, 7.9, 0.85, 1.5, 1.35, 1.5, 8.8],
    [2.1, 5.2, -0.5, 1.25, 1.05, 1.2, 10.1],
    [-2.0, 5.3, 0.65, 1.3, 1.05, 1.25, 11.4],
    [0.15, 8.95, -0.1, 1.4, 1.15, 1.35, 12.6],
    [0.9, 5.1, 1.45, 1.2, 1.0, 1.15, 13.9],
  ];
  const crownParts = canopySpecs.map(([x, y, z, rx, ry, rz, s]) => {
    const b = organicBlob(rx, ry, rz, 2, s);
    b.translate(x, y, z);
    return b;
  });

  return {
    trunk: mergeGeometries(trunkParts, false),
    crown: mergeGeometries(crownParts, false),
  };
}

// 2. Sosna / drzewo iglaste (wysoki pień + 6 nieregularnych, warstwowych pięter gałęzi — jak w lasach Opolszczyzny)
function createPineGeos() {
  const trunk = new THREE.CylinderGeometry(0.1, 0.25, 10.5, 7);
  trunk.translate(0, 5.25, 0);

  const tiers = [
    [4.6, 2.35, 1.15, 0.18, -0.12, 1.5],
    [6.1, 2.15, 1.1, -0.16, 0.14, 2.9],
    [7.5, 1.85, 1.05, 0.12, 0.16, 4.3],
    [8.8, 1.55, 0.98, -0.1, -0.12, 5.7],
    [10.0, 1.2, 0.92, 0.08, 0.05, 7.1],
    [11.0, 0.82, 0.88, 0.0, 0.0, 8.4],
  ];

  const crownParts = [];
  for (const [y, r, h, ox, oz, seed] of tiers) {
    // 3 lekko przesunięte płaty na każde piętro igliwia
    for (let k = 0; k < 3; k++) {
      const a = seed + (k * Math.PI * 2) / 3;
      const b = organicBlob(r * 0.78, h * 0.56, r * 0.72, 1, seed + k * 2.1);
      b.translate(ox + Math.cos(a) * r * 0.26, y + (k - 1) * 0.14, oz + Math.sin(a) * r * 0.26);
      crownParts.push(b);
    }
  }

  return {
    trunk: strip(trunk),
    crown: mergeGeometries(crownParts, false),
  };
}

export function buildTrees(treePts, randFn) {
  const group = new THREE.Group();
  const depthMat = revealDepthMaterial();

  const trunkMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({
      color: 0x26282e,
      metalness: 0.45,
      roughness: 0.78,
    }),
    { sweep: 0.18, aoHeight: 1.5, aoStrength: 0.55 }
  );

  const deciduousMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({
      color: 0x9aa0aa,
      metalness: 0.72,
      roughness: 0.52,
      clearcoat: 0.18,
      clearcoatRoughness: 0.42,
    }),
    { mode: 'foliage', sweep: 0.36, aoHeight: 3.5, aoStrength: 0.48 }
  );

  const pineMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({
      color: 0x767c86,
      metalness: 0.72,
      roughness: 0.52,
      flatShading: true,
      clearcoat: 0.18,
    }),
    { mode: 'foliage', sweep: 0.34, aoHeight: 4.0, aoStrength: 0.5 }
  );

  const deciduousPts = [];
  const pinePts = [];

  for (const pt of treePts) {
    // pt = [x, z, scale, kind]
    const kind = pt[3] || (pt[0] < -85 && randFn() > 0.38 ? 'pine' : 'deciduous');
    if (kind === 'pine') pinePts.push(pt);
    else deciduousPts.push(pt);
  }

  const m4 = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const tilt = new THREE.Quaternion();
  const sc = new THREE.Vector3();
  const pos = new THREE.Vector3();
  const Y = new THREE.Vector3(0, 1, 0);
  const X = new THREE.Vector3(1, 0, 0);

  const populate = (pts, geos, crownMat) => {
    if (!pts.length) return;
    const trunks = new THREE.InstancedMesh(geos.trunk, trunkMat, pts.length);
    const crowns = new THREE.InstancedMesh(geos.crown, crownMat, pts.length);
    pts.forEach(([x, z, s], i) => {
      q.setFromAxisAngle(Y, randFn() * Math.PI * 2);
      tilt.setFromAxisAngle(X, (randFn() - 0.5) * 0.08);
      q.multiply(tilt);
      const sy = s * (0.86 + randFn() * 0.36);
      const sxz = s * (0.88 + randFn() * 0.28);
      sc.set(sxz, sy, sxz);
      pos.set(x, 0.05, z);
      m4.compose(pos, q, sc);
      trunks.setMatrixAt(i, m4);
      crowns.setMatrixAt(i, m4);
    });
    trunks.castShadow = true;
    trunks.receiveShadow = true;
    trunks.customDepthMaterial = depthMat;
    crowns.castShadow = true;
    crowns.receiveShadow = true;
    crowns.customDepthMaterial = depthMat;
    group.add(trunks, crowns);
  };

  populate(deciduousPts, createDeciduousGeos(), deciduousMat);
  populate(pinePts, createPineGeos(), pineMat);

  return { group };
}
