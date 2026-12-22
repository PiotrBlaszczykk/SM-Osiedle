import '@fontsource-variable/inter';
import '@fontsource-variable/inter-tight';
import './styles.css';

import { api, connectNotificationStream, setUnauthorizedHandler } from './api.js';
import { escapeHtml, formatDateTime } from './calc.js';
import { createDevOutboxController } from './devOutbox.js';
import { renderLogin } from './views/login.js';
import { renderDashboard } from './views/dashboard.js';
import { renderSettlements } from './views/settlements.js';
import { renderTickets } from './views/tickets.js';
import { renderUsers } from './views/users.js';
import { renderApartments } from './views/apartments.js';
import { renderWater } from './views/water.js';
import { renderAnnouncements } from './views/announcements.js';
import { renderMessages } from './views/messages.js';
import { ensureE2eeKeyState } from '../shared/e2ee.js';
import { computeLocalTicketCounts, isTicketClosed } from '../shared/ticketUi.js';

const appEl = document.getElementById('app');
const toastRoot = document.getElementById('toast-root');
const devOutboxRoot = document.getElementById('dev-outbox-root');

const VALID_TABS = new Set(['pulpit', 'mieszkania', 'woda', 'rozliczenia', 'ogloszenia', 'zgloszenia', 'wiadomosci', 'konta']);

let largeText = localStorage.getItem('sm-large-text') === '1';
if (largeText) document.documentElement.classList.add('large-text');

const state = {
  user: null,
  mailMode: 'smtp',
  activeTab: readInitialTab(),
  notifOpen: false,
  sseConnected: false,
  users: [],
  apartments: [],
  apartmentsCounts: { total: 72, claimed: 0, invited: 0, unassigned: 72, pendingRequests: 0 },
  residentAccounts: [],
  assignedGarages: {},
  selectedApartmentId: null,
  editingAllotmentId: null,
  aptFilter: null,
  invitations: [],
  rates: [],
  tickets: [],
  ticketsCounts: { total: 0, active: 0, history: 0, nowe: 0, zaplanowane: 0, w_trakcie: 0, gotowe: 0, bez_rozwiazania: 0 },
  ticketScope: 'active',
  ticketCategory: 'all',
  ticketPriority: 'all',
  ticketStatus: 'all',
  ticketSearch: '',
  selectedTicketId: null,
  ticketMobileDetail: false,
  notifications: [],
  unreadCount: 0,
  settlements: [],
  settlementsSubTab: 'pdf',
  annualSettlementsOverview: null,
  annualSettlementsLoading: false,
  annualSettlementsUi: null,
  annualReadings: null,
  annualReadingsYear: null,
  annualReadingsOnlyWithMeters: true,
  annualReadingsSearch: '',
  selectedYear: 2025,
  costScope: 'heating',
  isParsing: false,
  parsingFileName: '',
  showAddYear: false,
  settlementDraft: null,
  ticketFilter: 'all',
  waterOverview: null,
  waterSubTab: 'overview',
  waterFilter: 'all',
  waterSearch: '',
  waterSettlement: null,
  waterSettlementYear: null,
  waterSettlementFilter: 'all',
  waterSettlementSearch: '',
  waterSelectedApt: null,
  waterAptDetail: null,
  waterAptLoading: false,
  waterImportBanner: null,
  waterUploading: false,
  waterEditingRateId: null,
  announcements: [],
  announcementsCounts: { total: 0, public: 0, membersOnly: 0, pinned: 0 },
  announcementsFilter: 'all',
  announcementFormOpen: false,
  editingAnnouncement: null,
  messageThreads: [],
  totalUnreadMessages: 0,
  messageSearch: '',
  selectedThreadUserId: null,
  activeThreadUserId: null,
  activeThreadMessages: [],
  activeThreadResidentKey: null,
  activeThreadLoading: false,
  dmDraftSubject: '',
  dmDraftTicketId: null,
  e2eeState: null,
  e2eeInitializing: false,
  managerMessageKeys: [],
  dmDecryptedCache: {},
  dmSafetyPairIds: {},
};

let disconnectSse = null;
const seenNotificationIds = new Set();

function readInitialTab() {
  const hash = window.location.hash.replace(/^#/, '').trim();
  return VALID_TABS.has(hash) ? hash : 'pulpit';
}

function getInitials(fullName, username) {
  const src = (fullName || username || 'A').trim();
  const parts = src.split(/\s+/);
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  return src.slice(0, 2).toUpperCase();
}

function showToast({ title, message = '', variant = 'info', actionLabel = '', onAction = null, duration = 5200 }) {
  const el = document.createElement('div');
  el.className = `toast toast--${variant}`;
  el.innerHTML = `
    <div class="toast__body">
      <p class="toast__title">${escapeHtml(title)}</p>
      ${message ? `<p class="toast__msg">${escapeHtml(message)}</p>` : ''}
      ${
        actionLabel
          ? `<div class="toast__actions"><button type="button" class="btn btn--ghost btn--xs" data-toast-action>${escapeHtml(actionLabel)}</button></div>`
          : ''
      }
    </div>
    <button type="button" class="toast__close" aria-label="Zamknij powiadomienie">×</button>
  `;

  const remove = () => {
    el.remove();
  };

  el.querySelector('.toast__close')?.addEventListener('click', remove);
  if (actionLabel && onAction) {
    el.querySelector('[data-toast-action]')?.addEventListener('click', () => {
      onAction();
      remove();
    });
  }

  toastRoot.appendChild(el);
  if (duration > 0) {
    setTimeout(remove, duration);
  }
}

const devOutbox = createDevOutboxController(devOutboxRoot, { showToast });

function closeSse() {
  if (typeof disconnectSse === 'function') {
    disconnectSse();
    disconnectSse = null;
  }
  state.sseConnected = false;
}

function handleUnauthorized() {
  closeSse();
  state.user = null;
  state.notifOpen = false;
  renderLoginGate();
}

setUnauthorizedHandler(handleUnauthorized);

let bootHintTimer = null;

function renderBoot() {
  if (bootHintTimer) clearTimeout(bootHintTimer);
  appEl.innerHTML = `
    <div class="boot-screen">
      <div class="boot-card">
        <span class="spinner" aria-hidden="true"></span>
        <div>
          <span>Weryfikacja sesji Panelu Zarządcy…</span>
          <div data-boot-hint hidden style="margin-top:4px;font-size:0.78rem;color:var(--text-muted);">
            Wybudzanie serwera demo — pierwsze wczytanie może potrwać do kilkudziesięciu sekund…
          </div>
        </div>
      </div>
    </div>
  `;
  bootHintTimer = setTimeout(() => {
    const hint = appEl.querySelector('[data-boot-hint]');
    if (hint) hint.hidden = false;
  }, 4000);
}

function renderLoginGate() {
  renderLogin(appEl, {
    onSuccess: async (user) => {
      state.user = user;
      await initAuthenticatedSession();
    },
    onMailSent: () => {
      devOutbox.refresh();
    },
  });
}

async function refreshData(scope = { all: true }) {
  const tasks = [];

  if (scope.all || scope.rates) {
    tasks.push(
      api.getRates().then((d) => {
        state.rates = d.rates || [];
      })
    );
  }
  if (scope.all || scope.tickets) {
    tasks.push(
      api.getTickets().then((d) => {
        state.tickets = d.tickets || [];
        state.ticketsCounts = d.counts || computeLocalTicketCounts(state.tickets);
      })
    );
  }
  if (scope.all || scope.notifications) {
    tasks.push(
      api.getNotifications().then((d) => {
        state.notifications = d.notifications || [];
        state.unreadCount = Number(d.unreadCount || 0);
        for (const n of state.notifications) {
          seenNotificationIds.add(n.id);
        }
      })
    );
  }
  if (scope.all || scope.users) {
    tasks.push(
      api.getUsers().then((d) => {
        state.users = d.users || [];
      })
    );
  }
  if (scope.all || scope.invitations) {
    tasks.push(
      api.getInvitations().then((d) => {
        state.invitations = d.invitations || [];
      })
    );
  }
  if (scope.all || scope.settlements) {
    tasks.push(
      api.getSettlements().then((d) => {
        state.settlements = d.settlements || [];
      })
    );
  }
  if (scope.all || scope.annualSettlements) {
    tasks.push(
      api
        .listAnnualSettlements()
        .then((d) => {
          state.annualSettlementsOverview = d;
        })
        .catch(() => {})
    );
  }
  if (scope.all || scope.annualReadings) {
    tasks.push(
      api
        .getAdminAnnualReadings({
          year: state.annualReadingsYear,
          onlyWithMeters: state.annualReadingsOnlyWithMeters !== false,
        })
        .then((d) => {
          state.annualReadings = d;
          if (!state.annualReadingsYear && d?.year) {
            state.annualReadingsYear = d.year;
          }
        })
        .catch(() => {})
    );
  }
  if (scope.all || scope.water) {
    tasks.push(
      api
        .getWaterOverview()
        .then((d) => {
          state.waterOverview = d;
        })
        .catch(() => {})
    );
  }
  if (scope.all || scope.announcements) {
    tasks.push(
      api
        .getAnnouncements()
        .then((d) => {
          state.announcements = d.announcements || [];
          state.announcementsCounts = d.counts || { total: state.announcements.length, public: 0, membersOnly: 0, pinned: 0 };
        })
        .catch(() => {})
    );
  }
  if (scope.all || scope.messageThreads) {
    tasks.push(
      api
        .getMessageThreads()
        .then((d) => {
          state.messageThreads = d.threads || [];
          state.totalUnreadMessages = d.totalUnread || 0;
          if (Array.isArray(d.managerKeys)) state.managerMessageKeys = d.managerKeys;
        })
        .catch(() => {})
    );
    if (!state.e2eeState && !state.e2eeInitializing && state.user) {
      state.e2eeInitializing = true;
      tasks.push(
        api
          .getMessageKeys()
          .then(async (keyInfo) => {
            state.managerMessageKeys = keyInfo.managerKeys || state.managerMessageKeys || [];
            state.e2eeState = await ensureE2eeKeyState({
              userId: state.user.id,
              serverKey: keyInfo.ownKey || null,
              uploadPublicKey: (payload) => api.uploadMessagePublicKey(payload),
            });
          })
          .catch(() => {})
          .finally(() => {
            state.e2eeInitializing = false;
          })
      );
    }
  }
  if (scope.all || scope.apartments) {
    tasks.push(
      api.getApartments().then((d) => {
        state.apartments = d.apartments || [];
        state.apartmentsCounts = d.counts || {
          total: state.apartments.length,
          claimed: 0,
          invited: 0,
          unassigned: state.apartments.length,
          pendingRequests: 0,
        };
        state.residentAccounts = d.residentAccounts || [];
        state.assignedGarages = d.assignedGarages || {};
      })
    );
  }

  await Promise.all(tasks);
  if (state.user) {
    renderShell();
  }
}

function handleIncomingLiveNotification(payload) {
  const { notification, ticket, submission, unreadCount } = payload || {};
  if (!notification || seenNotificationIds.has(notification.id)) {
    return;
  }
  seenNotificationIds.add(notification.id);

  state.notifications = [notification, ...state.notifications.filter((n) => n.id !== notification.id)];
  if (typeof unreadCount === 'number') {
    state.unreadCount = unreadCount;
  } else {
    state.unreadCount = state.notifications.filter((n) => !n.read).length;
  }

  if (ticket) {
    const existingIdx = state.tickets.findIndex((t) => t.id === ticket.id);
    if (existingIdx !== -1) {
      state.tickets = [ticket, ...state.tickets.filter((t) => t.id !== ticket.id)];
    } else {
      state.tickets = [ticket, ...state.tickets];
    }
    state.ticketsCounts = computeLocalTicketCounts(state.tickets);
  }

  const isAnnualReading = notification.type === 'annual_reading' || Boolean(submission);
  const isDm = notification.type === 'dm_new';
  if (isAnnualReading) {
    refreshData({ annualReadings: true }).catch(() => {});
  }
  if (isDm) {
    refreshData({ messageThreads: true }).catch(() => {});
    if (notification.residentUserId && state.activeThreadUserId === notification.residentUserId && payload.directMessage) {
      if (!state.activeThreadMessages.some((m) => m.id === payload.directMessage.id)) {
        state.activeThreadMessages = [...state.activeThreadMessages, payload.directMessage];
      }
    }
  }

  renderShell();
  showToast({
    title: notification.title || (isAnnualReading ? 'Nowy odczyt liczników' : isDm ? 'Nowa wiadomość prywatna' : 'Nowe powiadomienie'),
    message: notification.message || '',
    variant: isAnnualReading || isDm ? 'positive' : 'info',
    actionLabel: isAnnualReading
      ? 'Zobacz odczyty'
      : isDm
        ? 'Otwórz rozmowę'
        : notification.ticketId
          ? 'Zobacz zgłoszenie'
          : '',
    onAction: isAnnualReading
      ? () => {
          state.settlementsSubTab = 'readings';
          navigate('rozliczenia');
        }
      : isDm
        ? () => {
            if (notification.residentUserId) {
              state.selectedThreadUserId = notification.residentUserId;
              state.activeThreadUserId = null;
            }
            navigate('wiadomosci');
          }
        : notification.ticketId
          ? () => openTicketFromNotification(notification.ticketId)
          : null,
    duration: 7500,
  });
}

function openTicketFromNotification(ticketId) {
  state.notifOpen = false;
  if (ticketId) {
    state.selectedTicketId = ticketId;
    state.ticketMobileDetail = true;
    const found = state.tickets.find((t) => t.id === ticketId);
    if (found) {
      state.ticketScope = isTicketClosed(found) ? 'history' : 'active';
      state.ticketCategory = 'all';
      state.ticketPriority = 'all';
      state.ticketStatus = 'all';
    } else {
      state.ticketScope = 'all';
      refreshData({ tickets: true }).catch(() => {});
    }
  }
  navigate('zgloszenia');
}

function startSse() {
  closeSse();
  disconnectSse = connectNotificationStream({
    onConnected: (payload) => {
      state.sseConnected = true;
      if (typeof payload?.unreadCount === 'number') {
        state.unreadCount = payload.unreadCount;
      }
      updateSseBadge();
    },
    onNotification: (payload) => {
      handleIncomingLiveNotification(payload);
    },
    onError: () => {
      state.sseConnected = false;
      updateSseBadge();
    },
  });
}

function updateSseBadge() {
  const dot = document.querySelector('[data-sse-dot]');
  const label = document.querySelector('[data-sse-label]');
  if (dot) dot.classList.toggle('is-offline', !state.sseConnected);
  if (label) label.textContent = state.sseConnected ? 'Powiadomienia na żywo' : 'Łączenie ze strumieniem…';
}

const actions = {
  async simulateTicket() {
    try {
      const payload = await api.simulateTicket();
      handleIncomingLiveNotification(payload);
    } catch (err) {
      showToast({ title: 'Błąd symulacji', message: err.message, variant: 'negative' });
    }
  },
  async markNotificationRead(id) {
    try {
      const res = await api.markNotificationRead(id);
      state.notifications = state.notifications.map((n) =>
        n.id === id ? { ...n, read: true } : n
      );
      state.unreadCount = res.unreadCount ?? state.notifications.filter((n) => !n.read).length;
      renderShell();
    } catch (err) {
      showToast({ title: 'Błąd powiadomień', message: err.message, variant: 'negative' });
    }
  },
  async markAllNotificationsRead() {
    try {
      const res = await api.markAllNotificationsRead();
      state.notifications = state.notifications.map((n) => ({ ...n, read: true }));
      state.unreadCount = res.unreadCount ?? 0;
      renderShell();
    } catch (err) {
      showToast({ title: 'Błąd powiadomień', message: err.message, variant: 'negative' });
    }
  },
};

function navigate(tab) {
  if (!VALID_TABS.has(tab)) return;
  state.activeTab = tab;
  state.notifOpen = false;
  if (window.location.hash !== `#${tab}`) {
    history.replaceState(null, '', `#${tab}`);
  }
  renderShell();
}

function renderActiveView(viewRoot) {
  const ctx = {
    state,
    navigate,
    actions,
    showToast,
    refreshData,
    devOutbox,
    renderView: () => renderShell(),
  };

  if (state.activeTab === 'mieszkania') {
    renderApartments(viewRoot, ctx);
  } else if (state.activeTab === 'woda') {
    renderWater(viewRoot, ctx);
  } else if (state.activeTab === 'rozliczenia') {
    renderSettlements(viewRoot, ctx);
  } else if (state.activeTab === 'ogloszenia') {
    renderAnnouncements(viewRoot, ctx);
  } else if (state.activeTab === 'wiadomosci') {
    renderMessages(viewRoot, ctx);
  } else if (state.activeTab === 'zgloszenia') {
    renderTickets(viewRoot, ctx);
  } else if (state.activeTab === 'konta') {
    renderUsers(viewRoot, ctx);
  } else {
    renderDashboard(viewRoot, ctx);
  }
}

function renderShell() {
  const user = state.user;
  if (!user) {
    renderLoginGate();
    return;
  }

  const navItems = [
    {
      id: 'pulpit',
      label: 'Pulpit',
      icon: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="3" y="3" width="6" height="6" rx="1.5"/><rect x="11" y="3" width="6" height="4" rx="1.5"/><rect x="11" y="9" width="6" height="8" rx="1.5"/><rect x="3" y="11" width="6" height="6" rx="1.5"/></svg>`,
    },
    {
      id: 'mieszkania',
      label: 'Mieszkania (72)',
      icon: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M3.5 17V5.5L10 3l6.5 2.5V17"/><path d="M7.5 17v-4h5v4M7.5 8.5h1.5M11 8.5h1.5"/></svg>`,
      pill: state.apartmentsCounts?.pendingRequests > 0 ? state.apartmentsCounts.pendingRequests : state.apartmentsCounts?.total || 72,
    },
    {
      id: 'woda',
      label: 'Woda i wodomierze',
      icon: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M10 2.8C10 2.8 4.8 8.8 4.8 12.6a5.2 5.2 0 1 0 10.4 0C15.2 8.8 10 2.8 10 2.8Z"/><path d="M7.8 13.2a2.4 2.4 0 0 0 2.2 2.1" stroke-linecap="round"/></svg>`,
      pill: (() => {
        const al = state.waterOverview?.alerts;
        if (!al) return null;
        const count =
          (al.lowBattery?.length || 0) +
          (al.fraud?.length || 0) +
          (al.reverseFlow?.length || 0);
        return count > 0 ? count : null;
      })(),
    },
    {
      id: 'rozliczenia',
      label: 'Rozliczenia roczne',
      icon: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M5 3h7l4 4v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z"/><path d="M12 3v4h4M7 11h6M7 14h4"/></svg>`,
      pill:
        state.annualSettlementsOverview?.coverage?.uploadedCount > 0
          ? `${state.annualSettlementsOverview.coverage.uploadedCount}/${state.annualSettlementsOverview.coverage.totalApartments || 72}`
          : state.settlements.length > 0
            ? state.settlements.length
            : null,
    },
    {
      id: 'ogloszenia',
      label: 'Ogłoszenia i uchwały',
      icon: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M4 9v2h2.8l5.5 3.2V5.8L6.8 9H4Z"/><path d="M14.5 7.5a3.5 3.5 0 0 1 0 5"/></svg>`,
      pill: state.announcementsCounts?.total > 0 ? state.announcementsCounts.total : null,
    },
    {
      id: 'wiadomosci',
      label: 'Wiadomości prywatne',
      icon: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><rect x="3" y="4.5" width="14" height="11" rx="2"/><path d="m3.5 5.5 6.5 5 6.5-5"/></svg>`,
      pill: state.totalUnreadMessages > 0 ? state.totalUnreadMessages : null,
    },
    {
      id: 'zgloszenia',
      label: 'Zgłoszenia',
      icon: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M4 5.5A1.5 1.5 0 0 1 5.5 4h9A1.5 1.5 0 0 1 16 5.5v7A1.5 1.5 0 0 1 14.5 14H8l-3.5 2.5V14H5.5A1.5 1.5 0 0 1 4 12.5v-7Z"/></svg>`,
      pill: state.ticketsCounts.nowe > 0 ? state.ticketsCounts.nowe : null,
    },
    {
      id: 'konta',
      label: 'Konta zarządców',
      icon: `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><circle cx="8" cy="7" r="2.6"/><path d="M3.2 15.8a4.8 4.8 0 0 1 9.6 0"/><circle cx="14.2" cy="8.2" r="2"/><path d="M13.5 15.5a3.5 3.5 0 0 1 3.7-2.2"/></svg>`,
      pill: state.users.length,
    },
  ];

  appEl.innerHTML = `
    <div class="shell">
      <header class="topbar">
        <div class="topbar__left">
          <a class="topbar__brand" href="#pulpit" data-nav-tab="pulpit">
            <svg class="brand-mark" style="width:34px;height:34px;" viewBox="0 0 40 40" aria-hidden="true">
              <rect x="1" y="1" width="38" height="38" rx="10" fill="none" stroke="url(#top-silver)" stroke-width="1.5" />
              <path d="M11 28V16l5-3v15M18 28V12l5-3v19M25 28V15l5-3v16" fill="none" stroke="url(#top-silver)" stroke-width="1.6" stroke-linejoin="round" />
              <defs>
                <linearGradient id="top-silver" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stop-color="#ffffff" />
                  <stop offset=".5" stop-color="#8e9298" />
                  <stop offset="1" stop-color="#e6e8eb" />
                </linearGradient>
              </defs>
            </svg>
            <div class="topbar__title-wrap">
              <span class="topbar__title">SM „OSIEDLE” Lasowice Wielkie — Panel Zarządcy</span>
              <span class="topbar__sub">ul. Osiedle 14 · 46-282 Lasowice Wielkie</span>
            </div>
          </a>
        </div>

        <div class="topbar__right">
          <button
            type="button"
            class="icon-btn"
            id="admin-fontsize-btn"
            aria-pressed="${largeText}"
            aria-label="Powiększ tekst"
            title="Powiększ tekst"
            style="font-size:0.82rem;font-weight:600;"
          ><span>A<sup>+</sup></span></button>

          <div class="notif-anchor">
            <button
              type="button"
              class="icon-btn"
              id="notif-bell-btn"
              aria-expanded="${state.notifOpen}"
              aria-label="Powiadomienia (nieprzeczytane: ${state.unreadCount})"
              title="Powiadomienia"
            >
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
                <path d="M10 3.2a4.8 4.8 0 0 1 4.8 4.8v2.6l1.4 2.2H3.8l1.4-2.2V8A4.8 4.8 0 0 1 10 3.2Z" />
                <path d="M8.1 15.4a2 2 0 0 0 3.8 0" />
              </svg>
              ${state.unreadCount > 0 ? `<span class="bell-badge num" id="bell-count">${state.unreadCount}</span>` : ''}
            </button>

            <div class="notif-popover" id="notif-popover" ${state.notifOpen ? '' : 'hidden'}>
              <div class="notif-popover__head">
                <strong>Powiadomienia (${state.unreadCount})</strong>
                ${
                  state.unreadCount > 0
                    ? `<button type="button" class="btn btn--ghost btn--xs" id="notif-read-all-btn">Oznacz wszystkie</button>`
                    : ''
                }
              </div>
              ${
                state.notifications.length === 0
                  ? `<div class="notif-empty">Brak powiadomień.</div>`
                  : `<ul class="notif-popover__list">
                      ${state.notifications
                        .slice(0, 12)
                        .map(
                          (n) => `
                        <li class="notif-item ${n.read ? '' : 'is-unread'}">
                          <span class="notif-dot" aria-hidden="true"></span>
                          <div class="notif-item__body">
                            ${
                              n.type === 'annual_reading'
                                ? `<span class="notif-type-pill notif-type-pill--reading">Stany liczników${n.apartmentNumber ? ` · lokal ${escapeHtml(n.apartmentNumber)}` : ''}</span>`
                                : ''
                            }
                            <p class="notif-item__title">${escapeHtml(n.title)}</p>
                            <p class="notif-item__msg">${escapeHtml(n.message)}</p>
                            <div class="notif-item__meta">
                              <span class="num">${formatDateTime(n.createdAt)}</span>
                              <div class="action-group">
                                ${
                                  n.type === 'annual_reading'
                                    ? `<button type="button" class="btn btn--ghost btn--xs" data-notif-open-reading="${escapeHtml(n.id)}">Zobacz odczyty</button>`
                                    : ''
                                }
                                ${
                                  n.type === 'dm_new' && n.residentUserId
                                    ? `<button type="button" class="btn btn--ghost btn--xs" data-notif-open-dm="${escapeHtml(n.id)}">Odpowiedz</button>`
                                    : ''
                                }
                                ${
                                  n.ticketId
                                    ? `<button type="button" class="btn btn--ghost btn--xs" data-notif-open-ticket="${escapeHtml(n.id)}">Otwórz</button>`
                                    : ''
                                }
                                ${
                                  !n.read
                                    ? `<button type="button" class="btn btn--ghost btn--xs" data-notif-read="${escapeHtml(n.id)}">OK</button>`
                                    : ''
                                }
                              </div>
                            </div>
                          </div>
                        </li>`
                        )
                        .join('')}
                    </ul>`
              }
            </div>
          </div>

          <a class="btn btn--ghost btn--sm" href="/" title="Wróć na stronę główną osiedla">
            <span aria-hidden="true">←</span>
            <span class="topbar__home-label">Strona główna</span>
          </a>

          <div class="user-pill" title="${escapeHtml(user.fullName)} (${escapeHtml(user.email || user.username)})">
            <span class="user-pill__avatar" aria-hidden="true">${escapeHtml(getInitials(user.fullName, user.username))}</span>
            <span class="user-pill__info">
              <span class="user-pill__name">${escapeHtml(user.fullName)}</span>
              <span class="user-pill__role">${user.role === 'admin' ? 'Administrator' : 'Zarządca'}</span>
            </span>
          </div>

          <button type="button" class="btn btn--ghost btn--sm" id="logout-btn">Wyloguj</button>
        </div>
      </header>

      <div class="workspace">
        <aside class="sidebar" aria-label="Nawigacja panelu">
          <nav class="sidenav">
            ${navItems
              .map(
                (item) => `
              <button
                type="button"
                class="sidenav__item ${state.activeTab === item.id ? 'is-active' : ''}"
                data-nav-tab="${item.id}"
                aria-current="${state.activeTab === item.id ? 'page' : 'false'}"
              >
                ${item.icon}
                <span>${item.label}</span>
                ${item.pill !== null && item.pill !== undefined ? `<span class="sidenav__pill">${item.pill}</span>` : ''}
              </button>`
              )
              .join('')}
          </nav>

          <div class="sidebar__foot">
            <strong>Prototyp Panelu Zarządcy</strong>
            Lekki interfejs administracyjny bez obciążającej sceny 3D.
            <div class="sse-status">
              <span class="sse-dot ${state.sseConnected ? '' : 'is-offline'}" data-sse-dot></span>
              <span data-sse-label>${state.sseConnected ? 'Powiadomienia na żywo' : 'Łączenie ze strumieniem…'}</span>
            </div>
          </div>
        </aside>

        <main id="admin-main" class="main-content"></main>
      </div>
    </div>
  `;

  // Bind shell events
  appEl.querySelectorAll('[data-nav-tab]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.preventDefault();
      navigate(el.dataset.navTab);
    });
  });

  appEl.querySelector('#admin-fontsize-btn')?.addEventListener('click', () => {
    largeText = !largeText;
    document.documentElement.classList.toggle('large-text', largeText);
    localStorage.setItem('sm-large-text', largeText ? '1' : '0');
    renderShell();
  });

  appEl.querySelector('#notif-bell-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    state.notifOpen = !state.notifOpen;
    renderShell();
  });

  appEl.querySelector('#notif-read-all-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    actions.markAllNotificationsRead();
  });

  appEl.querySelectorAll('[data-notif-read]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      actions.markNotificationRead(btn.dataset.notifRead);
    });
  });

  appEl.querySelectorAll('[data-notif-open-ticket]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const nid = btn.dataset.notifOpenTicket;
      const item = state.notifications.find((n) => n.id === nid);
      if (item && !item.read) {
        await actions.markNotificationRead(nid);
      }
      openTicketFromNotification(item?.ticketId || null);
    });
  });

  appEl.querySelectorAll('[data-notif-open-dm]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const nid = btn.dataset.notifOpenDm;
      const item = state.notifications.find((n) => n.id === nid);
      if (item && !item.read) {
        await actions.markNotificationRead(nid);
      }
      if (item?.residentUserId) {
        state.selectedThreadUserId = item.residentUserId;
        state.activeThreadUserId = null;
      }
      navigate('wiadomosci');
    });
  });

  appEl.querySelectorAll('[data-notif-open-reading]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const nid = btn.dataset.notifOpenReading;
      const item = state.notifications.find((n) => n.id === nid);
      if (item && !item.read) {
        await actions.markNotificationRead(nid);
      }
      state.settlementsSubTab = 'readings';
      refreshData({ annualReadings: true }).catch(() => {});
      navigate('rozliczenia');
    });
  });

  appEl.querySelector('#logout-btn')?.addEventListener('click', async () => {
    closeSse();
    try {
      await api.logout();
    } catch {
      // ignore network error on logout
    }
    state.user = null;
    state.settlementDraft = null;
    state.notifOpen = false;
    state.e2eeState = null;
    state.e2eeInitializing = false;
    state.managerMessageKeys = [];
    state.dmDecryptedCache = {};
    state.dmSafetyPairIds = {};
    state.activeThreadResidentKey = null;
    seenNotificationIds.clear();
    renderLoginGate();
  });

  const mainEl = appEl.querySelector('#admin-main');
  if (mainEl) {
    renderActiveView(mainEl);
  }
}

document.addEventListener('click', (e) => {
  if (!state.notifOpen) return;
  const anchor = document.querySelector('.notif-anchor');
  if (anchor && !anchor.contains(e.target)) {
    state.notifOpen = false;
    renderShell();
  }
});

window.addEventListener('hashchange', () => {
  if (!state.user) return;
  const tab = readInitialTab();
  if (tab !== state.activeTab) {
    state.activeTab = tab;
    renderShell();
  }
});

function renderWrongRoleNotice() {
  appEl.innerHTML = `
    <div class="login-screen">
      <section class="login-card" style="text-align:center;">
        <h1 class="login-brand__title" style="margin-bottom:8px;"><span class="silver-text">Konto mieszkańca</span></h1>
        <p class="login-desc">Jesteś zalogowany jako mieszkaniec (${escapeHtml(state.user?.email || '')}). Ten adres służy wyłącznie do administracji spółdzielnią.</p>
        <div class="stack-lg" style="gap:10px;">
          <a href="/mieszkaniec" class="btn btn--silver">Przejdź do Panelu Mieszkańca →</a>
          <button type="button" id="wrong-role-logout" class="btn btn--ghost">Wyloguj się i zaloguj jako zarządca</button>
        </div>
      </section>
    </div>
  `;
  appEl.querySelector('#wrong-role-logout')?.addEventListener('click', async () => {
    await api.logout().catch(() => {});
    state.user = null;
    renderLoginGate();
  });
}

async function initAuthenticatedSession() {
  if (state.user && state.user.role === 'mieszkaniec') {
    closeSse();
    renderWrongRoleNotice();
    return;
  }
  renderBoot();
  try {
    await refreshData({ all: true });
    devOutbox.refresh();
    startSse();
  } catch (err) {
    if (err.status === 401) {
      handleUnauthorized();
    } else {
      showToast({ title: 'Błąd pobierania danych', message: err.message, variant: 'negative' });
      renderShell();
    }
  }
}

async function boot() {
  renderBoot();

  try {
    const cfg = await api.getAuthConfig();
    state.mailMode = cfg?.mailMode || 'smtp';
    await devOutbox.init(state.mailMode);
  } catch {
    state.mailMode = 'smtp';
  }

  try {
    const me = await api.getMe();
    if (me?.authenticated && me.user) {
      state.user = me.user;
      await initAuthenticatedSession();
      return;
    }
  } catch {
    // 401 or unauthenticated -> show login gate
  }
  renderLoginGate();
}

boot();
