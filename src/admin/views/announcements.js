import { api } from '../api.js';
import { escapeHtml, formatDateTime } from '../calc.js';

const CATEGORY_OPTIONS = [
  { value: 'ogloszenie', label: 'Ogłoszenie' },
  { value: 'uchwala', label: 'Uchwała' },
  { value: 'dokument', label: 'Dokument' },
  { value: 'awaria', label: 'Awaria / Przegląd' },
  { value: 'zebranie', label: 'Zebranie' },
];

function formatBytes(bytes) {
  const b = Number(bytes || 0);
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
  if (b >= 1024) return `${Math.round(b / 1024)} kB`;
  return `${b} B`;
}

export function renderAnnouncements(container, ctx) {
  const { state, showToast, refreshData } = ctx;
  const items = state.announcements || [];
  const counts = state.announcementsCounts || {
    total: items.length,
    public: items.filter((a) => a.visibility === 'public').length,
    membersOnly: items.filter((a) => a.visibility === 'members_only').length,
    pinned: items.filter((a) => a.pinned).length,
    important: items.filter((a) => a.important).length,
  };
  const importantCount = typeof counts.important === 'number'
    ? counts.important
    : items.filter((a) => a.important).length;
  const filter = state.announcementsFilter || 'all';
  const editing = state.editingAnnouncement || null;
  const formOpen = Boolean(state.announcementFormOpen || editing);

  const visibleItems =
    filter === 'all'
      ? items
      : filter === 'important'
        ? items.filter((a) => a.important)
        : items.filter((a) => a.visibility === filter);

  container.innerHTML = `
    <div class="page-head">
      <div>
        <p class="page-head__eyebrow">Komunikacja z mieszkańcami</p>
        <h1 class="page-head__title"><span class="silver-text">Tablica ogłoszeń i uchwał</span></h1>
        <p class="page-head__sub">Publikuj komunikaty widoczne na stronie głównej oraz uchwały i dokumenty zablokowane kłódką wyłącznie dla zalogowanych mieszkańców.</p>
      </div>
      <div class="page-head__actions">
        <a href="/#ogloszenia" target="_blank" rel="noopener" class="btn btn--ghost">Podgląd na stronie głównej ↗</a>
        <button type="button" id="ann-toggle-form-btn" class="btn btn--silver">
          ${formOpen && !editing ? 'Zamknij formularz' : '+ Nowe ogłoszenie'}
        </button>
      </div>
    </div>

    <div class="kpi-grid" style="margin-bottom:18px;grid-template-columns:repeat(auto-fit,minmax(170px,1fr));">
      <div class="kpi-card">
        <div class="kpi-card__label">Wszystkie wpisy</div>
        <div class="kpi-card__value num">${counts.total}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-card__label">Publiczne (na stronie głównej)</div>
        <div class="kpi-card__value num">${counts.public}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-card__label">Tylko dla zalogowanych</div>
        <div class="kpi-card__value num">${counts.membersOnly}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-card__label">Ważne (pasek w panelu)</div>
        <div class="kpi-card__value num" style="color:#7dd3fc;">${importantCount}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-card__label">Przypięte na górze</div>
        <div class="kpi-card__value num">${counts.pinned}</div>
      </div>
    </div>

    ${
      formOpen
        ? `<section class="card" style="margin-bottom:20px;" aria-labelledby="ann-form-title">
            <div class="card__header">
              <div>
                <h2 id="ann-form-title" class="card__title">${editing ? 'Edytuj ogłoszenie' : 'Dodaj nowe ogłoszenie'}</h2>
                <p class="card__sub">Zdjęcie i załączniki są opcjonalne — możesz opublikować sam tekst albo dołączyć uchwałę PDF.</p>
              </div>
              <button type="button" id="ann-cancel-form-btn" class="btn btn--ghost btn--sm">Anuluj</button>
            </div>
            <form id="ann-form" class="stack-lg" style="gap:14px;" novalidate>
              <div class="alert alert--error" id="ann-form-error" hidden></div>

              <div class="ann-form-grid">
                <div class="field">
                  <label for="ann-title">Tytuł ogłoszenia *</label>
                  <input id="ann-title" name="title" type="text" class="input" maxlength="160" required placeholder="np. Przegląd instalacji gazowej lub Uchwała nr 4/2026" value="${escapeHtml(editing?.title || '')}" />
                </div>
                <div class="field">
                  <label for="ann-category">Kategoria</label>
                  <select id="ann-category" name="category" class="select">
                    ${CATEGORY_OPTIONS.map(
                      (o) => `<option value="${o.value}" ${(editing?.category || 'ogloszenie') === o.value ? 'selected' : ''}>${o.label}</option>`
                    ).join('')}
                  </select>
                </div>
              </div>

              <div class="ann-visibility-row">
                <label class="ann-vis-option ${(editing?.visibility || 'public') === 'public' ? 'is-selected' : ''}">
                  <input type="radio" name="visibility" value="public" ${(editing?.visibility || 'public') === 'public' ? 'checked' : ''} />
                  <div>
                    <strong>Publiczne — dla wszystkich</strong>
                    <span>Widoczne w całości na stronie głównej i w Panelu Mieszkańca.</span>
                  </div>
                </label>
                <label class="ann-vis-option ${editing?.visibility === 'members_only' ? 'is-selected' : ''}">
                  <input type="radio" name="visibility" value="members_only" ${editing?.visibility === 'members_only' ? 'checked' : ''} />
                  <div>
                    <strong>Tylko dla zalogowanych (kłódka)</strong>
                    <span>Na stronie głównej wpis jest rozmyty z kłódką — prawdziwa treść i pliki wysyłane są dopiero po zalogowaniu.</span>
                  </div>
                </label>
              </div>

              <div class="field">
                <label for="ann-content">Treść ogłoszenia *</label>
                <textarea id="ann-content" name="content" class="textarea" rows="5" maxlength="8000" required placeholder="Wpisz szczegóły ogłoszenia, termin, ważne informacje…">${escapeHtml(editing?.content || '')}</textarea>
              </div>

              <div class="ann-form-grid">
                <div class="field">
                  <label for="ann-image">Zdjęcie (opcjonalne · JPG, PNG, WEBP, GIF, maks. 8 MB)</label>
                  <input id="ann-image" name="image" type="file" accept="image/jpeg,image/png,image/webp,image/gif" class="input" />
                  <div id="ann-image-preview" class="ann-img-preview-wrap">
                    ${
                      editing?.imageUrl
                        ? `<div class="ann-existing-img">
                            <img src="${escapeHtml(editing.imageUrl)}" alt="Obecne zdjęcie" />
                            <label style="display:flex;align-items:center;gap:6px;font-size:0.82rem;color:var(--text-muted);cursor:pointer;">
                              <input type="checkbox" name="removeImage" value="true" />
                              Usuń obecne zdjęcie
                            </label>
                          </div>`
                        : ''
                    }
                  </div>
                </div>

                <div class="field">
                  <label for="ann-attachments">Załączniki / uchwały (opcjonalne · PDF, DOC, XLS, obrazy, maks. 5 plików)</label>
                  <input id="ann-attachments" name="attachments" type="file" multiple accept=".pdf,.doc,.docx,.xls,.xlsx,.csv,.txt,.odt,.jpg,.jpeg,.png,.webp,.gif" class="input" />
                  ${
                    editing?.attachments?.length
                      ? `<div class="stack-lg" style="gap:6px;margin-top:8px;">
                          ${editing.attachments
                            .map(
                              (att) => `<label class="ann-existing-att">
                                <input type="checkbox" name="removeAttachmentIds" value="${escapeHtml(att.id)}" />
                                <span>Usuń: <strong>${escapeHtml(att.originalName)}</strong> (${formatBytes(att.size)})</span>
                              </label>`
                            )
                            .join('')}
                        </div>`
                      : ''
                  }
                </div>
              </div>

              <div class="ann-flags-stack">
                <label class="ann-important-toggle ${editing?.important ? 'is-checked' : ''}">
                  <input type="checkbox" id="ann-important-cb" name="important" ${editing?.important ? 'checked' : ''} />
                  <div>
                    <strong>Ważne ogłoszenie — wyświetl pasek u góry w Panelu Mieszkańca</strong>
                    <span>Po zalogowaniu mieszkaniec zobaczy niebieski pasek, otworzy treść ogłoszenia lub uchwały w okienku i potwierdzi zapoznanie. Dopiero wtedy pasek zniknie.</span>
                  </div>
                </label>

                ${
                  editing?.important
                    ? `<label style="display:inline-flex;align-items:center;gap:8px;font-size:0.86rem;cursor:pointer;color:var(--text-muted);margin-left:4px;">
                        <input type="checkbox" name="resetAcknowledgements" />
                        Wymuś ponowne potwierdzenie przez mieszkańców (po istotnej zmianie treści)
                      </label>`
                    : ''
                }

                <label style="display:inline-flex;align-items:center;gap:8px;font-size:0.9rem;cursor:pointer;color:#eef1f6;">
                  <input type="checkbox" name="pinned" ${editing?.pinned ? 'checked' : ''} />
                  Przypnij to ogłoszenie na samej górze tablicy
                </label>
              </div>

              <div class="action-group">
                <button type="submit" id="ann-submit-btn" class="btn btn--silver">
                  ${editing ? 'Zapisz zmiany' : 'Opublikuj na tablicy'}
                </button>
                <button type="button" id="ann-cancel-form-btn-2" class="btn btn--ghost">Anuluj</button>
              </div>
            </form>
          </section>`
        : ''
    }

    <div class="filter-tabs" role="tablist" aria-label="Filtruj ogłoszenia">
      <button type="button" class="filter-tab ${filter === 'all' ? 'is-active' : ''}" data-ann-filter="all">
        <span>Wszystkie</span><span class="sidenav__pill" style="margin-left:0;">${counts.total}</span>
      </button>
      <button type="button" class="filter-tab ${filter === 'important' ? 'is-active' : ''}" data-ann-filter="important">
        <span>Ważne</span><span class="sidenav__pill" style="margin-left:0;">${importantCount}</span>
      </button>
      <button type="button" class="filter-tab ${filter === 'public' ? 'is-active' : ''}" data-ann-filter="public">
        <span>Publiczne</span><span class="sidenav__pill" style="margin-left:0;">${counts.public}</span>
      </button>
      <button type="button" class="filter-tab ${filter === 'members_only' ? 'is-active' : ''}" data-ann-filter="members_only">
        <span>Tylko dla zalogowanych</span><span class="sidenav__pill" style="margin-left:0;">${counts.membersOnly}</span>
      </button>
    </div>

    ${
      visibleItems.length === 0
        ? `<div class="card"><div class="empty-state">Brak ogłoszeń w tej kategorii. Kliknij <strong>„+ Nowe ogłoszenie”</strong>, aby dodać pierwszy wpis.</div></div>`
        : `<div class="ann-admin-list">
            ${visibleItems
              .map(
                (a) => `
              <article class="card ann-admin-card ${a.pinned ? 'is-pinned' : ''} ${a.important ? 'is-important' : ''}">
                ${
                  a.imageUrl
                    ? `<img class="ann-admin-thumb" src="${escapeHtml(a.imageUrl)}" alt="${escapeHtml(a.title)}" loading="lazy" />`
                    : ''
                }
                <div class="ann-admin-body">
                  <div class="ticket-card__badges">
                    ${a.important ? '<span class="badge badge--important">Ważne · pasek</span>' : ''}
                    <span class="badge ${a.visibility === 'members_only' ? 'badge--warn' : 'badge--positive'}">
                      ${a.visibility === 'members_only' ? 'Tylko dla zalogowanych' : 'Publiczne'}
                    </span>
                    <span class="badge">${escapeHtml(a.categoryLabel || 'Ogłoszenie')}</span>
                    ${a.pinned ? '<span class="badge badge--info">Przypięte</span>' : ''}
                    <span style="font-size:0.78rem;color:var(--text-dim);" class="num">${formatDateTime(a.createdAt)}</span>
                  </div>
                  <h2 class="ann-admin-title">${escapeHtml(a.title)}</h2>
                  <p class="ann-admin-text">${escapeHtml(a.content)}</p>
                  ${
                    a.attachments?.length
                      ? `<div class="ann-att-list">
                          ${a.attachments
                            .map(
                              (att) => `<a class="ann-att-pill" href="${escapeHtml(att.url)}" target="_blank" rel="noopener">📎 ${escapeHtml(att.originalName)} (${formatBytes(att.size)})</a>`
                            )
                            .join('')}
                        </div>`
                      : ''
                  }
                  <div class="ann-admin-actions">
                    <div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px;">
                      <span style="font-size:0.78rem;color:var(--text-dim);">Autor: ${escapeHtml(a.authorName || 'Zarząd')}</span>
                      ${
                        a.important
                          ? `<button type="button" class="btn btn--ghost btn--xs ann-ack-stat-btn" data-ann-acks="${escapeHtml(a.id)}">
                              Zapoznało się: <strong class="num">${a.acknowledgedCount ?? 0} / ${a.totalResidentsCount ?? 0}</strong>
                            </button>`
                          : ''
                      }
                    </div>
                    <div class="action-group">
                      <button type="button" class="btn btn--ghost btn--xs" data-ann-important="${escapeHtml(a.id)}">${a.important ? 'Zdejmij pasek' : 'Oznacz jako ważne'}</button>
                      <button type="button" class="btn btn--ghost btn--xs" data-ann-pin="${escapeHtml(a.id)}">${a.pinned ? 'Odepnij' : 'Przypnij'}</button>
                      <button type="button" class="btn btn--ghost btn--xs" data-ann-edit="${escapeHtml(a.id)}">Edytuj</button>
                      <button type="button" class="btn btn--danger btn--xs" data-ann-delete="${escapeHtml(a.id)}">Usuń</button>
                    </div>
                  </div>
                </div>
              </article>`
              )
              .join('')}
          </div>`
    }
    <div id="ann-ack-modal-host"></div>
  `;

  container.querySelector('#ann-toggle-form-btn')?.addEventListener('click', () => {
    if (formOpen && !editing) {
      state.announcementFormOpen = false;
    } else {
      state.editingAnnouncement = null;
      state.announcementFormOpen = true;
    }
    ctx.renderView();
  });

  const closeForm = () => {
    state.editingAnnouncement = null;
    state.announcementFormOpen = false;
    ctx.renderView();
  };
  container.querySelector('#ann-cancel-form-btn')?.addEventListener('click', closeForm);
  container.querySelector('#ann-cancel-form-btn-2')?.addEventListener('click', closeForm);

  container.querySelectorAll('[data-ann-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.announcementsFilter = btn.dataset.annFilter;
      ctx.renderView();
    });
  });

  container.querySelectorAll('input[name="visibility"]').forEach((radio) => {
    radio.addEventListener('change', () => {
      container.querySelectorAll('.ann-vis-option').forEach((lbl) => {
        const input = lbl.querySelector('input[type="radio"]');
        lbl.classList.toggle('is-selected', Boolean(input?.checked));
      });
    });
  });

  // Live preview of newly chosen photo
  const imgInput = container.querySelector('#ann-image');
  imgInput?.addEventListener('change', () => {
    const file = imgInput.files?.[0];
    const previewWrap = container.querySelector('#ann-image-preview');
    if (!previewWrap || !file) return;
    const url = URL.createObjectURL(file);
    previewWrap.innerHTML = `<div class="ann-existing-img"><img src="${url}" alt="Podgląd wybranego zdjęcia" /><span style="font-size:0.8rem;color:var(--text-muted);">${escapeHtml(file.name)} (${formatBytes(file.size)})</span></div>`;
  });

  const form = container.querySelector('#ann-form');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = container.querySelector('#ann-form-error');
    if (errBox) errBox.hidden = true;
    const submitBtn = container.querySelector('#ann-submit-btn');
    const fd = new FormData(form);
    const payload = new FormData();
    payload.append('title', String(fd.get('title') || '').trim());
    payload.append('content', String(fd.get('content') || '').trim());
    payload.append('category', String(fd.get('category') || 'ogloszenie'));
    payload.append('visibility', String(fd.get('visibility') || 'public'));
    payload.append('pinned', fd.get('pinned') === 'on' ? 'true' : 'false');
    payload.append('important', fd.get('important') === 'on' ? 'true' : 'false');
    if (fd.get('resetAcknowledgements') === 'on') {
      payload.append('resetAcknowledgements', 'true');
    }

    const imgFile = imgInput?.files?.[0];
    if (imgFile) payload.append('image', imgFile);
    if (fd.get('removeImage') === 'true') payload.append('removeImage', 'true');

    const removeAttIds = fd.getAll('removeAttachmentIds').map(String).filter(Boolean);
    if (removeAttIds.length > 0) {
      payload.append('removeAttachmentIds', JSON.stringify(removeAttIds));
    }

    const attInput = container.querySelector('#ann-attachments');
    if (attInput?.files) {
      for (const f of attInput.files) {
        payload.append('attachments', f);
      }
    }

    submitBtn.disabled = true;
    try {
      if (editing) {
        await api.updateAnnouncement(editing.id, payload);
        showToast({ title: 'Zaktualizowano ogłoszenie', variant: 'positive' });
      } else {
        await api.createAnnouncement(payload);
        showToast({ title: 'Opublikowano ogłoszenie', message: 'Jest już widoczne na tablicy.', variant: 'positive' });
      }
      state.editingAnnouncement = null;
      state.announcementFormOpen = false;
      await refreshData({ announcements: true });
    } catch (err) {
      if (errBox) {
        errBox.textContent = err.message;
        errBox.hidden = false;
      }
      submitBtn.disabled = false;
    }
  });

  const impCb = container.querySelector('#ann-important-cb');
  impCb?.addEventListener('change', () => {
    impCb.closest('.ann-important-toggle')?.classList.toggle('is-checked', impCb.checked);
  });

  container.querySelectorAll('[data-ann-important]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.annImportant;
      const item = items.find((a) => a.id === id);
      if (!item) return;
      btn.disabled = true;
      try {
        const fd = new FormData();
        fd.append('important', item.important ? 'false' : 'true');
        await api.updateAnnouncement(id, fd);
        await refreshData({ announcements: true });
        showToast({
          title: item.important ? 'Zdjęto pasek ważnego ogłoszenia' : 'Oznaczono jako ważne ogłoszenie',
          message: item.important ? '' : 'Mieszkańcy zobaczą niebieski pasek po zalogowaniu.',
          variant: 'positive',
        });
      } catch (err) {
        showToast({ title: 'Błąd', message: err.message, variant: 'negative' });
        btn.disabled = false;
      }
    });
  });

  const openAcknowledgementsModal = async (annId) => {
    const host = container.querySelector('#ann-ack-modal-host');
    if (!host) return;
    host.innerHTML = `
      <div class="modal-backdrop" id="ann-ack-backdrop" role="dialog" aria-modal="true" aria-label="Potwierdzenia zapoznania">
        <div class="modal-dialog" style="width:min(620px,100%);">
          <div class="modal-dialog__body" style="padding:36px;text-align:center;">
            <span class="spinner" aria-hidden="true"></span>
            <p style="margin:12px 0 0;color:var(--text-muted);">Ładowanie listy potwierdzeń…</p>
          </div>
        </div>
      </div>
    `;
    try {
      const data = await api.getAnnouncementAcknowledgements(annId);
      const closeModal = () => {
        host.innerHTML = '';
        document.removeEventListener('keydown', onEsc);
      };
      const onEsc = (e) => {
        if (e.key === 'Escape') closeModal();
      };
      document.addEventListener('keydown', onEsc);

      host.innerHTML = `
        <div class="modal-backdrop" id="ann-ack-backdrop" role="dialog" aria-modal="true" aria-labelledby="ann-ack-title">
          <div class="modal-dialog" style="width:min(660px,100%);">
            <div class="modal-dialog__head">
              <div style="min-width:0;flex:1;">
                <span class="badge badge--important">Potwierdzenia zapoznania</span>
                <h2 id="ann-ack-title" class="modal-dialog__title" style="margin-top:8px;">${escapeHtml(data.title || 'Ogłoszenie')}</h2>
                <p style="margin:4px 0 0;font-size:0.84rem;color:var(--text-muted);">
                  Potwierdziło <strong style="color:#fff;" class="num">${data.acknowledgedCount}</strong> z <strong style="color:#fff;" class="num">${data.totalResidentsCount}</strong> zweryfikowanych kont mieszkańców.
                </p>
              </div>
              <button type="button" class="icon-btn" id="ann-ack-close" aria-label="Zamknij">✕</button>
            </div>
            <div class="modal-dialog__body stack-lg" style="gap:16px;">
              <div>
                <h3 style="margin:0 0 8px;font-size:0.9rem;color:#6ee7b7;">Potwierdzili (${data.acknowledged.length})</h3>
                ${
                  data.acknowledged.length === 0
                    ? '<p style="margin:0;font-size:0.84rem;color:var(--text-dim);">Jeszcze żaden mieszkaniec nie potwierdził zapoznania.</p>'
                    : `<ul class="ann-ack-list">
                        ${data.acknowledged
                          .map(
                            (r) => `<li class="ann-ack-row">
                              <div>
                                <strong style="color:#fff;">${escapeHtml(r.fullName)}</strong>
                                ${r.apartments?.length ? `<span class="badge" style="margin-left:6px;">Lokal ${escapeHtml(r.apartments.join(', '))}</span>` : ''}
                              </div>
                              <span class="num" style="font-size:0.78rem;color:#6ee7b7;">✓ ${formatDateTime(r.acknowledgedAt)}</span>
                            </li>`
                          )
                          .join('')}
                      </ul>`
                }
              </div>

              <div>
                <h3 style="margin:0 0 8px;font-size:0.9rem;color:var(--text-muted);">Oczekują na potwierdzenie (${data.pending.length})</h3>
                ${
                  data.pending.length === 0
                    ? '<p style="margin:0;font-size:0.84rem;color:#6ee7b7;">Wszyscy zweryfikowani mieszkańcy potwierdzili zapoznanie.</p>'
                    : `<ul class="ann-ack-list">
                        ${data.pending
                          .map(
                            (r) => `<li class="ann-ack-row">
                              <div>
                                <strong style="color:#e5e9f0;">${escapeHtml(r.fullName)}</strong>
                                ${r.apartments?.length ? `<span class="badge" style="margin-left:6px;">Lokal ${escapeHtml(r.apartments.join(', '))}</span>` : ''}
                              </div>
                              <span style="font-size:0.78rem;color:var(--text-dim);">Niepotwierdzone</span>
                            </li>`
                          )
                          .join('')}
                      </ul>`
                }
              </div>
            </div>
          </div>
        </div>
      `;
      host.querySelector('#ann-ack-close')?.addEventListener('click', closeModal);
      host.querySelector('#ann-ack-backdrop')?.addEventListener('click', (e) => {
        if (e.target.id === 'ann-ack-backdrop') closeModal();
      });
    } catch (err) {
      host.innerHTML = '';
      showToast({ title: 'Błąd pobierania potwierdzeń', message: err.message, variant: 'negative' });
    }
  };

  container.querySelectorAll('[data-ann-acks]').forEach((btn) => {
    btn.addEventListener('click', () => openAcknowledgementsModal(btn.dataset.annAcks));
  });

  container.querySelectorAll('[data-ann-pin]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.annPin;
      const item = items.find((a) => a.id === id);
      if (!item) return;
      btn.disabled = true;
      try {
        const fd = new FormData();
        fd.append('pinned', item.pinned ? 'false' : 'true');
        await api.updateAnnouncement(id, fd);
        await refreshData({ announcements: true });
        showToast({
          title: item.pinned ? 'Odpięto ogłoszenie' : 'Przypięto ogłoszenie na górze',
          variant: 'positive',
        });
      } catch (err) {
        showToast({ title: 'Błąd', message: err.message, variant: 'negative' });
        btn.disabled = false;
      }
    });
  });

  container.querySelectorAll('[data-ann-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = items.find((a) => a.id === btn.dataset.annEdit);
      if (!item) return;
      state.editingAnnouncement = item;
      state.announcementFormOpen = true;
      ctx.renderView();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  });

  container.querySelectorAll('[data-ann-delete]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.annDelete;
      const item = items.find((a) => a.id === id);
      if (!item) return;
      if (!window.confirm(`Czy na pewno usunąć ogłoszenie „${item.title}” wraz z jego plikami?`)) {
        return;
      }
      btn.disabled = true;
      try {
        await api.deleteAnnouncement(id);
        await refreshData({ announcements: true });
        showToast({ title: 'Usunięto ogłoszenie', variant: 'positive' });
      } catch (err) {
        showToast({ title: 'Błąd usuwania', message: err.message, variant: 'negative' });
        btn.disabled = false;
      }
    });
  });
}
