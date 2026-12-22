import crypto from 'node:crypto';
import { Router } from 'express';
import { requireAuth, requireRole } from '../auth.js';
import { computeTicketDisplayPreview, getUserApartments, loadStore, sanitizeDisplaySettings, saveStore } from '../store.js';
import { addSseClient, broadcastNotification, broadcastToResident, removeSseClient } from '../notifications.js';

const router = Router();
const VALID_STATUSES = new Set(['nowe', 'w_trakcie', 'zakonczone']);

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
    category: 'awaria',
    priority: 'wysoki',
    reporterName: 'Beata Kaczmarek',
    reporterContact: '694 118 220',
  },
  {
    title: 'Prośba o korektę liczby osób do opłaty za śmieci',
    description: 'Od przyszłego miesiąca w lokalu będą zamieszkiwać 2 osoby zamiast 3. Proszę o aktualizację deklaracji.',
    location: 'ul. Osiedle 6 m. 4',
    category: 'administracja',
    priority: 'normalny',
    reporterName: 'Paweł Lewandowski',
    reporterContact: 'pawel.lew@example.pl',
  },
  {
    title: 'Zbyt słabe grzanie grzejnika w pokoju dziennym',
    description: 'Grzejnik od strony zachodniej jest letni mimo ustawienia termostatu na 5 — prawdopodobnie zapowietrzony pion.',
    location: 'ul. Osiedle 9 m. 11',
    category: 'awaria',
    priority: 'wysoki',
    reporterName: 'Grażyna Dąbrowska',
    reporterContact: '609 331 745',
  },
  {
    title: 'Uszkodzona deska w siedzisku piaskownicy',
    description: 'Jedna z narożnych ławeczek przy piaskownicy ma pękniętą deskę i wystający wkręt.',
    location: 'Plac zabaw — wschodnia część skweru',
    category: 'usterka',
    priority: 'sredni',
    reporterName: 'Karolina Wójcik',
    reporterContact: '512 904 311',
  },
];

let simCounter = 0;

router.get('/tickets', (req, res) => {
  const store = loadStore();
  const statusFilter = req.query.status ? String(req.query.status) : null;

  const counts = {
    total: store.tickets.length,
    nowe: store.tickets.filter((t) => t.status === 'nowe').length,
    w_trakcie: store.tickets.filter((t) => t.status === 'w_trakcie').length,
    zakonczone: store.tickets.filter((t) => t.status === 'zakonczone').length,
  };

  let items = [...store.tickets].sort(
    (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );

  if (statusFilter && VALID_STATUSES.has(statusFilter)) {
    items = items.filter((t) => t.status === statusFilter);
  }

  return res.json({ tickets: items, counts });
});

router.patch('/tickets/:id', (req, res) => {
  const { id } = req.params;
  const { status, managerNote } = req.body || {};
  const store = loadStore();
  const ticket = store.tickets.find((t) => t.id === id);
  if (!ticket) {
    return res.status(404).json({ error: 'Nie znaleziono zgłoszenia.' });
  }

  const prevStatus = ticket.status;
  const prevNote = ticket.managerNote || '';

  if (status !== undefined) {
    const cleanStatus = String(status).trim();
    if (!VALID_STATUSES.has(cleanStatus)) {
      return res.status(400).json({
        error: 'Nieprawidłowy status. Dozwolone: nowe, w_trakcie, zakonczone.',
      });
    }
    ticket.status = cleanStatus;
  }

  if (managerNote !== undefined) {
    ticket.managerNote = String(managerNote).trim();
  }

  const nowIso = new Date().toISOString();
  ticket.updatedAt = nowIso;

  let residentNotification = null;
  let residentUnreadCount = 0;
  const statusChanged = ticket.status !== prevStatus;
  const noteChanged = (ticket.managerNote || '') !== prevNote;
  if (ticket.createdByUserId && (statusChanged || noteChanged)) {
    const statusLabelMap = { nowe: 'Nowe', w_trakcie: 'W trakcie', zakonczone: 'Zakończone' };
    const title = statusChanged
      ? `Zgłoszenie: ${statusLabelMap[ticket.status] || ticket.status}`
      : 'Nowa odpowiedź zarządcy w zgłoszeniu';
    const msg = noteChanged && ticket.managerNote
      ? `${ticket.title} — ${ticket.managerNote.slice(0, 140)}`
      : `Zmieniono status zgłoszenia „${ticket.title}” na: ${statusLabelMap[ticket.status] || ticket.status}.`;
    residentNotification = {
      id: `rntf-${crypto.randomUUID().slice(0, 8)}`,
      userId: ticket.createdByUserId,
      type: statusChanged ? 'ticket_status' : 'ticket_note',
      title,
      message: msg,
      relatedId: ticket.id,
      read: false,
      createdAt: nowIso,
    };
    if (!Array.isArray(store.residentNotifications)) store.residentNotifications = [];
    store.residentNotifications.unshift(residentNotification);
    residentUnreadCount = store.residentNotifications.filter(
      (n) => n.userId === ticket.createdByUserId && !n.read
    ).length;
  }

  saveStore(store);

  if (residentNotification) {
    broadcastToResident(ticket.createdByUserId, {
      notification: residentNotification,
      unreadCount: residentUnreadCount,
      ticket,
    });
  }

  return res.json({ ticket });
});

router.post('/tickets/simulate', (_req, res) => {
  const store = loadStore();
  const template = SIMULATED_POOL[simCounter % SIMULATED_POOL.length];
  simCounter += 1;

  const nowIso = new Date().toISOString();
  const ticket = {
    id: `tkt-${crypto.randomUUID().slice(0, 8)}`,
    ...template,
    status: 'nowe',
    managerNote: '',
    isDemo: true,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const notification = {
    id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
    type: 'ticket_new',
    title: `Nowe zgłoszenie (${ticket.priority})`,
    message: `${ticket.location} — ${ticket.title}`,
    ticketId: ticket.id,
    read: false,
    isDemo: true,
    createdAt: nowIso,
  };

  store.tickets.unshift(ticket);
  store.notifications.unshift(notification);
  saveStore(store);

  const unreadCount = store.notifications.filter((n) => !n.read).length;
  broadcastNotification({ notification, ticket, unreadCount });

  return res.status(201).json({ ticket, notification, unreadCount });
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


// Authenticated resident tickets router: /api/resident/tickets
const VALID_CATEGORIES = new Set(['usterka', 'awaria', 'administracja', 'czystosc', 'inne']);
const VALID_PRIORITIES = new Set(['normalny', 'sredni', 'wysoki']);

export const residentTicketsRouter = Router();
residentTicketsRouter.use(requireAuth, requireRole('mieszkaniec'));

residentTicketsRouter.get('/', (req, res) => {
  const store = loadStore();
  const tickets = (store.tickets || [])
    .filter((t) => t.createdByUserId === req.user.id)
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  return res.json({ tickets });
});

residentTicketsRouter.post('/', (req, res) => {
  const title = String(req.body?.title || '').trim();
  const description = String(req.body?.description || '').trim();
  const category = String(req.body?.category || 'usterka').trim().toLowerCase();
  const priority = String(req.body?.priority || 'normalny').trim().toLowerCase();
  const customLocation = String(req.body?.location || '').trim();
  const requestedAptNumber = String(req.body?.apartmentNumber || '').trim();

  if (title.length < 3 || title.length > 140) {
    return res.status(400).json({ error: 'Temat zgłoszenia musi mieć od 3 do 140 znaków.' });
  }
  if (description.length < 5 || description.length > 4000) {
    return res.status(400).json({ error: 'Opis zgłoszenia musi mieć od 5 do 4000 znaków.' });
  }
  if (!VALID_CATEGORIES.has(category)) {
    return res.status(400).json({ error: 'Nieprawidłowa kategoria zgłoszenia.' });
  }
  if (!VALID_PRIORITIES.has(priority)) {
    return res.status(400).json({ error: 'Nieprawidłowy priorytet.' });
  }

  const store = loadStore();
  const userApts = getUserApartments(store, req.user.id);
  let selectedApt = userApts[0] || null;
  if (requestedAptNumber) {
    const match = userApts.find((a) => a.number === requestedAptNumber);
    if (!match) {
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
  const ticket = {
    id: `tkt-${crypto.randomUUID().slice(0, 8)}`,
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
    isDemo: false,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const notification = {
    id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
    type: 'ticket_new',
    title: `Nowe zgłoszenie${aptLabel ? ` · lokal ${aptLabel}` : ''} (${priority})`,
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
  broadcastNotification({ notification, ticket, unreadCount });

  return res.status(201).json({ ticket });
});
