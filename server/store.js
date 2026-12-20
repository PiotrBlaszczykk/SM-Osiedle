import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const DATA_DIR = path.join(__dirname, 'data');
export const STORE_PATH = path.join(DATA_DIR, 'store.json');
export const SECRET_PATH = path.join(DATA_DIR, '.secret');

export const STANDARD_AREAS = [64.7, 78.5];
export const DEFAULT_ADMIN_EMAIL = 'admin@sm-lasowice.pl';
export const MAX_CODE_ATTEMPTS = 5;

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

export function ensureDataDir() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
}

export function getOrCreateSecret() {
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
      updatedAt: now.toISOString(),
    },
    {
      year: 2026,
      exploitationFeePerSqm: 2.5,
      renovationFundPerApt: 100.0,
      heatingRatePerSqm: 6.75,
      standardAreas: [...STANDARD_AREAS],
      notes: 'Stawki na rok 2026 (obniżona zaliczka na ogrzewanie do 6,75 zł/m²).',
      updatedAt: now.toISOString(),
    },
  ];

  return {
    version: 2,
    users: [
      {
        id: adminId,
        username: 'admin',
        fullName: 'Administrator Spółdzielni',
        email: DEFAULT_ADMIN_EMAIL,
        emailVerified: true,
        tokenVersion: 1,
        role: 'admin',
        passwordHash: hashPassword('Osiedle2026!'),
        createdAt: now.toISOString(),
      },
    ],
    tickets,
    notifications,
    rates,
    settlements: [],
    authCodes: [],
    invitations: [],
    devOutbox: [],
  };
}

function migrateStore(store) {
  let dirty = false;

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
  if ((store.version ?? 1) < 2) {
    store.version = 2;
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

export function publicUser(user) {
  return {
    id: user.id,
    username: user.username,
    fullName: user.fullName,
    email: user.email || null,
    emailVerified: Boolean(user.emailVerified),
    role: user.role,
    createdAt: user.createdAt,
  };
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
