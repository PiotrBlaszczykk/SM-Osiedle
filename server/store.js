import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrateTicketsInStore } from './tickets.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = process.env.DATA_DIR
  ? path.resolve(process.env.DATA_DIR)
  : path.join(__dirname, 'data');
export const STORE_PATH = path.join(DATA_DIR, 'store.json');
export const SECRET_PATH = path.join(DATA_DIR, '.secret');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
export const TICKETS_UPLOADS_DIR = path.join(UPLOADS_DIR, 'tickets');

export const STANDARD_AREAS = [64.7, 78.5];
export const DEFAULT_ADMIN_EMAIL = 'admin@sm-lasowice.pl';
export const MAX_CODE_ATTEMPTS = 5;

export const FLOOR_LABELS = ['Parter', 'I piętro', 'II piętro'];
export const GARAGE_MIN = 1;
export const GARAGE_MAX = 72;
export const ALLOTMENT_PARENT_PLOTS = ['71/21', '71/22'];
export const ALLOTMENT_WATER_LINES = ['1', '2'];

export function sanitizeBasement(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const hasBasement = Boolean(src.hasBasement);
  return {
    hasBasement,
    hasElectricityMeter: hasBasement ? Boolean(src.hasElectricityMeter) : false,
  };
}

export function sanitizeGarages(raw) {
  if (!Array.isArray(raw)) return [];
  const byNumber = new Map();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const num = Number.parseInt(item.number, 10);
    if (!Number.isInteger(num) || num < GARAGE_MIN || num > GARAGE_MAX) continue;
    byNumber.set(num, {
      number: num,
      hasElectricityMeter: Boolean(item.hasElectricityMeter),
    });
  }
  return [...byNumber.values()].sort((a, b) => a.number - b.number);
}

export function sanitizeAllotmentInput(raw, existingId = null) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const parentPlot = String(src.parentPlot || '').trim();
  if (!ALLOTMENT_PARENT_PLOTS.includes(parentPlot)) {
    return {
      ok: false,
      error: 'Wybierz działkę macierzystą ogródków działkowych: 71/21 lub 71/22.',
    };
  }

  const hasWaterConnection = Boolean(src.hasWaterConnection);
  let waterLine = null;
  if (hasWaterConnection) {
    const rawLine = String(src.waterLine || '').trim();
    if (!ALLOTMENT_WATER_LINES.includes(rawLine)) {
      return {
        ok: false,
        error: 'Wybierz numer linii wody dla działki: Linia nr 1 lub Linia nr 2.',
      };
    }
    waterLine = rawLine;
  }

  const hasElectricity = Boolean(src.hasElectricity);
  let electricityMeters = 0;
  if (hasElectricity) {
    const parsedMeters = Number.parseInt(src.electricityMeters, 10);
    if (parsedMeters !== 1 && parsedMeters !== 2) {
      return {
        ok: false,
        error: 'Wybierz liczbę liczników prądu na działce (1 lub 2).',
      };
    }
    electricityMeters = parsedMeters;
  }

  return {
    ok: true,
    allotment: {
      id: existingId || `allot-${crypto.randomUUID().slice(0, 8)}`,
      parentPlot,
      hasWaterConnection,
      waterLine,
      hasElectricity,
      electricityMeters,
    },
  };
}

export function sanitizeAllotments(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw) {
    const check = sanitizeAllotmentInput(item, item?.id || null);
    if (check.ok) {
      out.push(check.allotment);
    }
  }
  return out;
}

export function getUserApartments(store, userId) {
  if (!store || !userId || !Array.isArray(store.apartments)) return [];
  return store.apartments
    .filter((a) => a.ownerUserId === userId)
    .sort((a, b) => (a.staircase !== b.staircase ? a.staircase - b.staircase : a.unit - b.unit));
}

export function syncUserApartmentRefs(store, user) {
  if (!user || user.role !== 'mieszkaniec') return;
  const owned = getUserApartments(store, user.id);
  user.apartmentIds = owned.map((a) => a.id);
  user.apartmentId = owned[0]?.id || null;
  user.apartmentNumber = owned[0]?.number || null;
}

export function getBlockForStaircase(staircase) {
  if (staircase <= 3) return 'A';
  if (staircase <= 6) return 'B';
  if (staircase <= 9) return 'C';
  return 'D';
}

export function normalizeApartmentNumber(raw) {
  const cleaned = String(raw || '')
    .trim()
    .replace(/^ul\.?\s*/i, '')
    .replace(/^osiedle\s*/i, '')
    .replace(/\s+/g, '');
  const match = cleaned.match(/^(\d{1,2})[/\-](\d{1,2})$/);
  if (!match) return null;
  const staircase = Number.parseInt(match[1], 10);
  const unit = Number.parseInt(match[2], 10);
  if (staircase < 1 || staircase > 12 || unit < 1 || unit > 6) return null;
  return `${staircase}/${unit}`;
}

export function sanitizeDisplaySettings(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    showFullName: src.showFullName !== undefined ? Boolean(src.showFullName) : true,
    showApartmentNumber:
      src.showApartmentNumber !== undefined ? Boolean(src.showApartmentNumber) : true,
    showPhone: Boolean(src.showPhone),
    showEmail: Boolean(src.showEmail),
  };
}

export function computeTicketDisplayPreview(user, apartmentNumber = null) {
  if (!user) return '';
  const ds = sanitizeDisplaySettings(user.displaySettings);
  const parts = [];
  if (ds.showFullName && user.fullName) {
    parts.push(user.fullName);
  }
  if (ds.showApartmentNumber && apartmentNumber) {
    parts.push(`ul. Osiedle ${apartmentNumber}`);
  }
  if (ds.showPhone && user.phone) {
    parts.push(`tel. ${user.phone}`);
  }
  if (ds.showEmail && user.email) {
    parts.push(user.email);
  }
  return parts.length > 0 ? parts.join(' · ') : 'Mieszkaniec (dane ukryte)';
}

function round2(val) {
  return Math.round((Number(val || 0) + Number.EPSILON) * 100) / 100;
}

export function computeApartmentRecurringFees(area, rate) {
  if (!rate) return null;
  const a = Number(area) || 0;
  const exploitation = round2(a * (Number(rate.exploitationFeePerSqm) || 0));
  const renovation = round2(Number(rate.renovationFundPerApt) || 0);
  const heatingAdvance = round2(a * (Number(rate.heatingRatePerSqm) || 0));
  const total = round2(exploitation + renovation + heatingAdvance);

  return {
    year: rate.year,
    area: round2(a),
    rates: {
      exploitationFeePerSqm: Number(rate.exploitationFeePerSqm) || 0,
      renovationFundPerApt: Number(rate.renovationFundPerApt) || 0,
      heatingRatePerSqm: Number(rate.heatingRatePerSqm) || 0,
    },
    monthly: {
      exploitation,
      renovation,
      heatingAdvance,
      total,
    },
    annual: {
      exploitation: round2(exploitation * 12),
      renovation: round2(renovation * 12),
      heatingAdvance: round2(heatingAdvance * 12),
      total: round2(total * 12),
    },
    notes: rate.notes || '',
    updatedAt: rate.updatedAt || null,
  };
}

export function createApartmentProfiles(nowIso = new Date().toISOString()) {
  const apartments = [];
  for (let staircase = 1; staircase <= 12; staircase += 1) {
    const block = getBlockForStaircase(staircase);
    for (let unit = 1; unit <= 6; unit += 1) {
      const floor = Math.floor((unit - 1) / 2);
      const isEven = unit % 2 === 0;
      apartments.push({
        id: `apt-${staircase}-${unit}`,
        number: `${staircase}/${unit}`,
        address: `ul. Osiedle ${staircase}/${unit}`,
        block,
        staircase,
        unit,
        floor,
        floorLabel: FLOOR_LABELS[floor] || `${floor} piętro`,
        // Parzyste po lewej od klatki (większe), nieparzyste po prawej (mniejsze)
        side: isEven ? 'lewa' : 'prawa',
        sizeCategory: isEven ? 'wieksze' : 'mniejsze',
        area: isEven ? 78.5 : 64.7,
        ownerUserId: null,
        claimedAt: null,
        garages: [],
        basement: {
          hasBasement: false,
          hasElectricityMeter: false,
        },
        allotments: [],
        notes: '',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
    }
  }
  return apartments;
}

export function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const derived = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

export function ensureUploadsDir() {
  if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
  }
}

export function ensureTicketUploadsDir() {
  if (!fs.existsSync(TICKETS_UPLOADS_DIR)) {
    fs.mkdirSync(TICKETS_UPLOADS_DIR, { recursive: true });
  }
}

export function ensureDataDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export function getOrCreateSecret() {
  const envSecret = (process.env.SESSION_SECRET || '').trim();
  if (envSecret.length >= 32) {
    return envSecret;
  }
  ensureDataDir();
  if (fs.existsSync(SECRET_PATH)) {
    const existing = fs.readFileSync(SECRET_PATH, 'utf8').trim();
    if (existing.length >= 32) return existing;
  }
  const secret = crypto.randomBytes(32).toString('hex');
  fs.writeFileSync(SECRET_PATH, `${secret}\n`, { mode: 0o600 });
  return secret;
}

const CODE_SECRET = getOrCreateSecret();

export function generateSixDigitCode() {
  return String(crypto.randomInt(100000, 1000000));
}

export function hashVerificationCode(purpose, email, code) {
  const normalizedEmail = String(email || '').trim().toLowerCase();
  const cleanCode = String(code || '').trim();
  return crypto
    .createHmac('sha256', CODE_SECRET)
    .update(`${purpose}:${normalizedEmail}:${cleanCode}`)
    .digest('hex');
}

export function verifyVerificationCode(purpose, email, code, expectedHash) {
  if (!expectedHash || typeof expectedHash !== 'string') return false;
  const candidate = hashVerificationCode(purpose, email, code);
  const a = Buffer.from(candidate, 'hex');
  const b = Buffer.from(expectedHash, 'hex');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

export function isValidEmail(email) {
  const clean = String(email || '').trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean) && clean.length <= 120;
}

function createInitialStore() {
  const now = new Date();
  const nowIso = now.toISOString();
  const hoursAgo = (h) => new Date(now.getTime() - h * 3600 * 1000).toISOString();

  const adminId = 'usr-admin-1';
  const tickets = [
    {
      id: 'tkt-demo-1',
      title: 'Cieknący zawór w piwnicy',
      description: 'Przy pionie wodnym w piwnicy pod klatką nr 4 kapie woda z głównego zaworu odcinającego. Podłożyliśmy wiadro, ale wymaga uszczelnienia.',
      location: 'ul. Osiedle 4 m. 12',
      category: 'awaria',
      priority: 'wysoki',
      status: 'nowe',
      reporterName: 'Marek Kowalski',
      reporterContact: '601 234 567',
      managerNote: '',
      isDemo: true,
      createdAt: hoursAgo(3),
      updatedAt: hoursAgo(3),
    },
    {
      id: 'tkt-demo-2',
      title: 'Nieświecąca latarnia przy placu zabaw',
      description: 'Słup oświetleniowy przy alejce prowadzącej od bloków na skwer centralny nie zapala się po zmroku.',
      location: 'Plac zabaw — skwer centralny',
      category: 'oswietlenie',
      priority: 'sredni',
      status: 'w_trakcie',
      reporterName: 'Anna Nowak',
      reporterContact: '605 882 110',
      managerNote: 'Zgłoszono do elektryka — wymiana oprawy zaplanowana na czwartek.',
      isDemo: true,
      createdAt: hoursAgo(26),
      updatedAt: hoursAgo(12),
    },
    {
      id: 'tkt-demo-3',
      title: 'Prośba o zaświadczenie o niezaleganiu z opłatami',
      description: 'Proszę o przygotowanie zaświadczenia o braku zaległości czynszowych do odbioru w biurze spółdzielni (potrzebne do banku).',
      location: 'ul. Osiedle 7 m. 5',
      category: 'administracja',
      priority: 'normalny',
      status: 'nowe',
      reporterName: 'Krzysztof Zieliński',
      reporterContact: 'krzysztof.z@example.pl',
      managerNote: '',
      isDemo: true,
      createdAt: hoursAgo(7),
      updatedAt: hoursAgo(7),
    },
    {
      id: 'tkt-demo-4',
      title: 'Pytanie o rozliczenie ogrzewania za rok ubiegły',
      description: 'Chciałabym dopytać o kwotę zaliczek na c.o. przy metrażu 64,7 m² oraz termin zwrotu nadpłaty na konto.',
      location: 'ul. Osiedle 10 m. 8',
      category: 'rozliczenia',
      priority: 'normalny',
      status: 'zakonczone',
      reporterName: 'Halina Wiśniewska',
      reporterContact: '77 413 00 42',
      managerNote: 'Wyjaśniono telefonicznie, przekazano zestawienie zaliczek i termin przelewu.',
      isDemo: true,
      createdAt: hoursAgo(52),
      updatedAt: hoursAgo(20),
    },
  ];

  const notifications = [
    {
      id: 'ntf-demo-1',
      type: 'ticket_new',
      title: 'Nowe zgłoszenie (wysoki priorytet)',
      message: 'ul. Osiedle 4 m. 12 — Cieknący zawór w piwnicy',
      ticketId: 'tkt-demo-1',
      read: false,
      isDemo: true,
      createdAt: hoursAgo(3),
    },
    {
      id: 'ntf-demo-2',
      type: 'ticket_new',
      title: 'Nowe zgłoszenie administracyjne',
      message: 'ul. Osiedle 7 m. 5 — Prośba o zaświadczenie o niezaleganiu z opłatami',
      ticketId: 'tkt-demo-3',
      read: false,
      isDemo: true,
      createdAt: hoursAgo(7),
    },
  ];

  const rates = [
    {
      year: 2025,
      exploitationFeePerSqm: 2.5,
      renovationFundPerApt: 100.0,
      heatingRatePerSqm: 7.5,
      standardAreas: [...STANDARD_AREAS],
      notes: 'Stawki bazowe na rok 2025 (eksploatacja 2,50 zł/m², remontowy 100 zł, ogrzewanie 7,50 zł/m²).',
      updatedAt: nowIso,
    },
    {
      year: 2026,
      exploitationFeePerSqm: 2.5,
      renovationFundPerApt: 100.0,
      heatingRatePerSqm: 6.75,
      standardAreas: [...STANDARD_AREAS],
      notes: 'Stawki na rok 2026 (obniżona zaliczka na ogrzewanie do 6,75 zł/m²).',
      updatedAt: nowIso,
    },
  ];

  return {
    version: 4,
    users: [
      {
        id: adminId,
        username: 'admin',
        fullName: 'Administrator Spółdzielni',
        email: DEFAULT_ADMIN_EMAIL,
        emailVerified: true,
        tokenVersion: 1,
        role: 'admin',
        passwordHash: hashPassword((process.env.ADMIN_INITIAL_PASSWORD || '').trim() || 'Osiedle2026!'),
        createdAt: nowIso,
      },
    ],
    tickets,
    ticketSequence: tickets.length,
    notifications,
    rates,
    settlements: [],
    authCodes: [],
    invitations: [],
    apartments: createApartmentProfiles(nowIso),
    apartmentInvitations: [],
    apartmentRequests: [],
    devOutbox: [],
    settings: { simulatedDate: null },
    annualMeterSubmissions: [],
    waterMeters: [],
    waterImports: [],
    waterRates: [
      {
        id: "wrate-base-2025",
        effectiveFrom: "2025-01",
        coldWaterPricePerM3: 4.46,
        sewagePricePerM3: 0.0,
        hotWaterHeatingPricePerM3: 40.0,
        note: "Stawka bazowa (zimna woda 4,46 zł/m³, ścieki 0,00 zł/m³, podgrzanie CW 40,00 zł/m³)",
        updatedAt: nowIso,
      },
    ],
    waterAdvances: {},
    announcements: [],
    announcementAcknowledgements: [],
    directMessages: [],
    residentNotifications: [],
    annualSettlements: [],
  };
}

function migrateStore(store) {
  let dirty = false;
  const nowIso = new Date().toISOString();

  if (!Array.isArray(store.users)) {
    store.users = [];
    dirty = true;
  }

  for (const user of store.users) {
    if (user.username === 'admin' && !user.email) {
      user.email = DEFAULT_ADMIN_EMAIL;
      dirty = true;
    }
    if (user.email === undefined) {
      user.email = null;
      dirty = true;
    }
    if (typeof user.emailVerified !== 'boolean') {
      user.emailVerified = true;
      dirty = true;
    }
    if (typeof user.tokenVersion !== 'number' || !Number.isInteger(user.tokenVersion)) {
      user.tokenVersion = 1;
      dirty = true;
    }
  }

  if (!Array.isArray(store.authCodes)) {
    store.authCodes = [];
    dirty = true;
  }
  if (!Array.isArray(store.invitations)) {
    store.invitations = [];
    dirty = true;
  }
  if (!Array.isArray(store.devOutbox)) {
    store.devOutbox = [];
    dirty = true;
  }
  if (!store.settings || typeof store.settings !== "object") {
    store.settings = { simulatedDate: null };
    dirty = true;
  } else if (store.settings.simulatedDate === undefined) {
    store.settings.simulatedDate = null;
    dirty = true;
  }
  if (!Array.isArray(store.annualMeterSubmissions)) {
    store.annualMeterSubmissions = [];
    dirty = true;
  }
  if (!Array.isArray(store.waterMeters)) {
    store.waterMeters = [];
    dirty = true;
  }
  if (!Array.isArray(store.waterImports)) {
    store.waterImports = [];
    dirty = true;
  }
  if (migrateTicketsInStore(store)) {
    dirty = true;
  }
  if (!Array.isArray(store.announcements)) {
    store.announcements = [];
    dirty = true;
  } else {
    for (const a of store.announcements) {
      if (typeof a.important !== "boolean") {
        a.important = false;
        dirty = true;
      }
    }
  }
  if (!Array.isArray(store.announcementAcknowledgements)) {
    store.announcementAcknowledgements = [];
    dirty = true;
  }
  if (!Array.isArray(store.directMessages)) {
    store.directMessages = [];
    dirty = true;
  }
  if (!Array.isArray(store.messageKeys)) {
    store.messageKeys = [];
    dirty = true;
  }
  if (!Array.isArray(store.residentNotifications)) {
    store.residentNotifications = [];
    dirty = true;
  }
  if (!Array.isArray(store.annualSettlements)) {
    store.annualSettlements = [];
    dirty = true;
  }
  if (!Array.isArray(store.waterRates) || store.waterRates.length === 0) {
    store.waterRates = [
      {
        id: "wrate-base-2025",
        effectiveFrom: "2025-01",
        coldWaterPricePerM3: 4.46,
        sewagePricePerM3: 0.0,
        hotWaterHeatingPricePerM3: 40.0,
        note: "Stawka bazowa (zimna woda 4,46 zł/m³, ścieki 0,00 zł/m³, podgrzanie CW 40,00 zł/m³)",
        updatedAt: nowIso,
      },
    ];
    dirty = true;
  } else {
    for (const r of store.waterRates) {
      if (typeof r.sewagePricePerM3 !== "number" || !Number.isFinite(r.sewagePricePerM3)) {
        r.sewagePricePerM3 = 0.0;
        dirty = true;
      }
    }
  }
  if (!store.waterAdvances || typeof store.waterAdvances !== "object" || Array.isArray(store.waterAdvances)) {
    store.waterAdvances = {};
    dirty = true;
  }

  if (!Array.isArray(store.apartments) || store.apartments.length === 0) {
    store.apartments = createApartmentProfiles(nowIso);
    dirty = true;
  } else {
    const defaults = createApartmentProfiles(nowIso);
    const existingIds = new Set(store.apartments.map((a) => a.id));
    for (const apt of defaults) {
      if (!existingIds.has(apt.id)) {
        store.apartments.push(apt);
        dirty = true;
      }
    }
  }

  if (!Array.isArray(store.apartmentInvitations)) {
    store.apartmentInvitations = [];
    dirty = true;
  }
  if (!Array.isArray(store.apartmentRequests)) {
    store.apartmentRequests = [];
    dirty = true;
  }

  for (const apt of store.apartments) {
    const cleanGarages = sanitizeGarages(apt.garages);
    if (JSON.stringify(cleanGarages) !== JSON.stringify(apt.garages || null)) {
      apt.garages = cleanGarages;
      dirty = true;
    }
    const cleanBasement = sanitizeBasement(apt.basement);
    if (JSON.stringify(cleanBasement) !== JSON.stringify(apt.basement || null)) {
      apt.basement = cleanBasement;
      dirty = true;
    }
    const cleanAllotments = sanitizeAllotments(apt.allotments);
    if (JSON.stringify(cleanAllotments) !== JSON.stringify(apt.allotments || null)) {
      apt.allotments = cleanAllotments;
      dirty = true;
    }
  }

  for (const user of store.users) {
    if (user.role === 'mieszkaniec') {
      if (user.apartmentId) {
        const legacyApt = store.apartments.find((a) => a.id === user.apartmentId);
        if (legacyApt && !legacyApt.ownerUserId) {
          legacyApt.ownerUserId = user.id;
          dirty = true;
        }
      }
      const owned = getUserApartments(store, user.id);
      const nextIds = owned.map((a) => a.id);
      const nextPrimaryId = owned[0]?.id || null;
      const nextPrimaryNum = owned[0]?.number || null;
      if (
        JSON.stringify(user.apartmentIds || []) !== JSON.stringify(nextIds) ||
        user.apartmentId !== nextPrimaryId ||
        user.apartmentNumber !== nextPrimaryNum
      ) {
        user.apartmentIds = nextIds;
        user.apartmentId = nextPrimaryId;
        user.apartmentNumber = nextPrimaryNum;
        dirty = true;
      }
    }
  }

  if ((store.version ?? 1) < 4) {
    store.version = 4;
    dirty = true;
  }

  return dirty;
}

let cachedStore = null;

export function loadStore() {
  if (cachedStore) return cachedStore;
  ensureDataDir();
  if (fs.existsSync(STORE_PATH)) {
    try {
      const raw = fs.readFileSync(STORE_PATH, 'utf8');
      cachedStore = JSON.parse(raw);
      if (migrateStore(cachedStore)) {
        saveStore(cachedStore);
      }
      return cachedStore;
    } catch {
      // Fall through to re-seed if corrupted
    }
  }
  cachedStore = createInitialStore();
  saveStore(cachedStore);
  return cachedStore;
}

export function saveStore(store) {
  ensureDataDir();
  cachedStore = store;
  const tmpPath = `${STORE_PATH}.${process.pid}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpPath, STORE_PATH);
}

export function publicUser(user, store = null) {
  const base = {
    id: user.id,
    username: user.username,
    fullName: user.fullName,
    email: user.email || null,
    emailVerified: Boolean(user.emailVerified),
    role: user.role,
    createdAt: user.createdAt,
  };

  if (user.role === 'mieszkaniec') {
    const owned = store ? getUserApartments(store, user.id) : [];
    const apartmentIds =
      owned.length > 0
        ? owned.map((a) => a.id)
        : Array.isArray(user.apartmentIds) && user.apartmentIds.length > 0
          ? user.apartmentIds
          : user.apartmentId
            ? [user.apartmentId]
            : [];
    const apartmentNumbers =
      owned.length > 0
        ? owned.map((a) => a.number)
        : user.apartmentNumber
          ? [user.apartmentNumber]
          : [];
    const primaryAptId = apartmentIds[0] || null;
    const primaryAptNumber = apartmentNumbers[0] || null;
    const previewAptLabel = apartmentNumbers.length > 0 ? apartmentNumbers.join(', ') : primaryAptNumber;
    const displaySettings = sanitizeDisplaySettings(user.displaySettings);
    return {
      ...base,
      firstName: user.firstName || '',
      lastName: user.lastName || '',
      phone: user.phone || '',
      apartmentId: primaryAptId,
      apartmentNumber: primaryAptNumber,
      apartmentIds,
      apartmentNumbers,
      displaySettings,
      ticketDisplayPreview: computeTicketDisplayPreview(
        { ...user, displaySettings },
        previewAptLabel
      ),
    };
  }

  return base;
}

export function publicInvitation(inv) {
  return {
    id: inv.id,
    email: inv.email,
    fullName: inv.fullName,
    role: inv.role,
    status: inv.status,
    invitedBy: inv.invitedBy,
    expiresAt: inv.expiresAt,
    acceptedAt: inv.acceptedAt || null,
    createdAt: inv.createdAt,
    updatedAt: inv.updatedAt,
  };
}
