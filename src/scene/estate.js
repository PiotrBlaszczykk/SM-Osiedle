// Składa kompletną, w 100% wierną terenowi czarno-srebrną makietę 3D osiedla w Lasowicach Wielkich
// na podstawie danych OpenStreetMap (src/data/estate.json) oraz geodezyjnej warstwy BDOT500 / GESUT / Orto / Street View (src/data/surveyDetail.js).

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import data from '../data/estate.json';
import { UNIFIED_BLOCKS, SURVEYED_TREES } from '../data/surveyDetail.js';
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

function pointInPoly(x, z, r) {
  let inside = false;
  for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [xi, zi] = r[i], [xj, zj] = r[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

export function buildEstate({ quality = 'high' } = {}) {
  const root = new THREE.Group();

  const allBuildings = [];
  for (const b of data.buildings) {
    const r = ring(b.pts);
    if (r.length < 3) continue;
    const [cx, cz] = centroid(r);
    if (!inPlinth(cx, cz, 6)) continue;
    allBuildings.push({ ...b, r, cx, cz, area: polyArea(r), o: obb(r) });
  }

  // Dokładne 3 rzędy garaży posortowane od zachodu do wschodu (bez mylenia z Osiedlem 14!)
  const GARAGE_IDS = new Set([426005238, 426005206, 426005249]);
  const garageRows = allBuildings.filter((b) => GARAGE_IDS.has(b.id)).sort((a, b) => a.cx - b.cx);

  // Geometria 4 bloków z UNIFIED_BLOCKS do wyznaczenia korytarzy przelotu kamery
  const blockLines = UNIFIED_BLOCKS.map((blk) => {
    const xs = blk.ring.map((p) => p[0]);
    const zs = blk.ring.map((p) => p[1]);
    const cx = xs.reduce((a, b) => a + b, 0) / xs.length;
    const northX = (blk.ring[1][0] + blk.ring[2][0]) / 2;
    const northZ = (blk.ring[1][1] + blk.ring[2][1]) / 2;
    const southX = (blk.ring[6][0] + blk.ring[7][0]) / 2;
    const southZ = (blk.ring[6][1] + blk.ring[7][1]) / 2;
    return {
      cx,
      minZ: Math.min(...zs),
      maxZ: Math.max(...zs),
      north: [northX, northZ],
      south: [southX, southZ],
    };
  });

  const gMinZ = Math.min(...garageRows.flatMap((g) => g.r.map((p) => p[1])));
  const gMaxZ = Math.max(...garageRows.flatMap((g) => g.r.map((p) => p[1])));

  const lanes = [];
  for (let i = 0; i < garageRows.length - 1; i++) {
    const a = garageRows[i], b = garageRows[i + 1];
    lanes.push({ x: (a.cx + b.cx) / 2, z0: gMinZ, z1: gMaxZ, gap: b.cx - a.cx });
  }

  const gaps = [];
  for (let i = 0; i < blockLines.length - 1; i++) {
    const a = blockLines[i], b = blockLines[i + 1];
    gaps.push({
      north: [(a.north[0] + b.north[0]) / 2, (a.north[1] + b.north[1]) / 2],
      south: [(a.south[0] + b.south[0]) / 2, (a.south[1] + b.south[1]) / 2],
    });
  }

  // ---------- 1. Maksymalnie realistyczna architektura 3D ----------
  const arch = buildArchitecture({ allBuildings, garageRows, quality });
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
  // Shade the overlapping ground layers last, from top to bottom. Opaque
  // buildings and vegetation already in the depth buffer occlude them.
  plinth.renderOrder = 3;
  plinth.receiveShadow = true;
  root.add(plinth);

  const clip = [
    new THREE.Plane(new THREE.Vector3(1, 0, 0), -(PLINTH.cx - PLINTH.w / 2 + 2)),
    new THREE.Plane(new THREE.Vector3(-1, 0, 0), PLINTH.cx + PLINTH.w / 2 - 2),
    new THREE.Plane(new THREE.Vector3(0, 0, 1), -(PLINTH.cz - PLINTH.d / 2 + 2)),
    new THREE.Plane(new THREE.Vector3(0, 0, -1), PLINTH.cz + PLINTH.d / 2 - 2),
  ];

  // ---------- 3. Drogi publiczne i wewnętrzne ----------
  const W = { primary: 8.4, secondary: 7.2, tertiary: 6.4, unclassified: 5.2, residential: 5.2, service: 4.2, track: 3.0, footway: 1.75, path: 1.45, cycleway: 2.0 };
  const roadGeos = [];
  for (const rd of data.roads) {
    // Pomijamy przybliżone odcinki chodników OSM zastąpione dokładnymi chodnikami z BDOT500 w ESTATE_FOOTPATHS
    if ([1023983320, 1023983322].includes(rd.id)) continue;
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
  roads.renderOrder = 1;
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
    fields.renderOrder = 2;
    fields.receiveShadow = true;
    root.add(fields);
  }

  // ---------- 5. Botanicznie wierne drzewa (las za DK45 + zinwentaryzowane drzewa, wierzby, brzozy, świerki i tuje) ----------
  const treePts = [];
  const forest = [];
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

  // Strefa zabudowy osiedla, w której występują wyłącznie prawdziwe, zinwentaryzowane drzewa (zero losowych drzew na podwórzach!)
  const inBuiltEstate = (x, z) => x > -102 && x < 168 && z > -68 && z < 156;

  const rnd = rand(4242);
  const spacing = quality === 'low' ? 11.0 : 8.2;
  for (const a of data.areas) {
    if (a.tags.landuse !== 'forest' && a.tags.natural !== 'wood') continue;
    const r = ring(a.pts);
    const xs = r.map((p) => p[0]), zs = r.map((p) => p[1]);
    const x0 = Math.max(Math.min(...xs), PLINTH.cx - PLINTH.w / 2 + 6), x1 = Math.min(Math.max(...xs), PLINTH.cx + PLINTH.w / 2 - 6);
    const z0 = Math.max(Math.min(...zs), PLINTH.cz - PLINTH.d / 2 + 6), z1 = Math.min(Math.max(...zs), PLINTH.cz + PLINTH.d / 2 - 6);
    for (let x = x0; x < x1; x += spacing) {
      for (let z = z0; z < z1; z += spacing) {
        const px = x + (rnd() - 0.5) * spacing * 0.92, pz = z + (rnd() - 0.5) * spacing * 0.92;
        if (!inBuiltEstate(px, pz) && pointInPoly(px, pz, r) && inPlinth(px, pz, 5) && !onRoad(px, pz)) {
          const rKind = rnd();
          const sp = rKind > 0.48 ? 'pine' : rKind > 0.25 ? 'spruce' : rKind > 0.10 ? 'deciduous' : 'birch';
          forest.push([px, pz, 0.86 + rnd() * 0.52, sp]);
        }
      }
    }
  }

  // Drzewa z OSM (aleja wzdłuż północnej drogi powiatowej i ul. Osiedle)
  for (const [x, z] of data.trees) {
    if (inPlinth(x, z, 4)) treePts.push([x, z, 0.94 + rnd() * 0.26, 'deciduous']);
  }
  // Dokładnie zinwentaryzowane wierzby płaczące, brzozy, świerki z BDOT500 oraz drzewa przy garażach i w ogrodach
  for (const t of SURVEYED_TREES) {
    if (inPlinth(t[0], t[1], 4)) treePts.push(t);
  }

  const trees = buildTrees(treePts, rnd, forest);
  root.add(trees.group);

  // ---------- 6. Prawdziwy otwarty trawiasty plac zabaw i skwer osiedlowy ----------
  const playground = buildPlayground();
  root.add(playground.group);

  // ---------- 7. Ogrodzenia z siatką, płoty betonowe, słupy ŻN z przewodami, komory, auta i chodniki ----------
  const furniture = buildFurniture({
    garageRows,
    roads: data.roads,
    plinth: PLINTH,
    quality,
  });
  root.add(furniture.group);

  const layout = {
    blocks: blockLines,
    gaps,
    lanes,
    playground: [20.5, 39.5],
    estateCenter: [
      blockLines.reduce((a, b) => a + b.cx, 0) / Math.max(1, blockLines.length),
      (blockLines[0]?.minZ + gMaxZ) / 2 || 20,
    ],
    counts: { blocks: blockLines.length, segments: 12, garageRows: garageRows.length, trees: treePts.length + forest.length },
    roads: data.roads,
  };

  return {
    root,
    layout,
    cullTrees: trees.cullTrees,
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
