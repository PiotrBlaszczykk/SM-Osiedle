import { escapeHtml, formatDateTime } from '../admin/calc.js';

function formatBytes(bytes) {
  const b = Number(bytes || 0);
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
  if (b >= 1024) return `${Math.round(b / 1024)} kB`;
  return `${b} B`;
}

function getAnnouncementNoun(ann) {
  if (!ann) return 'ważne ogłoszenie';
  if (ann.category === 'uchwala') return 'ważna uchwała';
  if (ann.category === 'awaria') return 'ważny komunikat o awarii';
  if (ann.category === 'zebranie') return 'ważne zaproszenie na zebranie';
  if (ann.category === 'dokument') return 'ważny dokument';
  return 'ważne ogłoszenie';
}

function getAnnouncementTitlePrefix(ann) {
  if (!ann) return 'Nowe ważne ogłoszenie';
  if (ann.category === 'uchwala') return 'Nowa ważna uchwała';
  if (ann.category === 'awaria') return 'Ważny komunikat';
  if (ann.category === 'zebranie') return 'Ważne zebranie';
  if (ann.category === 'dokument') return 'Nowy ważny dokument';
  return 'Nowe ważne ogłoszenie';
}

function pluralizePending(count) {
  if (count === 1) return '1 ważne ogłoszenie';
  const mod10 = count % 10;
  const mod100 = count % 100;
  if (mod10 >= 2 && mod10 <= 4 && !(mod100 >= 12 && mod100 <= 14)) {
    return `${count} nowe ważne ogłoszenia`;
  }
  return `${count} nowych ważnych ogłoszeń`;
}

/**
 * Renders the sapphire top notification bar in /mieszkaniec whenever the resident
 * has at least one unacknowledged important announcement or resolution.
 */
export function renderImportantBannerHtml(pendingList = []) {
  if (!Array.isArray(pendingList) || pendingList.length === 0) return '';

  const first = pendingList[0];
  const count = pendingList.length;
  const isSingle = count === 1;
  const headline = isSingle
    ? `${getAnnouncementTitlePrefix(first)}: ${first.title}`
    : `Masz ${pluralizePending(count)} do potwierdzenia`;
  const subline = isSingle
    ? `${first.categoryLabel || 'Ogłoszenie'} · ${formatDateTime(first.createdAt)} — kliknij, aby wyświetlić treść i potwierdzić zapoznanie.`
    : `Najnowsze: „${first.title}” — kliknij, aby otworzyć treść i potwierdzić zapoznanie.`;

  return `
    <div
      class="important-banner"
      role="region"
      aria-label="Ważne ogłoszenie do potwierdzenia"
      data-important-banner
    >
      <div class="important-banner__inner">
        <div class="important-banner__content" data-important-banner-open="${escapeHtml(first.id)}" role="button" tabindex="0">
          <span class="important-banner__icon" aria-hidden="true">
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8">
              <path d="M4.2 8.2v3.6c0 .5.4.9.9.9h2.2l4.8 3.2c.6.4 1.4 0 1.4-.7V4.8c0-.7-.8-1.1-1.4-.7L7.3 7.3H5.1c-.5 0-.9.4-.9.9Z" stroke-linejoin="round" />
              <path d="M15.8 7.5a3.5 3.5 0 0 1 0 5" stroke-linecap="round" />
            </svg>
          </span>
          <div class="important-banner__text">
            <p class="important-banner__title">${escapeHtml(headline)}</p>
            <p class="important-banner__sub">${escapeHtml(subline)}</p>
          </div>
        </div>

        <div class="important-banner__right">
          ${
            !isSingle
              ? `<div class="important-banner__counter">
                  <span class="important-banner__counter-label">Do potwierdzenia:</span>
                  <strong class="important-banner__counter-val num">${count}</strong>
                </div>`
              : ''
          }
          <button
            type="button"
            class="btn important-banner__cta"
            id="important-banner-open-btn"
            data-important-banner-open="${escapeHtml(first.id)}"
          >
            ${isSingle ? 'Wyświetl i potwierdź' : 'Wyświetl ogłoszenie'}
          </button>
        </div>
      </div>
    </div>
  `;
}

function getModalRoot() {
  let root = document.getElementById('important-modal-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'important-modal-root';
    document.body.appendChild(root);
  }
  return root;
}

export function closeImportantAnnouncementModal() {
  const root = document.getElementById('important-modal-root');
  if (root) root.innerHTML = '';
}

/**
 * Opens an accessible modal displaying the full announcement/resolution
 * with image, text, attachments, and the confirmation button.
 */
export function openImportantAnnouncementModal({
  announcement,
  pendingList = [],
  onAcknowledge,
  onGoToBoard,
  onClose,
}) {
  if (!announcement) return;
  const root = getModalRoot();

  const renderModal = (current, currentPending) => {
    if (!current) {
      root.innerHTML = '';
      onClose?.();
      return;
    }

    const pendingIdx = currentPending.findIndex((p) => p.id === current.id);
    const totalPending = currentPending.length;
    const isPending = pendingIdx !== -1 && !current.acknowledged;
    const isAcknowledged = Boolean(current.acknowledged);
    const noun = getAnnouncementNoun(current);

    root.innerHTML = `
      <div
        class="modal-backdrop important-modal-backdrop"
        id="important-ann-modal-backdrop"
        role="dialog"
        aria-modal="true"
        aria-labelledby="important-ann-modal-title"
      >
        <div class="modal-dialog important-ann-modal">
          <div class="modal-dialog__head important-ann-modal__head">
            <div style="min-width:0;flex:1;">
              <div class="important-ann-modal__badges">
                <span class="badge badge--important">Ważne ogłoszenie</span>
                <span class="badge ${current.visibility === 'members_only' ? 'badge--warn' : 'badge--positive'}">
                  ${current.visibility === 'members_only' ? 'Uchwała / dla zalogowanych' : 'Publiczne'}
                </span>
                <span class="badge">${escapeHtml(current.categoryLabel || 'Ogłoszenie')}</span>
                ${
                  isPending && totalPending > 1
                    ? `<span class="badge badge--info num">${pendingIdx + 1} z ${totalPending} do potwierdzenia</span>`
                    : ''
                }
              </div>
              <h2 id="important-ann-modal-title" class="modal-dialog__title" style="margin-top:8px;">
                ${escapeHtml(current.title || 'Ważne ogłoszenie')}
              </h2>
              <p class="important-ann-modal__meta num">
                Opublikowano: ${formatDateTime(current.createdAt)} · ${escapeHtml(current.authorName || 'Zarząd Spółdzielni')}
              </p>
            </div>
            <button type="button" class="icon-btn" id="important-ann-close-x" aria-label="Zamknij okno ogłoszenia">✕</button>
          </div>

          <div class="modal-dialog__body important-ann-modal__body">
            ${
              current.imageUrl
                ? `<a
                    class="important-ann-modal__image-link"
                    href="${escapeHtml(current.imageUrl)}"
                    target="_blank"
                    rel="noopener"
                    title="Otwórz zdjęcie w pełnym rozmiarze"
                  >
                    <img
                      class="important-ann-modal__image"
                      src="${escapeHtml(current.imageUrl)}"
                      alt="${escapeHtml(current.title || 'Zdjęcie do ogłoszenia')}"
                    />
                  </a>`
                : ''
            }

            <div class="important-ann-modal__content">${escapeHtml(current.content || '')}</div>

            ${
              Array.isArray(current.attachments) && current.attachments.length > 0
                ? `<div class="important-ann-modal__attachments">
                    <p class="important-ann-modal__att-label">Załączone dokumenty (${current.attachments.length}):</p>
                    <div class="ann-att-list">
                      ${current.attachments
                        .map(
                          (att) => `<a class="ann-att-pill" href="${escapeHtml(att.url)}" target="_blank" rel="noopener">📎 ${escapeHtml(att.originalName)} (${formatBytes(att.size)})</a>`
                        )
                        .join('')}
                    </div>
                  </div>`
                : ''
            }

            <div class="alert alert--error" id="important-ann-modal-err" hidden style="margin-top:14px;"></div>

            <div class="important-ann-modal__footer">
              <div class="important-ann-modal__footer-left">
                <button type="button" class="btn btn--ghost btn--sm" id="important-ann-later-btn">
                  ${isAcknowledged ? 'Zamknij' : 'Przeczytam później'}
                </button>
                ${
                  typeof onGoToBoard === 'function'
                    ? `<button type="button" class="btn btn--ghost btn--sm" id="important-ann-board-btn">
                        Tablica ogłoszeń →
                      </button>`
                    : ''
                }
              </div>

              <div class="important-ann-modal__footer-right">
                ${
                  isAcknowledged
                    ? `<span class="badge badge--positive" style="padding:7px 12px;font-size:0.84rem;">
                        ✓ Zapoznano się${current.acknowledgedAt ? ` · ${formatDateTime(current.acknowledgedAt)}` : ''}
                      </span>`
                    : `<button type="button" class="btn important-banner__cta important-ann-modal__confirm" id="important-ann-confirm-btn">
                        <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2.1" style="width:16px;height:16px;" aria-hidden="true">
                          <path d="M4.5 10.5 8.2 14.2 15.8 6.4" stroke-linecap="round" stroke-linejoin="round" />
                        </svg>
                        <span>Potwierdzam, zapoznałem się</span>
                      </button>`
                }
              </div>
            </div>
            ${
              !isAcknowledged
                ? `<p class="important-ann-modal__hint">Po potwierdzeniu ta informacja (${escapeHtml(noun)}) zniknie z górnego paska — nadal pozostanie dostępna w zakładce „Ogłoszenia i uchwały”.</p>`
                : ''
            }
          </div>
        </div>
      </div>
    `;

    const cleanupAndClose = () => {
      document.removeEventListener('keydown', onKeyDown);
      root.innerHTML = '';
      onClose?.();
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        cleanupAndClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);

    const backdrop = root.querySelector('#important-ann-modal-backdrop');
    backdrop?.addEventListener('click', (e) => {
      if (e.target === backdrop) cleanupAndClose();
    });
    root.querySelector('#important-ann-close-x')?.addEventListener('click', cleanupAndClose);
    root.querySelector('#important-ann-later-btn')?.addEventListener('click', cleanupAndClose);
    root.querySelector('#important-ann-board-btn')?.addEventListener('click', () => {
      cleanupAndClose();
      onGoToBoard?.();
    });

    const confirmBtn = root.querySelector('#important-ann-confirm-btn');
    confirmBtn?.addEventListener('click', async () => {
      const errEl = root.querySelector('#important-ann-modal-err');
      if (errEl) errEl.hidden = true;
      confirmBtn.disabled = true;
      const labelSpan = confirmBtn.querySelector('span');
      if (labelSpan) labelSpan.textContent = 'Potwierdzanie…';

      try {
        const result = await onAcknowledge?.(current.id);
        const remaining = Array.isArray(result?.pending) ? result.pending : [];
        document.removeEventListener('keydown', onKeyDown);
        if (remaining.length > 0 && currentPending.length > 1) {
          renderModal(remaining[0], remaining);
        } else {
          root.innerHTML = '';
          onClose?.();
        }
      } catch (err) {
        if (errEl) {
          errEl.textContent = err?.message || 'Nie udało się zapisać potwierdzenia. Spróbuj ponownie.';
          errEl.hidden = false;
        }
        confirmBtn.disabled = false;
        if (labelSpan) labelSpan.textContent = 'Potwierdzam, zapoznałem się';
      }
    });
  };

  renderModal(announcement, pendingList);
}
