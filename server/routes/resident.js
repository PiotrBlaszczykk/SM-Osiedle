import crypto from 'node:crypto';
import { Router } from 'express';
import { requireAuth, requireRole } from '../auth.js';
import { broadcastNotification } from '../notifications.js';
import {
  computeApartmentRecurringFees,
  getUserApartments,
  isValidEmail,
  loadStore,
  normalizeApartmentNumber,
  publicUser,
  sanitizeAllotments,
  sanitizeBasement,
  sanitizeDisplaySettings,
  sanitizeGarages,
  saveStore,
} from '../store.js';

const router = Router();

// Public non-PII list of all 72 apartment slots for dropdowns
router.get('/apartments-summary', (_req, res) => {
  const store = loadStore();
  const apartments = [...store.apartments]
    .sort((a, b) => (a.staircase !== b.staircase ? a.staircase - b.staircase : a.unit - b.unit))
    .map((a) => ({
      id: a.id,
      number: a.number,
      block: a.block,
      staircase: a.staircase,
      unit: a.unit,
      floorLabel: a.floorLabel,
      side: a.side,
      sizeCategory: a.sizeCategory,
    }));
  return res.json({ apartments });
});

// Public resident request for apartment activation code (verified manually by manager)
router.post('/request-access', (req, res) => {
  const { apartmentNumber, firstName, lastName, email, phone } = req.body || {};

  const normalizedApt = normalizeApartmentNumber(apartmentNumber);
  if (!normalizedApt) {
    return res.status(400).json({
      error: 'Podaj poprawny numer mieszkania w formacie klatka/lokal (np. 11/2).',
    });
  }

  const cleanFirstName = String(firstName || '').trim();
  const cleanLastName = String(lastName || '').trim();
  const cleanEmail = String(email || '').trim().toLowerCase();
  const cleanPhone = String(phone || '').trim();
  const phoneDigits = cleanPhone.replace(/\D/g, '');

  if (cleanFirstName.length < 2 || cleanLastName.length < 2) {
    return res.status(400).json({ error: 'Podaj swoje imię i nazwisko.' });
  }
  if (!isValidEmail(cleanEmail)) {
    return res.status(400).json({ error: 'Podaj poprawny adres e-mail.' });
  }
  if (phoneDigits.length < 7 || phoneDigits.length > 15) {
    return res.status(400).json({ error: 'Podaj poprawny numer telefonu (7–15 cyfr).' });
  }

  const store = loadStore();
  const apartment = store.apartments.find((a) => a.number === normalizedApt);
  if (!apartment) {
    return res.status(404).json({ error: `Nie znaleziono mieszkania ${normalizedApt}.` });
  }

  if (apartment.ownerUserId) {
    return res.status(409).json({
      error: `Mieszkanie ${apartment.number} ma już aktywne konto właściciela. Zaloguj się e-mailem lub skontaktuj z biurem spółdzielni.`,
    });
  }

  const existingUser = store.users.find(
    (u) => u.email && u.email.toLowerCase() === cleanEmail
  );
  if (existingUser && existingUser.role !== 'mieszkaniec') {
    return res.status(409).json({
      error: 'Ten adres e-mail jest już powiązany z kontem zarządcy.',
    });
  }

  const nowIso = new Date().toISOString();
  const existingReq = store.apartmentRequests.find(
    (r) =>
      r.apartmentId === apartment.id &&
      r.email.toLowerCase() === cleanEmail &&
      r.status === 'pending'
  );

  if (existingReq) {
    existingReq.firstName = cleanFirstName;
    existingReq.lastName = cleanLastName;
    existingReq.fullName = `${cleanFirstName} ${cleanLastName}`;
    existingReq.phone = cleanPhone;
    existingReq.updatedAt = nowIso;
    saveStore(store);

    return res.json({
      ok: true,
      message: `Prośba dla mieszkania ${apartment.number} została już zarejestrowana i oczekuje na weryfikację zarządcy.`,
    });
  }

  const requestEntry = {
    id: `areq-${crypto.randomUUID().slice(0, 8)}`,
    apartmentId: apartment.id,
    apartmentNumber: apartment.number,
    firstName: cleanFirstName,
    lastName: cleanLastName,
    fullName: `${cleanFirstName} ${cleanLastName}`,
    email: cleanEmail,
    phone: cleanPhone,
    status: 'pending',
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  store.apartmentRequests.unshift(requestEntry);

  const notification = {
    id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
    type: 'resident_request',
    title: `Prośba o dostęp do mieszkania ${apartment.number}`,
    message: `${requestEntry.fullName} (${cleanEmail}) prosi o kod aktywacyjny.`,
    apartmentId: apartment.id,
    read: false,
    isDemo: false,
    createdAt: nowIso,
  };

  store.notifications.unshift(notification);
  saveStore(store);

  const unreadCount = store.notifications.filter((n) => !n.read).length;
  broadcastNotification({ notification, unreadCount });

  return res.status(201).json({
    ok: true,
    message: `Prośba o kod rejestracyjny dla mieszkania ${apartment.number} została wysłana do zarządcy. Po weryfikacji otrzymasz 6-cyfrowy kod na adres ${cleanEmail}.`,
  });
});

// Authenticated Resident Panel endpoints
router.get('/me', requireAuth, requireRole('mieszkaniec'), (req, res) => {
  const store = loadStore();
  const user = store.users.find((u) => u.id === req.user.id);
  if (!user) {
    return res.status(404).json({ error: 'Nie znaleziono konta mieszkańca.' });
  }

  const ownedApartments = getUserApartments(store, user.id);
  if (ownedApartments.length === 0) {
    return res.status(404).json({ error: 'Nie znaleziono przypisanych profili mieszkań.' });
  }

  const rates = [...(store.rates || [])].sort((a, b) => b.year - a.year);

  const apartments = ownedApartments.map((apartment) => {
    const recurringFeesByYear = rates.map((rate) => {
      const fees = computeApartmentRecurringFees(apartment.area, rate);
      return {
        year: fees.year,
        area: fees.area,
        rates: fees.rates,
        monthly: fees.monthly,
        notes: fees.notes,
        updatedAt: fees.updatedAt,
      };
    });

    return {
      id: apartment.id,
      number: apartment.number,
      address: apartment.address,
      block: apartment.block,
      staircase: apartment.staircase,
      unit: apartment.unit,
      floor: apartment.floor,
      floorLabel: apartment.floorLabel,
      side: apartment.side,
      sizeCategory: apartment.sizeCategory,
      area: apartment.area,
      claimedAt: apartment.claimedAt,
      garages: sanitizeGarages(apartment.garages),
      basement: sanitizeBasement(apartment.basement),
      allotments: sanitizeAllotments(apartment.allotments),
      activeRecurringFees: recurringFeesByYear[0] || null,
      recurringFeesByYear,
    };
  });

  const activeYear = apartments[0]?.activeRecurringFees?.year || null;
  const totalMonthlyActive =
    Math.round(
      (apartments.reduce(
        (sum, apt) => sum + (apt.activeRecurringFees?.monthly?.total || 0),
        0
      ) +
        Number.EPSILON) *
        100
    ) / 100;

  return res.json({
    user: publicUser(user, store),
    apartments,
    apartment: apartments[0],
    // Wyłącznie opłaty powtarzające się (miesięczne)
    activeRecurringFees: apartments[0].activeRecurringFees,
    recurringFeesByYear: apartments[0].recurringFeesByYear,
    totalMonthlyFees: {
      year: activeYear,
      total: totalMonthlyActive,
      apartmentsCount: apartments.length,
    },
  });
});

router.patch('/profile', requireAuth, requireRole('mieszkaniec'), (req, res) => {
  const { firstName, lastName, phone, displaySettings } = req.body || {};
  const store = loadStore();
  const user = store.users.find((u) => u.id === req.user.id);
  if (!user) {
    return res.status(404).json({ error: 'Nie znaleziono konta mieszkańca.' });
  }

  if (firstName !== undefined) {
    const cleanFirst = String(firstName).trim();
    if (cleanFirst.length < 2 || cleanFirst.length > 60) {
      return res.status(400).json({ error: 'Imię musi mieć co najmniej 2 znaki.' });
    }
    user.firstName = cleanFirst;
  }

  if (lastName !== undefined) {
    const cleanLast = String(lastName).trim();
    if (cleanLast.length < 2 || cleanLast.length > 80) {
      return res.status(400).json({ error: 'Nazwisko musi mieć co najmniej 2 znaki.' });
    }
    user.lastName = cleanLast;
  }

  if (phone !== undefined) {
    const cleanPhone = String(phone).trim();
    const digits = cleanPhone.replace(/\D/g, '');
    if (digits.length < 7 || digits.length > 15) {
      return res.status(400).json({ error: 'Podaj poprawny numer telefonu (7–15 cyfr).' });
    }
    user.phone = cleanPhone;
  }

  if (displaySettings !== undefined) {
    user.displaySettings = sanitizeDisplaySettings(displaySettings);
  }

  user.fullName = `${user.firstName || ''} ${user.lastName || ''}`.trim() || user.fullName;
  saveStore(store);

  return res.json({
    ok: true,
    user: publicUser(user, store),
  });
});

export default router;
