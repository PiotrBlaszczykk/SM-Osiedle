import { escapeHtml } from '../admin/calc.js';
import {
  computeSafetyNumber,
  exportKeyBackupJson,
  formatShortFingerprint,
  importKeyBackupJson,
  isSafetyNumberVerified,
  setSafetyNumberVerified,
} from './e2ee.js';

export const LOCK_ICON_SVG = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" width="13" height="13"><rect x="3" y="7" width="10" height="7" rx="1.5"/><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2"/></svg>`;

export const SHIELD_ICON_SVG = `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" width="14" height="14"><path d="M8 1.8 13 3.7v4.1c0 3.3-2.2 5.4-5 6.4-2.8-1-5-3.1-5-6.4V3.7L8 1.8Z"/><path d="m5.8 8.2 1.5 1.5 3-3.2"/></svg>`;

function getModalRoot() {
  let root = document.getElementById('e2ee-modal-root');
  if (!root) {
    root = document.createElement('div');
    root.id = 'e2ee-modal-root';
    document.body.appendChild(root);
  }
  return root;
}

export function closeE2eeModal() {
  const root = document.getElementById('e2ee-modal-root');
  if (root) root.innerHTML = '';
}

function downloadTextFile(filename, content) {
  const blob = new Blob([content], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Opens a shared modal displaying:
 * - Signal-style 60-digit Safety Number for peer verification
 * - Own RSA-2048 key fingerprint
 * - Passphrase-encrypted JSON key backup export/import
 * - Explicit key rotation with warning
 */
export async function openE2eeSecurityModal({
  user,
  e2eeState,
  peerLabel = 'Rozmówca',
  peerPublicKey = null,
  onImportKey,
  onRotateKey,
  onVerificationChanged,
  showToast,
}) {
  const root = getModalRoot();
  const ownKey = e2eeState?.key || null;
  const serverKey = e2eeState?.serverKey || null;
  const safety =
    ownKey?.publicKeySpki && peerPublicKey?.publicKeySpki
      ? await computeSafetyNumber(ownKey.publicKeySpki, peerPublicKey.publicKeySpki)
      : null;
  let verified = safety ? isSafetyNumberVerified(safety.pairId) : false;

  const render = () => {
    const statusLabel =
      e2eeState?.status === 'ready'
        ? '<span class="badge badge--positive">Klucz aktywny</span>'
        : e2eeState?.status === 'mismatch'
          ? '<span class="badge badge--warning">Brak lokalnego klucza</span>'
          : '<span class="badge badge--negative">Niedostępne</span>';

    root.innerHTML = `
      <div class="e2ee-backdrop" role="dialog" aria-modal="true" aria-labelledby="e2ee-modal-title">
        <div class="card e2ee-modal">
          <div class="e2ee-modal__head">
            <div>
              <p class="page-head__eyebrow" style="margin-bottom:4px;">Szyfrowanie End-to-End</p>
              <h2 id="e2ee-modal-title" class="card__title">Bezpieczeństwo i klucze RSA</h2>
            </div>
            <button type="button" class="btn btn--ghost btn--sm" data-e2ee-close aria-label="Zamknij">Zamknij</button>
          </div>

          <p class="e2ee-modal__lead">
            Każda wiadomość jest szyfrowana w Twojej przeglądarce (<strong>RSA-OAEP 2048 + AES-256-GCM</strong>).
            Serwer przechowuje wyłącznie szyfrogram i nigdy nie widzi Twojego klucza prywatnego ani treści.
          </p>

          <div class="e2ee-section">
            <div class="e2ee-section__row">
              <strong>Twój klucz w tej przeglądarce</strong>
              ${statusLabel}
            </div>
            ${
              ownKey
                ? `<div class="e2ee-fp">Odcisk: <code>${escapeHtml(formatShortFingerprint(ownKey.fingerprint))}</code></div>`
                : serverKey
                  ? `<div class="e2ee-fp">Klucz na koncie (inne urządzenie): <code>${escapeHtml(formatShortFingerprint(serverKey.fingerprint))}</code></div>`
                  : `<div class="e2ee-fp">Brak wygenerowanego klucza.</div>`
            }
          </div>

          ${
            safety
              ? `<div class="e2ee-section">
                  <div class="e2ee-section__row">
                    <strong>Numer bezpieczeństwa (jak w Signalu)</strong>
                    ${
                      verified
                        ? '<span class="badge badge--positive">Zweryfikowany</span>'
                        : '<span class="badge">Niezweryfikowany</span>'
                    }
                  </div>
                  <p class="e2ee-hint">Porównaj ten 60-cyfrowy kod z rozmówcą (${escapeHtml(peerLabel)}) telefonicznie lub osobiście. Jeśli wszystkie cyfry są identyczne, nikt nie podmienił kluczy po drodze.</p>
                  <div class="e2ee-safety-grid" aria-label="Numer bezpieczeństwa">
                    ${safety.rows.map((row) => `<div class="e2ee-safety-row num">${escapeHtml(row)}</div>`).join('')}
                  </div>
                  <div class="action-row" style="margin-top:10px;justify-content:flex-end;">
                    <button type="button" class="btn ${verified ? 'btn--ghost' : 'btn--silver'} btn--sm" data-e2ee-toggle-verify>
                      ${verified ? 'Cofnij oznaczenie zweryfikowanego' : 'Oznacz jako zweryfikowany'}
                    </button>
                  </div>
                </div>`
              : `<div class="e2ee-section">
                  <strong>Numer bezpieczeństwa</strong>
                  <p class="e2ee-hint">Pojawi się tutaj, gdy obie strony rozmowy będą miały aktywne klucze publiczne w tej przeglądarce.</p>
                </div>`
          }

          ${
            ownKey && e2eeState?.status === 'ready'
              ? `<form id="e2ee-export-form" class="e2ee-section">
                  <strong>Kopia zapasowa klucza (przeniesienie na inne urządzenie)</strong>
                  <p class="e2ee-hint">Pobierz plik <code>.json</code> zaszyfrowany Twoim hasłem. Serwer nigdy nie dostanie tej kopii ani hasła.</p>
                  <div class="e2ee-inline-form">
                    <input type="password" name="password" class="input" minlength="8" required placeholder="Hasło kopii (min. 8 znaków)" autocomplete="new-password" />
                    <button type="submit" class="btn btn--ghost btn--sm">Pobierz kopię</button>
                  </div>
                </form>`
              : ''
          }

          <form id="e2ee-import-form" class="e2ee-section">
            <strong>Importuj klucz z kopii zapasowej (.json)</strong>
            <p class="e2ee-hint">Użyj pliku pobranego wcześniej z innego komputera lub telefonu, aby odszyfrować historię wiadomości.</p>
            <input type="file" name="file" accept=".json,application/json" required class="input" style="width:100%;" />
            <div class="e2ee-inline-form">
              <input type="password" name="password" class="input" required placeholder="Hasło kopii" autocomplete="current-password" />
              <button type="submit" class="btn btn--silver btn--sm">Importuj</button>
            </div>
          </form>

          <div class="e2ee-section e2ee-section--danger">
            <strong>Wygeneruj nowy klucz na tym urządzeniu</strong>
            <p class="e2ee-hint">Uwaga: jeśli zastąpisz stary klucz nowym bez kopii zapasowej, wcześniejsze zaszyfrowane wiadomości nie będą możliwe do odczytania. Numer bezpieczeństwa ulegnie zmianie.</p>
            <div class="action-row" style="justify-content:flex-end;">
              <button type="button" class="btn btn--danger btn--sm" data-e2ee-rotate>Wygeneruj nową parę kluczy</button>
            </div>
          </div>

          <div id="e2ee-modal-msg" class="alert alert--error" hidden></div>
        </div>
      </div>
    `;

    const msgBox = root.querySelector('#e2ee-modal-msg');
    const showErr = (text) => {
      if (!msgBox) return;
      msgBox.textContent = text;
      msgBox.hidden = false;
    };

    root.querySelector('[data-e2ee-close]')?.addEventListener('click', closeE2eeModal);
    root.querySelector('.e2ee-backdrop')?.addEventListener('click', (e) => {
      if (e.target === e.currentTarget) closeE2eeModal();
    });

    root.querySelector('[data-e2ee-toggle-verify]')?.addEventListener('click', () => {
      if (!safety) return;
      verified = !verified;
      setSafetyNumberVerified(safety.pairId, verified);
      onVerificationChanged?.(verified);
      render();
    });

    root.querySelector('#e2ee-export-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      const password = String(fd.get('password') || '');
      try {
        const json = await exportKeyBackupJson({
          userId: user.id,
          email: user.email || '',
          publicKeySpki: ownKey.publicKeySpki,
          privateKey: ownKey.privateKey,
          fingerprint: ownKey.fingerprint,
          password,
        });
        const fp8 = String(ownKey.fingerprint || 'klucz').slice(0, 8);
        downloadTextFile(`sm-osiedle-klucz-${fp8}.json`, json);
        showToast?.({
          title: 'Zapisano kopię klucza',
          message: 'Przechowuj plik .json i hasło w bezpiecznym miejscu.',
          variant: 'positive',
        });
        e.currentTarget.reset();
      } catch (err) {
        showErr(err.message);
      }
    });

    root.querySelector('#e2ee-import-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      const file = fd.get('file');
      const password = String(fd.get('password') || '');
      if (!file || typeof file.text !== 'function') {
        showErr('Wybierz plik .json z kopią klucza.');
        return;
      }
      try {
        const text = await file.text();
        const restored = await importKeyBackupJson(text, password, user.id);
        await onImportKey?.(restored);
        showToast?.({
          title: 'Klucz zaimportowany',
          message: 'Zaszyfrowane wiadomości są ponownie dostępne w tej przeglądarce.',
          variant: 'positive',
        });
        closeE2eeModal();
      } catch (err) {
        showErr(err.message);
      }
    });

    root.querySelector('[data-e2ee-rotate]')?.addEventListener('click', async () => {
      const confirmed = window.confirm(
        'Czy na pewno chcesz wygenerować nową parę kluczy RSA? Bez kopii zapasowej starego klucza wcześniejsze wiadomości pozostaną nieczytelne.'
      );
      if (!confirmed) return;
      try {
        await onRotateKey?.();
        showToast?.({
          title: 'Wygenerowano nowy klucz E2EE',
          message: 'Nowy klucz publiczny został zapisany na serwerze.',
          variant: 'positive',
        });
        closeE2eeModal();
      } catch (err) {
        showErr(err.message);
      }
    });
  };

  render();
}
