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
  } else {
    const text = await res.text().catch(() => '');
    data = text ? { message: text } : null;
  }

  if (res.status === 401 && !skipAuthRedirect && typeof onUnauthorizedCallback === 'function') {
    onUnauthorizedCallback();
  }

  if (!res.ok) {
    const message =
      (data && (data.error || data.message)) ||
      `Błąd serwera (${res.status}).`;
    const err = new Error(message);
    err.status = res.status;
    err.data = data;
    throw err;
  }

  return data;
}

// Auth
export const api = {
  getMe: () => request('/api/auth/me', { skipAuthRedirect: true }),
  login: (username, password) =>
    request('/api/auth/login', {
      method: 'POST',
      body: { username, password },
      skipAuthRedirect: true,
    }),
  logout: () => request('/api/auth/logout', { method: 'POST', skipAuthRedirect: true }),

  // Users
  getUsers: () => request('/api/admin/users'),
  createUser: (payload) => request('/api/admin/users', { method: 'POST', body: payload }),
  deleteUser: (id) => request(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Tickets
  getTickets: (status) => {
    const qs = status && status !== 'all' ? `?status=${encodeURIComponent(status)}` : '';
    return request(`/api/admin/tickets${qs}`);
  },
  updateTicket: (id, patch) =>
    request(`/api/admin/tickets/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch }),
  simulateTicket: () => request('/api/admin/tickets/simulate', { method: 'POST' }),

  // Notifications
  getNotifications: () => request('/api/admin/notifications'),
  markNotificationRead: (id) =>
    request('/api/admin/notifications/read', { method: 'POST', body: { id } }),
  markAllNotificationsRead: () =>
    request('/api/admin/notifications/read', { method: 'POST', body: { all: true } }),

  // Rates
  getRates: () => request('/api/admin/rates'),
  createRate: (payload) => request('/api/admin/rates', { method: 'POST', body: payload }),
  updateRate: (year, payload) =>
    request(`/api/admin/rates/${encodeURIComponent(year)}`, { method: 'PUT', body: payload }),

  // Settlements
  parseSettlement: (file, year, costScope = 'heating') => {
    const form = new FormData();
    form.append('file', file);
    form.append('year', String(year));
    form.append('costScope', costScope);
    return request('/api/admin/settlements/parse', { method: 'POST', body: form });
  },
  getSettlements: () => request('/api/admin/settlements'),
  saveSettlement: (payload) =>
    request('/api/admin/settlements', { method: 'POST', body: payload }),
  deleteSettlement: (id) =>
    request(`/api/admin/settlements/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getSampleUrl: (type, year) =>
    `/api/admin/settlements/sample/${encodeURIComponent(type)}?year=${encodeURIComponent(year)}`,
};

export function connectNotificationStream({ onConnected, onNotification, onError }) {
  const es = new EventSource('/api/admin/notifications/stream');

  es.addEventListener('connected', (event) => {
    try {
      const payload = JSON.parse(event.data);
      onConnected?.(payload);
    } catch {
      onConnected?.({});
    }
  });

  es.addEventListener('notification', (event) => {
    try {
      const payload = JSON.parse(event.data);
      onNotification?.(payload);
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
