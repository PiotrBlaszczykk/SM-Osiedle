// Składa całą realistyczną, czarno-srebrną makietę osiedla z danych OpenStreetMap (src/data/estate.json).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import data from '../data/estate.json';
import { patchMaterial } from './shaders.js';
import { buildArchitecture } from './architecture.js';
import { buildTrees } from './trees.js';
import { buildFurniture } from './furniture.js';
import { buildPlayground } from './playground.js';

export const PLINTH = { cx: 20, cz: 25, w: 700, d: 540, r: 36, depth: 10 };
const inPlinth = (x, z, m = 0) =>
  Math.abs(x - PLINTH.cx) < PLINTH.w / 2 - m && Math.abs(z - PLINTH.cz) < PLINTH.d / 2 - m;

// ---------- geometria pomocnicza ----------
const ring = (pts) => {
  const r = pts.slice();
  const a = r[0], b = r[r.length - 1];
  if (a[0] === b[0] && a[1] === b[1]) r.pop();
  return r;
};
const centroid = (r) => r.reduce((c, p) => [c[0] + p[0] / r.length, c[1] + p[1] / r.length], [0, 0]);
const polyArea = (r) => {
  let s = 0;
  for (let i = 0; i < r.length; i++) {
    const [x1, z1] = r[i], [x2, z2] = r[(i + 1) % r.length];
    s += x1 * z2 - x2 * z1;
  }
  return Math.abs(s / 2);
};
function obb(r) {
  let best = null;
  for (let i = 0; i < r.length; i++) {
    const [x1, z1] = r[i], [x2, z2] = r[(i + 1) % r.length];
    const a = Math.atan2(z2 - z1, x2 - x1);
    const c = Math.cos(a), s = Math.sin(a);
    let mnu = Infinity, mxu = -Infinity, mnv = Infinity, mxv = -Infinity;
    for (const [x, z] of r) {
      const u = x * c + z * s, v = -x * s + z * c;
      mnu = Math.min(mnu, u); mxu = Math.max(mxu, u);
      mnv = Math.min(mnv, v); mxv = Math.max(mxv, v);
    }
    const area = (mxu - mnu) * (mxv - mnv);
    if (!best || area < best.area) best = { area, a, mnu, mxu, mnv, mxv };
  }
  const c = Math.cos(best.a), s = Math.sin(best.a);
  const cu = (best.mnu + best.mxu) / 2, cv = (best.mnv + best.mxv) / 2;
  let w = best.mxu - best.mnu, d = best.mxv - best.mnv, a = best.a;
  if (d > w) { [w, d] = [d, w]; a += Math.PI / 2; }
  return { cx: cu * c - cv * s, cz: cu * s + cv * c, w, d, a };
}
const rand = (seed) => {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => (s = (s * 16807) % 2147483647) / 2147483647;
};

function ribbon(pts, width, y) {
  const pos = [];
  const hw = width / 2;
  const L = pts.length;
  const off = pts.map((p, i) => {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(L - 1, i + 1)];
    let dx = b[0] - a[0], dz = b[1] - a[1];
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

function pointInPoly(x, z, r) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, zi] = r[i], [xj, zj] = r[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

function classify() {
  const blocks = [], garages = [], houses = [], other = [];
  for (const b of data.buildings) {
    const r = ring(b.pts);
    if (r.length < 3) continue;
    const [cx, cz] = centroid(r);
    if (!inPlinth(cx, cz, 6)) continue;
    const item = { ...b, r, cx, cz, area: polyArea(r), o: obb(r) };
    const inEstate = cx > -75 && cx < 75 && cz > -70 && cz < 45;
    const inGarages = cx > -75 && cx < 60 && cz >= 45 && cz < 130;
    if (b.kind === 'residential' && inEstate && item.area > 120) blocks.push(item);
    else if (inGarages && b.kind !== 'residential' && item.o.d < 12) garages.push(item);
    else if (b.kind === 'supermarket' || item.area > 500) other.push(item);
    else houses.push(item);
  }
  return { blocks, garages, houses, other };
}

function groupBlocks(segs) {
  const sorted = [...segs].sort((a, b) => a.cx - b.cx);
  const groups = [];
  for (const s of sorted) {
    const g = groups.find((g) => Math.abs(g.cx - s.cx) < 9);
    if (g) { g.segs.push(s); g.cx = g.segs.reduce((a, b) => a + b.cx, 0) / g.segs.length; }
    else groups.push({ cx: s.cx, segs: [s] });
  }
  return groups.map((g) => {
    const pts = g.segs.flatMap((s) => s.r);
    const n = g.segs.reduce((a, b) => (b.cz < a.cz ? b : a));
    const s = g.segs.reduce((a, b) => (b.cz > a.cz ? b : a));
    return {
      cx: g.cx,
      minZ: Math.min(...pts.map((p) => p[1])),
      maxZ: Math.max(...pts.map((p) => p[1])),
      north: [n.cx, Math.min(...n.r.map((p) => p[1]))],
      south: [s.cx, Math.max(...s.r.map((p) => p[1]))],
    };
  });
}

export function buildEstate({ quality = 'high' } = {}) {
  const root = new THREE.Group();
  const { blocks, garages, houses, other } = classify();

  const blockLines = groupBlocks(blocks);
  const garageRows = [...garages].filter((g) => g.area > 120).sort((a, b) => a.cx - b.cx);
  const gMinZ = Math.min(...garageRows.flatMap((g) => g.r.map((p) => p[1])));
  const gMaxZ = Math.max(...garageRows.flatMap((g) => g.r.map((p) => p[1])));
  const bMaxZ = Math.max(...blockLines.map((b) => b.maxZ));

  const lanes = [];
  for (let i = 0; i < garageRows.length - 1; i++) {
    const a = garageRows[i], b = garageRows[i + 1];
    const gap = b.cx - a.cx - (a.o.d + b.o.d) / 2;
    if (gap > 6) lanes.push({ x: (a.cx + b.cx) / 2, z0: gMinZ, z1: gMaxZ, gap });
  }
  const gaps = [];
  for (let i = 0; i < blockLines.length - 1; i++) {
    const a = blockLines[i], b = blockLines[i + 1];
    gaps.push({
      north: [(a.north[0] + b.north[0]) / 2, Math.min(a.minZ, b.minZ)],
      south: [(a.south[0] + b.south[0]) / 2, Math.max(a.maxZ, b.maxZ)],
    });
  }

  // ---------- 1. Realistyczna architektura 3D ----------
  const arch = buildArchitecture({ blocks, garages, houses, other, garageRows, quality });
  root.add(arch.group);

  // ---------- 2. Podstawa makiety (satynowy obsydian + polerowana srebrna krawędź) ----------
  const plinthShape = new THREE.Shape();
  {
    const { w, d, r } = PLINTH;
    const x0 = -w / 2, y0 = -d / 2;
    plinthShape.moveTo(x0 + r, y0);
    plinthShape.lineTo(x0 + w - r, y0);
    plinthShape.quadraticCurveTo(x0 + w, y0, x0 + w, y0 + r);
    plinthShape.lineTo(x0 + w, y0 + d - r);
    plinthShape.quadraticCurveTo(x0 + w, y0 + d, x0 + w - r, y0 + d);
    plinthShape.lineTo(x0 + r, y0 + d);
    plinthShape.quadraticCurveTo(x0, y0 + d, x0, y0 + d - r);
    plinthShape.lineTo(x0, y0 + r);
    plinthShape.quadraticCurveTo(x0, y0, x0 + r, y0);
  }
  const plinthGeo = new THREE.ExtrudeGeometry(plinthShape, {
    depth: PLINTH.depth,
    bevelEnabled: true,
    bevelThickness: 1.2,
    bevelSize: 1.2,
    bevelSegments: 4,
    curveSegments: 24,
  });
  plinthGeo.rotateX(-Math.PI / 2);
  plinthGeo.translate(PLINTH.cx, -PLINTH.depth - 1.2, PLINTH.cz);

  const plinthTop = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0x0b0c0f, roughness: 0.72, metalness: 0.22, clearcoat: 0.2, clearcoatRoughness: 0.55 }),
    { mode: 'grass', sweep: 0.1, rim: 0 }
  );
  const plinthSide = new THREE.MeshPhysicalMaterial({ color: 0xc8cdd6, metalness: 1, roughness: 0.2 });
  const plinth = new THREE.Mesh(plinthGeo, [plinthTop, plinthSide]);
  plinth.receiveShadow = true;
  root.add(plinth);

  const clip = [
    new THREE.Plane(new THREE.Vector3(1, 0, 0), -(PLINTH.cx - PLINTH.w / 2 + 2)),
    new THREE.Plane(new THREE.Vector3(-1, 0, 0), PLINTH.cx + PLINTH.w / 2 - 2),
    new THREE.Plane(new THREE.Vector3(0, 0, 1), -(PLINTH.cz - PLINTH.d / 2 + 2)),
    new THREE.Plane(new THREE.Vector3(0, 0, -1), PLINTH.cz + PLINTH.d / 2 - 2),
  ];

  // ---------- 3. Drogi i parkingi (ziarnisty asfalt) ----------
  const W = { primary: 8.2, secondary: 7.2, tertiary: 6.2, unclassified: 5.2, residential: 5.2, service: 3.8, track: 3.0, footway: 1.8, path: 1.5, cycleway: 2.0 };
  const roadGeos = [];
  for (const rd of data.roads) {
    const w = W[rd.kind] ?? 3;
    const y = rd.kind === 'primary' || rd.kind === 'secondary' ? 0.19 : w < 2 ? 0.13 : 0.16;
    roadGeos.push(ribbon(rd.pts, w, y));
  }
  for (const a of data.areas) if (a.tags.amenity === 'parking') roadGeos.push(flatArea(a.pts, 0.15));
  const roadMat = patchMaterial(
    new THREE.MeshStandardMaterial({
      color: 0x22242a,
      roughness: 0.82,
      metalness: 0.3,
      clippingPlanes: clip,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    }),
    { mode: 'asphalt', sweep: 0.16, rim: 0.7 }
  );
  const roads = new THREE.Mesh(mergeGeometries(roadGeos.map(stripToPosNormal)), roadMat);
  roads.receiveShadow = true;
  root.add(roads);

  // ---------- 4. Pola uprawne i ogródki działkowe ----------
  const fieldGeos = [];
  for (const a of data.areas) {
    if (['farmland', 'allotments', 'meadow', 'grass'].includes(a.tags.landuse)) fieldGeos.push(flatArea(a.pts, 0.08));
  }
  if (fieldGeos.length) {
    const fieldMat = patchMaterial(
      new THREE.MeshStandardMaterial({
        color: 0x15171c,
        roughness: 0.94,
        metalness: 0.12,
        clippingPlanes: clip,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      }),
      { mode: 'field', sweep: 0.08, rim: 0.35 }
    );
    const fields = new THREE.Mesh(mergeGeometries(fieldGeos.map(stripToPosNormal)), fieldMat);
    fields.receiveShadow = true;
    root.add(fields);
  }

  // ---------- 5. Realistyczne wielokoronowe drzewa i sosnowo-liściasty las ----------
  const treePts = [];
  const occupied = [...blocks, ...garages, ...houses, ...other];
  const nearBuilding = (x, z) =>
    occupied.some((b) => Math.abs(b.cx - x) < b.o.w / 2 + 5 && Math.abs(b.cz - z) < b.o.w / 2 + 5 && pointInPoly(x, z, b.r));
  const onRoad = (x, z) =>
    data.roads.some((rd) => {
      if (!['primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'service'].includes(rd.kind)) return false;
      for (let i = 0; i < rd.pts.length - 1; i++) {
        const [x1, z1] = rd.pts[i], [x2, z2] = rd.pts[i + 1];
        const dx = x2 - x1, dz = z2 - z1;
        const t = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / (dx * dx + dz * dz || 1)));
        if (Math.hypot(x1 + t * dx - x, z1 + t * dz - z) < 6.5) return true;
      }
      return false;
    });

  const rnd = rand(4242);
  const spacing = quality === 'low' ? 11.5 : 8.5;
  for (const a of data.areas) {
    if (a.tags.landuse !== 'forest' && a.tags.natural !== 'wood') continue;
    const r = ring(a.pts);
    const xs = r.map((p) => p[0]), zs = r.map((p) => p[1]);
    const x0 = Math.max(Math.min(...xs), PLINTH.cx - PLINTH.w / 2 + 6), x1 = Math.min(Math.max(...xs), PLINTH.cx + PLINTH.w / 2 - 6);
    const z0 = Math.max(Math.min(...zs), PLINTH.cz - PLINTH.d / 2 + 6), z1 = Math.min(Math.max(...zs), PLINTH.cz + PLINTH.d / 2 - 6);
    for (let x = x0; x < x1; x += spacing) {
      for (let z = z0; z < z1; z += spacing) {
        const px = x + (rnd() - 0.5) * spacing * 0.92, pz = z + (rnd() - 0.5) * spacing * 0.92;
        if (pointInPoly(px, pz, r) && inPlinth(px, pz, 5) && !onRoad(px, pz)) {
          treePts.push([px, pz, 0.85 + rnd() * 0.55, rnd() > 0.48 ? 'pine' : 'deciduous']);
        }
      }
    }
  }
  for (const [x, z] of data.trees) if (inPlinth(x, z, 4)) treePts.push([x, z, 0.85 + rnd() * 0.35, 'deciduous']);

  // Szpalery i zieleń osiedlowa zgodne ze zdjęciem satelitarnym (północny pas przy parkingu, wschód przy ul. Osiedle, podwórka)
  const estateTrees = [
    [-58, -32], [-61, -4], [-57, 22], [-50, 38],
    [68, -14], [71, 14], [66, 36],
    [-22, 36], [2, 38], [46, 36],
    [-16, -64], [4, -66], [24, -64], [42, -62],
  ];
  for (const [x, z] of estateTrees) {
    if (!nearBuilding(x, z) && !onRoad(x, z)) treePts.push([x, z, 0.88 + rnd() * 0.25, 'deciduous']);
  }

  const trees = buildTrees(treePts, rnd);
  root.add(trees.group);

  // ---------- 6. Plac zabaw ----------
  const pgX = blockLines.length >= 4 ? (blockLines[2].south[0] + blockLines[3].south[0]) / 2 + 2 : 20;
  const pgZ = (bMaxZ + gMinZ) / 2 + 4;
  const playground = buildPlayground();
  playground.group.position.set(pgX, 0.11, pgZ);
  playground.group.rotation.y = -0.18;
  root.add(playground.group);

  // ---------- 7. Mała architektura (latarnie, zaparkowane auta, chodniki, krawężniki, ławki) ----------
  const furniture = buildFurniture({
    blockLines,
    gaps,
    lanes,
    garageRows,
    playground: [pgX, pgZ],
    roads: data.roads,
    plinth: PLINTH,
    quality,
  });
  root.add(furniture.group);

  const layout = {
    blocks: blockLines,
    gaps,
    lanes,
    playground: [pgX, pgZ],
    estateCenter: [
      blockLines.reduce((a, b) => a + b.cx, 0) / Math.max(1, blockLines.length),
      (blockLines[0]?.minZ + gMaxZ) / 2 || 20,
    ],
    counts: { blocks: blockLines.length, segments: blocks.length, garageRows: garageRows.length, trees: treePts.length },
    roads: data.roads,
  };

  return {
    root,
    layout,
    update(t, dt) {
      playground.update(t, dt);
    },
  };
}

function flatArea(pts, y) {
  const r = ring(pts);
  const shape = new THREE.Shape(r.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ShapeGeometry(shape);
  g.rotateX(-Math.PI / 2);
  g.translate(0, y, 0);
  return g.index ? g.toNonIndexed() : g;
}

function stripToPosNormal(g) {
  const ng = g.index ? g.toNonIndexed() : g;
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', ng.attributes.position);
  if (!ng.attributes.normal) ng.computeVertexNormals();
  out.setAttribute('normal', ng.attributes.normal);
  return out;
}
