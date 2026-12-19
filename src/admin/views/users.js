import { api } from '../api.js';
import { escapeHtml, formatDateTime } from '../calc.js';

export function renderUsers(container, ctx) {
  const { state, showToast, refreshData } = ctx;
  const { users, user: currentUser } = state;

  container.innerHTML = `
    <div class="page-head">
      <div>
        <p class="page-head__eyebrow">Dostęp i uprawnienia</p>
        <h1 class="page-head__title"><span class="silver-text">Konta zarządców</span></h1>
        <p class="page-head__sub">Twórz nowe konta dla zarządu lub administracji spółdzielni i zarządzaj dostępem do panelu.</p>
      </div>
    </div>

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
                <th>Rola</th>
                <th class="col-num">Utworzono</th>
                <th class="col-num">Akcja</th>
              </tr>
            </thead>
            <tbody>
              ${users
                .map((u) => {
                  const isSelf = currentUser && u.id === currentUser.id;
                  return `
                  <tr>
                    <td>
                      <strong style="color:#ffffff;">${escapeHtml(u.fullName)}</strong>
                      ${isSelf ? `<span class="badge badge--info" style="margin-left:6px;">Twoje konto</span>` : ''}
                      <div style="font-size:0.78rem;color:var(--text-dim);">@${escapeHtml(u.username)}</div>
                    </td>
                    <td>
                      <span class="badge ${u.role === 'admin' ? 'badge--warn' : ''}">
                        ${u.role === 'admin' ? 'Administrator' : 'Zarządca'}
                      </span>
                    </td>
                    <td class="col-num" style="color:var(--text-dim);font-size:0.8rem;">${formatDateTime(u.createdAt)}</td>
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

      <section class="card" aria-labelledby="create-user-title">
        <div class="card__header">
          <div>
            <h2 id="create-user-title" class="card__title">Dodaj nowe konto</h2>
            <p class="card__sub">Hasło jest szyfrowane po stronie serwera (minimum 6 znaków).</p>
          </div>
        </div>

        <div id="user-form-error" class="alert alert--error" role="alert" style="margin-bottom:14px;" hidden></div>

        <form id="create-user-form" class="stack-lg" style="gap:14px;">
          <div class="field">
            <label for="u-fullname">Imię i nazwisko</label>
            <input id="u-fullname" name="fullName" type="text" class="input" placeholder="np. Jan Kowalski" required />
          </div>

          <div class="split-2" style="gap:12px;">
            <div class="field">
              <label for="u-username">Login</label>
              <input id="u-username" name="username" type="text" class="input" placeholder="np. j.kowalski" autocomplete="off" required />
            </div>

            <div class="field">
              <label for="u-role">Rola</label>
              <select id="u-role" name="role" class="select">
                <option value="zarzadca">Zarządca</option>
                <option value="admin">Administrator</option>
              </select>
            </div>
          </div>

          <div class="field">
            <label for="u-password">Hasło początkowe</label>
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

          <div>
            <button type="submit" id="create-user-submit" class="btn btn--silver">Utwórz konto zarządcy</button>
          </div>
        </form>
      </section>
    </div>
  `;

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
    submitBtn.disabled = true;

    try {
      const { user } = await api.createUser({
        fullName: String(fd.get('fullName') || '').trim(),
        username: String(fd.get('username') || '').trim(),
        role: String(fd.get('role') || 'zarzadca'),
        password: String(fd.get('password') || ''),
      });
      await refreshData({ users: true });
      showToast({
        title: 'Utworzono nowe konto',
        message: `Dodano konto @${user.username} (${user.fullName}).`,
        variant: 'positive',
      });
    } catch (err) {
      errorBox.hidden = false;
      errorBox.textContent = err.message || 'Nie udało się utworzyć konta.';
      submitBtn.disabled = false;
    }
  });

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
