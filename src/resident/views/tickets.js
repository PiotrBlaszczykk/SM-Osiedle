import { escapeHtml, formatDateTime } from '../../admin/calc.js';
import { residentApi } from '../api.js';
import {
  TICKET_CATEGORIES,
  TICKET_FILE_ACCEPT,
  TICKET_PRIORITIES,
  bindAttachmentLightbox,
  computeLocalTicketCounts,
  createFilePickerController,
  isTicketClosed,
  normalizeCategoryKey,
  renderAttachmentsHtml,
  renderCategoryBadgeHtml,
  renderCommentsTimelineHtml,
  renderPriorityBadgeHtml,
  renderStatusBadgeHtml,
  renderStatusPathHtml,
} from '../../shared/ticketUi.js';

function getOrCreateResidentTicketModalRoot() {
  let el = document.getElementById('resident-ticket-modal-root');
  if (!el) {
    el = document.createElement('div');
    el.id = 'resident-ticket-modal-root';
    document.body.appendChild(el);
  }
  return el;
}

function openNewTicketModal({ user, apartments = [], onCreated, showToast }) {
  const modalRoot = getOrCreateResidentTicketModalRoot();
  let busy = false;

  const close = () => {
    if (busy) return;
    modalRoot.innerHTML = '';
    document.removeEventListener('keydown', onKey);
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKey);

  modalRoot.innerHTML = `
    <div class="modal-backdrop" id="res-new-ticket-backdrop" role="dialog" aria-modal="true" aria-labelledby="res-new-ticket-title">
      <div class="modal-dialog annual-modal annual-modal--manager">
        <div class="modal-dialog__head">
          <div>
            <p class="page-head__eyebrow" style="margin-bottom:4px;">Nowa sprawa · Panel Mieszkańca</p>
            <h2 id="res-new-ticket-title" class="card__title" style="font-size:1.18rem;">Nowe zgłoszenie do spółdzielni</h2>
            <p class="card__sub" style="margin-top:4px;">
              Zgłoś usterkę, zadaj pytanie albo złóż wniosek. Sprawa jest widoczna wyłącznie dla Ciebie i zarządcy.
            </p>
          </div>
          <button type="button" class="icon-btn" id="res-new-ticket-x" aria-label="Zamknij okno">×</button>
        </div>

        <div class="modal-dialog__body">
          <form id="res-new-ticket-form" class="stack-lg" style="gap:12px;" novalidate>
            <div class="alert alert--error" id="res-new-ticket-error" role="alert" hidden></div>

            <div class="ann-form-grid">
              <div class="field">
                <label for="rt-category">Kategoria</label>
                <select id="rt-category" name="category" class="select">
                  ${TICKET_CATEGORIES.map(
                    (c) => `<option value="${c.value}">${escapeHtml(c.label)}</option>`
                  ).join('')}
                </select>
              </div>
              <div class="field">
                <label for="rt-priority">Pilność</label>
                <select id="rt-priority" name="priority" class="select">
                  ${TICKET_PRIORITIES.map(
                    (p) =>
                      `<option value="${p.value}" ${p.value === 'sredni' ? 'selected' : ''}>${escapeHtml(p.label)}</option>`
                  ).join('')}
                </select>
              </div>
            </div>

            <div class="field">
              <label for="rt-title">Tytuł zgłoszenia *</label>
              <input
                id="rt-title"
                name="title"
                type="text"
                class="input"
                maxlength="140"
                required
                placeholder="np. Przepalona żarówka na II piętrze"
              />
            </div>

            <div class="ann-form-grid">
              ${
                apartments.length > 0
                  ? `<div class="field">
                      <label for="rt-apt">Dotyczy lokalu</label>
                      <select id="rt-apt" name="apartmentCode" class="select">
                        ${apartments
                          .map(
                            (a) =>
                              `<option value="${escapeHtml(a.number)}">ul. Osiedle ${escapeHtml(a.number)} (Blok ${escapeHtml(a.block)})</option>`
                          )
                          .join('')}
                      </select>
                    </div>`
                  : ''
              }
              <div class="field">
                <label for="rt-location">Miejsce / lokalizacja (opcjonalnie)</label>
                <input
                  id="rt-location"
                  name="location"
                  type="text"
                  class="input"
                  maxlength="160"
                  placeholder="np. klatka schodowa II piętro, garaż nr 12"
                />
              </div>
            </div>

            <div class="field">
              <label for="rt-desc">Opis sprawy *</label>
              <textarea
                id="rt-desc"
                name="description"
                class="textarea"
                rows="4"
                maxlength="4000"
                required
                placeholder="Opisz krótko problem, pytanie lub treść wniosku…"
              ></textarea>
            </div>

            <div class="field">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                <label for="rt-files">Załączniki (zdjęcia lub dokumenty, maks. 5 × 10 MB)</label>
                <label class="btn btn--ghost btn--xs case-file-btn" for="rt-files">
                  <span>+ Dodaj pliki</span>
                </label>
                <input id="rt-files" type="file" accept="${TICKET_FILE_ACCEPT}" multiple hidden />
              </div>
              <div id="rt-file-error" class="alert alert--error" style="margin-top:4px;" hidden></div>
              <div id="rt-file-list" class="case-file-chips" style="margin-top:4px;" hidden></div>
            </div>

            <div class="annual-modal__footer">
              <span style="font-size:0.78rem;color:var(--text-dim);">
                Zgłaszający: <strong style="color:#eef1f6;">${escapeHtml(user?.ticketDisplayPreview || user?.fullName || 'Mieszkaniec')}</strong>
              </span>
              <div class="action-group">
                <button type="button" class="btn btn--ghost" id="res-new-ticket-cancel">Anuluj</button>
                <button type="submit" class="btn btn--silver" id="res-new-ticket-submit">Wyślij zgłoszenie</button>
              </div>
            </div>
          </form>
        </div>
      </div>
    </div>
  `;

  modalRoot.querySelector('#res-new-ticket-x')?.addEventListener('click', close);
  modalRoot.querySelector('#res-new-ticket-cancel')?.addEventListener('click', close);
  modalRoot.querySelector('#res-new-ticket-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'res-new-ticket-backdrop') close();
  });

  const picker = createFilePickerController({
    inputEl: modalRoot.querySelector('#rt-files'),
    listEl: modalRoot.querySelector('#rt-file-list'),
    errorEl: modalRoot.querySelector('#rt-file-error'),
  });

  const form = modalRoot.querySelector('#res-new-ticket-form');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (busy) return;
    const errBox = modalRoot.querySelector('#res-new-ticket-error');
    if (errBox) {
      errBox.hidden = true;
      errBox.textContent = '';
    }

    const title = String(form.querySelector('#rt-title')?.value || '').trim();
    const description = String(form.querySelector('#rt-desc')?.value || '').trim();
    const category = String(form.querySelector('#rt-category')?.value || 'usterka');
    const priority = String(form.querySelector('#rt-priority')?.value || 'sredni');
    const location = String(form.querySelector('#rt-location')?.value || '').trim();
    const apartmentCode = String(form.querySelector('#rt-apt')?.value || '').trim();

    if (title.length < 3) {
      if (errBox) {
        errBox.textContent = 'Podaj tytuł zgłoszenia (minimum 3 znaki).';
        errBox.hidden = false;
      }
      form.querySelector('#rt-title')?.focus();
      return;
    }
    if (description.length < 5) {
      if (errBox) {
        errBox.textContent = 'Podaj opis sprawy (minimum 5 znaków).';
        errBox.hidden = false;
      }
      form.querySelector('#rt-desc')?.focus();
      return;
    }

    const fd = new FormData();
    fd.append('title', title);
    fd.append('description', description);
    fd.append('category', category);
    fd.append('priority', priority);
    if (location) fd.append('location', location);
    if (apartmentCode) fd.append('apartmentCode', apartmentCode);
    for (const file of picker.getFiles()) {
      fd.append('files', file);
    }

    busy = true;
    const submitBtn = modalRoot.querySelector('#res-new-ticket-submit');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Wysyłanie…';
    }

    try {
      const res = await residentApi.createTicket(fd);
      busy = false;
      document.removeEventListener('keydown', onKey);
      modalRoot.innerHTML = '';
      showToast?.({
        title: `Wysłano zgłoszenie ${res?.ticket?.ticketNumber || ''}`.trim(),
        message: 'Zarządca otrzymał powiadomienie. Odpowiedzi i zmiany statusu zobaczysz w tym wątku.',
        variant: 'positive',
      });
      await onCreated?.(res?.ticket || null);
    } catch (err) {
      busy = false;
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Wyślij zgłoszenie';
      }
      if (errBox) {
        errBox.textContent = err.message || 'Nie udało się wysłać zgłoszenia.';
        errBox.hidden = false;
      }
    }
  });
}

export function renderResidentTickets(container, ctx) {
  const {
    user,
    apartments = [],
    tickets = [],
    ticketsCounts = null,
    scope = 'active',
    category = 'all',
    search = '',
    selectedTicketId = null,
    mobileDetailOpen = false,
    onStateChange,
    onTicketUpdated,
    onOpenMessages,
    showToast,
  } = ctx;

  const counts = ticketsCounts || computeLocalTicketCounts(tickets);

  const filteredTickets = tickets.filter((t) => {
    const closed = isTicketClosed(t);
    if (scope === 'active' && closed) return false;
    if (scope === 'history' && !closed) return false;
    if (category !== 'all' && normalizeCategoryKey(t.category) !== category) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      const hay = [t.ticketNumber, t.title, t.description, t.location, t.apartmentNumber]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const selectedTicket =
    filteredTickets.find((t) => t.id === selectedTicketId) ||
    (selectedTicketId ? tickets.find((t) => t.id === selectedTicketId) : null) ||
    filteredTickets[0] ||
    null;

  const showMobileDetail = Boolean(mobileDetailOpen && selectedTicket);

  container.innerHTML = `
    <div class="stack-lg" style="gap:16px;">
      <section class="card" style="padding:18px 22px;">
        <div class="card__header" style="margin-bottom:0;">
          <div>
            <h1 class="card__title">Zgłoszenia i sprawy</h1>
            <p class="card__sub">
              Zgłaszaj usterki, pytania i wnioski, śledź postęp realizacji oraz prowadź rozmowę z zarządcą w jednym miejscu.
            </p>
          </div>
          <button type="button" id="res-open-new-ticket-btn" class="btn btn--silver">
            <span>+ Nowe zgłoszenie</span>
          </button>
        </div>
      </section>

      <div class="case-workspace ${showMobileDetail ? 'has-mobile-detail' : ''}">
        <!-- Left column: resident's case queue -->
        <aside class="case-queue" aria-label="Lista Twoich zgłoszeń">
          <div class="case-scope-tabs" role="tablist" aria-label="Zakres zgłoszeń">
            <button type="button" class="case-scope-tab ${scope === 'active' ? 'is-active' : ''}" data-res-ticket-scope="active">
              <span>Aktywne</span>
              <span class="case-scope-tab__count num">${counts.active ?? 0}</span>
            </button>
            <button type="button" class="case-scope-tab ${scope === 'history' ? 'is-active' : ''}" data-res-ticket-scope="history">
              <span>Historyczne</span>
              <span class="case-scope-tab__count num">${counts.history ?? 0}</span>
            </button>
            <button type="button" class="case-scope-tab ${scope === 'all' ? 'is-active' : ''}" data-res-ticket-scope="all">
              <span>Wszystkie</span>
              <span class="case-scope-tab__count num">${counts.total ?? tickets.length}</span>
            </button>
          </div>

          <div class="case-filters-grid">
            <select id="res-ticket-cat-filter" class="select" aria-label="Filtruj po kategorii">
              <option value="all" ${category === 'all' ? 'selected' : ''}>Wszystkie kategorie</option>
              ${TICKET_CATEGORIES.map(
                (c) =>
                  `<option value="${c.value}" ${category === c.value ? 'selected' : ''}>${escapeHtml(c.label)}</option>`
              ).join('')}
            </select>
            <input
              type="search"
              id="res-ticket-search"
              class="input"
              style="height:36px;font-size:0.8rem;"
              placeholder="Szukaj ZG-… lub tytułu"
              value="${escapeHtml(search)}"
            />
          </div>

          ${
            filteredTickets.length === 0
              ? `<div class="empty-state" style="padding:22px 12px;">
                  ${
                    tickets.length === 0
                      ? 'Nie wysłałeś jeszcze żadnych zgłoszeń. Kliknij <strong>+ Nowe zgłoszenie</strong> powyżej.'
                      : scope === 'active'
                        ? 'Brak aktywnych spraw w tym widoku. Sprawdź zakładkę <strong>Historyczne</strong> lub utwórz nowe zgłoszenie.'
                        : 'Brak zgłoszeń pasujących do wybranych filtrów.'
                  }
                </div>`
              : `<div class="case-list" role="listbox" aria-label="Twoje sprawy">
                  ${filteredTickets
                    .map((t) => {
                      const isSelected = selectedTicket && t.id === selectedTicket.id;
                      const commentsCount = Number(t.commentsCount ?? (t.comments || []).length);
                      const attCount = Array.isArray(t.attachments) ? t.attachments.length : 0;
                      return `
                        <button
                          type="button"
                          class="case-list-item ${isSelected ? 'is-selected' : ''}"
                          data-res-select-ticket="${escapeHtml(t.id)}"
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
                          </div>
                          <div class="case-list-item__meta">
                            <span>${escapeHtml(t.location || (t.apartmentNumber ? `Lokal ${t.apartmentNumber}` : 'Osiedle'))}</span>
                            <span class="case-list-item__counters num">
                              ${attCount > 0 ? `<span title="Załączniki">📎 ${attCount}</span>` : ''}
                              <span title="Wpisy w rozmowie">💬 ${commentsCount}</span>
                              <span>${formatDateTime(t.lastActivityAt || t.updatedAt || t.createdAt)}</span>
                            </span>
                          </div>
                        </button>
                      `;
                    })
                    .join('')}
                </div>`
          }
        </aside>

        <!-- Right column: selected case detail & conversation -->
        <section class="case-detail" aria-label="Szczegóły zgłoszenia">
          ${
            !selectedTicket
              ? `<div class="empty-state" style="padding:44px 16px;">
                  Wybierz sprawę z listy po lewej stronie albo kliknij <strong>+ Nowe zgłoszenie</strong>, aby wysłać nową wiadomość do zarządcy.
                </div>`
              : `
                <button type="button" class="btn btn--ghost btn--sm case-detail__mobile-back" id="res-ticket-mobile-back">
                  ← Wróć do listy zgłoszeń
                </button>

                <div class="case-detail__head">
                  <div>
                    <div class="ticket-card__badges" style="margin-bottom:4px;">
                      <span class="case-number-pill">${escapeHtml(selectedTicket.ticketNumber || 'ZG')}</span>
                      ${renderCategoryBadgeHtml(selectedTicket.category, selectedTicket.categoryLabel)}
                      ${renderPriorityBadgeHtml(selectedTicket.priority, selectedTicket.priorityLabel)}
                      ${renderStatusBadgeHtml(selectedTicket.status, selectedTicket.statusLabel)}
                    </div>
                    <h2 class="case-detail__title">${escapeHtml(selectedTicket.title)}</h2>
                    <p class="case-detail__sub">
                      ${selectedTicket.apartmentNumber ? `<span>Lokal <strong>${escapeHtml(selectedTicket.apartmentNumber)}</strong></span><span>·</span>` : ''}
                      ${selectedTicket.location ? `<span>${escapeHtml(selectedTicket.location)}</span><span>·</span>` : ''}
                      <span class="num">Utworzono: ${formatDateTime(selectedTicket.createdAt)}</span>
                    </p>
                  </div>
                  <button type="button" class="btn btn--ghost btn--xs" id="res-ticket-dm-btn">
                    Napisz prywatnie (E2EE)
                  </button>
                </div>

                ${renderStatusPathHtml(selectedTicket.status, { interactive: false })}

                <div class="case-desc-box">
                  <p class="case-section-label">Opis zgłoszenia</p>
                  <p class="case-desc-box__text">${escapeHtml(selectedTicket.description || '')}</p>
                  ${renderAttachmentsHtml(selectedTicket.attachments || [])}
                </div>

                <div>
                  <p class="case-section-label">
                    Rozmowa i historia statusu (${(selectedTicket.comments || []).length})
                  </p>
                  ${renderCommentsTimelineHtml(selectedTicket.comments || [], { viewerRole: 'mieszkaniec' })}
                </div>

                <form id="res-comment-form" class="case-composer" data-comment-ticket-id="${escapeHtml(selectedTicket.id)}" novalidate>
                  <div class="alert alert--error" id="res-comment-error" role="alert" hidden></div>
                  <div class="field">
                    <label for="res-comment-body" class="case-section-label" style="margin-bottom:4px;">Dodaj komentarz w sprawie</label>
                    <textarea
                      id="res-comment-body"
                      name="body"
                      class="textarea"
                      rows="3"
                      maxlength="4000"
                      placeholder="${
                        isTicketClosed(selectedTicket)
                          ? 'Sprawa jest zamknięta, ale możesz dopisać dodatkową informację dla zarządcy…'
                          : 'Dopisz informację lub odpowiedz zarządcy…'
                      }"
                    ></textarea>
                  </div>

                  <div id="res-comment-file-error" class="alert alert--error" hidden></div>
                  <div id="res-comment-file-list" class="case-file-chips" hidden></div>

                  <div class="case-composer__footer">
                    <div>
                      <label class="btn btn--ghost btn--xs case-file-btn" for="res-comment-files">
                        <span>+ Załącz plik (maks. 5)</span>
                      </label>
                      <input id="res-comment-files" type="file" accept="${TICKET_FILE_ACCEPT}" multiple hidden />
                    </div>
                    <button type="submit" id="res-comment-submit" class="btn btn--silver btn--sm">
                      Wyślij komentarz
                    </button>
                  </div>
                </form>
              `
          }
        </section>
      </div>
    </div>
  `;

  bindAttachmentLightbox(container);

  container.querySelector('#res-open-new-ticket-btn')?.addEventListener('click', () => {
    openNewTicketModal({
      user,
      apartments,
      showToast,
      onCreated: async (newTicket) => {
        await onTicketUpdated?.({
          selectTicketId: newTicket?.id || null,
          scope: 'active',
          category: 'all',
          mobileDetailOpen: true,
        });
      },
    });
  });

  container.querySelectorAll('[data-res-ticket-scope]').forEach((btn) => {
    btn.addEventListener('click', () => {
      onStateChange?.({
        ticketScope: btn.dataset.resTicketScope,
        ticketMobileDetail: false,
      });
    });
  });

  container.querySelector('#res-ticket-cat-filter')?.addEventListener('change', (e) => {
    onStateChange?.({
      ticketCategory: e.target.value || 'all',
      ticketMobileDetail: false,
    });
  });

  const searchInput = container.querySelector('#res-ticket-search');
  searchInput?.addEventListener('input', (e) => {
    const val = e.target.value;
    const pos = e.target.selectionStart;
    onStateChange?.({ ticketSearch: val });
    const next = container.querySelector('#res-ticket-search');
    if (next) {
      next.focus();
      if (typeof pos === 'number') next.setSelectionRange(pos, pos);
    }
  });

  container.querySelectorAll('[data-res-select-ticket]').forEach((btn) => {
    btn.addEventListener('click', () => {
      onStateChange?.({
        selectedTicketId: btn.dataset.resSelectTicket,
        ticketMobileDetail: true,
      });
    });
  });

  container.querySelector('#res-ticket-mobile-back')?.addEventListener('click', () => {
    onStateChange?.({ ticketMobileDetail: false });
  });

  container.querySelector('#res-ticket-dm-btn')?.addEventListener('click', () => {
    onOpenMessages?.();
  });

  const commentForm = container.querySelector('#res-comment-form');
  if (commentForm && selectedTicket) {
    const picker = createFilePickerController({
      inputEl: commentForm.querySelector('#res-comment-files'),
      listEl: commentForm.querySelector('#res-comment-file-list'),
      errorEl: commentForm.querySelector('#res-comment-file-error'),
    });

    commentForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = commentForm.querySelector('#res-comment-error');
      if (errBox) {
        errBox.hidden = true;
        errBox.textContent = '';
      }

      const body = String(commentForm.querySelector('#res-comment-body')?.value || '').trim();
      const files = picker.getFiles();
      if (!body && files.length === 0) {
        if (errBox) {
          errBox.textContent = 'Wpisz treść komentarza lub dodaj załącznik.';
          errBox.hidden = false;
        }
        commentForm.querySelector('#res-comment-body')?.focus();
        return;
      }

      const submitBtn = commentForm.querySelector('#res-comment-submit');
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Wysyłanie…';
      }

      try {
        let payload;
        if (files.length > 0) {
          const fd = new FormData();
          if (body) fd.append('body', body);
          for (const f of files) fd.append('files', f);
          payload = fd;
        } else {
          payload = { body };
        }

        const res = await residentApi.addTicketComment(selectedTicket.id, payload);
        picker.clear();
        showToast?.({
          title: 'Dodano komentarz',
          message: `Wpis został zapisany w sprawie ${selectedTicket.ticketNumber || ''}.`,
          variant: 'positive',
        });
        await onTicketUpdated?.({
          updatedTicket: res?.ticket || null,
          selectTicketId: selectedTicket.id,
          mobileDetailOpen: true,
        });
      } catch (err) {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Wyślij komentarz';
        }
        if (errBox) {
          errBox.textContent = err.message || 'Nie udało się wysłać komentarza.';
          errBox.hidden = false;
        }
      }
    });
  }
}
