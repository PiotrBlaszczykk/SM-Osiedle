let onUnauthorizedCallback = null;

export function setUnauthorizedHandler(fn) {
  onUnauthorizedCallback = fn;
}

async function request(url, options = {}) {
  const { skipAuthRedirect = false, headers = {}, body, ...rest } = options;
  const isFormData = typeof FormData !== 'undefined' && body instanceof FormData;

  const finalHeaders = {
    ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
    ...headers,
  };

  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: finalHeaders,
    body: body !== undefined ? (isFormData ? body : JSON.stringify(body)) : undefined,
    ...rest,
  });

  let data = null;
  const contentType = res.headers.get('content-type') || '';
  if (contentType.includes('application/json')) {
    try {
      data = await res.json();
    } catch {
      data = null;
    }
  }

  if (res.status === 401 && !skipAuthRedirect && typeof onUnauthorizedCallback === 'function') {
    onUnauthorizedCallback();
  }

  if (!res.ok) {
    const message = (data && (data.error || data.message)) || `Błąd serwera (${res.status}).`;
    const err = new Error(message);
    err.status = res.status;
    err.code = data?.code || null;
    err.data = data;
    throw err;
  }

  return data;
}

export const residentApi = {
  getAuthConfig: () => request('/api/auth/config', { skipAuthRedirect: true }),
  getMe: () => request('/api/auth/me', { skipAuthRedirect: true }),
  login: (identifier, password) =>
    request('/api/auth/login', {
      method: 'POST',
      body: { identifier, password },
      skipAuthRedirect: true,
    }),
  logout: () => request('/api/auth/logout', { method: 'POST', skipAuthRedirect: true }),
  forgotPassword: (email) =>
    request('/api/auth/forgot-password', {
      method: 'POST',
      body: { email },
      skipAuthRedirect: true,
    }),
  resetPassword: ({ email, code, newPassword }) =>
    request('/api/auth/reset-password', {
      method: 'POST',
      body: { email, code, newPassword },
      skipAuthRedirect: true,
    }),
  verifyResidentCode: ({ apartmentNumber, email, code }) =>
    request('/api/auth/resident-verify-code', {
      method: 'POST',
      body: { apartmentNumber, email, code },
      skipAuthRedirect: true,
    }),
  registerResident: (payload) =>
    request('/api/auth/resident-register', {
      method: 'POST',
      body: payload,
      skipAuthRedirect: true,
    }),
  getApartmentsSummary: () =>
    request('/api/resident/apartments-summary', { skipAuthRedirect: true }),
  requestAccess: (payload) =>
    request('/api/resident/request-access', {
      method: 'POST',
      body: payload,
      skipAuthRedirect: true,
    }),
  getResidentMe: () => request('/api/resident/me'),
  updateResidentProfile: (payload) =>
    request('/api/resident/profile', {
      method: 'PATCH',
      body: payload,
    }),

  // Water meters history (sanitized resident endpoint)
  getWater: () => request('/api/resident/water'),

  // Encrypted annual PDF settlements (strictly scoped to own apartments)
  listAnnualSettlements: (params = {}) => {
    const qs = new URLSearchParams();
    if (params.apartmentCode) qs.set('apartmentCode', String(params.apartmentCode));
    if (params.year) qs.set('year', String(params.year));
    const s = qs.toString();
    return request(`/api/resident/annual-settlements${s ? `?${s}` : ''}`);
  },
  getAnnualSettlementPdfUrl: (id) =>
    `/api/resident/annual-settlements/${encodeURIComponent(id)}/pdf`,

  // Annual meter readings (Dec 31 – Jan 6)
  getAnnualReadings: () => request('/api/resident/annual-readings'),
  submitAnnualReadings: (apartmentCode, { confirmed = true, readings }) =>
    request(`/api/resident/annual-readings/${encodeURIComponent(apartmentCode)}`, {
      method: 'POST',
      body: { confirmed, readings },
    }),

  // Dev simulated date (non-production only)
  setDevSimulatedDate: (simulatedDate) =>
    request('/api/dev/simulated-date', {
      method: 'PUT',
      body: { simulatedDate },
      skipAuthRedirect: true,
    }),

  // Announcements board (unlocked when logged in) & important acknowledgements
  getAnnouncements: () => request('/api/announcements'),
  getImportantAnnouncements: () => request('/api/resident/announcements/important'),
  acknowledgeAnnouncement: (id) =>
    request(`/api/resident/announcements/${encodeURIComponent(id)}/acknowledge`, {
      method: 'POST',
      body: {},
    }),

  // Resident tickets (Salesforce-style support cases)
  getTickets: (params = {}) => {
    const qs = new URLSearchParams();
    if (params.scope && params.scope !== 'all') qs.set('scope', params.scope);
    if (params.category && params.category !== 'all') qs.set('category', params.category);
    if (params.priority && params.priority !== 'all') qs.set('priority', params.priority);
    if (params.status && params.status !== 'all') qs.set('status', params.status);
    const s = qs.toString();
    return request(`/api/resident/tickets${s ? `?${s}` : ''}`);
  },
  getTicket: (id) => request(`/api/resident/tickets/${encodeURIComponent(id)}`),
  createTicket: (payload) =>
    request('/api/resident/tickets', {
      method: 'POST',
      body: payload,
    }),
  addTicketComment: (id, payload) =>
    request(`/api/resident/tickets/${encodeURIComponent(id)}/comments`, {
      method: 'POST',
      body: payload,
    }),

  // Private 1:1 messages & notifications (E2EE RSA-OAEP + AES-256-GCM)
  getMessageKeys: () => request('/api/resident/messages/keys'),
  uploadMessagePublicKey: (payload) =>
    request('/api/resident/messages/keys', { method: 'PUT', body: payload }),
  getMessages: () => request('/api/resident/messages'),
  sendMessage: (payload) =>
    request('/api/resident/messages', {
      method: 'POST',
      body: payload,
    }),
  markMessagesRead: () =>
    request('/api/resident/messages/read', {
      method: 'POST',
      body: {},
    }),
  getNotifications: () => request('/api/resident/notifications'),
  markNotificationRead: (id) =>
    request('/api/resident/notifications/read', {
      method: 'POST',
      body: { id },
    }),
  markAllNotificationsRead: () =>
    request('/api/resident/notifications/read', {
      method: 'POST',
      body: { all: true },
    }),

  // Dev Outbox (when dev_outbox mode)
  getDevOutbox: () => request('/api/dev/outbox', { skipAuthRedirect: true }),
  clearDevOutbox: () =>
    request('/api/dev/outbox', { method: 'DELETE', skipAuthRedirect: true }),
};


export function connectResidentNotificationStream({ onConnected, onNotification, onError }) {
  const es = new EventSource('/api/resident/notifications/stream');

  es.addEventListener('connected', (event) => {
    try {
      onConnected?.(JSON.parse(event.data));
    } catch {
      onConnected?.({});
    }
  });

  es.addEventListener('notification', (event) => {
    try {
      onNotification?.(JSON.parse(event.data));
    } catch {
      // ignore malformed event
    }
  });

  es.onerror = () => {
    onError?.();
  };

  return () => {
    es.close();
  };
}
