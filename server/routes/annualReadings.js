import crypto from 'node:crypto';
import { Router } from 'express';
import { requireAuth, requireRole } from '../auth.js';
import { broadcastNotification } from '../notifications.js';
import {
  getUserApartments,
  loadStore,
  normalizeApartmentNumber,
  saveStore,
} from '../store.js';
import {
  computeAnnualWindow,
  computeBannerType,
  getRequiredMetersForApartment,
  parseSimulatedDate,
} from '../annualReadings.js';

function parseMeterValue(raw) {
  if (typeof raw === 'number') {
    return Number.isFinite(raw) && raw >= 0 ? Math.round(raw * 1000) / 1000 : null;
  }
  if (raw === null || raw === undefined) return null;
  const cleaned = String(raw).trim().replace(/\s+/g, '').replace(',', '.');
  if (!cleaned) return null;
  const num = Number(cleaned);
  return Number.isFinite(num) && num >= 0 ? Math.round(num * 1000) / 1000 : null;
}

function resolveReadingsInput(rawReadings) {
  const map = new Map();
  if (Array.isArray(rawReadings)) {
    for (const item of rawReadings) {
      if (item && typeof item.key === 'string') {
        map.set(item.key, item.value);
      }
    }
  } else if (rawReadings && typeof rawReadings === 'object') {
    for (const [k, v] of Object.entries(rawReadings)) {
      map.set(k, v);
    }
  }
  return map;
}

// 1. Shared window endpoint: GET /api/annual-readings/window (resident OR manager)
export const annualWindowRouter = Router();
annualWindowRouter.use(requireAuth);

annualWindowRouter.get('/window', (_req, res) => {
  const store = loadStore();
  const windowInfo = computeAnnualWindow(store.settings?.simulatedDate);
  return res.json(windowInfo);
});

// 2. Resident endpoints: /api/resident/annual-readings
export const residentAnnualRouter = Router();
residentAnnualRouter.use(requireAuth, requireRole('mieszkaniec'));

residentAnnualRouter.get('/', (req, res) => {
  const store = loadStore();
  const windowInfo = computeAnnualWindow(store.settings?.simulatedDate);
  const owned = getUserApartments(store, req.user.id);

  const apartments = owned.map((apt) => {
    const requiredMeters = getRequiredMetersForApartment(apt);
    const allSubs = store.annualMeterSubmissions
      .filter((s) => s.apartmentNumber === apt.number)
      .sort((a, b) => b.year - a.year || new Date(b.submittedAt).getTime() - new Date(a.submittedAt).getTime());

    const submission = allSubs.find((s) => s.year === windowInfo.settlementYear) || null;
    const history = allSubs.filter((s) => s.year !== windowInfo.settlementYear);
    const bannerType = computeBannerType(windowInfo, requiredMeters.length, Boolean(submission));
    const needsSubmission = windowInfo.phase === 'open' && requiredMeters.length > 0 && !submission;

    return {
      apartmentId: apt.id,
      apartmentCode: apt.number,
      address: apt.address,
      requiredMeters,
      submission,
      history,
      needsSubmission,
      bannerType,
    };
  });

  let overallBannerType = 'none';
  if (apartments.some((a) => a.bannerType === 'green')) {
    overallBannerType = 'green';
  } else if (apartments.some((a) => a.bannerType === 'orange')) {
    overallBannerType = 'orange';
  }

  return res.json({
    window: windowInfo,
    bannerType: overallBannerType,
    apartments,
  });
});

function handleResidentSubmit(req, res, rawCode) {
  const normalizedCode = normalizeApartmentNumber(String(rawCode || '').replace('-', '/'));
  if (!normalizedCode) {
    return res.status(400).json({ error: 'Nieprawidłowy numer mieszkania.' });
  }

  const store = loadStore();
  const owned = getUserApartments(store, req.user.id);
  const apt = owned.find((a) => a.number === normalizedCode);
  if (!apt) {
    return res.status(403).json({
      error: `Mieszkanie ${normalizedCode} nie jest przypisane do Twojego konta.`,
    });
  }

  const windowInfo = computeAnnualWindow(store.settings?.simulatedDate);
  if (windowInfo.phase !== 'open') {
    const msg =
      windowInfo.phase === 'upcoming'
        ? `Okno podawania stanów liczników za rok ${windowInfo.settlementYear} otworzy się 31 grudnia ${windowInfo.settlementYear}.`
        : 'Okno podawania rocznych stanów liczników jest obecnie zamknięte (czynne od 31 grudnia do 6 stycznia).';
    return res.status(400).json({ error: msg, code: 'WINDOW_CLOSED', window: windowInfo });
  }

  const requiredMeters = getRequiredMetersForApartment(apt);
  if (requiredMeters.length === 0) {
    return res.status(400).json({
      error: `Mieszkanie ${apt.number} nie ma przypisanych liczników wymagających rocznego odczytu.`,
    });
  }

  const existing = store.annualMeterSubmissions.find(
    (s) => s.apartmentNumber === apt.number && s.year === windowInfo.settlementYear
  );
  if (existing) {
    return res.status(409).json({
      error: `Stany liczników dla mieszkania ${apt.number} za rok ${windowInfo.settlementYear} zostały już przesłane.`,
      code: 'ALREADY_SUBMITTED',
      submission: existing,
    });
  }

  const { readings: rawReadings, confirmed } = req.body || {};
  if (confirmed !== true) {
    return res.status(400).json({
      error: 'Wymagane jest potwierdzenie poprawności podanych stanów liczników (confirmed: true).',
    });
  }

  const inputMap = resolveReadingsInput(rawReadings);
  const normalizedReadings = [];
  for (const meter of requiredMeters) {
    const val = parseMeterValue(inputMap.get(meter.key));
    if (val === null) {
      return res.status(400).json({
        error: `Podaj poprawną nieujemną wartość dla licznika: ${meter.label}.`,
        field: meter.key,
      });
    }
    normalizedReadings.push({
      ...meter,
      value: val,
    });
  }

  const nowIso = new Date().toISOString();
  const submission = {
    id: `amr-${crypto.randomUUID().slice(0, 8)}`,
    year: windowInfo.settlementYear,
    apartmentId: apt.id,
    apartmentNumber: apt.number,
    userId: req.user.id,
    residentName: req.user.fullName,
    submittedAt: nowIso,
    confirmedByResident: true,
    readings: normalizedReadings,
  };

  store.annualMeterSubmissions.unshift(submission);

  const meterWord =
    normalizedReadings.length === 1
      ? 'licznik'
      : normalizedReadings.length >= 2 && normalizedReadings.length <= 4
        ? 'liczniki'
        : 'liczników';

  const notification = {
    id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
    type: 'annual_reading',
    title: `Stany liczników za rok ${windowInfo.settlementYear}`,
    message: `Mieszkanie ${apt.number} przesłało stany liczników za rok ${windowInfo.settlementYear} (${normalizedReadings.length} ${meterWord}).`,
    apartmentNumber: apt.number,
    submissionId: submission.id,
    read: false,
    isDemo: false,
    createdAt: nowIso,
  };

  store.notifications.unshift(notification);
  saveStore(store);

  const unreadCount = store.notifications.filter((n) => !n.read).length;
  broadcastNotification({ notification, submission, unreadCount });

  return res.status(201).json({
    ok: true,
    submission,
    bannerType: 'none',
  });
}

// Supports both /api/resident/annual-readings/10%2F2 (or 10-2) AND /api/resident/annual-readings/10/2
residentAnnualRouter.post('/:apartmentCode', (req, res) =>
  handleResidentSubmit(req, res, req.params.apartmentCode)
);
residentAnnualRouter.post('/:staircase/:unit', (req, res) =>
  handleResidentSubmit(req, res, `${req.params.staircase}/${req.params.unit}`)
);

// 3. Admin endpoints: /api/admin/annual-readings (mounted under requireAuth + requireRole('admin','zarzadca'))
export const adminAnnualRouter = Router();

adminAnnualRouter.get('/', (req, res) => {
  const store = loadStore();
  const windowInfo = computeAnnualWindow(store.settings?.simulatedDate);
  const yearParam = req.query.year ? Number.parseInt(String(req.query.year), 10) : windowInfo.settlementYear;
  const year = Number.isInteger(yearParam) && yearParam >= 2000 && yearParam <= 2100
    ? yearParam
    : windowInfo.settlementYear;

  const onlyWithMeters = req.query.onlyWithMeters === 'true' || req.query.onlyWithMeters === '1';

  const usersById = new Map(store.users.map((u) => [u.id, u]));
  const subsByApt = new Map();
  for (const sub of store.annualMeterSubmissions) {
    if (sub.year === year && !subsByApt.has(sub.apartmentNumber)) {
      subsByApt.set(sub.apartmentNumber, sub);
    }
  }

  let totalWithMeters = 0;
  let submittedCount = 0;
  let pendingCount = 0;

  let apartments = store.apartments.map((apt) => {
    const requiredMeters = getRequiredMetersForApartment(apt);
    const submission = subsByApt.get(apt.number) || null;
    const hasMeters = requiredMeters.length > 0;

    let status = 'no_meters';
    if (hasMeters) {
      totalWithMeters += 1;
      if (submission) {
        status = 'submitted';
        submittedCount += 1;
      } else {
        status = 'pending';
        pendingCount += 1;
      }
    } else if (submission) {
      status = 'submitted';
    }

    const ownerUser = apt.ownerUserId ? usersById.get(apt.ownerUserId) : null;

    return {
      apartmentId: apt.id,
      apartmentCode: apt.number,
      address: apt.address,
      block: apt.block,
      staircase: apt.staircase,
      unit: apt.unit,
      area: apt.area,
      owner: ownerUser
        ? {
            id: ownerUser.id,
            fullName: ownerUser.fullName,
            email: ownerUser.email || null,
            phone: ownerUser.phone || '',
          }
        : null,
      requiredMeters,
      submission,
      status,
    };
  });

  if (onlyWithMeters) {
    apartments = apartments.filter((a) => a.requiredMeters.length > 0 || a.submission);
  }

  return res.json({
    window: windowInfo,
    year,
    summary: {
      totalApartments: store.apartments.length,
      totalWithMeters,
      submittedCount,
      pendingCount,
    },
    apartments,
  });
});

adminAnnualRouter.put('/simulated-date', (req, res) => {
  const raw = req.body?.simulatedDate;
  const parsed = parseSimulatedDate(raw);
  if (parsed === undefined) {
    return res.status(400).json({
      error: 'Nieprawidłowy format daty (użyj ISO 8601, np. "2027-01-02T12:00:00+01:00", lub null).',
    });
  }

  const store = loadStore();
  store.settings = { ...(store.settings || {}), simulatedDate: parsed };
  saveStore(store);

  const windowInfo = computeAnnualWindow(store.settings.simulatedDate);
  return res.json({ ok: true, window: windowInfo });
});

adminAnnualRouter.delete('/:submissionId', (req, res) => {
  const { submissionId } = req.params;
  const store = loadStore();
  const idx = store.annualMeterSubmissions.findIndex((s) => s.id === submissionId);
  if (idx === -1) {
    return res.status(404).json({ error: 'Nie znaleziono zgłoszenia stanów liczników.' });
  }
  const [removed] = store.annualMeterSubmissions.splice(idx, 1);
  saveStore(store);
  return res.json({
    ok: true,
    deletedId: submissionId,
    apartmentCode: removed.apartmentNumber,
    year: removed.year,
  });
});
