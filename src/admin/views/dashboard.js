import {
  computeStandardFees,
  escapeHtml,
  formatArea,
  formatDateTime,
  formatPLN,
} from '../calc.js';

export function renderDashboard(container, ctx) {
  const { state, navigate, actions } = ctx;
  const { ticketsCounts, users, rates, settlements, notifications, unreadCount, apartmentsCounts } = state;

  const rate2025 = rates.find((r) => r.year === 2025);
  const rate2026 = rates.find((r) => r.year === 2026);
  const activeRate = rate2026 || rate2025 || rates[rates.length - 1] || null;

  const ratesHeadline =
    rate2025 && rate2026
      ? `${rate2025.heatingRatePerSqm.toFixed(2).replace('.', ',')} → ${rate2026.heatingRatePerSqm.toFixed(2).replace('.', ',')} zł/m²`
      : activeRate
        ? `${activeRate.heatingRatePerSqm.toFixed(2).replace('.', ',')} zł/m²`
        : 'Brak';

  const latestSettlement = settlements[0] || null;
  const recentNotifs = notifications.slice(0, 6);

  const fee64 = activeRate ? computeStandardFees(64.7, activeRate) : null;
  const fee78 = activeRate ? computeStandardFees(78.5, activeRate) : null;

  container.innerHTML = `
    <div class="page-head">
      <div>
        <p class="page-head__eyebrow">Przegląd operacyjny</p>
        <h1 class="page-head__title"><span class="silver-text">Pulpit zarządcy</span></h1>
        <p class="page-head__sub">Najważniejsze liczby spółdzielni, aktywne stawki opłat oraz ostatnie powiadomienia.</p>
      </div>
      <div class="page-head__actions">
        <button type="button" class="btn btn--ghost" data-dash-simulate>
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M10 4v12M4 10h12" stroke-linecap="round"/></svg>
          <span>Symuluj zgłoszenie</span>
        </button>
        <button type="button" class="btn btn--silver" data-go="rozliczenia">
          <span>Nowe rozliczenie roczne →</span>
        </button>
      </div>
    </div>

    <section class="kpi-grid" aria-label="Podsumowanie stanu">
      <button type="button" class="kpi-card kpi-card--clickable" data-go="zgloszenia">
        <span class="kpi-card__label">Nowe zgłoszenia</span>
        <span class="kpi-card__value">${ticketsCounts.nowe}</span>
        <span class="kpi-card__hint">Łącznie ${ticketsCounts.total} (w trakcie: ${ticketsCounts.w_trakcie})</span>
      </button>

      <button type="button" class="kpi-card kpi-card--clickable" data-go="rozliczenia">
        <span class="kpi-card__label">Ogrzewanie 2025 → 2026</span>
        <span class="kpi-card__value">${escapeHtml(ratesHeadline)}</span>
        <span class="kpi-card__hint">Aktywnych roczników stawek: ${rates.length}</span>
      </button>

      <button type="button" class="kpi-card kpi-card--clickable" data-go="rozliczenia">
        <span class="kpi-card__label">Zapisane rozliczenia</span>
        <span class="kpi-card__value">${settlements.length}</span>
        <span class="kpi-card__hint">${
          latestSettlement
            ? `Ostatnie: ${escapeHtml(latestSettlement.title)}`
            : 'Wgraj Excel, CSV, PDF lub skan'
        }</span>
      </button>

      <button type="button" class="kpi-card kpi-card--clickable" data-go="mieszkania">
        <span class="kpi-card__label">Profile 72 mieszkań</span>
        <span class="kpi-card__value">${apartmentsCounts?.claimed ?? 0} <span style="font-size:1rem;color:var(--text-muted);">/ ${apartmentsCounts?.total ?? 72}</span></span>
        <span class="kpi-card__hint">Aktywne konta · prośby: ${apartmentsCounts?.pendingRequests ?? 0}</span>
      </button>
    </section>

    <div class="split-2">
      <section class="card" aria-labelledby="dash-notifs-title">
        <div class="card__header">
          <div>
            <h2 id="dash-notifs-title" class="card__title">Ostatnie powiadomienia</h2>
            <p class="card__sub">Nieprzeczytane: <strong class="num">${unreadCount}</strong></p>
          </div>
          ${
            unreadCount > 0
              ? `<button type="button" class="btn btn--ghost btn--xs" data-dash-read-all>Oznacz wszystkie jako przeczytane</button>`
              : ''
          }
        </div>

        ${
          recentNotifs.length === 0
            ? `<div class="empty-state">Brak powiadomień.</div>`
            : `<ul class="notif-popover__list" style="max-height:none;border:1px solid var(--border);border-radius:var(--radius-sm);">
                ${recentNotifs
                  .map(
                    (n) => `
                  <li class="notif-item ${n.read ? '' : 'is-unread'}">
                    <span class="notif-dot" aria-hidden="true"></span>
                    <div class="notif-item__body">
                      <p class="notif-item__title">
                        ${escapeHtml(n.title)}
                        ${n.isDemo ? `<span class="badge badge--demo" style="margin-left:6px;">Przykładowe</span>` : ''}
                      </p>
                      <p class="notif-item__msg">${escapeHtml(n.message)}</p>
                      <div class="notif-item__meta">
                        <span class="num">${formatDateTime(n.createdAt)}</span>
                        <div class="action-group">
                          ${
                            n.ticketId
                              ? `<button type="button" class="btn btn--ghost btn--xs" data-go="zgloszenia">Otwórz zgłoszenia</button>`
                              : ''
                          }
                          ${
                            !n.read
                              ? `<button type="button" class="btn btn--ghost btn--xs" data-dash-read="${escapeHtml(n.id)}">Przeczytane</button>`
                              : ''
                          }
                        </div>
                      </div>
                    </div>
                  </li>`
                  )
                  .join('')}
              </ul>`
        }
      </section>

      <section class="card" aria-labelledby="dash-rates-title">
        <div class="card__header">
          <div>
            <h2 id="dash-rates-title" class="card__title">Stałe opłaty bazowe (${activeRate ? activeRate.year : '—'})</h2>
            <p class="card__sub">Szybki podgląd standardowych metraży osiedla według zapisanych stawek.</p>
          </div>
          <button type="button" class="btn btn--ghost btn--xs" data-go="rozliczenia">Edytuj stawki</button>
        </div>

        ${
          fee64 && fee78
            ? `<div class="calc-compare">
                ${[fee64, fee78]
                  .map(
                    (f) => `
                  <div class="calc-box">
                    <div class="calc-box__head">
                      <span class="calc-box__area num">${formatArea(f.area)}</span>
                      <span class="badge">Rok ${activeRate.year}</span>
                    </div>
                    <div class="calc-rows">
                      <div class="calc-row"><span>Eksploatacyjny</span><strong>${formatPLN(f.monthly.exploitation)}/m</strong></div>
                      <div class="calc-row"><span>Remontowy</span><strong>${formatPLN(f.monthly.renovation)}/m</strong></div>
                      <div class="calc-row"><span>Ogrzewanie</span><strong>${formatPLN(f.monthly.heatingAdvance)}/m</strong></div>
                    </div>
                    <div class="calc-total">
                      <span class="calc-total__label">Łącznie</span>
                      <div class="calc-total__val">
                        <strong>${formatPLN(f.monthly.total)} / mies.</strong>
                        <span>${formatPLN(f.annual.totalAdvances)} / rok</span>
                      </div>
                    </div>
                  </div>`
                  )
                  .join('')}
              </div>`
            : `<div class="empty-state">Brak zdefiniowanych stawek rocznych.</div>`
        }

        <div class="action-row" style="margin-top:16px;padding-top:14px;border-top:1px solid var(--border);">
          <span style="font-size:0.8rem;color:var(--text-dim);">Szybkie przejścia</span>
          <div class="action-group">
            <button type="button" class="btn btn--ghost btn--sm" data-go="rozliczenia">Rozliczenia</button>
            <button type="button" class="btn btn--ghost btn--sm" data-go="zgloszenia">Zgłoszenia</button>
            <button type="button" class="btn btn--ghost btn--sm" data-go="konta">Konta</button>
          </div>
        </div>
      </section>
    </div>
  `;

  container.querySelectorAll('[data-go]').forEach((el) => {
    el.addEventListener('click', () => navigate(el.dataset.go));
  });

  const simBtn = container.querySelector('[data-dash-simulate]');
  if (simBtn) {
    simBtn.addEventListener('click', async () => {
      simBtn.disabled = true;
      try {
        await actions.simulateTicket();
      } finally {
        simBtn.disabled = false;
      }
    });
  }

  const readAllBtn = container.querySelector('[data-dash-read-all]');
  if (readAllBtn) {
    readAllBtn.addEventListener('click', () => actions.markAllNotificationsRead());
  }

  container.querySelectorAll('[data-dash-read]').forEach((btn) => {
    btn.addEventListener('click', () => actions.markNotificationRead(btn.dataset.dashRead));
  });
}
