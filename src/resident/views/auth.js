import { escapeHtml, formatArea } from '../../admin/calc.js';
import { residentApi } from '../api.js';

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

function bindCodeSanitizer(root) {
  root.querySelectorAll('[data-code-input]').forEach((input) => {
    input.addEventListener('input', () => {
      const digits = input.value.replace(/\D/g, '').slice(0, 6);
      if (input.value !== digits) input.value = digits;
    });
  });
}

function computeDisplayPreview({ firstName, lastName, apartmentNumber, phone, email, settings }) {
  const parts = [];
  const fullName = `${firstName || ''} ${lastName || ''}`.trim();
  if (settings.showFullName && fullName) parts.push(fullName);
  if (settings.showApartmentNumber && apartmentNumber) parts.push(`ul. Osiedle ${apartmentNumber}`);
  if (settings.showPhone && phone) parts.push(`tel. ${phone}`);
  if (settings.showEmail && email) parts.push(email);
  return parts.length > 0 ? parts.join(' · ') : 'Mieszkaniec (dane ukryte)';
}

export function renderResidentAuth(container, { apartmentsSummary = [], onSuccess, onMailSent }) {
  const view = {
    mode: 'login', // 'login' | 'register' | 'request' | 'forgot'
    regStep: 1, // 1 = code verification, 2 = profile + password
    forgotStep: 1,
    verifiedApartment: null,
    existingAccount: false,
    existingUser: null,
    regDraft: {
      apartmentNumber: '',
      email: '',
      code: '',
      firstName: '',
      lastName: '',
      phone: '',
      displaySettings: {
        showFullName: true,
        showApartmentNumber: true,
        showPhone: false,
        showEmail: false,
      },
    },
    banner: null,
  };

  function setMode(mode, opts = {}) {
    view.mode = mode;
    if (opts.regStep !== undefined) view.regStep = opts.regStep;
    if (opts.forgotStep !== undefined) view.forgotStep = opts.forgotStep;
    view.banner = opts.banner ?? null;
    draw();
  }

  function brandHeaderHtml(titleText) {
    return `
      <div class="login-brand">
        <svg class="brand-mark" viewBox="0 0 40 40" aria-hidden="true">
          <rect x="1" y="1" width="38" height="38" rx="10" fill="none" stroke="url(#res-silver)" stroke-width="1.5" />
          <path d="M11 28V16l5-3v15M18 28V12l5-3v19M25 28V15l5-3v16" fill="none" stroke="url(#res-silver)" stroke-width="1.6" stroke-linejoin="round" />
          <defs>
            <linearGradient id="res-silver" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stop-color="#ffffff" />
              <stop offset=".5" stop-color="#8e9298" />
              <stop offset="1" stop-color="#e6e8eb" />
            </linearGradient>
          </defs>
        </svg>
        <div>
          <p class="login-brand__eyebrow">SM „OSIEDLE” Lasowice Wielkie</p>
          <h1 id="res-auth-heading" class="login-brand__title"><span class="silver-text">${escapeHtml(titleText)}</span></h1>
        </div>
      </div>
    `;
  }

  function bannerHtml() {
    if (!view.banner) {
      return `<div id="res-auth-alert" class="alert alert--error" role="alert" style="margin-bottom:16px;" hidden></div>`;
    }
    const cls =
      view.banner.type === 'positive'
        ? 'alert--positive'
        : view.banner.type === 'info'
          ? 'alert--info'
          : 'alert--error';
    return `<div id="res-auth-alert" class="alert ${cls}" role="alert" style="margin-bottom:16px;"><span>${escapeHtml(view.banner.text)}</span></div>`;
  }

  function showInlineAlert(type, text) {
    const box = container.querySelector('#res-auth-alert');
    if (!box) return;
    box.className = `alert ${
      type === 'positive' ? 'alert--positive' : type === 'info' ? 'alert--info' : 'alert--error'
    }`;
    box.hidden = false;
    box.innerHTML = `<span>${escapeHtml(text)}</span>`;
  }

  function apartmentOptionsHtml(selectedVal) {
    return apartmentsSummary
      .map((a) => {
        const sideDesc = a.side === 'lewa' ? 'lewa · większe' : 'prawa · mniejsze';
        return `<option value="${escapeHtml(a.number)}" ${selectedVal === a.number ? 'selected' : ''}>ul. Osiedle ${escapeHtml(a.number)} (Blok ${escapeHtml(a.block)}, ${escapeHtml(a.floorLabel)}, ${sideDesc})</option>`;
      })
      .join('');
  }

  function draw() {
    let cardBody = '';

    if (view.mode === 'login') {
      cardBody = `
        ${brandHeaderHtml('Panel Mieszkańca')}
        <p class="login-desc">
          Zaloguj się swoim adresem e-mail (lub numerem mieszkania) i hasłem, aby sprawdzić profil lokalu i stałe opłaty miesięczne.
        </p>
        ${bannerHtml()}
        <form id="res-login-form" class="login-form" novalidate>
          <div class="field">
            <label for="res-login-id">Adres e-mail lub numer mieszkania (np. 11/2)</label>
            <input
              id="res-login-id"
              name="identifier"
              type="text"
              class="input"
              autocomplete="username"
              placeholder="np. jan.kowalski@poczta.pl lub 11/2"
              value="${escapeHtml(view.regDraft.email)}"
              required
              autofocus
            />
          </div>

          <div class="field">
            <div class="field-label-row">
              <label for="res-login-pass">Hasło</label>
              <button type="button" class="text-link" id="res-go-forgot">Nie pamiętasz hasła?</button>
            </div>
            <div class="password-wrap">
              <input
                id="res-login-pass"
                name="password"
                type="password"
                class="input"
                autocomplete="current-password"
                placeholder="Wpisz hasło"
                required
              />
              <button type="button" class="password-toggle" data-toggle-pass="res-login-pass" aria-label="Pokaż hasło" aria-pressed="false">
                ${eyeIcon()}
              </button>
            </div>
          </div>

          <button type="submit" id="res-login-submit" class="btn btn--silver login-submit">
            Zaloguj się do Panelu Mieszkańca
          </button>
        </form>

        <div class="auth-divider"><span>pierwsze logowanie?</span></div>

        <div class="stack-lg" style="gap:10px;">
          <button type="button" id="res-go-register" class="btn btn--ghost" style="width:100%;">
            Mam kod rejestracyjny do mieszkania
          </button>
          <button type="button" id="res-go-request" class="text-link" style="text-align:center;width:100%;">
            Nie masz jeszcze kodu? Poproś zarządcę o dostęp →
          </button>
        </div>
      `;
    } else if (view.mode === 'register' && view.regStep === 1) {
      cardBody = `
        ${brandHeaderHtml('Aktywacja konta mieszkania')}
        <p class="login-desc">
          Krok 1 z 2: Podaj numer swojego mieszkania, adres e-mail oraz jednorazowy 6-cyfrowy kod z wiadomości od zarządcy.
        </p>
        ${bannerHtml()}
        <form id="res-reg-step1-form" class="login-form" novalidate>
          <div class="field">
            <label for="reg-apt">Numer mieszkania</label>
            <select id="reg-apt" name="apartmentNumber" class="select" required>
              <option value="">Wybierz swoje mieszkanie…</option>
              ${apartmentOptionsHtml(view.regDraft.apartmentNumber)}
            </select>
          </div>

          <div class="field">
            <label for="reg-email">Adres e-mail (z wiadomości z kodem)</label>
            <input
              id="reg-email"
              name="email"
              type="email"
              class="input"
              placeholder="np. jan.kowalski@poczta.pl"
              value="${escapeHtml(view.regDraft.email)}"
              required
            />
          </div>

          <div class="field">
            <label for="reg-code">6-cyfrowy kod rejestracyjny</label>
            <input
              id="reg-code"
              name="code"
              type="text"
              inputmode="numeric"
              maxlength="6"
              class="input input--code"
              data-code-input
              placeholder="000000"
              value="${escapeHtml(view.regDraft.code)}"
              required
            />
          </div>

          <button type="submit" id="reg-step1-submit" class="btn btn--silver login-submit">
            Zweryfikuj kod i przejdź dalej →
          </button>

          <div class="auth-links-row">
            <button type="button" class="text-link" id="res-back-login">← Powrót do logowania</button>
            <button type="button" class="text-link" id="res-go-request-2">Nie mam kodu</button>
          </div>
        </form>
      `;
    } else if (view.mode === 'register' && view.regStep === 2 && view.existingAccount) {
      const apt = view.verifiedApartment;
      const sideText =
        apt.side === 'lewa'
          ? 'Lewa strona od klatki · mieszkanie większe (parzyste)'
          : 'Prawa strona od klatki · mieszkanie mniejsze (nieparzyste)';
      const existingList = (view.existingUser?.apartmentNumbers || []).join(', ');

      cardBody = `
        ${brandHeaderHtml(`Dopisz lokal ${apt.number} do konta`)}
        <p class="login-desc">
          Krok 2 z 2: Adres <strong>${escapeHtml(view.regDraft.email)}</strong> ma już aktywne konto mieszkańca (${escapeHtml(view.existingUser?.fullName || '')}${existingList ? `, lokale: ${escapeHtml(existingList)}` : ''}). Potwierdź swoim obecnym hasłem, aby dopisać ten lokal.
        </p>

        <div class="alert alert--positive" style="margin-bottom:14px;">
          <span>
            <strong>${escapeHtml(apt.address)}</strong> · Blok ${escapeHtml(apt.block)} · ${escapeHtml(apt.floorLabel)}<br />
            ${escapeHtml(sideText)} · ${formatArea(apt.area)}
          </span>
        </div>

        ${bannerHtml()}

        <form id="res-reg-link-form" class="login-form" novalidate>
          <div class="field">
            <label for="reg-link-pass">Obecne hasło do Twojego konta mieszkańca</label>
            <div class="password-wrap">
              <input id="reg-link-pass" name="password" type="password" class="input" autocomplete="current-password" placeholder="Wpisz aktualne hasło" required autofocus />
              <button type="button" class="password-toggle" data-toggle-pass="reg-link-pass" aria-label="Pokaż hasło" aria-pressed="false">${eyeIcon()}</button>
            </div>
          </div>

          <button type="submit" id="reg-link-submit" class="btn btn--silver login-submit">
            Przypisz lokal ${escapeHtml(apt.number)} i wejdź do panelu
          </button>

          <div class="auth-links-row">
            <button type="button" class="text-link" id="reg-back-step1">← Wróć do kroku 1</button>
          </div>
        </form>
      `;
    } else if (view.mode === 'register' && view.regStep === 2) {
      const apt = view.verifiedApartment;
      const sideText =
        apt.side === 'lewa'
          ? 'Lewa strona od klatki · mieszkanie większe (parzyste)'
          : 'Prawa strona od klatki · mieszkanie mniejsze (nieparzyste)';
      const ds = view.regDraft.displaySettings;

      cardBody = `
        ${brandHeaderHtml(`Lokal ${apt.number} — Twoje dane`)}
        <p class="login-desc">
          Krok 2 z 2: Kod potwierdzony! Uzupełnij swoje dane kontaktowe, wybierz widoczność przy zgłoszeniach i ustaw własne hasło.
        </p>

        <div class="alert alert--positive" style="margin-bottom:14px;">
          <span>
            <strong>${escapeHtml(apt.address)}</strong> · Blok ${escapeHtml(apt.block)} · ${escapeHtml(apt.floorLabel)}<br />
            ${escapeHtml(sideText)} · ${formatArea(apt.area)}
          </span>
        </div>

        ${bannerHtml()}

        <form id="res-reg-step2-form" class="login-form" novalidate>
          <div class="apt-info-grid" style="margin-bottom:4px;">
            <div class="field">
              <label for="reg-first">Imię</label>
              <input id="reg-first" name="firstName" type="text" class="input" placeholder="np. Katarzyna" value="${escapeHtml(view.regDraft.firstName)}" required autofocus />
            </div>
            <div class="field">
              <label for="reg-last">Nazwisko</label>
              <input id="reg-last" name="lastName" type="text" class="input" placeholder="np. Kowalska" value="${escapeHtml(view.regDraft.lastName)}" required />
            </div>
          </div>

          <div class="apt-info-grid" style="margin-bottom:4px;">
            <div class="field">
              <label for="reg-email-ro">Adres e-mail (potwierdzony)</label>
              <input id="reg-email-ro" type="email" class="input" value="${escapeHtml(view.regDraft.email)}" readonly style="opacity:0.75;" />
            </div>
            <div class="field">
              <label for="reg-phone">Numer telefonu</label>
              <input id="reg-phone" name="phone" type="tel" class="input" placeholder="np. 600 123 456" value="${escapeHtml(view.regDraft.phone)}" required />
            </div>
          </div>

          <div class="field">
            <label>Co ma się wyświetlać przy Twoich zgłoszeniach?</label>
            <div class="visibility-options">
              <label class="visibility-option">
                <input type="checkbox" name="showFullName" ${ds.showFullName ? 'checked' : ''} />
                <span><strong>Imię i nazwisko</strong></span>
              </label>
              <label class="visibility-option">
                <input type="checkbox" name="showApartmentNumber" ${ds.showApartmentNumber ? 'checked' : ''} />
                <span><strong>Numer mieszkania</strong></span>
              </label>
              <label class="visibility-option">
                <input type="checkbox" name="showPhone" ${ds.showPhone ? 'checked' : ''} />
                <span><strong>Numer telefonu</strong></span>
              </label>
              <label class="visibility-option">
                <input type="checkbox" name="showEmail" ${ds.showEmail ? 'checked' : ''} />
                <span><strong>Adres e-mail</strong></span>
              </label>
            </div>
            <div class="apt-preview-box">
              <span class="apt-info-box__label">Podgląd podpisu przy zgłoszeniu</span>
              <p id="reg-display-preview" style="margin:4px 0 0;color:#fff;font-size:0.86rem;"></p>
            </div>
          </div>

          <div class="field">
            <label for="reg-pass">Ustaw własne hasło (min. 6 znaków)</label>
            <div class="password-wrap">
              <input id="reg-pass" name="password" type="password" class="input" minlength="6" autocomplete="new-password" placeholder="Wpisz swoje hasło" required />
              <button type="button" class="password-toggle" data-toggle-pass="reg-pass" aria-label="Pokaż hasło" aria-pressed="false">${eyeIcon()}</button>
            </div>
          </div>

          <div class="field">
            <label for="reg-pass2">Powtórz hasło</label>
            <div class="password-wrap">
              <input id="reg-pass2" name="passwordConfirm" type="password" class="input" minlength="6" autocomplete="new-password" placeholder="Powtórz hasło" required />
              <button type="button" class="password-toggle" data-toggle-pass="reg-pass2" aria-label="Pokaż hasło" aria-pressed="false">${eyeIcon()}</button>
            </div>
          </div>

          <button type="submit" id="reg-step2-submit" class="btn btn--silver login-submit">
            Załóż konto i wejdź do Panelu Mieszkańca
          </button>

          <div class="auth-links-row">
            <button type="button" class="text-link" id="reg-back-step1">← Wróć do kroku 1</button>
          </div>
        </form>
      `;
    } else if (view.mode === 'request') {
      cardBody = `
        ${brandHeaderHtml('Prośba o dostęp do lokalu')}
        <p class="login-desc">
          Każde mieszkanie może mieć dokładnie jedno konto właściciela. Zgłoś swoje dane — zarządca zweryfikuje własność i wyśle 6-cyfrowy kod aktywacyjny na Twój e-mail.
        </p>
        ${bannerHtml()}
        <form id="res-request-form" class="login-form" novalidate>
          <div class="field">
            <label for="req-apt">Wybierz mieszkanie</label>
            <select id="req-apt" name="apartmentNumber" class="select" required>
              <option value="">Wybierz swoje mieszkanie…</option>
              ${apartmentOptionsHtml(view.regDraft.apartmentNumber)}
            </select>
          </div>
          <div class="apt-info-grid" style="margin-bottom:4px;">
            <div class="field">
              <label for="req-first">Imię</label>
              <input id="req-first" name="firstName" type="text" class="input" placeholder="Imię" required />
            </div>
            <div class="field">
              <label for="req-last">Nazwisko</label>
              <input id="req-last" name="lastName" type="text" class="input" placeholder="Nazwisko" required />
            </div>
          </div>
          <div class="field">
            <label for="req-email">Adres e-mail</label>
            <input id="req-email" name="email" type="email" class="input" placeholder="np. jan.kowalski@poczta.pl" required />
          </div>
          <div class="field">
            <label for="req-phone">Numer telefonu</label>
            <input id="req-phone" name="phone" type="tel" class="input" placeholder="np. 600 123 456" required />
          </div>

          <button type="submit" id="req-submit" class="btn btn--silver login-submit">
            Wyślij prośbę o kod aktywacyjny
          </button>

          <div class="auth-links-row">
            <button type="button" class="text-link" id="res-back-login">← Powrót do logowania</button>
            <button type="button" class="text-link" id="res-already-code">Mam już kod</button>
          </div>
        </form>
      `;
    } else if (view.mode === 'forgot') {
      cardBody = `
        ${brandHeaderHtml('Odzyskiwanie hasła')}
        <p class="login-desc">
          ${
            view.forgotStep === 1
              ? 'Podaj adres e-mail przypisany do Twojego konta mieszkańca. Wyślemy 6-cyfrowy kod ważny 15 minut.'
              : 'Wpisz 6-cyfrowy kod z wiadomości e-mail i ustaw nowe hasło.'
          }
        </p>
        ${bannerHtml()}
        ${
          view.forgotStep === 1
            ? `<form id="res-forgot1-form" class="login-form" novalidate>
                <div class="field">
                  <label for="rf-email">Adres e-mail</label>
                  <input id="rf-email" name="email" type="email" class="input" value="${escapeHtml(view.regDraft.email)}" required autofocus />
                </div>
                <button type="submit" id="rf1-submit" class="btn btn--silver login-submit">Wyślij 6-cyfrowy kod</button>
                <div class="auth-links-row">
                  <button type="button" class="text-link" id="res-back-login">← Powrót do logowania</button>
                  <button type="button" class="text-link" id="rf-have-code">Mam już kod</button>
                </div>
              </form>`
            : `<form id="res-forgot2-form" class="login-form" novalidate>
                <div class="field">
                  <label for="rf2-email">Adres e-mail</label>
                  <input id="rf2-email" name="email" type="email" class="input" value="${escapeHtml(view.regDraft.email)}" required />
                </div>
                <div class="field">
                  <label for="rf2-code">6-cyfrowy kod</label>
                  <input id="rf2-code" name="code" type="text" inputmode="numeric" maxlength="6" class="input input--code" data-code-input placeholder="000000" required />
                </div>
                <div class="field">
                  <label for="rf2-pass">Nowe hasło (min. 6 znaków)</label>
                  <div class="password-wrap">
                    <input id="rf2-pass" name="newPassword" type="password" class="input" minlength="6" required />
                    <button type="button" class="password-toggle" data-toggle-pass="rf2-pass" aria-label="Pokaż hasło" aria-pressed="false">${eyeIcon()}</button>
                  </div>
                </div>
                <div class="field">
                  <label for="rf2-pass2">Powtórz nowe hasło</label>
                  <div class="password-wrap">
                    <input id="rf2-pass2" name="confirmPassword" type="password" class="input" minlength="6" required />
                    <button type="button" class="password-toggle" data-toggle-pass="rf2-pass2" aria-label="Pokaż hasło" aria-pressed="false">${eyeIcon()}</button>
                  </div>
                </div>
                <button type="submit" id="rf2-submit" class="btn btn--silver login-submit">Zapisz nowe hasło</button>
                <div class="auth-links-row">
                  <button type="button" class="text-link" id="res-back-login">← Powrót do logowania</button>
                </div>
              </form>`
        }
      `;
    }

    container.innerHTML = `
      <div class="login-screen">
        <section class="login-card" ${view.mode === 'register' && view.regStep === 2 ? 'style="max-width:560px;"' : ''} aria-labelledby="res-auth-heading">
          ${cardBody}
          <a class="login-back" href="/">← Wróć na stronę główną osiedla</a>
        </section>
      </div>
    `;

    bindPasswordToggles(container);
    bindCodeSanitizer(container);
    bindHandlers();
  }

  function bindHandlers() {
    container.querySelector('#res-go-register')?.addEventListener('click', () => {
      setMode('register', { regStep: 1 });
    });
    container.querySelector('#res-already-code')?.addEventListener('click', () => {
      setMode('register', { regStep: 1 });
    });
    container.querySelector('#res-go-request')?.addEventListener('click', () => {
      setMode('request');
    });
    container.querySelector('#res-go-request-2')?.addEventListener('click', () => {
      setMode('request');
    });
    container.querySelector('#res-go-forgot')?.addEventListener('click', () => {
      setMode('forgot', { forgotStep: 1 });
    });
    container.querySelector('#res-back-login')?.addEventListener('click', () => {
      setMode('login');
    });
    container.querySelector('#reg-back-step1')?.addEventListener('click', () => {
      setMode('register', { regStep: 1 });
    });
    container.querySelector('#rf-have-code')?.addEventListener('click', () => {
      setMode('forgot', { forgotStep: 2 });
    });

    // Normal Login
    container.querySelector('#res-login-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      const identifier = String(fd.get('identifier') || '').trim();
      const password = String(fd.get('password') || '');
      const btn = container.querySelector('#res-login-submit');
      btn.disabled = true;
      try {
        const res = await residentApi.login(identifier, password);
        if (res.user?.role !== 'mieszkaniec') {
          showInlineAlert(
            'error',
            'To konto ma uprawnienia zarządcy. Skorzystaj z Panelu Zarządcy (/zarzadca).'
          );
          btn.disabled = false;
          return;
        }
        onSuccess(res.user);
      } catch (err) {
        showInlineAlert('error', err.message || 'Nieprawidłowy e-mail/numer lokalu lub hasło.');
      } finally {
        btn.disabled = false;
      }
    });

    // Registration Step 1: Verify code
    container.querySelector('#res-reg-step1-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      const apartmentNumber = String(fd.get('apartmentNumber') || '').trim();
      const email = String(fd.get('email') || '').trim().toLowerCase();
      const code = String(fd.get('code') || '').trim();
      const btn = container.querySelector('#reg-step1-submit');
      btn.disabled = true;
      try {
        const res = await residentApi.verifyResidentCode({ apartmentNumber, email, code });
        view.regDraft.apartmentNumber = res.apartment.number;
        view.regDraft.email = res.email;
        view.regDraft.code = code;
        view.verifiedApartment = res.apartment;
        view.existingAccount = Boolean(res.existingAccount);
        view.existingUser = res.existingUser || null;
        setMode('register', { regStep: 2 });
      } catch (err) {
        showInlineAlert('error', err.message || 'Nie udało się zweryfikować kodu.');
      } finally {
        btn.disabled = false;
      }
    });

    // Registration Step 2 (existing resident account): link apartment with current password
    const linkForm = container.querySelector('#res-reg-link-form');
    linkForm?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(linkForm);
      const password = String(fd.get('password') || '');
      const btn = container.querySelector('#reg-link-submit');
      btn.disabled = true;
      try {
        const res = await residentApi.registerResident({
          apartmentNumber: view.verifiedApartment.number,
          email: view.regDraft.email,
          code: view.regDraft.code,
          password,
        });
        onSuccess(res.user);
      } catch (err) {
        showInlineAlert('error', err.message || 'Nie udało się przypisać lokalu do konta.');
      } finally {
        btn.disabled = false;
      }
    });

    // Registration Step 2: Live preview + complete registration
    const step2Form = container.querySelector('#res-reg-step2-form');
    if (step2Form) {
      const updatePreview = () => {
        const fd = new FormData(step2Form);
        const firstName = String(fd.get('firstName') || '').trim();
        const lastName = String(fd.get('lastName') || '').trim();
        const phone = String(fd.get('phone') || '').trim();
        const settings = {
          showFullName: fd.get('showFullName') === 'on',
          showApartmentNumber: fd.get('showApartmentNumber') === 'on',
          showPhone: fd.get('showPhone') === 'on',
          showEmail: fd.get('showEmail') === 'on',
        };
        const previewEl = container.querySelector('#reg-display-preview');
        if (previewEl) {
          previewEl.textContent = computeDisplayPreview({
            firstName: firstName || 'Imię',
            lastName: lastName || 'Nazwisko',
            apartmentNumber: view.verifiedApartment?.number,
            phone: phone || '600 000 000',
            email: view.regDraft.email,
            settings,
          });
        }
      };

      step2Form.addEventListener('input', updatePreview);
      step2Form.addEventListener('change', updatePreview);
      updatePreview();

      step2Form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(step2Form);
        const firstName = String(fd.get('firstName') || '').trim();
        const lastName = String(fd.get('lastName') || '').trim();
        const phone = String(fd.get('phone') || '').trim();
        const password = String(fd.get('password') || '');
        const passwordConfirm = String(fd.get('passwordConfirm') || '');

        if (password !== passwordConfirm) {
          showInlineAlert('error', 'Hasła nie są identyczne.');
          return;
        }

        const displaySettings = {
          showFullName: fd.get('showFullName') === 'on',
          showApartmentNumber: fd.get('showApartmentNumber') === 'on',
          showPhone: fd.get('showPhone') === 'on',
          showEmail: fd.get('showEmail') === 'on',
        };

        const btn = container.querySelector('#reg-step2-submit');
        btn.disabled = true;
        try {
          const res = await residentApi.registerResident({
            apartmentNumber: view.verifiedApartment.number,
            email: view.regDraft.email,
            code: view.regDraft.code,
            password,
            firstName,
            lastName,
            phone,
            displaySettings,
          });
          onSuccess(res.user);
        } catch (err) {
          showInlineAlert('error', err.message || 'Nie udało się aktywować konta.');
        } finally {
          btn.disabled = false;
        }
      });
    }

    // Request access
    container.querySelector('#res-request-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      const btn = container.querySelector('#req-submit');
      btn.disabled = true;
      try {
        const res = await residentApi.requestAccess({
          apartmentNumber: fd.get('apartmentNumber'),
          firstName: fd.get('firstName'),
          lastName: fd.get('lastName'),
          email: fd.get('email'),
          phone: fd.get('phone'),
        });
        setMode('login', {
          banner: { type: 'positive', text: res.message },
        });
      } catch (err) {
        showInlineAlert('error', err.message || 'Nie udało się wysłać prośby.');
      } finally {
        btn.disabled = false;
      }
    });

    // Forgot password
    container.querySelector('#res-forgot1-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = String(new FormData(e.currentTarget).get('email') || '').trim().toLowerCase();
      const btn = container.querySelector('#rf1-submit');
      btn.disabled = true;
      try {
        const res = await residentApi.forgotPassword(email);
        view.regDraft.email = email;
        onMailSent?.();
        setMode('forgot', {
          forgotStep: 2,
          banner: { type: 'info', text: res.message },
        });
      } catch (err) {
        showInlineAlert('error', err.message);
      } finally {
        btn.disabled = false;
      }
    });

    container.querySelector('#res-forgot2-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      const email = String(fd.get('email') || '').trim().toLowerCase();
      const code = String(fd.get('code') || '').trim();
      const newPassword = String(fd.get('newPassword') || '');
      const confirmPassword = String(fd.get('confirmPassword') || '');
      if (newPassword !== confirmPassword) {
        showInlineAlert('error', 'Nowe hasła nie są identyczne.');
        return;
      }
      const btn = container.querySelector('#rf2-submit');
      btn.disabled = true;
      try {
        const res = await residentApi.resetPassword({ email, code, newPassword });
        view.regDraft.email = email;
        setMode('login', {
          banner: { type: 'positive', text: res.message },
        });
      } catch (err) {
        showInlineAlert('error', err.message);
      } finally {
        btn.disabled = false;
      }
    });
  }

  draw();
}
