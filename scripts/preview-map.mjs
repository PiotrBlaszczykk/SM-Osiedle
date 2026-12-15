// Rysuje podgląd danych osiedla (SVG) do weryfikacji i planowania trasy kamery.
import { readFileSync, writeFileSync } from 'node:fs';
const d = JSON.parse(readFileSync('src/data/estate.json', 'utf8'));
const S = 2; // px per meter
const W = 420, H = 300; // meters half-size
const tx = (x) => (x + W) * S, tz = (z) => (z + H) * S;
const poly = (pts, attrs) => `<polygon points="${pts.map(([x, z]) => `${tx(x)},${tz(z)}`).join(' ')}" ${attrs}/>`;
const line = (pts, attrs) => `<polyline points="${pts.map(([x, z]) => `${tx(x)},${tz(z)}`).join(' ')}" fill="none" ${attrs}/>`;
let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W * 2 * S}" height="${H * 2 * S}" style="background:#111">`;
for (const a of d.areas) s += poly(a.pts, `fill="${a.tags.landuse === 'forest' || a.tags.natural ? '#1b2a1b' : '#222'}" stroke="#333"`);
for (const r of d.roads) s += line(r.pts, `stroke="#666" stroke-width="${r.kind === 'primary' || r.kind === 'secondary' ? 6 : 3}"`);
d.buildings.forEach((b, i) => {
  s += poly(b.pts, `fill="${b.kind === 'residential' ? '#ccc' : '#888'}" stroke="#fff" stroke-width="0.5"`);
  const c = b.pts.reduce((a, p) => [a[0] + p[0] / b.pts.length, a[1] + p[1] / b.pts.length], [0, 0]);
  s += `<text x="${tx(c[0])}" y="${tz(c[1])}" font-size="9" fill="#f44" text-anchor="middle">${i}</text>`;
});
for (const t of d.trees) s += `<circle cx="${tx(t[0])}" cy="${tz(t[1])}" r="3" fill="#4a4"/>`;
for (let g = -400; g <= 400; g += 50) {
  s += `<line x1="${tx(g)}" y1="0" x2="${tx(g)}" y2="${H * 2 * S}" stroke="#ffffff22"/>`;
  s += `<text x="${tx(g) + 2}" y="12" font-size="10" fill="#0af">${g}</text>`;
  if (Math.abs(g) <= H) {
    s += `<line x1="0" y1="${tz(g)}" x2="${W * 2 * S}" y2="${tz(g)}" stroke="#ffffff22"/>`;
    s += `<text x="2" y="${tz(g) - 2}" font-size="10" fill="#0af">${g}</text>`;
  }
}
s += '</svg>';
writeFileSync('scripts/preview.svg', s);
console.log('ok');
