import crypto from 'node:crypto';
import { Router } from 'express';
import {
  clearSessionCookie,
  createSessionToken,
  getAuthenticatedUser,
  setSessionCookie,
} from '../auth.js';
import { getMailMode, sendMail } from '../mailer.js';
import {
  MAX_CODE_ATTEMPTS,
  generateSixDigitCode,
  getUserApartments,
  hashPassword,
  hashVerificationCode,
  isValidEmail,
  loadStore,
  normalizeApartmentNumber,
  publicUser,
  sanitizeDisplaySettings,
  saveStore,
  syncUserApartmentRefs,
  verifyPassword,
  verifyVerificationCode,
} from '../store.js';

const router = Router();

const PASSWORD_RESET_TTL_MS = 15 * 60 * 1000; // 15 min
const EMAIL_VERIFY_TTL_MS = 30 * 60 * 1000; // 30 min
const RESIDENT_INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

function normalizeCode(raw) {
  return String(raw || '').replace(/\s+/g, '').trim();
}

function deriveUniqueUsername(store, email) {
  const localPart = String(email || 'zarzadca')
    .split('@')[0]
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 24);

  const base = localPart.length >= 3 ? localPart : `zarzadca_${localPart || 'sm'}`;
  let candidate = base;
  let suffix = 1;
  while (store.users.some((u) => u.username.toLowerCase() === candidate.toLowerCase())) {
    candidate = `${base.slice(0, 26)}${suffix}`;
    suffix += 1;
  }
  return candidate;
}

export async function issueVerificationCodeForUser(store, user) {
  const now = Date.now();
  const normalizedEmail = user.email.toLowerCase();

  // Invalidate older unused email verification codes for this user
  for (const entry of store.authCodes) {
    if (
      entry.type === 'email_verification' &&
      !entry.usedAt &&
      entry.email.toLowerCase() === normalizedEmail
    ) {
      entry.usedAt = new Date(now).toISOString();
    }
  }

  const code = generateSixDigitCode();
  store.authCodes.push({
    id: `code-${crypto.randomUUID().slice(0, 8)}`,
    type: 'email_verification',
    userId: user.id,
    email: user.email,
    codeHash: hashVerificationCode('email_verification', user.email, code),
    attempts: 0,
    maxAttempts: MAX_CODE_ATTEMPTS,
    expiresAt: new Date(now + EMAIL_VERIFY_TTL_MS).toISOString(),
    usedAt: null,
    createdAt: new Date(now).toISOString(),
  });
  saveStore(store);

  await sendMail({
    to: user.email,
    type: 'email_verification',
    code,
    subject: 'SM „OSIEDLE” — Kod potwierdzenia adresu e-mail',
    text: [
      `Witaj ${user.fullName},`,
      '',
      'Aby potwierdzić swój adres e-mail w Panelu Zarządcy SM „OSIEDLE” Lasowice Wielkie, wpisz poniższy 6-cyfrowy kod:',
      '',
      `Kod weryfikacyjny: ${code}`,
      '',
      'Kod jest ważny przez 30 minut i można go użyć jednorazowo.',
      'Jeśli to nie Ty prosiłeś o potwierdzenie konta, zignoruj tę wiadomość.',
    ].join('\n'),
  });
}

router.get('/config', (_req, res) => {
  return res.json({ mailMode: getMailMode() });
});

router.post('/login', (req, res) => {
  const { identifier, username, password } = req.body || {};
  const loginInput = String(identifier ?? username ?? '').trim();
  if (!loginInput || !password) {
    return res.status(400).json({ error: 'Podaj login lub adres e-mail oraz hasło.' });
  }

  const store = loadStore();
  const normalized = loginInput.toLowerCase();
  let user = store.users.find(
    (u) =>
      u.username.toLowerCase() === normalized ||
      (u.email && u.email.toLowerCase() === normalized)
  );
  if (!user) {
    const aptNumber = normalizeApartmentNumber(loginInput);
    if (aptNumber) {
      const apt = store.apartments?.find((a) => a.number === aptNumber && a.ownerUserId);
      if (apt) {
        user = store.users.find((u) => u.id === apt.ownerUserId);
      }
    }
  }

  if (!user || !verifyPassword(String(password), user.passwordHash)) {
    return res.status(401).json({ error: 'Nieprawidłowy login/e-mail lub hasło.' });
  }

  if (user.emailVerified === false) {
    return res.status(403).json({
      error: 'Adres e-mail nie został jeszcze potwierdzony. Wpisz 6-cyfrowy kod z wiadomości e-mail.',
      code: 'EMAIL_NOT_VERIFIED',
      email: user.email,
    });
  }

  const token = createSessionToken(user);
  setSessionCookie(res, token);
  return res.json({
    authenticated: true,
    user: publicUser(user, store),
    token,
  });
});

router.post('/logout', (_req, res) => {
  clearSessionCookie(res);
  return res.json({ ok: true });
});

router.get('/me', (req, res) => {
  const user = getAuthenticatedUser(req);
  if (!user) {
    return res.status(401).json({
      authenticated: false,
      error: 'Brak aktywnej sesji.',
    });
  }
  return res.json({ authenticated: true, user });
});

router.post('/forgot-password', async (req, res, next) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const neutralMessage =
      'Jeśli konto o podanym adresie istnieje, wysłaliśmy 6-cyfrowy kod.';

    if (!isValidEmail(email)) {
      return res.json({ ok: true, message: neutralMessage });
    }

    const store = loadStore();
    const user = store.users.find((u) => u.email && u.email.toLowerCase() === email);
    if (!user) {
      return res.json({ ok: true, message: neutralMessage });
    }

    const now = Date.now();
    for (const entry of store.authCodes) {
      if (
        entry.type === 'password_reset' &&
        !entry.usedAt &&
        entry.email.toLowerCase() === email
      ) {
        entry.usedAt = new Date(now).toISOString();
      }
    }

    const code = generateSixDigitCode();
    store.authCodes.push({
      id: `code-${crypto.randomUUID().slice(0, 8)}`,
      type: 'password_reset',
      userId: user.id,
      email: user.email,
      codeHash: hashVerificationCode('password_reset', user.email, code),
      attempts: 0,
      maxAttempts: MAX_CODE_ATTEMPTS,
      expiresAt: new Date(now + PASSWORD_RESET_TTL_MS).toISOString(),
      usedAt: null,
      createdAt: new Date(now).toISOString(),
    });
    saveStore(store);

    await sendMail({
      to: user.email,
      type: 'password_reset',
      code,
      subject: 'SM „OSIEDLE” — Kod do resetowania hasła',
      text: [
        `Witaj ${user.fullName},`,
        '',
        'Otrzymaliśmy prośbę o ustawienie nowego hasła do Panelu Zarządcy SM „OSIEDLE” Lasowice Wielkie.',
        '',
        `Jednorazowy kod resetu hasła: ${code}`,
        '',
        'Kod jest ważny przez 15 minut. Po zmianie hasła wszystkie wcześniejsze sesje zostaną wylogowane.',
        'Jeśli to nie Ty zleciłeś zmianę hasła, zignoruj tę wiadomość.',
      ].join('\n'),
    });

    return res.json({ ok: true, message: neutralMessage });
  } catch (err) {
    return next(err);
  }
});

router.post('/reset-password', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const code = normalizeCode(req.body?.code);
  const newPassword = String(req.body?.newPassword || '');

  if (!isValidEmail(email) || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: 'Podaj poprawny adres e-mail i 6-cyfrowy kod.' });
  }
  if (newPassword.length < 6) {
    return res.status(400).json({ error: 'Nowe hasło musi mieć co najmniej 6 znaków.' });
  }

  const store = loadStore();
  const entry = [...store.authCodes]
    .reverse()
    .find(
      (c) =>
        c.type === 'password_reset' &&
        !c.usedAt &&
        c.email.toLowerCase() === email
    );

  if (!entry) {
    return res.status(400).json({ error: 'Kod jest nieprawidłowy lub wygasł. Wyślij nowy kod.' });
  }

  if (Date.now() > new Date(entry.expiresAt).getTime()) {
    entry.usedAt = new Date().toISOString();
    saveStore(store);
    return res.status(400).json({ error: 'Kod wygasł. Poproś o nowy 6-cyfrowy kod.' });
  }

  if (entry.attempts >= (entry.maxAttempts ?? MAX_CODE_ATTEMPTS)) {
    entry.usedAt = new Date().toISOString();
    saveStore(store);
    return res.status(400).json({ error: 'Przekroczono limit błędnych prób. Wyślij nowy kod.' });
  }

  if (!verifyVerificationCode('password_reset', email, code, entry.codeHash)) {
    entry.attempts += 1;
    if (entry.attempts >= (entry.maxAttempts ?? MAX_CODE_ATTEMPTS)) {
      entry.usedAt = new Date().toISOString();
    }
    saveStore(store);
    return res.status(400).json({ error: 'Nieprawidłowy 6-cyfrowy kod.' });
  }

  const user = store.users.find((u) => u.id === entry.userId);
  if (!user) {
    return res.status(400).json({ error: 'Nie znaleziono konta powiązanego z tym kodem.' });
  }

  user.passwordHash = hashPassword(newPassword);
  user.tokenVersion = (user.tokenVersion ?? 1) + 1;
  entry.usedAt = new Date().toISOString();
  saveStore(store);

  clearSessionCookie(res);
  return res.json({
    ok: true,
    message: 'Hasło zostało zmienione. Wszystkie poprzednie sesje zostały wylogowane.',
  });
});

router.post('/verify-email', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const code = normalizeCode(req.body?.code);

  if (!isValidEmail(email) || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: 'Podaj poprawny adres e-mail i 6-cyfrowy kod.' });
  }

  const store = loadStore();
  const entry = [...store.authCodes]
    .reverse()
    .find(
      (c) =>
        c.type === 'email_verification' &&
        !c.usedAt &&
        c.email.toLowerCase() === email
    );

  if (!entry) {
    return res.status(400).json({ error: 'Kod weryfikacyjny jest nieprawidłowy lub wygasł.' });
  }

  if (Date.now() > new Date(entry.expiresAt).getTime()) {
    entry.usedAt = new Date().toISOString();
    saveStore(store);
    return res.status(400).json({ error: 'Kod weryfikacyjny wygasł. Wyślij nowy kod.' });
  }

  if (entry.attempts >= (entry.maxAttempts ?? MAX_CODE_ATTEMPTS)) {
    entry.usedAt = new Date().toISOString();
    saveStore(store);
    return res.status(400).json({ error: 'Przekroczono limit błędnych prób. Wyślij nowy kod.' });
  }

  if (!verifyVerificationCode('email_verification', email, code, entry.codeHash)) {
    entry.attempts += 1;
    if (entry.attempts >= (entry.maxAttempts ?? MAX_CODE_ATTEMPTS)) {
      entry.usedAt = new Date().toISOString();
    }
    saveStore(store);
    return res.status(400).json({ error: 'Nieprawidłowy 6-cyfrowy kod.' });
  }

  const user = store.users.find((u) => u.id === entry.userId);
  if (!user) {
    return res.status(400).json({ error: 'Nie znaleziono konta dla tego kodu.' });
  }

  user.emailVerified = true;
  entry.usedAt = new Date().toISOString();
  saveStore(store);

  return res.json({
    ok: true,
    user: publicUser(user, store),
    message: 'Adres e-mail został potwierdzony. Możesz się teraz zalogować.',
  });
});

router.post('/resend-verification', async (req, res, next) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const neutralMessage =
      'Jeśli konto oczekuje na potwierdzenie, wysłaliśmy nowy 6-cyfrowy kod.';

    if (!isValidEmail(email)) {
      return res.json({ ok: true, message: neutralMessage });
    }

    const store = loadStore();
    const user = store.users.find((u) => u.email && u.email.toLowerCase() === email);
    if (!user || user.emailVerified !== false) {
      return res.json({ ok: true, message: neutralMessage });
    }

    await issueVerificationCodeForUser(store, user);
    return res.json({ ok: true, message: neutralMessage });
  } catch (err) {
    return next(err);
  }
});

router.post('/accept-invitation', (req, res) => {
  const email = String(req.body?.email || '').trim().toLowerCase();
  const code = normalizeCode(req.body?.code);
  const rawUsername = req.body?.username !== undefined ? String(req.body.username).trim() : '';
  const password = String(req.body?.password || '');

  if (!isValidEmail(email) || !/^\d{6}$/.test(code)) {
    return res.status(400).json({ error: 'Podaj poprawny adres e-mail i 6-cyfrowy kod zaproszenia.' });
  }
  if (password.length < 6) {
    return res.status(400).json({ error: 'Hasło musi mieć co najmniej 6 znaków.' });
  }

  const store = loadStore();
  const invitation = [...store.invitations]
    .reverse()
    .find((inv) => inv.status === 'pending' && inv.email.toLowerCase() === email);

  if (!invitation) {
    const residentInvite = (store.apartmentInvitations || []).find(
      (inv) => inv.status === 'pending' && String(inv.email || '').toLowerCase() === email
    );
    if (residentInvite) {
      return res.status(400).json({
        code: 'RESIDENT_INVITE',
        error: `Ten kod dotyczy mieszkania ${residentInvite.apartmentNumber}, a nie konta zarządcy. Wejdź na /mieszkaniec i kliknij „Mam kod rejestracyjny do mieszkania”.`,
      });
    }
    return res.status(400).json({
      error: 'Nie znaleziono aktywnego zaproszenia dla tego adresu e-mail.',
    });
  }

  if (Date.now() > new Date(invitation.expiresAt).getTime()) {
    invitation.status = 'expired';
    invitation.updatedAt = new Date().toISOString();
    saveStore(store);
    return res.status(400).json({ error: 'Zaproszenie wygasło. Poproś administratora o ponowną wysyłkę.' });
  }

  if (invitation.attempts >= (invitation.maxAttempts ?? MAX_CODE_ATTEMPTS)) {
    invitation.status = 'expired';
    invitation.updatedAt = new Date().toISOString();
    saveStore(store);
    return res.status(400).json({ error: 'Przekroczono limit błędnych prób. Poproś o nowe zaproszenie.' });
  }

  if (!verifyVerificationCode('invitation', email, code, invitation.codeHash)) {
    invitation.attempts += 1;
    if (invitation.attempts >= (invitation.maxAttempts ?? MAX_CODE_ATTEMPTS)) {
      invitation.status = 'expired';
    }
    invitation.updatedAt = new Date().toISOString();
    saveStore(store);
    return res.status(400).json({ error: 'Nieprawidłowy 6-cyfrowy kod zaproszenia.' });
  }

  if (store.users.some((u) => u.email && u.email.toLowerCase() === email)) {
    return res.status(409).json({ error: 'Konto z tym adresem e-mail już istnieje.' });
  }

  let finalUsername = '';
  if (rawUsername) {
    if (!/^[a-zA-Z0-9._-]{3,32}$/.test(rawUsername)) {
      return res.status(400).json({
        error: 'Login musi mieć od 3 do 32 znaków (litery, cyfry, kropka, myślnik, podkreślenie).',
      });
    }
    if (store.users.some((u) => u.username.toLowerCase() === rawUsername.toLowerCase())) {
      return res.status(409).json({ error: `Login „${rawUsername}” jest już zajęty.` });
    }
    finalUsername = rawUsername;
  } else {
    finalUsername = deriveUniqueUsername(store, email);
  }

  const nowIso = new Date().toISOString();
  const newUser = {
    id: `usr-${crypto.randomUUID().slice(0, 8)}`,
    username: finalUsername,
    fullName: invitation.fullName,
    email: invitation.email,
    emailVerified: true,
    tokenVersion: 1,
    role: invitation.role,
    passwordHash: hashPassword(password),
    createdAt: nowIso,
  };

  store.users.push(newUser);
  invitation.status = 'accepted';
  invitation.acceptedAt = nowIso;
  invitation.updatedAt = nowIso;
  saveStore(store);

  const token = createSessionToken(newUser);
  setSessionCookie(res, token);

  return res.status(201).json({
    ok: true,
    authenticated: true,
    user: publicUser(newUser, store),
    token,
  });
});

function verifyApartmentRegistrationCode(store, { apartmentNumber, email, code, consumeOnMatch = false }) {
  const normalizedApt = normalizeApartmentNumber(apartmentNumber);
  if (!normalizedApt) {
    return { ok: false, status: 400, error: 'Podaj poprawny numer mieszkania w formacie klatka/lokal (np. 11/2).' };
  }

  const apartment = store.apartments.find((a) => a.number === normalizedApt);
  if (!apartment) {
    return { ok: false, status: 404, error: `Nie znaleziono profilu mieszkania ${normalizedApt}.` };
  }

  const existingOwner = Boolean(apartment.ownerUserId);
  if (existingOwner) {
    return {
      ok: false,
      status: 409,
      error: `Mieszkanie ${apartment.number} ma już aktywne konto właściciela. Zaloguj się e-mailem i hasłem.`,
    };
  }

  const cleanEmail = String(email || '').trim().toLowerCase();
  if (!isValidEmail(cleanEmail)) {
    return { ok: false, status: 400, error: 'Podaj poprawny adres e-mail.' };
  }

  const cleanCode = normalizeCode(code);
  if (!/^\d{6}$/.test(cleanCode)) {
    return { ok: false, status: 400, error: 'Podaj 6-cyfrowy kod rejestracyjny z wiadomości e-mail.' };
  }

  const invitation = [...store.apartmentInvitations]
    .reverse()
    .find(
      (inv) =>
        inv.apartmentId === apartment.id &&
        inv.status === 'pending' &&
        inv.email.toLowerCase() === cleanEmail
    );

  if (!invitation) {
    return {
      ok: false,
      status: 400,
      error: 'Nie znaleziono aktywnego kodu rejestracyjnego dla tego mieszkania i adresu e-mail.',
    };
  }

  const nowIso = new Date().toISOString();
  if (Date.now() > new Date(invitation.expiresAt).getTime()) {
    invitation.status = 'expired';
    invitation.updatedAt = nowIso;
    saveStore(store);
    return {
      ok: false,
      status: 400,
      error: 'Kod rejestracyjny wygasł. Poproś zarządcę o wysłanie nowego kodu.',
    };
  }

  if (invitation.attempts >= (invitation.maxAttempts ?? MAX_CODE_ATTEMPTS)) {
    invitation.status = 'expired';
    invitation.updatedAt = nowIso;
    saveStore(store);
    return {
      ok: false,
      status: 400,
      error: 'Przekroczono limit błędnych prób. Poproś zarządcę o nowy kod.',
    };
  }

  const codeTarget = `${apartment.id}:${cleanEmail}`;
  if (!verifyVerificationCode('resident_registration', codeTarget, cleanCode, invitation.codeHash)) {
    invitation.attempts += 1;
    if (invitation.attempts >= (invitation.maxAttempts ?? MAX_CODE_ATTEMPTS)) {
      invitation.status = 'expired';
    }
    invitation.updatedAt = nowIso;
    saveStore(store);
    return { ok: false, status: 400, error: 'Nieprawidłowy 6-cyfrowy kod rejestracyjny.' };
  }

  if (consumeOnMatch) {
    invitation.status = 'accepted';
    invitation.acceptedAt = nowIso;
    invitation.updatedAt = nowIso;
  }

  return { ok: true, apartment, invitation, email: cleanEmail };
}

router.post('/resident-verify-code', (req, res) => {
  const { apartmentNumber, email, code } = req.body || {};
  const store = loadStore();
  const check = verifyApartmentRegistrationCode(store, {
    apartmentNumber,
    email,
    code,
    consumeOnMatch: false,
  });

  if (!check.ok) {
    return res.status(check.status).json({ error: check.error });
  }

  const { apartment } = check;
  const existingUser = store.users.find(
    (u) => u.email && u.email.toLowerCase() === check.email
  );
  if (existingUser && existingUser.role !== 'mieszkaniec') {
    return res.status(409).json({
      error: 'Ten adres e-mail należy do konta zarządcy. Do konta mieszkańca użyj adresu prywatnego.',
    });
  }
  const existingAptNumbers = existingUser
    ? getUserApartments(store, existingUser.id).map((a) => a.number)
    : [];

  return res.json({
    ok: true,
    email: check.email,
    existingAccount: Boolean(existingUser),
    existingUser: existingUser
      ? {
          fullName: existingUser.fullName,
          apartmentNumbers: existingAptNumbers,
        }
      : null,
    apartment: {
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
    },
  });
});

router.post('/resident-register', (req, res) => {
  const {
    apartmentNumber,
    email,
    code,
    password,
    firstName,
    lastName,
    phone,
    displaySettings,
  } = req.body || {};

  const cleanPassword = String(password || '');
  const cleanFirstName = String(firstName || '').trim();
  const cleanLastName = String(lastName || '').trim();
  const cleanPhone = String(phone || '').trim();
  const phoneDigits = cleanPhone.replace(/\D/g, '');

  const store = loadStore();
  const check = verifyApartmentRegistrationCode(store, {
    apartmentNumber,
    email,
    code,
    consumeOnMatch: false,
  });

  if (!check.ok) {
    return res.status(check.status).json({ error: check.error });
  }

  const { apartment, invitation, email: cleanEmail } = check;
  const existingUser = store.users.find(
    (u) => u.email && u.email.toLowerCase() === cleanEmail
  );

  if (existingUser) {
    if (existingUser.role !== 'mieszkaniec') {
      return res.status(409).json({
        error: 'Ten adres e-mail jest już przypisany do konta zarządcy.',
      });
    }
    if (!cleanPassword || !verifyPassword(cleanPassword, existingUser.passwordHash)) {
      return res.status(401).json({
        error: 'Podaj aktualne hasło swojego konta mieszkańca, aby przypisać do niego kolejny lokal.',
      });
    }

    const nowIso = new Date().toISOString();
    apartment.ownerUserId = existingUser.id;
    apartment.claimedAt = nowIso;
    apartment.updatedAt = nowIso;
    syncUserApartmentRefs(store, existingUser);

    invitation.status = 'accepted';
    invitation.acceptedAt = nowIso;
    invitation.acceptedByUserId = existingUser.id;
    invitation.updatedAt = nowIso;

    for (const r of store.apartmentRequests || []) {
      if (r.apartmentId === apartment.id && r.status === 'pending') {
        r.status = r.email.toLowerCase() === cleanEmail ? 'approved' : 'closed';
        r.updatedAt = nowIso;
      }
    }

    saveStore(store);

    const token = createSessionToken(existingUser);
    setSessionCookie(res, token);

    return res.status(201).json({
      ok: true,
      authenticated: true,
      linkedExisting: true,
      user: publicUser(existingUser, store),
      apartment: {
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
      },
      token,
    });
  }

  if (cleanFirstName.length < 2 || cleanFirstName.length > 60) {
    return res.status(400).json({ error: 'Podaj imię (minimum 2 znaki).' });
  }
  if (cleanLastName.length < 2 || cleanLastName.length > 80) {
    return res.status(400).json({ error: 'Podaj nazwisko (minimum 2 znaki).' });
  }
  if (phoneDigits.length < 7 || phoneDigits.length > 15) {
    return res.status(400).json({ error: 'Podaj poprawny numer telefonu (7–15 cyfr).' });
  }
  if (cleanPassword.length < 6) {
    return res.status(400).json({ error: 'Hasło musi mieć co najmniej 6 znaków.' });
  }

  const baseUsername = `lokal_${apartment.staircase}_${apartment.unit}`;
  let finalUsername = baseUsername;
  let suffix = 1;
  while (store.users.some((u) => u.username.toLowerCase() === finalUsername.toLowerCase())) {
    finalUsername = `${baseUsername}_${suffix}`;
    suffix += 1;
  }

  const nowIso = new Date().toISOString();
  const cleanDisplay = sanitizeDisplaySettings(displaySettings);

  const newUser = {
    id: `usr-${crypto.randomUUID().slice(0, 8)}`,
    username: finalUsername,
    firstName: cleanFirstName,
    lastName: cleanLastName,
    fullName: `${cleanFirstName} ${cleanLastName}`,
    email: cleanEmail,
    phone: cleanPhone,
    emailVerified: true,
    tokenVersion: 1,
    role: 'mieszkaniec',
    apartmentIds: [apartment.id],
    apartmentId: apartment.id,
    apartmentNumber: apartment.number,
    displaySettings: cleanDisplay,
    passwordHash: hashPassword(cleanPassword),
    createdAt: nowIso,
  };

  store.users.push(newUser);
  apartment.ownerUserId = newUser.id;
  apartment.claimedAt = nowIso;
  apartment.updatedAt = nowIso;

  invitation.status = 'accepted';
  invitation.acceptedAt = nowIso;
  invitation.acceptedByUserId = newUser.id;
  invitation.updatedAt = nowIso;

  for (const r of store.apartmentRequests || []) {
    if (r.apartmentId === apartment.id && r.status === 'pending') {
      r.status = r.email.toLowerCase() === cleanEmail ? 'approved' : 'closed';
      r.updatedAt = nowIso;
    }
  }

  saveStore(store);

  const token = createSessionToken(newUser);
  setSessionCookie(res, token);

  return res.status(201).json({
    ok: true,
    authenticated: true,
    user: publicUser(newUser, store),
    apartment: {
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
    },
    token,
  });
});

export default router;

