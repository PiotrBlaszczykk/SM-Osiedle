import '@fontsource-variable/inter';
import '@fontsource-variable/inter-tight';
import '../admin/styles.css';

import { computeRemainingMs, formatCountdown } from '../admin/annualHelpers.js';
import { escapeHtml } from '../admin/calc.js';
import { createDevOutboxController } from '../admin/devOutbox.js';
import { renderAnnualBannerHtml } from './annualReadingsSection.js';
import {
  closeImportantAnnouncementModal,
  openImportantAnnouncementModal,
  renderImportantBannerHtml,
} from './importantBanner.js';
import { formatDateTime } from '../admin/calc.js';
import { connectResidentNotificationStream, residentApi, setUnauthorizedHandler } from './api.js';
import { renderResidentAnnouncements, renderResidentMessages } from './views/extras.js';
import { renderResidentTickets } from './views/tickets.js';
import { computeLocalTicketCounts, isTicketClosed } from '../shared/ticketUi.js';
import { ensureE2eeKeyState } from '../shared/e2ee.js';
import { createDevDateController } from './devDateWidget.js';
import { renderResidentAuth } from './views/auth.js';
import { renderResidentPanel } from './views/panel.js';

const appEl = document.getElementById('app');
const toastRoot = document.getElementById('toast-root');
const devOutboxRoot = document.getElementById('dev-outbox-root');
const devDateRoot = document.getElementById('dev-date-root');
const annualModalRoot = document.getElementById('annual-modal-root');

let largeText = localStorage.getItem('sm-large-text') === '1';
if (largeText) document.documentElement.classList.add('large-text');

const state = {
  user: null,
  mailMode: 'smtp',
  residentData: null,
  apartmentsSummary: [],
  selectedApartmentId: null,
  selectedFeeYear: null,
  annualData: null,
  annualFetchedAtMs: Date.now(),
  annualDrafts: {},
  waterData: null,
  annualSettlementsData: null,
  selectedSettlementYearByApt: {},
  activeTab: readInitialTab(),
  announcements: [],
  importantPending: [],
  announcementsFilter: 'all',
  tickets: [],
  ticketsCounts: { total: 0, active: 0, history: 0, nowe: 0, zaplanowane: 0, w_trakcie: 0, gotowe: 0, bez_rozwiazania: 0 },
  ticketScope: 'active',
  ticketCategory: 'all',
  ticketSearch: '',
  selectedTicketId: null,
  ticketMobileDetail: false,
  messages: [],
  unreadMessages: 0,
  notifications: [],
  unreadNotifications: 0,
  notifOpen: false,
  e2eeState: null,
  e2eeInitializing: false,
  managerMessageKeys: [],
  dmDecryptedCache: {},
  dmSafetyPairIds: {},
};

const VALID_RES_TABS = new Set(['pulpit', 'ogloszenia', 'zgloszenia', 'wiadomosci']);
let disconnectResSse = null;
const seenResNotifIds = new Set();

function readInitialTab() {
  const hash = window.location.hash.replace(/^#/, '').trim();
  const valid = new Set(['pulpit', 'ogloszenia', 'zgloszenia', 'wiadomosci']);
  return valid.has(hash) ? hash : 'pulpit';
}

function closeResSse() {
  if (typeof disconnectResSse === 'function') {
    disconnectResSse();
    disconnectResSse = null;
  }
}

function navigateRes(tab) {
  if (!VALID_RES_TABS.has(tab)) return;
  state.activeTab = tab;
  state.notifOpen = false;
  if (window.location.hash !== `#${tab}`) {
    history.replaceState(null, '', `#${tab}`);
  }
  if (tab === 'wiadomosci' && state.unreadMessages > 0) {
    residentApi.markMessagesRead().then((r) => {
      state.unreadMessages = 0;
      state.unreadNotifications = r.unreadCount ?? state.unreadNotifications;
      state.messages = state.messages.map((m) => ({ ...m, readByResident: true }));
      state.notifications = state.notifications.map((n) => (n.type === 'dm_new' ? { ...n, read: true } : n));
      renderShell();
    }).catch(() => {});
  }
  renderShell();
}

let countdownTimerId = null;

function stopCountdownTicker() {
  if (countdownTimerId !== null) {
    clearInterval(countdownTimerId);
    countdownTimerId = null;
  }
}

function startCountdownTicker() {
  stopCountdownTicker();
  const win = state.annualData?.window;
  if (!win || (win.phase !== 'upcoming' && win.phase !== 'open')) return;

  const updateTick = () => {
    const remaining = computeRemainingMs(state.annualData?.window, state.annualFetchedAtMs);
    const formatted = formatCountdown(remaining);
    document.querySelectorAll('[data-annual-countdown]').forEach((el) => {
      el.textContent = formatted;
    });
  };

  updateTick();
  countdownTimerId = setInterval(updateTick, 1000);
}

function handleResLiveNotification(payload) {
  const { notification, unreadCount, message, ticket, importantAnnouncement } = payload || {};
  if (!notification || seenResNotifIds.has(notification.id)) return;
  seenResNotifIds.add(notification.id);

  state.notifications = [notification, ...state.notifications.filter((n) => n.id !== notification.id)];
  state.unreadNotifications = typeof unreadCount === 'number'
    ? unreadCount
    : state.notifications.filter((n) => !n.read).length;

  if (message && !state.messages.some((m) => m.id === message.id)) {
    state.messages = [...state.messages, message];
    if (state.activeTab !== 'wiadomosci') {
      state.unreadMessages += 1;
    }
  }
  if (ticket) {
    const idx = state.tickets.findIndex((t) => t.id === ticket.id);
    if (idx !== -1) {
      state.tickets = state.tickets.map((t, i) => (i === idx ? ticket : t));
    } else {
      state.tickets = [ticket, ...state.tickets];
    }
    state.ticketsCounts = computeLocalTicketCounts(state.tickets);
  }
  if (importantAnnouncement && importantAnnouncement.id) {
    const annWithStatus = {
      ...importantAnnouncement,
      important: true,
      acknowledged: false,
      acknowledgedAt: null,
    };
    const annIdx = state.announcements.findIndex((a) => a.id === annWithStatus.id);
    if (annIdx !== -1) {
      state.announcements = state.announcements.map((a, i) => (i === annIdx ? annWithStatus : a));
    } else {
      state.announcements = [annWithStatus, ...state.announcements];
    }
    state.importantPending = [
      annWithStatus,
      ...state.importantPending.filter((a) => a.id !== annWithStatus.id),
    ];
  }

  renderShell();
  showToast({
    title: notification.title || 'Nowe powiadomienie',
    message: notification.message || '',
    variant: notification.type === 'dm_new' ? 'positive' : 'info',
  });
}

async function handleAcknowledgeImportant(announcementId) {
  const res = await residentApi.acknowledgeAnnouncement(announcementId);
  const ackAt = res?.acknowledgedAt || new Date().toISOString();

  state.importantPending = Array.isArray(res?.pending)
    ? res.pending
    : state.importantPending.filter((a) => a.id !== announcementId);

  state.announcements = state.announcements.map((a) =>
    a.id === announcementId ? { ...a, acknowledged: true, acknowledgedAt: ackAt } : a
  );

  state.notifications = state.notifications.map((n) =>
    n.type === 'important_announcement' && n.relatedId === announcementId ? { ...n, read: true } : n
  );
  if (typeof res?.unreadNotificationsCount === 'number') {
    state.unreadNotifications = res.unreadNotificationsCount;
  } else {
    state.unreadNotifications = state.notifications.filter((n) => !n.read).length;
  }

  renderShell();
  showToast({
    title: 'Potwierdzono zapoznanie się z ogłoszeniem',
    message:
      state.importantPending.length > 0
        ? `Pozostało do potwierdzenia: ${state.importantPending.length}.`
        : 'Pasek powiadomienia został ukryty. Ogłoszenie pozostaje dostępne na tablicy.',
    variant: 'positive',
  });
  return res;
}

function openImportantModalFor(annOrId) {
  const ann =
    typeof annOrId === 'string'
      ? state.importantPending.find((a) => a.id === annOrId) ||
        state.announcements.find((a) => a.id === annOrId) ||
        null
      : annOrId || state.importantPending[0] || null;
  if (!ann) {
    navigateRes('ogloszenia');
    return;
  }
  openImportantAnnouncementModal({
    announcement: ann,
    pendingList: state.importantPending,
    onAcknowledge: handleAcknowledgeImportant,
    onGoToBoard: () => navigateRes('ogloszenia'),
  });
}

function startResSse() {
  closeResSse();
  disconnectResSse = connectResidentNotificationStream({
    onConnected: (payload) => {
      if (typeof payload?.unreadCount === 'number') {
        state.unreadNotifications = payload.unreadCount;
      }
    },
    onNotification: handleResLiveNotification,
    onError: () => {},
  });
}

function showToast({ title, message = '', variant = 'info', duration = 5200 }) {
  const el = document.createElement('div');
  el.className = `toast toast--${variant}`;
  el.innerHTML = `
    <div class="toast__body">
      <p class="toast__title">${escapeHtml(title)}</p>
      ${message ? `<p class="toast__msg">${escapeHtml(message)}</p>` : ''}
    </div>
    <button type="button" class="toast__close" aria-label="Zamknij powiadomienie">×</button>
  `;
  const remove = () => el.remove();
  el.querySelector('.toast__close')?.addEventListener('click', remove);
  toastRoot.appendChild(el);
  if (duration > 0) setTimeout(remove, duration);
}

const devOutbox = createDevOutboxController(devOutboxRoot, { showToast });

async function refreshAnnualReadings({ render = true } = {}) {
  if (!state.user || state.user.role !== 'mieszkaniec') return;
  try {
    const data = await residentApi.getAnnualReadings();
    state.annualData = data;
    state.annualFetchedAtMs = Date.now();
    devDateWidget.setWindowInfo(data?.window || null);
    if (render) {
      renderShell();
    }
  } catch {
    // keep previous state on transient failure
  }
}

const devDateWidget = createDevDateController(devDateRoot, {
  showToast,
  onDateChanged: async () => {
    await refreshAnnualReadings({ render: true });
  },
});

function syncDevDateWidgetVisibility() {
  const isDevEnv = import.meta.env.DEV || state.mailMode === 'dev_outbox';
  const showForResident = Boolean(isDevEnv && state.user && state.user.role === 'mieszkaniec');
  devDateWidget.configure({
    enabled: showForResident,
    hasOutboxBelow: devOutbox.isEnabled(),
    windowInfo: state.annualData?.window || null,
  });
}

setUnauthorizedHandler(() => {
  stopCountdownTicker();
  state.user = null;
  state.residentData = null;
  state.annualData = null;
  state.annualDrafts = {};
  state.waterData = null;
  state.annualSettlementsData = null;
  state.selectedSettlementYearByApt = {};
  state.importantPending = [];
  if (annualModalRoot) annualModalRoot.innerHTML = '';
  closeImportantAnnouncementModal();
  syncDevDateWidgetVisibility();
  renderAuthGate();
});

let bootHintTimer = null;

function renderBoot() {
  if (bootHintTimer) clearTimeout(bootHintTimer);
  appEl.innerHTML = `
    <div class="boot-screen">
      <div class="boot-card">
        <span class="spinner" aria-hidden="true"></span>
        <div>
          <span>Weryfikacja sesji Panelu Mieszkańca…</span>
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

function renderWrongRoleNotice() {
  stopCountdownTicker();
  syncDevDateWidgetVisibility();
  appEl.innerHTML = `
    <div class="login-screen">
      <section class="login-card" style="text-align:center;">
        <h1 class="login-brand__title" style="margin-bottom:8px;"><span class="silver-text">Konto administracji</span></h1>
        <p class="login-desc">Jesteś aktualnie zalogowany jako zarządca (${escapeHtml(state.user?.username || '')}). Podstrona /mieszkaniec jest przeznaczona dla kont mieszkańców.</p>
        <div class="stack-lg" style="gap:10px;">
          <a href="/zarzadca" class="btn btn--silver">Przejdź do Panelu Zarządcy →</a>
          <button type="button" id="res-wrong-role-logout" class="btn btn--ghost">Wyloguj i zaloguj jako mieszkaniec</button>
        </div>
      </section>
    </div>
  `;
  appEl.querySelector('#res-wrong-role-logout')?.addEventListener('click', async () => {
    await residentApi.logout().catch(() => {});
    state.user = null;
    renderAuthGate();
  });
}

function renderAuthGate() {
  stopCountdownTicker();
  syncDevDateWidgetVisibility();
  renderResidentAuth(appEl, {
    apartmentsSummary: state.apartmentsSummary,
    onSuccess: async (user) => {
      state.user = user;
      await initSession();
    },
    onMailSent: () => {
      devOutbox.refresh();
    },
  });
}

function scrollToAnnualReadingsForm() {
  const section = document.getElementById('annual-readings-section');
  if (!section) return;
  section.scrollIntoView({ behavior: 'smooth', block: 'start' });
  setTimeout(() => {
    const firstInput = section.querySelector('.annual-meter-input');
    if (firstInput && typeof firstInput.focus === 'function') {
      firstInput.focus({ preventScroll: true });
    }
  }, 320);
}

function renderShell() {
  if (!state.user || !state.residentData) {
    renderAuthGate();
    return;
  }

  const apartments =
    state.residentData.apartments ||
    (state.residentData.apartment ? [state.residentData.apartment] : []);
  const apt =
    apartments.find((a) => a.id === state.selectedApartmentId) ||
    apartments[0] ||
    state.residentData.apartment;
  const user = state.residentData.user;
  const topbarSub =
    apartments.length > 1
      ? `Lokale: ${apartments.map((a) => a.number).join(', ')}`
      : `${apt.address} · Blok ${apt.block}`;

  const importantBannerHtml = renderImportantBannerHtml(state.importantPending);
  const bannerHtml = renderAnnualBannerHtml({
    annualData: state.annualData,
    selectedApartmentNumber: apt?.number,
    fetchedAtMs: state.annualFetchedAtMs,
  });

  appEl.innerHTML = `
    <div class="resident-shell">
      ${importantBannerHtml}
      ${bannerHtml}

      <header class="topbar">
        <div class="topbar__left">
          <a class="topbar__brand" href="/">
            <svg class="brand-mark" style="width:34px;height:34px;" viewBox="0 0 40 40" aria-hidden="true">
              <rect x="1" y="1" width="38" height="38" rx="10" fill="none" stroke="url(#rtop-silver)" stroke-width="1.5" />
              <path d="M11 28V16l5-3v15M18 28V12l5-3v19M25 28V15l5-3v16" fill="none" stroke="url(#rtop-silver)" stroke-width="1.6" stroke-linejoin="round" />
              <defs>
                <linearGradient id="rtop-silver" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stop-color="#ffffff" />
                  <stop offset=".5" stop-color="#8e9298" />
                  <stop offset="1" stop-color="#e6e8eb" />
                </linearGradient>
              </defs>
            </svg>
            <div class="topbar__titles">
              <span class="topbar__name">Panel Mieszkańca</span>
              <span class="topbar__sub">${escapeHtml(topbarSub)}</span>
            </div>
          </a>
        </div>

        <div class="topbar__right">
          <button
            type="button"
            class="icon-btn"
            id="res-fontsize-btn"
            aria-pressed="${largeText}"
            title="Powiększ lub pomniejsz tekst"
          >
            A<sup>+</sup>
          </button>

          <div class="notif-anchor">
            <button
              type="button"
              class="icon-btn"
              id="res-notif-bell-btn"
              aria-expanded="${state.notifOpen}"
              aria-label="Powiadomienia (nieprzeczytane: ${state.unreadNotifications})"
              title="Powiadomienia prywatne"
            >
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
                <path d="M10 3.2a4.8 4.8 0 0 1 4.8 4.8v2.6l1.4 2.2H3.8l1.4-2.2V8A4.8 4.8 0 0 1 10 3.2Z" />
                <path d="M8.1 15.4a2 2 0 0 0 3.8 0" />
              </svg>
              ${state.unreadNotifications > 0 ? `<span class="bell-badge num">${state.unreadNotifications}</span>` : ''}
            </button>

            <div class="notif-popover" id="res-notif-popover" ${state.notifOpen ? '' : 'hidden'}>
              <div class="notif-popover__head">
                <strong>Twoje powiadomienia (${state.unreadNotifications})</strong>
                ${
                  state.unreadNotifications > 0
                    ? `<button type="button" class="btn btn--ghost btn--xs" id="res-notif-read-all-btn">Oznacz wszystkie</button>`
                    : ''
                }
              </div>
              ${
                state.notifications.length === 0
                  ? `<div class="notif-empty">Brak prywatnych powiadomień.</div>`
                  : `<ul class="notif-popover__list">
                      ${state.notifications
                        .slice(0, 12)
                        .map(
                          (n) => `
                        <li class="notif-item ${n.read ? '' : 'is-unread'}">
                          <span class="notif-dot" aria-hidden="true"></span>
                          <div class="notif-item__body">
                            <p class="notif-item__title">${escapeHtml(n.title)}</p>
                            <p class="notif-item__msg">${escapeHtml(n.message)}</p>
                            <div class="notif-item__meta">
                              <span class="num">${formatDateTime(n.createdAt)}</span>
                              <div class="action-group">
                                ${
                                  n.type === 'dm_new'
                                    ? `<button type="button" class="btn btn--ghost btn--xs" data-res-notif-open="wiadomosci" data-res-notif-id="${escapeHtml(n.id)}">Otwórz wiadomość</button>`
                                    : n.type === 'important_announcement'
                                      ? `<button type="button" class="btn btn--ghost btn--xs" data-res-notif-ann-id="${escapeHtml(n.relatedId || '')}" data-res-notif-id="${escapeHtml(n.id)}">Wyświetl ogłoszenie</button>`
                                      : n.type === 'ticket_comment' || n.type === 'ticket_status'
                                        ? `<button type="button" class="btn btn--ghost btn--xs" data-res-notif-ticket-id="${escapeHtml(n.relatedId || n.ticketId || '')}" data-res-notif-id="${escapeHtml(n.id)}">Otwórz sprawę</button>`
                                        : `<button type="button" class="btn btn--ghost btn--xs" data-res-notif-open="zgloszenia" data-res-notif-id="${escapeHtml(n.id)}">Zobacz</button>`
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

          <a href="/" class="btn btn--ghost btn--sm">Strona osiedla</a>
          <span class="badge badge--positive">${escapeHtml(user.fullName)}</span>
          <button type="button" class="btn btn--ghost btn--sm" id="res-logout-btn">Wyloguj</button>
        </div>
      </header>

      <nav class="res-tabs" aria-label="Sekcje Panelu Mieszkańca">
        <button type="button" class="res-tab ${state.activeTab === 'pulpit' ? 'is-active' : ''}" data-res-tab="pulpit">Pulpit i opłaty</button>
        <button type="button" class="res-tab ${state.activeTab === 'ogloszenia' ? 'is-active' : ''}" data-res-tab="ogloszenia">
          Ogłoszenia i uchwały
          ${
            state.importantPending.length > 0
              ? `<span class="sidenav__pill sidenav__pill--important" style="margin-left:4px;" title="Ważne ogłoszenia do potwierdzenia">${state.importantPending.length}</span>`
              : state.announcements.filter((a) => a.visibility === 'members_only').length > 0
                ? `<span class="sidenav__pill" style="margin-left:4px;">${state.announcements.filter((a) => a.visibility === 'members_only').length}</span>`
                : ''
          }
        </button>
        <button type="button" class="res-tab ${state.activeTab === 'zgloszenia' ? 'is-active' : ''}" data-res-tab="zgloszenia">
          Zgłoszenia
          ${
            (state.ticketsCounts?.active ?? 0) > 0
              ? `<span class="sidenav__pill" style="margin-left:4px;" title="Aktywne zgłoszenia">${state.ticketsCounts.active}</span>`
              : state.tickets.length > 0
                ? `<span class="sidenav__pill" style="margin-left:4px;">${state.tickets.length}</span>`
                : ''
          }
        </button>
        <button type="button" class="res-tab ${state.activeTab === 'wiadomosci' ? 'is-active' : ''}" data-res-tab="wiadomosci">
          Wiadomości
          ${state.unreadMessages > 0 ? `<span class="sidenav__pill" style="margin-left:4px;">${state.unreadMessages}</span>` : ''}
        </button>
      </nav>

      <main id="resident-main" class="resident-main"></main>
    </div>
  `;

  appEl.querySelectorAll('[data-important-banner-open]').forEach((el) => {
    el.addEventListener('click', (e) => {
      e.stopPropagation();
      openImportantModalFor(el.dataset.importantBannerOpen);
    });
    if (el.getAttribute('role') === 'button') {
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          openImportantModalFor(el.dataset.importantBannerOpen);
        }
      });
    }
  });

  appEl.querySelector('#annual-banner-scroll-btn')?.addEventListener('click', (e) => {
    const targetAptId = e.currentTarget.dataset.targetAptId;
    if (targetAptId && targetAptId !== apt?.id) {
      state.selectedApartmentId = targetAptId;
      renderShell();
      setTimeout(scrollToAnnualReadingsForm, 50);
    } else {
      scrollToAnnualReadingsForm();
    }
  });

  appEl.querySelector('#res-fontsize-btn')?.addEventListener('click', () => {
    largeText = !largeText;
    document.documentElement.classList.toggle('large-text', largeText);
    localStorage.setItem('sm-large-text', largeText ? '1' : '0');
    renderShell();
  });

  appEl.querySelectorAll('[data-res-tab]').forEach((btn) => {
    btn.addEventListener('click', () => navigateRes(btn.dataset.resTab));
  });

  appEl.querySelector('#res-notif-bell-btn')?.addEventListener('click', (e) => {
    e.stopPropagation();
    state.notifOpen = !state.notifOpen;
    renderShell();
  });

  appEl.querySelector('#res-notif-read-all-btn')?.addEventListener('click', async (e) => {
    e.stopPropagation();
    await residentApi.markAllNotificationsRead().catch(() => {});
    state.notifications = state.notifications.map((n) => ({ ...n, read: true }));
    state.unreadNotifications = 0;
    renderShell();
  });

  appEl.querySelectorAll('[data-res-notif-ann-id]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const nid = btn.dataset.resNotifId;
      const annId = btn.dataset.resNotifAnnId;
      state.notifOpen = false;
      if (nid) {
        await residentApi.markNotificationRead(nid).catch(() => {});
        state.notifications = state.notifications.map((n) => (n.id === nid ? { ...n, read: true } : n));
        state.unreadNotifications = state.notifications.filter((n) => !n.read).length;
      }
      renderShell();
      openImportantModalFor(annId);
    });
  });

  appEl.querySelectorAll('[data-res-notif-ticket-id]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const nid = btn.dataset.resNotifId;
      const ticketId = btn.dataset.resNotifTicketId;
      state.notifOpen = false;
      if (nid) {
        await residentApi.markNotificationRead(nid).catch(() => {});
        state.notifications = state.notifications.map((n) => (n.id === nid ? { ...n, read: true } : n));
        state.unreadNotifications = state.notifications.filter((n) => !n.read).length;
      }
      if (ticketId) {
        state.selectedTicketId = ticketId;
        state.ticketMobileDetail = true;
        const found = state.tickets.find((t) => t.id === ticketId);
        if (found) {
          state.ticketScope = isTicketClosed(found) ? 'history' : 'active';
          state.ticketCategory = 'all';
        } else {
          state.ticketScope = 'all';
          state.ticketCategory = 'all';
          const res = await residentApi.getTickets().catch(() => null);
          if (res) {
            state.tickets = res.tickets || [];
            state.ticketsCounts = res.counts || computeLocalTicketCounts(state.tickets);
          }
        }
      }
      navigateRes('zgloszenia');
    });
  });

  appEl.querySelectorAll('[data-res-notif-open]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const nid = btn.dataset.resNotifId;
      const tab = btn.dataset.resNotifOpen;
      if (nid) {
        await residentApi.markNotificationRead(nid).catch(() => {});
        state.notifications = state.notifications.map((n) => (n.id === nid ? { ...n, read: true } : n));
        state.unreadNotifications = state.notifications.filter((n) => !n.read).length;
      }
      navigateRes(tab);
    });
  });

  appEl.querySelector('#res-logout-btn')?.addEventListener('click', async () => {
    closeResSse();
    seenResNotifIds.clear();
    stopCountdownTicker();
    await residentApi.logout().catch(() => {});
    state.user = null;
    state.residentData = null;
    state.selectedApartmentId = null;
    state.annualData = null;
    state.annualDrafts = {};
    state.waterData = null;
    state.annualSettlementsData = null;
    state.selectedSettlementYearByApt = {};
    state.announcements = [];
    state.importantPending = [];
    state.tickets = [];
    state.ticketsCounts = { total: 0, active: 0, history: 0, nowe: 0, zaplanowane: 0, w_trakcie: 0, gotowe: 0, bez_rozwiazania: 0 };
    state.selectedTicketId = null;
    state.ticketScope = 'active';
    state.ticketCategory = 'all';
    state.ticketSearch = '';
    state.ticketMobileDetail = false;
    state.messages = [];
    state.notifications = [];
    state.unreadMessages = 0;
    state.unreadNotifications = 0;
    state.notifOpen = false;
    state.e2eeState = null;
    state.e2eeInitializing = false;
    state.managerMessageKeys = [];
    state.dmDecryptedCache = {};
    state.dmSafetyPairIds = {};
    if (annualModalRoot) annualModalRoot.innerHTML = '';
    closeImportantAnnouncementModal();
    devDateWidget.close();
    syncDevDateWidgetVisibility();
    renderAuthGate();
  });

  const mainEl = appEl.querySelector('#resident-main');
  if (state.activeTab === 'ogloszenia') {
    renderResidentAnnouncements(mainEl, {
      announcements: state.announcements,
      filter: state.announcementsFilter,
      onFilterChange: (f) => {
        state.announcementsFilter = f;
        renderShell();
      },
      onOpenImportant: (ann) => openImportantModalFor(ann),
    });
  } else if (state.activeTab === 'zgloszenia') {
    renderResidentTickets(mainEl, {
      user: state.user,
      apartments: state.residentData?.apartments || (apt ? [apt] : []),
      tickets: state.tickets,
      ticketsCounts: state.ticketsCounts,
      scope: state.ticketScope,
      category: state.ticketCategory,
      search: state.ticketSearch,
      selectedTicketId: state.selectedTicketId,
      mobileDetailOpen: state.ticketMobileDetail,
      onStateChange: (patch) => {
        Object.assign(state, patch);
        renderShell();
      },
      onTicketUpdated: async ({ updatedTicket = null, selectTicketId = null, scope = null, category = null, mobileDetailOpen = null } = {}) => {
        if (scope) state.ticketScope = scope;
        if (category) state.ticketCategory = category;
        if (typeof mobileDetailOpen === 'boolean') state.ticketMobileDetail = mobileDetailOpen;
        if (selectTicketId) state.selectedTicketId = selectTicketId;
        if (updatedTicket) {
          const idx = state.tickets.findIndex((t) => t.id === updatedTicket.id);
          if (idx !== -1) state.tickets = state.tickets.map((t, i) => (i === idx ? updatedTicket : t));
          else state.tickets = [updatedTicket, ...state.tickets];
          state.ticketsCounts = computeLocalTicketCounts(state.tickets);
        } else {
          const res = await residentApi.getTickets().catch(() => null);
          if (res) {
            state.tickets = res.tickets || [];
            state.ticketsCounts = res.counts || computeLocalTicketCounts(state.tickets);
          }
        }
        renderShell();
      },
      onOpenMessages: () => navigateRes('wiadomosci'),
      showToast,
    });
  } else if (state.activeTab === 'wiadomosci') {
    renderResidentMessages(mainEl, {
      user: state.user,
      messages: state.messages,
      e2eeState: state.e2eeState,
      managerKeys: state.managerMessageKeys,
      decryptedCache: state.dmDecryptedCache,
      safetyPairIds: state.dmSafetyPairIds,
      onE2eeStateChange: (update) => {
        if (update.initRequested) {
          state.e2eeInitializing = true;
          return;
        }
        if (update.resetCache) {
          state.dmDecryptedCache = {};
          state.dmSafetyPairIds = {};
        }
        if (update.e2eeState !== undefined) state.e2eeState = update.e2eeState;
        if (update.managerKeys !== undefined) state.managerMessageKeys = update.managerKeys;
        state.e2eeInitializing = false;
        renderShell();
      },
      onRequestRender: () => {
        if (state.activeTab === 'wiadomosci') renderShell();
      },
      onMessageSent: async () => {
        const res = await residentApi.getMessages().catch(() => null);
        if (res) {
          state.messages = res.messages || [];
          state.unreadMessages = res.unreadCount || 0;
          if (Array.isArray(res.managerKeys)) state.managerMessageKeys = res.managerKeys;
        }
        renderShell();
      },
      showToast,
    });
  } else renderResidentPanel(mainEl, {
    data: state.residentData,
    selectedApartmentId: apt?.id || null,
    selectedFeeYear: state.selectedFeeYear,
    annualData: state.annualData,
    annualDrafts: state.annualDrafts,
    waterData: state.waterData,
    annualSettlementsData: state.annualSettlementsData,
    selectedSettlementYearByApt: state.selectedSettlementYearByApt,
    annualModalRoot,
    onSelectApartment: (aptId) => {
      state.selectedApartmentId = aptId;
      renderShell();
    },
    onSelectYear: (year) => {
      state.selectedFeeYear = year;
      renderShell();
    },
    onSelectSettlementYear: (apartmentCode, year) => {
      state.selectedSettlementYearByApt = {
        ...state.selectedSettlementYearByApt,
        [apartmentCode]: year,
      };
      renderShell();
    },
    onProfileUpdated: async () => {
      state.residentData = await residentApi.getResidentMe();
      state.user = state.residentData.user;
      await refreshAnnualReadings({ render: false });
      renderShell();
    },
    onAnnualSubmitted: async () => {
      await refreshAnnualReadings({ render: true });
    },
    showToast,
  });

  syncDevDateWidgetVisibility();
  startCountdownTicker();
}

async function initSession() {
  if (state.user && state.user.role !== 'mieszkaniec') {
    renderWrongRoleNotice();
    return;
  }
  try {
    const [residentData, annualData, waterData, annualSettlementsData, annRes, impRes, tktRes, msgRes, ntfRes] = await Promise.all([
      residentApi.getResidentMe(),
      residentApi.getAnnualReadings().catch(() => null),
      residentApi.getWater().catch(() => null),
      residentApi.listAnnualSettlements().catch(() => null),
      residentApi.getAnnouncements().catch(() => null),
      residentApi.getImportantAnnouncements().catch(() => null),
      residentApi.getTickets().catch(() => null),
      residentApi.getMessages().catch(() => null),
      residentApi.getNotifications().catch(() => null),
    ]);
    state.residentData = residentData;
    state.user = state.residentData.user;
    state.annualData = annualData;
    state.waterData = waterData;
    state.annualSettlementsData = annualSettlementsData;
    state.announcements = annRes?.announcements || [];
    state.importantPending = Array.isArray(impRes?.pending)
      ? impRes.pending
      : state.announcements.filter((a) => a.important && !a.acknowledged);
    state.tickets = tktRes?.tickets || [];
    state.ticketsCounts = tktRes?.counts || computeLocalTicketCounts(state.tickets);
    state.messages = msgRes?.messages || [];
    state.unreadMessages = msgRes?.unreadCount || 0;
    state.managerMessageKeys = msgRes?.managerKeys || [];
    state.notifications = ntfRes?.notifications || [];
    state.unreadNotifications = ntfRes?.unreadCount || 0;
    seenResNotifIds.clear();
    for (const n of state.notifications) seenResNotifIds.add(n.id);
    // Silently initialize RSA E2EE keypair if this account has no key on server yet
    if (!state.e2eeInitializing) {
      state.e2eeInitializing = true;
      ensureE2eeKeyState({
        userId: state.user.id,
        serverKey: msgRes?.ownKey || null,
        uploadPublicKey: (payload) => residentApi.uploadMessagePublicKey(payload),
      })
        .then((nextState) => {
          state.e2eeState = nextState;
          if (state.activeTab === 'wiadomosci') renderShell();
        })
        .catch(() => {})
        .finally(() => {
          state.e2eeInitializing = false;
        });
    }
    startResSse();
    state.annualFetchedAtMs = Date.now();
    if (!state.selectedFeeYear && state.residentData.activeRecurringFees) {
      state.selectedFeeYear = state.residentData.activeRecurringFees.year;
    }
    renderShell();
  } catch {
    state.user = null;
    state.residentData = null;
    state.annualData = null;
    renderAuthGate();
  }
}

async function bootstrap() {
  renderBoot();
  try {
    const [cfg, summary] = await Promise.all([
      residentApi.getAuthConfig().catch(() => ({ mailMode: 'smtp' })),
      residentApi.getApartmentsSummary().catch(() => ({ apartments: [] })),
    ]);
    state.mailMode = cfg?.mailMode || 'smtp';
    state.apartmentsSummary = summary?.apartments || [];
    await devOutbox.init(state.mailMode);

    const me = await residentApi.getMe().catch(() => null);
    if (me && me.authenticated && me.user) {
      state.user = me.user;
      await initSession();
    } else {
      renderAuthGate();
    }
  } catch {
    renderAuthGate();
  }
}

bootstrap();


document.addEventListener('click', (e) => {
  if (!state.notifOpen) return;
  const anchor = document.querySelector('.notif-anchor');
  if (anchor && !anchor.contains(e.target)) {
    state.notifOpen = false;
    renderShell();
  }
});

window.addEventListener('hashchange', () => {
  const next = readInitialTab();
  if (next !== state.activeTab && state.user?.role === 'mieszkaniec') {
    state.activeTab = next;
    renderShell();
  }
});
