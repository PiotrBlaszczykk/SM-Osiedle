import { api } from '../api.js';
import { escapeHtml } from '../calc.js';

export function renderLogin(container, { onSuccess }) {
  container.innerHTML = `
    <div class="login-page">
      <div class="login-shell">
        <main id="admin-main" class="login-card" aria-labelledby="login-heading">
          <div class="login-brand">
            <svg class="brand-mark" viewBox="0 0 40 40" aria-hidden="true">
              <rect x="1" y="1" width="38" height="38" rx="10" fill="none" stroke="url(#login-silver)" stroke-width="1.5" />
              <path d="M11 28V16l5-3v15M18 28V12l5-3v19M25 28V15l5-3v16" fill="none" stroke="url(#login-silver)" stroke-width="1.6" stroke-linejoin="round" />
              <defs>
                <linearGradient id="login-silver" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stop-color="#ffffff" />
                  <stop offset=".5" stop-color="#8e9298" />
                  <stop offset="1" stop-color="#e6e8eb" />
                </linearGradient>
              </defs>
            </svg>
            <div>
              <p class="login-brand__eyebrow">SM „OSIEDLE” Lasowice Wielkie</p>
              <h1 id="login-heading" class="login-brand__title"><span class="silver-text">Panel Zarządcy</span></h1>
            </div>
          </div>

          <p class="login-desc">
            Dostęp wyłącznie dla upoważnionej administracji spółdzielni. Zaloguj się, aby przejść do rozliczeń, zgłoszeń i zarządzania kontami.
          </p>

          <div id="login-error" class="alert alert--error" role="alert" style="margin-bottom:16px;" hidden></div>

          <form id="login-form" class="login-form" novalidate>
            <div class="field">
              <label for="login-username">Login</label>
              <input
                id="login-username"
                name="username"
                type="text"
                class="input"
                autocomplete="username"
                placeholder="Wpisz login"
                required
                autofocus
              />
            </div>

            <div class="field">
              <label for="login-password">Hasło</label>
              <div class="password-wrap">
                <input
                  id="login-password"
                  name="password"
                  type="password"
                  class="input"
                  autocomplete="current-password"
                  placeholder="Wpisz hasło"
                  required
                />
                <button
                  type="button"
                  class="password-toggle"
                  id="toggle-password"
                  aria-label="Pokaż hasło"
                  aria-pressed="false"
                >
                  <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
                    <path d="M2.5 10s3-5.5 7.5-5.5S17.5 10 17.5 10s-3 5.5-7.5 5.5S2.5 10 2.5 10Z" />
                    <circle cx="10" cy="10" r="2.3" />
                  </svg>
                </button>
              </div>
            </div>

            <button type="submit" id="login-submit" class="btn btn--silver login-submit">
              Zaloguj się do panelu
            </button>
          </form>
        </main>

        <div class="login-footer">
          <a class="login-back" href="/">
            <span aria-hidden="true">←</span>
            <span>Powrót na stronę główną</span>
          </a>
          <span>Strefa chroniona</span>
        </div>
      </div>
    </div>
  `;

  const form = container.querySelector('#login-form');
  const usernameEl = container.querySelector('#login-username');
  const passwordEl = container.querySelector('#login-password');
  const toggleBtn = container.querySelector('#toggle-password');
  const submitBtn = container.querySelector('#login-submit');
  const errorBox = container.querySelector('#login-error');

  toggleBtn.addEventListener('click', () => {
    const showing = passwordEl.type === 'text';
    passwordEl.type = showing ? 'password' : 'text';
    toggleBtn.setAttribute('aria-pressed', String(!showing));
    toggleBtn.setAttribute('aria-label', showing ? 'Pokaż hasło' : 'Ukryj hasło');
  });

  function showError(msg) {
    errorBox.hidden = false;
    errorBox.innerHTML = `<span>${escapeHtml(msg)}</span>`;
  }

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorBox.hidden = true;

    const username = usernameEl.value.trim();
    const password = passwordEl.value;
    if (!username || !password) {
      showError('Podaj login oraz hasło.');
      return;
    }

    submitBtn.disabled = true;
    submitBtn.innerHTML = `<span class="spinner spinner--sm" style="border-color:rgba(0,0,0,0.2);border-top-color:#050505;"></span><span>Logowanie…</span>`;

    try {
      const data = await api.login(username, password);
      onSuccess(data.user);
    } catch (err) {
      showError(err.message || 'Nie udało się zalogować. Sprawdź dane.');
      passwordEl.select();
      submitBtn.disabled = false;
      submitBtn.textContent = 'Zaloguj się do panelu';
    }
  });
}
