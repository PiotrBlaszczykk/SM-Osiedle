import { api } from '../api.js';
import { escapeHtml, formatDateTime } from '../calc.js';

const INV_STATUS_META = {
  pending: { label: 'Oczekuje', cls: 'badge--info' },
  accepted: { label: 'Zaakceptowane', cls: 'badge--positive' },
  cancelled: { label: 'Anulowane', cls: '' },
  expired: { label: 'Wygasłe', cls: 'badge--warn' },
};

export function renderUsers(container, ctx) {
  const { state, showToast, refreshData, devOutbox } = ctx;
  const { users, invitations = [], user: currentUser } = state;

  const pendingCount = invitations.filter((i) => i.status === 'pending').length;

  container.innerHTML = `
    <div class="page-head">
      <div>
        <p class="page-head__eyebrow">Dostęp i uprawnienia</p>
        <h1 class="page-head__title"><span class="silver-text">Konta zarządców i zaproszenia</span></h1>
        <p class="page-head__sub">Zapraszaj nowych zarządców jednorazowym 6-cyfrowym kodem na e-mail, monitoruj status weryfikacji adresów i zarządzaj aktywnymi kontami.</p>
      </div>
    </div>

    <div class="stack-lg">
      <!-- 1. Lista kont + Zaproś nowego zarządcę -->
      <div class="split-2" style="align-items:start;">
        <section class="card" aria-labelledby="users-list-title">
          <div class="card__header">
            <div>
              <h2 id="users-list-title" class="card__title">Aktywne konta (${users.length})</h2>
              <p class="card__sub">Usunięcie konta natychmiast unieważnia jego aktywną sesję.</p>
            </div>
          </div>

          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Użytkownik</th>
                  <th>E-mail i status</th>
                  <th>Rola</th>
                  <th class="col-num">Akcja</th>
                </tr>
              </thead>
              <tbody>
                ${users
                  .map((u) => {
                    const isSelf = currentUser && u.id === currentUser.id;
                    const hasEmail = Boolean(u.email);
                    const verifiedBadge = hasEmail
                      ? u.emailVerified
                        ? `<span class="badge badge--positive">Zweryfikowany</span>`
                        : `<span class="badge badge--warn">Oczekuje na potwierdzenie</span>`
                      : `<span class="badge">Brak e-maila</span>`;

                    return `
                    <tr>
                      <td>
                        <strong style="color:#ffffff;">${escapeHtml(u.fullName)}</strong>
                        ${isSelf ? `<span class="badge badge--info" style="margin-left:6px;">Twoje konto</span>` : ''}
                        <div style="font-size:0.78rem;color:var(--text-dim);">@${escapeHtml(u.username)}</div>
                      </td>
                      <td>
                        <div style="font-size:0.84rem;color:${hasEmail ? '#e6ebf2' : 'var(--text-dim)'};margin-bottom:4px;">
                          ${hasEmail ? escapeHtml(u.email) : '—'}
                        </div>
                        ${verifiedBadge}
                      </td>
                      <td>
                        <span class="badge ${u.role === 'admin' ? 'badge--warn' : ''}">
                          ${u.role === 'admin' ? 'Administrator' : 'Zarządca'}
                        </span>
                      </td>
                      <td class="col-num">
                        <button
                          type="button"
                          class="btn btn--danger btn--xs"
                          data-delete-user="${escapeHtml(u.id)}"
                          data-delete-name="${escapeHtml(u.username)}"
                          ${isSelf ? 'disabled title="Nie możesz usunąć aktualnie zalogowanego konta"' : ''}
                        >
                          Usuń
                        </button>
                      </td>
                    </tr>`;
                  })
                  .join('')}
              </tbody>
            </table>
          </div>
        </section>

        <!-- Główny formularz: Zaproś nowego zarządcę -->
        <section class="card" aria-labelledby="invite-user-title">
          <div class="card__header">
            <div>
              <h2 id="invite-user-title" class="card__title">Zaproś nowego zarządcę (kod na e-mail)</h2>
              <p class="card__sub">System wyśle jednorazowy 6-cyfrowy kod ważny 48 godzin. Zaproszona osoba samodzielnie ustawi własne hasło.</p>
            </div>
          </div>

          <div id="invite-form-error" class="alert alert--error" role="alert" style="margin-bottom:14px;" hidden></div>

          <form id="invite-user-form" class="stack-lg" style="gap:14px;">
            <div class="field">
              <label for="inv-new-fullname">Imię i nazwisko</label>
              <input id="inv-new-fullname" name="fullName" type="text" class="input" placeholder="np. Jan Nowak" required />
            </div>

            <div class="field">
              <label for="inv-new-email">Adres e-mail</label>
              <input id="inv-new-email" name="email" type="email" class="input" placeholder="np. jan.nowak@sm-lasowice.pl" required />
            </div>

            <div class="field">
              <label for="inv-new-role">Rola w panelu</label>
              <select id="inv-new-role" name="role" class="select">
                <option value="zarzadca">Zarządca</option>
                <option value="admin">Administrator</option>
              </select>
            </div>

            <div class="action-group">
              <button type="submit" id="invite-user-submit" class="btn btn--silver">
                Wyślij zaproszenie z kodem
              </button>
              ${
                devOutbox?.isEnabled()
                  ? `<button type="button" class="btn btn--ghost btn--sm" id="users-open-outbox-btn">Otwórz skrzynkę DEV</button>`
                  : ''
              }
            </div>
          </form>
        </section>
      </div>

      <!-- 2. Sekcja Zaproszenia -->
      <section class="card" aria-labelledby="invitations-list-title">
        <div class="card__header">
          <div>
            <h2 id="invitations-list-title" class="card__title">Zaproszenia (${invitations.length})</h2>
            <p class="card__sub">Oczekujące zaproszenia: <strong class="num">${pendingCount}</strong>. Możesz wysłać nowy kod lub anulować niewykorzystane zaproszenie.</p>
          </div>
        </div>

        ${
          invitations.length === 0
            ? `<div class="empty-state">Brak wysłanych zaproszeń. Skorzystaj z formularza powyżej, aby zaprosić nowego zarządcę.</div>`
            : `<div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Zaproszona osoba</th>
                      <th>Rola</th>
                      <th>Status</th>
                      <th class="col-num">Wygasa</th>
                      <th class="col-num">Akcje</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${invitations
                      .map((inv) => {
                        const meta = INV_STATUS_META[inv.status] || { label: inv.status, cls: '' };
                        const canResend = inv.status === 'pending' || inv.status === 'expired';
                        const canCancel = inv.status === 'pending';

                        return `
                        <tr>
                          <td>
                            <strong style="color:#ffffff;">${escapeHtml(inv.fullName)}</strong>
                            <div style="font-size:0.8rem;color:var(--text-muted);">${escapeHtml(inv.email)}</div>
                          </td>
                          <td>
                            <span class="badge ${inv.role === 'admin' ? 'badge--warn' : ''}">
                              ${inv.role === 'admin' ? 'Administrator' : 'Zarządca'}
                            </span>
                          </td>
                          <td><span class="badge ${meta.cls}">${meta.label}</span></td>
                          <td class="col-num" style="color:var(--text-dim);font-size:0.8rem;">
                            ${inv.acceptedAt ? `Aktywne od ${formatDateTime(inv.acceptedAt)}` : formatDateTime(inv.expiresAt)}
                          </td>
                          <td class="col-num">
                            <div class="action-group" style="justify-content:flex-end;">
                              ${
                                canResend
                                  ? `<button type="button" class="btn btn--ghost btn--xs" data-resend-inv="${escapeHtml(inv.id)}">Wyślij kod ponownie</button>`
                                  : ''
                              }
                              ${
                                canCancel
                                  ? `<button type="button" class="btn btn--danger btn--xs" data-cancel-inv="${escapeHtml(inv.id)}">Anuluj</button>`
                                  : ''
                              }
                              ${!canResend && !canCancel ? `<span style="color:var(--text-dim);font-size:0.78rem;">—</span>` : ''}
                            </div>
                          </td>
                        </tr>`;
                      })
                      .join('')}
                  </tbody>
                </table>
              </div>`
        }
      </section>

      <!-- 3. Bezpośrednie utworzenie konta (z hasłem) -->
      <section class="card" aria-labelledby="create-user-title">
        <div class="card__header">
          <div>
            <h2 id="create-user-title" class="card__title">Bezpośrednie utworzenie konta (z hasłem)</h2>
            <p class="card__sub">Alternatywna ścieżka administracyjna: utwórz konto od razu z hasłem początkowym i opcjonalnym wymogiem potwierdzenia e-maila kodem.</p>
          </div>
        </div>

        <div id="user-form-error" class="alert alert--error" role="alert" style="margin-bottom:14px;" hidden></div>

        <form id="create-user-form" class="stack-lg" style="gap:14px;">
          <div class="rates-form-grid">
            <div class="field">
              <label for="u-fullname">Imię i nazwisko</label>
              <input id="u-fullname" name="fullName" type="text" class="input" placeholder="np. Anna Kowalska" required />
            </div>

            <div class="field">
              <label for="u-username">Login</label>
              <input id="u-username" name="username" type="text" class="input" placeholder="np. a.kowalska" autocomplete="off" required />
            </div>

            <div class="field">
              <label for="u-email">Adres e-mail <span style="color:var(--text-dim);font-weight:400;">(opcjonalnie)</span></label>
              <input id="u-email" name="email" type="email" class="input" placeholder="np. anna@sm-lasowice.pl" autocomplete="off" />
            </div>
          </div>

          <div class="split-2" style="gap:12px;">
            <div class="field">
              <label for="u-role">Rola</label>
              <select id="u-role" name="role" class="select">
                <option value="zarzadca">Zarządca</option>
                <option value="admin">Administrator</option>
              </select>
            </div>

            <div class="field">
              <label for="u-password">Hasło początkowe (min. 6 znaków)</label>
              <div class="password-wrap">
                <input id="u-password" name="password" type="password" class="input" placeholder="Minimum 6 znaków" autocomplete="new-password" minlength="6" required />
                <button type="button" class="password-toggle" id="u-toggle-pass" aria-label="Pokaż hasło" aria-pressed="false">
                  <svg viewBox="0 0 20 20" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
                    <path d="M2.5 10s3-5.5 7.5-5.5S17.5 10 17.5 10s-3 5.5-7.5 5.5S2.5 10 2.5 10Z" />
                    <circle cx="10" cy="10" r="2.3" />
                  </svg>
                </button>
              </div>
            </div>
          </div>

          <label class="checkbox-row">
            <input type="checkbox" id="u-require-verify" name="requireEmailVerification" checked />
            <span>Wymagaj potwierdzenia e-maila kodem przed pierwszym logowaniem (jeśli podano adres e-mail)</span>
          </label>

          <div>
            <button type="submit" id="create-user-submit" class="btn btn--ghost">Utwórz konto bezpośrednio</button>
          </div>
        </form>
      </section>
    </div>
  `;

  // Open DEV outbox shortcut
  container.querySelector('#users-open-outbox-btn')?.addEventListener('click', () => {
    devOutbox?.open();
  });

  // Invite form submit
  const inviteForm = container.querySelector('#invite-user-form');
  const inviteErr = container.querySelector('#invite-form-error');
  inviteForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    inviteErr.hidden = true;
    const btn = container.querySelector('#invite-user-submit');
    const fd = new FormData(inviteForm);
    btn.disabled = true;

    try {
      const { invitation } = await api.createInvitation({
        fullName: String(fd.get('fullName') || '').trim(),
        email: String(fd.get('email') || '').trim(),
        role: String(fd.get('role') || 'zarzadca'),
      });
      await Promise.all([refreshData({ invitations: true }), devOutbox?.refresh()]);
      showToast({
        title: 'Wysłano zaproszenie z 6-cyfrowym kodem',
        message: `Kod zaproszenia dla ${invitation.email} jest ważny przez 48 godzin.`,
        variant: 'positive',
        actionLabel: devOutbox?.isEnabled() ? 'Pokaż kod w skrzynce DEV' : '',
        onAction: devOutbox?.isEnabled() ? () => devOutbox.open() : null,
      });
    } catch (err) {
      inviteErr.hidden = false;
      inviteErr.textContent = err.message || 'Nie udało się wysłać zaproszenia.';
      btn.disabled = false;
    }
  });

  // Invitation row actions
  container.querySelectorAll('[data-resend-inv]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.resendInv;
      btn.disabled = true;
      try {
        const { invitation } = await api.resendInvitation(id);
        await Promise.all([refreshData({ invitations: true }), devOutbox?.refresh()]);
        showToast({
          title: 'Wysłano nowy kod zaproszenia',
          message: `Nowy 6-cyfrowy kod dla ${invitation.email} jest ważny 48 h.`,
          variant: 'positive',
          actionLabel: devOutbox?.isEnabled() ? 'Otwórz skrzynkę DEV' : '',
          onAction: devOutbox?.isEnabled() ? () => devOutbox.open() : null,
        });
      } catch (err) {
        showToast({ title: 'Błąd ponownej wysyłki', message: err.message, variant: 'negative' });
        btn.disabled = false;
      }
    });
  });

  container.querySelectorAll('[data-cancel-inv]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.cancelInv;
      btn.disabled = true;
      try {
        await api.cancelInvitation(id);
        await refreshData({ invitations: true });
        showToast({
          title: 'Anulowano zaproszenie',
          message: 'Dotychczasowy kod zaproszenia przestał działać.',
          variant: 'info',
        });
      } catch (err) {
        showToast({ title: 'Nie udało się anulować', message: err.message, variant: 'negative' });
        btn.disabled = false;
      }
    });
  });

  // Direct create account form
  const passInput = container.querySelector('#u-password');
  const toggleBtn = container.querySelector('#u-toggle-pass');
  toggleBtn?.addEventListener('click', () => {
    const showing = passInput.type === 'text';
    passInput.type = showing ? 'password' : 'text';
    toggleBtn.setAttribute('aria-pressed', String(!showing));
  });

  const form = container.querySelector('#create-user-form');
  const errorBox = container.querySelector('#user-form-error');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    errorBox.hidden = true;
    const submitBtn = container.querySelector('#create-user-submit');
    const fd = new FormData(form);
    const email = String(fd.get('email') || '').trim();
    const requireEmailVerification = Boolean(container.querySelector('#u-require-verify')?.checked);
    submitBtn.disabled = true;

    try {
      const { user, verificationSent } = await api.createUser({
        fullName: String(fd.get('fullName') || '').trim(),
        username: String(fd.get('username') || '').trim(),
        ...(email ? { email, requireEmailVerification } : {}),
        role: String(fd.get('role') || 'zarzadca'),
        password: String(fd.get('password') || ''),
      });
      await Promise.all([refreshData({ users: true }), devOutbox?.refresh()]);
      showToast({
        title: 'Utworzono nowe konto',
        message: verificationSent
          ? `Dodano konto @${user.username} i wysłano 6-cyfrowy kod weryfikacyjny na ${user.email}.`
          : `Dodano konto @${user.username} (${user.fullName}).`,
        variant: 'positive',
        actionLabel: verificationSent && devOutbox?.isEnabled() ? 'Pokaż kod w skrzynce DEV' : '',
        onAction: verificationSent && devOutbox?.isEnabled() ? () => devOutbox.open() : null,
      });
    } catch (err) {
      errorBox.hidden = false;
      errorBox.textContent = err.message || 'Nie udało się utworzyć konta.';
      submitBtn.disabled = false;
    }
  });

  // Delete user
  container.querySelectorAll('[data-delete-user]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.deleteUser;
      const username = btn.dataset.deleteName;
      btn.disabled = true;
      try {
        await api.deleteUser(id);
        await refreshData({ users: true });
        showToast({
          title: 'Usunięto konto',
          message: `Konto @${username} zostało usunięte.`,
          variant: 'info',
        });
      } catch (err) {
        showToast({ title: 'Nie można usunąć konta', message: err.message, variant: 'negative' });
        btn.disabled = false;
      }
    });
  });
}
