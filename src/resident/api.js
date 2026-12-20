let onUnauthorizedCallback = null;

export function setUnauthorizedHandler(fn) {
  onUnauthorizedCallback = fn;
}

async function request(url, options = {}) {
  const { skipAuthRedirect = false, headers = {}, body, ...rest } = options;

  const finalHeaders = {
    'Content-Type': 'application/json',
    ...headers,
  };

  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: finalHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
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

  // Dev Outbox (when dev_outbox mode)
  getDevOutbox: () => request('/api/dev/outbox', { skipAuthRedirect: true }),
  clearDevOutbox: () =>
    request('/api/dev/outbox', { method: 'DELETE', skipAuthRedirect: true }),
};
