import crypto from 'node:crypto';
import { Router } from 'express';
import { loadStore, saveStore } from '../store.js';

const router = Router();
const VALID_STATUSES = new Set(['nowe', 'w_trakcie', 'zakonczone']);

// Connected SSE listeners for live notifications
const sseClients = new Set();

function broadcastNotification(payload) {
  const data = `event: notification\ndata: ${JSON.stringify(payload)}\n\n`;
  for (const res of sseClients) {
    try {
      res.write(data);
    } catch {
      sseClients.delete(res);
    }
  }
}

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

  ticket.updatedAt = new Date().toISOString();
  saveStore(store);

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

  sseClients.add(res);
  const keepalive = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch {
      clearInterval(keepalive);
      sseClients.delete(res);
    }
  }, 25000);

  req.on('close', () => {
    clearInterval(keepalive);
    sseClients.delete(res);
  });
});

export default router;
