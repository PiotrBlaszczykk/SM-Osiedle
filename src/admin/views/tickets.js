import { api } from '../api.js';
import { escapeHtml, formatDateTime } from '../calc.js';
import {
  TICKET_CATEGORIES,
  TICKET_FILE_ACCEPT,
  TICKET_PRIORITIES,
  TICKET_STATUSES,
  bindAttachmentLightbox,
  computeLocalTicketCounts,
  createFilePickerController,
  getStatusLabel,
  isTicketClosed,
  normalizeCategoryKey,
  normalizePriorityKey,
  normalizeStatusKey,
  renderAttachmentsHtml,
  renderCategoryBadgeHtml,
  renderCommentsTimelineHtml,
  renderPriorityBadgeHtml,
  renderStatusBadgeHtml,
  renderStatusPathHtml,
} from '../../shared/ticketUi.js';

function getOrCreateAdminTicketModalRoot() {
  let el = document.getElementById('admin-ticket-modal-root');
  if (!el) {
    el = document.createElement('div');
    el.id = 'admin-ticket-modal-root';
    document.body.appendChild(el);
  }
  return el;
}

function openDeleteTicketModal({ ticket, onConfirm }) {
  const root = getOrCreateAdminTicketModalRoot();
  let busy = false;

  const render = (errMsg = '') => {
    root.innerHTML = `
      <div class="modal-backdrop" id="admin-del-ticket-backdrop" role="dialog" aria-modal="true" aria-labelledby="admin-del-ticket-title">
        <div class="modal-dialog annual-modal" style="max-width:460px;">
          <div class="modal-dialog__head">
            <div>
              <p class="page-head__eyebrow" style="margin-bottom:4px;">Usuwanie sprawy · ${escapeHtml(ticket.ticketNumber || 'ZG')}</p>
              <h2 id="admin-del-ticket-title" class="card__title">Usunąć to zgłoszenie?</h2>
              <p class="card__sub" style="margin-top:4px;">
                Zgłoszenie <strong>„${escapeHtml(ticket.title)}”</strong> wraz z historią rozmowy i załącznikami zostanie trwale usunięte.
              </p>
            </div>
            <button type="button" class="icon-btn" id="admin-del-ticket-x" aria-label="Zamknij" ${busy ? 'disabled' : ''}>×</button>
          </div>
          <div class="modal-dialog__body">
            ${errMsg ? `<div class="alert alert--error" role="alert" style="margin-bottom:12px;">${escapeHtml(errMsg)}</div>` : ''}
            <div class="annual-modal__footer">
              <button type="button" class="btn btn--ghost" id="admin-del-ticket-cancel" ${busy ? 'disabled' : ''}>Anuluj</button>
              <button type="button" class="btn btn--danger" id="admin-del-ticket-confirm" ${busy ? 'disabled' : ''}>
                ${busy ? 'Usuwanie…' : 'Tak, usuń zgłoszenie'}
              </button>
            </div>
          </div>
        </div>
      </div>
    `;

    const close = () => {
      if (busy) return;
      root.innerHTML = '';
      document.removeEventListener('keydown', onKey);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKey);

    root.querySelector('#admin-del-ticket-x')?.addEventListener('click', close);
    root.querySelector('#admin-del-ticket-cancel')?.addEventListener('click', close);
    root.querySelector('#admin-del-ticket-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'admin-del-ticket-backdrop') close();
    });
    root.querySelector('#admin-del-ticket-confirm')?.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      render('');
      try {
        await onConfirm();
        document.removeEventListener('keydown', onKey);
        root.innerHTML = '';
      } catch (err) {
        busy = false;
        render(err.message || 'Nie udało się usunąć zgłoszenia.');
      }
    });
  };

  render('');
}

export function renderTickets(container, ctx) {
  const { state, actions, showToast, refreshData } = ctx;
  const tickets = Array.isArray(state.tickets) ? state.tickets : [];
  const counts = state.ticketsCounts || computeLocalTicketCounts(tickets);

  const scope = state.ticketScope || 'active';
  const categoryFilter = state.ticketCategory || 'all';
  const priorityFilter = state.ticketPriority || 'all';
  const statusFilter = state.ticketStatus || 'all';
  const searchQuery = String(state.ticketSearch || '');

  const visibleTickets = tickets.filter((t) => {
    const closed = isTicketClosed(t);
    if (scope === 'active' && closed) return false;
    if (scope === 'history' && !closed) return false;
    if (categoryFilter !== 'all' && normalizeCategoryKey(t.category) !== categoryFilter) return false;
    if (priorityFilter !== 'all' && normalizePriorityKey(t.priority) !== priorityFilter) return false;
    if (statusFilter !== 'all' && normalizeStatusKey(t.status) !== statusFilter) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const hay = [
        t.ticketNumber,
        t.title,
        t.description,
        t.location,
        t.apartmentNumber,
        t.reporterName,
        t.reporterContact,
        t.managerNote,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const selectedTicket =
    visibleTickets.find((t) => t.id === state.selectedTicketId) ||
    (state.selectedTicketId ? tickets.find((t) => t.id === state.selectedTicketId) : null) ||
    visibleTickets[0] ||
    null;

  if (selectedTicket && state.selectedTicketId !== selectedTicket.id) {
    state.selectedTicketId = selectedTicket.id;
  }

  const showMobileDetail = Boolean(state.ticketMobileDetail && selectedTicket);

  const syncLocalTicket = (updated) => {
    if (!updated || !updated.id) return;
    const exists = state.tickets.some((t) => t.id === updated.id);
    if (exists) {
      state.tickets = state.tickets.map((t) => (t.id === updated.id ? updated : t));
    } else {
      state.tickets = [updated, ...state.tickets];
    }
    state.ticketsCounts = computeLocalTicketCounts(state.tickets);
  };

  container.innerHTML = `
    <div class="page-head">
      <div>
        <p class="page-head__eyebrow">Obsługa mieszkańców</p>
        <h1 class="page-head__title"><span class="silver-text">Zgłoszenia mieszkańców</span></h1>
        <p class="page-head__sub">
          Zarządzaj usterkami, pytaniami i wnioskami, prowadź rozmowę z mieszkańcem, dodawaj załączniki i notatki wewnętrzne zarządu.
        </p>
      </div>
      <div class="page-head__actions">
        <button type="button" id="simulate-ticket-btn" class="btn btn--silver">
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
            <path d="M10 3.5a5 5 0 0 1 5 5v2.8l1.4 2.2H3.6L5 11.3V8.5a5 5 0 0 1 5-5Z" />
            <path d="M8.2 15.5a2 2 0 0 0 3.6 0" />
          </svg>
          <span>Symuluj zgłoszenie</span>
        </button>
      </div>
    </div>

    <div class="case-workspace ${showMobileDetail ? 'has-mobile-detail' : ''}">
      <!-- Left column: Case queue & filters -->
      <aside class="case-queue" aria-label="Kolejka zgłoszeń">
        <div class="case-scope-tabs" role="tablist" aria-label="Zakres spraw">
          <button type="button" class="case-scope-tab ${scope === 'active' ? 'is-active' : ''}" data-admin-ticket-scope="active">
            <span>Aktywne</span>
            <span class="case-scope-tab__count num">${counts.active ?? 0}</span>
          </button>
          <button type="button" class="case-scope-tab ${scope === 'history' ? 'is-active' : ''}" data-admin-ticket-scope="history">
            <span>Historyczne</span>
            <span class="case-scope-tab__count num">${counts.history ?? 0}</span>
          </button>
          <button type="button" class="case-scope-tab ${scope === 'all' ? 'is-active' : ''}" data-admin-ticket-scope="all">
            <span>Wszystkie</span>
            <span class="case-scope-tab__count num">${counts.total ?? tickets.length}</span>
          </button>
        </div>

        <input
          type="search"
          id="admin-ticket-search"
          class="input"
          style="height:36px;font-size:0.82rem;"
          placeholder="Szukaj ZG-XXXX, tytułu, lokalu lub osoby…"
          value="${escapeHtml(searchQuery)}"
        />

        <div class="case-filters-grid case-filters-grid--3">
          <select id="admin-ticket-cat-filter" class="select" aria-label="Filtruj po kategorii">
            <option value="all" ${categoryFilter === 'all' ? 'selected' : ''}>Kategoria: wszystkie</option>
            ${TICKET_CATEGORIES.map(
              (c) =>
                `<option value="${c.value}" ${categoryFilter === c.value ? 'selected' : ''}>${escapeHtml(c.label)}</option>`
            ).join('')}
          </select>

          <select id="admin-ticket-prio-filter" class="select" aria-label="Filtruj po pilności">
            <option value="all" ${priorityFilter === 'all' ? 'selected' : ''}>Pilność: każda</option>
            ${TICKET_PRIORITIES.map(
              (p) =>
                `<option value="${p.value}" ${priorityFilter === p.value ? 'selected' : ''}>${escapeHtml(p.label)}</option>`
            ).join('')}
          </select>

          <select id="admin-ticket-status-filter" class="select" aria-label="Filtruj po statusie">
            <option value="all" ${statusFilter === 'all' ? 'selected' : ''}>Status: każdy</option>
            ${TICKET_STATUSES.map(
              (s) =>
                `<option value="${s.value}" ${statusFilter === s.value ? 'selected' : ''}>${escapeHtml(s.label)}</option>`
            ).join('')}
          </select>
        </div>

        ${
          visibleTickets.length === 0
            ? `<div class="empty-state" style="padding:24px 12px;">
                Brak zgłoszeń dla wybranych filtrów.
              </div>`
            : `<div class="case-list" role="listbox" aria-label="Lista spraw">
                ${visibleTickets
                  .map((t) => {
                    const isSelected = selectedTicket && t.id === selectedTicket.id;
                    const commentsCount = Number(t.commentsCount ?? (t.comments || []).length);
                    const attCount = Array.isArray(t.attachments) ? t.attachments.length : 0;
                    const reporterLabel = t.apartmentNumber
                      ? `Lokal ${t.apartmentNumber} · ${t.reporterName || 'Mieszkaniec'}`
                      : t.reporterName || 'Mieszkaniec';
                    return `
                      <button
                        type="button"
                        class="case-list-item ${isSelected ? 'is-selected' : ''}"
                        data-admin-select-ticket="${escapeHtml(t.id)}"
                        aria-selected="${isSelected}"
                      >
                        <div class="case-list-item__top">
                          <span class="case-number-pill">${escapeHtml(t.ticketNumber || 'ZG')}</span>
                          ${renderStatusBadgeHtml(t.status, t.statusLabel)}
                        </div>
                        <p class="case-list-item__title">${escapeHtml(t.title)}</p>
                        <div class="case-list-item__badges">
                          ${renderCategoryBadgeHtml(t.category, t.categoryLabel)}
                          ${renderPriorityBadgeHtml(t.priority, t.priorityLabel)}
                          ${t.isDemo ? `<span class="badge badge--demo">Przykładowe</span>` : ''}
                        </div>
                        <div class="case-list-item__meta">
                          <span>${escapeHtml(reporterLabel)}</span>
                          <span class="case-list-item__counters num">
                            ${attCount > 0 ? `<span title="Załączniki">📎 ${attCount}</span>` : ''}
                            <span title="Komentarze i zmiany">💬 ${commentsCount}</span>
                          </span>
                        </div>
                      </button>
                    `;
                  })
                  .join('')}
              </div>`
        }
      </aside>

      <!-- Right column: Selected Case details -->
      <section class="case-detail" aria-label="Szczegóły wybranego zgłoszenia">
        ${
          !selectedTicket
            ? `<div class="empty-state" style="padding:54px 16px;">
                Wybierz zgłoszenie z listy po lewej stronie, aby zobaczyć szczegóły, zmienić status lub odpowiedzieć mieszkańcowi.
              </div>`
            : `
              <button type="button" class="btn btn--ghost btn--sm case-detail__mobile-back" id="admin-ticket-mobile-back">
                ← Wróć do kolejki spraw
              </button>

              <div class="case-detail__head">
                <div>
                  <div class="ticket-card__badges" style="margin-bottom:4px;">
                    <span class="case-number-pill">${escapeHtml(selectedTicket.ticketNumber || 'ZG')}</span>
                    ${renderCategoryBadgeHtml(selectedTicket.category, selectedTicket.categoryLabel)}
                    ${renderPriorityBadgeHtml(selectedTicket.priority, selectedTicket.priorityLabel)}
                    ${renderStatusBadgeHtml(selectedTicket.status, selectedTicket.statusLabel)}
                    ${
                      selectedTicket.isDemo
                        ? `<span class="badge badge--demo">Przykładowe</span>`
                        : selectedTicket.createdByUserId
                          ? `<span class="badge badge--positive">Konto mieszkańca${selectedTicket.apartmentNumber ? ` · ${escapeHtml(selectedTicket.apartmentNumber)}` : ''}</span>`
                          : ''
                    }
                  </div>
                  <h2 class="case-detail__title">${escapeHtml(selectedTicket.title)}</h2>
                  <p class="case-detail__sub">
                    <span>Zgłaszający: <strong style="color:#ffffff;">${escapeHtml(selectedTicket.reporterName || 'Mieszkaniec')}</strong>${selectedTicket.reporterContact ? ` (${escapeHtml(selectedTicket.reporterContact)})` : ''}</span>
                    ${selectedTicket.location ? `<span>·</span><span>${escapeHtml(selectedTicket.location)}</span>` : ''}
                    <span>·</span>
                    <span class="num">Dodano: ${formatDateTime(selectedTicket.createdAt)}</span>
                  </p>
                </div>

                <div class="action-group">
                  ${
                    selectedTicket.createdByUserId
                      ? `<button
                          type="button"
                          class="btn btn--ghost btn--xs"
                          id="admin-ticket-dm-btn"
                          data-ticket-dm-user="${escapeHtml(selectedTicket.createdByUserId)}"
                          data-ticket-dm-id="${escapeHtml(selectedTicket.id)}"
                          data-ticket-dm-title="${escapeHtml(selectedTicket.title)}"
                        >
                          Napisz prywatnie E2EE
                        </button>`
                      : ''
                  }
                  <button
                    type="button"
                    class="btn btn--danger btn--xs"
                    id="admin-ticket-delete-btn"
                    data-ticket-delete-id="${escapeHtml(selectedTicket.id)}"
                  >
                    Usuń sprawę
                  </button>
                </div>
              </div>

              <!-- Salesforce Status Path (clickable) -->
              ${renderStatusPathHtml(selectedTicket.status, { interactive: true })}

              <!-- Quick properties bar -->
              <div class="case-controls-bar" aria-label="Parametry sprawy">
                <div class="field">
                  <label for="case-ctrl-status">Status sprawy</label>
                  <select id="case-ctrl-status" class="select" data-case-prop="status">
                    ${TICKET_STATUSES.map(
                      (s) =>
                        `<option value="${s.value}" ${normalizeStatusKey(selectedTicket.status) === s.value ? 'selected' : ''}>${escapeHtml(s.label)}</option>`
                    ).join('')}
                  </select>
                </div>
                <div class="field">
                  <label for="case-ctrl-priority">Pilność</label>
                  <select id="case-ctrl-priority" class="select" data-case-prop="priority">
                    ${TICKET_PRIORITIES.map(
                      (p) =>
                        `<option value="${p.value}" ${normalizePriorityKey(selectedTicket.priority) === p.value ? 'selected' : ''}>${escapeHtml(p.label)}</option>`
                    ).join('')}
                  </select>
                </div>
                <div class="field">
                  <label for="case-ctrl-category">Kategoria</label>
                  <select id="case-ctrl-category" class="select" data-case-prop="category">
                    ${TICKET_CATEGORIES.map(
                      (c) =>
                        `<option value="${c.value}" ${normalizeCategoryKey(selectedTicket.category) === c.value ? 'selected' : ''}>${escapeHtml(c.label)}</option>`
                    ).join('')}
                  </select>
                </div>
              </div>

              <!-- Description & Attachments -->
              <div class="case-desc-box">
                <p class="case-section-label">Opis zgłoszenia i załączniki</p>
                <p class="case-desc-box__text">${escapeHtml(selectedTicket.description || '')}</p>
                ${renderAttachmentsHtml(selectedTicket.attachments || [])}
              </div>

              <!-- Conversation feed -->
              <div>
                <p class="case-section-label">
                  Konwersacja z mieszkańcem i historia statusu (${(selectedTicket.comments || []).length})
                </p>
                ${renderCommentsTimelineHtml(selectedTicket.comments || [], { viewerRole: 'zarzadca' })}
              </div>

              <!-- Manager Reply Composer -->
              <form id="admin-comment-form" class="case-composer" data-comment-ticket-id="${escapeHtml(selectedTicket.id)}" novalidate>
                <div class="alert alert--error" id="admin-comment-error" role="alert" hidden></div>
                <div class="field">
                  <label for="admin-comment-body" class="case-section-label" style="margin-bottom:4px;">
                    Odpowiedź do mieszkańca (widoczna w Panelu Mieszkańca)
                  </label>
                  <textarea
                    id="admin-comment-body"
                    name="body"
                    class="textarea"
                    rows="3"
                    maxlength="4000"
                    placeholder="Wpisz odpowiedź, termin naprawy lub prośbę o doprecyzowanie…"
                  ></textarea>
                </div>

                <div id="admin-comment-file-error" class="alert alert--error" hidden></div>
                <div id="admin-comment-file-list" class="case-file-chips" hidden></div>

                <div class="case-composer__footer">
                  <div>
                    <label class="btn btn--ghost btn--xs case-file-btn" for="admin-comment-files">
                      <span>+ Załącz plik (maks. 5)</span>
                    </label>
                    <input id="admin-comment-files" type="file" accept="${TICKET_FILE_ACCEPT}" multiple hidden />
                  </div>

                  <div class="case-composer__right">
                    <select id="admin-comment-next-status" class="select" style="width:auto;height:36px;padding:0 30px 0 11px;font-size:0.8rem;" aria-label="Zmień status przy wysłaniu">
                      <option value="">Zmień status przy wysłaniu: bez zmiany</option>
                      ${TICKET_STATUSES.map(
                        (s) => `<option value="${s.value}">${escapeHtml(s.label)}</option>`
                      ).join('')}
                    </select>
                    <button type="submit" id="admin-comment-submit" class="btn btn--silver btn--sm">
                      Wyślij odpowiedź
                    </button>
                  </div>
                </div>
              </form>

              <!-- Internal Board Note (clearly separated, never visible to resident) -->
              <form id="admin-internal-note-form" class="case-internal-note" data-note-ticket-id="${escapeHtml(selectedTicket.id)}">
                <div class="case-internal-note__head">
                  <span class="case-internal-note__title">
                    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
                      <rect x="4" y="9" width="12" height="8" rx="2" />
                      <path d="M7 9V6.5a3 3 0 0 1 6 0V9" />
                    </svg>
                    <span>Notatka wewnętrzna zarządu (niewidoczna dla mieszkańca)</span>
                  </span>
                  <span class="badge badge--warn">Tylko dla zarządu</span>
                </div>
                <textarea
                  id="admin-internal-note-input"
                  name="managerNote"
                  class="textarea"
                  rows="2"
                  maxlength="2000"
                  placeholder="Wewnętrzne ustalenia, kontakt do elektryka/serwisu, numer zlecenia…"
                >${escapeHtml(selectedTicket.managerNote || '')}</textarea>
                <div class="action-row" style="justify-content:space-between;flex-wrap:wrap;gap:8px;">
                  <span style="font-size:0.74rem;color:var(--text-dim);">
                    Ostatnia aktualizacja sprawy: <span class="num">${formatDateTime(selectedTicket.updatedAt)}</span>
                  </span>
                  <button type="submit" id="admin-internal-note-save" class="btn btn--ghost btn--sm">
                    Zapisz notatkę
                  </button>
                </div>
              </form>
            `
        }
      </section>
    </div>
  `;

  bindAttachmentLightbox(container);

  // Scope tabs
  container.querySelectorAll('[data-admin-ticket-scope]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.ticketScope = btn.dataset.adminTicketScope;
      state.ticketMobileDetail = false;
      ctx.renderView();
    });
  });

  // Filters
  container.querySelector('#admin-ticket-cat-filter')?.addEventListener('change', (e) => {
    state.ticketCategory = e.target.value || 'all';
    ctx.renderView();
  });
  container.querySelector('#admin-ticket-prio-filter')?.addEventListener('change', (e) => {
    state.ticketPriority = e.target.value || 'all';
    ctx.renderView();
  });
  container.querySelector('#admin-ticket-status-filter')?.addEventListener('change', (e) => {
    state.ticketStatus = e.target.value || 'all';
    ctx.renderView();
  });

  // Live search
  const searchInput = container.querySelector('#admin-ticket-search');
  searchInput?.addEventListener('input', (e) => {
    const val = e.target.value;
    const pos = e.target.selectionStart;
    state.ticketSearch = val;
    ctx.renderView();
    const next = container.querySelector('#admin-ticket-search');
    if (next) {
      next.focus();
      if (typeof pos === 'number') next.setSelectionRange(pos, pos);
    }
  });

  // Select ticket from queue
  container.querySelectorAll('[data-admin-select-ticket]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedTicketId = btn.dataset.adminSelectTicket;
      state.ticketMobileDetail = true;
      ctx.renderView();
    });
  });

  container.querySelector('#admin-ticket-mobile-back')?.addEventListener('click', () => {
    state.ticketMobileDetail = false;
    ctx.renderView();
  });

  // Simulate ticket button
  const simBtn = container.querySelector('#simulate-ticket-btn');
  simBtn?.addEventListener('click', async () => {
    simBtn.disabled = true;
    try {
      await actions.simulateTicket();
    } finally {
      simBtn.disabled = false;
    }
  });

  if (!selectedTicket) return;

  // Quick DM E2EE shortcut
  container.querySelector('#admin-ticket-dm-btn')?.addEventListener('click', (e) => {
    const btn = e.currentTarget;
    state.selectedThreadUserId = btn.dataset.ticketDmUser;
    state.activeThreadUserId = null;
    state.dmDraftSubject = `Re: ${btn.dataset.ticketDmTitle || 'Zgłoszenie'}`;
    state.dmDraftTicketId = btn.dataset.ticketDmId || null;
    ctx.navigate('wiadomosci');
  });

  // Delete ticket
  container.querySelector('#admin-ticket-delete-btn')?.addEventListener('click', () => {
    openDeleteTicketModal({
      ticket: selectedTicket,
      onConfirm: async () => {
        await api.deleteTicket(selectedTicket.id);
        state.selectedTicketId = null;
        state.ticketMobileDetail = false;
        await refreshData({ tickets: true, notifications: true });
        showToast({
          title: `Usunięto zgłoszenie ${selectedTicket.ticketNumber || ''}`.trim(),
          variant: 'info',
        });
      },
    });
  });

  // Patch helper for Status / Priority / Category
  const patchCaseProperty = async (patch, successTitle) => {
    try {
      const res = await api.updateTicket(selectedTicket.id, patch);
      if (res?.ticket) {
        syncLocalTicket(res.ticket);
        if (patch.status) {
          const nowClosed = isTicketClosed(res.ticket);
          if (state.ticketScope === 'active' && nowClosed) {
            state.ticketScope = 'history';
          } else if (state.ticketScope === 'history' && !nowClosed) {
            state.ticketScope = 'active';
          }
        }
      } else {
        await refreshData({ tickets: true });
      }
      ctx.renderShell ? ctx.renderShell() : ctx.renderView();
      showToast({
        title: successTitle,
        message: `${selectedTicket.ticketNumber || ''}${patch.status ? ` · Status: ${getStatusLabel(patch.status)}` : ''}`.trim(),
        variant: 'positive',
      });
    } catch (err) {
      showToast({ title: 'Błąd aktualizacji sprawy', message: err.message, variant: 'negative' });
      ctx.renderView();
    }
  };

  // Clickable Salesforce status path steps
  container.querySelectorAll('[data-case-path-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const nextStatus = btn.dataset.casePathStatus;
      if (!nextStatus || normalizeStatusKey(selectedTicket.status) === nextStatus) return;
      patchCaseProperty({ status: nextStatus }, 'Zmieniono status zgłoszenia');
    });
  });

  // Dropdowns for status, priority, category
  container.querySelectorAll('[data-case-prop]').forEach((sel) => {
    sel.addEventListener('change', () => {
      const prop = sel.dataset.caseProp;
      const val = sel.value;
      const labels = {
        status: 'Zmieniono status zgłoszenia',
        priority: 'Zmieniono pilność sprawy',
        category: 'Zmieniono kategorię sprawy',
      };
      patchCaseProperty({ [prop]: val }, labels[prop] || 'Zaktualizowano sprawę');
    });
  });

  // Reply composer (comments + optional files + optional status change)
  const commentForm = container.querySelector('#admin-comment-form');
  if (commentForm) {
    const picker = createFilePickerController({
      inputEl: commentForm.querySelector('#admin-comment-files'),
      listEl: commentForm.querySelector('#admin-comment-file-list'),
      errorEl: commentForm.querySelector('#admin-comment-file-error'),
    });

    commentForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = commentForm.querySelector('#admin-comment-error');
      if (errBox) {
        errBox.hidden = true;
        errBox.textContent = '';
      }

      const body = String(commentForm.querySelector('#admin-comment-body')?.value || '').trim();
      const nextStatus = String(commentForm.querySelector('#admin-comment-next-status')?.value || '').trim();
      const files = picker.getFiles();

      if (!body && files.length === 0) {
        if (errBox) {
          errBox.textContent = 'Wpisz treść odpowiedzi lub dodaj załącznik.';
          errBox.hidden = false;
        }
        commentForm.querySelector('#admin-comment-body')?.focus();
        return;
      }

      const submitBtn = commentForm.querySelector('#admin-comment-submit');
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Wysyłanie…';
      }

      try {
        let payload;
        if (files.length > 0) {
          const fd = new FormData();
          if (body) fd.append('body', body);
          if (nextStatus) fd.append('status', nextStatus);
          for (const f of files) fd.append('files', f);
          payload = fd;
        } else {
          payload = { body, ...(nextStatus ? { status: nextStatus } : {}) };
        }

        const res = await api.addTicketComment(selectedTicket.id, payload);
        picker.clear();
        if (res?.ticket) {
          syncLocalTicket(res.ticket);
          if (nextStatus) {
            const nowClosed = isTicketClosed(res.ticket);
            if (state.ticketScope === 'active' && nowClosed) {
              state.ticketScope = 'history';
            } else if (state.ticketScope === 'history' && !nowClosed) {
              state.ticketScope = 'active';
            }
          }
        } else {
          await refreshData({ tickets: true });
        }
        showToast({
          title: 'Wysłano odpowiedź do mieszkańca',
          message: nextStatus
            ? `Zapisano komentarz i zmieniono status na: ${getStatusLabel(nextStatus)}.`
            : `Odpowiedź pojawiła się w sprawie ${selectedTicket.ticketNumber || ''}.`,
          variant: 'positive',
        });
        ctx.renderShell ? ctx.renderShell() : ctx.renderView();
      } catch (err) {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Wyślij odpowiedź';
        }
        if (errBox) {
          errBox.textContent = err.message || 'Nie udało się wysłać odpowiedzi.';
          errBox.hidden = false;
        }
      }
    });
  }

  // Internal board note (managerNote only, strictly internal)
  const noteForm = container.querySelector('#admin-internal-note-form');
  noteForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const saveBtn = noteForm.querySelector('#admin-internal-note-save');
    const noteVal = String(noteForm.querySelector('#admin-internal-note-input')?.value || '');
    if (saveBtn) {
      saveBtn.disabled = true;
      saveBtn.textContent = 'Zapisywanie…';
    }
    try {
      const res = await api.updateTicket(selectedTicket.id, { managerNote: noteVal });
      if (res?.ticket) {
        syncLocalTicket(res.ticket);
      }
      showToast({
        title: 'Zapisano notatkę wewnętrzną',
        message: 'Notatka jest widoczna wyłącznie dla zarządu.',
        variant: 'positive',
      });
      ctx.renderView();
    } catch (err) {
      showToast({ title: 'Błąd zapisu notatki', message: err.message, variant: 'negative' });
      if (saveBtn) {
        saveBtn.disabled = false;
        saveBtn.textContent = 'Zapisz notatkę';
      }
    }
  });
}
