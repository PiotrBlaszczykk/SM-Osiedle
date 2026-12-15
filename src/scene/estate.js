// Buduje srebrno-czarną makietę osiedla z danych OpenStreetMap (src/data/estate.json).
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import data from '../data/estate.json';
import { patchMaterial, edgeMaterial, revealDepthMaterial } from './shaders.js';
import { buildPlayground } from './playground.js';

// Podstawa makiety (prostokąt z zaokrąglonymi rogami), współrzędne w metrach.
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
// Najmniejszy prostokąt obejmujący (oriented bounding box). w = dłuższy bok.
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

function withAttrs(geo, kind, top, seed) {
  const n = geo.attributes.position.count;
  geo.setAttribute('aKind', new THREE.Float32BufferAttribute(new Float32Array(n).fill(kind), 1));
  geo.setAttribute('aTop', new THREE.Float32BufferAttribute(new Float32Array(n).fill(top), 1));
  geo.setAttribute('aSeed', new THREE.Float32BufferAttribute(new Float32Array(n).fill(seed), 1));
  if (!geo.attributes.uv) geo.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array(n * 2), 2));
  return geo;
}

function extrude(r, h, y0 = 0) {
  const shape = new THREE.Shape(r.map(([x, z]) => new THREE.Vector2(x, -z)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
  g.rotateX(-Math.PI / 2);
  if (y0) g.translate(0, y0, 0);
  return g.index ? g.toNonIndexed() : g;
}

// Dach dwuspadowy nad prostokątem OBB.
function gableRoof(o, eave, pitch = 0.42, over = 0.45) {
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
  return { geo: g, ridge };
}

// Wstęga drogi z polilinii.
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
  // ujednolicenie normalnych do góry (niezależnie od kierunku rysowania)
  const n = g.attributes.normal;
  for (let i = 0; i < n.count; i++) n.setXYZ(i, 0, 1, 0);
  // poprawa nawinięcia trójkątów, żeby były widoczne z góry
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

// ---------- klasyfikacja ----------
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

// Grupowanie segmentów w całe bloki (po osi wschód-zachód).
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

// ---------- budowa sceny ----------
export function buildEstate({ quality = 'high' } = {}) {
  const root = new THREE.Group();
  const { blocks, garages, houses, other } = classify();
  const BLOCK_H = 12.6; // 4 kondygnacje + cokół (założenie, do weryfikacji)

  // Budynki → jedna scalona geometria
  const geos = [];
  blocks.forEach((b, i) => geos.push(withAttrs(extrude(b.r, BLOCK_H), 0, BLOCK_H, i * 1.37)));
  // attyka na dachu bloków
  blocks.forEach((b, i) => geos.push(withAttrs(extrude(b.r, 0.35, BLOCK_H), 3, BLOCK_H + 0.35, i)));
  garages.forEach((b, i) => geos.push(withAttrs(extrude(b.r, 2.7), 1, 2.7, i)));
  other.forEach((b, i) => {
    const h = b.kind === 'supermarket' ? 6.5 : 5;
    geos.push(withAttrs(extrude(b.r, h), 3, h, i));
  });
  houses.forEach((b, i) => {
    const rnd = rand(b.id);
    const small = b.area < 45;
    const eave = small ? 2.6 : rnd() > 0.55 ? 6.2 : 3.6;
    geos.push(withAttrs(extrude(b.r, eave), small ? 3 : 2, eave, i * 0.71));
    if (!small && b.o.w < 40) {
      const roof = gableRoof(b.o, eave);
      geos.push(withAttrs(roof.geo, 4, roof.ridge, i));
    }
  });
  const buildingsGeo = mergeGeometries(geos, false);
  geos.forEach((g) => g.dispose());

  const buildingMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({
      color: 0xd6dae0,
      metalness: 0.86,
      roughness: 0.27,
      clearcoat: 0.72,
      clearcoatRoughness: 0.16,
      envMapIntensity: 1.28,
      side: THREE.DoubleSide,
    }),
    { pattern: true, sweep: 0.55 }
  );
  const buildings = new THREE.Mesh(buildingsGeo, buildingMat);
  buildings.castShadow = true;
  buildings.receiveShadow = true;
  buildings.customDepthMaterial = revealDepthMaterial();
  root.add(buildings);

  // Krawędzie jak w makiecie architektonicznej
  const edges = new THREE.LineSegments(new THREE.EdgesGeometry(buildingsGeo, 28), edgeMaterial(0.22));
  root.add(edges);

  // Podstawa makiety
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
    new THREE.MeshPhysicalMaterial({ color: 0x070709, roughness: 0.58, metalness: 0.28, clearcoat: 0.32, clearcoatRoughness: 0.44 }),
    { sweep: 0.08, rim: 0 }
  );
  const plinthSide = new THREE.MeshPhysicalMaterial({ color: 0xb8bcc2, metalness: 1, roughness: 0.22 });
  const plinth = new THREE.Mesh(plinthGeo, [plinthTop, plinthSide]);
  plinth.receiveShadow = true;
  root.add(plinth);

  // Przycinanie elementów do krawędzi podstawy
  const clip = [
    new THREE.Plane(new THREE.Vector3(1, 0, 0), -(PLINTH.cx - PLINTH.w / 2 + 2)),
    new THREE.Plane(new THREE.Vector3(-1, 0, 0), PLINTH.cx + PLINTH.w / 2 - 2),
    new THREE.Plane(new THREE.Vector3(0, 0, 1), -(PLINTH.cz - PLINTH.d / 2 + 2)),
    new THREE.Plane(new THREE.Vector3(0, 0, -1), PLINTH.cz + PLINTH.d / 2 - 2),
  ];

  // Drogi
  const W = { primary: 8, secondary: 7, tertiary: 6, unclassified: 5, residential: 5, service: 3.6, track: 3, footway: 1.6, path: 1.4, cycleway: 2 };
  const roadGeos = [];
  for (const rd of data.roads) {
    const w = W[rd.kind] ?? 3;
    const y = rd.kind === 'primary' || rd.kind === 'secondary' ? 0.19 : w < 2 ? 0.13 : 0.16;
    roadGeos.push(ribbon(rd.pts, w, y));
  }
  for (const a of data.areas) if (a.tags.amenity === 'parking') roadGeos.push(flatArea(a.pts, 0.15));
  const roadMat = patchMaterial(
    new THREE.MeshStandardMaterial({ color: 0x1f2024, roughness: 0.82, metalness: 0.35, clippingPlanes: clip, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
    { sweep: 0.15, rim: 0.8 }
  );
  const roads = new THREE.Mesh(mergeGeometries(roadGeos.map(stripToPosNormal)), roadMat);
  roads.receiveShadow = true;
  root.add(roads);

  // Pola i działki: matowe z bruzdami
  const fieldGeos = [];
  for (const a of data.areas) {
    if (['farmland', 'allotments', 'meadow', 'grass'].includes(a.tags.landuse)) fieldGeos.push(flatArea(a.pts, 0.09));
  }
  if (fieldGeos.length) {
    const fieldMat = patchMaterial(
      new THREE.MeshStandardMaterial({ color: 0x131418, roughness: 0.94, metalness: 0.12, clippingPlanes: clip, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 }),
      { stripes: true, sweep: 0.06, rim: 0.4 }
    );
    const fields = new THREE.Mesh(mergeGeometries(fieldGeos.map(stripToPosNormal)), fieldMat);
    fields.receiveShadow = true;
    root.add(fields);
  }

  // Drzewa: las + pojedyncze drzewa z mapy, w stylu makiety (fasetowane srebrne korony)
  const treePts = [];
  const occupied = [...blocks, ...garages, ...houses, ...other];
  const nearBuilding = (x, z) => occupied.some((b) => Math.abs(b.cx - x) < b.o.w / 2 + 6 && Math.abs(b.cz - z) < b.o.w / 2 + 6 && pointInPoly(x, z, b.r));
  const onRoad = (x, z) =>
    data.roads.some((rd) => {
      if (!['primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'service'].includes(rd.kind)) return false;
      for (let i = 0; i < rd.pts.length - 1; i++) {
        const [x1, z1] = rd.pts[i], [x2, z2] = rd.pts[i + 1];
        const dx = x2 - x1, dz = z2 - z1;
        const t = Math.max(0, Math.min(1, ((x - x1) * dx + (z - z1) * dz) / (dx * dx + dz * dz || 1)));
        if (Math.hypot(x1 + t * dx - x, z1 + t * dz - z) < 7) return true;
      }
      return false;
    });
  const rnd = rand(4242);
  const spacing = quality === 'low' ? 10 : 7.5;
  for (const a of data.areas) {
    if (a.tags.landuse !== 'forest' && a.tags.natural !== 'wood') continue;
    const r = ring(a.pts);
    const xs = r.map((p) => p[0]), zs = r.map((p) => p[1]);
    const x0 = Math.max(Math.min(...xs), PLINTH.cx - PLINTH.w / 2 + 6), x1 = Math.min(Math.max(...xs), PLINTH.cx + PLINTH.w / 2 - 6);
    const z0 = Math.max(Math.min(...zs), PLINTH.cz - PLINTH.d / 2 + 6), z1 = Math.min(Math.max(...zs), PLINTH.cz + PLINTH.d / 2 - 6);
    for (let x = x0; x < x1; x += spacing) {
      for (let z = z0; z < z1; z += spacing) {
        const px = x + (rnd() - 0.5) * spacing * 0.9, pz = z + (rnd() - 0.5) * spacing * 0.9;
        if (pointInPoly(px, pz, r) && inPlinth(px, pz, 5) && !onRoad(px, pz)) treePts.push([px, pz, 0.85 + rnd() * 0.5]);
      }
    }
  }
  for (const [x, z] of data.trees) if (inPlinth(x, z, 4)) treePts.push([x, z, 0.9 + rnd() * 0.3]);
  // kilka drzew na zieleni osiedla (na podstawie zdjęć satelitarnych: szpaler przy blokach)
  for (const [x, z] of [[-60, -30], [-62, 0], [-58, 25], [70, -10], [72, 20], [-20, 40], [60, 40]]) {
    if (!nearBuilding(x, z) && !onRoad(x, z)) treePts.push([x, z, 1]);
  }

  const crown = new THREE.IcosahedronGeometry(1, 1);
  crown.scale(3.0, 3.6, 3.0);
  crown.translate(0, 7.2, 0);
  const trunk = new THREE.CylinderGeometry(0.22, 0.3, 4.4, 6).toNonIndexed();
  trunk.translate(0, 2.2, 0);
  const treeGeo = mergeGeometries([stripToPosNormal(crown), stripToPosNormal(trunk)]);
  const treeMat = patchMaterial(
    new THREE.MeshPhysicalMaterial({ color: 0x9fa3a9, metalness: 0.9, roughness: 0.38, flatShading: true, clearcoat: 0.4 }),
    { sweep: 0.45 }
  );
  const trees = new THREE.InstancedMesh(treeGeo, treeMat, treePts.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), ps = new THREE.Vector3();
  treePts.forEach(([x, z, s], i) => {
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), rnd() * Math.PI * 2);
    sc.set(s, s * (0.9 + rnd() * 0.3), s);
    ps.set(x, 0, z);
    trees.setMatrixAt(i, m4.compose(ps, q, sc));
  });
  trees.castShadow = true;
  trees.receiveShadow = true;
  trees.customDepthMaterial = revealDepthMaterial();
  root.add(trees);

  // Układ osiedla do planowania przelotu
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

  // Plac zabaw: na zieleni między południowymi końcami bloków a garażami (wg zdjęć satelitarnych)
  const pgX = blockLines.length >= 4 ? (blockLines[2].south[0] + blockLines[3].south[0]) / 2 + 2 : 20;
  const pgZ = (bMaxZ + gMinZ) / 2 + 4;
  const playground = buildPlayground();
  playground.group.position.set(pgX, 0.11, pgZ);
  playground.group.rotation.y = -0.18;
  root.add(playground.group);

  const layout = {
    blocks: blockLines,
    gaps,
    lanes,
    playground: [pgX, pgZ],
    estateCenter: [blockLines.reduce((a, b) => a + b.cx, 0) / Math.max(1, blockLines.length), (blockLines[0]?.minZ + gMaxZ) / 2 || 20],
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

// Do scalania: tylko pozycje i normalne (różne źródła geometrii mają różne atrybuty).
function stripToPosNormal(g) {
  const ng = g.index ? g.toNonIndexed() : g;
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', ng.attributes.position);
  if (!ng.attributes.normal) ng.computeVertexNormals();
  out.setAttribute('normal', ng.attributes.normal);
  return out;
}
