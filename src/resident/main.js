import '@fontsource-variable/inter';
import '@fontsource-variable/inter-tight';
import '../admin/styles.css';

import { computeRemainingMs, formatCountdown } from '../admin/annualHelpers.js';
import { escapeHtml } from '../admin/calc.js';
import { createDevOutboxController } from '../admin/devOutbox.js';
import { renderAnnualBannerHtml } from './annualReadingsSection.js';
import { residentApi, setUnauthorizedHandler } from './api.js';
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
};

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
  if (annualModalRoot) annualModalRoot.innerHTML = '';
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

  const bannerHtml = renderAnnualBannerHtml({
    annualData: state.annualData,
    selectedApartmentNumber: apt?.number,
    fetchedAtMs: state.annualFetchedAtMs,
  });

  appEl.innerHTML = `
    <div class="resident-shell">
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
          <a href="/" class="btn btn--ghost btn--sm">Strona osiedla</a>
          <span class="badge badge--positive">${escapeHtml(user.fullName)}</span>
          <button type="button" class="btn btn--ghost btn--sm" id="res-logout-btn">Wyloguj</button>
        </div>
      </header>

      <main id="resident-main" class="resident-main"></main>
    </div>
  `;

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

  appEl.querySelector('#res-logout-btn')?.addEventListener('click', async () => {
    stopCountdownTicker();
    await residentApi.logout().catch(() => {});
    state.user = null;
    state.residentData = null;
    state.selectedApartmentId = null;
    state.annualData = null;
    state.annualDrafts = {};
    state.waterData = null;
    if (annualModalRoot) annualModalRoot.innerHTML = '';
    devDateWidget.close();
    syncDevDateWidgetVisibility();
    renderAuthGate();
  });

  const mainEl = appEl.querySelector('#resident-main');
  renderResidentPanel(mainEl, {
    data: state.residentData,
    selectedApartmentId: apt?.id || null,
    selectedFeeYear: state.selectedFeeYear,
    annualData: state.annualData,
    annualDrafts: state.annualDrafts,
    waterData: state.waterData,
    annualModalRoot,
    onSelectApartment: (aptId) => {
      state.selectedApartmentId = aptId;
      renderShell();
    },
    onSelectYear: (year) => {
      state.selectedFeeYear = year;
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
    const [residentData, annualData, waterData] = await Promise.all([
      residentApi.getResidentMe(),
      residentApi.getAnnualReadings().catch(() => null),
      residentApi.getWater().catch(() => null),
    ]);
    state.residentData = residentData;
    state.user = state.residentData.user;
    state.annualData = annualData;
    state.waterData = waterData;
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
