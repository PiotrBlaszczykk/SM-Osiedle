// Support tickets domain model, dictionaries, safe migration & serializers

export const TICKET_CATEGORIES = {
  usterka: 'Usterka',
  pytanie: 'Pytanie',
  wniosek: 'Wniosek',
  inne: 'Inne',
};

export const TICKET_PRIORITIES = {
  niski: 'Niski',
  sredni: 'Średni',
  wysoki: 'Wysoki',
  pilny: 'Pilny (awaria)',
};

export const TICKET_STATUSES = {
  nowe: 'Nowe',
  zaplanowane: 'Zaplanowane',
  w_trakcie: 'W trakcie',
  gotowe: 'Gotowe',
  bez_rozwiazania: 'Zakończone bez rozwiązania',
};

export const VALID_TICKET_CATEGORIES = new Set(Object.keys(TICKET_CATEGORIES));
export const VALID_TICKET_PRIORITIES = new Set(Object.keys(TICKET_PRIORITIES));
export const VALID_TICKET_STATUSES = new Set(Object.keys(TICKET_STATUSES));

export const ACTIVE_TICKET_STATUSES = new Set(['nowe', 'zaplanowane', 'w_trakcie']);
export const CLOSED_TICKET_STATUSES = new Set(['gotowe', 'bez_rozwiazania']);

export function mapLegacyCategory(raw) {
  const c = String(raw || '').trim().toLowerCase();
  if (VALID_TICKET_CATEGORIES.has(c)) return c;
  if (c === 'awaria' || c === 'czystosc') return 'usterka';
  if (c === 'administracja') return 'wniosek';
  return 'usterka';
}

export function mapLegacyPriority(raw) {
  const p = String(raw || '').trim().toLowerCase();
  if (VALID_TICKET_PRIORITIES.has(p)) return p;
  if (p === 'normalny') return 'sredni';
  return 'sredni';
}

export function mapLegacyStatus(raw) {
  const s = String(raw || '').trim().toLowerCase();
  if (VALID_TICKET_STATUSES.has(s)) return s;
  if (s === 'zakonczone') return 'gotowe';
  return 'nowe';
}

export function parseInputCategory(raw, { defaultValue = null } = {}) {
  if (raw === undefined || raw === null || raw === '') return defaultValue;
  const c = String(raw).trim().toLowerCase();
  if (VALID_TICKET_CATEGORIES.has(c)) return c;
  return null;
}

export function parseInputPriority(raw, { defaultValue = null } = {}) {
  if (raw === undefined || raw === null || raw === '') return defaultValue;
  const p = String(raw).trim().toLowerCase();
  if (VALID_TICKET_PRIORITIES.has(p)) return p;
  if (p === 'normalny') return 'sredni';
  return null;
}

export function parseInputStatus(raw, { defaultValue = null } = {}) {
  if (raw === undefined || raw === null || raw === '') return defaultValue;
  const s = String(raw).trim().toLowerCase();
  if (VALID_TICKET_STATUSES.has(s)) return s;
  if (s === 'zakonczone') return 'gotowe';
  return null;
}

export function formatTicketNumber(seq) {
  return `ZG-${String(seq).padStart(4, '0')}`;
}

function parseTicketNumberSeq(str) {
  const m = String(str || '').match(/^ZG-(\d+)$/i);
  return m ? Number.parseInt(m[1], 10) : 0;
}

export function nextTicketNumber(store) {
  let maxSeq = Number.isInteger(store.ticketSequence) ? store.ticketSequence : 0;
  for (const t of store.tickets || []) {
    const n = parseTicketNumberSeq(t.ticketNumber);
    if (n > maxSeq) maxSeq = n;
  }
  store.ticketSequence = maxSeq + 1;
  return formatTicketNumber(store.ticketSequence);
}

export function computeLastActivityAt(ticket) {
  const timestamps = [ticket.createdAt, ticket.updatedAt];
  if (Array.isArray(ticket.comments)) {
    for (const c of ticket.comments) {
      if (c && c.createdAt) timestamps.push(c.createdAt);
    }
  }
  let bestIso = ticket.updatedAt || ticket.createdAt || new Date().toISOString();
  let bestMs = new Date(bestIso).getTime();
  if (Number.isNaN(bestMs)) bestMs = 0;

  for (const iso of timestamps) {
    if (!iso) continue;
    const ms = new Date(iso).getTime();
    if (!Number.isNaN(ms) && ms > bestMs) {
      bestMs = ms;
      bestIso = iso;
    }
  }
  return bestIso;
}

export function migrateTicketsInStore(store) {
  let dirty = false;
  if (!Array.isArray(store.tickets)) {
    store.tickets = [];
    dirty = true;
  }

  let maxSeq = Number.isInteger(store.ticketSequence) ? store.ticketSequence : 0;
  for (const t of store.tickets) {
    const n = parseTicketNumberSeq(t.ticketNumber);
    if (n > maxSeq) maxSeq = n;
  }

  const missingNum = store.tickets
    .filter((t) => !parseTicketNumberSeq(t.ticketNumber))
    .sort((a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime());

  for (const t of missingNum) {
    maxSeq += 1;
    t.ticketNumber = formatTicketNumber(maxSeq);
    dirty = true;
  }

  if (store.ticketSequence !== maxSeq) {
    store.ticketSequence = maxSeq;
    dirty = true;
  }

  for (const t of store.tickets) {
    const normCat = mapLegacyCategory(t.category);
    if (t.category !== normCat) {
      t.category = normCat;
      dirty = true;
    }
    const normPrio = mapLegacyPriority(t.priority);
    if (t.priority !== normPrio) {
      t.priority = normPrio;
      dirty = true;
    }
    const normStatus = mapLegacyStatus(t.status);
    if (t.status !== normStatus) {
      t.status = normStatus;
      dirty = true;
    }
    if (typeof t.managerNote !== 'string') {
      t.managerNote = '';
      dirty = true;
    }
    if (!Array.isArray(t.attachments)) {
      t.attachments = [];
      dirty = true;
    }
    if (!Array.isArray(t.comments)) {
      t.comments = [];
      dirty = true;
    }
    const lastAct = computeLastActivityAt(t);
    if (t.lastActivityAt !== lastAct) {
      t.lastActivityAt = lastAct;
      dirty = true;
    }
  }

  return dirty;
}

export function serializeAttachment(ticketId, att) {
  return {
    id: att.id,
    fileName: att.fileName || att.originalName || 'plik',
    mimeType: att.mimeType || 'application/octet-stream',
    size: Number(att.size || 0),
    uploadedAt: att.uploadedAt || att.createdAt || null,
    url: `/api/tickets/${encodeURIComponent(ticketId)}/attachments/${encodeURIComponent(att.id)}`,
  };
}

export function serializeComment(ticketId, c) {
  const isStatusChange = c.type === 'status_change';
  const base = {
    id: c.id,
    type: isStatusChange ? 'status_change' : 'comment',
    authorRole: c.authorRole || 'zarzadca',
    authorName: c.authorName || 'Zarządca',
    authorUserId: c.authorUserId || null,
    body: typeof c.body === 'string' ? c.body : '',
    attachments: Array.isArray(c.attachments)
      ? c.attachments.map((att) => serializeAttachment(ticketId, att))
      : [],
    createdAt: c.createdAt,
  };
  if (isStatusChange) {
    const from = mapLegacyStatus(c.statusFrom);
    const to = mapLegacyStatus(c.statusTo);
    base.statusFrom = from;
    base.statusFromLabel = TICKET_STATUSES[from] || from;
    base.statusTo = to;
    base.statusToLabel = TICKET_STATUSES[to] || to;
  }
  return base;
}

// STRICT ISOLATION: when forResident === true, NEVER include managerNote!
export function serializeTicket(ticket, { forResident = false } = {}) {
  const category = mapLegacyCategory(ticket.category);
  const priority = mapLegacyPriority(ticket.priority);
  const status = mapLegacyStatus(ticket.status);
  const isClosed = CLOSED_TICKET_STATUSES.has(status);

  const attachments = Array.isArray(ticket.attachments)
    ? ticket.attachments.map((att) => serializeAttachment(ticket.id, att))
    : [];

  const comments = Array.isArray(ticket.comments)
    ? [...ticket.comments]
        .sort((a, b) => new Date(a.createdAt || 0).getTime() - new Date(b.createdAt || 0).getTime())
        .map((c) => serializeComment(ticket.id, c))
    : [];

  const lastActivityAt = computeLastActivityAt(ticket);

  const result = {
    id: ticket.id,
    ticketNumber: ticket.ticketNumber || 'ZG-0000',
    title: ticket.title,
    description: ticket.description,
    location: ticket.location || '',
    category,
    categoryLabel: TICKET_CATEGORIES[category] || 'Usterka',
    priority,
    priorityLabel: TICKET_PRIORITIES[priority] || 'Średni',
    status,
    statusLabel: TICKET_STATUSES[status] || 'Nowe',
    isClosed,
    reporterName: ticket.reporterName || '',
    reporterContact: ticket.reporterContact || '',
    createdByUserId: ticket.createdByUserId || null,
    apartmentId: ticket.apartmentId || null,
    apartmentNumber: ticket.apartmentNumber || null,
    attachments,
    comments,
    commentsCount: comments.length,
    lastActivityAt,
    createdAt: ticket.createdAt,
    updatedAt: ticket.updatedAt,
  };

  if (!forResident) {
    result.managerNote = typeof ticket.managerNote === 'string' ? ticket.managerNote : '';
    result.isDemo = Boolean(ticket.isDemo);
  }

  return result;
}

export function computeTicketCounts(tickets) {
  const list = Array.isArray(tickets) ? tickets : [];
  const counts = {
    total: list.length,
    active: 0,
    history: 0,
    nowe: 0,
    zaplanowane: 0,
    w_trakcie: 0,
    gotowe: 0,
    bez_rozwiazania: 0,
  };
  for (const t of list) {
    const status = mapLegacyStatus(t.status);
    if (ACTIVE_TICKET_STATUSES.has(status)) counts.active += 1;
    if (CLOSED_TICKET_STATUSES.has(status)) counts.history += 1;
    if (Object.prototype.hasOwnProperty.call(counts, status)) {
      counts[status] += 1;
    }
  }
  return counts;
}

export function filterAndSortTickets(tickets, query = {}, { forResident = false } = {}) {
  const scope = String(query.scope || 'all').trim().toLowerCase();
  const categoryFilter = parseInputCategory(query.category);
  const priorityFilter = parseInputPriority(query.priority);
  const statusFilter = parseInputStatus(query.status);

  let items = (Array.isArray(tickets) ? tickets : []).map((t) =>
    serializeTicket(t, { forResident })
  );

  if (scope === 'active') {
    items = items.filter((t) => !t.isClosed);
  } else if (scope === 'history') {
    items = items.filter((t) => t.isClosed);
  }

  if (categoryFilter) {
    items = items.filter((t) => t.category === categoryFilter);
  }
  if (priorityFilter) {
    items = items.filter((t) => t.priority === priorityFilter);
  }
  if (statusFilter) {
    items = items.filter((t) => t.status === statusFilter);
  }

  items.sort(
    (a, b) => new Date(b.lastActivityAt || b.createdAt).getTime() - new Date(a.lastActivityAt || a.createdAt).getTime()
  );

  return items;
}
