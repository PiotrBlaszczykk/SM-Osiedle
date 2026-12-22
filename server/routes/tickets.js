import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { getAuthenticatedUser, requireAuth, requireRole } from '../auth.js';
import {
  TICKETS_UPLOADS_DIR,
  computeTicketDisplayPreview,
  ensureTicketUploadsDir,
  getUserApartments,
  loadStore,
  normalizeApartmentNumber,
  sanitizeDisplaySettings,
  saveStore,
} from '../store.js';
import {
  addSseClient,
  broadcastNotification,
  broadcastToResident,
  removeSseClient,
} from '../notifications.js';
import {
  TICKET_CATEGORIES,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  computeTicketCounts,
  filterAndSortTickets,
  mapLegacyStatus,
  nextTicketNumber,
  parseInputCategory,
  parseInputPriority,
  parseInputStatus,
  serializeComment,
  serializeTicket,
} from '../tickets.js';

const MAX_FILES = 5;
const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB

const ALLOWED_MIMES = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['image/gif', '.gif'],
  ['application/pdf', '.pdf'],
  ['application/msword', '.doc'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.docx'],
  ['application/vnd.ms-excel', '.xls'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.xlsx'],
  ['text/plain', '.txt'],
]);

const INLINE_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'text/plain',
]);

function sanitizeOriginalFilename(rawName) {
  const base = path.basename(String(rawName || 'plik'));
  return base.replace(/[\r\n"\\<>|?*]/g, '_').slice(0, 140) || 'plik';
}

function removeTicketFile(storedName) {
  if (!storedName) return;
  const safeName = path.basename(String(storedName));
  const fullPath = path.join(TICKETS_UPLOADS_DIR, safeName);
  try {
    if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
  } catch {
    // ignore cleanup error
  }
}

const ticketStorage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureTicketUploadsDir();
    cb(null, TICKETS_UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const ext =
      ALLOWED_MIMES.get(file.mimetype) ||
      path.extname(file.originalname || '').toLowerCase().slice(0, 10) ||
      '';
    const safeExt = /^\.[a-z0-9]+$/.test(ext) ? ext : '';
    cb(null, `tatt-${crypto.randomUUID()}${safeExt}`);
  },
});

const uploadTicketFiles = multer({
  storage: ticketStorage,
  limits: {
    fileSize: MAX_FILE_BYTES,
    files: MAX_FILES,
  },
  fileFilter: (_req, file, cb) => {
    if (file.fieldname !== 'files' && file.fieldname !== 'attachments') {
      return cb(new Error('UNEXPECTED_FILE_FIELD'));
    }
    if (!ALLOWED_MIMES.has(file.mimetype)) {
      return cb(new Error('INVALID_FILE_TYPE'));
    }
    return cb(null, true);
  },
});

function getUploadedTicketFiles(req) {
  const list = [];
  if (req.files && typeof req.files === 'object') {
    for (const arr of Object.values(req.files)) {
      if (Array.isArray(arr)) list.push(...arr);
    }
  }
  return list;
}

function cleanupUploadedTicketFiles(req) {
  for (const f of getUploadedTicketFiles(req)) {
    removeTicketFile(f.filename);
  }
}

function parseTicketMultipartIfNeeded(req, res, next) {
  const ct = String(req.headers['content-type'] || '');
  if (!ct.toLowerCase().includes('multipart/form-data')) {
    return next();
  }
  uploadTicketFiles.fields([
    { name: 'files', maxCount: MAX_FILES },
    { name: 'attachments', maxCount: MAX_FILES },
  ])(req, res, (err) => {
    if (!err) {
      const all = getUploadedTicketFiles(req);
      if (all.length > MAX_FILES) {
        cleanupUploadedTicketFiles(req);
        return res.status(400).json({
          error: `Maksymalnie ${MAX_FILES} załączników w jednym wpisie.`,
        });
      }
      return next();
    }
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'Plik przekracza dozwolony rozmiar (maks. 10 MB).' });
    }
    if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE' || err.message === 'UNEXPECTED_FILE_FIELD') {
      return res.status(400).json({
        error: `Maksymalnie ${MAX_FILES} załączników (pole „files”).`,
      });
    }
    if (err.message === 'INVALID_FILE_TYPE') {
      return res.status(400).json({
        error: 'Niedozwolony format pliku. Dozwolone: JPG, PNG, WEBP, GIF, PDF, DOC, DOCX, XLS, XLSX, TXT.',
      });
    }
    return res.status(400).json({ error: 'Błąd przesyłania załączników.' });
  });
}

function buildStoredAttachments(req, nowIso) {
  return getUploadedTicketFiles(req).map((f) => ({
    id: `tatt-${crypto.randomUUID().slice(0, 8)}`,
    fileName: sanitizeOriginalFilename(f.originalname),
    storedName: f.filename,
    mimeType: f.mimetype,
    size: f.size,
    uploadedAt: nowIso,
  }));
}

function pushResidentTicketNotification(store, { userId, type, title, message, ticketId, nowIso }) {
  if (!userId) return null;
  if (!Array.isArray(store.residentNotifications)) store.residentNotifications = [];
  const notification = {
    id: `rntf-${crypto.randomUUID().slice(0, 8)}`,
    userId,
    type,
    title,
    message,
    relatedId: ticketId,
    read: false,
    createdAt: nowIso,
  };
  store.residentNotifications.unshift(notification);
  const unreadCount = store.residentNotifications.filter(
    (n) => n.userId === userId && !n.read
  ).length;
  return { notification, unreadCount };
}

function removeAllFilesForTicket(ticket) {
  for (const att of ticket.attachments || []) {
    removeTicketFile(att.storedName);
  }
  for (const c of ticket.comments || []) {
    for (const att of c.attachments || []) {
      removeTicketFile(att.storedName);
    }
  }
}

// ============================================================================
// 1. ADMIN / MANAGER ROUTER (/api/admin)
// Already mounted under requireAuth + requireRole('admin', 'zarzadca')
// ============================================================================
const router = Router();

const SIMULATED_POOL = [
  {
    title: 'Nieszczelne drzwi wejściowe na klatkę nr 2',
    description: 'Samozamykacz w drzwiach wejściowych nie domyka skrzydła, przez co na klatce jest zimno.',
    location: 'ul. Osiedle 2 (klatka schodowa)',
    category: 'usterka',
    priority: 'sredni',
    reporterName: 'Tomasz Majewski',
    reporterContact: '602 441 908',
  },
  {
    title: 'Zapchana studzienka deszczowa przy garażach',
    description: 'Po ostatnich opadach stoi woda przed środkowym rzędem garaży, kratka wymaga oczyszczenia.',
    location: 'Rząd garaży — plac manewrowy',
    category: 'usterka',
    priority: 'pilny',
    reporterName: 'Beata Kaczmarek',
    reporterContact: '694 118 220',
  },
  {
    title: 'Prośba o korektę liczby osób do opłaty za śmieci',
    description: 'Od przyszłego miesiąca w lokalu będą zamieszkiwać 2 osoby zamiast 3. Proszę o aktualizację deklaracji.',
    location: 'ul. Osiedle 6 m. 4',
    category: 'wniosek',
    priority: 'niski',
    reporterName: 'Paweł Lewandowski',
    reporterContact: 'pawel.lew@example.pl',
  },
  {
    title: 'Zbyt słabe grzanie grzejnika w pokoju dziennym',
    description: 'Grzejnik od strony zachodniej jest letni mimo ustawienia termostatu na 5 — prawdopodobnie zapowietrzony pion.',
    location: 'ul. Osiedle 9 m. 11',
    category: 'usterka',
    priority: 'wysoki',
    reporterName: 'Grażyna Dąbrowska',
    reporterContact: '609 331 745',
  },
  {
    title: 'Pytanie o termin przeglądu kominiarskiego',
    description: 'Czy w tym miesiącu planowany jest roczny przegląd przewodów wentylacyjnych w bloku nr 3?',
    location: 'ul. Osiedle 7 m. 2',
    category: 'pytanie',
    priority: 'niski',
    reporterName: 'Karolina Wójcik',
    reporterContact: '512 904 311',
  },
];

let simCounter = 0;

router.get('/tickets', (req, res) => {
  const store = loadStore();
  const counts = computeTicketCounts(store.tickets);
  const tickets = filterAndSortTickets(store.tickets, req.query, { forResident: false });
  return res.json({ tickets, counts });
});

router.get('/tickets/:id', (req, res) => {
  const store = loadStore();
  const ticket = (store.tickets || []).find((t) => t.id === req.params.id);
  if (!ticket) {
    return res.status(404).json({ error: 'Nie znaleziono zgłoszenia.' });
  }
  return res.json({ ticket: serializeTicket(ticket, { forResident: false }) });
});

router.patch('/tickets/:id', (req, res) => {
  const { id } = req.params;
  const { status, priority, category, managerNote } = req.body || {};
  const store = loadStore();
  const ticket = (store.tickets || []).find((t) => t.id === id);
  if (!ticket) {
    return res.status(404).json({ error: 'Nie znaleziono zgłoszenia.' });
  }

  const prevStatus = mapLegacyStatus(ticket.status);

  if (status !== undefined) {
    const parsedStatus = parseInputStatus(status);
    if (!parsedStatus) {
      return res.status(400).json({
        error: 'Nieprawidłowy status. Dozwolone: nowe, zaplanowane, w_trakcie, gotowe, bez_rozwiazania.',
      });
    }
    ticket.status = parsedStatus;
  }

  if (priority !== undefined) {
    const parsedPriority = parseInputPriority(priority);
    if (!parsedPriority) {
      return res.status(400).json({
        error: 'Nieprawidłowa pilność. Dozwolone: niski, sredni, wysoki, pilny.',
      });
    }
    ticket.priority = parsedPriority;
  }

  if (category !== undefined) {
    const parsedCategory = parseInputCategory(category);
    if (!parsedCategory) {
      return res.status(400).json({
        error: 'Nieprawidłowa kategoria. Dozwolone: usterka, pytanie, wniosek, inne.',
      });
    }
    ticket.category = parsedCategory;
  }

  if (managerNote !== undefined) {
    ticket.managerNote = String(managerNote).trim().slice(0, 4000);
  }

  const nowIso = new Date().toISOString();
  ticket.updatedAt = nowIso;

  const statusChanged = ticket.status !== prevStatus;
  let residentPush = null;

  if (statusChanged) {
    if (!Array.isArray(ticket.comments)) ticket.comments = [];
    const managerName =
      req.user.fullName ||
      req.user.username ||
      (req.user.role === 'admin' ? 'Administrator' : 'Zarządca');

    ticket.comments.push({
      id: `tcmt-${crypto.randomUUID().slice(0, 8)}`,
      type: 'status_change',
      authorRole: req.user.role,
      authorName: managerName,
      authorUserId: req.user.id,
      body: `Zmieniono status: ${TICKET_STATUSES[prevStatus] || prevStatus} → ${TICKET_STATUSES[ticket.status] || ticket.status}`,
      statusFrom: prevStatus,
      statusTo: ticket.status,
      attachments: [],
      createdAt: nowIso,
    });
    ticket.lastActivityAt = nowIso;

    if (ticket.createdByUserId) {
      const statusLabel = TICKET_STATUSES[ticket.status] || ticket.status;
      residentPush = pushResidentTicketNotification(store, {
        userId: ticket.createdByUserId,
        type: 'ticket_status',
        title: `Zgłoszenie ${ticket.ticketNumber}: ${statusLabel}`,
        message: `Zmieniono status zgłoszenia „${ticket.title}” na: ${statusLabel}.`,
        ticketId: ticket.id,
        nowIso,
      });
    }
  }

  saveStore(store);

  if (residentPush) {
    broadcastToResident(ticket.createdByUserId, {
      notification: residentPush.notification,
      unreadCount: residentPush.unreadCount,
      ticket: serializeTicket(ticket, { forResident: true }),
    });
  }

  return res.json({ ticket: serializeTicket(ticket, { forResident: false }) });
});

router.post('/tickets/:id/comments', parseTicketMultipartIfNeeded, (req, res) => {
  const store = loadStore();
  const ticket = (store.tickets || []).find((t) => t.id === req.params.id);
  if (!ticket) {
    cleanupUploadedTicketFiles(req);
    return res.status(404).json({ error: 'Nie znaleziono zgłoszenia.' });
  }

  const body = String(req.body?.body || '').trim();
  const rawStatus = req.body?.status;
  const uploadedFiles = getUploadedTicketFiles(req);

  if (body.length > 4000) {
    cleanupUploadedTicketFiles(req);
    return res.status(400).json({ error: 'Komentarz nie może przekraczać 4000 znaków.' });
  }
  if (!body && uploadedFiles.length === 0) {
    cleanupUploadedTicketFiles(req);
    return res.status(400).json({ error: 'Wpisz treść komentarza lub dodaj załącznik.' });
  }

  let nextStatus = null;
  if (rawStatus !== undefined && rawStatus !== null && String(rawStatus).trim() !== '') {
    nextStatus = parseInputStatus(rawStatus);
    if (!nextStatus) {
      cleanupUploadedTicketFiles(req);
      return res.status(400).json({
        error: 'Nieprawidłowy status. Dozwolone: nowe, zaplanowane, w_trakcie, gotowe, bez_rozwiazania.',
      });
    }
  }

  const nowIso = new Date().toISOString();
  const managerName =
    req.user.fullName ||
    req.user.username ||
    (req.user.role === 'admin' ? 'Administrator' : 'Zarządca');

  if (!Array.isArray(ticket.comments)) ticket.comments = [];
  const storedAttachments = buildStoredAttachments(req, nowIso);

  const comment = {
    id: `tcmt-${crypto.randomUUID().slice(0, 8)}`,
    type: 'comment',
    authorRole: req.user.role,
    authorName: managerName,
    authorUserId: req.user.id,
    body,
    attachments: storedAttachments,
    createdAt: nowIso,
  };
  ticket.comments.push(comment);

  const prevStatus = mapLegacyStatus(ticket.status);
  const statusChanged = Boolean(nextStatus && nextStatus !== prevStatus);
  if (statusChanged) {
    ticket.status = nextStatus;
    const statusIso = new Date(Date.now() + 1).toISOString();
    ticket.comments.push({
      id: `tcmt-${crypto.randomUUID().slice(0, 8)}`,
      type: 'status_change',
      authorRole: req.user.role,
      authorName: managerName,
      authorUserId: req.user.id,
      body: `Zmieniono status: ${TICKET_STATUSES[prevStatus] || prevStatus} → ${TICKET_STATUSES[nextStatus] || nextStatus}`,
      statusFrom: prevStatus,
      statusTo: nextStatus,
      attachments: [],
      createdAt: statusIso,
    });
    ticket.updatedAt = statusIso;
    ticket.lastActivityAt = statusIso;
  } else {
    ticket.updatedAt = nowIso;
    ticket.lastActivityAt = nowIso;
  }

  let residentPush = null;
  if (ticket.createdByUserId) {
    const preview = body
      ? body.slice(0, 140)
      : `Dodano załącznik (${storedAttachments.length})`;
    const statusSuffix = statusChanged
      ? ` · status: ${TICKET_STATUSES[ticket.status] || ticket.status}`
      : '';
    residentPush = pushResidentTicketNotification(store, {
      userId: ticket.createdByUserId,
      type: 'ticket_comment',
      title: `Odpowiedź w zgłoszeniu ${ticket.ticketNumber}${statusSuffix}`,
      message: `${ticket.title} — ${preview}`,
      ticketId: ticket.id,
      nowIso,
    });
  }

  saveStore(store);

  if (residentPush) {
    broadcastToResident(ticket.createdByUserId, {
      notification: residentPush.notification,
      unreadCount: residentPush.unreadCount,
      ticket: serializeTicket(ticket, { forResident: true }),
    });
  }

  return res.status(201).json({
    comment: serializeComment(ticket.id, comment),
    ticket: serializeTicket(ticket, { forResident: false }),
  });
});

router.delete('/tickets/:id', (req, res) => {
  const store = loadStore();
  const idx = (store.tickets || []).findIndex((t) => t.id === req.params.id);
  if (idx === -1) {
    return res.status(404).json({ error: 'Nie znaleziono zgłoszenia.' });
  }
  const [removed] = store.tickets.splice(idx, 1);
  removeAllFilesForTicket(removed);

  if (Array.isArray(store.notifications)) {
    store.notifications = store.notifications.filter((n) => n.ticketId !== removed.id);
  }
  if (Array.isArray(store.residentNotifications)) {
    store.residentNotifications = store.residentNotifications.filter(
      (n) => n.relatedId !== removed.id
    );
  }

  saveStore(store);
  return res.json({ ok: true, id: removed.id });
});

router.post('/tickets/simulate', (_req, res) => {
  const store = loadStore();
  const template = SIMULATED_POOL[simCounter % SIMULATED_POOL.length];
  simCounter += 1;

  const nowIso = new Date().toISOString();
  const ticketNumber = nextTicketNumber(store);
  const ticket = {
    id: `tkt-${crypto.randomUUID().slice(0, 8)}`,
    ticketNumber,
    ...template,
    status: 'nowe',
    managerNote: '',
    attachments: [],
    comments: [],
    isDemo: true,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastActivityAt: nowIso,
  };

  const prioLabel = TICKET_PRIORITIES[ticket.priority] || ticket.priority;
  const notification = {
    id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
    type: 'ticket_new',
    title: `Nowe zgłoszenie ${ticketNumber} (${prioLabel})`,
    message: `${ticket.location} — ${ticket.title}`,
    ticketId: ticket.id,
    read: false,
    isDemo: true,
    createdAt: nowIso,
  };

  store.tickets.unshift(ticket);
  store.notifications.unshift(notification);
  saveStore(store);

  const serialized = serializeTicket(ticket, { forResident: false });
  const unreadCount = store.notifications.filter((n) => !n.read).length;
  broadcastNotification({ notification, ticket: serialized, unreadCount });

  return res.status(201).json({ ticket: serialized, notification, unreadCount });
});

router.get('/notifications', (_req, res) => {
  const store = loadStore();
  const notifications = [...store.notifications].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
  const unreadCount = notifications.filter((n) => !n.read).length;
  return res.json({ notifications, unreadCount });
});

router.post('/notifications/read', (req, res) => {
  const { id, all } = req.body || {};
  const store = loadStore();

  if (id && !all) {
    const item = store.notifications.find((n) => n.id === String(id));
    if (!item) {
      return res.status(404).json({ error: 'Nie znaleziono powiadomienia.' });
    }
    item.read = true;
  } else {
    for (const item of store.notifications) {
      item.read = true;
    }
  }

  saveStore(store);
  const unreadCount = store.notifications.filter((n) => !n.read).length;
  return res.json({ ok: true, unreadCount });
});

router.get('/notifications/stream', (req, res) => {
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders?.();

  const store = loadStore();
  const unreadCount = store.notifications.filter((n) => !n.read).length;
  res.write(`event: connected\ndata: ${JSON.stringify({ unreadCount })}\n\n`);

  addSseClient(res);
  const keepalive = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(keepalive);
      removeSseClient(res);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(keepalive);
    removeSseClient(res);
  });
});

export default router;

// ============================================================================
// 2. RESIDENT TICKETS ROUTER (/api/resident/tickets)
// Strict isolation by req.user.id; NEVER exposes managerNote!
// ============================================================================
export const residentTicketsRouter = Router();
residentTicketsRouter.use(requireAuth, requireRole('mieszkaniec'));

residentTicketsRouter.get('/', (req, res) => {
  const store = loadStore();
  const ownTickets = (store.tickets || []).filter((t) => t.createdByUserId === req.user.id);
  const counts = computeTicketCounts(ownTickets);
  const tickets = filterAndSortTickets(ownTickets, req.query, { forResident: true });
  return res.json({ tickets, counts });
});

residentTicketsRouter.get('/:id', (req, res) => {
  const store = loadStore();
  const ticket = (store.tickets || []).find((t) => t.id === req.params.id);
  if (!ticket) {
    return res.status(404).json({ error: 'Nie znaleziono zgłoszenia.' });
  }
  if (ticket.createdByUserId !== req.user.id) {
    return res.status(403).json({ error: 'Brak dostępu do tego zgłoszenia.' });
  }
  return res.json({ ticket: serializeTicket(ticket, { forResident: true }) });
});

residentTicketsRouter.post('/', parseTicketMultipartIfNeeded, (req, res) => {
  const title = String(req.body?.title || '').trim();
  const description = String(req.body?.description || '').trim();
  const category = parseInputCategory(req.body?.category, { defaultValue: 'usterka' });
  const priority = parseInputPriority(req.body?.priority, { defaultValue: 'sredni' });
  const customLocation = String(req.body?.location || '').trim().slice(0, 160);
  const rawApt = req.body?.apartmentCode ?? req.body?.apartmentNumber ?? '';
  const requestedAptNumber = rawApt ? normalizeApartmentNumber(String(rawApt).replace('-', '/')) : null;

  if (title.length < 3 || title.length > 140) {
    cleanupUploadedTicketFiles(req);
    return res.status(400).json({ error: 'Temat zgłoszenia musi mieć od 3 do 140 znaków.' });
  }
  if (description.length < 5 || description.length > 4000) {
    cleanupUploadedTicketFiles(req);
    return res.status(400).json({ error: 'Opis zgłoszenia musi mieć od 5 do 4000 znaków.' });
  }
  if (!category) {
    cleanupUploadedTicketFiles(req);
    return res.status(400).json({
      error: 'Nieprawidłowa kategoria zgłoszenia. Dozwolone: usterka, pytanie, wniosek, inne.',
    });
  }
  if (!priority) {
    cleanupUploadedTicketFiles(req);
    return res.status(400).json({
      error: 'Nieprawidłowa pilność zgłoszenia. Dozwolone: niski, sredni, wysoki, pilny.',
    });
  }

  const store = loadStore();
  const userApts = getUserApartments(store, req.user.id);
  let selectedApt = userApts[0] || null;
  if (rawApt && String(rawApt).trim() !== '') {
    const match = userApts.find(
      (a) => a.number === requestedAptNumber || a.number === String(rawApt).trim()
    );
    if (!match) {
      cleanupUploadedTicketFiles(req);
      return res.status(403).json({ error: 'Wybrany lokal nie jest przypisany do Twojego konta.' });
    }
    selectedApt = match;
  }

  const displaySettings = sanitizeDisplaySettings(req.user.displaySettings);
  const aptLabel = selectedApt ? selectedApt.number : '';
  const reporterDisplay = computeTicketDisplayPreview(
    { ...req.user, displaySettings },
    aptLabel
  );
  const reporterContact =
    (displaySettings.showPhone && req.user.phone) ||
    (displaySettings.showEmail && req.user.email) ||
    (aptLabel ? `lokal ${aptLabel}` : 'Panel Mieszkańca');

  const nowIso = new Date().toISOString();
  const ticketNumber = nextTicketNumber(store);
  const attachments = buildStoredAttachments(req, nowIso);

  const ticket = {
    id: `tkt-${crypto.randomUUID().slice(0, 8)}`,
    ticketNumber,
    title,
    description,
    location: customLocation || (aptLabel ? `ul. Osiedle ${aptLabel}` : 'Osiedle Lasowice Wielkie'),
    category,
    priority,
    status: 'nowe',
    managerNote: '',
    reporterName: reporterDisplay,
    reporterContact,
    createdByUserId: req.user.id,
    apartmentId: selectedApt?.id || null,
    apartmentNumber: selectedApt?.number || null,
    attachments,
    comments: [],
    isDemo: false,
    createdAt: nowIso,
    updatedAt: nowIso,
    lastActivityAt: nowIso,
  };

  const catLabel = TICKET_CATEGORIES[category] || category;
  const prioLabel = TICKET_PRIORITIES[priority] || priority;
  const notification = {
    id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
    type: 'ticket_new',
    title: `Nowe zgłoszenie ${ticketNumber}${aptLabel ? ` · lokal ${aptLabel}` : ''} (${catLabel}, ${prioLabel})`,
    message: `${ticket.location} — ${ticket.title}`,
    ticketId: ticket.id,
    residentUserId: req.user.id,
    read: false,
    isDemo: false,
    createdAt: nowIso,
  };

  store.tickets.unshift(ticket);
  store.notifications.unshift(notification);
  saveStore(store);

  const unreadCount = store.notifications.filter((n) => !n.read).length;
  broadcastNotification({
    notification,
    ticket: serializeTicket(ticket, { forResident: false }),
    unreadCount,
  });

  return res.status(201).json({
    ticket: serializeTicket(ticket, { forResident: true }),
  });
});

residentTicketsRouter.post('/:id/comments', parseTicketMultipartIfNeeded, (req, res) => {
  const store = loadStore();
  const ticket = (store.tickets || []).find((t) => t.id === req.params.id);
  if (!ticket) {
    cleanupUploadedTicketFiles(req);
    return res.status(404).json({ error: 'Nie znaleziono zgłoszenia.' });
  }
  if (ticket.createdByUserId !== req.user.id) {
    cleanupUploadedTicketFiles(req);
    return res.status(403).json({ error: 'Brak dostępu do tego zgłoszenia.' });
  }

  const body = String(req.body?.body || '').trim();
  const uploadedFiles = getUploadedTicketFiles(req);

  if (body.length > 4000) {
    cleanupUploadedTicketFiles(req);
    return res.status(400).json({ error: 'Komentarz nie może przekraczać 4000 znaków.' });
  }
  if (!body && uploadedFiles.length === 0) {
    cleanupUploadedTicketFiles(req);
    return res.status(400).json({ error: 'Wpisz treść komentarza lub dodaj załącznik.' });
  }

  const nowIso = new Date().toISOString();
  if (!Array.isArray(ticket.comments)) ticket.comments = [];
  const storedAttachments = buildStoredAttachments(req, nowIso);

  const comment = {
    id: `tcmt-${crypto.randomUUID().slice(0, 8)}`,
    type: 'comment',
    authorRole: 'mieszkaniec',
    authorName: ticket.reporterName || req.user.fullName || 'Mieszkaniec',
    authorUserId: req.user.id,
    body,
    attachments: storedAttachments,
    createdAt: nowIso,
  };
  ticket.comments.push(comment);
  ticket.updatedAt = nowIso;
  ticket.lastActivityAt = nowIso;

  const preview = body
    ? body.slice(0, 140)
    : `Dodano załącznik (${storedAttachments.length})`;
  const notification = {
    id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
    type: 'ticket_comment',
    title: `Nowy komentarz · ${ticket.ticketNumber}${ticket.apartmentNumber ? ` (lokal ${ticket.apartmentNumber})` : ''}`,
    message: `${ticket.title} — ${preview}`,
    ticketId: ticket.id,
    residentUserId: req.user.id,
    read: false,
    isDemo: false,
    createdAt: nowIso,
  };
  store.notifications.unshift(notification);
  saveStore(store);

  const unreadCount = store.notifications.filter((n) => !n.read).length;
  broadcastNotification({
    notification,
    ticket: serializeTicket(ticket, { forResident: false }),
    unreadCount,
  });

  return res.status(201).json({
    comment: serializeComment(ticket.id, comment),
    ticket: serializeTicket(ticket, { forResident: true }),
  });
});

// ============================================================================
// 3. PROTECTED ATTACHMENTS ROUTER (/api/tickets)
// Requires auth; accessible ONLY by admin/zarzadca OR ticket owner
// ============================================================================
export const ticketAttachmentsRouter = Router();

ticketAttachmentsRouter.get('/:ticketId/attachments/:attachmentId', (req, res) => {
  const user = getAuthenticatedUser(req);
  if (!user) {
    return res.status(401).json({ error: 'Zaloguj się, aby pobrać załącznik zgłoszenia.' });
  }

  const store = loadStore();
  const ticket = (store.tickets || []).find((t) => t.id === req.params.ticketId);
  if (!ticket) {
    return res.status(404).json({ error: 'Nie znaleziono zgłoszenia.' });
  }

  const isManager = user.role === 'admin' || user.role === 'zarzadca';
  const isOwner = user.role === 'mieszkaniec' && ticket.createdByUserId === user.id;
  if (!isManager && !isOwner) {
    return res.status(403).json({ error: 'Brak dostępu do załączników tego zgłoszenia.' });
  }

  let att = (ticket.attachments || []).find((a) => a.id === req.params.attachmentId) || null;
  if (!att && Array.isArray(ticket.comments)) {
    for (const c of ticket.comments) {
      const found = (c.attachments || []).find((a) => a.id === req.params.attachmentId);
      if (found) {
        att = found;
        break;
      }
    }
  }
  if (!att) {
    return res.status(404).json({ error: 'Nie znaleziono załącznika.' });
  }

  const safeName = path.basename(String(att.storedName || ''));
  const filePath = path.join(TICKETS_UPLOADS_DIR, safeName);
  if (!safeName || !fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Plik załącznika jest niedostępny.' });
  }

  const mime = att.mimeType || 'application/octet-stream';
  const disposition = INLINE_MIMES.has(mime) ? 'inline' : 'attachment';
  const displayName = att.fileName || att.originalName || 'zalacznik';
  const encodedName = encodeURIComponent(displayName);
  const asciiFallback = sanitizeOriginalFilename(displayName).replace(/[^\x20-\x7E]/g, '_');

  res.setHeader('Cache-Control', 'private, no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', mime);
  res.setHeader(
    'Content-Disposition',
    `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encodedName}`
  );
  return res.sendFile(filePath);
});
