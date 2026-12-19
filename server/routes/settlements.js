import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import * as XLSX from 'xlsx';
import { loadStore, saveStore } from '../store.js';
import { SAMPLE_SETTLEMENT_ROWS } from '../settlements/sampleData.js';
import { generateSampleScanPng } from '../settlements/samplePng.js';
import { calculateSettlementItems, parseSettlementFile } from '../settlements/parser.js';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

function getRateForYear(store, yearParam) {
  const parsedYear = Number.parseInt(String(yearParam || ''), 10);
  if (Number.isInteger(parsedYear)) {
    const found = store.rates.find((r) => r.year === parsedYear);
    if (found) return found;
  }
  return null;
}

router.post('/parse', upload.single('file'), async (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Nie przesłano pliku (pole formularza „file”).' });
    }

    const store = loadStore();
    const yearRaw = req.body?.year || req.query?.year || '2025';
    const rate = getRateForYear(store, yearRaw);
    if (!rate) {
      return res.status(400).json({
        error: `Brak zdefiniowanych stawek dla roku ${yearRaw}. Dodaj stawki w zakładce Stawki roczne.`,
      });
    }

    const costScope = req.body?.costScope === 'total' ? 'total' : 'heating';

    const result = await parseSettlementFile({
      buffer: req.file.buffer,
      originalname: req.file.originalname,
      mimetype: req.file.mimetype,
      rate,
      costScope,
    });

    return res.json(result);
  } catch (err) {
    if (err && err.message && err.message.startsWith('Nieobsługiwany format')) {
      return res.status(400).json({ error: err.message });
    }
    return next(err);
  }
});

router.get('/', (_req, res) => {
  const store = loadStore();
  const settlements = [...store.settlements].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
  return res.json({ settlements });
});

router.post('/', (req, res) => {
  const {
    title,
    year,
    costScope = 'heating',
    parseMethod = 'manual',
    fileName = '',
    notes = '',
    items: rawItems,
  } = req.body || {};

  if (!Array.isArray(rawItems) || rawItems.length === 0) {
    return res.status(400).json({ error: 'Rozliczenie musi zawierać co najmniej jeden lokal.' });
  }

  const store = loadStore();
  const rate = getRateForYear(store, year);
  if (!rate) {
    return res.status(400).json({ error: `Brak stawek dla roku ${year}.` });
  }

  const normalizedRows = rawItems.map((item) => ({
    apartment: String(item.apartment || '').trim(),
    area: Number(item.area),
    actualCost: Number(item.actualCost),
    paidAdvanceFromFile:
      item.paidAdvanceSource === 'file' && Number.isFinite(Number(item.paidAdvance))
        ? Number(item.paidAdvance)
        : item.paidAdvanceFromFile ?? null,
  }));

  if (normalizedRows.some((r) => !r.apartment || !Number.isFinite(r.area) || r.area <= 0 || !Number.isFinite(r.actualCost))) {
    return res.status(400).json({ error: 'Każdy lokal musi mieć poprawną nazwę, metraż (> 0) i koszt.' });
  }

  const { items, summary } = calculateSettlementItems(
    normalizedRows,
    rate,
    costScope === 'total' ? 'total' : 'heating'
  );

  const settlement = {
    id: `stl-${crypto.randomUUID().slice(0, 8)}`,
    title: String(title || `Rozliczenie roczne ${rate.year}`).trim(),
    year: rate.year,
    costScope: costScope === 'total' ? 'total' : 'heating',
    parseMethod: String(parseMethod || 'manual'),
    fileName: String(fileName || ''),
    notes: String(notes || '').trim(),
    rateSnapshot: { ...rate },
    items,
    summary,
    createdBy: req.user?.username || 'admin',
    createdAt: new Date().toISOString(),
  };

  store.settlements.unshift(settlement);
  saveStore(store);

  return res.status(201).json({ settlement });
});

router.delete('/:id', (req, res) => {
  const { id } = req.params;
  const store = loadStore();
  const idx = store.settlements.findIndex((s) => s.id === id);
  if (idx === -1) {
    return res.status(404).json({ error: 'Nie znaleziono zapisanego rozliczenia.' });
  }
  store.settlements.splice(idx, 1);
  saveStore(store);
  return res.json({ ok: true, deletedId: id });
});

router.get('/sample/:type', async (req, res, next) => {
  try {
  const type = String(req.params.type || '').toLowerCase();
  const year = Number.parseInt(String(req.query.year || '2025'), 10) || 2025;

  if (type === 'csv') {
    const header = 'Lokal,Metraz_m2,Koszt_ogrzewania_PLN';
    const lines = SAMPLE_SETTLEMENT_ROWS.map(
      (r) => `${r.apartment},${r.area.toFixed(1)},${r.actualCost.toFixed(2)}`
    );
    const csv = `${header}\n${lines.join('\n')}\n`;
    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="rozliczenie-przyklad-${year}.csv"`);
    return res.send(csv);
  }

  if (type === 'xlsx') {
    const sheetData = SAMPLE_SETTLEMENT_ROWS.map((r) => ({
      Lokal: r.apartment,
      'Metraż (m²)': r.area,
      'Koszt ogrzewania (zł)': r.actualCost,
    }));
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.json_to_sheet(sheetData);
    ws['!cols'] = [{ wch: 18 }, { wch: 14 }, { wch: 22 }];
    XLSX.utils.book_append_sheet(wb, ws, `Rozliczenie_${year}`);
    const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
    res.setHeader(
      'Content-Type',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader('Content-Disposition', `attachment; filename="rozliczenie-przyklad-${year}.xlsx"`);
    return res.send(buffer);
  }

  if (type === 'png') {
    const buffer = await generateSampleScanPng(year);
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Content-Disposition', `attachment; filename="rozliczenie-skan-${year}.png"`);
    return res.send(buffer);
  }

  return res.status(400).json({
    error: 'Nieobsługiwany typ próbki. Dozwolone: xlsx, csv, png.',
  });
  } catch (err) {
    return next(err);
  }
});

export default router;
