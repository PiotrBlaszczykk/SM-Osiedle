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
    err.code = data?.code || null;
    err.data = data;
    throw err;
  }

  return data;
}

export const api = {
  // Public Auth & Config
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
  verifyEmail: ({ email, code }) =>
    request('/api/auth/verify-email', {
      method: 'POST',
      body: { email, code },
      skipAuthRedirect: true,
    }),
  resendVerification: (email) =>
    request('/api/auth/resend-verification', {
      method: 'POST',
      body: { email },
      skipAuthRedirect: true,
    }),
  acceptInvitation: ({ email, code, username, password }) =>
    request('/api/auth/accept-invitation', {
      method: 'POST',
      body: {
        email,
        code,
        ...(username ? { username } : {}),
        password,
      },
      skipAuthRedirect: true,
    }),

  // Dev Outbox (dev_outbox mode only)
  getDevOutbox: () => request('/api/dev/outbox', { skipAuthRedirect: true }),
  clearDevOutbox: () =>
    request('/api/dev/outbox', { method: 'DELETE', skipAuthRedirect: true }),

  // Apartments (72 profiles)
  getApartments: () => request('/api/admin/apartments'),
  getApartment: (id) => request(`/api/admin/apartments/${encodeURIComponent(id)}`),
  updateApartment: (id, payload) =>
    request(`/api/admin/apartments/${encodeURIComponent(id)}`, { method: 'PATCH', body: payload }),
  inviteApartment: (id, payload) =>
    request(`/api/admin/apartments/${encodeURIComponent(id)}/invite`, {
      method: 'POST',
      body: payload,
    }),
  resendApartmentInvite: (id) =>
    request(`/api/admin/apartments/${encodeURIComponent(id)}/invite/resend`, { method: 'POST' }),
  cancelApartmentInvite: (id) =>
    request(`/api/admin/apartments/${encodeURIComponent(id)}/invite`, { method: 'DELETE' }),
  rejectApartmentRequest: (id, requestId, reason = '') =>
    request(
      `/api/admin/apartments/${encodeURIComponent(id)}/requests/${encodeURIComponent(requestId)}/reject`,
      { method: 'POST', body: { reason } }
    ),
  unlinkApartment: (id) =>
    request(`/api/admin/apartments/${encodeURIComponent(id)}/unlink`, {
      method: 'POST',
      body: {},
    }),
  assignResidentToApartment: (id, userId) =>
    request(`/api/admin/apartments/${encodeURIComponent(id)}/assign-resident`, {
      method: 'POST',
      body: { userId },
    }),
  addApartmentGarage: (id, payload) =>
    request(`/api/admin/apartments/${encodeURIComponent(id)}/garages`, {
      method: 'POST',
      body: payload,
    }),
  updateApartmentGarage: (id, garageNumber, payload) =>
    request(
      `/api/admin/apartments/${encodeURIComponent(id)}/garages/${encodeURIComponent(garageNumber)}`,
      { method: 'PATCH', body: payload }
    ),
  deleteApartmentGarage: (id, garageNumber) =>
    request(
      `/api/admin/apartments/${encodeURIComponent(id)}/garages/${encodeURIComponent(garageNumber)}`,
      { method: 'DELETE' }
    ),
  addApartmentAllotment: (id, payload) =>
    request(`/api/admin/apartments/${encodeURIComponent(id)}/allotments`, {
      method: 'POST',
      body: payload,
    }),
  updateApartmentAllotment: (id, allotmentId, payload) =>
    request(
      `/api/admin/apartments/${encodeURIComponent(id)}/allotments/${encodeURIComponent(allotmentId)}`,
      { method: 'PATCH', body: payload }
    ),
  deleteApartmentAllotment: (id, allotmentId) =>
    request(
      `/api/admin/apartments/${encodeURIComponent(id)}/allotments/${encodeURIComponent(allotmentId)}`,
      { method: 'DELETE' }
    ),

  // Users
  getUsers: () => request('/api/admin/users'),
  createUser: (payload) => request('/api/admin/users', { method: 'POST', body: payload }),
  deleteUser: (id) => request(`/api/admin/users/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Invitations
  getInvitations: () => request('/api/admin/invitations'),
  createInvitation: (payload) =>
    request('/api/admin/invitations', { method: 'POST', body: payload }),
  resendInvitation: (id) =>
    request(`/api/admin/invitations/${encodeURIComponent(id)}/resend`, { method: 'POST' }),
  cancelInvitation: (id) =>
    request(`/api/admin/invitations/${encodeURIComponent(id)}`, { method: 'DELETE' }),

  // Tickets (Salesforce Case Console)
  getTickets: (params = {}) => {
    const qs = new URLSearchParams();
    if (typeof params === 'string') {
      if (params && params !== 'all') qs.set('status', params);
    } else if (params && typeof params === 'object') {
      if (params.scope && params.scope !== 'all') qs.set('scope', params.scope);
      if (params.category && params.category !== 'all') qs.set('category', params.category);
      if (params.priority && params.priority !== 'all') qs.set('priority', params.priority);
      if (params.status && params.status !== 'all') qs.set('status', params.status);
    }
    const s = qs.toString();
    return request(`/api/admin/tickets${s ? `?${s}` : ''}`);
  },
  getTicket: (id) => request(`/api/admin/tickets/${encodeURIComponent(id)}`),
  updateTicket: (id, patch) =>
    request(`/api/admin/tickets/${encodeURIComponent(id)}`, { method: 'PATCH', body: patch }),
  addTicketComment: (id, payload) =>
    request(`/api/admin/tickets/${encodeURIComponent(id)}/comments`, {
      method: 'POST',
      body: payload,
    }),
  deleteTicket: (id) =>
    request(`/api/admin/tickets/${encodeURIComponent(id)}`, { method: 'DELETE' }),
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

  // Encrypted annual PDF settlements (AES-256-GCM at rest)
  previewAnnualSettlements: (files, { yearOverride = null } = {}) => {
    const form = new FormData();
    for (const f of Array.from(files || [])) {
      form.append('files', f);
    }
    if (yearOverride !== null && yearOverride !== undefined && String(yearOverride).trim() !== '') {
      form.append('yearOverride', String(yearOverride).trim());
    }
    return request('/api/admin/annual-settlements/preview', { method: 'POST', body: form });
  },
  uploadAnnualSettlements: (files, { yearOverride = null, overwrite = false } = {}) => {
    const form = new FormData();
    for (const f of Array.from(files || [])) {
      form.append('files', f);
    }
    if (yearOverride !== null && yearOverride !== undefined && String(yearOverride).trim() !== '') {
      form.append('yearOverride', String(yearOverride).trim());
    }
    form.append('overwrite', overwrite ? 'true' : 'false');
    return request('/api/admin/annual-settlements/upload', { method: 'POST', body: form });
  },
  listAnnualSettlements: ({ year = null, apartmentCode = '', search = '' } = {}) => {
    const params = new URLSearchParams();
    if (year !== null && year !== undefined && String(year).trim() !== '') {
      params.set('year', String(year));
    }
    if (apartmentCode) params.set('apartmentCode', String(apartmentCode));
    if (search) params.set('search', String(search));
    const qs = params.toString();
    return request(`/api/admin/annual-settlements${qs ? `?${qs}` : ''}`);
  },
  getAnnualSettlementsByApartment: (apartmentCode) => {
    const parts = String(apartmentCode || '').trim().split('/');
    if (parts.length === 2 && parts[0] && parts[1]) {
      return request(
        `/api/admin/annual-settlements/apartment/${encodeURIComponent(parts[0])}/${encodeURIComponent(parts[1])}`
      );
    }
    return request(
      `/api/admin/annual-settlements/apartment?apartmentCode=${encodeURIComponent(String(apartmentCode || ''))}`
    );
  },
  deleteAnnualSettlementRecord: (id) =>
    request(`/api/admin/annual-settlements/record/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  getAnnualSettlementPdfUrl: (id) =>
    `/api/admin/annual-settlements/record/${encodeURIComponent(id)}/pdf`,

  // Annual meter readings (Dec 31 – Jan 6)
  getAnnualWindow: () => request('/api/annual-readings/window'),
  getAdminAnnualReadings: ({ year = null, onlyWithMeters = true } = {}) => {
    const params = new URLSearchParams();
    if (year) params.set('year', String(year));
    params.set('onlyWithMeters', onlyWithMeters ? 'true' : 'false');
    const qs = params.toString();
    return request(`/api/admin/annual-readings${qs ? `?${qs}` : ''}`);
  },
  setAdminSimulatedDate: (simulatedDate) =>
    request('/api/admin/annual-readings/simulated-date', {
      method: 'PUT',
      body: { simulatedDate },
    }),
  submitAdminAnnualReadings: (apartmentCode, payload) =>
    request(`/api/admin/annual-readings/${encodeURIComponent(apartmentCode)}`, {
      method: 'POST',
      body: payload,
    }),
  deleteAdminAnnualReading: (submissionId) =>
    request(`/api/admin/annual-readings/${encodeURIComponent(submissionId)}`, {
      method: 'DELETE',
    }),

  // Water meters (BMeters HydroLink)
  importWaterCsv: (file) => {
    const form = new FormData();
    form.append('file', file);
    return request('/api/admin/water/import', { method: 'POST', body: form });
  },
  getWaterOverview: (year = null) => {
    const qs = year ? `?year=${encodeURIComponent(year)}` : '';
    return request(`/api/admin/water/overview${qs}`);
  },
  getWaterApartment: (code, year = null) => {
    const qs = year ? `?year=${encodeURIComponent(year)}` : '';
    return request(`/api/admin/water/apartments/${encodeURIComponent(code)}${qs}`);
  },
  setWaterAdvance: (code, monthlyAdvance) =>
    request(`/api/admin/water/apartments/${encodeURIComponent(code)}/advance`, {
      method: 'PUT',
      body: { monthlyAdvance },
    }),
  getWaterRates: () => request('/api/admin/water/rates'),
  createWaterRate: (payload) =>
    request('/api/admin/water/rates', { method: 'POST', body: payload }),
  updateWaterRate: (id, payload) =>
    request(`/api/admin/water/rates/${encodeURIComponent(id)}`, {
      method: 'PUT',
      body: payload,
    }),
  deleteWaterRate: (id) =>
    request(`/api/admin/water/rates/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  // Announcements board (public & members-only)
  getAnnouncements: () => request('/api/admin/announcements'),
  createAnnouncement: (formData) =>
    request('/api/admin/announcements', { method: 'POST', body: formData }),
  updateAnnouncement: (id, formData) =>
    request(`/api/admin/announcements/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: formData,
    }),
  deleteAnnouncement: (id) =>
    request(`/api/admin/announcements/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    }),
  getAnnouncementAcknowledgements: (id) =>
    request(`/api/admin/announcements/${encodeURIComponent(id)}/acknowledgements`),

  // Private 1:1 messages with residents (E2EE RSA-OAEP + AES-256-GCM)
  getMessageKeys: () => request('/api/admin/messages/keys'),
  uploadMessagePublicKey: (payload) =>
    request('/api/admin/messages/keys', { method: 'PUT', body: payload }),
  getMessageThreads: () => request('/api/admin/messages/threads'),
  getMessageThread: (residentUserId) =>
    request(`/api/admin/messages/threads/${encodeURIComponent(residentUserId)}`),
  inviteResidentKey: (residentUserId, payload = {}) =>
    request(`/api/admin/messages/threads/${encodeURIComponent(residentUserId)}/invite-key`, {
      method: 'POST',
      body: payload,
    }),
  sendDirectMessage: (residentUserId, payload) =>
    request(`/api/admin/messages/threads/${encodeURIComponent(residentUserId)}`, {
      method: 'POST',
      body: payload,
    }),

  getWaterSettlement: (year = null) => {
    const qs = year ? `?year=${encodeURIComponent(year)}` : '';
    return request(`/api/admin/water/settlement${qs}`);
  },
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
