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

const MANAGER_SUBMISSION_METHODS = [
  { value: 'paper', label: 'Kartka ze skrzynki' },
  { value: 'in_person', label: 'Osobiście w biurze' },
  { value: 'phone', label: 'Telefonicznie' },
  { value: 'other', label: 'Inny sposób' },
];

function getSubmissionMethodLabel(method, fallbackLabel = '') {
  if (fallbackLabel) return fallbackLabel;
  const found = MANAGER_SUBMISSION_METHODS.find((m) => m.value === method);
  return found ? found.label : 'Kartka ze skrzynki';
}

function parseMeterInputValue(raw) {
  const cleaned = String(raw ?? '').trim().replace(/\s+/g, '').replace(',', '.');
  if (!cleaned) return Number.NaN;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return Number.NaN;
  return Math.round(num * 1000) / 1000;
}

function getOrCreateAdminModalRoot() {
  let el = document.getElementById('admin-annual-modal-root');
  if (!el) {
    el = document.createElement('div');
    el.id = 'admin-annual-modal-root';
    document.body.appendChild(el);
  }
  return el;
}

function openUndoSubmissionModal({ apartmentCode, year, source, onConfirm }) {
  const modalRoot = getOrCreateAdminModalRoot();
  let busy = false;
  const isManager = source === 'manager_paper';

  const render = (errMsg = '') => {
    modalRoot.innerHTML = `
      <div class="modal-backdrop" id="admin-undo-backdrop" role="dialog" aria-modal="true" aria-labelledby="admin-undo-title">
        <div class="modal-dialog annual-modal" style="max-width:480px;">
          <div class="modal-dialog__head">
            <div>
              <p class="page-head__eyebrow" style="margin-bottom:4px;">Cofnięcie rozliczenia · Lokal ${escapeHtml(apartmentCode)}</p>
              <h2 id="admin-undo-title" class="card__title">Cofnąć i otworzyć ponownie?</h2>
              <p class="card__sub" style="margin-top:4px;">
                ${
                  isManager
                    ? `Wprowadzone przez zarządcę stany liczników dla lokalu <strong>${escapeHtml(apartmentCode)}</strong> za rok <strong>${year}</strong> zostaną usunięte. Będzie można wprowadzić je ponownie.`
                    : `Przesłane stany liczników dla lokalu <strong>${escapeHtml(apartmentCode)}</strong> za rok <strong>${year}</strong> zostaną usunięte, a mieszkaniec lub zarządca będzie mógł wprowadzić je ponownie.`
                }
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

function openManagerFillModal({ row, year, onSuccess }) {
  const modalRoot = getOrCreateAdminModalRoot();
  const requiredMeters = Array.isArray(row.requiredMeters) ? row.requiredMeters : [];
  if (requiredMeters.length === 0) return;

  let step = 'form'; // 'form' | 'confirm'
  let busy = false;
  let errorMsg = '';
  let submissionMethod = 'paper';
  let note = '';
  let confirmed = false;
  const rawValues = {};
  let parsedRows = [];
  let readingsPayload = {};

  let activeKeyHandler = null;
  const detachKeyHandler = () => {
    if (activeKeyHandler) {
      document.removeEventListener('keydown', activeKeyHandler);
      activeKeyHandler = null;
    }
  };

  const close = () => {
    if (busy) return;
    detachKeyHandler();
    modalRoot.innerHTML = '';
  };

  const render = () => {
    detachKeyHandler();
    activeKeyHandler = (e) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', activeKeyHandler);

    const methodLabel = getSubmissionMethodLabel(submissionMethod);
    const residentInfoHtml = row.hasResidentAccount && row.owner
      ? `Konto online: <strong style="color:#ffffff;">${escapeHtml(row.owner.fullName)}</strong> · Zapisanie wpisu od razu zamknie obowiązek w Panelu Mieszkańca.`
      : `<span class="badge badge--muted" style="margin-right:6px;">Brak konta online</span> Wpis na podstawie przekazanego odczytu (działa niezależnie od terminu okna).`;

    if (step === 'form') {
      modalRoot.innerHTML = `
        <div class="modal-backdrop" id="admin-paper-backdrop" role="dialog" aria-modal="true" aria-labelledby="admin-paper-title">
          <div class="modal-dialog annual-modal annual-modal--manager">
            <div class="modal-dialog__head">
              <div>
                <p class="page-head__eyebrow" style="margin-bottom:4px;">Wpis zarządcy · Krok 1 z 2</p>
                <h2 id="admin-paper-title" class="card__title" style="font-size:1.18rem;">
                  Wypełnij stany liczników za mieszkańca — lokal ${escapeHtml(row.apartmentCode)} (rok ${year})
                </h2>
                <p class="card__sub" style="margin-top:6px;">${residentInfoHtml}</p>
              </div>
              <button type="button" class="icon-btn" id="admin-paper-x" aria-label="Zamknij okno">×</button>
            </div>

            <div class="modal-dialog__body">
              <div id="admin-paper-error" class="alert alert--error" role="alert" style="margin-bottom:14px;" ${errorMsg ? '' : 'hidden'}>
                ${escapeHtml(errorMsg)}
              </div>

              <form id="admin-paper-form" class="stack-lg" style="gap:15px;" novalidate>
                <div class="annual-meters-grid">
                  ${requiredMeters
                    .map((meter, idx) => {
                      const inputId = `admin-paper-meter-${idx}`;
                      const currentVal = rawValues[meter.key] ?? '';
                      return `
                        <div class="annual-meter-field">
                          <div class="annual-meter-field__head">
                            <label for="${inputId}" class="annual-meter-field__label">${escapeHtml(meter.label)}</label>
                            <span class="prop-pill prop-pill--active">${escapeHtml(getMeterCategoryLabel(meter.type))}</span>
                          </div>
                          <div class="annual-input-wrap">
                            <input
                              id="${inputId}"
                              name="meter:${escapeHtml(meter.key)}"
                              data-admin-meter-key="${escapeHtml(meter.key)}"
                              type="text"
                              inputmode="decimal"
                              autocomplete="off"
                              class="input input--num annual-meter-input"
                              placeholder="np. ${meter.unit === 'm³' ? '128,4' : '1542,5'}"
                              value="${escapeHtml(String(currentVal))}"
                              required
                            />
                            <span class="annual-input-unit">${escapeHtml(meter.unit)}</span>
                          </div>
                          <span class="annual-meter-field__hint">
                            Stan na 31 grudnia ${year} (${escapeHtml(meter.unit)}). Akceptuje kropkę i przecinek.
                          </span>
                        </div>
                      `;
                    })
                    .join('')}
                </div>

                <div class="admin-paper-meta-grid">
                  <div class="field">
                    <label for="admin-paper-method" class="field__label">Sposób dostarczenia danych</label>
                    <select id="admin-paper-method" name="submissionMethod" class="select">
                      ${MANAGER_SUBMISSION_METHODS.map(
                        (m) =>
                          `<option value="${m.value}" ${m.value === submissionMethod ? 'selected' : ''}>${escapeHtml(m.label)}</option>`
                      ).join('')}
                    </select>
                  </div>

                  <div class="field">
                    <div style="display:flex;justify-content:space-between;align-items:baseline;gap:8px;">
                      <label for="admin-paper-note" class="field__label">Notatka zarządcy (opcjonalna)</label>
                      <span id="admin-paper-note-count" class="num" style="font-size:0.74rem;color:var(--text-dim);">${note.length} / 500</span>
                    </div>
                    <textarea
                      id="admin-paper-note"
                      name="note"
                      class="input admin-paper-textarea"
                      rows="2"
                      maxlength="500"
                      placeholder="np. Kartka ze skrzynki z 03.01, odczyt spisany czytelnie"
                    >${escapeHtml(note)}</textarea>
                  </div>
                </div>

                <label class="annual-confirm-check">
                  <input
                    type="checkbox"
                    id="admin-paper-confirm-check"
                    name="confirmed"
                    ${confirmed ? 'checked' : ''}
                  />
                  <span>
                    <strong>Potwierdzam, że dane zostały przepisane zgodnie z przekazanym odczytem mieszkańca</strong> (rok rozliczeniowy ${year}, lokal ${escapeHtml(row.apartmentCode)}).
                  </span>
                </label>

                <div class="annual-modal__footer">
                  <button type="button" class="btn btn--ghost" id="admin-paper-cancel">Anuluj</button>
                  <button type="submit" class="btn btn--silver" id="admin-paper-next">
                    Dalej — sprawdź dane
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      `;

      modalRoot.querySelector('#admin-paper-x')?.addEventListener('click', close);
      modalRoot.querySelector('#admin-paper-cancel')?.addEventListener('click', close);
      modalRoot.querySelector('#admin-paper-backdrop')?.addEventListener('click', (e) => {
        if (e.target.id === 'admin-paper-backdrop') close();
      });

      const form = modalRoot.querySelector('#admin-paper-form');
      form?.querySelectorAll('[data-admin-meter-key]').forEach((input) => {
        input.addEventListener('input', () => {
          rawValues[input.dataset.adminMeterKey] = input.value;
        });
      });

      const methodSelect = form?.querySelector('#admin-paper-method');
      methodSelect?.addEventListener('change', () => {
        submissionMethod = methodSelect.value || 'paper';
      });

      const noteInput = form?.querySelector('#admin-paper-note');
      const noteCount = modalRoot.querySelector('#admin-paper-note-count');
      noteInput?.addEventListener('input', () => {
        note = noteInput.value.slice(0, 500);
        if (noteCount) noteCount.textContent = `${note.length} / 500`;
      });

      const checkInput = form?.querySelector('#admin-paper-confirm-check');
      checkInput?.addEventListener('change', () => {
        confirmed = Boolean(checkInput.checked);
      });

      form?.addEventListener('submit', (e) => {
        e.preventDefault();
        const errBox = modalRoot.querySelector('#admin-paper-error');
        const showFormError = (msg, focusEl) => {
          errorMsg = msg;
          if (errBox) {
            errBox.textContent = msg;
            errBox.hidden = false;
          }
          focusEl?.focus();
        };

        const nextRows = [];
        const nextReadings = {};

        for (const meter of requiredMeters) {
          const input = form.querySelector(`[data-admin-meter-key="${CSS.escape(meter.key)}"]`);
          const raw = input?.value ?? '';
          rawValues[meter.key] = raw;
          const num = parseMeterInputValue(raw);
          if (!Number.isFinite(num)) {
            showFormError(
              `Podaj poprawną, nieujemną wartość (≥ 0) dla licznika: ${meter.label}.`,
              input
            );
            return;
          }
          nextReadings[meter.key] = num;
          nextRows.push({ meter, value: num });
        }

        if (!checkInput?.checked) {
          showFormError(
            'Zaznacz potwierdzenie, że dane zostały przepisane zgodnie z przekazanym odczytem mieszkańca.',
            checkInput
          );
          return;
        }

        parsedRows = nextRows;
        readingsPayload = nextReadings;
        confirmed = true;
        submissionMethod = methodSelect?.value || 'paper';
        note = String(noteInput?.value ?? '').trim().slice(0, 500);
        errorMsg = '';
        step = 'confirm';
        render();
      });

      return;
    }

    // Step 2: confirmation summary
    modalRoot.innerHTML = `
      <div class="modal-backdrop" id="admin-paper-backdrop" role="dialog" aria-modal="true" aria-labelledby="admin-paper-confirm-title">
        <div class="modal-dialog annual-modal annual-modal--manager">
          <div class="modal-dialog__head">
            <div>
              <p class="page-head__eyebrow" style="margin-bottom:4px;">Potwierdzenie przed zapisem · Krok 2 z 2</p>
              <h2 id="admin-paper-confirm-title" class="card__title" style="font-size:1.18rem;">
                Sprawdź przepisane stany — lokal ${escapeHtml(row.apartmentCode)} (rok ${year})
              </h2>
              <p class="card__sub" style="margin-top:4px;">
                Upewnij się, że przepisane wartości zgadzają się z odczytem mieszkańca. Po zapisaniu wpis pojawi się od razu w zestawieniu.
              </p>
            </div>
            <button type="button" class="icon-btn" id="admin-paper-x" aria-label="Zamknij okno" ${busy ? 'disabled' : ''}>×</button>
          </div>

          <div class="modal-dialog__body">
            ${
              errorMsg
                ? `<div class="alert alert--error" role="alert" style="margin-bottom:14px;">${escapeHtml(errorMsg)}</div>`
                : ''
            }

            <div class="annual-confirm-summary-meta">
              <div class="annual-confirm-summary-row">
                <span class="annual-confirm-summary-row__label">Lokal</span>
                <span class="annual-confirm-summary-row__val">
                  <strong style="color:#ffffff;">${escapeHtml(row.apartmentCode)}</strong>
                  ${
                    row.hasResidentAccount && row.owner
                      ? ` · ${escapeHtml(row.owner.fullName)}`
                      : ` · <span class="badge badge--muted">Brak konta online</span>`
                  }
                </span>
              </div>
              <div class="annual-confirm-summary-row">
                <span class="annual-confirm-summary-row__label">Sposób dostarczenia</span>
                <span class="annual-confirm-summary-row__val">
                  <span class="badge badge--manager">${escapeHtml(methodLabel)}</span>
                </span>
              </div>
              <div class="annual-confirm-summary-row">
                <span class="annual-confirm-summary-row__label">Notatka zarządcy</span>
                <span class="annual-confirm-summary-row__val">
                  ${note ? escapeHtml(note) : '<span style="color:var(--text-dim);">Brak notatki</span>'}
                </span>
              </div>
            </div>

            <div class="table-wrap" style="margin-top:14px;">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Licznik</th>
                    <th class="col-num">Przepisany stan (31 gru ${year})</th>
                  </tr>
                </thead>
                <tbody>
                  ${parsedRows
                    .map(
                      (r) => `
                    <tr>
                      <td>
                        <strong style="color:#ffffff;display:block;">${escapeHtml(r.meter.label)}</strong>
                        <span style="font-size:0.76rem;color:var(--text-dim);">${escapeHtml(getMeterCategoryLabel(r.meter.type))}</span>
                      </td>
                      <td class="col-num num" style="font-weight:700;font-size:1.02rem;color:#ffffff;">
                        ${escapeHtml(formatMeterValue(r.value, r.meter.unit))}
                      </td>
                    </tr>`
                    )
                    .join('')}
                </tbody>
              </table>
            </div>

            <div class="annual-modal__footer">
              <button type="button" class="btn btn--ghost" id="admin-paper-back" ${busy ? 'disabled' : ''}>
                Wróć i popraw
              </button>
              <button type="button" class="btn btn--silver" id="admin-paper-submit" ${busy ? 'disabled' : ''}>
                ${busy ? 'Zapisywanie…' : 'Zapisz stany liczników'}
              </button>
            </div>
          </div>
        </div>
      </div>
    `;

    modalRoot.querySelector('#admin-paper-x')?.addEventListener('click', close);
    modalRoot.querySelector('#admin-paper-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'admin-paper-backdrop') close();
    });
    modalRoot.querySelector('#admin-paper-back')?.addEventListener('click', () => {
      if (busy) return;
      errorMsg = '';
      step = 'form';
      render();
    });

    modalRoot.querySelector('#admin-paper-submit')?.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      errorMsg = '';
      render();
      try {
        const res = await api.submitAdminAnnualReadings(row.apartmentCode, {
          year,
          confirmed: true,
          submissionMethod,
          note,
          readings: readingsPayload,
        });
        detachKeyHandler();
        modalRoot.innerHTML = '';
        await onSuccess(res);
      } catch (err) {
        busy = false;
        errorMsg = err.message || 'Nie udało się zapisać stanów liczników.';
        render();
      }
    });
  };

  render();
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
    submittedByResidentCount: 0,
    submittedByManagerCount: 0,
  };
  const residentSubmittedCount = Number(summary.submittedByResidentCount ?? 0);
  const managerSubmittedCount = Number(summary.submittedByManagerCount ?? 0);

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
          String(row.owner?.email || '').toLowerCase().includes(q) ||
          String(row.submission?.submittedByName || '').toLowerCase().includes(q) ||
          String(row.submission?.note || '').toLowerCase().includes(q)
        );
      })
    : allRows;

  const progressPct =
    summary.totalWithMeters > 0
      ? Math.round((summary.submittedCount / summary.totalWithMeters) * 100)
      : 0;

  let windowCountdownHint = 'Okno dla mieszkańców czynne co roku od 31 grudnia do 6 stycznia. Zarządca może wprowadzać kartki w dowolnym terminie.';
  if (win?.phase === 'upcoming') {
    windowCountdownHint = `Start rozliczenia online za rok ${win.settlementYear} za: ${formatCountdown(win.msUntilStart)}. Zarządca może już wpisywać odczyty z kartek.`;
  } else if (win?.phase === 'open') {
    windowCountdownHint = `Aktywne okno online za rok ${win.settlementYear} · pozostało: ${formatCountdown(win.msUntilEnd)}.`;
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
      <section class="kpi-grid annual-kpi-grid" aria-label="Podsumowanie stanów liczników">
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
        <div class="kpi-card ${managerSubmittedCount > 0 ? 'kpi-card--manager' : ''}">
          <span class="kpi-card__label">Źródło odczytów (${activeYear})</span>
          <div class="kpi-source-split">
            <div class="kpi-source-row">
              <span class="kpi-source-dot kpi-source-dot--online" aria-hidden="true"></span>
              <span class="kpi-source-row__label">Online:</span>
              <strong class="num kpi-source-row__val">${residentSubmittedCount}</strong>
            </div>
            <div class="kpi-source-row">
              <span class="kpi-source-dot kpi-source-dot--manager" aria-hidden="true"></span>
              <span class="kpi-source-row__label">Z kartki / zarządca:</span>
              <strong class="num kpi-source-row__val">${managerSubmittedCount}</strong>
            </div>
          </div>
          <span class="kpi-card__hint">Podział na formularz online i wpisy biura</span>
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
              Przegląd lokali z przypisanymi licznikami za rok <strong>${activeYear}</strong>. Dla oczekujących lokali możesz wpisać stan z kartki za mieszkańca (również bez konta online i poza oknem).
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
            style="max-width:290px;"
            placeholder="Szukaj lokalu (np. 10/2), osoby lub notatki…"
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
                        <th>Status i źródło</th>
                        <th>Przesłane odczyty</th>
                        <th>Data wpisu</th>
                        <th style="text-align:right;">Akcje</th>
                      </tr>
                    </thead>
                    <tbody>
                      ${filteredRows
                        .map((row) => {
                          const sub = row.submission;
                          const isManagerEntry = sub?.source === 'manager_paper';
                          const hasAccount =
                            typeof row.hasResidentAccount === 'boolean'
                              ? row.hasResidentAccount
                              : Boolean(row.owner);

                          let statusCellHtml = '';
                          if (row.status === 'submitted' && sub) {
                            if (isManagerEntry) {
                              const methodLabel = getSubmissionMethodLabel(
                                sub.submissionMethod,
                                sub.submissionMethodLabel
                              );
                              statusCellHtml = `
                                <div class="reading-status-stack">
                                  <span class="badge badge--manager">Wprowadził zarządca · ${escapeHtml(methodLabel)}</span>
                                  <span class="reading-status-meta">Wpis: ${escapeHtml(sub.submittedByName || 'Zarządca')}</span>
                                </div>
                              `;
                            } else {
                              statusCellHtml = `
                                <div class="reading-status-stack">
                                  <span class="badge badge--positive">Wysłano online</span>
                                  <span class="reading-status-meta">Mieszkaniec${sub.submittedByName ? ` · ${escapeHtml(sub.submittedByName)}` : ''}</span>
                                </div>
                              `;
                            }
                          } else if (row.status === 'pending') {
                            statusCellHtml = `<span class="badge badge--warn">Oczekuje</span>`;
                          } else {
                            statusCellHtml = `
                              <div class="reading-status-stack">
                                <span class="badge">Brak liczników</span>
                                <span class="reading-status-meta">Najpierw skonfiguruj liczniki w zakładce <a href="#mieszkania" class="inline-link">Mieszkania</a>.</span>
                              </div>
                            `;
                          }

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
                              : `<span style="color:var(--text-dim);font-size:0.8rem;">Brak przypisanych liczników</span>`;

                          const readingsHtml = sub
                            ? `<ul class="meter-reading-list meter-reading-list--values">
                                ${(sub.readings || [])
                                  .map(
                                    (r) => `
                                  <li>
                                    <span class="meter-reading-list__lbl">${escapeHtml(r.label)}:</span>
                                    <strong class="num" style="color:${isManagerEntry ? '#93c5fd' : 'var(--positive)'};">${escapeHtml(formatMeterValue(r.value, r.unit))}</strong>
                                  </li>`
                                  )
                                  .join('')}
                              </ul>
                              ${
                                sub.note
                                  ? `<div class="reading-note" title="${escapeHtml(sub.note)}"><span class="reading-note__label">Notatka:</span> ${escapeHtml(sub.note)}</div>`
                                  : ''
                              }`
                            : `<span style="color:var(--text-dim);">—</span>`;

                          let actionCellHtml = `<span style="color:var(--text-dim);font-size:0.78rem;">—</span>`;
                          if (sub) {
                            actionCellHtml = `
                              <button
                                type="button"
                                class="btn btn--danger btn--xs"
                                data-undo-submission="${escapeHtml(sub.id)}"
                                data-undo-apt="${escapeHtml(row.apartmentCode)}"
                                data-undo-year="${sub.year}"
                                data-undo-source="${escapeHtml(sub.source || 'resident')}"
                              >
                                Cofnij / otwórz ponownie
                              </button>
                            `;
                          } else if (row.status === 'pending') {
                            actionCellHtml = `
                              <button
                                type="button"
                                class="btn btn--silver btn--xs"
                                data-fill-resident-apt="${escapeHtml(row.apartmentCode)}"
                              >
                                Wypełnij za mieszkańca
                              </button>
                            `;
                          } else if (row.status === 'no_meters') {
                            actionCellHtml = `
                              <a href="#mieszkania" class="btn btn--ghost btn--xs">
                                Zakładka Mieszkania
                              </a>
                            `;
                          }

                          return `
                            <tr data-reading-apt="${escapeHtml(row.apartmentCode)}">
                              <td>
                                <strong style="color:#ffffff;font-size:0.95rem;">${escapeHtml(row.apartmentCode)}</strong>
                                <div style="font-size:0.74rem;color:var(--text-dim);">Blok ${escapeHtml(row.block)} · kl. ${row.staircase}</div>
                              </td>
                              <td>
                                ${
                                  hasAccount && row.owner
                                    ? `<strong style="color:#ffffff;display:block;">${escapeHtml(row.owner.fullName)}</strong>
                                       <span style="font-size:0.76rem;color:var(--text-dim);">${escapeHtml(row.owner.email || row.owner.phone || '')}</span>`
                                    : `<span class="badge badge--muted">Brak konta online</span>`
                                }
                              </td>
                              <td>${metersHtml}</td>
                              <td>${statusCellHtml}</td>
                              <td>${readingsHtml}</td>
                              <td class="num" style="font-size:0.8rem;color:var(--text-muted);white-space:nowrap;">
                                ${sub ? formatDateTime(sub.submittedAt) : '—'}
                              </td>
                              <td style="text-align:right;white-space:nowrap;">
                                ${actionCellHtml}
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

  // Fill on behalf of resident (works regardless of online window & online account)
  container.querySelectorAll('[data-fill-resident-apt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const aptCode = btn.dataset.fillResidentApt;
      const row = allRows.find((r) => r.apartmentCode === aptCode);
      if (!row) return;
      openManagerFillModal({
        row,
        year: activeYear,
        onSuccess: async (res) => {
          await refreshData({ annualReadings: true });
          const methodLbl = getSubmissionMethodLabel(
            res?.submission?.submissionMethod,
            res?.submission?.submissionMethodLabel
          );
          showToast({
            title: `Zapisano stany liczników za lokal ${aptCode}`,
            message: `Rok ${activeYear} · ${methodLbl}.`,
            variant: 'positive',
          });
        },
      });
    });
  });

  // Undo / Reopen submission
  container.querySelectorAll('[data-undo-submission]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const submissionId = btn.dataset.undoSubmission;
      const apartmentCode = btn.dataset.undoApt;
      const year = btn.dataset.undoYear;
      const source = btn.dataset.undoSource || 'resident';
      openUndoSubmissionModal({
        apartmentCode,
        year,
        source,
        onConfirm: async () => {
          await api.deleteAdminAnnualReading(submissionId);
          await refreshData({ annualReadings: true });
          showToast({
            title: 'Cofnięto rozliczenie lokalu',
            message: `Lokal ${apartmentCode} (rok ${year}) został ponownie otwarty do wprowadzenia stanów.`,
            variant: 'info',
          });
        },
      });
    });
  });
}
