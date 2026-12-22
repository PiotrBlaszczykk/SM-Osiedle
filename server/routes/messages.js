import crypto from 'node:crypto';
import { Router } from 'express';
import { requireAuth, requireRole } from '../auth.js';
import { sendMail } from '../mailer.js';
import {
  addResidentSseClient,
  broadcastNotification,
  broadcastToResident,
  removeResidentSseClient,
} from '../notifications.js';
import { getUserApartments, loadStore, saveStore } from '../store.js';

const ALLOWED_ALG = 'RSA-OAEP-256+AES-256-GCM';
const ALLOWED_KEY_ALG = 'RSA-OAEP-2048-SHA256';
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;
const FP16_RE = /^[a-f0-9]{16}$/;
const MAX_CIPHERTEXT_B64 = 65536;
const MAX_WRAPPED_KEY_B64 = 1024;

function isValidBase64(value) {
  return typeof value === 'string' && value.length > 0 && value.length % 4 === 0 && BASE64_RE.test(value);
}

function validateAndNormalizeSpki(rawSpki) {
  if (!isValidBase64(rawSpki) || rawSpki.length > 4096) {
    return { ok: false, error: 'Nieprawidłowy format klucza publicznego (oczekiwano Base64 SPKI).' };
  }
  const rawBuf = Buffer.from(rawSpki, 'base64');
  let keyObj;
  try {
    keyObj = crypto.createPublicKey({ key: rawBuf, format: 'der', type: 'spki' });
  } catch {
    return { ok: false, error: 'Klucz publiczny nie jest prawidłowym kluczem SPKI.' };
  }
  if (keyObj.asymmetricKeyType !== 'rsa') {
    return { ok: false, error: 'Wymagany jest klucz publiczny RSA.' };
  }
  const modulusLength = keyObj.asymmetricKeyDetails?.modulusLength || 0;
  if (modulusLength < 2048) {
    return { ok: false, error: 'Klucz RSA musi mieć długość co najmniej 2048 bitów.' };
  }
  const canonicalDer = keyObj.export({ format: 'der', type: 'spki' });
  const fingerprint = crypto.createHash('sha256').update(canonicalDer).digest('hex');
  return {
    ok: true,
    publicKeySpki: canonicalDer.toString('base64'),
    fingerprint,
    modulusLength,
  };
}

function publicKeyView(rec) {
  if (!rec) return null;
  return {
    userId: rec.userId,
    role: rec.role,
    algorithm: rec.algorithm || ALLOWED_KEY_ALG,
    publicKeySpki: rec.publicKeySpki,
    fingerprint: rec.fingerprint,
    createdAt: rec.createdAt,
    updatedAt: rec.updatedAt,
  };
}

function getKeyRecord(store, userId) {
  return (store.messageKeys || []).find((k) => k.userId === userId) || null;
}

function getManagerPublicKeys(store) {
  const managerIds = new Set(
    (store.users || [])
      .filter((u) => u.role === 'admin' || u.role === 'zarzadca')
      .map((u) => u.id)
  );
  return (store.messageKeys || [])
    .filter((k) => managerIds.has(k.userId))
    .map(publicKeyView)
    .sort((a, b) => a.userId.localeCompare(b.userId));
}

function upsertUserPublicKey(store, user, rawSpki, algorithm = ALLOWED_KEY_ALG) {
  const check = validateAndNormalizeSpki(rawSpki);
  if (!check.ok) return check;
  if (!Array.isArray(store.messageKeys)) store.messageKeys = [];
  const nowIso = new Date().toISOString();
  const existing = store.messageKeys.find((k) => k.userId === user.id);
  const safeAlg = algorithm === ALLOWED_KEY_ALG ? algorithm : ALLOWED_KEY_ALG;

  if (existing) {
    existing.role = user.role;
    existing.algorithm = safeAlg;
    existing.publicKeySpki = check.publicKeySpki;
    existing.fingerprint = check.fingerprint;
    existing.updatedAt = nowIso;
    saveStore(store);
    return { ok: true, key: publicKeyView(existing), rotated: true };
  }

  const record = {
    userId: user.id,
    role: user.role,
    algorithm: safeAlg,
    publicKeySpki: check.publicKeySpki,
    fingerprint: check.fingerprint,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  store.messageKeys.push(record);
  saveStore(store);
  return { ok: true, key: publicKeyView(record), rotated: false };
}

function validateEncryptedEnvelope(payload, { requiredUserIds = [], allowedUserIds = null } = {}) {
  if (!payload || payload.encrypted !== true) {
    return {
      ok: false,
      error: 'Wiadomości prywatne muszą być zaszyfrowane po stronie przeglądarki (E2EE RSA-OAEP + AES-256-GCM).',
      code: 'ENCRYPTION_REQUIRED',
    };
  }
  if (payload.alg !== ALLOWED_ALG) {
    return { ok: false, error: 'Nieobsługiwany algorytm szyfrowania.', code: 'UNSUPPORTED_ALG' };
  }
  if (!isValidBase64(payload.iv) || Buffer.from(payload.iv, 'base64').length !== 12) {
    return { ok: false, error: 'Nieprawidłowy wektor inicjalizujący IV.' };
  }
  if (!isValidBase64(payload.ciphertext) || payload.ciphertext.length > MAX_CIPHERTEXT_B64) {
    return { ok: false, error: 'Nieprawidłowy lub zbyt duży szyfrogram wiadomości.' };
  }
  const rawKeys = payload.encryptedKeys;
  if (!rawKeys || typeof rawKeys !== 'object' || Array.isArray(rawKeys)) {
    return { ok: false, error: 'Brak zaszyfrowanych kluczy odbiorców (encryptedKeys).' };
  }

  const sanitizedKeys = {};
  for (const [uid, slot] of Object.entries(rawKeys)) {
    if (!uid || typeof uid !== 'string') continue;
    if (allowedUserIds && !allowedUserIds.has(uid)) continue;
    if (!slot || typeof slot !== 'object' || !isValidBase64(slot.key) || slot.key.length > MAX_WRAPPED_KEY_B64) {
      return { ok: false, error: 'Nieprawidłowy zaszyfrowany klucz odbiorcy.' };
    }
    const keyBytes = Buffer.from(slot.key, 'base64').length;
    if (keyBytes < 128 || keyBytes > 1024) {
      return { ok: false, error: 'Nieprawidłowy rozmiar klucza RSA-OAEP.' };
    }
    const fp = typeof slot.fp === 'string' && FP16_RE.test(slot.fp.toLowerCase())
      ? slot.fp.toLowerCase()
      : null;
    if (!fp) {
      return { ok: false, error: 'Brak prawidłowego odcisku klucza odbiorcy (fp).' };
    }
    sanitizedKeys[uid] = { key: slot.key, fp };
  }

  for (const reqId of requiredUserIds) {
    if (!sanitizedKeys[reqId]) {
      return {
        ok: false,
        error: 'Brak kopii zaszyfrowanego klucza dla wymaganego uczestnika rozmowy.',
        code: 'MISSING_RECIPIENT_SLOT',
      };
    }
  }

  return {
    ok: true,
    envelope: {
      encrypted: true,
      alg: ALLOWED_ALG,
      iv: payload.iv,
      ciphertext: payload.ciphertext,
      encryptedKeys: sanitizedKeys,
    },
  };
}

function pushResidentNotification(store, { userId, type, title, message, relatedId = null }) {
  const nowIso = new Date().toISOString();
  const notification = {
    id: `rntf-${crypto.randomUUID().slice(0, 8)}`,
    userId,
    type,
    title,
    message,
    relatedId,
    read: false,
    createdAt: nowIso,
  };
  if (!Array.isArray(store.residentNotifications)) store.residentNotifications = [];
  store.residentNotifications.unshift(notification);
  const unreadCount = store.residentNotifications.filter((n) => n.userId === userId && !n.read).length;
  return { notification, unreadCount };
}

function safeLastMessageMeta(last) {
  if (!last) return null;
  if (last.encrypted) {
    return {
      id: last.id,
      encrypted: true,
      alg: last.alg,
      iv: last.iv,
      ciphertext: last.ciphertext,
      encryptedKeys: last.encryptedKeys,
      senderRole: last.senderRole,
      senderUserId: last.senderUserId,
      createdAt: last.createdAt,
    };
  }
  return {
    id: last.id,
    encrypted: false,
    subject: last.subject || '',
    snippet: String(last.body || '').slice(0, 120),
    senderRole: last.senderRole,
    senderUserId: last.senderUserId,
    createdAt: last.createdAt,
  };
}

// Manager/Admin router: /api/admin/messages (behind requireAuth + requireRole('admin', 'zarzadca'))
export const adminMessagesRouter = Router();

adminMessagesRouter.get('/keys', (req, res) => {
  const store = loadStore();
  return res.json({
    ownKey: publicKeyView(getKeyRecord(store, req.user.id)),
    managerKeys: getManagerPublicKeys(store),
  });
});

adminMessagesRouter.put('/keys', (req, res) => {
  const store = loadStore();
  const result = upsertUserPublicKey(store, req.user, req.body?.publicKeySpki, req.body?.algorithm);
  if (!result.ok) {
    return res.status(400).json({ error: result.error });
  }
  return res.json({
    ok: true,
    key: result.key,
    rotated: result.rotated,
    managerKeys: getManagerPublicKeys(store),
  });
});

adminMessagesRouter.get('/threads', (_req, res) => {
  const store = loadStore();
  const residents = (store.users || []).filter((u) => u.role === 'mieszkaniec');
  const allMessages = store.directMessages || [];

  const threads = residents.map((u) => {
    const apts = getUserApartments(store, u.id);
    const msgs = allMessages
      .filter((m) => m.residentUserId === u.id)
      .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    const last = msgs.length > 0 ? msgs[msgs.length - 1] : null;
    const unreadCount = msgs.filter((m) => m.senderRole === 'mieszkaniec' && !m.readByManager).length;
    const resKey = publicKeyView(getKeyRecord(store, u.id));

    return {
      residentUserId: u.id,
      fullName: u.fullName || `${u.firstName || ''} ${u.lastName || ''}`.trim() || u.email,
      email: u.email,
      phone: u.phone || '',
      apartmentNumbers: apts.map((a) => a.number),
      messageCount: msgs.length,
      unreadCount,
      publicKey: resKey,
      lastMessage: safeLastMessageMeta(last),
    };
  });

  threads.sort((a, b) => {
    if (a.unreadCount !== b.unreadCount) return b.unreadCount - a.unreadCount;
    const ta = a.lastMessage ? new Date(a.lastMessage.createdAt).getTime() : 0;
    const tb = b.lastMessage ? new Date(b.lastMessage.createdAt).getTime() : 0;
    if (ta !== tb) return tb - ta;
    return String(a.apartmentNumbers[0] || 'z').localeCompare(String(b.apartmentNumbers[0] || 'z'), 'pl', { numeric: true });
  });

  const totalUnread = threads.reduce((sum, t) => sum + t.unreadCount, 0);
  return res.json({
    threads,
    totalUnread,
    managerKeys: getManagerPublicKeys(store),
  });
});

adminMessagesRouter.get('/threads/:residentUserId', (req, res) => {
  const { residentUserId } = req.params;
  const store = loadStore();
  const resident = (store.users || []).find(
    (u) => u.id === residentUserId && u.role === 'mieszkaniec'
  );
  if (!resident) {
    return res.status(404).json({ error: 'Nie znaleziono konta mieszkańca.' });
  }

  let dirty = false;
  const messages = (store.directMessages || [])
    .filter((m) => m.residentUserId === resident.id)
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());

  for (const m of messages) {
    if (m.senderRole === 'mieszkaniec' && !m.readByManager) {
      m.readByManager = true;
      dirty = true;
    }
  }
  if (dirty) saveStore(store);

  const apts = getUserApartments(store, resident.id);
  return res.json({
    resident: {
      id: resident.id,
      fullName: resident.fullName || resident.email,
      email: resident.email,
      phone: resident.phone || '',
      apartmentNumbers: apts.map((a) => a.number),
    },
    residentPublicKey: publicKeyView(getKeyRecord(store, resident.id)),
    managerKeys: getManagerPublicKeys(store),
    messages,
  });
});

adminMessagesRouter.post('/threads/:residentUserId/invite-key', async (req, res) => {
  const { residentUserId } = req.params;
  const store = loadStore();
  const resident = (store.users || []).find(
    (u) => u.id === residentUserId && u.role === 'mieszkaniec'
  );
  if (!resident) {
    return res.status(404).json({ error: 'Nie znaleziono konta mieszkańca.' });
  }

  const push = pushResidentNotification(store, {
    userId: resident.id,
    type: 'dm_new',
    title: 'Włącz szyfrowane wiadomości prywatne',
    message: 'Zarządca chce wysłać Ci zaszyfrowaną wiadomość E2EE. Otwórz zakładkę „Wiadomości”, aby aktywować swój klucz.',
    relatedId: null,
  });
  saveStore(store);
  broadcastToResident(resident.id, {
    notification: push.notification,
    unreadCount: push.unreadCount,
  });

  let emailSent = false;
  if (req.body?.sendEmail && resident.email) {
    try {
      await sendMail({
        to: resident.email,
        type: 'direct_message',
        subject: 'SM „OSIEDLE” — Prośba o aktywację prywatnych wiadomości',
        text: [
          `Dzień dobry ${resident.firstName || resident.fullName || ''},`,
          '',
          'Zarządca chce rozpocząć z Tobą szyfrowaną rozmowę (end-to-end) w Panelu Mieszkańca.',
          'Zaloguj się do /mieszkaniec i otwórz zakładkę „Wiadomości”, aby Twoja przeglądarka wygenerowała klucz szyfrowania.',
        ].join('\n'),
      });
      emailSent = true;
    } catch {
      emailSent = false;
    }
  }

  return res.json({ ok: true, emailSent });
});

adminMessagesRouter.post('/threads/:residentUserId', async (req, res) => {
  const { residentUserId } = req.params;
  const relatedTicketId = req.body?.relatedTicketId ? String(req.body.relatedTicketId).trim().slice(0, 80) : null;
  const sendEmailCopy = Boolean(req.body?.sendEmailCopy);

  const store = loadStore();
  const resident = (store.users || []).find(
    (u) => u.id === residentUserId && u.role === 'mieszkaniec'
  );
  if (!resident) {
    return res.status(404).json({ error: 'Nie znaleziono konta mieszkańca.' });
  }

  const residentKey = getKeyRecord(store, resident.id);
  if (!residentKey) {
    return res.status(409).json({
      error: 'Mieszkaniec nie ma jeszcze aktywnego klucza szyfrowania E2EE. Musi choć raz otworzyć zakładkę „Wiadomości”.',
      code: 'RECIPIENT_KEY_MISSING',
    });
  }

  const managerKeys = getManagerPublicKeys(store);
  const allowedIds = new Set([resident.id, req.user.id, ...managerKeys.map((k) => k.userId)]);
  const checked = validateEncryptedEnvelope(req.body, {
    requiredUserIds: [resident.id, req.user.id],
    allowedUserIds: allowedIds,
  });
  if (!checked.ok) {
    return res.status(400).json({ error: checked.error, code: checked.code });
  }

  const nowIso = new Date().toISOString();
  const dm = {
    id: `dm-${crypto.randomUUID().slice(0, 8)}`,
    residentUserId: resident.id,
    senderUserId: req.user.id,
    senderRole: req.user.role,
    senderName: req.user.fullName || (req.user.role === 'admin' ? 'Administrator' : 'Zarządca'),
    ...checked.envelope,
    relatedTicketId,
    readByResident: false,
    readByManager: true,
    createdAt: nowIso,
  };

  if (!Array.isArray(store.directMessages)) store.directMessages = [];
  store.directMessages.push(dm);

  // Zero-knowledge notification: NO plaintext subject or body
  const push = pushResidentNotification(store, {
    userId: resident.id,
    type: 'dm_new',
    title: 'Nowa zaszyfrowana wiadomość od zarządcy',
    message: 'Treść jest zaszyfrowana (E2EE RSA-OAEP). Otwórz zakładkę „Wiadomości”, aby ją odszyfrować.',
    relatedId: dm.id,
  });

  saveStore(store);
  broadcastToResident(resident.id, {
    notification: push.notification,
    unreadCount: push.unreadCount,
    message: dm,
  });

  // Zero-knowledge email alert: NEVER sends decrypted content over email
  let emailSent = false;
  if (sendEmailCopy && resident.email) {
    try {
      await sendMail({
        to: resident.email,
        type: 'direct_message',
        subject: 'SM „OSIEDLE” — Nowa zaszyfrowana wiadomość prywatna',
        text: [
          `Dzień dobry ${resident.firstName || resident.fullName || ''},`,
          '',
          'Zarządca wysłał Ci nową zaszyfrowaną wiadomość prywatną w Panelu Mieszkańca.',
          'Ze względów prywatności jej treść nie jest przesyłana e-mailem.',
          '',
          'Zaloguj się do Panelu Mieszkańca (/mieszkaniec) → zakładka „Wiadomości”, aby ją odszyfrować.',
        ].join('\n'),
      });
      emailSent = true;
    } catch {
      emailSent = false;
    }
  }

  return res.status(201).json({ message: dm, emailSent });
});

// Resident router: /api/resident (strictly scoped to req.user.id)
export const residentMessagesRouter = Router();
const guardResident = [requireAuth, requireRole('mieszkaniec')];

residentMessagesRouter.get('/messages/keys', ...guardResident, (req, res) => {
  const store = loadStore();
  return res.json({
    ownKey: publicKeyView(getKeyRecord(store, req.user.id)),
    managerKeys: getManagerPublicKeys(store),
  });
});

residentMessagesRouter.put('/messages/keys', ...guardResident, (req, res) => {
  const store = loadStore();
  const result = upsertUserPublicKey(store, req.user, req.body?.publicKeySpki, req.body?.algorithm);
  if (!result.ok) {
    return res.status(400).json({ error: result.error });
  }
  return res.json({
    ok: true,
    key: result.key,
    rotated: result.rotated,
    managerKeys: getManagerPublicKeys(store),
  });
});

residentMessagesRouter.get('/messages', ...guardResident, (req, res) => {
  const store = loadStore();
  const messages = (store.directMessages || [])
    .filter((m) => m.residentUserId === req.user.id)
    .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
  const unreadCount = messages.filter((m) => m.senderRole !== 'mieszkaniec' && !m.readByResident).length;
  return res.json({
    messages,
    unreadCount,
    ownKey: publicKeyView(getKeyRecord(store, req.user.id)),
    managerKeys: getManagerPublicKeys(store),
  });
});

residentMessagesRouter.post('/messages/read', ...guardResident, (req, res) => {
  const store = loadStore();
  let dirty = false;
  for (const m of store.directMessages || []) {
    if (m.residentUserId === req.user.id && m.senderRole !== 'mieszkaniec' && !m.readByResident) {
      m.readByResident = true;
      dirty = true;
    }
  }
  for (const n of store.residentNotifications || []) {
    if (n.userId === req.user.id && n.type === 'dm_new' && !n.read) {
      n.read = true;
      dirty = true;
    }
  }
  if (dirty) saveStore(store);
  const unreadCount = (store.residentNotifications || []).filter(
    (n) => n.userId === req.user.id && !n.read
  ).length;
  return res.json({ ok: true, unreadCount });
});

residentMessagesRouter.post('/messages', ...guardResident, (req, res) => {
  const relatedTicketId = req.body?.relatedTicketId ? String(req.body.relatedTicketId).trim().slice(0, 80) : null;

  const store = loadStore();
  const managerKeys = getManagerPublicKeys(store);
  if (managerKeys.length === 0) {
    return res.status(409).json({
      error: 'Zarządca nie ma jeszcze aktywnego klucza szyfrowania E2EE. Poproś zarząd o otwarcie zakładki „Wiadomości”.',
      code: 'RECIPIENT_KEY_MISSING',
    });
  }

  const allowedIds = new Set([req.user.id, ...managerKeys.map((k) => k.userId)]);
  const checked = validateEncryptedEnvelope(req.body, {
    requiredUserIds: [req.user.id],
    allowedUserIds: allowedIds,
  });
  if (!checked.ok) {
    return res.status(400).json({ error: checked.error, code: checked.code });
  }

  // Require at least one manager key to receive the wrapped AES key
  const hasManagerSlot = managerKeys.some((mk) => Boolean(checked.envelope.encryptedKeys[mk.userId]));
  if (!hasManagerSlot) {
    return res.status(400).json({
      error: 'Wiadomość musi być zaszyfrowana dla co najmniej jednego klucza zarządcy.',
      code: 'MISSING_RECIPIENT_SLOT',
    });
  }

  const apts = getUserApartments(store, req.user.id);
  const aptLabel = apts.map((a) => a.number).join(', ');
  const nowIso = new Date().toISOString();

  const dm = {
    id: `dm-${crypto.randomUUID().slice(0, 8)}`,
    residentUserId: req.user.id,
    senderUserId: req.user.id,
    senderRole: 'mieszkaniec',
    senderName: req.user.fullName || req.user.email,
    ...checked.envelope,
    relatedTicketId,
    readByResident: true,
    readByManager: false,
    createdAt: nowIso,
  };

  if (!Array.isArray(store.directMessages)) store.directMessages = [];
  store.directMessages.push(dm);

  // Zero-knowledge manager notification: NO plaintext body
  const notification = {
    id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
    type: 'dm_new',
    title: `Zaszyfrowana wiadomość${aptLabel ? ` · lokal ${aptLabel}` : ''}`,
    message: `${dm.senderName} wysłał(a) nową wiadomość E2EE. Otwórz rozmowę, aby ją odszyfrować.`,
    residentUserId: req.user.id,
    read: false,
    isDemo: false,
    createdAt: nowIso,
  };

  store.notifications.unshift(notification);
  saveStore(store);

  const unreadCount = store.notifications.filter((n) => !n.read).length;
  broadcastNotification({ notification, unreadCount, directMessage: dm });

  return res.status(201).json({ message: dm });
});

residentMessagesRouter.get('/notifications', ...guardResident, (req, res) => {
  const store = loadStore();
  const notifications = (store.residentNotifications || [])
    .filter((n) => n.userId === req.user.id)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  const unreadCount = notifications.filter((n) => !n.read).length;
  return res.json({ notifications, unreadCount });
});

residentMessagesRouter.post('/notifications/read', ...guardResident, (req, res) => {
  const { id, all } = req.body || {};
  const store = loadStore();

  if (id && !all) {
    const item = (store.residentNotifications || []).find(
      (n) => n.id === String(id) && n.userId === req.user.id
    );
    if (!item) {
      return res.status(404).json({ error: 'Nie znaleziono powiadomienia.' });
    }
    item.read = true;
  } else {
    for (const item of store.residentNotifications || []) {
      if (item.userId === req.user.id) item.read = true;
    }
  }

  saveStore(store);
  const unreadCount = (store.residentNotifications || []).filter(
    (n) => n.userId === req.user.id && !n.read
  ).length;
  return res.json({ ok: true, unreadCount });
});

residentMessagesRouter.get('/notifications/stream', ...guardResident, (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const store = loadStore();
  const unreadCount = (store.residentNotifications || []).filter(
    (n) => n.userId === req.user.id && !n.read
  ).length;
  res.write(`event: connected\ndata: ${JSON.stringify({ unreadCount })}\n\n`);

  addResidentSseClient(req.user.id, res);
  const keepalive = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(keepalive);
      removeResidentSseClient(req.user.id, res);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(keepalive);
    removeResidentSseClient(req.user.id, res);
  });
});
