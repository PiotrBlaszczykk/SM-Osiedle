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

renderNews();
renderContact();

function renderNews() {
  const list = $('[data-news]');
  if (!list) return;
  list.innerHTML = news
    .map(
      (item) => `
      <li class="news__item">
        <div class="news__meta">
          <time datetime="${item.date}">${formatDate(item.date)}</time>
          ${item.tag ? `<span class="news__tag">${escapeHtml(item.tag)}</span>` : ''}
        </div>
        <h3>${escapeHtml(item.title)}</h3>
        <p>${escapeHtml(item.text)}</p>
      </li>`
    )
    .join('');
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
  document.body.style.overflow = open ? 'hidden' : '';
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
    sheetBody.innerHTML = `
      <p class="eyebrow">Zgłoszenie dla administracji</p>
      <h2 class="sheet__title" id="sheet-title"><span class="silver">Zgłoś usterkę</span></h2>
      <p class="sheet__lead">Wypełnij krótki opis. Formularz przygotuje gotową treść zgłoszenia (przed podpięciem skrzynki spółdzielni działa w trybie podglądu).</p>
      <form class="form" data-fault-form>
        <label>
          Klatka / budynek
          <select name="building" required>
            <option value="">Wybierz adres…</option>
            <option>ul. Osiedle 1–3 (Blok A)</option>
            <option>ul. Osiedle 4–6 (Blok B)</option>
            <option>ul. Osiedle 7–9 (Blok C)</option>
            <option>ul. Osiedle 10–12 (Blok D)</option>
            <option>Garaże / teren osiedla</option>
          </select>
        </label>
        <label>
          Numer mieszkania lub kontakt zwrotny
          <input name="contact" type="text" placeholder="np. m. 12 lub numer telefonu" required />
        </label>
        <label>
          Opis usterki
          <textarea name="desc" rows="4" placeholder="Co się wydarzyło i w którym miejscu?" required></textarea>
        </label>
        <button class="btn btn--silver" type="submit">Przygotuj zgłoszenie</button>
        <div data-fault-result></div>
      </form>
    `;
    const form = $('[data-fault-form]', sheetBody);
    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const summary = `Zgłoszenie (${fd.get('building')}, kontakt: ${fd.get('contact')}): ${fd.get('desc')}`;
      const res = $('[data-fault-result]', sheetBody);
      if (contact.email) {
        const mailto = `mailto:${contact.email}?subject=${encodeURIComponent('Zgłoszenie usterki - ' + fd.get('building'))}&body=${encodeURIComponent(summary)}`;
        window.location.href = mailto;
      }
      if (res) {
        res.innerHTML = `<p class="form__status">Zgłoszenie zostało przygotowane w trybie roboczym. Po uzupełnieniu adresu e-mail biura w <code>src/content.js</code> przycisk wyśle je bezpośrednio do administracji.</p>`;
      }
    });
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
      <p class="sheet__lead">Po dodaniu plików PDF do katalogu <code>public/dokumenty/</code> pojawią się tu bezpośrednie linki do pobrania.</p>
      <ul class="doc-list">
        ${documents.map((d) => `<li><strong>${escapeHtml(d.title)}</strong><span>${escapeHtml(d.meta)}</span></li>`).join('')}
      </ul>
    `;
  }

  sheet.hidden = false;
  document.body.style.overflow = 'hidden';
  sheetClose?.focus();
}

function closeSheet() {
  if (!sheet || sheet.hidden) return;
  sheet.hidden = true;
  document.body.style.overflow = '';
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
    world = createWorld(canvas, { quality: detectQuality(), reducedMotion });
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

// Pętla telemetrii HUD (współrzędne i wysokość lotu)
function updateHud() {
  if (world && hudCoords && hudAlt) {
    const p = world.camera.position;
    const alt = Math.max(0, Math.round(p.y));
    const lat = contact.geo.lat - p.z / 111320;
    const lon = contact.geo.lon + p.x / (111320 * Math.cos((contact.geo.lat * Math.PI) / 180));
    hudCoords.textContent = `${lat.toFixed(5)}° N · ${lon.toFixed(5)}° E`;
    hudAlt.textContent = `WYS. ${alt} m`;
  }
  requestAnimationFrame(updateHud);
}
requestAnimationFrame(updateHud);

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
  const d = new Date(`${iso}T00:00:00`);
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
