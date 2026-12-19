import { Router } from 'express';
import { STANDARD_AREAS, loadStore, saveStore } from '../store.js';

const router = Router();

function parsePositiveNumber(val) {
  const n = Number(String(val ?? '').replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : null;
}

function normalizeAreas(input) {
  if (!Array.isArray(input) || input.length === 0) return [...STANDARD_AREAS];
  const parsed = input
    .map((v) => Number(String(v).replace(',', '.')))
    .filter((n) => Number.isFinite(n) && n > 10 && n < 500)
    .map((n) => Math.round(n * 100) / 100);
  return parsed.length > 0 ? [...new Set(parsed)].sort((a, b) => a - b) : [...STANDARD_AREAS];
}

router.get('/', (_req, res) => {
  const store = loadStore();
  const rates = [...store.rates].sort((a, b) => a.year - b.year);
  return res.json({ rates, standardAreas: [...STANDARD_AREAS] });
});

router.post('/', (req, res) => {
  const {
    year,
    exploitationFeePerSqm,
    renovationFundPerApt,
    heatingRatePerSqm,
    standardAreas,
    notes = '',
  } = req.body || {};

  const parsedYear = Number.parseInt(String(year), 10);
  if (!Number.isInteger(parsedYear) || parsedYear < 2000 || parsedYear > 2100) {
    return res.status(400).json({ error: 'Podaj poprawny rok (2000–2100).' });
  }

  const expl = parsePositiveNumber(exploitationFeePerSqm);
  const reno = parsePositiveNumber(renovationFundPerApt);
  const heat = parsePositiveNumber(heatingRatePerSqm);
  if (expl === null || reno === null || heat === null) {
    return res.status(400).json({
      error: 'Wszystkie stawki (eksploatacja, fundusz remontowy, ogrzewanie) muszą być liczbami >= 0.',
    });
  }

  const store = loadStore();
  if (store.rates.some((r) => r.year === parsedYear)) {
    return res.status(409).json({
      error: `Stawki dla roku ${parsedYear} już istnieją. Użyj PUT /api/admin/rates/${parsedYear}, aby je zaktualizować.`,
    });
  }

  const rate = {
    year: parsedYear,
    exploitationFeePerSqm: expl,
    renovationFundPerApt: reno,
    heatingRatePerSqm: heat,
    standardAreas: normalizeAreas(standardAreas),
    notes: String(notes || '').trim(),
    updatedAt: new Date().toISOString(),
  };

  store.rates.push(rate);
  store.rates.sort((a, b) => a.year - b.year);
  saveStore(store);

  return res.status(201).json({ rate });
});

router.put('/:year', (req, res) => {
  const parsedYear = Number.parseInt(String(req.params.year), 10);
  if (!Number.isInteger(parsedYear) || parsedYear < 2000 || parsedYear > 2100) {
    return res.status(400).json({ error: 'Podaj poprawny rok (2000–2100).' });
  }

  const {
    exploitationFeePerSqm,
    renovationFundPerApt,
    heatingRatePerSqm,
    standardAreas,
    notes,
  } = req.body || {};

  const expl = parsePositiveNumber(exploitationFeePerSqm);
  const reno = parsePositiveNumber(renovationFundPerApt);
  const heat = parsePositiveNumber(heatingRatePerSqm);
  if (expl === null || reno === null || heat === null) {
    return res.status(400).json({
      error: 'Wszystkie stawki (eksploatacja, fundusz remontowy, ogrzewanie) muszą być liczbami >= 0.',
    });
  }

  const store = loadStore();
  let existing = store.rates.find((r) => r.year === parsedYear);
  if (existing) {
    existing.exploitationFeePerSqm = expl;
    existing.renovationFundPerApt = reno;
    existing.heatingRatePerSqm = heat;
    if (standardAreas !== undefined) {
      existing.standardAreas = normalizeAreas(standardAreas);
    }
    if (notes !== undefined) {
      existing.notes = String(notes).trim();
    }
    existing.updatedAt = new Date().toISOString();
  } else {
    existing = {
      year: parsedYear,
      exploitationFeePerSqm: expl,
      renovationFundPerApt: reno,
      heatingRatePerSqm: heat,
      standardAreas: normalizeAreas(standardAreas),
      notes: String(notes || '').trim(),
      updatedAt: new Date().toISOString(),
    };
    store.rates.push(existing);
    store.rates.sort((a, b) => a.year - b.year);
  }

  saveStore(store);
  return res.json({ rate: existing });
});

export default router;
