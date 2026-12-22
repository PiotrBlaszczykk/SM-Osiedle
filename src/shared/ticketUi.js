import { escapeHtml, formatDateTime } from '../admin/calc.js';

export const TICKET_CATEGORIES = [
  { value: 'usterka', label: 'Usterka' },
  { value: 'pytanie', label: 'Pytanie' },
  { value: 'wniosek', label: 'Wniosek' },
  { value: 'inne', label: 'Inne' },
];

export const TICKET_PRIORITIES = [
  { value: 'niski', label: 'Niski' },
  { value: 'sredni', label: 'Średni' },
  { value: 'wysoki', label: 'Wysoki' },
  { value: 'pilny', label: 'Pilny (awaria)' },
];

export const TICKET_STATUSES = [
  { value: 'nowe', label: 'Nowe', closed: false },
  { value: 'zaplanowane', label: 'Zaplanowane', closed: false },
  { value: 'w_trakcie', label: 'W trakcie', closed: false },
  { value: 'gotowe', label: 'Gotowe', closed: true },
  { value: 'bez_rozwiazania', label: 'Zakończone bez rozwiązania', closed: true },
];

export const TICKET_PATH_STEPS = [
  { value: 'nowe', label: 'Nowe' },
  { value: 'zaplanowane', label: 'Zaplanowane' },
  { value: 'w_trakcie', label: 'W trakcie' },
  { value: 'gotowe', label: 'Gotowe' },
];

export const MAX_TICKET_FILES = 5;
export const MAX_TICKET_FILE_BYTES = 10 * 1024 * 1024;
export const TICKET_FILE_ACCEPT =
  '.jpg,.jpeg,.png,.webp,.gif,.pdf,.doc,.docx,.xls,.xlsx,.txt,image/jpeg,image/png,image/webp,image/gif,application/pdf,text/plain';

const IMAGE_MIMES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif']);

export function normalizeStatusKey(status) {
  if (status === 'zakonczone') return 'gotowe';
  if (TICKET_STATUSES.some((s) => s.value === status)) return status;
  return 'nowe';
}

export function normalizePriorityKey(priority) {
  if (priority === 'normalny') return 'sredni';
  if (TICKET_PRIORITIES.some((p) => p.value === priority)) return priority;
  return 'sredni';
}

export function normalizeCategoryKey(category) {
  if (TICKET_CATEGORIES.some((c) => c.value === category)) return category;
  return 'usterka';
}

export function isTicketClosed(ticket) {
  if (!ticket) return false;
  if (typeof ticket.isClosed === 'boolean') return ticket.isClosed;
  const st = normalizeStatusKey(ticket.status);
  return st === 'gotowe' || st === 'bez_rozwiazania';
}

export function getCategoryLabel(category, fallback = '') {
  if (fallback) return fallback;
  const found = TICKET_CATEGORIES.find((c) => c.value === category);
  return found ? found.label : 'Usterka';
}

export function getPriorityLabel(priority, fallback = '') {
  if (fallback) return fallback;
  const key = normalizePriorityKey(priority);
  const found = TICKET_PRIORITIES.find((p) => p.value === key);
  return found ? found.label : 'Średni';
}

export function getStatusLabel(status, fallback = '') {
  if (fallback) return fallback;
  const key = normalizeStatusKey(status);
  const found = TICKET_STATUSES.find((s) => s.value === key);
  return found ? found.label : 'Nowe';
}

export function computeLocalTicketCounts(tickets = []) {
  const counts = {
    total: 0,
    active: 0,
    history: 0,
    nowe: 0,
    zaplanowane: 0,
    w_trakcie: 0,
    gotowe: 0,
    bez_rozwiazania: 0,
  };
  for (const t of tickets) {
    const st = normalizeStatusKey(t.status);
    counts.total += 1;
    if (st in counts) counts[st] += 1;
    if (st === 'gotowe' || st === 'bez_rozwiazania') {
      counts.history += 1;
    } else {
      counts.active += 1;
    }
  }
  return counts;
}

export function renderCategoryBadgeHtml(category, label = '') {
  const key = normalizeCategoryKey(category);
  const text = getCategoryLabel(key, label);
  return `<span class="badge case-badge case-badge--cat-${escapeHtml(key)}">${escapeHtml(text)}</span>`;
}

export function renderPriorityBadgeHtml(priority, label = '') {
  const key = normalizePriorityKey(priority);
  const text = getPriorityLabel(key, label);
  return `<span class="badge case-badge case-badge--prio-${escapeHtml(key)}">${escapeHtml(text)}</span>`;
}

export function renderStatusBadgeHtml(status, label = '') {
  const key = normalizeStatusKey(status);
  const text = getStatusLabel(key, label);
  return `<span class="badge case-badge case-badge--st-${escapeHtml(key)}">${escapeHtml(text)}</span>`;
}

export function formatFileSize(bytes) {
  const b = Number(bytes || 0);
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
  if (b >= 1024) return `${Math.max(1, Math.round(b / 1024))} kB`;
  return `${b} B`;
}

export function isImageAttachment(att) {
  if (!att) return false;
  if (IMAGE_MIMES.has(String(att.mimeType || '').toLowerCase())) return true;
  return /\.(jpe?g|png|webp|gif)$/i.test(String(att.fileName || ''));
}

export function renderStatusPathHtml(status, { interactive = false } = {}) {
  const st = normalizeStatusKey(status);
  const isUnresolved = st === 'bez_rozwiazania';
  const activeIdx = TICKET_PATH_STEPS.findIndex((s) => s.value === st);

  const stepsHtml = TICKET_PATH_STEPS.map((step, idx) => {
    let cls = 'case-path__step';
    let checkMark = '';
    if (isUnresolved) {
      if (idx < 3) {
        cls += ' is-muted';
      } else {
        cls += ' is-skipped';
      }
    } else if (idx < activeIdx) {
      cls += ' is-done';
      checkMark = '<span class="case-path__check" aria-hidden="true">✓</span>';
    } else if (idx === activeIdx) {
      cls += ` is-current is-current--${step.value}`;
    }

    const inner = `${checkMark}<span>${escapeHtml(step.label)}</span>`;
    if (interactive) {
      return `
        <button
          type="button"
          class="${cls} is-clickable"
          data-case-path-status="${escapeHtml(step.value)}"
          aria-current="${!isUnresolved && idx === activeIdx ? 'step' : 'false'}"
          title="Zmień status na: ${escapeHtml(step.label)}"
        >
          ${inner}
        </button>
      `;
    }
    return `
      <div class="${cls}" aria-current="${!isUnresolved && idx === activeIdx ? 'step' : 'false'}">
        ${inner}
      </div>
    `;
  }).join('');

  const unresolvedHtml = isUnresolved
    ? `<div class="case-path__unresolved" role="status">
        <span class="case-path__unresolved-dot" aria-hidden="true"></span>
        <span>Sprawa zamknięta jako: <strong>Zakończone bez rozwiązania</strong></span>
      </div>`
    : '';

  return `
    <div class="case-path" aria-label="Postęp realizacji zgłoszenia">
      <div class="case-path__track">${stepsHtml}</div>
      ${unresolvedHtml}
    </div>
  `;
}

export function renderAttachmentsHtml(attachments = []) {
  if (!Array.isArray(attachments) || attachments.length === 0) return '';
  const images = attachments.filter(isImageAttachment);
  const docs = attachments.filter((a) => !isImageAttachment(a));

  const imagesHtml = images.length
    ? `<div class="case-att-images">
        ${images
          .map(
            (att) => `
          <button
            type="button"
            class="case-att-thumb"
            data-lightbox-url="${escapeHtml(att.url)}"
            data-lightbox-name="${escapeHtml(att.fileName || 'Załącznik')}"
            title="Powiększ: ${escapeHtml(att.fileName || 'Zdjęcie')}"
          >
            <img src="${escapeHtml(att.url)}" alt="${escapeHtml(att.fileName || 'Załącznik graficzny')}" loading="lazy" />
            <span class="case-att-thumb__meta">
              <span class="case-att-thumb__name">${escapeHtml(att.fileName || 'Obraz')}</span>
              <span class="num">${escapeHtml(formatFileSize(att.size))}</span>
            </span>
          </button>`
          )
          .join('')}
      </div>`
    : '';

  const docsHtml = docs.length
    ? `<div class="case-att-docs">
        ${docs
          .map(
            (att) => `
          <a
            class="case-att-pill"
            href="${escapeHtml(att.url)}"
            target="_blank"
            rel="noopener"
            title="Otwórz lub pobierz: ${escapeHtml(att.fileName || 'Dokument')}"
          >
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
              <path d="M5.5 3h6l4 4v10a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" stroke-linejoin="round" />
              <path d="M11.5 3v4h4" stroke-linejoin="round" />
            </svg>
            <span class="case-att-pill__name">${escapeHtml(att.fileName || 'Dokument')}</span>
            <span class="case-att-pill__size num">${escapeHtml(formatFileSize(att.size))}</span>
          </a>`
          )
          .join('')}
      </div>`
    : '';

  return `<div class="case-attachments">${imagesHtml}${docsHtml}</div>`;
}

export function openImageLightbox(url, fileName = 'Podgląd załącznika') {
  if (!url) return;
  let root = document.getElementById('ticket-lightbox-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'ticket-lightbox-root';
    document.body.appendChild(root);
  }

  const close = () => {
    root.innerHTML = '';
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKey);

  root.innerHTML = `
    <div class="modal-backdrop case-lightbox-backdrop" id="case-lightbox-backdrop" role="dialog" aria-modal="true" aria-label="${escapeHtml(fileName)}">
      <div class="case-lightbox">
        <div class="case-lightbox__head">
          <strong class="case-lightbox__title">${escapeHtml(fileName)}</strong>
          <div class="action-group">
            <a href="${escapeHtml(url)}" target="_blank" rel="noopener" class="btn btn--ghost btn--xs">Otwórz w nowej karcie</a>
            <button type="button" class="icon-btn" id="case-lightbox-close" aria-label="Zamknij podgląd">×</button>
          </div>
        </div>
        <div class="case-lightbox__body">
          <img src="${escapeHtml(url)}" alt="${escapeHtml(fileName)}" />
        </div>
      </div>
    </div>
  `;

  root.querySelector('#case-lightbox-close')?.addEventListener('click', close);
  root.querySelector('#case-lightbox-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'case-lightbox-backdrop') close();
  });
}

export function bindAttachmentLightbox(container) {
  container.querySelectorAll('[data-lightbox-url]').forEach((btn) => {
    btn.addEventListener('click', () => {
      openImageLightbox(btn.dataset.lightboxUrl, btn.dataset.lightboxName);
    });
  });
}

export function renderCommentsTimelineHtml(comments = [], { viewerRole = 'mieszkaniec' } = {}) {
  if (!Array.isArray(comments) || comments.length === 0) {
    return `
      <div class="case-feed-empty">
        Brak wpisów w osi rozmowy. Napisz pierwszą wiadomość poniżej, aby rozpocząć konwersację w tej sprawie.
      </div>
    `;
  }

  return `
    <div class="case-feed">
      ${comments
        .map((c) => {
          if (c.type === 'status_change') {
            const fromLbl = c.statusFromLabel || getStatusLabel(c.statusFrom);
            const toLbl = c.statusToLabel || getStatusLabel(c.statusTo);
            const author = c.authorName || 'Zarządca';
            const summaryText =
              c.statusFrom && c.statusTo
                ? `${escapeHtml(author)} zmienił(a) status: <strong>${escapeHtml(fromLbl)}</strong> → <strong>${escapeHtml(toLbl)}</strong>`
                : escapeHtml(c.body || 'Zmieniono status zgłoszenia');
            return `
              <div class="case-status-event" data-comment-type="status_change">
                <span class="case-status-event__line" aria-hidden="true"></span>
                <div class="case-status-event__pill">
                  <span class="case-status-event__dot" aria-hidden="true"></span>
                  <span>${summaryText}</span>
                  <span class="case-status-event__time num">· ${formatDateTime(c.createdAt)}</span>
                </div>
                <span class="case-status-event__line" aria-hidden="true"></span>
              </div>
            `;
          }

          const isManager = c.authorRole === 'admin' || c.authorRole === 'zarzadca';
          const isSelf =
            viewerRole === 'mieszkaniec' ? !isManager : isManager;
          const roleLabel = isManager ? 'Zarządca' : 'Mieszkaniec';

          return `
            <article class="case-comment ${isManager ? 'case-comment--manager' : 'case-comment--resident'} ${isSelf ? 'is-self' : ''}" data-comment-type="comment">
              <div class="case-comment__head">
                <div class="case-comment__author">
                  <strong class="case-comment__name">${escapeHtml(c.authorName || roleLabel)}</strong>
                  <span class="badge ${isManager ? 'badge--manager' : 'badge--positive'}">${roleLabel}</span>
                </div>
                <time class="case-comment__time num" datetime="${escapeHtml(c.createdAt || '')}">${formatDateTime(c.createdAt)}</time>
              </div>
              ${
                c.body
                  ? `<div class="case-comment__body">${escapeHtml(c.body)}</div>`
                  : ''
              }
              ${renderAttachmentsHtml(c.attachments || [])}
            </article>
          `;
        })
        .join('')}
    </div>
  `;
}

export function createFilePickerController({ inputEl, listEl, errorEl = null }) {
  let files = [];

  const setError = (msg) => {
    if (!errorEl) return;
    if (msg) {
      errorEl.textContent = msg;
      errorEl.hidden = false;
    } else {
      errorEl.textContent = '';
      errorEl.hidden = true;
    }
  };

  const renderList = () => {
    if (!listEl) return;
    if (files.length === 0) {
      listEl.innerHTML = '';
      listEl.hidden = true;
      return;
    }
    listEl.hidden = false;
    listEl.innerHTML = files
      .map(
        (f, idx) => `
      <span class="case-file-chip">
        <span class="case-file-chip__name" title="${escapeHtml(f.name)}">${escapeHtml(f.name)}</span>
        <span class="case-file-chip__size num">${escapeHtml(formatFileSize(f.size))}</span>
        <button type="button" class="case-file-chip__rm" data-rm-file-idx="${idx}" aria-label="Usuń plik ${escapeHtml(f.name)}">×</button>
      </span>`
      )
      .join('');

    listEl.querySelectorAll('[data-rm-file-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number.parseInt(btn.dataset.rmFileIdx, 10);
        if (Number.isInteger(idx)) {
          files = files.filter((_, i) => i !== idx);
          setError('');
          renderList();
        }
      });
    });
  };

  inputEl?.addEventListener('change', () => {
    const picked = Array.from(inputEl.files || []);
    inputEl.value = '';
    if (picked.length === 0) return;

    const errors = [];
    for (const f of picked) {
      if (files.length >= MAX_TICKET_FILES) {
        errors.push(`Można dodać maksymalnie ${MAX_TICKET_FILES} plików w jednym wpisie.`);
        break;
      }
      if (f.size > MAX_TICKET_FILE_BYTES) {
        errors.push(`Plik „${f.name}” przekracza limit 10 MB.`);
        continue;
      }
      const dup = files.some((x) => x.name === f.name && x.size === f.size);
      if (!dup) files.push(f);
    }

    setError(errors[0] || '');
    renderList();
  });

  renderList();

  return {
    getFiles: () => files.slice(),
    clear: () => {
      files = [];
      setError('');
      renderList();
    },
  };
}
