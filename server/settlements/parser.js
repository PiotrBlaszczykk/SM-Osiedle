import path from 'node:path';
import { createRequire } from 'node:module';
import * as XLSX from 'xlsx';
import Tesseract from 'tesseract.js';
import { DATA_DIR, ensureDataDir } from '../store.js';

const require = createRequire(import.meta.url);
const pdfParse = require('pdf-parse');

export function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function normalizeHeader(str) {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[łŁ]/g, 'l')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function parseNumber(raw) {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (raw === null || raw === undefined) return null;
  let s = String(raw).trim();
  if (!s) return null;
  // Remove currency/unit suffixes and spaces used as thousands separators
  s = s.replace(/(zł|zl|pln|m2|m²)/gi, '').trim();
  s = s.replace(/\s+/g, '');
  // Handle Polish decimal comma
  if (s.includes(',') && !s.includes('.')) {
    s = s.replace(',', '.');
  } else if (s.includes(',') && s.includes('.')) {
    // e.g. 5,420.50 or 5.420,50
    if (s.lastIndexOf(',') > s.lastIndexOf('.')) {
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      s = s.replace(/,/g, '');
    }
  }
  const num = Number(s);
  return Number.isFinite(num) ? num : null;
}

function pickColumnKey(keys, patterns) {
  for (const key of keys) {
    const norm = normalizeHeader(key);
    if (patterns.some((re) => re.test(norm))) return key;
  }
  return null;
}

function parseSpreadsheetBuffer(buffer, ext) {
  const warnings = [];
  const workbook =
    ext === '.csv'
      ? XLSX.read(buffer.toString('utf8'), { type: 'string', raw: false })
      : XLSX.read(buffer, { type: 'buffer' });

  const sheetName = workbook.SheetNames[0];
  if (!sheetName) {
    return { rows: [], warnings: ['Arkusz nie zawiera żadnych zakładek.'], rawTextPreview: '' };
  }

  const sheet = workbook.Sheets[sheetName];
  const jsonRows = XLSX.utils.sheet_to_json(sheet, { defval: '' });
  if (!jsonRows.length) {
    return { rows: [], warnings: ['Arkusz jest pusty.'], rawTextPreview: '' };
  }

  const keys = Object.keys(jsonRows[0]);
  const aptKey = pickColumnKey(keys, [
    /\b(lokal|mieszkanie|adres|nr lokalu|apartment|unit|osiedle)\b/,
  ]) || keys[0];
  const areaKey = pickColumnKey(keys, [
    /\b(metraz|powierzchnia|area|m2|pow)\b/,
  ]) || keys[1];
  const costKey = pickColumnKey(keys, [
    /(koszt|rzeczywist|zuzycie|ogrzew|cost|rachunek|kwota)/,
  ]) || keys[2];
  const paidKey = pickColumnKey(keys, [
    /(zalicz|wplac|paid|advance)/,
  ]);

  const rows = [];
  jsonRows.forEach((row, idx) => {
    const apartment = String(row[aptKey] ?? '').trim();
    const area = parseNumber(row[areaKey]);
    const actualCost = parseNumber(row[costKey]);
    const paidAdvanceFromFile = paidKey ? parseNumber(row[paidKey]) : null;

    if (!apartment) return;
    if (area === null || area <= 0) {
      warnings.push(`Wiersz ${idx + 2} (${apartment}): pominięto — brak poprawnego metrażu.`);
      return;
    }
    if (actualCost === null || actualCost < 0) {
      warnings.push(`Wiersz ${idx + 2} (${apartment}): pominięto — brak poprawnego kosztu.`);
      return;
    }

    rows.push({
      apartment,
      area: round2(area),
      actualCost: round2(actualCost),
      paidAdvanceFromFile: paidAdvanceFromFile !== null ? round2(paidAdvanceFromFile) : null,
    });
  });

  return { rows, warnings, rawTextPreview: '' };
}

function parseFreeTextLines(text) {
  const warnings = [];
  const rows = [];
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  // Matches e.g. "Osiedle 1/1   64.7   5340.00" or "OSIEDLE 4/12  64.7  6115.00  5823.00"
  // Also handles "ul. Osiedle 4 m. 12 64,7 m2 6115,00 zł"
  const lineRegex =
    /(?:(?:ul\.?\s*)?(?:osiedle|os\.?|blok|lokal|mieszkanie)\s*[0-9]{1,2}\s*(?:\/|m\.?\s*)[0-9]{1,3}|[0-9]{1,2}\/[0-9]{1,3})/i;

  for (const line of lines) {
    // Fix common OCR confusions in numeric tokens after the address
    const match = line.match(lineRegex);
    if (!match) continue;

    const rawApt = match[0].replace(/\s+/g, ' ').trim();
    // Normalize casing nicely (e.g. OSIEDLE 1/1 -> Osiedle 1/1)
    const apartment = rawApt.replace(/osiedle/i, 'Osiedle');
    const rest = line.slice(match.index + match[0].length);

    // Extract numbers (with . or , decimal separator), ignoring stray "m2"
    const cleanedRest = rest
      .replace(/\bm\s*2\b/gi, ' ')
      .replace(/m²/gi, ' ')
      .replace(/pln|zł|zl/gi, ' ');

    const numMatches = cleanedRest.match(/\d+(?:[.,]\d{1,2})?/g) || [];
    const nums = numMatches
      .map((n) => parseNumber(n))
      .filter((n) => n !== null);

    if (nums.length < 2) {
      warnings.push(`Nie udało się w pełni odczytać kwot w linii: „${line}”.`);
      continue;
    }

    // First plausible area (20..200)
    const areaIdx = nums.findIndex((n) => n >= 20 && n <= 200);
    if (areaIdx === -1) {
      warnings.push(`Nie rozpoznano metrażu (20–200 m²) w linii: „${line}”.`);
      continue;
    }
    const area = round2(nums[areaIdx]);
    const remaining = nums.slice(areaIdx + 1);
    if (remaining.length === 0) {
      warnings.push(`Brak kwoty kosztu po metrażu w linii: „${line}”.`);
      continue;
    }

    const actualCost = round2(remaining[0]);
    const paidAdvanceFromFile = remaining.length >= 2 ? round2(remaining[1]) : null;

    rows.push({
      apartment,
      area,
      actualCost,
      paidAdvanceFromFile,
    });
  }

  return { rows, warnings };
}

async function parsePdfBuffer(buffer) {
  const data = await pdfParse(buffer);
  const text = data.text || '';
  const { rows, warnings } = parseFreeTextLines(text);
  if (!rows.length) {
    warnings.push(
      'Nie wykryto wierszy z lokalami w warstwie tekstowej PDF. Jeśli PDF jest skanem, zapisz go jako obraz PNG/JPG i wgraj do OCR.'
    );
  }
  return {
    rows,
    warnings,
    rawTextPreview: text.slice(0, 1200),
  };
}

async function parseImageBufferOcr(buffer) {
  ensureDataDir();
  const cachePath = path.join(DATA_DIR, 'tessdata');
  const result = await Tesseract.recognize(buffer, 'eng', {
    cachePath,
    logger: () => {},
  });
  const text = result?.data?.text || '';
  const confidence = result?.data?.confidence ?? null;
  const { rows, warnings } = parseFreeTextLines(text);
  if (confidence !== null && confidence < 70) {
    warnings.push(`Niższa pewność OCR (${Math.round(confidence)}%) — sprawdź odczytane kwoty przed zapisem.`);
  }
  if (!rows.length) {
    warnings.push('OCR nie wykrył wierszy z lokalami (oczekiwany format np. „Osiedle 1/1 64.7 5340.00”).');
  }
  return {
    rows,
    warnings,
    rawTextPreview: text.slice(0, 1200),
    ocrConfidence: confidence !== null ? Math.round(confidence) : null,
  };
}

export function calculateSettlementItems(rawRows, rate, costScope = 'heating') {
  const items = rawRows.map((row, index) => {
    const area = round2(row.area);
    const actualCost = round2(row.actualCost);

    const monthlyExploitation = round2(area * rate.exploitationFeePerSqm);
    const monthlyRenovation = round2(rate.renovationFundPerApt);
    const monthlyHeatingAdvance = round2(area * rate.heatingRatePerSqm);
    const monthlyTotal = round2(monthlyExploitation + monthlyRenovation + monthlyHeatingAdvance);

    const annualExploitation = round2(area * rate.exploitationFeePerSqm * 12);
    const annualRenovation = round2(rate.renovationFundPerApt * 12);
    const annualHeatingAdvance = round2(area * rate.heatingRatePerSqm * 12);
    const annualTotalAdvances = round2(annualExploitation + annualRenovation + annualHeatingAdvance);

    const hasCustomPaid =
      row.paidAdvanceFromFile !== null &&
      row.paidAdvanceFromFile !== undefined &&
      Number.isFinite(Number(row.paidAdvanceFromFile));

    const paidAdvance = hasCustomPaid
      ? round2(row.paidAdvanceFromFile)
      : costScope === 'total'
        ? annualTotalAdvances
        : annualHeatingAdvance;

    // Positive balance => nadpłata (zwrot dla mieszkańca)
    // Negative balance => niedopłata (dopłata od mieszkańca)
    const balance = round2(paidAdvance - actualCost);
    const status = balance > 0 ? 'nadplata' : balance < 0 ? 'niedoplata' : 'rozliczone';

    return {
      id: `row-${index + 1}`,
      apartment: String(row.apartment).trim(),
      area,
      isStandardArea: rate.standardAreas.some((std) => Math.abs(std - area) < 0.05),
      monthly: {
        exploitation: monthlyExploitation,
        renovation: monthlyRenovation,
        heatingAdvance: monthlyHeatingAdvance,
        total: monthlyTotal,
      },
      annual: {
        exploitation: annualExploitation,
        renovation: annualRenovation,
        heatingAdvance: annualHeatingAdvance,
        totalAdvances: annualTotalAdvances,
      },
      paidAdvance,
      paidAdvanceSource: hasCustomPaid ? 'file' : costScope === 'total' ? 'calculated_total' : 'calculated_heating',
      actualCost,
      balance,
      status,
    };
  });

  const summary = {
    apartmentCount: items.length,
    totalArea: round2(items.reduce((acc, i) => acc + i.area, 0)),
    totalAdvances: round2(items.reduce((acc, i) => acc + i.paidAdvance, 0)),
    totalActualCost: round2(items.reduce((acc, i) => acc + i.actualCost, 0)),
    totalOverpayment: round2(
      items.filter((i) => i.balance > 0).reduce((acc, i) => acc + i.balance, 0)
    ),
    totalUnderpayment: round2(
      items.filter((i) => i.balance < 0).reduce((acc, i) => acc + Math.abs(i.balance), 0)
    ),
    netBalance: round2(items.reduce((acc, i) => acc + i.balance, 0)),
    overpaymentCount: items.filter((i) => i.status === 'nadplata').length,
    underpaymentCount: items.filter((i) => i.status === 'niedoplata').length,
    settledCount: items.filter((i) => i.status === 'rozliczone').length,
  };

  return { items, summary };
}

export async function parseSettlementFile({ buffer, originalname, mimetype, rate, costScope = 'heating' }) {
  const ext = path.extname(originalname || '').toLowerCase();
  let parseMethod = 'unknown';
  let extracted;

  if (ext === '.xlsx' || ext === '.xls' || ext === '.csv') {
    parseMethod = ext === '.csv' ? 'csv' : 'excel';
    extracted = parseSpreadsheetBuffer(buffer, ext);
  } else if (ext === '.pdf' || mimetype === 'application/pdf') {
    parseMethod = 'pdf';
    extracted = await parsePdfBuffer(buffer);
  } else if (
    ext === '.png' ||
    ext === '.jpg' ||
    ext === '.jpeg' ||
    (mimetype && mimetype.startsWith('image/'))
  ) {
    parseMethod = 'ocr';
    extracted = await parseImageBufferOcr(buffer);
  } else {
    throw new Error(
      `Nieobsługiwany format pliku (${ext || mimetype || 'nieznany'}). Obsługiwane: .xlsx, .xls, .csv, .pdf, .png, .jpg, .jpeg.`
    );
  }

  const { items, summary } = calculateSettlementItems(extracted.rows, rate, costScope);

  return {
    year: rate.year,
    costScope,
    rate,
    parseMethod,
    fileName: originalname,
    warnings: extracted.warnings,
    ocrConfidence: extracted.ocrConfidence ?? null,
    rawTextPreview: extracted.rawTextPreview || undefined,
    items,
    summary,
  };
}
