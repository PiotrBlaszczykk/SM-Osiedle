import {
  SIMULATED_DATE_PRESETS,
  detectActivePresetId,
  formatCountdown,
  formatMeterValue,
  formatWarsawDateTime,
  getMeterCategoryLabel,
  getPhaseMeta,
} from '../annualHelpers.js';
import { api } from '../api.js';
import { escapeHtml, formatDateTime } from '../calc.js';

function getOrCreateAdminModalRoot() {
  let el = document.getElementById('admin-annual-modal-root');
  if (!el) {
    el = document.createElement('div');
    el.id = 'admin-annual-modal-root';
    document.body.appendChild(el);
  }
  return el;
}

function openUndoSubmissionModal({ apartmentCode, year, onConfirm }) {
  const modalRoot = getOrCreateAdminModalRoot();
  let busy = false;

  const render = (errMsg = '') => {
    modalRoot.innerHTML = `
      <div class="modal-backdrop" id="admin-undo-backdrop" role="dialog" aria-modal="true" aria-labelledby="admin-undo-title">
        <div class="modal-dialog annual-modal" style="max-width:480px;">
          <div class="modal-dialog__head">
            <div>
              <p class="page-head__eyebrow" style="margin-bottom:4px;">Cofnięcie rozliczenia · Lokal ${escapeHtml(apartmentCode)}</p>
              <h2 id="admin-undo-title" class="card__title">Cofnąć i otworzyć ponownie?</h2>
              <p class="card__sub" style="margin-top:4px;">
                Przesłane stany liczników dla lokalu <strong>${escapeHtml(apartmentCode)}</strong> za rok <strong>${year}</strong> zostaną usunięte, a mieszkaniec będzie mógł wprowadzić je ponownie (jeśli okno jest otwarte).
              </p>
            </div>
            <button type="button" class="icon-btn" id="admin-undo-x" aria-label="Zamknij" ${busy ? 'disabled' : ''}>×</button>
          </div>
          <div class="modal-dialog__body">
            ${errMsg ? `<div class="alert alert--error" role="alert" style="margin-bottom:12px;">${escapeHtml(errMsg)}</div>` : ''}
            <div class="annual-modal__footer">
              <button type="button" class="btn btn--ghost" id="admin-undo-cancel" ${busy ? 'disabled' : ''}>Anuluj</button>
              <button type="button" class="btn btn--danger" id="admin-undo-confirm" ${busy ? 'disabled' : ''}>
                ${busy ? 'Cofanie…' : 'Tak, cofnij / otwórz ponownie'}
              </button>
            </div>
          </div>
        </div>
      </div>
    `;

    const close = () => {
      if (busy) return;
      modalRoot.innerHTML = '';
      document.removeEventListener('keydown', onKey);
    };
    const onKey = (e) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKey);

    modalRoot.querySelector('#admin-undo-x')?.addEventListener('click', close);
    modalRoot.querySelector('#admin-undo-cancel')?.addEventListener('click', close);
    modalRoot.querySelector('#admin-undo-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'admin-undo-backdrop') close();
    });
    modalRoot.querySelector('#admin-undo-confirm')?.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      render('');
      try {
        await onConfirm();
        document.removeEventListener('keydown', onKey);
        modalRoot.innerHTML = '';
      } catch (err) {
        busy = false;
        render(err.message || 'Nie udało się cofnąć rozliczenia.');
      }
    });
  };

  render('');
}

export function renderAdminAnnualReadingsSection(container, ctx) {
  const { state, showToast, refreshData } = ctx;
  const data = state.annualReadings;
  const win = data?.window || null;
  const activeYear = state.annualReadingsYear || data?.year || win?.settlementYear || 2026;
  const onlyWithMeters = state.annualReadingsOnlyWithMeters !== false;
  const searchQuery = String(state.annualReadingsSearch || '').trim();

  const summary = data?.summary || {
    totalApartments: 72,
    totalWithMeters: 0,
    submittedCount: 0,
    pendingCount: 0,
  };

  const phaseMeta = getPhaseMeta(win?.phase);
  const activePresetId = detectActivePresetId(win);

  const yearSet = new Set([2025, 2026, 2027]);
  if (win?.settlementYear) yearSet.add(win.settlementYear);
  if (activeYear) yearSet.add(activeYear);
  const yearOptions = Array.from(yearSet).sort((a, b) => b - a);

  const allRows = data?.apartments || [];
  const filteredRows = searchQuery
    ? allRows.filter((row) => {
        const q = searchQuery.toLowerCase();
        return (
          String(row.apartmentCode || '').toLowerCase().includes(q) ||
          String(row.owner?.fullName || '').toLowerCase().includes(q) ||
          String(row.owner?.email || '').toLowerCase().includes(q)
        );
      })
    : allRows;

  const progressPct =
    summary.totalWithMeters > 0
      ? Math.round((summary.submittedCount / summary.totalWithMeters) * 100)
      : 0;

  let windowCountdownHint = 'Okno czynne co roku od 31 grudnia do 6 stycznia.';
  if (win?.phase === 'upcoming') {
    windowCountdownHint = `Start rozliczenia za rok ${win.settlementYear} za: ${formatCountdown(win.msUntilStart)}`;
  } else if (win?.phase === 'open') {
    windowCountdownHint = `Aktywne okno za rok ${win.settlementYear} · pozostało: ${formatCountdown(win.msUntilEnd)}`;
  }

  container.innerHTML = `
    <div class="stack-lg">
      <!-- Symulacja daty (DEV) i status okna -->
      <section class="card" aria-labelledby="admin-sim-date-title">
        <div class="card__header" style="margin-bottom:14px;">
          <div>
            <h2 id="admin-sim-date-title" class="card__title">Symulacja daty (DEV) i okno rozliczenia rocznego</h2>
            <p class="card__sub">
              Aktualny czas systemu: <strong class="num" style="color:#ffffff;">${escapeHtml(formatWarsawDateTime(win?.now))}</strong>
              ${win?.isSimulated ? '<span class="badge badge--warn" style="margin-left:6px;">Tryb symulacji</span>' : '<span class="badge" style="margin-left:6px;">Czas rzeczywisty</span>'}
            </p>
          </div>
          <span class="badge ${phaseMeta.badgeClass}">${escapeHtml(phaseMeta.label)}</span>
        </div>

        <p style="margin:0 0 12px;font-size:0.84rem;color:var(--text-muted);">
          ${escapeHtml(windowCountdownHint)}
        </p>

        <div class="sim-date-presets" role="group" aria-label="Presety symulacji daty">
          ${SIMULATED_DATE_PRESETS.map((preset) => {
            const isActive = preset.id === activePresetId;
            return `
              <button
                type="button"
                class="sim-preset-btn sim-preset-btn--${preset.tone} ${isActive ? 'is-active' : ''}"
                data-admin-sim-preset="${escapeHtml(preset.id)}"
              >
                <span class="sim-preset-btn__dot" aria-hidden="true"></span>
                <span>${escapeHtml(preset.label)}</span>
              </button>
            `;
          }).join('')}
        </div>
      </section>

      <!-- Karty KPI -->
      <section class="kpi-grid" aria-label="Podsumowanie stanów liczników" style="grid-template-columns:repeat(3, minmax(0, 1fr));">
        <div class="kpi-card">
          <span class="kpi-card__label">Lokale z licznikami</span>
          <span class="kpi-card__value num">${summary.totalWithMeters}</span>
          <span class="kpi-card__hint">Spośród ${summary.totalApartments} lokali w spółdzielni</span>
        </div>
        <div class="kpi-card kpi-card--positive">
          <span class="kpi-card__label">Przesłane odczyty (${activeYear})</span>
          <span class="kpi-card__value num">${summary.submittedCount}</span>
          <span class="kpi-card__hint">${summary.totalWithMeters > 0 ? `${progressPct}% lokali z licznikami` : 'Brak lokali z licznikami'}</span>
        </div>
        <div class="kpi-card ${summary.pendingCount > 0 ? 'kpi-card--warn' : ''}">
          <span class="kpi-card__label">Oczekujące (${activeYear})</span>
          <span class="kpi-card__value num">${summary.pendingCount}</span>
          <span class="kpi-card__hint">Lokale wymagające podania stanów</span>
        </div>
      </section>

      <!-- Tabela przesłanych stanów -->
      <section class="card" aria-labelledby="admin-readings-table-title">
        <div class="card__header">
          <div>
            <h2 id="admin-readings-table-title" class="card__title">Stany liczników od mieszkańców (31 gru – 6 sty)</h2>
            <p class="card__sub">
              Przegląd lokali z przypisanymi licznikami (garaże, piwnice, działki) oraz przesłanych przez mieszkańców odczytów za rok <strong>${activeYear}</strong>.
            </p>
          </div>
          <div class="action-group">
            <select id="admin-readings-year-select" class="select" style="width:auto;min-width:118px;" aria-label="Wybierz rok rozliczenia">
              ${yearOptions
                .map(
                  (y) =>
                    `<option value="${y}" ${y === activeYear ? 'selected' : ''}>Rok ${y}</option>`
                )
                .join('')}
            </select>
            <button type="button" class="btn btn--ghost btn--sm" id="admin-readings-refresh-btn">Odśwież</button>
          </div>
        </div>

        <div class="readings-toolbar">
          <div class="seg-toggle" role="group" aria-label="Zakres wyświetlanych lokali">
            <button
              type="button"
              class="seg-toggle__btn ${onlyWithMeters ? 'is-active' : ''}"
              data-readings-filter="meters"
            >
              Tylko z licznikami (${summary.totalWithMeters})
            </button>
            <button
              type="button"
              class="seg-toggle__btn ${!onlyWithMeters ? 'is-active' : ''}"
              data-readings-filter="all"
            >
              Wszystkie lokale (${summary.totalApartments})
            </button>
          </div>

          <input
            type="search"
            id="admin-readings-search"
            class="input"
            style="max-width:280px;"
            placeholder="Szukaj lokalu (np. 10/2) lub właściciela…"
            value="${escapeHtml(searchQuery)}"
          />
        </div>

        ${
          !data
            ? `<div class="empty-state">Ładowanie danych stanów liczników…</div>`
            : filteredRows.length === 0
              ? `<div class="empty-state">
                  ${
                    searchQuery
                      ? `Brak lokali pasujących do frazy „${escapeHtml(searchQuery)}”.`
                      : 'Brak lokali z przypisanymi licznikami. Dodaj licznik w garażu, piwnicy lub działce w zakładce Mieszkania (72).'
                  }
                </div>`
              : `<div class="table-wrap">
                  <table class="data-table">
                    <thead>
                      <tr>
                        <th>Lokal</th>
                        <th>Właściciel</th>
                        <th>Przypisane liczniki</th>
                        <th>Status</th>
                        <th>Przesłane odczyty</th>
                        <th>Data wysłania</th>
                        <th style="text-align:right;">Akcje</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${filteredRows
                        .map((row) => {
                          const sub = row.submission;
                          const statusBadge =
                            row.status === 'submitted'
                              ? `<span class="badge badge--positive">Wysłano</span>`
                              : row.status === 'pending'
                                ? `<span class="badge badge--warn">Oczekuje</span>`
                                : `<span class="badge">Brak liczników</span>`;

                          const metersHtml =
                            row.requiredMeters.length > 0
                              ? `<ul class="meter-reading-list">
                                  ${row.requiredMeters
                                    .map(
                                      (m) => `
                                    <li>
                                      <span>${escapeHtml(m.label)}</span>
                                      <span class="prop-pill">${escapeHtml(m.unit)}</span>
                                    </li>`
                                    )
                                    .join('')}
                                </ul>`
                              : `<span style="color:var(--text-dim);font-size:0.8rem;">—</span>`;

                          const readingsHtml = sub
                            ? `<ul class="meter-reading-list meter-reading-list--values">
                                ${(sub.readings || [])
                                  .map(
                                    (r) => `
                                  <li>
                                    <span class="meter-reading-list__lbl">${escapeHtml(r.label)}:</span>
                                    <strong class="num" style="color:var(--positive);">${escapeHtml(formatMeterValue(r.value, r.unit))}</strong>
                                  </li>`
                                  )
                                  .join('')}
                              </ul>`
                            : `<span style="color:var(--text-dim);">—</span>`;

                          return `
                            <tr data-reading-apt="${escapeHtml(row.apartmentCode)}">
                              <td>
                                <strong style="color:#ffffff;font-size:0.95rem;">${escapeHtml(row.apartmentCode)}</strong>
                                <div style="font-size:0.74rem;color:var(--text-dim);">Blok ${escapeHtml(row.block)} · kl. ${row.staircase}</div>
                              </td>
                              <td>
                                ${
                                  row.owner
                                    ? `<strong style="color:#ffffff;display:block;">${escapeHtml(row.owner.fullName)}</strong>
                                       <span style="font-size:0.76rem;color:var(--text-dim);">${escapeHtml(row.owner.email || row.owner.phone || '')}</span>`
                                    : `<span style="color:var(--text-dim);font-size:0.82rem;">Brak konta</span>`
                                }
                              </td>
                              <td>${metersHtml}</td>
                              <td>${statusBadge}</td>
                              <td>${readingsHtml}</td>
                              <td class="num" style="font-size:0.8rem;color:var(--text-muted);white-space:nowrap;">
                                ${sub ? formatDateTime(sub.submittedAt) : '—'}
                              </td>
                              <td style="text-align:right;white-space:nowrap;">
                                ${
                                  sub
                                    ? `<button
                                        type="button"
                                        class="btn btn--danger btn--xs"
                                        data-undo-submission="${escapeHtml(sub.id)}"
                                        data-undo-apt="${escapeHtml(row.apartmentCode)}"
                                        data-undo-year="${sub.year}"
                                      >
                                        Cofnij / otwórz ponownie
                                      </button>`
                                    : `<span style="color:var(--text-dim);font-size:0.78rem;">—</span>`
                                }
                              </td>
                            </tr>
                          `;
                        })
                        .join('')}
                    </tbody>
                  </table>
                </div>`
        }
      </section>
    </div>
  `;

  // Bind simulated date presets
  container.querySelectorAll('[data-admin-sim-preset]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const preset = SIMULATED_DATE_PRESETS.find((p) => p.id === btn.dataset.adminSimPreset);
      if (!preset) return;
      btn.disabled = true;
      try {
        const res = await api.setAdminSimulatedDate(preset.value);
        if (res?.window?.settlementYear) {
          state.annualReadingsYear = res.window.settlementYear;
        }
        await refreshData({ annualReadings: true });
        showToast({
          title: 'Zaktualizowano symulację daty (DEV)',
          message: preset.label,
          variant: preset.tone === 'green' ? 'positive' : 'info',
        });
      } catch (err) {
        showToast({
          title: 'Błąd symulacji daty',
          message: err.message,
          variant: 'negative',
        });
        btn.disabled = false;
      }
    });
  });

  // Year change
  container.querySelector('#admin-readings-year-select')?.addEventListener('change', async (e) => {
    state.annualReadingsYear = Number.parseInt(e.target.value, 10);
    await refreshData({ annualReadings: true });
  });

  // Refresh button
  container.querySelector('#admin-readings-refresh-btn')?.addEventListener('click', async () => {
    await refreshData({ annualReadings: true });
    showToast({ title: 'Odświeżono stany liczników', variant: 'info', duration: 2400 });
  });

  // Filter toggle (onlyWithMeters vs all 72)
  container.querySelectorAll('[data-readings-filter]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const wantOnlyMeters = btn.dataset.readingsFilter === 'meters';
      if (state.annualReadingsOnlyWithMeters === wantOnlyMeters) return;
      state.annualReadingsOnlyWithMeters = wantOnlyMeters;
      await refreshData({ annualReadings: true });
    });
  });

  // Live search
  const searchInput = container.querySelector('#admin-readings-search');
  searchInput?.addEventListener('input', (e) => {
    const val = e.target.value;
    const pos = e.target.selectionStart;
    state.annualReadingsSearch = val;
    renderAdminAnnualReadingsSection(container, ctx);
    const nextInput = container.querySelector('#admin-readings-search');
    if (nextInput) {
      nextInput.focus();
      if (typeof pos === 'number') {
        nextInput.setSelectionRange(pos, pos);
      }
    }
  });

  // Undo / Reopen submission
  container.querySelectorAll('[data-undo-submission]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const submissionId = btn.dataset.undoSubmission;
      const apartmentCode = btn.dataset.undoApt;
      const year = btn.dataset.undoYear;
      openUndoSubmissionModal({
        apartmentCode,
        year,
        onConfirm: async () => {
          await api.deleteAdminAnnualReading(submissionId);
          await refreshData({ annualReadings: true });
          showToast({
            title: 'Cofnięto rozliczenie lokalu',
            message: `Lokal ${apartmentCode} (rok ${year}) może ponownie wysłać stany liczników.`,
            variant: 'info',
          });
        },
      });
    });
  });
}
