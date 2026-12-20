import crypto from 'node:crypto';
import { Router } from 'express';
import multer from 'multer';
import { requireAuth, requireRole } from '../auth.js';
import {
  getUserApartments,
  loadStore,
  normalizeApartmentNumber,
  saveStore,
} from '../store.js';
import {
  buildMonthlySeries,
  computeApartmentWaterCosts,
  enrichWaterRate,
  formatMeterForAdmin,
  formatPeriodLabel,
  getEffectiveWaterRate,
  getSortedWaterRates,
  isSignificantReverse,
  mergeWaterImportIntoStore,
  parseHydroLinkCsv,
  round2,
  round3,
  sanitizeMeterForResident,
} from '../waterMeters.js';

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 15 * 1024 * 1024 },
});

function parseNonNegNumber(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const n = Number(String(raw).trim().replace(',', '.'));
  return Number.isFinite(n) && n >= 0 ? round2(n) : null;
}

function getAllMonthsRange(waterMeters) {
  const allPeriods = new Set();
  for (const m of waterMeters) {
    for (const p of Object.keys(m.monthlyReadings || {})) {
      allPeriods.add(p);
    }
  }
  const sorted = [...allPeriods].sort();
  return {
    allMonths: sorted,
    from: sorted[0] || null,
    to: sorted[sorted.length - 1] || null,
    latestYear: sorted.length > 0 ? Number.parseInt(sorted[sorted.length - 1].slice(0, 4), 10) : new Date().getFullYear(),
  };
}

function buildAlerts(waterMeters) {
  const lowBattery = [];
  const watchBattery = [];
  const fraud = [];
  const magnet = [];
  const reverseFlow = [];

  for (const m of waterMeters) {
    const base = {
      meterId: m.id,
      meterNumber: m.meterNumber,
      type: m.type,
      isMain: Boolean(m.isMain),
      apartmentCode: m.apartmentCode,
      addressLabel: m.addressLabel,
      voltage: m.voltage,
    };
    if (m.batteryLow) lowBattery.push(base);
    if (m.batteryWatch) watchBattery.push(base);
    if (m.fraud) fraud.push({ ...base, fraud: m.fraud, qmaxLeak: m.qmaxLeak || null });
    if (m.magnetFlag) magnet.push({ ...base, fraud: m.fraud || 'Magnes' });
    if (isSignificantReverse(m)) {
      reverseFlow.push({
        ...base,
        reverseFlag: Boolean(m.reverseFlag),
        reverseM3: Number(m.reverseM3 || 0),
        reverseMonths: m.reverseMonths || null,
      });
    }
  }

  return { lowBattery, watchBattery, fraud, magnet, reverseFlow };
}

// ============================================================================
// ADMIN WATER ROUTER (/api/admin/water)
// Mounted under requireAuth + requireRole('admin', 'zarzadca')
// ============================================================================
export const adminWaterRouter = Router();

adminWaterRouter.post('/import', upload.single('file'), (req, res, next) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'Nie przesłano pliku CSV (pole formularza „file”).' });
    }
    const parsed = parseHydroLinkCsv(req.file.buffer);
    if (parsed.rows.length === 0) {
      return res.status(400).json({
        error: 'Nie udało się odczytać żadnych wierszy wodomierzy z przesłanego pliku CSV.',
        warnings: parsed.warnings,
      });
    }

    const store = loadStore();
    const importRecord = mergeWaterImportIntoStore(store, parsed, {
      fileName: req.file.originalname,
      importedBy: req.user?.username || 'admin',
    });
    saveStore(store);

    const alerts = buildAlerts(store.waterMeters);
    const monthsInfo = getAllMonthsRange(store.waterMeters);
    const aptSet = new Set(
      store.waterMeters.filter((m) => !m.isMain && m.apartmentCode).map((m) => m.apartmentCode)
    );

    return res.status(201).json({
      ok: true,
      importRecord,
      summary: {
        totalMeters: store.waterMeters.length,
        apartmentsCount: aptSet.size,
        mainMeterFound: store.waterMeters.some((m) => m.isMain),
        lowBatteryCount: alerts.lowBattery.length,
        watchBatteryCount: alerts.watchBattery.length,
        fraudCount: alerts.fraud.length,
        magnetCount: alerts.magnet.length,
        reverseCount: alerts.reverseFlow.length,
        monthsRange: { from: monthsInfo.from, to: monthsInfo.to, count: monthsInfo.allMonths.length },
      },
    });
  } catch (err) {
    if (err && err.message && /CSV|BMeters|nagłówka/i.test(err.message)) {
      return res.status(400).json({ error: err.message });
    }
    return next(err);
  }
});

adminWaterRouter.get('/overview', (req, res) => {
  const store = loadStore();
  const waterMeters = store.waterMeters || [];
  const waterRates = getSortedWaterRates(store.waterRates);
  const waterAdvances = store.waterAdvances || {};
  const monthsInfo = getAllMonthsRange(waterMeters);
  const targetYear = req.query.year
    ? Number.parseInt(String(req.query.year), 10) || monthsInfo.latestYear
    : monthsInfo.latestYear;

  const mainRaw = waterMeters.find((m) => m.isMain) || null;
  const mainMeter = mainRaw ? formatMeterForAdmin(mainRaw) : null;
  const alerts = buildAlerts(waterMeters);

  // Group apartment meters
  const metersByApt = new Map();
  for (const m of waterMeters) {
    if (m.isMain || !m.apartmentCode) continue;
    if (!metersByApt.has(m.apartmentCode)) metersByApt.set(m.apartmentCode, {});
    const entry = metersByApt.get(m.apartmentCode);
    if (m.type === 'ZW') entry.ZW = m;
    else if (m.type === 'CW') entry.CW = m;
  }

  // Last completed month with consumption across meters
  const latestPeriod = monthsInfo.to;
  let apartmentsLastMonthM3 = 0;
  let apartmentsWithDataCount = 0;

  const apartments = (store.apartments || []).map((apt) => {
    const pair = metersByApt.get(apt.number) || {};
    const zw = pair.ZW || null;
    const cw = pair.CW || null;
    const hasData = Boolean(zw || cw);
    if (hasData) apartmentsWithDataCount += 1;

    const zwSeries = zw ? buildMonthlySeries(zw.monthlyReadings) : [];
    const cwSeries = cw ? buildMonthlySeries(cw.monthlyReadings) : [];
    const zwLast = latestPeriod ? zwSeries.find((s) => s.period === latestPeriod) : null;
    const cwLast = latestPeriod ? cwSeries.find((s) => s.period === latestPeriod) : null;
    const lastMonthM3 = round3((zwLast?.consumption || 0) + (cwLast?.consumption || 0));
    apartmentsLastMonthM3 = round3(apartmentsLastMonthM3 + lastMonthM3);

    const yearCosts = computeApartmentWaterCosts(zw, cw, waterRates, targetYear);
    const monthlyAdvance =
      waterAdvances[apt.number] !== undefined ? waterAdvances[apt.number] : null;

    const metersList = [zw, cw].filter(Boolean);
    const voltages = metersList.map((m) => m.voltage).filter((v) => v !== null);
    const minVoltage = voltages.length > 0 ? Math.min(...voltages) : null;

    return {
      apartmentId: apt.id,
      apartmentCode: apt.number,
      address: apt.address,
      block: apt.block,
      staircase: apt.staircase,
      unit: apt.unit,
      hasData,
      zwLatestReading: zw?.latestReading ?? null,
      cwLatestReading: cw?.latestReading ?? null,
      latestReadingAt: zw?.latestReadingAt || cw?.latestReadingAt || null,
      zwVoltage: zw?.voltage ?? null,
      cwVoltage: cw?.voltage ?? null,
      minVoltage,
      hasLowBattery: metersList.some((m) => m.batteryLow),
      hasWatchBattery: metersList.some((m) => m.batteryWatch),
      hasFraud: metersList.some((m) => Boolean(m.fraud)),
      hasMagnet: metersList.some((m) => Boolean(m.magnetFlag)),
      hasReverse: metersList.some((m) => isSignificantReverse(m)),
      fraudNotes: metersList.map((m) => m.fraud).filter(Boolean),
      reverseM3Total: round3(metersList.reduce((acc, m) => acc + Number(m.reverseM3 || 0), 0)),
      monthlyAdvance,
      year: targetYear,
      yearZwM3: yearCosts.zwM3,
      yearCwM3: yearCosts.cwM3,
      yearTotalM3: yearCosts.totalM3,
      yearTotalCost: yearCosts.totalCost,
      yearMonthsCount: yearCosts.monthsCount,
      lastMonthM3,
    };
  });

  const mainLastMonthItem =
    mainMeter && latestPeriod
      ? mainMeter.series.find((s) => s.period === latestPeriod) || null
      : null;
  const mainLastMonthM3 = mainLastMonthItem?.consumption ?? null;
  const lastMonthDiffM3 =
    mainLastMonthM3 !== null ? round3(mainLastMonthM3 - apartmentsLastMonthM3) : null;

  return res.json({
    mainMeter,
    imports: store.waterImports || [],
    alerts,
    rates: waterRates.map(enrichWaterRate),
    summary: {
      totalApartments: (store.apartments || []).length,
      apartmentsWithDataCount,
      totalMeters: waterMeters.length,
      latestPeriod,
      latestPeriodLabel: latestPeriod ? formatPeriodLabel(latestPeriod) : null,
      apartmentsLastMonthM3,
      mainLastMonthM3,
      lastMonthDiffM3,
      monthsRange: {
        from: monthsInfo.from,
        to: monthsInfo.to,
        fromLabel: monthsInfo.from ? formatPeriodLabel(monthsInfo.from) : null,
        toLabel: monthsInfo.to ? formatPeriodLabel(monthsInfo.to) : null,
        count: monthsInfo.allMonths.length,
        months: monthsInfo.allMonths,
      },
      year: targetYear,
    },
    apartments,
  });
});

function handleAdminApartmentDetail(req, res, rawCode) {
  const code = normalizeApartmentNumber(String(rawCode || '').replace('-', '/'));
  if (!code) {
    return res.status(400).json({ error: 'Nieprawidłowy numer lokalu (np. 10/2).' });
  }

  const store = loadStore();
  const apt = (store.apartments || []).find((a) => a.number === code);
  if (!apt) {
    return res.status(404).json({ error: `Nie znaleziono lokalu ${code}.` });
  }

  const waterMeters = (store.waterMeters || []).filter(
    (m) => !m.isMain && m.apartmentCode === code
  );
  const zwRaw = waterMeters.find((m) => m.type === 'ZW') || null;
  const cwRaw = waterMeters.find((m) => m.type === 'CW') || null;

  const waterRates = getSortedWaterRates(store.waterRates);
  const monthsInfo = getAllMonthsRange(waterMeters);
  const yearParam = req.query.year
    ? Number.parseInt(String(req.query.year), 10) || monthsInfo.latestYear
    : monthsInfo.latestYear;

  const costs = computeApartmentWaterCosts(zwRaw, cwRaw, waterRates, yearParam);
  const allTimeCosts = computeApartmentWaterCosts(zwRaw, cwRaw, waterRates, null);
  const monthlyAdvance =
    store.waterAdvances && store.waterAdvances[code] !== undefined
      ? store.waterAdvances[code]
      : null;

  const annualAdvance =
    monthlyAdvance !== null ? round2(monthlyAdvance * costs.monthsCount) : null;
  const balance = annualAdvance !== null ? round2(annualAdvance - costs.totalCost) : null;

  return res.json({
    apartment: {
      id: apt.id,
      apartmentCode: apt.number,
      address: apt.address,
      block: apt.block,
      area: apt.area,
    },
    meters: {
      ZW: zwRaw ? formatMeterForAdmin(zwRaw) : null,
      CW: cwRaw ? formatMeterForAdmin(cwRaw) : null,
    },
    monthlyAdvance,
    year: yearParam,
    costs: {
      ...costs,
      annualAdvance,
      balance,
      status:
        balance === null
          ? 'brak_zaliczki'
          : balance > 0
            ? 'nadplata'
            : balance < 0
              ? 'niedoplata'
              : 'rozliczone',
    },
    allMonthsBreakdown: allTimeCosts.monthlyBreakdown,
  });
}

adminWaterRouter.get('/apartments/:apartmentCode', (req, res) =>
  handleAdminApartmentDetail(req, res, req.params.apartmentCode)
);
adminWaterRouter.get('/apartments/:staircase/:unit', (req, res) =>
  handleAdminApartmentDetail(req, res, `${req.params.staircase}/${req.params.unit}`)
);

function handleSetAdvance(req, res, rawCode) {
  const code = normalizeApartmentNumber(String(rawCode || '').replace('-', '/'));
  if (!code) {
    return res.status(400).json({ error: 'Nieprawidłowy numer lokalu (np. 10/2).' });
  }
  const store = loadStore();
  const apt = (store.apartments || []).find((a) => a.number === code);
  if (!apt) {
    return res.status(404).json({ error: `Nie znaleziono lokalu ${code}.` });
  }

  const rawVal = req.body?.monthlyAdvance;
  let value = null;
  if (rawVal !== null && rawVal !== undefined && rawVal !== '') {
    value = parseNonNegNumber(rawVal);
    if (value === null) {
      return res.status(400).json({ error: 'Zaliczka miesięczna musi być liczbą >= 0 lub null.' });
    }
  }

  if (!store.waterAdvances || typeof store.waterAdvances !== 'object') {
    store.waterAdvances = {};
  }
  if (value === null) {
    delete store.waterAdvances[code];
  } else {
    store.waterAdvances[code] = value;
  }
  saveStore(store);

  return res.json({ ok: true, apartmentCode: code, monthlyAdvance: value });
}

adminWaterRouter.put('/apartments/:apartmentCode/advance', (req, res) =>
  handleSetAdvance(req, res, req.params.apartmentCode)
);
adminWaterRouter.put('/apartments/:staircase/:unit/advance', (req, res) =>
  handleSetAdvance(req, res, `${req.params.staircase}/${req.params.unit}`)
);

// Water Rates CRUD
adminWaterRouter.get('/rates', (_req, res) => {
  const store = loadStore();
  const rates = getSortedWaterRates(store.waterRates).map(enrichWaterRate);
  return res.json({ rates });
});

adminWaterRouter.post('/rates', (req, res) => {
  const {
    effectiveFrom,
    coldWaterPricePerM3,
    sewagePricePerM3,
    hotWaterHeatingPricePerM3,
    note = '',
  } = req.body || {};
  const cleanFrom = String(effectiveFrom || '').trim();
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(cleanFrom)) {
    return res.status(400).json({ error: 'Podaj miesiąc obowiązywania w formacie RRRR-MM (np. 2026-04).' });
  }
  const cold = parseNonNegNumber(coldWaterPricePerM3);
  const sewage = sewagePricePerM3 === undefined ? 0 : parseNonNegNumber(sewagePricePerM3);
  const heat = parseNonNegNumber(hotWaterHeatingPricePerM3);
  if (cold === null || sewage === null || heat === null) {
    return res.status(400).json({
      error: 'Podaj poprawne nieujemne ceny zimnej wody, ścieków i podgrzania CW.',
    });
  }

  const store = loadStore();
  if (!Array.isArray(store.waterRates)) store.waterRates = [];
  if (store.waterRates.some((r) => r.effectiveFrom === cleanFrom)) {
    return res.status(409).json({
      error: `Stawka od miesiąca ${cleanFrom} już istnieje. Edytuj istniejący wpis.`,
    });
  }

  const rate = {
    id: `wrate-${crypto.randomUUID().slice(0, 8)}`,
    effectiveFrom: cleanFrom,
    coldWaterPricePerM3: cold,
    sewagePricePerM3: sewage,
    hotWaterHeatingPricePerM3: heat,
    note: String(note || '').trim(),
    updatedAt: new Date().toISOString(),
  };

  store.waterRates.push(rate);
  store.waterRates.sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  saveStore(store);

  return res.status(201).json({
    rate: enrichWaterRate(rate),
  });
});

adminWaterRouter.put('/rates/:id', (req, res) => {
  const { id } = req.params;
  const store = loadStore();
  const rate = (store.waterRates || []).find((r) => r.id === id);
  if (!rate) {
    return res.status(404).json({ error: 'Nie znaleziono wpisu stawki wody.' });
  }

  const {
    effectiveFrom,
    coldWaterPricePerM3,
    sewagePricePerM3,
    hotWaterHeatingPricePerM3,
    note,
  } = req.body || {};
  if (effectiveFrom !== undefined) {
    const cleanFrom = String(effectiveFrom).trim();
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(cleanFrom)) {
      return res.status(400).json({ error: 'Podaj miesiąc obowiązywania w formacie RRRR-MM.' });
    }
    if (store.waterRates.some((r) => r.id !== id && r.effectiveFrom === cleanFrom)) {
      return res.status(409).json({ error: `Stawka od miesiąca ${cleanFrom} już istnieje.` });
    }
    rate.effectiveFrom = cleanFrom;
  }
  if (coldWaterPricePerM3 !== undefined) {
    const cold = parseNonNegNumber(coldWaterPricePerM3);
    if (cold === null) return res.status(400).json({ error: 'Nieprawidłowa cena zimnej wody.' });
    rate.coldWaterPricePerM3 = cold;
  }
  if (sewagePricePerM3 !== undefined) {
    const sewage = parseNonNegNumber(sewagePricePerM3);
    if (sewage === null) return res.status(400).json({ error: 'Nieprawidłowa stawka za ścieki.' });
    rate.sewagePricePerM3 = sewage;
  } else if (typeof rate.sewagePricePerM3 !== 'number' || !Number.isFinite(rate.sewagePricePerM3)) {
    rate.sewagePricePerM3 = 0;
  }
  if (hotWaterHeatingPricePerM3 !== undefined) {
    const heat = parseNonNegNumber(hotWaterHeatingPricePerM3);
    if (heat === null) return res.status(400).json({ error: 'Nieprawidłowa cena podgrzania CW.' });
    rate.hotWaterHeatingPricePerM3 = heat;
  }
  if (note !== undefined) {
    rate.note = String(note).trim();
  }
  rate.updatedAt = new Date().toISOString();
  store.waterRates.sort((a, b) => a.effectiveFrom.localeCompare(b.effectiveFrom));
  saveStore(store);

  return res.json({
    rate: enrichWaterRate(rate),
  });
});

adminWaterRouter.delete('/rates/:id', (req, res) => {
  const { id } = req.params;
  const store = loadStore();
  const idx = (store.waterRates || []).findIndex((r) => r.id === id);
  if (idx === -1) {
    return res.status(404).json({ error: 'Nie znaleziono wpisu stawki wody.' });
  }
  if (store.waterRates.length <= 1) {
    return res.status(400).json({ error: 'Musi pozostać co najmniej jedna obowiązująca stawka wody.' });
  }
  store.waterRates.splice(idx, 1);
  saveStore(store);
  return res.json({ ok: true, deletedId: id });
});

// Annual water settlement for all apartments with data
adminWaterRouter.get('/settlement', (req, res) => {
  const store = loadStore();
  const waterMeters = store.waterMeters || [];
  const waterRates = getSortedWaterRates(store.waterRates);
  const waterAdvances = store.waterAdvances || {};
  const monthsInfo = getAllMonthsRange(waterMeters);
  const year = req.query.year
    ? Number.parseInt(String(req.query.year), 10) || monthsInfo.latestYear
    : monthsInfo.latestYear;

  const metersByApt = new Map();
  for (const m of waterMeters) {
    if (m.isMain || !m.apartmentCode) continue;
    if (!metersByApt.has(m.apartmentCode)) metersByApt.set(m.apartmentCode, {});
    const entry = metersByApt.get(m.apartmentCode);
    if (m.type === 'ZW') entry.ZW = m;
    else if (m.type === 'CW') entry.CW = m;
  }

  const items = [];
  for (const apt of store.apartments || []) {
    const pair = metersByApt.get(apt.number);
    if (!pair || (!pair.ZW && !pair.CW)) continue;

    const costs = computeApartmentWaterCosts(pair.ZW, pair.CW, waterRates, year);
    const monthlyAdvance =
      waterAdvances[apt.number] !== undefined ? waterAdvances[apt.number] : null;
    const annualAdvance =
      monthlyAdvance !== null ? round2(monthlyAdvance * costs.monthsCount) : null;
    const balance = annualAdvance !== null ? round2(annualAdvance - costs.totalCost) : null;
    const status =
      balance === null
        ? 'brak_zaliczki'
        : balance > 0
          ? 'nadplata'
          : balance < 0
            ? 'niedoplata'
            : 'rozliczone';

    items.push({
      apartmentCode: apt.number,
      address: apt.address,
      block: apt.block,
      monthsCount: costs.monthsCount,
      zwM3: costs.zwM3,
      cwM3: costs.cwM3,
      totalM3: costs.totalM3,
      coldCost: costs.coldCost,
      coldSewageCost: costs.coldSewageCost,
      hotBaseCost: costs.hotBaseCost,
      hotSewageCost: costs.hotSewageCost,
      sewageCost: costs.sewageCost,
      hotHeatingCost: costs.hotHeatingCost,
      coldWaterTotalCost: costs.coldWaterTotalCost,
      hotWaterTotalCost: costs.hotWaterTotalCost,
      totalCost: costs.totalCost,
      monthlyAdvance,
      annualAdvance,
      balance,
      status,
    });
  }

  const summary = {
    year,
    apartmentsCount: items.length,
    totalZwM3: round3(items.reduce((a, i) => a + i.zwM3, 0)),
    totalCwM3: round3(items.reduce((a, i) => a + i.cwM3, 0)),
    totalSewageCost: round2(items.reduce((a, i) => a + i.sewageCost, 0)),
    totalCost: round2(items.reduce((a, i) => a + i.totalCost, 0)),
    withAdvanceCount: items.filter((i) => i.monthlyAdvance !== null).length,
    totalAdvances: round2(items.reduce((a, i) => a + (i.annualAdvance || 0), 0)),
    totalOverpayment: round2(
      items.filter((i) => i.balance !== null && i.balance > 0).reduce((a, i) => a + i.balance, 0)
    ),
    totalUnderpayment: round2(
      items
        .filter((i) => i.balance !== null && i.balance < 0)
        .reduce((a, i) => a + Math.abs(i.balance), 0)
    ),
    netBalance: round2(items.reduce((a, i) => a + (i.balance || 0), 0)),
  };

  return res.json({
    year,
    rates: waterRates.map(enrichWaterRate),
    summary,
    items,
  });
});

// ============================================================================
// RESIDENT WATER ROUTER (/api/resident/water)
// STRICT ISOLATION: ZERO fraud / magnet / reverse / qmax / alarms fields!
// ============================================================================
export const residentWaterRouter = Router();
residentWaterRouter.use(requireAuth, requireRole('mieszkaniec'));

residentWaterRouter.get('/', (req, res) => {
  const store = loadStore();
  const owned = getUserApartments(store, req.user.id);
  const waterMeters = store.waterMeters || [];
  const waterRates = getSortedWaterRates(store.waterRates);
  const waterAdvances = store.waterAdvances || {};

  const monthsInfo = getAllMonthsRange(waterMeters);
  const currentPeriod = monthsInfo.to || `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
  const activeRate = getEffectiveWaterRate(waterRates, currentPeriod);
  const targetYear = monthsInfo.latestYear;

  const apartments = owned.map((apt) => {
    const zwRaw = waterMeters.find((m) => !m.isMain && m.apartmentCode === apt.number && m.type === 'ZW') || null;
    const cwRaw = waterMeters.find((m) => !m.isMain && m.apartmentCode === apt.number && m.type === 'CW') || null;

    const meters = [zwRaw, cwRaw].filter(Boolean).map(sanitizeMeterForResident);
    const yearCosts = computeApartmentWaterCosts(zwRaw, cwRaw, waterRates, targetYear);
    const monthlyAdvance =
      waterAdvances[apt.number] !== undefined ? waterAdvances[apt.number] : null;
    const annualAdvance =
      monthlyAdvance !== null ? round2(monthlyAdvance * yearCosts.monthsCount) : null;
    const estimatedBalance =
      annualAdvance !== null ? round2(annualAdvance - yearCosts.totalCost) : null;

    return {
      apartmentCode: apt.number,
      address: apt.address,
      meters,
      monthlyAdvance,
      year: targetYear,
      yearSummary: {
        monthsCount: yearCosts.monthsCount,
        zwM3: yearCosts.zwM3,
        cwM3: yearCosts.cwM3,
        totalM3: yearCosts.totalM3,
        coldCost: yearCosts.coldCost,
        coldSewageCost: yearCosts.coldSewageCost,
        hotBaseCost: yearCosts.hotBaseCost,
        hotSewageCost: yearCosts.hotSewageCost,
        sewageCost: yearCosts.sewageCost,
        hotHeatingCost: yearCosts.hotHeatingCost,
        coldWaterTotalCost: yearCosts.coldWaterTotalCost,
        hotWaterTotalCost: yearCosts.hotWaterTotalCost,
        totalCost: yearCosts.totalCost,
        annualAdvance,
        estimatedBalance,
      },
    };
  });

  return res.json({
    waterRates: {
      effectiveFrom: activeRate.effectiveFrom,
      coldWaterPricePerM3: activeRate.coldWaterPricePerM3,
      sewagePricePerM3: activeRate.sewagePricePerM3,
      hotWaterHeatingPricePerM3: activeRate.hotWaterHeatingPricePerM3,
      coldWaterTotalPricePerM3: activeRate.coldWaterTotalPricePerM3,
      hotWaterTotalPricePerM3: activeRate.hotWaterTotalPricePerM3,
    },
    apartments,
  });
});
