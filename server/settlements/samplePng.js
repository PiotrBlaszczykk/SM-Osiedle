import sharp from 'sharp';
import { SAMPLE_SETTLEMENT_ROWS } from './sampleData.js';

function escapeXml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

export async function generateSampleScanPng(year = 2025) {
  const rows = SAMPLE_SETTLEMENT_ROWS.slice(0, 6);
  const width = 1240;
  const rowHeight = 58;
  const headerTop = 148;
  const height = headerTop + 44 + rows.length * rowHeight + 60;

  const rowMarkup = rows
    .map((row, idx) => {
      const y = headerTop + 62 + idx * rowHeight;
      const lineY = y + 18;
      return `
        <text x="64" y="${y}" font-family="DejaVu Sans, Arial, sans-serif" font-size="28" fill="#111111">${escapeXml(row.apartment)}</text>
        <text x="540" y="${y}" font-family="DejaVu Sans, Arial, sans-serif" font-size="28" fill="#111111">${row.area.toFixed(1)}</text>
        <text x="860" y="${y}" font-family="DejaVu Sans, Arial, sans-serif" font-size="28" fill="#111111">${row.actualCost.toFixed(2)}</text>
        <line x1="56" y1="${lineY}" x2="${width - 56}" y2="${lineY}" stroke="#dddddd" stroke-width="1" />
      `;
    })
    .join('\n');

  const svg = `
    <svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
      <rect width="100%" height="100%" fill="#ffffff" />
      <text x="64" y="64" font-family="DejaVu Sans, Arial, sans-serif" font-size="30" font-weight="bold" fill="#111111">
        SM OSIEDLE LASOWICE WIELKIE - ROZLICZENIE OGRZEWANIA ${escapeXml(year)}
      </text>
      <text x="64" y="100" font-family="DejaVu Sans, Arial, sans-serif" font-size="20" fill="#444444">
        ul. Osiedle 14, 46-282 Lasowice Wielkie (zestawienie roczne kosztow c.o.)
      </text>
      <line x1="56" y1="118" x2="${width - 56}" y2="118" stroke="#222222" stroke-width="2" />
      <text x="64" y="${headerTop}" font-family="DejaVu Sans, Arial, sans-serif" font-size="24" font-weight="bold" fill="#111111">Lokal</text>
      <text x="540" y="${headerTop}" font-family="DejaVu Sans, Arial, sans-serif" font-size="24" font-weight="bold" fill="#111111">Metraz (m2)</text>
      <text x="860" y="${headerTop}" font-family="DejaVu Sans, Arial, sans-serif" font-size="24" font-weight="bold" fill="#111111">Koszt CO (PLN)</text>
      <line x1="56" y1="${headerTop + 16}" x2="${width - 56}" y2="${headerTop + 16}" stroke="#444444" stroke-width="2" />
      ${rowMarkup}
    </svg>
  `;

  return sharp(Buffer.from(svg)).png().toBuffer();
}
