import { api } from './api.js';
import { escapeHtml, formatDateTime } from './calc.js';

const TYPE_META = {
  invitation: { label: 'Zaproszenie', cls: 'badge--info' },
  password_reset: { label: 'Reset hasła', cls: 'badge--warn' },
  email_verification: { label: 'Weryfikacja', cls: 'badge--positive' },
  resident_registration: { label: 'Kod mieszkania', cls: 'badge--positive' },
};

async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // fall through
    }
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  let ok = false;
  try {
    ok = document.execCommand('copy');
  } catch {
    ok = false;
  }
  ta.remove();
  return ok;
}

export function createDevOutboxController(rootEl, { showToast }) {
  const state = {
    enabled: false,
    open: false,
    loading: false,
    messages: [],
    copiedId: null,
  };

  function render() {
    if (!rootEl) return;
    if (!state.enabled) {
      rootEl.innerHTML = '';
      return;
    }

    const count = state.messages.length;

    rootEl.innerHTML = `
      <button
        type="button"
        id="dev-outbox-fab"
        class="dev-outbox-fab"
        aria-haspopup="dialog"
        aria-expanded="${state.open}"
        title="Podgląd wiadomości e-mail wysyłanych lokalnie w trybie DEV"
      >
        <svg viewBox="0 0 20 20" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
          <rect x="2.5" y="4.5" width="15" height="11" rx="2" />
          <path d="m3.5 6 6.5 4.6L16.5 6" stroke-linecap="round" stroke-linejoin="round" />
        </svg>
        <span>Skrzynka testowa (DEV)</span>
        <span class="dev-outbox-fab__count num" id="dev-outbox-count">${count}</span>
      </button>

      ${
        state.open
          ? `<div class="modal-backdrop" id="dev-outbox-backdrop" role="presentation">
              <div
                class="modal-dialog"
                role="dialog"
                aria-modal="true"
                aria-labelledby="dev-outbox-title"
              >
                <div class="modal-dialog__head">
                  <div>
                    <h2 id="dev-outbox-title" class="card__title">Skrzynka testowa (DEV)</h2>
                    <p class="card__sub">Ostatnie wiadomości e-mail wygenerowane lokalnie (${count}).</p>
                  </div>
                  <div class="action-group">
                    <button type="button" class="btn btn--ghost btn--xs" id="dev-outbox-refresh" ${state.loading ? 'disabled' : ''}>
                      Odśwież
                    </button>
                    <button type="button" class="btn btn--danger btn--xs" id="dev-outbox-clear" ${count === 0 ? 'disabled' : ''}>
                      Wyczyść skrzynkę
                    </button>
                    <button type="button" class="icon-btn" id="dev-outbox-close" aria-label="Zamknij skrzynkę testową" style="width:32px;height:32px;">×</button>
                  </div>
                </div>

                <div class="alert alert--info" style="margin:0 20px 14px;">
                  <span>Tryb lokalny (brak <code>SMTP_HOST</code>): kody pojawiają się tutaj zamiast w skrzynce pocztowej. Na produkcji po wpisaniu danych SMTP w <code>.env</code> wiadomości trafią na prawdziwe adresy e-mail.</span>
                </div>

                <div class="modal-dialog__body">
                  ${
                    state.loading
                      ? `<div class="empty-state"><span class="spinner" style="margin:0 auto;"></span></div>`
                      : count === 0
                        ? `<div class="empty-state">Skrzynka testowa jest pusta. Wyślij zaproszenie, reset hasła lub weryfikację e-maila, aby zobaczyć tutaj wiadomość z 6-cyfrowym kodem.</div>`
                        : `<div class="outbox-list">
                            ${state.messages
                              .map((m) => {
                                const meta = TYPE_META[m.type] || { label: m.type || 'E-mail', cls: '' };
                                const formattedCode = m.code
                                  ? String(m.code).replace(/^(\d{3})(\d{3})$/, '$1 $2')
                                  : null;
                                const isCopied = state.copiedId === m.id;
                                return `
                                <article class="outbox-card" data-outbox-id="${escapeHtml(m.id)}">
                                  <div class="outbox-card__top">
                                    <div class="action-group">
                                      <span class="badge ${meta.cls}">${escapeHtml(meta.label)}</span>
                                      <strong style="color:#ffffff;font-size:0.86rem;">Do: ${escapeHtml(m.to)}</strong>
                                    </div>
                                    <span class="num" style="font-size:0.76rem;color:var(--text-dim);">${formatDateTime(m.createdAt)}</span>
                                  </div>
                                  <p class="outbox-card__subject">${escapeHtml(m.subject)}</p>
                                  ${
                                    formattedCode
                                      ? `<div class="outbox-code-box">
                                          <div>
                                            <span class="outbox-code-box__label">6-cyfrowy kod</span>
                                            <strong class="outbox-code-box__val num" data-outbox-code="${escapeHtml(m.code)}">${escapeHtml(formattedCode)}</strong>
                                          </div>
                                          <button
                                            type="button"
                                            class="btn ${isCopied ? 'btn--silver' : 'btn--ghost'} btn--xs"
                                            data-copy-code="${escapeHtml(m.code)}"
                                            data-copy-id="${escapeHtml(m.id)}"
                                          >
                                            ${isCopied ? 'Skopiowano ✓' : 'Kopiuj kod'}
                                          </button>
                                        </div>`
                                      : ''
                                  }
                                  <details class="outbox-card__details">
                                    <summary>Treść wiadomości</summary>
                                    <pre class="outbox-card__pre">${escapeHtml(m.text)}</pre>
                                  </details>
                                </article>`;
                              })
                              .join('')}
                          </div>`
                  }
                </div>
              </div>
            </div>`
          : ''
      }
    `;

    rootEl.querySelector('#dev-outbox-fab')?.addEventListener('click', () => open());
    rootEl.querySelector('#dev-outbox-close')?.addEventListener('click', () => close());
    rootEl.querySelector('#dev-outbox-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'dev-outbox-backdrop') close();
    });
    rootEl.querySelector('#dev-outbox-refresh')?.addEventListener('click', () => refresh());
    rootEl.querySelector('#dev-outbox-clear')?.addEventListener('click', () => clear());

    rootEl.querySelectorAll('[data-copy-code]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const code = btn.dataset.copyCode;
        const id = btn.dataset.copyId;
        await copyText(code);
        state.copiedId = id;
        render();
        showToast?.({
          title: 'Skopiowano kod',
          message: `Kod ${code} znajduje się w schowku.`,
          variant: 'positive',
          duration: 2800,
        });
        setTimeout(() => {
          if (state.copiedId === id) {
            state.copiedId = null;
            if (state.open) render();
          }
        }, 2200);
      });
    });
  }

  async function refresh() {
    if (!state.enabled) return;
    state.loading = state.open;
    if (state.open) render();
    try {
      const data = await api.getDevOutbox();
      state.messages = data.messages || [];
    } catch {
      // ignore if dev outbox unavailable
    } finally {
      state.loading = false;
      render();
    }
  }

  async function open() {
    if (!state.enabled) return;
    state.open = true;
    await refresh();
  }

  function close() {
    state.open = false;
    render();
  }

  async function clear() {
    if (!state.enabled) return;
    try {
      await api.clearDevOutbox();
      state.messages = [];
      render();
      showToast?.({
        title: 'Wyczyszczono skrzynkę testową',
        message: 'Wszystkie lokalne wiadomości zostały usunięte.',
        variant: 'info',
      });
    } catch (err) {
      showToast?.({
        title: 'Nie udało się wyczyścić skrzynki',
        message: err.message,
        variant: 'negative',
      });
    }
  }

  async function init(mailMode) {
    state.enabled = mailMode === 'dev_outbox';
    if (state.enabled) {
      await refresh();
    } else {
      render();
    }
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.open) {
      close();
    }
  });

  return {
    init,
    refresh,
    open,
    close,
    clear,
    isEnabled: () => state.enabled,
  };
}
