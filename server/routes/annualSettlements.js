import { Router } from 'express';
import multer from 'multer';
import { requireAuth, requireRole } from '../auth.js';
import { getUserApartments, loadStore, normalizeApartmentNumber, saveStore } from '../store.js';
import {
  buildDownloadFilename,
  decryptAnnualSettlementRecord,
  deleteAnnualSettlementFile,
  parseAnnualSettlementPdf,
  readDecryptedSettlementPdf,
  saveEncryptedAnnualSettlement,
} from '../annualSettlements.js';

const MAX_FILES = 75;
const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024; // 10 MB

const pdfUpload = multer({
  storage: multer.memoryStorage(),
  limits: {
    fileSize: MAX_FILE_SIZE_BYTES,
    files: MAX_FILES,
  },
  fileFilter: (_req, file, cb) => {
    const mime = String(file.mimetype || '').toLowerCase();
    const name = String(file.originalname || '').toLowerCase();
    if (mime === 'application/pdf' || mime === 'application/octet-stream' || name.endsWith('.pdf')) {
      return cb(null, true);
    }
    const err = new Error('Dozwolone są wyłącznie pliki PDF (.pdf).');
    err.code = 'INVALID_FILE_TYPE';
    return cb(err);
  },
});

function handlePdfUploadMiddleware(req, res, next) {
  const uploader = pdfUpload.fields([
    { name: 'files', maxCount: MAX_FILES },
    { name: 'file', maxCount: MAX_FILES },
  ]);
  uploader(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'Plik przekracza maksymalny rozmiar 10 MB.' });
    }
    if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({
        error: `Możesz przesłać maksymalnie ${MAX_FILES} plików PDF naraz (pola „files” lub „file”).`,
      });
    }
    if (err.code === 'INVALID_FILE_TYPE') {
      return res.status(400).json({ error: err.message });
    }
    return next(err);
  });
}

function collectUploadedFiles(req) {
  const list = [];
  if (req.files && typeof req.files === 'object') {
    if (Array.isArray(req.files.files)) list.push(...req.files.files);
    if (Array.isArray(req.files.file)) list.push(...req.files.file);
  } else if (req.file) {
    list.push(req.file);
  }
  return list;
}

function decodeOriginalFilename(name) {
  if (!name) return 'rozliczenie.pdf';
  // Multer decodes multipart headers as latin1; recover UTF-8 when Polish characters appear garbled
  try {
    const recovered = Buffer.from(name, 'latin1').toString('utf8');
    if (/[ąćęłńóśźżĄĆĘŁŃÓŚŹŻ]/.test(recovered) && !recovered.includes('\uFFFD')) {
      return recovered;
    }
  } catch {
    // Fallback to raw name
  }
  return name;
}

function parseBoolFlag(val) {
  if (typeof val === 'boolean') return val;
  const s = String(val ?? '').trim().toLowerCase();
  return s === 'true' || s === '1' || s === 'yes' || s === 'tak';
}

function parseYearParam(raw) {
  if (raw === undefined || raw === null || String(raw).trim() === '') return null;
  const n = Number.parseInt(String(raw).trim(), 10);
  if (!Number.isInteger(n) || n < 2000 || n > 2100) return NaN;
  return n;
}

function compareApartments(aCode, bCode) {
  const [as = 0, au = 0] = String(aCode || '').split('/').map((n) => Number.parseInt(n, 10) || 0);
  const [bs = 0, bu = 0] = String(bCode || '').split('/').map((n) => Number.parseInt(n, 10) || 0);
  return as !== bs ? as - bs : au - bu;
}

function sortRecordsDesc(records) {
  return [...records].sort((a, b) => {
    if (b.year !== a.year) return b.year - a.year;
    return compareApartments(a.apartmentCode, b.apartmentCode);
  });
}

function computeYearsAndCoverage(store, requestedYear = null) {
  const list = Array.isArray(store.annualSettlements) ? store.annualSettlements : [];
  const totalApartments = Array.isArray(store.apartments) ? store.apartments.length : 72;
  const byYear = new Map();
  for (const r of list) {
    if (!Number.isInteger(r.year)) continue;
    if (!byYear.has(r.year)) byYear.set(r.year, new Set());
    byYear.get(r.year).add(r.apartmentCode);
  }
  const years = [...byYear.keys()].sort((a, b) => b - a);
  const coverageByYear = years.map((y) => ({
    year: y,
    uploadedCount: byYear.get(y).size,
    totalApartments,
  }));
  const activeYear = requestedYear ?? years[0] ?? null;
  const coverage = {
    year: activeYear,
    uploadedCount: activeYear && byYear.has(activeYear) ? byYear.get(activeYear).size : 0,
    totalApartments,
  };
  return { years, coverage, coverageByYear };
}

function formatAdminRecord(rawRecord, aptByNumber) {
  const decrypted = decryptAnnualSettlementRecord(rawRecord);
  const apt = aptByNumber.get(rawRecord.apartmentCode) || null;
  return {
    ...decrypted,
    pdfUrl: `/api/admin/annual-settlements/record/${encodeURIComponent(rawRecord.id)}/pdf`,
    apartment: apt
      ? {
          id: apt.id,
          number: apt.number,
          address: apt.address,
          block: apt.block,
          staircase: apt.staircase,
          unit: apt.unit,
          area: apt.area,
          hasResidentAccount: Boolean(apt.ownerUserId),
        }
      : null,
  };
}

function formatResidentRecord(rawRecord) {
  const decrypted = decryptAnnualSettlementRecord(rawRecord);
  return {
    id: decrypted.id,
    apartmentCode: decrypted.apartmentCode,
    year: decrypted.year,
    asOfDate: decrypted.asOfDate,
    uploadedAt: decrypted.uploadedAt,
    pdfSizeBytes: decrypted.pdfSizeBytes,
    ownerName: decrypted.ownerName,
    cooperative: decrypted.cooperative,
    fixedRent: decrypted.fixedRent,
    waterAndSewage: decrypted.waterAndSewage,
    otherCharges: decrypted.otherCharges,
    summary: decrypted.summary,
    nextYearEstimate: decrypted.nextYearEstimate ?? null,
    notes: decrypted.notes ?? null,
    warnings: decrypted.warnings,
    data: decrypted.data,
    pdfUrl: `/api/resident/annual-settlements/${encodeURIComponent(rawRecord.id)}/pdf`,
  };
}

function sendDecryptedPdfResponse(res, record) {
  const pdfBuf = readDecryptedSettlementPdf(record);
  const filename = buildDownloadFilename(record);
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Length', String(pdfBuf.length));
  return res.send(pdfBuf);
}

// =========================================================================
// 1. Admin / Manager Router: /api/admin/annual-settlements
//    (Mounted behind requireAuth + requireRole('admin', 'zarzadca'))
// =========================================================================
export const adminAnnualSettlementsRouter = Router();

adminAnnualSettlementsRouter.post('/preview', handlePdfUploadMiddleware, async (req, res) => {
  const files = collectUploadedFiles(req);
  if (files.length === 0) {
    return res.status(400).json({
      error: 'Nie przesłano żadnego pliku PDF (pole formularza „files” lub „file”).',
    });
  }

  const yearOverride = parseYearParam(req.body?.yearOverride ?? req.query?.yearOverride);
  if (Number.isNaN(yearOverride)) {
    return res.status(400).json({ error: 'Nieprawidłowy parametr yearOverride (oczekiwany rok 2000-2100).' });
  }

  const store = loadStore();
  const existingApartments = new Set((store.apartments || []).map((a) => a.number));
  const existingRecords = store.annualSettlements || [];

  const items = [];
  for (const file of files) {
    const filename = decodeOriginalFilename(file.originalname);
    try {
      const parsed = await parseAnnualSettlementPdf(file.buffer, {
        originalFilename: filename,
        yearOverride,
      });
      const apartmentExists = Boolean(parsed.apartmentCode && existingApartments.has(parsed.apartmentCode));
      const existingRec =
        parsed.apartmentCode && Number.isInteger(parsed.year)
          ? existingRecords.find(
              (r) => r.apartmentCode === parsed.apartmentCode && r.year === parsed.year
            ) || null
          : null;

      const warnings = [...parsed.warnings];
      if (parsed.apartmentCode && !apartmentExists) {
        warnings.push(`Lokal ${parsed.apartmentCode} nie istnieje na liście 72 lokali spółdzielni.`);
      }

      items.push({
        filename,
        sizeBytes: file.size ?? file.buffer.length,
        pageCount: parsed.pageCount,
        valid: parsed.valid && apartmentExists,
        error: null,
        apartmentCode: parsed.apartmentCode,
        year: parsed.year,
        asOfDate: parsed.asOfDate,
        ownerName: parsed.ownerName,
        cooperative: parsed.cooperative,
        data: parsed.data,
        summary: parsed.summary,
        warnings,
        apartmentExists,
        alreadyExists: Boolean(existingRec),
        existingRecordId: existingRec ? existingRec.id : null,
      });
    } catch (err) {
      items.push({
        filename,
        sizeBytes: file.size ?? file.buffer?.length ?? 0,
        pageCount: null,
        valid: false,
        error: err?.message || 'Nie udało się odczytać pliku PDF.',
        apartmentCode: null,
        year: null,
        asOfDate: null,
        ownerName: null,
        cooperative: null,
        data: null,
        summary: null,
        warnings: [err?.message || 'Błąd odczytu PDF.'],
        apartmentExists: false,
        alreadyExists: false,
        existingRecordId: null,
      });
    }
  }

  const validCount = items.filter((i) => i.valid).length;
  const existingCount = items.filter((i) => i.alreadyExists).length;

  return res.json({
    totalFiles: items.length,
    validCount,
    invalidCount: items.length - validCount,
    existingCount,
    items,
  });
});

adminAnnualSettlementsRouter.post('/upload', handlePdfUploadMiddleware, async (req, res) => {
  const files = collectUploadedFiles(req);
  if (files.length === 0) {
    return res.status(400).json({
      error: 'Nie przesłano żadnego pliku PDF (pole formularza „files” lub „file”).',
    });
  }

  const yearOverride = parseYearParam(req.body?.yearOverride ?? req.query?.yearOverride);
  if (Number.isNaN(yearOverride)) {
    return res.status(400).json({ error: 'Nieprawidłowy parametr yearOverride (oczekiwany rok 2000-2100).' });
  }
  const overwrite = parseBoolFlag(req.body?.overwrite ?? req.query?.overwrite);

  const store = loadStore();
  if (!Array.isArray(store.annualSettlements)) {
    store.annualSettlements = [];
  }
  const aptByNumber = new Map((store.apartments || []).map((a) => [a.number, a]));
  const uploadedBy = req.user?.username || req.user?.email || 'admin';

  const results = [];
  let createdCount = 0;
  let updatedCount = 0;
  let existingCount = 0;
  let errorCount = 0;
  let dirty = false;

  for (const file of files) {
    const filename = decodeOriginalFilename(file.originalname);
    try {
      const parsed = await parseAnnualSettlementPdf(file.buffer, {
        originalFilename: filename,
        yearOverride,
      });

      if (!parsed.valid) {
        errorCount += 1;
        results.push({
          filename,
          status: 'error',
          apartmentCode: parsed.apartmentCode,
          year: parsed.year,
          ownerName: parsed.ownerName,
          warnings: parsed.warnings,
          error:
            parsed.warnings[0] ||
            'Nie udało się odczytać wszystkich wymaganych pól z rozliczenia PDF.',
        });
        continue;
      }

      if (!aptByNumber.has(parsed.apartmentCode)) {
        errorCount += 1;
        results.push({
          filename,
          status: 'error',
          apartmentCode: parsed.apartmentCode,
          year: parsed.year,
          ownerName: parsed.ownerName,
          warnings: parsed.warnings,
          error: `Lokal ${parsed.apartmentCode} nie znajduje się w bazie 72 lokali spółdzielni.`,
        });
        continue;
      }

      const saved = saveEncryptedAnnualSettlement(store, {
        parsed,
        pdfBuffer: file.buffer,
        uploadedBy,
        overwrite,
      });

      if (saved.status === 'exists') {
        existingCount += 1;
        results.push({
          filename,
          status: 'exists',
          existingId: saved.existingId,
          apartmentCode: parsed.apartmentCode,
          year: parsed.year,
          ownerName: parsed.ownerName,
          warnings: parsed.warnings,
          error: `Rozliczenie dla lokalu ${parsed.apartmentCode} za rok ${parsed.year} już istnieje. Użyj overwrite=true, aby zastąpić.`,
        });
        continue;
      }

      dirty = true;
      if (saved.status === 'created') createdCount += 1;
      if (saved.status === 'updated') updatedCount += 1;

      results.push({
        filename,
        status: saved.status,
        id: saved.record.id,
        apartmentCode: saved.record.apartmentCode,
        year: saved.record.year,
        ownerName: parsed.ownerName,
        warnings: parsed.warnings,
        record: formatAdminRecord(saved.record, aptByNumber),
      });
    } catch (err) {
      errorCount += 1;
      results.push({
        filename,
        status: 'error',
        apartmentCode: null,
        year: null,
        error: err?.message || 'Błąd przetwarzania pliku PDF.',
      });
    }
  }

  if (dirty) {
    saveStore(store);
  }

  const { years, coverage, coverageByYear } = computeYearsAndCoverage(store);

  // Single-file convenience error codes (409 on duplicate, 400 on invalid PDF)
  if (files.length === 1 && results.length === 1) {
    const single = results[0];
    if (single.status === 'exists') {
      return res.status(409).json({
        error: single.error,
        code: 'ALREADY_EXISTS',
        existingId: single.existingId,
        apartmentCode: single.apartmentCode,
        year: single.year,
        createdCount,
        updatedCount,
        existingCount,
        errorCount,
        results,
        years,
        coverage,
        coverageByYear,
      });
    }
    if (single.status === 'error') {
      return res.status(400).json({
        error: single.error,
        code: 'PARSE_ERROR',
        warnings: single.warnings || [],
        createdCount,
        updatedCount,
        existingCount,
        errorCount,
        results,
        years,
        coverage,
        coverageByYear,
      });
    }
    return res.status(single.status === 'created' ? 201 : 200).json({
      ok: true,
      status: single.status,
      record: single.record,
      createdCount,
      updatedCount,
      existingCount,
      errorCount,
      results,
      years,
      coverage,
      coverageByYear,
    });
  }

  return res.status(createdCount > 0 ? 201 : 200).json({
    ok: errorCount === 0,
    totalFiles: files.length,
    createdCount,
    updatedCount,
    existingCount,
    errorCount,
    results,
    years,
    coverage,
    coverageByYear,
  });
});

adminAnnualSettlementsRouter.get('/', (req, res) => {
  const yearFilter = parseYearParam(req.query?.year);
  if (Number.isNaN(yearFilter)) {
    return res.status(400).json({ error: 'Nieprawidłowy parametr year.' });
  }

  let aptFilter = null;
  if (req.query?.apartmentCode && String(req.query.apartmentCode).trim() !== '') {
    aptFilter = normalizeApartmentNumber(req.query.apartmentCode);
    if (!aptFilter) {
      return res.status(400).json({ error: 'Nieprawidłowy numer lokalu (format np. 10/2).' });
    }
  }

  const search = String(req.query?.search || '').trim().toLowerCase();

  const store = loadStore();
  const aptByNumber = new Map((store.apartments || []).map((a) => [a.number, a]));
  const rawList = Array.isArray(store.annualSettlements) ? store.annualSettlements : [];

  const filteredRaw = rawList.filter((r) => {
    if (yearFilter !== null && r.year !== yearFilter) return false;
    if (aptFilter !== null && r.apartmentCode !== aptFilter) return false;
    return true;
  });

  let records = sortRecordsDesc(filteredRaw).map((r) => formatAdminRecord(r, aptByNumber));

  if (search) {
    records = records.filter((rec) => {
      const hay = [
        rec.apartmentCode,
        rec.ownerName,
        String(rec.year),
        rec.apartment?.address,
        rec.apartment?.block ? `blok ${rec.apartment.block}` : '',
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(search);
    });
  }

  const { years, coverage, coverageByYear } = computeYearsAndCoverage(store, yearFilter);

  return res.json({
    years,
    coverage,
    coverageByYear,
    totalRecords: records.length,
    records,
  });
});

function handleAdminApartmentHistory(req, res, rawCode) {
  const aptCode = normalizeApartmentNumber(rawCode);
  if (!aptCode) {
    return res.status(400).json({ error: 'Nieprawidłowy numer lokalu (format np. 10/2).' });
  }

  const store = loadStore();
  const aptByNumber = new Map((store.apartments || []).map((a) => [a.number, a]));
  const apt = aptByNumber.get(aptCode);
  if (!apt) {
    return res.status(404).json({ error: `Nie znaleziono lokalu ${aptCode}.` });
  }

  const rawList = (store.annualSettlements || []).filter((r) => r.apartmentCode === aptCode);
  const records = sortRecordsDesc(rawList).map((r) => formatAdminRecord(r, aptByNumber));
  const years = records.map((r) => r.year);

  return res.json({
    apartment: {
      id: apt.id,
      number: apt.number,
      address: apt.address,
      block: apt.block,
      staircase: apt.staircase,
      unit: apt.unit,
      area: apt.area,
      hasResidentAccount: Boolean(apt.ownerUserId),
    },
    years,
    records,
  });
}

adminAnnualSettlementsRouter.get('/apartment', (req, res) => {
  return handleAdminApartmentHistory(req, res, req.query?.apartmentCode);
});

adminAnnualSettlementsRouter.get('/apartment/:staircase/:unit', (req, res) => {
  return handleAdminApartmentHistory(req, res, `${req.params.staircase}/${req.params.unit}`);
});

adminAnnualSettlementsRouter.get('/record/:id/pdf', (req, res) => {
  const store = loadStore();
  const record = (store.annualSettlements || []).find((r) => r.id === req.params.id);
  if (!record) {
    return res.status(404).json({ error: 'Nie znaleziono rozliczenia rocznego.' });
  }
  try {
    return sendDecryptedPdfResponse(res, record);
  } catch (err) {
    if (err.code === 'PDF_NOT_FOUND') {
      return res.status(404).json({ error: 'Plik PDF rozliczenia nie istnieje na serwerze.' });
    }
    console.error('[ANNUAL SETTLEMENTS PDF ERROR]', err);
    return res.status(500).json({ error: 'Nie udało się odszyfrować pliku PDF.' });
  }
});

adminAnnualSettlementsRouter.delete('/record/:id', (req, res) => {
  const store = loadStore();
  if (!Array.isArray(store.annualSettlements)) {
    return res.status(404).json({ error: 'Nie znaleziono rozliczenia rocznego.' });
  }
  const idx = store.annualSettlements.findIndex((r) => r.id === req.params.id);
  if (idx === -1) {
    return res.status(404).json({ error: 'Nie znaleziono rozliczenia rocznego.' });
  }
  const [removed] = store.annualSettlements.splice(idx, 1);
  deleteAnnualSettlementFile(removed);
  saveStore(store);

  return res.json({
    ok: true,
    deletedId: removed.id,
    apartmentCode: removed.apartmentCode,
    year: removed.year,
  });
});

// =========================================================================
// 2. Resident Router: /api/resident/annual-settlements
//    Strict isolation: only apartments assigned to the logged-in resident!
// =========================================================================
export const residentAnnualSettlementsRouter = Router();
residentAnnualSettlementsRouter.use(requireAuth, requireRole('mieszkaniec'));

residentAnnualSettlementsRouter.get('/', (req, res) => {
  const yearFilter = parseYearParam(req.query?.year);
  if (Number.isNaN(yearFilter)) {
    return res.status(400).json({ error: 'Nieprawidłowy parametr year.' });
  }

  const store = loadStore();
  const ownedApartments = getUserApartments(store, req.user.id);
  const ownedCodes = new Set(ownedApartments.map((a) => a.number));

  let aptFilter = null;
  if (req.query?.apartmentCode && String(req.query.apartmentCode).trim() !== '') {
    aptFilter = normalizeApartmentNumber(req.query.apartmentCode);
    if (!aptFilter) {
      return res.status(400).json({ error: 'Nieprawidłowy numer lokalu (format np. 10/2).' });
    }
    if (!ownedCodes.has(aptFilter)) {
      return res.status(403).json({
        error: 'Brak dostępu do rozliczeń tego lokalu.',
        code: 'FORBIDDEN',
      });
    }
  }

  const allOwnedRecords = (store.annualSettlements || []).filter((r) =>
    ownedCodes.has(r.apartmentCode)
  );
  const years = [...new Set(allOwnedRecords.map((r) => r.year))].sort((a, b) => b - a);

  const filtered = allOwnedRecords.filter((r) => {
    if (aptFilter !== null && r.apartmentCode !== aptFilter) return false;
    if (yearFilter !== null && r.year !== yearFilter) return false;
    return true;
  });

  const records = sortRecordsDesc(filtered).map(formatResidentRecord);

  return res.json({
    apartments: ownedApartments.map((a) => ({
      id: a.id,
      number: a.number,
      address: a.address,
      block: a.block,
      staircase: a.staircase,
      unit: a.unit,
      area: a.area,
    })),
    years,
    records,
  });
});

residentAnnualSettlementsRouter.get('/:id/pdf', (req, res) => {
  const store = loadStore();
  const record = (store.annualSettlements || []).find((r) => r.id === req.params.id);
  if (!record) {
    return res.status(404).json({ error: 'Nie znaleziono rozliczenia rocznego.' });
  }

  const ownedApartments = getUserApartments(store, req.user.id);
  const ownedCodes = new Set(ownedApartments.map((a) => a.number));
  if (!ownedCodes.has(record.apartmentCode)) {
    return res.status(403).json({
      error: 'Brak dostępu do rozliczenia innego lokalu.',
      code: 'FORBIDDEN',
    });
  }

  try {
    return sendDecryptedPdfResponse(res, record);
  } catch (err) {
    if (err.code === 'PDF_NOT_FOUND') {
      return res.status(404).json({ error: 'Plik PDF rozliczenia nie istnieje na serwerze.' });
    }
    console.error('[RESIDENT ANNUAL SETTLEMENT PDF ERROR]', err);
    return res.status(500).json({ error: 'Nie udało się odszyfrować pliku PDF.' });
  }
});
