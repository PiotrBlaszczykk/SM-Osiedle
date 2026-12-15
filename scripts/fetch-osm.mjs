// Pobiera dane OpenStreetMap dla osiedla przy ul. Osiedle w Lasowicach Wielkich
// i zapisuje je w lokalnym układzie metrycznym (x = wschód, z = południe) do src/data/estate.json.
// Użycie: npm run osm
import { writeFileSync, mkdirSync } from 'node:fs';

// Środek osiedla (bloki przy ul. Osiedle) i obszar wokół niego.
const CENTER = { lat: 50.87365, lon: 18.2005 };
const BBOX = [50.8712, 18.1955, 50.8762, 18.2065]; // S, W, N, E

const q = `[out:json][timeout:90];
(
  way["building"](${BBOX.join(',')});
  way["highway"](${BBOX.join(',')});
  way["leisure"](${BBOX.join(',')});
  way["landuse"](${BBOX.join(',')});
  way["amenity"="parking"](${BBOX.join(',')});
  way["natural"](${BBOX.join(',')});
  way["barrier"](${BBOX.join(',')});
  node["natural"="tree"](${BBOX.join(',')});
  node["leisure"](${BBOX.join(',')});
  node["playground"](${BBOX.join(',')});
);
out geom tags;`;

const endpoints = [
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass-api.de/api/interpreter',
];

async function query() {
  for (const url of endpoints) {
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'User-Agent': 'sm-lasowice-site/1.0', 'Content-Type': 'application/x-www-form-urlencoded' },
        body: 'data=' + encodeURIComponent(q),
      });
      return JSON.parse(await res.text());
    } catch (e) {
      console.error('Overpass failed:', url, e.message);
    }
  }
  throw new Error('All Overpass endpoints failed');
}

const R = 6378137;
const toXZ = (lat, lon) => {
  const x = ((lon - CENTER.lon) * Math.PI) / 180 * R * Math.cos((CENTER.lat * Math.PI) / 180);
  const z = -((lat - CENTER.lat) * Math.PI) / 180 * R;
  return [Math.round(x * 100) / 100, Math.round(z * 100) / 100];
};

const json = await query();
const out = { center: CENTER, bbox: BBOX, source: '© OpenStreetMap contributors (ODbL)', buildings: [], roads: [], areas: [], trees: [], points: [] };

for (const el of json.elements) {
  const t = el.tags || {};
  if (el.type === 'node') {
    const p = toXZ(el.lat, el.lon);
    if (t.natural === 'tree') out.trees.push(p);
    else out.points.push({ p, tags: t });
    continue;
  }
  if (!el.geometry) continue;
  const pts = el.geometry.map((g) => toXZ(g.lat, g.lon));
  if (t.building) {
    out.buildings.push({
      id: el.id,
      kind: t.building,
      levels: t['building:levels'] ? Number(t['building:levels']) : null,
      height: t.height ? parseFloat(t.height) : null,
      addr: t['addr:housenumber'] || null,
      street: t['addr:street'] || t['addr:place'] || null,
      pts,
    });
  } else if (t.highway) {
    out.roads.push({ id: el.id, kind: t.highway, name: t.name || null, pts });
  } else {
    out.areas.push({ id: el.id, tags: t, pts });
  }
}

mkdirSync('src/data', { recursive: true });
writeFileSync('src/data/estate.json', JSON.stringify(out));
console.log(`buildings ${out.buildings.length}, roads ${out.roads.length}, areas ${out.areas.length}, trees ${out.trees.length}, points ${out.points.length}`);
const kinds = {};
for (const b of out.buildings) kinds[b.kind] = (kinds[b.kind] || 0) + 1;
console.log('building kinds', kinds);
for (const a of out.areas) console.log('area', a.id, JSON.stringify(a.tags));
for (const p of out.points) console.log('point', JSON.stringify(p));
