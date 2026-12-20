import crypto from 'node:crypto';
import { Router } from 'express';
import { sendMail } from '../mailer.js';
import {
  GARAGE_MAX,
  GARAGE_MIN,
  MAX_CODE_ATTEMPTS,
  computeApartmentRecurringFees,
  computeTicketDisplayPreview,
  generateSixDigitCode,
  hashVerificationCode,
  isValidEmail,
  loadStore,
  publicUser,
  sanitizeAllotmentInput,
  sanitizeAllotments,
  sanitizeBasement,
  sanitizeGarages,
  saveStore,
  syncUserApartmentRefs,
  getUserApartments,
} from '../store.js';

const router = Router();
const RESIDENT_INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 dni

function getActiveRate(store) {
  const rates = [...(store.rates || [])].sort((a, b) => b.year - a.year);
  return rates[0] || null;
}

function publicAptInvitation(inv) {
  if (!inv) return null;
  return {
    id: inv.id,
    apartmentId: inv.apartmentId,
    apartmentNumber: inv.apartmentNumber,
    email: inv.email,
    status: inv.status,
    invitedBy: inv.invitedBy,
    expiresAt: inv.expiresAt,
    acceptedAt: inv.acceptedAt || null,
    createdAt: inv.createdAt,
    updatedAt: inv.updatedAt,
  };
}

function refreshExpiredInvitations(store) {
  const now = Date.now();
  let changed = false;
  for (const inv of store.apartmentInvitations || []) {
    if (inv.status === 'pending' && now > new Date(inv.expiresAt).getTime()) {
      inv.status = 'expired';
      inv.updatedAt = new Date(now).toISOString();
      changed = true;
    }
  }
  if (changed) saveStore(store);
}

function buildAssignedGaragesMap(store) {
  const map = {};
  for (const apt of store.apartments || []) {
    for (const g of sanitizeGarages(apt.garages)) {
      map[String(g.number)] = {
        number: g.number,
        apartmentId: apt.id,
        apartmentNumber: apt.number,
        hasElectricityMeter: Boolean(g.hasElectricityMeter),
      };
    }
  }
  return map;
}

function buildResidentAccountsList(store) {
  return (store.users || [])
    .filter((u) => u.role === 'mieszkaniec')
    .map((u) => publicUser(u, store))
    .sort((a, b) => String(a.fullName || '').localeCompare(String(b.fullName || ''), 'pl'));
}

function enrichApartment(apt, store, activeRate) {
  const owner = apt.ownerUserId
    ? store.users.find((u) => u.id === apt.ownerUserId && u.role === 'mieszkaniec')
    : null;

  const activeInvitation =
    [...(store.apartmentInvitations || [])]
      .reverse()
      .find((inv) => inv.apartmentId === apt.id && inv.status === 'pending') || null;

  const pendingRequests = (store.apartmentRequests || [])
    .filter((r) => r.apartmentId === apt.id && r.status === 'pending')
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  const status = owner ? 'claimed' : activeInvitation ? 'invited' : 'unassigned';
  const recurringFees = activeRate ? computeApartmentRecurringFees(apt.area, activeRate) : null;

  const ownerInfo = owner
    ? {
        ...publicUser(owner, store),
        ticketDisplayPreview: computeTicketDisplayPreview(owner, apt.number),
      }
    : null;

  return {
    id: apt.id,
    number: apt.number,
    address: apt.address,
    block: apt.block,
    staircase: apt.staircase,
    unit: apt.unit,
    floor: apt.floor,
    floorLabel: apt.floorLabel,
    side: apt.side,
    sizeCategory: apt.sizeCategory,
    area: apt.area,
    garages: sanitizeGarages(apt.garages),
    basement: sanitizeBasement(apt.basement),
    allotments: sanitizeAllotments(apt.allotments),
    notes: apt.notes || '',
    status,
    claimedAt: apt.claimedAt || null,
    owner: ownerInfo,
    activeInvitation: publicAptInvitation(activeInvitation),
    pendingRequests,
    recurringFees,
    createdAt: apt.createdAt,
    updatedAt: apt.updatedAt,
  };
}

async function sendResidentRegistrationMail({ apartment, email, code, existingResident = null }) {
  const sideDesc =
    apartment.side === 'lewa'
      ? 'lewa strona od klatki — mieszkanie większe'
      : 'prawa strona od klatki — mieszkanie mniejsze';

  const existingNote = existingResident
    ? [
        `Twój adres e-mail ma już aktywne konto mieszkańca (${existingResident.fullName}).`,
        `Po wpisaniu kodu na stronie /mieszkaniec potwierdź swoim obecnym hasłem, aby dopisać lokal ${apartment.number} do tego samego konta.`,
      ]
    : [
        `1. Wejdź na podstronę Panelu Mieszkańca (/mieszkaniec) i kliknij „Mam kod rejestracyjny do mieszkania”.`,
        `2. Wpisz numer mieszkania (${apartment.number}), ten adres e-mail oraz kod ${code}.`,
        `3. Uzupełnij swoje dane kontaktowe, wybierz widoczność przy zgłoszeniach i ustaw własne hasło.`,
      ];

  await sendMail({
    to: email,
    type: 'resident_registration',
    code,
    subject: `SM „OSIEDLE” — Kod rejestracyjny do mieszkania ${apartment.number}`,
    text: [
      'Dzień dobry,',
      '',
      'Zarządca Spółdzielni Mieszkaniowej „OSIEDLE” w Lasowicach Wielkich wygenerował dla Ciebie dostęp do Panelu Mieszkańca dla lokalu:',
      `• Mieszkanie: ${apartment.address} (Blok ${apartment.block}, Klatka ${apartment.staircase}, ${apartment.floorLabel})`,
      `• Układ i metraż: ${sideDesc} (${apartment.area} m²)`,
      '',
      `Twój jednorazowy 6-cyfrowy kod aktywacyjny: ${code}`,
      '',
      'Jak aktywować dostęp (kod ważny 7 dni):',
      ...existingNote,
      '',
      'Każde mieszkanie może mieć przypisane jedno konto właściciela (jedna osoba może posiadać wiele mieszkań na jednym koncie).',
    ].join('\n'),
  });
}

router.get('/', (_req, res) => {
  const store = loadStore();
  refreshExpiredInvitations(store);
  const activeRate = getActiveRate(store);

  const sorted = [...store.apartments].sort((a, b) =>
    a.staircase !== b.staircase ? a.staircase - b.staircase : a.unit - b.unit
  );
  const apartments = sorted.map((apt) => enrichApartment(apt, store, activeRate));

  const counts = {
    total: apartments.length,
    claimed: apartments.filter((a) => a.status === 'claimed').length,
    invited: apartments.filter((a) => a.status === 'invited').length,
    unassigned: apartments.filter((a) => a.status === 'unassigned').length,
    pendingRequests: apartments.reduce((acc, a) => acc + a.pendingRequests.length, 0),
    garagesAssigned: apartments.reduce((acc, a) => acc + a.garages.length, 0),
    basementsCount: apartments.filter((a) => a.basement?.hasBasement).length,
    allotmentsCount: apartments.reduce((acc, a) => acc + a.allotments.length, 0),
  };

  return res.json({
    apartments,
    counts,
    activeRate,
    residentAccounts: buildResidentAccountsList(store),
    assignedGarages: buildAssignedGaragesMap(store),
  });
});

router.get('/:id', (req, res) => {
  const store = loadStore();
  refreshExpiredInvitations(store);
  const apt = store.apartments.find((a) => a.id === req.params.id);
  if (!apt) {
    return res.status(404).json({ error: 'Nie znaleziono profilu mieszkania.' });
  }
  const activeRate = getActiveRate(store);
  const allRates = [...(store.rates || [])].sort((a, b) => b.year - a.year);
  const recurringByYear = allRates.map((rate) => computeApartmentRecurringFees(apt.area, rate));
  const invitations = (store.apartmentInvitations || [])
    .filter((inv) => inv.apartmentId === apt.id)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .map(publicAptInvitation);
  const requests = (store.apartmentRequests || [])
    .filter((r) => r.apartmentId === apt.id)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  return res.json({
    apartment: enrichApartment(apt, store, activeRate),
    recurringByYear,
    invitations,
    requests,
    residentAccounts: buildResidentAccountsList(store),
    assignedGarages: buildAssignedGaragesMap(store),
  });
});

router.patch('/:id', (req, res) => {
  const store = loadStore();
  const apt = store.apartments.find((a) => a.id === req.params.id);
  if (!apt) {
    return res.status(404).json({ error: 'Nie znaleziono profilu mieszkania.' });
  }

  const { area, notes, basement } = req.body || {};
  if (area !== undefined) {
    const parsedArea = Number(String(area).replace(',', '.'));
    if (!Number.isFinite(parsedArea) || parsedArea <= 10 || parsedArea >= 500) {
      return res.status(400).json({ error: 'Metraż mieszkania musi być liczbą z zakresu 10–500 m².' });
    }
    apt.area = Math.round(parsedArea * 100) / 100;
  }
  if (notes !== undefined) {
    apt.notes = String(notes || '').trim().slice(0, 500);
  }
  if (basement !== undefined) {
    apt.basement = sanitizeBasement(basement);
  }
  apt.updatedAt = new Date().toISOString();
  saveStore(store);

  return res.json({
    ok: true,
    apartment: enrichApartment(apt, store, getActiveRate(store)),
  });
});

// Garages (1..72) — assignable even before an owner account is linked
router.post('/:id/garages', (req, res) => {
  const store = loadStore();
  const apt = store.apartments.find((a) => a.id === req.params.id);
  if (!apt) {
    return res.status(404).json({ error: 'Nie znaleziono profilu mieszkania.' });
  }

  const num = Number.parseInt(req.body?.number, 10);
  if (!Number.isInteger(num) || num < GARAGE_MIN || num > GARAGE_MAX) {
    return res.status(400).json({
      error: `Numer garażu musi być liczbą całkowitą z zakresu ${GARAGE_MIN}–${GARAGE_MAX}.`,
    });
  }

  const currentGarages = sanitizeGarages(apt.garages);
  if (currentGarages.some((g) => g.number === num)) {
    return res.status(409).json({ error: `Garaż nr ${num} jest już przypisany do tego lokalu.` });
  }

  const ownerApt = store.apartments.find(
    (other) => other.id !== apt.id && sanitizeGarages(other.garages).some((g) => g.number === num)
  );
  if (ownerApt) {
    return res.status(409).json({
      error: `Garaż nr ${num} jest już przypisany do lokalu ${ownerApt.number}.`,
    });
  }

  currentGarages.push({
    number: num,
    hasElectricityMeter: Boolean(req.body?.hasElectricityMeter),
  });
  apt.garages = sanitizeGarages(currentGarages);
  apt.updatedAt = new Date().toISOString();
  saveStore(store);

  return res.status(201).json({
    ok: true,
    apartment: enrichApartment(apt, store, getActiveRate(store)),
    assignedGarages: buildAssignedGaragesMap(store),
  });
});

router.patch('/:id/garages/:garageNumber', (req, res) => {
  const store = loadStore();
  const apt = store.apartments.find((a) => a.id === req.params.id);
  if (!apt) {
    return res.status(404).json({ error: 'Nie znaleziono profilu mieszkania.' });
  }

  const num = Number.parseInt(req.params.garageNumber, 10);
  const garages = sanitizeGarages(apt.garages);
  const target = garages.find((g) => g.number === num);
  if (!target) {
    return res.status(404).json({ error: `Garaż nr ${num} nie jest przypisany do tego lokalu.` });
  }

  if (req.body?.hasElectricityMeter !== undefined) {
    target.hasElectricityMeter = Boolean(req.body.hasElectricityMeter);
  }
  apt.garages = sanitizeGarages(garages);
  apt.updatedAt = new Date().toISOString();
  saveStore(store);

  return res.json({
    ok: true,
    apartment: enrichApartment(apt, store, getActiveRate(store)),
    assignedGarages: buildAssignedGaragesMap(store),
  });
});

router.delete('/:id/garages/:garageNumber', (req, res) => {
  const store = loadStore();
  const apt = store.apartments.find((a) => a.id === req.params.id);
  if (!apt) {
    return res.status(404).json({ error: 'Nie znaleziono profilu mieszkania.' });
  }

  const num = Number.parseInt(req.params.garageNumber, 10);
  const garages = sanitizeGarages(apt.garages);
  const nextGarages = garages.filter((g) => g.number !== num);
  if (nextGarages.length === garages.length) {
    return res.status(404).json({ error: `Garaż nr ${num} nie jest przypisany do tego lokalu.` });
  }

  apt.garages = nextGarages;
  apt.updatedAt = new Date().toISOString();
  saveStore(store);

  return res.json({
    ok: true,
    apartment: enrichApartment(apt, store, getActiveRate(store)),
    assignedGarages: buildAssignedGaragesMap(store),
  });
});

// Allotments / Ogródki działkowe (71/21, 71/22; water line 1/2; 1 or 2 electricity meters)
router.post('/:id/allotments', (req, res) => {
  const store = loadStore();
  const apt = store.apartments.find((a) => a.id === req.params.id);
  if (!apt) {
    return res.status(404).json({ error: 'Nie znaleziono profilu mieszkania.' });
  }

  const check = sanitizeAllotmentInput(req.body);
  if (!check.ok) {
    return res.status(400).json({ error: check.error });
  }

  const current = sanitizeAllotments(apt.allotments);
  current.push(check.allotment);
  apt.allotments = current;
  apt.updatedAt = new Date().toISOString();
  saveStore(store);

  return res.status(201).json({
    ok: true,
    apartment: enrichApartment(apt, store, getActiveRate(store)),
  });
});

router.patch('/:id/allotments/:allotmentId', (req, res) => {
  const store = loadStore();
  const apt = store.apartments.find((a) => a.id === req.params.id);
  if (!apt) {
    return res.status(404).json({ error: 'Nie znaleziono profilu mieszkania.' });
  }

  const current = sanitizeAllotments(apt.allotments);
  const idx = current.findIndex((item) => item.id === req.params.allotmentId);
  if (idx === -1) {
    return res.status(404).json({ error: 'Nie znaleziono działki przy tym lokalu.' });
  }

  const check = sanitizeAllotmentInput(req.body, req.params.allotmentId);
  if (!check.ok) {
    return res.status(400).json({ error: check.error });
  }

  current[idx] = check.allotment;
  apt.allotments = current;
  apt.updatedAt = new Date().toISOString();
  saveStore(store);

  return res.json({
    ok: true,
    apartment: enrichApartment(apt, store, getActiveRate(store)),
  });
});

router.delete('/:id/allotments/:allotmentId', (req, res) => {
  const store = loadStore();
  const apt = store.apartments.find((a) => a.id === req.params.id);
  if (!apt) {
    return res.status(404).json({ error: 'Nie znaleziono profilu mieszkania.' });
  }

  const current = sanitizeAllotments(apt.allotments);
  const next = current.filter((item) => item.id !== req.params.allotmentId);
  if (next.length === current.length) {
    return res.status(404).json({ error: 'Nie znaleziono działki przy tym lokalu.' });
  }

  apt.allotments = next;
  apt.updatedAt = new Date().toISOString();
  saveStore(store);

  return res.json({
    ok: true,
    apartment: enrichApartment(apt, store, getActiveRate(store)),
  });
});

// Direct assignment of an existing resident account (supports multiple apartments per person)
router.post('/:id/assign-resident', (req, res) => {
  const store = loadStore();
  const apt = store.apartments.find((a) => a.id === req.params.id);
  if (!apt) {
    return res.status(404).json({ error: 'Nie znaleziono profilu mieszkania.' });
  }
  if (apt.ownerUserId) {
    return res.status(409).json({
      error: `Mieszkanie ${apt.number} ma już przypisane konto właściciela. Najpierw odłącz obecne konto.`,
    });
  }

  const userId = String(req.body?.userId || '').trim();
  const resident = store.users.find((u) => u.id === userId && u.role === 'mieszkaniec');
  if (!resident) {
    return res.status(404).json({ error: 'Nie znaleziono wybranego konta mieszkańca.' });
  }

  const nowIso = new Date().toISOString();
  apt.ownerUserId = resident.id;
  apt.claimedAt = nowIso;
  apt.updatedAt = nowIso;
  syncUserApartmentRefs(store, resident);

  for (const inv of store.apartmentInvitations) {
    if (inv.apartmentId === apt.id && inv.status === 'pending') {
      inv.status = 'superseded';
      inv.updatedAt = nowIso;
    }
  }
  for (const r of store.apartmentRequests || []) {
    if (r.apartmentId === apt.id && r.status === 'pending') {
      r.status =
        resident.email && r.email.toLowerCase() === resident.email.toLowerCase()
          ? 'approved'
          : 'closed';
      r.updatedAt = nowIso;
    }
  }

  saveStore(store);

  return res.json({
    ok: true,
    apartment: enrichApartment(apt, store, getActiveRate(store)),
    residentAccounts: buildResidentAccountsList(store),
  });
});

router.post('/:id/invite', async (req, res, next) => {
  try {
    const store = loadStore();
    refreshExpiredInvitations(store);
    const apt = store.apartments.find((a) => a.id === req.params.id);
    if (!apt) {
      return res.status(404).json({ error: 'Nie znaleziono profilu mieszkania.' });
    }

    if (apt.ownerUserId) {
      return res.status(409).json({
        error: `Mieszkanie ${apt.number} ma już aktywne konto właściciela. Aby przypisać nową osobę, najpierw odłącz obecne konto.`,
      });
    }

    const cleanEmail = String(req.body?.email || '').trim().toLowerCase();
    const requestId = req.body?.requestId ? String(req.body.requestId) : null;

    if (!isValidEmail(cleanEmail)) {
      return res.status(400).json({ error: 'Podaj poprawny adres e-mail właściciela mieszkania.' });
    }

    const existingUser = store.users.find(
      (u) => u.email && u.email.toLowerCase() === cleanEmail
    );
    if (existingUser && existingUser.role !== 'mieszkaniec') {
      return res.status(409).json({
        error: `Adres e-mail „${cleanEmail}” należy do konta zarządcy.`,
      });
    }

    const now = Date.now();
    const nowIso = new Date(now).toISOString();

    for (const inv of store.apartmentInvitations) {
      if (inv.apartmentId === apt.id && inv.status === 'pending') {
        inv.status = 'superseded';
        inv.updatedAt = nowIso;
      }
    }

    const code = generateSixDigitCode();
    const invitation = {
      id: `ainv-${crypto.randomUUID().slice(0, 8)}`,
      apartmentId: apt.id,
      apartmentNumber: apt.number,
      email: cleanEmail,
      codeHash: hashVerificationCode('resident_registration', `${apt.id}:${cleanEmail}`, code),
      attempts: 0,
      maxAttempts: MAX_CODE_ATTEMPTS,
      status: 'pending',
      invitedBy: req.user?.username || 'admin',
      expiresAt: new Date(now + RESIDENT_INVITE_TTL_MS).toISOString(),
      acceptedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    store.apartmentInvitations.push(invitation);

    if (requestId) {
      const reqEntry = store.apartmentRequests.find(
        (r) => r.id === requestId && r.apartmentId === apt.id
      );
      if (reqEntry && reqEntry.status === 'pending') {
        reqEntry.status = 'invited';
        reqEntry.updatedAt = nowIso;
      }
    }

    saveStore(store);

    await sendResidentRegistrationMail({
      apartment: apt,
      email: cleanEmail,
      code,
      existingResident: existingUser || null,
    });

    return res.status(201).json({
      ok: true,
      apartment: enrichApartment(apt, store, getActiveRate(store)),
    });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/invite/resend', async (req, res, next) => {
  try {
    const store = loadStore();
    const apt = store.apartments.find((a) => a.id === req.params.id);
    if (!apt) {
      return res.status(404).json({ error: 'Nie znaleziono profilu mieszkania.' });
    }
    if (apt.ownerUserId) {
      return res.status(409).json({ error: 'Mieszkanie ma już aktywne konto właściciela.' });
    }

    const invitation = [...store.apartmentInvitations]
      .reverse()
      .find(
        (inv) =>
          inv.apartmentId === apt.id &&
          (inv.status === 'pending' || inv.status === 'expired')
      );

    if (!invitation) {
      return res.status(404).json({ error: 'Brak zaproszenia do ponownego wysłania.' });
    }

    const now = Date.now();
    const nowIso = new Date(now).toISOString();
    const code = generateSixDigitCode();

    invitation.codeHash = hashVerificationCode(
      'resident_registration',
      `${apt.id}:${invitation.email.toLowerCase()}`,
      code
    );
    invitation.attempts = 0;
    invitation.status = 'pending';
    invitation.expiresAt = new Date(now + RESIDENT_INVITE_TTL_MS).toISOString();
    invitation.updatedAt = nowIso;
    saveStore(store);

    const existingUser = store.users.find(
      (u) => u.email && u.email.toLowerCase() === invitation.email.toLowerCase()
    );

    await sendResidentRegistrationMail({
      apartment: apt,
      email: invitation.email,
      code,
      existingResident: existingUser && existingUser.role === 'mieszkaniec' ? existingUser : null,
    });

    return res.json({
      ok: true,
      apartment: enrichApartment(apt, store, getActiveRate(store)),
    });
  } catch (err) {
    return next(err);
  }
});

router.delete('/:id/invite', (req, res) => {
  const store = loadStore();
  const apt = store.apartments.find((a) => a.id === req.params.id);
  if (!apt) {
    return res.status(404).json({ error: 'Nie znaleziono profilu mieszkania.' });
  }

  const nowIso = new Date().toISOString();
  let cancelled = false;
  for (const inv of store.apartmentInvitations) {
    if (inv.apartmentId === apt.id && inv.status === 'pending') {
      inv.status = 'cancelled';
      inv.updatedAt = nowIso;
      cancelled = true;
    }
  }

  if (!cancelled) {
    return res.status(404).json({ error: 'Brak aktywnego zaproszenia do anulowania.' });
  }

  saveStore(store);
  return res.json({
    ok: true,
    apartment: enrichApartment(apt, store, getActiveRate(store)),
  });
});

router.post('/:id/requests/:requestId/reject', (req, res) => {
  const store = loadStore();
  const apt = store.apartments.find((a) => a.id === req.params.id);
  if (!apt) {
    return res.status(404).json({ error: 'Nie znaleziono profilu mieszkania.' });
  }
  const reqEntry = store.apartmentRequests.find(
    (r) => r.id === req.params.requestId && r.apartmentId === apt.id
  );
  if (!reqEntry) {
    return res.status(404).json({ error: 'Nie znaleziono prośby o dostęp.' });
  }

  reqEntry.status = 'rejected';
  reqEntry.rejectReason = String(req.body?.reason || '').trim().slice(0, 300);
  reqEntry.updatedAt = new Date().toISOString();
  saveStore(store);

  return res.json({
    ok: true,
    apartment: enrichApartment(apt, store, getActiveRate(store)),
  });
});

router.post('/:id/unlink', (req, res) => {
  const store = loadStore();
  const apt = store.apartments.find((a) => a.id === req.params.id);
  if (!apt) {
    return res.status(404).json({ error: 'Nie znaleziono profilu mieszkania.' });
  }

  const nowIso = new Date().toISOString();
  const prevOwnerId = apt.ownerUserId;

  apt.ownerUserId = null;
  apt.claimedAt = null;
  apt.updatedAt = nowIso;

  if (prevOwnerId) {
    const owner = store.users.find(
      (u) => u.id === prevOwnerId && u.role === 'mieszkaniec'
    );
    if (owner) {
      const remaining = getUserApartments(store, owner.id);
      if (remaining.length > 0) {
        syncUserApartmentRefs(store, owner);
      } else {
        store.users = store.users.filter((u) => u.id !== owner.id);
      }
    }
  }

  for (const inv of store.apartmentInvitations) {
    if (inv.apartmentId === apt.id && inv.status === 'pending') {
      inv.status = 'cancelled';
      inv.updatedAt = nowIso;
    }
  }

  saveStore(store);

  return res.json({
    ok: true,
    apartment: enrichApartment(apt, store, getActiveRate(store)),
    residentAccounts: buildResidentAccountsList(store),
  });
});

export default router;
