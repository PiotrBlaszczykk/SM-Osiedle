import { api } from '../api.js';
import { escapeHtml } from '../calc.js';

function eyeIcon() {
  return `
    <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
      <path d="M2.5 10s3-5.5 7.5-5.5S17.5 10 17.5 10s-3 5.5-7.5 5.5S2.5 10 2.5 10Z" />
      <circle cx="10" cy="10" r="2.3" />
    </svg>
  `;
}

function bindPasswordToggles(root) {
  root.querySelectorAll('[data-toggle-pass]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = root.querySelector(`#${btn.dataset.togglePass}`);
      if (!input) return;
      const showing = input.type === 'text';
      input.type = showing ? 'password' : 'text';
      btn.setAttribute('aria-pressed', String(!showing));
      btn.setAttribute('aria-label', showing ? 'Pokaż hasło' : 'Ukryj hasło');
    });
  });
}

function bindCodeInputSanitizer(root) {
  root.querySelectorAll('[data-code-input]').forEach((input) => {
    input.addEventListener('input', () => {
      const digits = input.value.replace(/\D/g, '').slice(0, 6);
      if (input.value !== digits) input.value = digits;
    });
  });
}

export function renderLogin(container, { onSuccess, onMailSent }) {
  const view = {
    mode: 'login', // 'login' | 'forgot' | 'verify' | 'invite'
    forgotStep: 1, // 1 = email, 2 = code + newPassword
    prefillEmail: '',
    banner: null, // { type: 'error' | 'positive' | 'info', text: string }
  };

  function setMode(mode, opts = {}) {
    view.mode = mode;
    if (opts.forgotStep !== undefined) view.forgotStep = opts.forgotStep;
    if (opts.email !== undefined) view.prefillEmail = opts.email;
    view.banner = opts.banner ?? null;
    draw();
  }

  function brandHeaderHtml(titleText) {
    return `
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
          <h1 id="login-heading" class="login-brand__title"><span class="silver-text">${escapeHtml(titleText)}</span></h1>
        </div>
      </div>
    `;
  }

  function bannerHtml() {
    if (!view.banner) {
      return `<div id="auth-alert" class="alert alert--error" role="alert" style="margin-bottom:16px;" hidden></div>`;
    }
    const cls =
      view.banner.type === 'positive'
        ? 'alert--positive'
        : view.banner.type === 'info'
          ? 'alert--info'
          : 'alert--error';
    return `<div id="auth-alert" class="alert ${cls}" role="alert" style="margin-bottom:16px;"><span>${escapeHtml(view.banner.text)}</span></div>`;
  }

  function showInlineAlert(type, text) {
    const box = container.querySelector('#auth-alert');
    if (!box) return;
    box.className = `alert ${
      type === 'positive' ? 'alert--positive' : type === 'info' ? 'alert--info' : 'alert--error'
    }`;
    box.hidden = false;
    box.innerHTML = `<span>${escapeHtml(text)}</span>`;
  }

  function hideInlineAlert() {
    const box = container.querySelector('#auth-alert');
    if (box) box.hidden = true;
  }

  function draw() {
    let cardBody = '';

    if (view.mode === 'login') {
      cardBody = `
        ${brandHeaderHtml('Panel Zarządcy')}
        <p class="login-desc">
          Dostęp wyłącznie dla upoważnionej administracji spółdzielni. Zaloguj się loginem lub adresem e-mail.
        </p>
        ${bannerHtml()}
        <form id="login-form" class="login-form" novalidate>
          <div class="field">
            <label for="login-identifier">Login lub adres e-mail</label>
            <input
              id="login-identifier"
              name="identifier"
              type="text"
              class="input"
              autocomplete="username"
              placeholder="Wpisz login lub adres e-mail"
              value="${escapeHtml(view.prefillEmail)}"
              required
              autofocus
            />
          </div>

          <div class="field">
            <div class="field-label-row">
              <label for="login-password">Hasło</label>
              <button type="button" class="text-link" id="go-forgot-btn">Nie pamiętasz hasła?</button>
            </div>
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
              <button type="button" class="password-toggle" data-toggle-pass="login-password" aria-label="Pokaż hasło" aria-pressed="false">
                ${eyeIcon()}
              </button>
            </div>
          </div>

          <button type="submit" id="login-submit" class="btn btn--silver login-submit">
            Zaloguj się do panelu
          </button>
        </form>

        <div class="auth-divider"><span>lub</span></div>

        <button type="button" id="go-invite-btn" class="btn btn--ghost" style="width:100%;">
          Mam kod zaproszenia
        </button>
      `;
    } else if (view.mode === 'forgot') {
      cardBody = `
        ${brandHeaderHtml('Odzyskiwanie hasła')}
        <p class="login-desc">
          ${
            view.forgotStep === 1
              ? 'Podaj adres e-mail przypisany do konta zarządcy. Wyślemy jednorazowy 6-cyfrowy kod ważny 15 minut.'
              : 'Wpisz 6-cyfrowy kod z wiadomości e-mail oraz ustaw nowe hasło (minimum 6 znaków).'
          }
        </p>
        ${bannerHtml()}

        ${
          view.forgotStep === 1
            ? `<form id="forgot-step1-form" class="login-form" novalidate>
                <div class="field">
                  <label for="forgot-email">Adres e-mail</label>
                  <input
                    id="forgot-email"
                    name="email"
                    type="email"
                    class="input"
                    autocomplete="email"
                    placeholder="np. imie@sm-lasowice.pl"
                    value="${escapeHtml(view.prefillEmail)}"
                    required
                    autofocus
                  />
                </div>

                <button type="submit" id="forgot-send-btn" class="btn btn--silver login-submit">
                  Wyślij 6-cyfrowy kod
                </button>

                <div class="auth-links-row">
                  <button type="button" class="text-link" id="back-to-login-btn">← Powrót do logowania</button>
                  <button type="button" class="text-link" id="already-have-reset-code-btn">Mam już kod</button>
                </div>
              </form>`
            : `<form id="forgot-step2-form" class="login-form" novalidate>
                <div class="field">
                  <label for="reset-email">Adres e-mail</label>
                  <input
                    id="reset-email"
                    name="email"
                    type="email"
                    class="input"
                    autocomplete="email"
                    value="${escapeHtml(view.prefillEmail)}"
                    required
                  />
                </div>

                <div class="field">
                  <label for="reset-code">6-cyfrowy kod z wiadomości e-mail</label>
                  <input
                    id="reset-code"
                    name="code"
                    type="text"
                    inputmode="numeric"
                    maxlength="6"
                    class="input input--code"
                    data-code-input
                    placeholder="000000"
                    autocomplete="one-time-code"
                    required
                    autofocus
                  />
                </div>

                <div class="field">
                  <label for="reset-pass">Nowe hasło (min. 6 znaków)</label>
                  <div class="password-wrap">
                    <input
                      id="reset-pass"
                      name="newPassword"
                      type="password"
                      class="input"
                      autocomplete="new-password"
                      placeholder="Wpisz nowe hasło"
                      minlength="6"
                      required
                    />
                    <button type="button" class="password-toggle" data-toggle-pass="reset-pass" aria-label="Pokaż hasło" aria-pressed="false">
                      ${eyeIcon()}
                    </button>
                  </div>
                </div>

                <div class="field">
                  <label for="reset-pass-confirm">Potwierdź nowe hasło</label>
                  <div class="password-wrap">
                    <input
                      id="reset-pass-confirm"
                      name="confirmPassword"
                      type="password"
                      class="input"
                      autocomplete="new-password"
                      placeholder="Powtórz nowe hasło"
                      minlength="6"
                      required
                    />
                    <button type="button" class="password-toggle" data-toggle-pass="reset-pass-confirm" aria-label="Pokaż hasło" aria-pressed="false">
                      ${eyeIcon()}
                    </button>
                  </div>
                </div>

                <button type="submit" id="reset-submit-btn" class="btn btn--silver login-submit">
                  Zmień hasło
                </button>

                <div class="auth-links-row">
                  <button type="button" class="text-link" id="back-to-login-btn">← Powrót do logowania</button>
                  <button type="button" class="text-link" id="resend-reset-code-btn">Wyślij kod ponownie</button>
                </div>
              </form>`
        }
      `;
    } else if (view.mode === 'verify') {
      cardBody = `
        ${brandHeaderHtml('Potwierdź adres e-mail')}
        <p class="login-desc">
          Wpisz 6-cyfrowy kod wysłany na Twój adres e-mail, aby aktywować konto i móc się zalogować.
        </p>
        ${bannerHtml()}

        <form id="verify-form" class="login-form" novalidate>
          <div class="field">
            <label for="verify-email">Adres e-mail</label>
            <input
              id="verify-email"
              name="email"
              type="email"
              class="input"
              autocomplete="email"
              value="${escapeHtml(view.prefillEmail)}"
              required
            />
          </div>

          <div class="field">
            <label for="verify-code">6-cyfrowy kod weryfikacyjny</label>
            <input
              id="verify-code"
              name="code"
              type="text"
              inputmode="numeric"
              maxlength="6"
              class="input input--code"
              data-code-input
              placeholder="000000"
              autocomplete="one-time-code"
              required
              autofocus
            />
          </div>

          <button type="submit" id="verify-submit-btn" class="btn btn--silver login-submit">
            Potwierdź adres e-mail
          </button>

          <button type="button" id="resend-verify-btn" class="btn btn--ghost" style="width:100%;">
            Wyślij kod ponownie
          </button>

          <div class="auth-links-row">
            <button type="button" class="text-link" id="back-to-login-btn">← Powrót do logowania</button>
          </div>
        </form>
      `;
    } else if (view.mode === 'invite') {
      cardBody = `
        ${brandHeaderHtml('Aktywacja zaproszenia')}
        <p class="login-desc">
          Wpisz swój adres e-mail, 6-cyfrowy kod z zaproszenia od administratora oraz wybierz hasło do konta.
        </p>
        ${bannerHtml()}

        <form id="invite-form" class="login-form" novalidate>
          <div class="field">
            <label for="inv-email">Adres e-mail z zaproszenia</label>
            <input
              id="inv-email"
              name="email"
              type="email"
              class="input"
              autocomplete="email"
              placeholder="np. jan.nowak@sm-lasowice.pl"
              value="${escapeHtml(view.prefillEmail)}"
              required
              autofocus
            />
          </div>

          <div class="field">
            <label for="inv-code">6-cyfrowy kod zaproszenia</label>
            <input
              id="inv-code"
              name="code"
              type="text"
              inputmode="numeric"
              maxlength="6"
              class="input input--code"
              data-code-input
              placeholder="000000"
              autocomplete="one-time-code"
              required
            />
          </div>

          <div class="field">
            <label for="inv-username">Login <span style="color:var(--text-dim);font-weight:400;">(opcjonalnie)</span></label>
            <input
              id="inv-username"
              name="username"
              type="text"
              class="input"
              autocomplete="username"
              placeholder="Zostaw puste, aby utworzyć z e-maila"
            />
          </div>

          <div class="field">
            <label for="inv-pass">Nowe hasło (min. 6 znaków)</label>
            <div class="password-wrap">
              <input
                id="inv-pass"
                name="password"
                type="password"
                class="input"
                autocomplete="new-password"
                placeholder="Wpisz hasło"
                minlength="6"
                required
              />
              <button type="button" class="password-toggle" data-toggle-pass="inv-pass" aria-label="Pokaż hasło" aria-pressed="false">
                ${eyeIcon()}
              </button>
            </div>
          </div>

          <div class="field">
            <label for="inv-pass-confirm">Potwierdź hasło</label>
            <div class="password-wrap">
              <input
                id="inv-pass-confirm"
                name="confirmPassword"
                type="password"
                class="input"
                autocomplete="new-password"
                placeholder="Powtórz hasło"
                minlength="6"
                required
              />
              <button type="button" class="password-toggle" data-toggle-pass="inv-pass-confirm" aria-label="Pokaż hasło" aria-pressed="false">
                ${eyeIcon()}
              </button>
            </div>
          </div>

          <button type="submit" id="invite-submit-btn" class="btn btn--silver login-submit">
            Aktywuj konto i wejdź do panelu
          </button>

          <div class="auth-links-row">
            <button type="button" class="text-link" id="back-to-login-btn">← Powrót do logowania</button>
          </div>
        </form>
      `;
    }

    container.innerHTML = `
      <div class="login-page">
        <div class="login-shell">
          <main id="admin-main" class="login-card" aria-labelledby="login-heading">
            ${cardBody}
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

    bindPasswordToggles(container);
    bindCodeInputSanitizer(container);
    bindModeHandlers();
  }

  function bindModeHandlers() {
    container.querySelector('#go-forgot-btn')?.addEventListener('click', () => {
      const currentVal = container.querySelector('#login-identifier')?.value?.trim() || '';
      const maybeEmail = currentVal.includes('@') ? currentVal : view.prefillEmail;
      setMode('forgot', { forgotStep: 1, email: maybeEmail, banner: null });
    });

    container.querySelector('#go-invite-btn')?.addEventListener('click', () => {
      const currentVal = container.querySelector('#login-identifier')?.value?.trim() || '';
      const maybeEmail = currentVal.includes('@') ? currentVal : view.prefillEmail;
      setMode('invite', { email: maybeEmail, banner: null });
    });

    container.querySelector('#back-to-login-btn')?.addEventListener('click', () => {
      setMode('login', { banner: null });
    });

    container.querySelector('#already-have-reset-code-btn')?.addEventListener('click', () => {
      const email = container.querySelector('#forgot-email')?.value?.trim() || view.prefillEmail;
      setMode('forgot', { forgotStep: 2, email, banner: null });
    });

    // 1. Login submit
    const loginForm = container.querySelector('#login-form');
    loginForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      hideInlineAlert();
      const idInput = container.querySelector('#login-identifier');
      const passInput = container.querySelector('#login-password');
      const submitBtn = container.querySelector('#login-submit');
      const identifier = idInput.value.trim();
      const password = passInput.value;

      if (!identifier || !password) {
        showInlineAlert('error', 'Podaj login lub adres e-mail oraz hasło.');
        return;
      }

      submitBtn.disabled = true;
      submitBtn.innerHTML = `<span class="spinner spinner--sm" style="border-color:rgba(0,0,0,0.2);border-top-color:#050505;"></span><span>Logowanie…</span>`;

      try {
        const data = await api.login(identifier, password);
        onSuccess(data.user);
      } catch (err) {
        if (err.status === 403 && err.code === 'EMAIL_NOT_VERIFIED') {
          const targetEmail = err.data?.email || (identifier.includes('@') ? identifier : '');
          setMode('verify', {
            email: targetEmail,
            banner: {
              type: 'info',
              text: err.message || 'Adres e-mail nie został jeszcze potwierdzony. Wpisz 6-cyfrowy kod z wiadomości.',
            },
          });
          return;
        }
        showInlineAlert('error', err.message || 'Nieprawidłowy login lub hasło.');
        passInput.select();
        submitBtn.disabled = false;
        submitBtn.textContent = 'Zaloguj się do panelu';
      }
    });

    // 2a. Forgot password — step 1
    const forgotStep1Form = container.querySelector('#forgot-step1-form');
    forgotStep1Form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      hideInlineAlert();
      const email = container.querySelector('#forgot-email').value.trim();
      const btn = container.querySelector('#forgot-send-btn');
      if (!email || !email.includes('@')) {
        showInlineAlert('error', 'Podaj poprawny adres e-mail.');
        return;
      }
      btn.disabled = true;
      btn.textContent = 'Wysyłanie kodu…';
      try {
        const res = await api.forgotPassword(email);
        onMailSent?.();
        setMode('forgot', {
          forgotStep: 2,
          email,
          banner: {
            type: 'positive',
            text: res.message || 'Jeśli konto o podanym adresie istnieje, wysłaliśmy 6-cyfrowy kod.',
          },
        });
      } catch (err) {
        showInlineAlert('error', err.message || 'Nie udało się wysłać kodu.');
        btn.disabled = false;
        btn.textContent = 'Wyślij 6-cyfrowy kod';
      }
    });

    // 2b. Forgot password — resend from step 2
    container.querySelector('#resend-reset-code-btn')?.addEventListener('click', async () => {
      const email = container.querySelector('#reset-email')?.value?.trim() || view.prefillEmail;
      if (!email || !email.includes('@')) {
        showInlineAlert('error', 'Podaj poprawny adres e-mail.');
        return;
      }
      try {
        const res = await api.forgotPassword(email);
        onMailSent?.();
        showInlineAlert('positive', res.message || 'Wysłano nowy 6-cyfrowy kod.');
      } catch (err) {
        showInlineAlert('error', err.message || 'Nie udało się wysłać kodu ponownie.');
      }
    });

    // 2c. Forgot password — step 2 submit
    const forgotStep2Form = container.querySelector('#forgot-step2-form');
    forgotStep2Form?.addEventListener('submit', async (e) => {
      e.preventDefault();
      hideInlineAlert();
      const email = container.querySelector('#reset-email').value.trim();
      const code = container.querySelector('#reset-code').value.trim();
      const newPassword = container.querySelector('#reset-pass').value;
      const confirmPassword = container.querySelector('#reset-pass-confirm').value;
      const btn = container.querySelector('#reset-submit-btn');

      if (!email || !email.includes('@')) {
        showInlineAlert('error', 'Podaj poprawny adres e-mail.');
        return;
      }
      if (!/^\d{6}$/.test(code)) {
        showInlineAlert('error', 'Wpisz 6-cyfrowy kod otrzymany w wiadomości e-mail.');
        return;
      }
      if (newPassword.length < 6) {
        showInlineAlert('error', 'Nowe hasło musi mieć co najmniej 6 znaków.');
        return;
      }
      if (newPassword !== confirmPassword) {
        showInlineAlert('error', 'Wpisane hasła nie są identyczne.');
        return;
      }

      btn.disabled = true;
      btn.textContent = 'Zapisywanie hasła…';
      try {
        const res = await api.resetPassword({ email, code, newPassword });
        setMode('login', {
          email,
          banner: {
            type: 'positive',
            text: res.message || 'Hasło zostało zmienione. Zaloguj się nowym hasłem.',
          },
        });
      } catch (err) {
        showInlineAlert('error', err.message || 'Nie udało się zmienić hasła.');
        btn.disabled = false;
        btn.textContent = 'Zmień hasło';
      }
    });

    // 3. Email verification submit & resend
    const verifyForm = container.querySelector('#verify-form');
    verifyForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      hideInlineAlert();
      const email = container.querySelector('#verify-email').value.trim();
      const code = container.querySelector('#verify-code').value.trim();
      const btn = container.querySelector('#verify-submit-btn');

      if (!email || !email.includes('@')) {
        showInlineAlert('error', 'Podaj poprawny adres e-mail.');
        return;
      }
      if (!/^\d{6}$/.test(code)) {
        showInlineAlert('error', 'Wpisz 6-cyfrowy kod weryfikacyjny.');
        return;
      }

      btn.disabled = true;
      btn.textContent = 'Weryfikacja…';
      try {
        const res = await api.verifyEmail({ email, code });
        setMode('login', {
          email,
          banner: {
            type: 'positive',
            text: res.message || 'Adres e-mail został potwierdzony. Możesz się zalogować.',
          },
        });
      } catch (err) {
        showInlineAlert('error', err.message || 'Nieprawidłowy lub wygasły kod.');
        btn.disabled = false;
        btn.textContent = 'Potwierdź adres e-mail';
      }
    });

    const resendVerifyBtn = container.querySelector('#resend-verify-btn');
    resendVerifyBtn?.addEventListener('click', async () => {
      const email = container.querySelector('#verify-email')?.value?.trim() || view.prefillEmail;
      if (!email || !email.includes('@')) {
        showInlineAlert('error', 'Podaj poprawny adres e-mail.');
        return;
      }
      resendVerifyBtn.disabled = true;
      try {
        const res = await api.resendVerification(email);
        onMailSent?.();
        showInlineAlert('positive', res.message || 'Wysłaliśmy nowy 6-cyfrowy kod weryfikacyjny.');
      } catch (err) {
        showInlineAlert('error', err.message || 'Nie udało się wysłać kodu ponownie.');
      } finally {
        resendVerifyBtn.disabled = false;
      }
    });

    // 4. Accept invitation submit
    const inviteForm = container.querySelector('#invite-form');
    inviteForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      hideInlineAlert();
      const email = container.querySelector('#inv-email').value.trim();
      const code = container.querySelector('#inv-code').value.trim();
      const username = container.querySelector('#inv-username').value.trim();
      const password = container.querySelector('#inv-pass').value;
      const confirmPassword = container.querySelector('#inv-pass-confirm').value;
      const btn = container.querySelector('#invite-submit-btn');

      if (!email || !email.includes('@')) {
        showInlineAlert('error', 'Podaj poprawny adres e-mail.');
        return;
      }
      if (!/^\d{6}$/.test(code)) {
        showInlineAlert('error', 'Wpisz 6-cyfrowy kod z zaproszenia.');
        return;
      }
      if (password.length < 6) {
        showInlineAlert('error', 'Hasło musi mieć co najmniej 6 znaków.');
        return;
      }
      if (password !== confirmPassword) {
        showInlineAlert('error', 'Wpisane hasła nie są identyczne.');
        return;
      }

      btn.disabled = true;
      btn.innerHTML = `<span class="spinner spinner--sm" style="border-color:rgba(0,0,0,0.2);border-top-color:#050505;"></span><span>Aktywowanie konta…</span>`;

      try {
        const res = await api.acceptInvitation({
          email,
          code,
          username: username || undefined,
          password,
        });
        if (res?.authenticated && res.user) {
          onSuccess(res.user);
        } else {
          setMode('login', {
            email,
            banner: {
              type: 'positive',
              text: 'Konto zostało aktywowane. Zaloguj się ustawionym hasłem.',
            },
          });
        }
      } catch (err) {
        showInlineAlert('error', err.message || 'Nie udało się aktywować zaproszenia.');
        btn.disabled = false;
        btn.textContent = 'Aktywuj konto i wejdź do panelu';
      }
    });
  }

  draw();
}
