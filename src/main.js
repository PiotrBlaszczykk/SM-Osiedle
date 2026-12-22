import '@fontsource-variable/inter';
import '@fontsource-variable/inter-tight';
import './styles.css';

import gsap from 'gsap';
import Lenis from 'lenis';
import { createWorld } from './scene/world.js';
import { contact, news, documents } from './content.js';

const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const prefersReduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let reducedMotion = localStorage.getItem('sm-reduced-motion') === '1' || prefersReduced;
let largeText = localStorage.getItem('sm-large-text') === '1';

const html = document.documentElement;
if (reducedMotion) html.classList.add('reduced-motion');
if (largeText) html.classList.add('large-text');

// ---------- Treści dynamiczne ----------
const yearEl = $('[data-year]');
if (yearEl) yearEl.textContent = String(new Date().getFullYear());

let announcementsState = {
  loaded: false,
  authenticated: false,
  userRole: null,
  filter: 'all',
  items: [],
  counts: { total: 0, public: 0, membersOnly: 0 },
};

renderNews();
loadLiveAnnouncements();
renderContact();

async function loadLiveAnnouncements() {
  try {
    const res = await fetch('/api/announcements', { credentials: 'same-origin', cache: 'no-store' });
    if (!res.ok) throw new Error('offline');
    const data = await res.json();
    announcementsState = {
      ...announcementsState,
      loaded: true,
      authenticated: Boolean(data.authenticated),
      userRole: data.userRole || null,
      items: Array.isArray(data.announcements) ? data.announcements : [],
      counts: data.counts || { total: 0, public: 0, membersOnly: 0 },
    };
  } catch {
    announcementsState = {
      ...announcementsState,
      loaded: false,
      items: [],
      counts: { total: news.length, public: news.length, membersOnly: 0 },
    };
  }
  renderNews();
}

function formatFileSize(bytes) {
  const b = Number(bytes || 0);
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
  if (b >= 1024) return `${Math.round(b / 1024)} kB`;
  return `${b} B`;
}

function lockIconSvg() {
  return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>`;
}

function renderNews() {
  const list = $('[data-news]');
  const filtersEl = $('[data-news-filters]');
  const authEl = $('[data-news-auth-state]');
  if (!list) return;

  const usingFallback = !announcementsState.loaded || announcementsState.items.length === 0;
  const sourceItems = usingFallback
    ? news.map((n, idx) => ({
        id: `demo-${idx}`,
        title: n.title,
        content: n.text,
        category: 'ogloszenie',
        categoryLabel: n.tag || 'Przykład',
        visibility: 'public',
        locked: false,
        pinned: false,
        hasImage: false,
        imageUrl: null,
        attachmentCount: 0,
        attachments: [],
        createdAt: n.date,
        isDemo: true,
      }))
    : announcementsState.items;

  if (authEl) {
    if (announcementsState.authenticated) {
      const targetUrl =
        announcementsState.userRole === 'admin' || announcementsState.userRole === 'zarzadca'
          ? '/zarzadca#ogloszenia'
          : '/mieszkaniec#ogloszenia';
      authEl.innerHTML = `
        <span class="news__auth-pill">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 7.6-1.7"/></svg>
          <span>Pełny dostęp zalogowanego</span>
        </span>
        <a class="btn btn--ghost" style="padding:8px 14px;font-size:0.82rem;" href="${targetUrl}">Otwórz w panelu →</a>
      `;
    } else if (announcementsState.counts.membersOnly > 0) {
      authEl.innerHTML = `
        <a class="btn btn--silver" style="padding:9px 16px;font-size:0.84rem;" href="/mieszkaniec">Zaloguj się po uchwały i dokumenty</a>
      `;
    } else {
      authEl.innerHTML = '';
    }
  }

  const countAll = sourceItems.length;
  const countPublic = sourceItems.filter((a) => a.visibility === 'public').length;
  const countMembers = sourceItems.filter((a) => a.visibility === 'members_only').length;

  if (filtersEl) {
    if (countMembers === 0 && usingFallback) {
      filtersEl.innerHTML = '';
    } else {
      const filterDefs = [
        { key: 'all', label: 'Wszystkie', count: countAll },
        { key: 'public', label: 'Publiczne', count: countPublic },
        { key: 'members_only', label: 'Dla zalogowanych', count: countMembers },
      ];
      filtersEl.innerHTML = filterDefs
        .map(
          (f) => `
          <button type="button" class="news__filter ${announcementsState.filter === f.key ? 'is-active' : ''}" data-news-filter="${f.key}" role="tab" aria-selected="${announcementsState.filter === f.key}">
            <span>${f.label}</span>
            <span class="news__filter-count">${f.count}</span>
          </button>`
        )
        .join('');
      filtersEl.querySelectorAll('[data-news-filter]').forEach((btn) => {
        btn.addEventListener('click', () => {
          announcementsState.filter = btn.dataset.newsFilter;
          renderNews();
        });
      });
    }
  }

  const filtered =
    announcementsState.filter === 'all'
      ? sourceItems
      : sourceItems.filter((a) => a.visibility === announcementsState.filter);

  if (filtered.length === 0) {
    list.innerHTML = `<li class="news__empty">Brak ogłoszeń w wybranej kategorii.</li>`;
    return;
  }

  list.innerHTML = filtered
    .map((item) => {
      if (item.locked) {
        const extraBits = [];
        if (item.hasImage) extraBits.push('zdjęcie');
        if (item.attachmentCount > 0) extraBits.push(`załączniki: ${item.attachmentCount}`);
        const extraNote = extraBits.length > 0 ? ` (${extraBits.join(', ')})` : '';

        return `
        <li class="news__card news__card--locked ${item.pinned ? 'news__card--pinned' : ''}">
          <div class="news__meta">
            <time datetime="${escapeHtml(item.createdAt)}">${formatDate(item.createdAt)}</time>
            <span class="news__tag news__tag--cat">${escapeHtml(item.categoryLabel || 'Dokument')}</span>
            ${item.important ? '<span class="news__tag news__tag--important">Ważne</span>' : ''}
            ${item.pinned ? '<span class="news__tag news__tag--pin">Przypięte</span>' : ''}
            <span class="news__tag news__tag--locked">Tylko dla zalogowanych</span>
          </div>
          <div class="news__blur-zone" aria-label="Treść zablokowana — wymaga zalogowania">
            <div class="news__blur-skeleton" aria-hidden="true">
              <div class="news__blur-line news__blur-line--title"></div>
              <div class="news__blur-line"></div>
              <div class="news__blur-line"></div>
              <div class="news__blur-line news__blur-line--short"></div>
            </div>
            <div class="news__lock-overlay">
              <div class="news__lock-icon">${lockIconSvg()}</div>
              <p class="news__lock-title">Treść tylko dla zalogowanych</p>
              <p class="news__lock-sub">Zaloguj się w Panelu Mieszkańca, aby zobaczyć to ogłoszenie${escapeHtml(extraNote)}.</p>
              <a class="btn btn--silver" style="padding:7px 14px;font-size:0.8rem;" href="/mieszkaniec">Zaloguj się</a>
            </div>
          </div>
        </li>`;
      }

      const thumbHtml = item.imageUrl
        ? `<img class="news__card-thumb" src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.title || 'Zdjęcie do ogłoszenia')}" loading="lazy" data-open-announcement="${escapeHtml(item.id)}" />`
        : '';

      const attsHtml =
        item.attachments && item.attachments.length > 0
          ? `<div class="news__att-row">
              ${item.attachments
                .slice(0, 3)
                .map(
                  (att) => `<a class="news__att-chip" href="${escapeHtml(att.url)}" target="_blank" rel="noopener">📎 ${escapeHtml(att.originalName)}</a>`
                )
                .join('')}
              ${item.attachments.length > 3 ? `<span class="news__att-chip">+${item.attachments.length - 3}</span>` : ''}
            </div>`
          : '';

      return `
      <li class="news__card ${item.pinned ? 'news__card--pinned' : ''}">
        <div class="news__meta">
          <time datetime="${escapeHtml(item.createdAt)}">${formatDate(item.createdAt)}</time>
          <span class="news__tag news__tag--cat">${escapeHtml(item.categoryLabel || 'Ogłoszenie')}</span>
          ${item.important ? '<span class="news__tag news__tag--important">Ważne</span>' : ''}
          ${item.pinned ? '<span class="news__tag news__tag--pin">Przypięte</span>' : ''}
          ${item.visibility === 'members_only' ? '<span class="news__tag news__tag--locked">Dla zalogowanych</span>' : ''}
        </div>
        ${thumbHtml}
        <h3 class="news__card-title">${escapeHtml(item.title)}</h3>
        <p class="news__card-text">${escapeHtml(item.content)}</p>
        ${attsHtml}
        <div class="news__card-foot">
          <span>${escapeHtml(item.authorName || (item.isDemo ? 'Przykład' : 'Zarząd Spółdzielni'))}</span>
          <button type="button" class="news__readmore" data-open-announcement="${escapeHtml(item.id)}">Czytaj więcej →</button>
        </div>
      </li>`;
    })
    .join('');

  list.querySelectorAll('[data-open-announcement]').forEach((el) => {
    el.addEventListener('click', () => {
      const id = el.dataset.openAnnouncement;
      const item = sourceItems.find((x) => x.id === id);
      if (item && !item.locked) openAnnouncementSheet(item);
    });
  });
}

function openAnnouncementSheet(item) {
  if (!sheet || !sheetBody) return;
  lastFocus = document.activeElement;
  const imgHtml = item.imageUrl
    ? `<img class="news__detail-img" src="${escapeHtml(item.imageUrl)}" alt="${escapeHtml(item.title)}" />`
    : '';
  const attsHtml =
    item.attachments && item.attachments.length > 0
      ? `<div class="news__detail-atts">
          <strong style="font-size:0.86rem;color:#fff;">Załączniki i dokumenty:</strong>
          <div class="news__att-row">
            ${item.attachments
              .map(
                (att) => `<a class="news__att-chip" href="${escapeHtml(att.url)}" target="_blank" rel="noopener">📎 ${escapeHtml(att.originalName)} (${formatFileSize(att.size)})</a>`
              )
              .join('')}
          </div>
        </div>`
      : '';

  sheetBody.innerHTML = `
    <p class="eyebrow">${escapeHtml(item.categoryLabel || 'Ogłoszenie')} · ${formatDate(item.createdAt)}${item.visibility === 'members_only' ? ' · Tylko dla zalogowanych' : ''}</p>
    <h2 class="sheet__title" id="sheet-title"><span class="silver">${escapeHtml(item.title)}</span></h2>
    ${imgHtml}
    <div class="news__detail-body">${escapeHtml(item.content)}</div>
    ${attsHtml}
    <p style="margin-top:18px;font-size:0.82rem;color:var(--text-dim);">Opublikował: ${escapeHtml(item.authorName || 'Zarząd Spółdzielni')}</p>
  `;
  sheet.hidden = false;
  syncOverlayState();
  sheetClose?.focus();
}

function renderContact() {
  const grid = $('[data-contact]');
  if (!grid) return;

  const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${contact.geo.lat},${contact.geo.lon}`;

  const phoneHtml = contact.phone
    ? `<p><a class="contact__link" href="tel:${contact.phone.replace(/\s+/g, '')}">${escapeHtml(contact.phone)}</a></p>`
    : `<span class="contact__todo">Telefon biura: do uzupełnienia przed publikacją</span>`;

  const emailHtml = contact.email
    ? `<p><a class="contact__link" href="mailto:${escapeHtml(contact.email)}">${escapeHtml(contact.email)}</a></p>`
    : `<span class="contact__todo">Adres e-mail: do uzupełnienia przed publikacją</span>`;

  const hoursHtml = contact.hours
    ? `<ul class="contact__list">${contact.hours.map(([d, h]) => `<li><span>${escapeHtml(d)}:</span> ${escapeHtml(h)}</li>`).join('')}</ul>`
    : `<span class="contact__todo">Godziny przyjęć: do uzupełnienia</span>`;

  const emergencyHtml = contact.emergency
    ? `<p>Pogotowie techniczne: <a class="contact__link" href="tel:${contact.emergency.replace(/\s+/g, '')}">${escapeHtml(contact.emergency)}</a></p>`
    : `<span class="contact__todo">Pogotowie techniczne: do uzupełnienia</span>`;

  const boardHtml = contact.board?.length
    ? `<ul class="contact__list">${contact.board.map((m) => `<li><span>${escapeHtml(m.role)}:</span> ${escapeHtml(m.name)}</li>`).join('')}</ul>`
    : '';

  grid.innerHTML = `
    <div class="contact__box">
      <h3>Siedziba</h3>
      <p><strong>${escapeHtml(contact.name)}</strong></p>
      <p>${contact.address.map(escapeHtml).join('<br />')}</p>
      <a class="contact__link" href="${mapsUrl}" target="_blank" rel="noopener">Otwórz w Google Maps →</a>
    </div>
    <div class="contact__box">
      <h3>Biuro i dyżury</h3>
      ${phoneHtml}
      ${emailHtml}
      ${hoursHtml}
      ${emergencyHtml}
    </div>
    <div class="contact__box">
      <h3>Dane rejestrowe i zarząd</h3>
      <ul class="contact__list">
        ${Object.entries(contact.registry)
          .map(([k, v]) => `<li><span>${escapeHtml(k)}:</span> ${escapeHtml(v)}</li>`)
          .join('')}
      </ul>
      ${boardHtml}
    </div>
  `;
}

// ---------- Nawigacja, font, ruch, menu ----------
const nav = $('[data-nav]');
const fontBtn = $('[data-fontsize]');
const motionBtn = $('[data-motion-toggle]');
const burger = $('[data-menu-toggle]');
const mobileMenu = $('[data-menu]');

function syncAccessibilityButtons() {
  if (fontBtn) fontBtn.setAttribute('aria-pressed', String(largeText));
  if (motionBtn) motionBtn.textContent = reducedMotion ? 'Włącz animacje' : 'Wyłącz animacje';
}
syncAccessibilityButtons();

fontBtn?.addEventListener('click', () => {
  largeText = !largeText;
  html.classList.toggle('large-text', largeText);
  localStorage.setItem('sm-large-text', largeText ? '1' : '0');
  syncAccessibilityButtons();
  measureSections();
});

burger?.addEventListener('click', () => {
  const open = burger.getAttribute('aria-expanded') === 'true';
  setMobileMenu(!open);
});

mobileMenu?.addEventListener('click', (e) => {
  if (e.target.closest('a')) setMobileMenu(false);
});

function setMobileMenu(open) {
  if (!burger || !mobileMenu) return;
  burger.setAttribute('aria-expanded', String(open));
  mobileMenu.hidden = !open;
  syncOverlayState();
}

function syncOverlayState() {
  const open = sheet?.hidden === false || mobileMenu?.hidden === false;
  document.body.style.overflow = open ? 'hidden' : '';
  world?.setPaused(open);
}

// ---------- Okno spraw mieszkańców (Sheet) ----------
const sheet = $('[data-sheet]');
const sheetBody = $('[data-sheet-body]');
const sheetClose = $('[data-sheet-close]');
let lastFocus = null;

function openSheet(kind) {
  if (!sheet || !sheetBody) return;
  lastFocus = document.activeElement;

  if (kind === 'fault') {
    const isResidentLoggedIn = announcementsState.authenticated && announcementsState.userRole === 'mieszkaniec';
    sheetBody.innerHTML = `
      <p class="eyebrow">Zgłoszenia mieszkańców</p>
      <h2 class="sheet__title" id="sheet-title"><span class="silver">Zgłoś usterkę</span></h2>
      ${
        isResidentLoggedIn
          ? `<p class="sheet__lead">Jesteś zalogowany jako mieszkaniec. Przejdź do zakładki Zgłoszenia w swoim panelu, aby wysłać zgłoszenie bezpośrednio do zarządcy i śledzić jego status.</p>
             <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:16px;">
               <a class="btn btn--silver" href="/mieszkaniec#zgloszenia">Otwórz formularz zgłoszenia →</a>
             </div>`
          : `<p class="sheet__lead">Zgłoszenia usterek, awarii i spraw administracyjnych mogą wysyłać wyłącznie zalogowani mieszkańcy. Dzięki temu zarządca widzi właściwy lokal i może odpowiedzieć Ci prywatnie na platformie.</p>
             <ul class="ticks" style="margin-top:14px;">
               <li>Bezpośrednie powiadomienie dla zarządcy</li>
               <li>Śledzenie statusu: Nowe, W trakcie, Zakończone</li>
               <li>Prywatna odpowiedź i korespondencja 1:1 w panelu</li>
             </ul>
             <div style="display:flex;gap:12px;flex-wrap:wrap;margin-top:20px;">
               <a class="btn btn--silver" href="/mieszkaniec#zgloszenia">Zaloguj się i zgłoś usterkę →</a>
               <a class="btn btn--ghost" href="/mieszkaniec">Mam kod rejestracyjny</a>
             </div>`
      }
    `;
  } else if (kind === 'fees') {
    const acc = contact.bankAccount
      ? `<p style="font-size:1.1rem;font-variant-numeric:tabular-nums"><strong>${escapeHtml(contact.bankAccount)}</strong></p>`
      : `<p class="contact__todo">Numer rachunku bankowego do wpłat: do uzupełnienia przez zarząd w <code>src/content.js</code>.</p>`;
    sheetBody.innerHTML = `
      <p class="eyebrow">Rozliczenia i czynsz</p>
      <h2 class="sheet__title" id="sheet-title"><span class="silver">Opłaty mieszkaniowe</span></h2>
      <p class="sheet__lead">W tytule przelewu prosimy wpisywać numer budynku, numer mieszkania oraz miesiąc rozliczeniowy.</p>
      ${acc}
      <ul class="ticks">
        <li>Odbiorca: ${escapeHtml(contact.name)}</li>
        <li>Adres: ${escapeHtml(contact.address.slice(0, 2).join(', '))}</li>
        <li>Termin płatności: zgodnie z indywidualnym naliczeniem</li>
      </ul>
    `;
  } else if (kind === 'docs') {
    sheetBody.innerHTML = `
      <p class="eyebrow">Pliki do pobrania</p>
      <h2 class="sheet__title" id="sheet-title"><span class="silver">Dokumenty spółdzielni</span></h2>
      <p class="sheet__lead">Uchwały i dokumenty tylko dla zalogowanych mieszkańców znajdziesz na <a href="#ogloszenia" style="color:#fff;text-decoration:underline;">Tablicy ogłoszeń</a> oraz w <a href="/mieszkaniec#ogloszenia" style="color:#fff;text-decoration:underline;">Panelu Mieszkańca</a>.</p>
      <ul class="doc-list">
        ${documents.map((d) => `<li><strong>${escapeHtml(d.title)}</strong><span>${escapeHtml(d.meta)}</span></li>`).join('')}
      </ul>
    `;
  }

  sheet.hidden = false;
  syncOverlayState();
  sheetClose?.focus();
}

function closeSheet() {
  if (!sheet || sheet.hidden) return;
  sheet.hidden = true;
  syncOverlayState();
  lastFocus?.focus?.();
}

$$('[data-open-sheet]').forEach((btn) => {
  btn.addEventListener('click', () => openSheet(btn.dataset.openSheet));
});

sheetClose?.addEventListener('click', closeSheet);
sheet?.addEventListener('click', (e) => {
  if (e.target === sheet) closeSheet();
});

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    closeSheet();
    setMobileMenu(false);
  }
});

// ---------- Pasek postępu przelotu ----------
const sections = $$('main > .section');
const railList = $('[data-rail]');
const railFill = $('[data-rail-fill]');
const navLinks = $$('.nav__links a');
let railButtons = [];

if (railList) {
  railList.innerHTML = sections
    .map(
      (sec, idx) => `
      <li>
        <button type="button" data-jump="${idx}" aria-label="Przejdź do sekcji ${escapeHtml(sec.dataset.section || '')}">
          <span class="rail__label">${escapeHtml(sec.dataset.section || '')}</span>
          <span class="rail__dot"></span>
        </button>
      </li>`
    )
    .join('');
  railButtons = $$('button', railList);
  railButtons.forEach((btn, idx) => {
    btn.addEventListener('click', () => scrollToSection(sections[idx]));
  });
}

// ---------- Płynne przewijanie (Lenis) ----------
let lenis = null;
function initLenis() {
  if (reducedMotion) {
    if (lenis) {
      lenis.destroy();
      lenis = null;
    }
    return;
  }
  if (lenis) return;
  lenis = new Lenis({
    duration: 1.25,
    easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
    smoothWheel: true,
    wheelMultiplier: 0.92,
  });
  function raf(time) {
    if (!lenis) return;
    lenis.raf(time);
    requestAnimationFrame(raf);
  }
  requestAnimationFrame(raf);
}
initLenis();

function scrollToSection(target) {
  if (!target) return;
  if (lenis) lenis.scrollTo(target, { offset: 0 });
  else target.scrollIntoView({ behavior: reducedMotion ? 'auto' : 'smooth' });
}

$$('a[href^="#"]').forEach((a) => {
  a.addEventListener('click', (e) => {
    const id = a.getAttribute('href');
    if (!id || id === '#') return;
    const target = $(id);
    if (!target) return;
    e.preventDefault();
    scrollToSection(target);
  });
});

// ---------- Pomiary sekcji -> pozycja kamery 0..(N-1) ----------
let sectionAnchors = [];
function measureSections() {
  const vh = window.innerHeight;
  sectionAnchors = sections.map((sec, i) => {
    const top = sec.offsetTop;
    const h = sec.offsetHeight;
    if (i === 0) return 0;
    if (i === sections.length - 1) return Math.max(top, document.documentElement.scrollHeight - vh);
    return top + h * 0.5 - vh * 0.5;
  });
}
measureSections();
window.addEventListener('resize', measureSections);

function computePathT() {
  const y = window.scrollY;
  const maxIdx = sectionAnchors.length - 1;
  if (maxIdx <= 0) return 0;
  if (y <= sectionAnchors[0]) return 0;
  if (y >= sectionAnchors[maxIdx]) return maxIdx;
  for (let i = 0; i < maxIdx; i++) {
    const a = sectionAnchors[i];
    const b = sectionAnchors[i + 1];
    if (y >= a && y <= b) {
      return i + (y - a) / Math.max(1, b - a);
    }
  }
  return maxIdx;
}

// ---------- Odsłanianie paneli i liczniki ----------
const revealObserver = new IntersectionObserver(
  (entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      entry.target.classList.add('is-visible');
      $$('[data-count-to]', entry.target).forEach(animateCounter);
      revealObserver.unobserve(entry.target);
    }
  },
  { threshold: 0.16, rootMargin: '0px 0px -6% 0px' }
);

$$('[data-reveal]').forEach((el) => {
  if (reducedMotion) el.classList.add('is-visible');
  else revealObserver.observe(el);
});

function animateCounter(el) {
  if (el.dataset.counted) return;
  el.dataset.counted = '1';
  const target = Number(el.dataset.countTo || 0);
  if (reducedMotion || !target) {
    el.textContent = String(target);
    return;
  }
  const obj = { val: 0 };
  gsap.to(obj, {
    val: target,
    duration: 1.1,
    ease: 'power2.out',
    onUpdate: () => {
      el.textContent = String(Math.round(obj.val));
    },
  });
}

// ---------- Metaliczny tilt i refleks na kartach ----------
$$('[data-tilt]').forEach((card) => {
  card.addEventListener('pointermove', (e) => {
    const r = card.getBoundingClientRect();
    const x = e.clientX - r.left;
    const y = e.clientY - r.top;
    card.style.setProperty('--mx', `${x}px`);
    card.style.setProperty('--my', `${y}px`);
    if (reducedMotion) return;
    const rx = ((y / r.height) - 0.5) * -6;
    const ry = ((x / r.width) - 0.5) * 6;
    card.style.transform = `perspective(900px) rotateX(${rx}deg) rotateY(${ry}deg) translateY(-2px)`;
  });
  card.addEventListener('pointerleave', () => {
    card.style.transform = '';
  });
});

// ---------- Scena 3D i animacja startowa ----------
const canvas = $('#scene');
const loader = $('.loader');
const countEl = $('[data-count]');
const barEl = $('[data-bar]');
const hudCoords = $('[data-hud-coords]');
const hudAlt = $('[data-hud-alt]');

let world = null;

function detectQuality() {
  const mem = navigator.deviceMemory || 8;
  const cores = navigator.hardwareConcurrency || 4;
  const mobile = window.innerWidth < 860;
  return mobile || mem <= 4 || cores <= 4 ? 'low' : 'high';
}

function setLoaderProgress(pct) {
  const clamped = Math.max(0, Math.min(100, Math.round(pct)));
  if (countEl) countEl.textContent = String(clamped);
  if (barEl) barEl.style.width = `${clamped}%`;
}

function wakeBackend() {
  fetch('/api/health', { cache: 'no-store' }).catch(() => {});
}

async function boot() {
  wakeBackend();
  setLoaderProgress(18);

  try {
    world = createWorld(canvas, { quality: detectQuality(), reducedMotion, onCameraMove: updateHud });
    setLoaderProgress(62);
    await world.warmup();
    setLoaderProgress(92);
    world.start();
  } catch (err) {
    console.warn('WebGL fallback:', err);
    html.classList.add('no-webgl');
  }

  setLoaderProgress(100);
  measureSections();
  syncScrollState();

  setTimeout(() => {
    loader?.classList.add('is-done');
    playIntro();
  }, reducedMotion ? 80 : 280);
}

function playIntro() {
  const lines = $$('[data-hero-title] .line > span');
  const heroItems = $$('[data-hero-in]');

  if (reducedMotion) {
    world?.setIntro(1);
    world?.setReveal(5000);
    return;
  }

  gsap.set(lines, { yPercent: 115, opacity: 0 });
  gsap.set(heroItems, { y: 18, opacity: 0 });

  const state = { reveal: 0, intro: 0 };
  const tl = gsap.timeline();

  tl.to(
    state,
    {
      reveal: 760,
      intro: 1,
      duration: 2.35,
      ease: 'power3.out',
      onUpdate: () => {
        world?.setReveal(state.reveal);
        world?.setIntro(state.intro);
      },
      onComplete: () => world?.setReveal(5000),
    },
    0
  )
    .to(
      lines,
      {
        yPercent: 0,
        opacity: 1,
        duration: 1.05,
        stagger: 0.11,
        ease: 'power4.out',
      },
      0.18
    )
    .to(
      heroItems,
      {
        y: 0,
        opacity: 1,
        duration: 0.85,
        stagger: 0.08,
        ease: 'power3.out',
      },
      0.55
    );
}

function syncScrollState() {
  const y = window.scrollY;
  nav?.classList.toggle('is-scrolled', y > 24);

  const t = computePathT();
  const maxIdx = Math.max(1, sections.length - 1);
  const progress = Math.max(0, Math.min(1, t / maxIdx));

  world?.setPath(t);

  if (railFill) railFill.style.height = `${progress * 100}%`;

  const activeIdx = Math.round(t);
  railButtons.forEach((btn, idx) => btn.classList.toggle('is-active', idx === activeIdx));

  const activeId = sections[activeIdx]?.id;
  navLinks.forEach((link) => {
    link.classList.toggle('is-active', Boolean(activeId && link.getAttribute('href') === `#${activeId}`));
  });
}

window.addEventListener('scroll', syncScrollState, { passive: true });

const hudVisible = window.matchMedia('(min-width: 861px)');
const metersPerDegreeLon = 111320 * Math.cos((contact.geo.lat * Math.PI) / 180);

function updateHud(position) {
  if (!hudVisible.matches || !hudCoords || !hudAlt) return;
  const lat = contact.geo.lat - position.z / 111320;
  const lon = contact.geo.lon + position.x / metersPerDegreeLon;
  const coords = `${lat.toFixed(5)}° N · ${lon.toFixed(5)}° E`;
  const alt = `WYS. ${Math.max(0, Math.round(position.y))} m`;
  if (hudCoords.textContent !== coords) hudCoords.textContent = coords;
  if (hudAlt.textContent !== alt) hudAlt.textContent = alt;
}

motionBtn?.addEventListener('click', () => {
  reducedMotion = !reducedMotion;
  html.classList.toggle('reduced-motion', reducedMotion);
  localStorage.setItem('sm-reduced-motion', reducedMotion ? '1' : '0');
  syncAccessibilityButtons();
  world?.setMotion(!reducedMotion);
  initLenis();
  if (reducedMotion) $$('[data-reveal]').forEach((el) => el.classList.add('is-visible'));
});

function formatDate(iso) {
  const raw = String(iso || '');
  const d = raw.includes('T') ? new Date(raw) : new Date(`${raw}T00:00:00`);
  if (Number.isNaN(d.getTime())) return iso;
  return new Intl.DateTimeFormat('pl-PL', { day: 'numeric', month: 'long', year: 'numeric' }).format(d);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

boot();
