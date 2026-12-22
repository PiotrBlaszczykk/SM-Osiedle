import { api } from '../api.js';
import { escapeHtml, formatDateTime } from '../calc.js';

const STATUS_META = {
  nowe: { label: 'Nowe', badgeClass: 'badge--info' },
  w_trakcie: { label: 'W trakcie', badgeClass: 'badge--warn' },
  zakonczone: { label: 'Zakończone', badgeClass: 'badge--positive' },
};

const PRIORITY_LABELS = {
  wysoki: { label: 'Pilne', cls: 'badge--negative' },
  sredni: { label: 'Średni', cls: 'badge--warn' },
  normalny: { label: 'Normalny', cls: '' },
};

export function renderTickets(container, ctx) {
  const { state, actions, showToast, refreshData } = ctx;
  const activeFilter = state.ticketFilter || 'all';
  const counts = state.ticketsCounts || { total: 0, nowe: 0, w_trakcie: 0, zakonczone: 0 };

  const visibleTickets =
    activeFilter === 'all'
      ? state.tickets
      : state.tickets.filter((t) => t.status === activeFilter);

  const tabs = [
    { key: 'all', label: 'Wszystkie', count: counts.total },
    { key: 'nowe', label: 'Nowe', count: counts.nowe },
    { key: 'w_trakcie', label: 'W trakcie', count: counts.w_trakcie },
    { key: 'zakonczone', label: 'Zakończone', count: counts.zakonczone },
  ];

  container.innerHTML = `
    <div class="page-head">
      <div>
        <p class="page-head__eyebrow">Obsługa mieszkańców</p>
        <h1 class="page-head__title"><span class="silver-text">Zgłoszenia mieszkańców</span></h1>
        <p class="page-head__sub">Przeglądaj usterki i zapytania, zmieniaj status realizacji oraz dodawaj notatki zarządcy.</p>
      </div>
      <div class="page-head__actions">
        <button type="button" id="simulate-ticket-btn" class="btn btn--silver">
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
            <path d="M10 3.5a5 5 0 0 1 5 5v2.8l1.4 2.2H3.6L5 11.3V8.5a5 5 0 0 1 5-5Z" />
            <path d="M8.2 15.5a2 2 0 0 0 3.6 0" />
          </svg>
          <span>Symuluj nowe zgłoszenie mieszkańca</span>
        </button>
      </div>
    </div>

    <div class="alert alert--info" style="margin-bottom:18px;">
      <span>Tutaj trafiają prawdziwe zgłoszenia wysłane przez zalogowanych mieszkańców z Panelu Mieszkańca. Przycisk <strong>„Symuluj nowe zgłoszenie mieszkańca”</strong> służy dodatkowo do szybkiego testu alertów na żywo.</span>
    </div>

    <div class="filter-tabs" role="tablist" aria-label="Filtruj zgłoszenia według statusu">
      ${tabs
        .map(
          (tab) => `
        <button
          type="button"
          class="filter-tab ${activeFilter === tab.key ? 'is-active' : ''}"
          data-ticket-filter="${tab.key}"
        >
          <span>${tab.label}</span>
          <span class="sidenav__pill" style="margin-left:0;">${tab.count}</span>
        </button>`
        )
        .join('')}
    </div>

    ${
      visibleTickets.length === 0
        ? `<div class="card"><div class="empty-state">Brak zgłoszeń w wybranej kategorii.</div></div>`
        : `<div class="ticket-list">
            ${visibleTickets
              .map((t) => {
                const st = STATUS_META[t.status] || { label: t.status, badgeClass: '' };
                const pr = PRIORITY_LABELS[t.priority] || { label: t.priority || 'Normalny', cls: '' };

                return `
                <article class="ticket-card" data-ticket-id="${escapeHtml(t.id)}">
                  <div>
                    <div class="ticket-card__badges">
                      <span class="badge ${st.badgeClass}">${st.label}</span>
                      <span class="badge ${pr.cls}">Priorytet: ${pr.label}</span>
                      ${t.category ? `<span class="badge">${escapeHtml(t.category)}</span>` : ''}
                      ${t.isDemo ? `<span class="badge badge--demo">Przykładowe</span>` : t.createdByUserId ? `<span class="badge badge--positive">Od mieszkańca${t.apartmentNumber ? ` · ${escapeHtml(t.apartmentNumber)}` : ''}</span>` : ''}
                    </div>
                    <h2 class="ticket-card__title">${escapeHtml(t.title)}</h2>
                    <p class="ticket-card__loc">${escapeHtml(t.location || 'Osiedle Lasowice Wielkie')}</p>
                    <p class="ticket-card__desc">${escapeHtml(t.description || '')}</p>
                    <div class="ticket-card__meta">
                      <span>Zgłaszający: <strong>${escapeHtml(t.reporterName || 'Mieszkaniec')}</strong> (${escapeHtml(t.reporterContact || '—')})</span>
                      <span class="num">Dodano: ${formatDateTime(t.createdAt)}</span>
                    </div>
                  </div>

                  <form class="ticket-card__controls" data-ticket-form="${escapeHtml(t.id)}">
                    <div class="field">
                      <label for="status-${escapeHtml(t.id)}">Status realizacji</label>
                      <select id="status-${escapeHtml(t.id)}" name="status" class="select">
                        <option value="nowe" ${t.status === 'nowe' ? 'selected' : ''}>Nowe</option>
                        <option value="w_trakcie" ${t.status === 'w_trakcie' ? 'selected' : ''}>W trakcie</option>
                        <option value="zakonczone" ${t.status === 'zakonczone' ? 'selected' : ''}>Zakończone</option>
                      </select>
                    </div>

                    <div class="field">
                      <label for="note-${escapeHtml(t.id)}">Notatka zarządcy</label>
                      <textarea
                        id="note-${escapeHtml(t.id)}"
                        name="managerNote"
                        class="textarea"
                        placeholder="Dodaj informację o podjętych krokach, terminie serwisu…"
                      >${escapeHtml(t.managerNote || '')}</textarea>
                    </div>

                    <div class="action-row" style="flex-wrap:wrap;gap:8px;">
                      <span style="font-size:0.74rem;color:var(--text-dim);">Zmiana: <span class="num">${formatDateTime(t.updatedAt)}</span></span>
                      <div class="action-group">
                        ${
                          t.createdByUserId
                            ? `<button type="button" class="btn btn--ghost btn--sm" data-ticket-dm-user="${escapeHtml(t.createdByUserId)}" data-ticket-dm-id="${escapeHtml(t.id)}" data-ticket-dm-title="${escapeHtml(t.title)}">Napisz prywatnie</button>`
                            : ''
                        }
                        <button type="submit" class="btn btn--silver btn--sm">Zapisz zmiany</button>
                      </div>
                    </div>
                  </form>
                </article>`;
              })
              .join('')}
          </div>`
    }
  `;

  container.querySelectorAll('[data-ticket-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.ticketFilter = btn.dataset.ticketFilter;
      ctx.renderView();
    });
  });

  container.querySelectorAll('[data-ticket-dm-user]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedThreadUserId = btn.dataset.ticketDmUser;
      state.activeThreadUserId = null;
      state.dmDraftSubject = `Re: ${btn.dataset.ticketDmTitle || 'Zgłoszenie'}`;
      state.dmDraftTicketId = btn.dataset.ticketDmId || null;
      ctx.navigate('wiadomosci');
    });
  });

  const simBtn = container.querySelector('#simulate-ticket-btn');
  simBtn?.addEventListener('click', async () => {
    simBtn.disabled = true;
    try {
      await actions.simulateTicket();
    } finally {
      simBtn.disabled = false;
    }
  });

  container.querySelectorAll('[data-ticket-form]').forEach((form) => {
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const id = form.dataset.ticketForm;
      const submitBtn = form.querySelector('button[type="submit"]');
      const fd = new FormData(form);
      submitBtn.disabled = true;
      try {
        await api.updateTicket(id, {
          status: String(fd.get('status')),
          managerNote: String(fd.get('managerNote') || ''),
        });
        await refreshData({ tickets: true });
        showToast({
          title: 'Zaktualizowano zgłoszenie',
          message: 'Status oraz notatka zarządcy zostały zapisane.',
          variant: 'positive',
        });
      } catch (err) {
        showToast({ title: 'Błąd aktualizacji', message: err.message, variant: 'negative' });
        submitBtn.disabled = false;
      }
    });
  });
}
