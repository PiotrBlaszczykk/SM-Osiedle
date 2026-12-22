import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { normalizeApartmentNumber } from './store.js';
import {
  ANNUAL_SETTLEMENTS_DIR,
  decryptBuffer,
  decryptJson,
  encryptBuffer,
  encryptJson,
  ensureAnnualSettlementsDir,
} from './annualSettlementsCrypto.js';

const require = createRequire(import.meta.url);
const pdfParse = require('pdf-parse');

export const MATH_TOLERANCE = 0.05;

export function round2(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

export function round3(n) {
  if (typeof n !== 'number' || !Number.isFinite(n)) return null;
  return Math.round((n + Number.EPSILON) * 1000) / 1000;
}

export function parsePolishNumber(raw) {
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw)
    .replace(/[\u00A0\u202F\s]+/g, '')
    .replace(/[−–—]/g, '-')
    .replace(',', '.');
  if (!cleaned || cleaned === '-' || cleaned === 'x' || cleaned === 'X') return null;
  const num = Number(cleaned);
  return Number.isFinite(num) ? num : null;
}

function foldPolish(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/g, 'l')
    .replace(/Ł/g, 'L');
}

/**
 * Extracts numeric tokens (supporting Polish comma decimals and optional thousands spacing)
 * and optional placeholder tokens ('x', 'X', '-', '—').
 */
function tokenizeRowCells(str, includePlaceholders = false) {
  const s = String(str || '').replace(/[\u00A0\u202F]/g, ' ');
  const re = includePlaceholders
    ? /[-−–]?(?:\d{1,3}(?: \d{3})*(?=[.,]\d)|\d+)(?:[.,]\d+)?|(?<![A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż0-9])[xX](?![A-Za-zĄĆĘŁŃÓŚŹŻąćęłńóśźż0-9])|(?<=\s|^)[—–-](?=\s|$)/g
    : /[-−–]?(?:\d{1,3}(?: \d{3})*(?=[.,]\d)|\d+)(?:[.,]\d+)?/g;

  const out = [];
  let m;
  while ((m = re.exec(s)) !== null) {
    const token = m[0].trim();
    if (/^[xX—–-]$/.test(token)) {
      out.push(null);
    } else {
      out.push(parsePolishNumber(token));
    }
  }
  return out;
}

function isPureValueLine(str) {
  const cleaned = String(str || '')
    .replace(/[\u00A0\u202F\s]+/g, ' ')
    .trim();
  if (!cleaned) return false;
  return /^(?:[-−–]?\d+(?:[.,]\d+)?|[xX—–-])(?:\s+(?:[-−–]?\d+(?:[.,]\d+)?|[xX—–-]))*$/.test(cleaned);
}

function parsePolishDateToIso(raw) {
  const m = String(raw || '').match(/(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  if (!m) return null;
  const d = String(Number.parseInt(m[1], 10)).padStart(2, '0');
  const mo = String(Number.parseInt(m[2], 10)).padStart(2, '0');
  const y = m[3];
  return `${y}-${mo}-${d}`;
}

function normalizePdfLines(rawText) {
  return String(rawText || '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.replace(/[\u00A0\u202F]/g, ' ').replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0);
}

/**
 * Merges standalone superscript lines ("2" / "3" / "]") onto preceding unit lines.
 */
function mergeSuperscriptLines(lines) {
  const merged = [];
  for (let i = 0; i < lines.length; i++) {
    const cur = lines[i];
    if (merged.length > 0) {
      const prev = merged[merged.length - 1];
      if ((cur === '2' || cur === '3') && /(?:1m|\[m)$/i.test(prev)) {
        merged[merged.length - 1] = prev + cur;
        continue;
      }
      if (/^\]/.test(cur) && /\[m[23]$/i.test(prev)) {
        merged[merged.length - 1] = prev + cur;
        continue;
      }
    }
    merged.push(cur);
  }
  return merged;
}

/**
 * Coordinate-aware PDF page renderer for pdf-parse.
 * Reconstructs true visual reading order (top-to-bottom, left-to-right) even when
 * Excel/LibreOffice PDF exporters emit cells out of order or without inter-cell spaces.
 */
function renderPageByLayout(pageData) {
  return pageData
    .getTextContent({ normalizeWhitespace: false, disableCombineTextItems: false })
    .then((textContent) => {
      const items = [];
      for (const item of textContent.items || []) {
        const str = String(item.str || '');
        if (!str.trim()) continue;
        const transform = Array.isArray(item.transform) ? item.transform : [10, 0, 0, 10, 0, 0];
        const x = Number(transform[4]) || 0;
        const y = Number(transform[5]) || 0;
        const fontSize = Math.max(Math.abs(transform[0]) || 0, Math.abs(transform[3]) || 0, 6);
        const width =
          typeof item.width === 'number' && item.width > 0
            ? item.width
            : str.length * fontSize * 0.5;
        items.push({ str, x, y, width, fontSize, consumed: false });
      }

      // Pre-pass: attach floating superscript "2" / "3" items directly to their matching "1m" or "[m ]" base item
      for (const sup of items) {
        const t = sup.str.trim();
        if (t !== '2' && t !== '3') continue;
        let bestBase = null;
        let bestDist = Infinity;
        for (const base of items) {
          if (base === sup || base.consumed) continue;
          const dy = sup.y - base.y;
          if (dy < -1 || dy > 9) continue;
          const hasMUnit =
            (t === '2' && /(?:1\s*m|za\s*m)\s*$/i.test(base.str)) ||
            (t === '3' && /\[m\s*\]?\s*$/i.test(base.str));
          if (!hasMUnit) continue;
          const baseRight = base.x + base.width;
          const dx = Math.abs(sup.x - baseRight);
          const insideBracket = sup.x >= base.x && sup.x <= baseRight + base.fontSize * 1.2;
          if (insideBracket && dx < bestDist) {
            bestDist = dx;
            bestBase = base;
          }
        }
        if (bestBase) {
          if (t === '3' && /\[m\s*\]\s*$/i.test(bestBase.str)) {
            bestBase.str = bestBase.str.replace(/\[m\s*\]\s*$/i, '[m3]');
          } else if (t === '3' && /\[m\s*$/i.test(bestBase.str)) {
            bestBase.str = bestBase.str.replace(/\[m\s*$/i, '[m3');
          } else if (t === '2' && /(1\s*m|za\s*m)\s*$/i.test(bestBase.str)) {
            bestBase.str = bestBase.str.replace(/(1\s*m|za\s*m)\s*$/i, '$12');
          }
          sup.consumed = true;
        }
      }

      const active = items.filter((it) => !it.consumed);

      // Sort top-to-bottom (descending Y), then left-to-right (ascending X)
      active.sort((a, b) => {
        if (Math.abs(b.y - a.y) > 2.5) return b.y - a.y;
        return a.x - b.x;
      });

      // Cluster into horizontal visual rows
      const rows = [];
      for (const item of active) {
        let placed = false;
        for (const row of rows) {
          const dy = Math.abs(item.y - row.y);
          if (dy <= Math.max(3.5, row.fontSize * 0.45)) {
            row.items.push(item);
            placed = true;
            break;
          }
        }
        if (!placed) {
          rows.push({ y: item.y, fontSize: item.fontSize, items: [item] });
        }
      }

      rows.sort((a, b) => b.y - a.y);

      const lines = rows.map((row) => {
        row.items.sort((a, b) => a.x - b.x);
        let line = '';
        let prevEnd = null;
        for (const it of row.items) {
          const text = it.str.replace(/[\u00A0\u202F]/g, ' ');
          if (prevEnd !== null) {
            const gap = it.x - prevEnd;
            const prevTrim = line.trimEnd();
            const nextTrim = text.trimStart();
            const isSup =
              (nextTrim === '2' || nextTrim === '3') &&
              /(?:1m|\[m)$/i.test(prevTrim) &&
              gap < it.fontSize * 0.8;
            const isCloseBracket =
              nextTrim === ']' && /\[m[23]$/i.test(prevTrim) && gap < it.fontSize * 0.8;

            if (isSup || isCloseBracket) {
              line = prevTrim + nextTrim;
            } else if (gap > it.fontSize * 0.9) {
              line = prevTrim + '  ' + nextTrim;
            } else if (gap > it.fontSize * 0.12) {
              line = prevTrim + ' ' + nextTrim;
            } else if (
              /(?:,\d{2,3}|(?<![A-Za-z])[xX])$/.test(prevTrim) &&
              /^[-−–\dA-Za-zxX]/.test(nextTrim)
            ) {
              // Prevent glued adjacent Excel cells (e.g. "76,02"+"92,50" or "7958,16"+"A")
              line = prevTrim + '  ' + nextTrim;
            } else {
              line += text;
            }
          } else {
            line = text.trimStart();
          }
          prevEnd = Math.max(prevEnd ?? 0, it.x + it.width);
        }
        return line.trim();
      });

      return lines.filter(Boolean).join('\n');
    });
}

function extractAptFromFilename(originalFilename) {
  if (!originalFilename) return null;
  const base = path.basename(String(originalFilename), path.extname(String(originalFilename)));
  const matches = [...base.matchAll(/(?:^|[\s._-])(\d{1,2})[_/\-](\d{1,2})(?=$|[\s._-])/g)];
  for (let i = matches.length - 1; i >= 0; i--) {
    const norm = normalizeApartmentNumber(`${matches[i][1]}/${matches[i][2]}`);
    if (norm) return norm;
  }
  return null;
}

function findLineIndex(lines, regex, startFrom = 0) {
  for (let i = startFrom; i < lines.length; i++) {
    if (regex.test(lines[i]) || regex.test(foldPolish(lines[i]))) return i;
  }
  return -1;
}

/**
 * Locates numeric/placeholder row cells associated with a table row label.
 * Supports:
 * 1) Values on the SAME line after the label
 * 2) Pure value line IMMEDIATELY BEFORE the label (common in Excel PDFs where numbers are vertically centered above bottom-aligned [m3] labels)
 * 3) Values on the line(s) IMMEDIATELY AFTER the label
 */
function getRowValuesAfterLabel(lines, labelRegex, startFrom = 0, includePlaceholders = false) {
  const idx = findLineIndex(lines, labelRegex, startFrom);
  if (idx === -1) return { idx: -1, tokens: [] };

  const rawLine = lines[idx];
  const sameLineRest = (
    labelRegex.test(rawLine)
      ? rawLine.replace(labelRegex, '')
      : foldPolish(rawLine).replace(labelRegex, '')
  ).trim();
  const sameTokens = tokenizeRowCells(sameLineRest, includePlaceholders);
  if (sameTokens.length >= 3) {
    return { idx, tokens: sameTokens };
  }

  // Check immediately preceding pure-value line (Excel vertical offset on [m3] rows)
  if (idx > startFrom && isPureValueLine(lines[idx - 1])) {
    const prevTokens = tokenizeRowCells(lines[idx - 1], includePlaceholders);
    if (prevTokens.length >= 3) {
      return { idx: idx - 1, tokens: prevTokens };
    }
  }

  // Check subsequent lines
  for (let j = idx + 1; j < Math.min(lines.length, idx + 4); j++) {
    const nextTokens = tokenizeRowCells(lines[j], includePlaceholders);
    if (nextTokens.length >= 3) {
      return { idx: j, tokens: nextTokens };
    }
  }

  return { idx, tokens: sameTokens };
}

function parseElectricityRow(lines, labelRegex, startFrom) {
  const { idx, tokens } = getRowValuesAfterLabel(lines, labelRegex, startFrom, true);
  if (idx === -1 || tokens.length === 0) {
    return null;
  }

  // Standard 7-column PDF layout:
  // [meterStart, meterDismantle, meterEnd, usage, spacer(x), rate, cost]
  if (tokens.length >= 7) {
    const [meterStart, meterDismantle, meterEnd, usage, _spacer, rate, cost] = tokens;
    return {
      meterStart: meterStart !== null ? round2(meterStart) : null,
      meterDismantle: meterDismantle !== null ? round2(meterDismantle) : null,
      meterEnd: meterEnd !== null ? round2(meterEnd) : null,
      meterReplaced: meterDismantle !== null,
      usage: usage !== null ? round2(usage) : 0,
      rate: rate !== null ? round2(rate) : null,
      cost: cost !== null ? round2(cost) : 0,
    };
  }

  // Fallback 6-column layout (without 'x' spacer column):
  if (tokens.length === 6) {
    const [meterStart, meterDismantle, meterEnd, usage, rate, cost] = tokens;
    return {
      meterStart: meterStart !== null ? round2(meterStart) : null,
      meterDismantle: meterDismantle !== null ? round2(meterDismantle) : null,
      meterEnd: meterEnd !== null ? round2(meterEnd) : null,
      meterReplaced: meterDismantle !== null,
      usage: usage !== null ? round2(usage) : 0,
      rate: rate !== null ? round2(rate) : null,
      cost: cost !== null ? round2(cost) : 0,
    };
  }

  // Fallback 5-column layout (no dismantle column):
  if (tokens.length === 5) {
    const [meterStart, meterEnd, usage, rate, cost] = tokens;
    return {
      meterStart: meterStart !== null ? round2(meterStart) : null,
      meterDismantle: null,
      meterEnd: meterEnd !== null ? round2(meterEnd) : null,
      meterReplaced: false,
      usage: usage !== null ? round2(usage) : 0,
      rate: rate !== null ? round2(rate) : null,
      cost: cost !== null ? round2(cost) : 0,
    };
  }

  return null;
}

export function parseAnnualSettlementText(rawText, options = {}) {
  const { originalFilename = null, yearOverride = null } = options;
  const warnings = [];

  const rawLines = normalizePdfLines(rawText);
  const lines = mergeSuperscriptLines(rawLines);

  // --- 1. Header ---
  let year = null;
  let asOfDate = null;

  const headerLineIdx = findLineIndex(lines, /Rozliczenie\s+(?:za\s+rok\s+)?(\d{4})/i);
  if (headerLineIdx !== -1) {
    const hLine = lines[headerLineIdx];
    const yMatch = hLine.match(/Rozliczenie\s+(?:za\s+rok\s+)?(\d{4})/i);
    if (yMatch) year = Number.parseInt(yMatch[1], 10);
    const dMatch = foldPolish(hLine).match(/Stan\s+na(?:\s+dzien)?\s+(\d{1,2}\.\d{1,2}\.\d{4})/i);
    if (dMatch) asOfDate = parsePolishDateToIso(dMatch[1]);
  }

  if (yearOverride !== null && yearOverride !== undefined && String(yearOverride).trim() !== '') {
    const forced = Number.parseInt(String(yearOverride), 10);
    if (Number.isInteger(forced) && forced >= 2000 && forced <= 2100) {
      year = forced;
      if (!asOfDate) asOfDate = `${forced}-12-31`;
    }
  }

  if (!asOfDate && year) {
    asOfDate = `${year}-12-31`;
  }

  const fixedStartIdx = findLineIndex(lines, /Staly\s+czynsz/i);
  const headerStart = headerLineIdx !== -1 ? headerLineIdx + 1 : 0;
  const headerEnd =
    fixedStartIdx !== -1 && fixedStartIdx > headerStart
      ? fixedStartIdx
      : Math.min(lines.length, headerStart + 6);
  const headerLines = lines.slice(headerStart, headerEnd);
  const headerBlock = headerLines.join('\n');

  // Extract cooperative info from header block (works whether side-by-side or stacked)
  let cooperativeName = null;
  let cooperativeAddress = null;
  let cooperativeNip = null;

  const coopNameMatch = headerBlock.match(/(Sp[oó]łdzielnia\s+Mieszkaniowa(?:\s+[„"'][^„"'\n]+[”"'])?)/i);
  if (coopNameMatch) {
    cooperativeName = coopNameMatch[1].trim();
  }
  const nipMatch = headerBlock.match(/NIP[:\s]*([\d-]{10,15})/i);
  if (nipMatch) {
    cooperativeNip = nipMatch[1].trim();
  }
  const addrMatch = headerBlock.match(/(\d{2}-\d{3}\s+[^,\n]+?)(?:,\s*NIP|$|\n)/i);
  if (addrMatch) {
    cooperativeAddress = addrMatch[1].trim();
  }

  // Strip cooperative details from header lines to cleanly isolate ownerName & apartmentCode
  let ownerName = null;
  let apartmentCode = null;
  const nameParts = [];
  for (const rawLine of headerLines) {
    let cleaned = rawLine;
    if (cooperativeName) {
      cleaned = cleaned.replace(cooperativeName, ' ');
    }
    cleaned = cleaned
      .replace(/Sp[oó]łdzielnia\s+Mieszkaniowa(?:\s+[„"'][^„"']+[”"'])?/gi, ' ')
      .replace(/\d{2}-\d{3}\s+[^,]+(?:,\s*NIP[:\s]*[\d-]*)?/gi, ' ')
      .replace(/\bNIP[:\s]*[\d-]*/gi, ' ');
    if (cooperativeNip) {
      cleaned = cleaned.replace(cooperativeNip, ' ');
    }
    cleaned = cleaned.replace(/\s+/g, ' ').trim();
    if (!cleaned) continue;

    const aptMatch = cleaned.match(/(?:^|\s)(\d{1,2}\s*[/\-]\s*\d{1,2})(?=\s|$)/);
    if (!apartmentCode && aptMatch) {
      const candidate = normalizeApartmentNumber(aptMatch[1]);
      if (candidate) {
        apartmentCode = candidate;
        const remainder = cleaned.replace(aptMatch[0], ' ').replace(/\s+/g, ' ').trim();
        if (remainder) nameParts.push(remainder);
        continue;
      }
    }
    nameParts.push(cleaned);
  }

  if (nameParts.length > 0) {
    ownerName = nameParts.join(' ').replace(/\s+/g, ' ').trim();
  }

  if (!apartmentCode && originalFilename) {
    const fromFile = extractAptFromFilename(originalFilename);
    if (fromFile) {
      apartmentCode = fromFile;
      warnings.push(
        `Numer lokalu (${fromFile}) odczytano z nazwy pliku zamiast z nagłówka PDF.`
      );
    }
  }

  if (!year) warnings.push('Nie udało się odczytać roku rozliczenia z nagłówka PDF.');
  if (!apartmentCode) warnings.push('Nie udało się odczytać prawidłowego numeru lokalu (np. 10/2).');
  if (!ownerName) warnings.push('Nie udało się odczytać imienia i nazwiska właściciela lokalu.');

  // --- 2. Section A — Fixed Rent ---
  const sectionBIdx = findLineIndex(lines, /Rozliczenie\s+zuzycia\s+wody/i);
  const sectionALines = lines.slice(
    fixedStartIdx !== -1 ? fixedStartIdx : 0,
    sectionBIdx !== -1 ? sectionBIdx : lines.length
  );
  const sectionAText = foldPolish(sectionALines.join('\n'));

  const monthlyMatch = sectionAText.match(/miesiecznie\s+([\d\s,.]+)/i);
  const annualMatch = sectionAText.match(/rocznie\s+([\d\s,.]+)(?:\s+A\b)?/i);

  // Strip right-column totals before parsing left-column per-m2 rates (handles side-by-side layout!)
  const sectionALeftText = sectionAText
    .replace(/miesiecznie\s+[\d\s,.]+/gi, ' ')
    .replace(/rocznie\s+[\d\s,.]+(?:\s+A\b)?/gi, ' ');

  const explMatch = sectionALeftText.match(/fundusz\s*eksploatacyjny[^\d]*([\d\s,.]+)\s*zl/i);
  const renoMatch = sectionALeftText.match(/fundusz\s*remontowy[^\d]*([\d\s,.]+)\s*zl([^\n]*)/i);
  const heatMatch = sectionALeftText.match(/centralne\s*ogrzewanie[^\d]*([\d\s,.]+)\s*zl/i);

  const exploitationRatePerM2 = explMatch ? round2(parsePolishNumber(explMatch[1])) : null;
  const renovationRateRaw = renoMatch ? round2(parsePolishNumber(renoMatch[1])) : null;
  const renovationUnit =
    renoMatch && /1\s*m2|m²|za\s*m/i.test(renoMatch[2] || '') ? 'per_m2' : 'per_apt';
  const heatingRatePerM2 = heatMatch ? round2(parsePolishNumber(heatMatch[1])) : null;
  const monthlyFixed = monthlyMatch ? round2(parsePolishNumber(monthlyMatch[1])) : null;
  const annualFixed = annualMatch ? round2(parsePolishNumber(annualMatch[1])) : null;
  const totalA = annualFixed;

  if (totalA === null) {
    warnings.push('Brak kwoty rocznej czynszu stałego (sekcja A).');
  } else if (monthlyFixed !== null && Math.abs(monthlyFixed * 12 - totalA) > 0.12) {
    warnings.push(
      `Rozbieżność w sekcji A: 12 × ${monthlyFixed.toFixed(2)} = ${(monthlyFixed * 12).toFixed(2)} zł, a rocznie w PDF: ${totalA.toFixed(2)} zł.`
    );
  }

  const fixedRent = {
    exploitationRatePerM2,
    renovationRatePerM2: renovationUnit === 'per_m2' ? renovationRateRaw : null,
    renovationFlatMonthly: renovationUnit === 'per_apt' ? renovationRateRaw : null,
    renovationUnit,
    heatingRatePerM2,
    monthlyFixed,
    annualFixed,
    totalA,
  };

  // --- 3. Section B — Water & Sewage ---
  const sectionCIdx = findLineIndex(lines, /Pozostale\s+oplaty/i);
  const bStart = sectionBIdx !== -1 ? sectionBIdx : 0;
  const bEnd = sectionCIdx !== -1 ? sectionCIdx : lines.length;
  const sectionBLines = lines.slice(bStart, bEnd);

  const cwLabelIdx = findLineIndex(sectionBLines, /^Woda\s+goraca\s+CW/i);
  const zwLabelIdx = findLineIndex(sectionBLines, /^Woda\s+zimna\s+ZW/i);
  const sewageLabelIdx = findLineIndex(sectionBLines, /^Scieki\b/i);

  // Cold water header block (exclude pure-value row if it sits right before ZW label)
  let zwHeaderEnd = zwLabelIdx !== -1 ? zwLabelIdx : sectionBLines.length;
  if (zwHeaderEnd > 0 && isPureValueLine(sectionBLines[zwHeaderEnd - 1])) {
    zwHeaderEnd -= 1;
  }
  const zwHeaderRaw = sectionBLines.slice(0, zwHeaderEnd).join(' ');
  const zwHeaderText = foldPolish(zwHeaderRaw);

  const zwDates = [...zwHeaderText.matchAll(/(\d{1,2}\.\d{1,2}\.\d{4})/g)].map((m) =>
    parsePolishDateToIso(m[1])
  );

  let zwTierRates = [...zwHeaderText.matchAll(/w\s+cenie\s+([\d,.]+)\s*zl/gi)].map((m) =>
    round2(parsePolishNumber(m[1]))
  );
  if (zwTierRates.length === 0) {
    zwTierRates = [...zwHeaderText.matchAll(/cenie\s+([\d,.]+)/gi)].map((m) =>
      round2(parsePolishNumber(m[1]))
    );
  }
  if (zwTierRates.length === 0) {
    zwTierRates = [...zwHeaderText.matchAll(/(\d+[,.]\d{2})\s*zl\b/gi)].map((m) =>
      round2(parsePolishNumber(m[1]))
    );
  }

  const zwPeriodLabels = [];
  const monthNames =
    'styczeń|styczen|luty|marzec|kwiecień|kwiecien|maj|czerwiec|lipiec|sierpień|sierpien|wrzesień|wrzesien|październik|pazdziernik|listopad|grudzień|grudzien';
  const periodPairRe = new RegExp(`(${monthNames})\\s*-\\s*(?:Kwota\\s+)?(${monthNames})`, 'gi');
  for (const m of zwHeaderRaw.matchAll(periodPairRe)) {
    zwPeriodLabels.push(`${m[1].toLowerCase()} - ${m[2].toLowerCase()}`);
  }
  if (zwPeriodLabels.length < 2 && /stycze[nń]\s*-/i.test(zwHeaderRaw) && /kwiecie[nń]/i.test(zwHeaderRaw)) {
    if (!zwPeriodLabels.some((p) => /stycze/i.test(p))) {
      zwPeriodLabels.unshift('styczeń - kwiecień');
    }
  }

  const zwRow = getRowValuesAfterLabel(
    sectionBLines,
    /^Woda\s+zimna\s+ZW(?:\s*\[m\s*3?\s*\])?/i,
    0,
    true
  );
  let coldWater = null;

  if (zwRow.tokens.length >= 8) {
    const [
      meterStart,
      meterMid,
      usagePeriod1,
      meterEnd,
      usagePeriod2,
      costPeriod1,
      costPeriod2,
      cost,
    ] = zwRow.tokens;
    const u1 = usagePeriod1 !== null ? round2(usagePeriod1) : 0;
    const u2 = usagePeriod2 !== null ? round2(usagePeriod2) : 0;
    const c1 = costPeriod1 !== null ? round2(costPeriod1) : 0;
    const c2 = costPeriod2 !== null ? round2(costPeriod2) : 0;
    const r1 = zwTierRates[0] ?? (u1 > 0 ? round2(c1 / u1) : null);
    const r2 = zwTierRates[1] ?? (u2 > 0 ? round2(c2 / u2) : null);
    const totalUsage = round2(u1 + u2);
    coldWater = {
      pricingMode: 'two_tier',
      startDate: zwDates[0] || (year ? `${year - 1}-12-31` : null),
      midDate: zwDates[1] || null,
      endDate: zwDates[2] || asOfDate,
      period1Label: zwPeriodLabels[0] || null,
      period2Label: zwPeriodLabels[1] || null,
      meterStart: meterStart !== null ? round2(meterStart) : null,
      meterMid: meterMid !== null ? round2(meterMid) : null,
      usagePeriod1: u1,
      ratePeriod1: r1,
      costPeriod1: c1,
      meterEnd: meterEnd !== null ? round2(meterEnd) : null,
      usagePeriod2: u2,
      ratePeriod2: r2,
      costPeriod2: c2,
      totalUsage,
      rate: null,
      cost: cost !== null ? round2(cost) : 0,
    };
    if (
      coldWater.costPeriod1 !== null &&
      coldWater.costPeriod2 !== null &&
      Math.abs(coldWater.costPeriod1 + coldWater.costPeriod2 - coldWater.cost) > MATH_TOLERANCE
    ) {
      warnings.push(
        `Rozbieżność kosztu wody zimnej: ${coldWater.costPeriod1.toFixed(2)} + ${coldWater.costPeriod2.toFixed(2)} ≠ ${coldWater.cost.toFixed(2)} zł.`
      );
    }
  } else if (zwRow.tokens.length >= 5) {
    const [meterStart, meterEnd, usage, rate, cost] = zwRow.tokens;
    const u = usage !== null ? round2(usage) : 0;
    const r = rate !== null ? round2(rate) : zwTierRates[0] ?? null;
    const c = cost !== null ? round2(cost) : 0;
    coldWater = {
      pricingMode: 'single_tier',
      startDate: zwDates[0] || (year ? `${year - 1}-12-31` : null),
      midDate: null,
      endDate: zwDates[1] || asOfDate,
      period1Label: null,
      period2Label: null,
      meterStart: meterStart !== null ? round2(meterStart) : null,
      meterMid: null,
      usagePeriod1: u,
      ratePeriod1: r,
      costPeriod1: c,
      meterEnd: meterEnd !== null ? round2(meterEnd) : null,
      usagePeriod2: 0,
      ratePeriod2: null,
      costPeriod2: 0,
      totalUsage: u,
      rate: r,
      cost: c,
    };
  } else {
    warnings.push('Nie udało się odczytać wiersza Woda zimna ZW w sekcji B.');
  }

  // Hot water CW
  const cwRow = getRowValuesAfterLabel(
    sectionBLines,
    /^Woda\s+goraca\s+CW(?:\s*\[m\s*3?\s*\])?/i,
    cwLabelIdx !== -1 ? Math.max(0, cwLabelIdx - 1) : 0,
    true
  );
  let hotWater = null;
  if (cwRow.tokens.length >= 8) {
    const [meterStart, meterMid, u1, meterEnd, u2, c1, c2, cost] = cwRow.tokens;
    const usage = round2((u1 || 0) + (u2 || 0));
    hotWater = {
      pricingMode: 'two_tier',
      meterStart: meterStart !== null ? round2(meterStart) : null,
      meterMid: meterMid !== null ? round2(meterMid) : null,
      meterEnd: meterEnd !== null ? round2(meterEnd) : null,
      usage,
      rate: null,
      cost: cost !== null ? round2(cost) : 0,
      usagePeriod1: round2(u1 || 0),
      usagePeriod2: round2(u2 || 0),
      costPeriod1: round2(c1 || 0),
      costPeriod2: round2(c2 || 0),
    };
  } else if (cwRow.tokens.length >= 5) {
    const [meterStart, meterEnd, usage, rate, cost] = cwRow.tokens;
    hotWater = {
      pricingMode: 'single_tier',
      meterStart: meterStart !== null ? round2(meterStart) : null,
      meterEnd: meterEnd !== null ? round2(meterEnd) : null,
      usage: usage !== null ? round2(usage) : 0,
      rate: rate !== null ? round2(rate) : null,
      cost: cost !== null ? round2(cost) : 0,
    };
  } else {
    warnings.push('Nie udało się odczytać wiersza Woda gorąca CW w sekcji B.');
  }

  // Sewage
  const sewageRow = getRowValuesAfterLabel(
    sectionBLines,
    /^Scieki(?:\s*\([^)]*\))?/i,
    sewageLabelIdx !== -1 ? Math.max(0, sewageLabelIdx - 1) : 0,
    true
  );
  let sewage = null;
  if (sewageRow.tokens.length >= 5) {
    const [hotWaterUsage, coldWaterUsage, totalUsage, rate, cost] = sewageRow.tokens;
    sewage = {
      hotWaterUsage: hotWaterUsage !== null ? round2(hotWaterUsage) : 0,
      coldWaterUsage: coldWaterUsage !== null ? round2(coldWaterUsage) : 0,
      totalUsage: totalUsage !== null ? round2(totalUsage) : 0,
      rate: rate !== null ? round2(rate) : null,
      cost: cost !== null ? round2(cost) : 0,
    };
    if (Math.abs(sewage.hotWaterUsage + sewage.coldWaterUsage - sewage.totalUsage) > MATH_TOLERANCE) {
      warnings.push(
        `Rozbieżność objętości ścieków: ${sewage.hotWaterUsage.toFixed(2)} + ${sewage.coldWaterUsage.toFixed(2)} ≠ ${sewage.totalUsage.toFixed(2)} m³.`
      );
    }
  } else {
    warnings.push('Nie udało się odczytać wiersza Ścieki w sekcji B.');
  }

  // Total B
  const sectionBText = foldPolish(sectionBLines.join('\n'));
  const totalBMatch = sectionBText.match(/Suma\s+([\d\s,.]+)\s*B\b/i);
  const totalB = totalBMatch ? round2(parsePolishNumber(totalBMatch[1])) : null;
  if (totalB === null) {
    warnings.push('Brak sumy sekcji B (woda i ścieki).');
  } else if (coldWater && hotWater && sewage) {
    const sumB = round2(coldWater.cost + hotWater.cost + sewage.cost);
    if (Math.abs(sumB - totalB) > MATH_TOLERANCE) {
      warnings.push(
        `Rozbieżność w sekcji B: ${coldWater.cost.toFixed(2)} + ${hotWater.cost.toFixed(2)} + ${sewage.cost.toFixed(2)} = ${sumB.toFixed(2)} zł, a Suma B w PDF: ${totalB.toFixed(2)} zł.`
      );
    }
  }

  const waterAndSewage = {
    coldWater,
    hotWater,
    sewage,
    totalB,
  };

  // --- 4. Section C — Other Charges ---
  const summaryStartIdx = findLineIndex(lines, /Obciazenie\s+razem/i);
  const cStart = sectionCIdx !== -1 ? sectionCIdx : bEnd;
  const cEnd = summaryStartIdx !== -1 ? summaryStartIdx : lines.length;
  const sectionCLines = lines.slice(cStart, cEnd);

  const basementElectricity = parseElectricityRow(
    sectionCLines,
    /^zuzycie\s+pradu\s+w\s+piwnicach(?:\s*\[kWh\])?/i,
    0
  );
  const allotmentElectricity = parseElectricityRow(
    sectionCLines,
    /^zuzycie\s+pradu\s+na\s+ogrodkach(?:\s*\[kWh\])?/i,
    0
  );
  const garageElectricity = parseElectricityRow(
    sectionCLines,
    /^zuzycie\s+pradu\s+w\s+garazach(?:\s*\[kWh\])?/i,
    0
  );

  // Allotment water: [usage, spacer('x'), rate, cost] or [usage, rate, cost]
  const allotWaterRow = getRowValuesAfterLabel(
    sectionCLines,
    /^woda\s+na\s+ogrodkach(?:\s*\[m\s*3?\s*\])?/i,
    0,
    true
  );
  let allotmentWater = null;
  if (allotWaterRow.tokens.length >= 4) {
    const [usage, _spacer, rate, cost] = allotWaterRow.tokens;
    allotmentWater = {
      usage: usage !== null ? round3(usage) : 0,
      rate: rate !== null ? round2(rate) : null,
      cost: cost !== null ? round2(cost) : 0,
    };
  } else if (allotWaterRow.tokens.length === 3) {
    const [usage, rate, cost] = allotWaterRow.tokens;
    allotmentWater = {
      usage: usage !== null ? round3(usage) : 0,
      rate: rate !== null ? round2(rate) : null,
      cost: cost !== null ? round2(cost) : 0,
    };
  } else {
    warnings.push('Nie udało się odczytać wiersza Woda na ogródkach w sekcji C.');
  }

  if (!basementElectricity) warnings.push('Nie udało się odczytać wiersza Prąd w piwnicach w sekcji C.');
  if (!allotmentElectricity) warnings.push('Nie udało się odczytać wiersza Prąd na ogródkach w sekcji C.');
  if (!garageElectricity) warnings.push('Nie udało się odczytać wiersza Prąd w garażach w sekcji C.');

  const sectionCText = foldPolish(sectionCLines.join('\n'));
  const totalCMatch = sectionCText.match(/Suma\s+([\d\s,.]+)\s*C\b/i);
  const totalC = totalCMatch ? round2(parsePolishNumber(totalCMatch[1])) : null;
  if (totalC === null) {
    warnings.push('Brak sumy sekcji C (pozostałe opłaty).');
  } else if (basementElectricity && allotmentElectricity && garageElectricity && allotmentWater) {
    const sumC = round2(
      basementElectricity.cost +
        allotmentElectricity.cost +
        garageElectricity.cost +
        allotmentWater.cost
    );
    if (Math.abs(sumC - totalC) > MATH_TOLERANCE) {
      warnings.push(
        `Rozbieżność w sekcji C: suma składowych = ${sumC.toFixed(2)} zł, a Suma C w PDF: ${totalC.toFixed(2)} zł.`
      );
    }
  }

  const otherCharges = {
    basementElectricity,
    allotmentElectricity,
    garageElectricity,
    allotmentWater,
    totalC,
  };

  // --- 5. Financial Summary (D, E, F, Final Balance) + Optional Next-Year Estimate / Notes ---
  const summaryLines = lines.slice(summaryStartIdx !== -1 ? summaryStartIdx : cEnd);
  const nextYearIdx = findLineIndex(summaryLines, /Srednia\s+oplata\s+(\d{4})/i);
  const coreSummaryLines = nextYearIdx !== -1 ? summaryLines.slice(0, nextYearIdx) : summaryLines;
  const summaryText = foldPolish(coreSummaryLines.join('\n'));

  const dMatch = summaryText.match(/Obciazenie\s+razem[^\d\n]*\s*([-−–]?[\d\s,.]+)\s*D\b/i);
  const eMatch = summaryText.match(/Wplaty\s+w\s+roku\s+(\d{4})[^\d\n]*\s*([-−–]?[\d\s,.]+)\s*E\b/i);
  const fMatch = summaryText.match(
    /Stan\s+wplat\s+po\s+rozliczeniu\s+roku\s+(\d{4})[\s\S]*?([-−–]?[\d\s,.]+)\s*F\b/i
  );
  const finalMatch = summaryText.match(
    /Podsumowanie\.?\s*Obecna\s+kwota[\s\S]*?([-−–]?[\d\s,.]+)\s*E\s*\+\s*F\s*[-−–]\s*D/i
  );

  const totalChargeD = dMatch ? round2(parsePolishNumber(dMatch[1])) : null;
  const paymentsYear = eMatch ? Number.parseInt(eMatch[1], 10) : year;
  const paymentsE = eMatch ? round2(parsePolishNumber(eMatch[2])) : null;
  const priorYear = fMatch ? Number.parseInt(fMatch[1], 10) : year ? year - 1 : null;
  const priorBalanceF = fMatch ? round2(parsePolishNumber(fMatch[2])) : null;
  const finalBalance = finalMatch ? round2(parsePolishNumber(finalMatch[1])) : null;

  // Optional footer box: "Średnia opłata 2026" + "Uwagi"
  let nextYearEstimate = null;
  let notes = null;
  if (nextYearIdx !== -1) {
    const footerLines = summaryLines.slice(nextYearIdx);
    const nyHeader = foldPolish(footerLines[0]);
    const nyMatch = nyHeader.match(/Srednia\s+oplata\s+(\d{4})/i);
    const estYear = nyMatch ? Number.parseInt(nyMatch[1], 10) : year ? year + 1 : null;
    let avgMonthly = null;
    const noteLines = [];

    for (let i = 1; i < footerLines.length; i++) {
      const fl = footerLines[i];
      if (avgMonthly === null && isPureValueLine(fl)) {
        const toks = tokenizeRowCells(fl, false);
        if (toks.length === 1 && toks[0] !== null) {
          avgMonthly = round2(toks[0]);
          continue;
        }
      }
      const leadingNumMatch = avgMonthly === null ? fl.match(/^([\d\s]+[,.]\d{2})\s+(.+)$/) : null;
      if (leadingNumMatch) {
        avgMonthly = round2(parsePolishNumber(leadingNumMatch[1]));
        noteLines.push(leadingNumMatch[2].trim());
        continue;
      }
      noteLines.push(fl);
    }

    if (avgMonthly !== null) {
      nextYearEstimate = {
        year: estYear,
        averageMonthlyPayment: avgMonthly,
      };
    }
    if (noteLines.length > 0) {
      notes = noteLines.join(' ').replace(/\s+/g, ' ').trim();
    }
  }

  if (totalChargeD === null) warnings.push('Brak kwoty D (Obciążenie razem A + B + C).');
  if (paymentsE === null) warnings.push('Brak kwoty E (Wpłaty w roku).');
  if (priorBalanceF === null) warnings.push('Brak kwoty F (Stan wpłat po rozliczeniu roku poprzedniego).');
  if (finalBalance === null) warnings.push('Brak salda końcowego (Podsumowanie. Obecna kwota E+F-D).');

  // --- 6. Cross-section Mathematical Validation ---
  if (totalA !== null && totalB !== null && totalC !== null && totalChargeD !== null) {
    const calcD = round2(totalA + totalB + totalC);
    if (Math.abs(calcD - totalChargeD) > MATH_TOLERANCE) {
      warnings.push(
        `Niezgodność sumy A+B+C: ${totalA.toFixed(2)} + ${totalB.toFixed(2)} + ${totalC.toFixed(2)} = ${calcD.toFixed(2)} zł, a pole D w PDF = ${totalChargeD.toFixed(2)} zł.`
      );
    }
  }

  if (paymentsE !== null && priorBalanceF !== null && totalChargeD !== null && finalBalance !== null) {
    const calcFinal = round2(paymentsE + priorBalanceF - totalChargeD);
    if (Math.abs(calcFinal - finalBalance) > MATH_TOLERANCE) {
      warnings.push(
        `Niezgodność salda końcowego (E+F-D): ${paymentsE.toFixed(2)} + (${priorBalanceF.toFixed(2)}) - ${totalChargeD.toFixed(2)} = ${calcFinal.toFixed(2)} zł, a PDF podaje ${finalBalance.toFixed(2)} zł.`
      );
    }
  }

  const balanceStatus =
    finalBalance === null
      ? 'unknown'
      : finalBalance > 0.005
        ? 'overpayment'
        : finalBalance < -0.005
          ? 'underpayment'
          : 'settled';

  const summary = {
    totalA,
    totalB,
    totalC,
    totalChargeD,
    paymentsYear,
    paymentsE,
    priorYear,
    priorBalanceF,
    finalBalance,
    balanceStatus,
    nextYearAveragePayment: nextYearEstimate ? nextYearEstimate.averageMonthlyPayment : null,
  };

  const valid = Boolean(
    apartmentCode &&
      Number.isInteger(year) &&
      totalA !== null &&
      totalB !== null &&
      totalC !== null &&
      totalChargeD !== null &&
      paymentsE !== null &&
      priorBalanceF !== null &&
      finalBalance !== null
  );

  return {
    valid,
    warnings,
    year,
    asOfDate,
    apartmentCode,
    ownerName,
    cooperative: {
      name: cooperativeName,
      address: cooperativeAddress,
      nip: cooperativeNip,
    },
    data: {
      ownerName,
      apartmentCode,
      year,
      asOfDate,
      cooperative: {
        name: cooperativeName,
        address: cooperativeAddress,
        nip: cooperativeNip,
      },
      fixedRent,
      waterAndSewage,
      otherCharges,
      summary,
      nextYearEstimate,
      notes,
      warnings,
    },
    summary,
  };
}

export async function parseAnnualSettlementPdf(pdfBuffer, options = {}) {
  if (!Buffer.isBuffer(pdfBuffer) || pdfBuffer.length === 0) {
    throw new Error('Pusty plik PDF.');
  }
  const header = pdfBuffer.subarray(0, 5).toString('ascii');
  if (header !== '%PDF-') {
    throw new Error('Przesłany plik nie jest prawidłowym dokumentem PDF (brak nagłówka %PDF-).');
  }

  // Primary pass: coordinate-aware layout reconstruction (handles Excel out-of-order streams & merged cells)
  const layoutParsed = await pdfParse(pdfBuffer, { pagerender: renderPageByLayout });
  const layoutResult = parseAnnualSettlementText(layoutParsed.text || '', options);
  if (layoutResult.valid && layoutResult.warnings.length === 0) {
    return {
      ...layoutResult,
      pageCount: layoutParsed.numpages || null,
    };
  }

  // Secondary fallback: default pdf-parse text order (in case an unusual PDF lacks standard transforms)
  const defaultParsed = await pdfParse(pdfBuffer);
  const defaultResult = parseAnnualSettlementText(defaultParsed.text || '', options);
  if (
    (defaultResult.valid && !layoutResult.valid) ||
    (defaultResult.valid === layoutResult.valid &&
      defaultResult.warnings.length < layoutResult.warnings.length)
  ) {
    return {
      ...defaultResult,
      pageCount: defaultParsed.numpages || null,
    };
  }

  return {
    ...layoutResult,
    pageCount: layoutParsed.numpages || null,
  };
}

/**
 * Encrypts and stores an annual settlement PDF + payload in store.annualSettlements.
 * Unique key is (apartmentCode, year). Never overwrites unless overwrite === true.
 */
export function saveEncryptedAnnualSettlement(store, { parsed, pdfBuffer, uploadedBy, overwrite = false }) {
  if (!parsed || !parsed.apartmentCode || !Number.isInteger(parsed.year)) {
    throw new Error('Brak wymaganego numeru lokalu lub roku rozliczenia.');
  }

  if (!Array.isArray(store.annualSettlements)) {
    store.annualSettlements = [];
  }

  const existingIdx = store.annualSettlements.findIndex(
    (r) => r.apartmentCode === parsed.apartmentCode && r.year === parsed.year
  );

  if (existingIdx !== -1 && !overwrite) {
    return {
      status: 'exists',
      existingId: store.annualSettlements[existingIdx].id,
      apartmentCode: parsed.apartmentCode,
      year: parsed.year,
    };
  }

  ensureAnnualSettlementsDir();

  const pdfUuid = crypto.randomUUID();
  const pdfFilename = `${pdfUuid}.enc`;
  const pdfPath = path.join(ANNUAL_SETTLEMENTS_DIR, pdfFilename);
  const pdfSha256 = crypto.createHash('sha256').update(pdfBuffer).digest('hex');

  const aad = `${parsed.apartmentCode}:${parsed.year}`;
  const encryptedPdf = encryptBuffer(pdfBuffer, aad);
  fs.writeFileSync(pdfPath, encryptedPdf, { mode: 0o600 });

  const nowIso = new Date().toISOString();
  const encPayload = encryptJson(parsed.data, aad);

  let oldPdfFilename = null;
  let recordId = `aset-${crypto.randomUUID().slice(0, 12)}`;

  if (existingIdx !== -1 && overwrite) {
    oldPdfFilename = store.annualSettlements[existingIdx].pdfFilename || null;
    recordId = store.annualSettlements[existingIdx].id;
  }

  // ONLY non-sensitive metadata + encrypted JSON payload stored in store.json
  const record = {
    id: recordId,
    apartmentCode: parsed.apartmentCode,
    year: parsed.year,
    asOfDate: parsed.asOfDate || `${parsed.year}-12-31`,
    uploadedAt: nowIso,
    uploadedBy: uploadedBy || 'admin',
    pdfFilename,
    pdfSizeBytes: pdfBuffer.length,
    pdfSha256,
    encPayload,
  };

  if (existingIdx !== -1 && overwrite) {
    store.annualSettlements[existingIdx] = record;
    if (oldPdfFilename) {
      const oldPath = path.join(ANNUAL_SETTLEMENTS_DIR, path.basename(oldPdfFilename));
      try {
        if (fs.existsSync(oldPath)) fs.unlinkSync(oldPath);
      } catch {
        // Ignore cleanup failure
      }
    }
    return { status: 'updated', record };
  }

  store.annualSettlements.push(record);
  return { status: 'created', record };
}

export function decryptAnnualSettlementRecord(record) {
  if (!record || !record.encPayload) {
    throw new Error('Brak zaszyfrowanego ładunku rozliczenia.');
  }
  const aad = `${record.apartmentCode}:${record.year}`;
  const data = decryptJson(record.encPayload, aad);
  return {
    id: record.id,
    apartmentCode: record.apartmentCode,
    year: record.year,
    asOfDate: record.asOfDate,
    uploadedAt: record.uploadedAt,
    uploadedBy: record.uploadedBy,
    pdfSizeBytes: record.pdfSizeBytes,
    pdfSha256: record.pdfSha256,
    ownerName: data.ownerName || null,
    cooperative: data.cooperative || null,
    fixedRent: data.fixedRent || null,
    waterAndSewage: data.waterAndSewage || null,
    otherCharges: data.otherCharges || null,
    summary: data.summary || null,
    nextYearEstimate: data.nextYearEstimate || null,
    notes: data.notes || null,
    warnings: Array.isArray(data.warnings) ? data.warnings : [],
    data,
  };
}

export function readDecryptedSettlementPdf(record) {
  if (!record || !record.pdfFilename) {
    throw new Error('Brak przypisanego pliku PDF dla rozliczenia.');
  }
  const safeName = path.basename(record.pdfFilename);
  const fullPath = path.join(ANNUAL_SETTLEMENTS_DIR, safeName);
  if (!fs.existsSync(fullPath)) {
    const err = new Error('Zaszyfrowany plik PDF nie istnieje na dysku.');
    err.code = 'PDF_NOT_FOUND';
    throw err;
  }
  const encBuf = fs.readFileSync(fullPath);
  const aad = `${record.apartmentCode}:${record.year}`;
  return decryptBuffer(encBuf, aad);
}

export function deleteAnnualSettlementFile(record) {
  if (!record || !record.pdfFilename) return;
  const safeName = path.basename(record.pdfFilename);
  const fullPath = path.join(ANNUAL_SETTLEMENTS_DIR, safeName);
  try {
    if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
  } catch {
    // Ignore file deletion error
  }
}

export function buildDownloadFilename(record) {
  const safeApt = String(record.apartmentCode || 'lokal').replace(/[^0-9A-Za-z_-]+/g, '-');
  const year = record.year || 'rok';
  return `rozliczenie-${year}-${safeApt}.pdf`;
}
