import {
  computeRemainingMs,
  formatCountdown,
  formatMeterValue,
  getMeterCategoryLabel,
} from '../admin/annualHelpers.js';
import { escapeHtml, formatDateTime } from '../admin/calc.js';
import { residentApi } from './api.js';

export function renderAnnualBannerHtml({
  annualData,
  selectedApartmentNumber,
  fetchedAtMs,
}) {
  if (!annualData || !annualData.window) return '';
  const win = annualData.window;
  const list = annualData.apartments || [];
  const selectedAnnual =
    list.find((a) => a.apartmentCode === selectedApartmentNumber) || list[0] || null;

  // Determine which banner to show: prefer selected apartment if it needs attention, else any other owned apartment
  const activeAnnual =
    selectedAnnual && selectedAnnual.bannerType && selectedAnnual.bannerType !== 'none'
      ? selectedAnnual
      : list.find((a) => a.bannerType === 'green') ||
        list.find((a) => a.bannerType === 'orange') ||
        null;

  if (!activeAnnual || !activeAnnual.bannerType || activeAnnual.bannerType === 'none') {
    return '';
  }

  const remainingMs = computeRemainingMs(win, fetchedAtMs);
  const countdownText = formatCountdown(remainingMs);
  const year = win.settlementYear;
  const nextYear = year + 1;
  const isOtherApartment =
    selectedAnnual && activeAnnual.apartmentCode !== selectedAnnual.apartmentCode;
  const aptSuffix =
    list.length > 1 ? ` (lokal ${escapeHtml(activeAnnual.apartmentCode)})` : '';

  if (activeAnnual.bannerType === 'orange') {
    return `
      <div class="annual-banner annual-banner--orange" role="status" aria-live="polite" data-annual-banner="orange">
        <div class="annual-banner__inner">
          <div class="annual-banner__content">
            <span class="annual-banner__icon" aria-hidden="true">
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8">
                <circle cx="10" cy="10" r="7.5" />
                <path d="M10 6v4.3l2.6 1.7" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </span>
            <div class="annual-banner__text">
              <p class="annual-banner__title">
                Zbliża się rozliczenie roczne za rok ${year}${aptSuffix}
              </p>
              <p class="annual-banner__sub">
                Podawanie stanów liczników na dzień 31 grudnia rusza <strong>31 grudnia ${year}</strong> i potrwa do 6 stycznia ${nextYear}.
              </p>
            </div>
          </div>

          <div class="annual-banner__right">
            <div class="annual-countdown annual-countdown--orange">
              <span class="annual-countdown__label">Start za:</span>
              <strong class="annual-countdown__value num" data-annual-countdown>${escapeHtml(countdownText)}</strong>
            </div>
          </div>
        </div>
      </div>
    `;
  }

  if (activeAnnual.bannerType === 'green') {
    return `
      <div class="annual-banner annual-banner--green" role="status" aria-live="polite" data-annual-banner="green">
        <div class="annual-banner__inner">
          <div class="annual-banner__content">
            <span class="annual-banner__icon" aria-hidden="true">
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8">
                <path d="M10 2.8 17 6.5v7L10 17.2 3 13.5v-7L10 2.8Z" stroke-linejoin="round" />
                <path d="M7.2 10.2 9.2 12.2 13.2 8.2" stroke-linecap="round" stroke-linejoin="round" />
              </svg>
            </span>
            <div class="annual-banner__text">
              <p class="annual-banner__title">
                Trwa rozliczenie roczne za rok ${year} — podaj stany liczników${aptSuffix}
              </p>
              <p class="annual-banner__sub">
                Wprowadź odczyty liczników na dzień <strong>31 grudnia ${year}</strong>. Termin mija <strong>6 stycznia ${nextYear} o 23:59</strong>.
              </p>
            </div>
          </div>

          <div class="annual-banner__right">
            <div class="annual-countdown annual-countdown--green">
              <span class="annual-countdown__label">Pozostało:</span>
              <strong class="annual-countdown__value num" data-annual-countdown>${escapeHtml(countdownText)}</strong>
            </div>
            <button
              type="button"
              class="btn annual-banner__cta"
              id="annual-banner-scroll-btn"
              data-target-apt-id="${escapeHtml(isOtherApartment ? activeAnnual.apartmentId : '')}"
            >
              Wypełnij rozliczenie
            </button>
          </div>
        </div>
      </div>
    `;
  }

  return '';
}

function renderHistoryHtml(history) {
  if (!Array.isArray(history) || history.length === 0) return '';
  return `
    <div class="annual-history">
      <h3 class="annual-history__title">Historia przesłanych rozliczeń</h3>
      <div class="stack-lg" style="gap:10px;">
        ${history
          .map(
            (sub) => `
          <div class="annual-history-item">
            <div class="annual-history-item__head">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <strong style="color:#ffffff;">Rozliczenie za rok ${sub.year}</strong>
                ${
                  sub.source === 'manager_paper'
                    ? `<span class="badge badge--manager">Wpis spółdzielni · ${escapeHtml(sub.submissionMethodLabel || 'Kartka ze skrzynki')}</span>`
                    : `<span class="badge badge--positive">Wysłano online</span>`
                }
              </div>
              <span class="num" style="font-size:0.78rem;color:var(--text-dim);">${sub.source === 'manager_paper' ? 'Wprowadzono' : 'Wysłano'}: ${formatDateTime(sub.submittedAt)}</span>
            </div>
            ${
              sub.source === 'manager_paper' && (sub.submittedByName || sub.note)
                ? `<p style="margin:0 0 8px;font-size:0.78rem;color:var(--text-muted);">
                    ${sub.submittedByName ? `Wprowadził(a): <strong>${escapeHtml(sub.submittedByName)}</strong>` : ''}
                    ${sub.submittedByName && sub.note ? ' · ' : ''}
                    ${sub.note ? `Notatka: ${escapeHtml(sub.note)}` : ''}
                  </p>`
                : ''
            }
            <div class="annual-readings-chips">
              ${(sub.readings || [])
                .map(
                  (r) => `
                <span class="annual-reading-chip">
                  <span>${escapeHtml(r.label)}:</span>
                  <strong class="num">${escapeHtml(formatMeterValue(r.value, r.unit))}</strong>
                </span>`
                )
                .join('')}
            </div>
          </div>`
          )
          .join('')}
      </div>
    </div>
  `;
}

export function renderAnnualReadingsSectionHtml({
  annualData,
  apartment,
  draftValues = {},
  confirmChecked = false,
}) {
  if (!annualData || !annualData.window) {
    return `
      <section id="annual-readings-section" class="card annual-card" aria-labelledby="annual-section-title" style="margin-bottom:22px;">
        <div class="card__header">
          <div>
            <h2 id="annual-section-title" class="card__title">Rozliczenie roczne — stany liczników</h2>
            <p class="card__sub">Ładowanie danych rozliczenia rocznego…</p>
          </div>
        </div>
      </section>
    `;
  }

  const win = annualData.window;
  const year = win.settlementYear;
  const nextYear = year + 1;
  const aptAnnual =
    (annualData.apartments || []).find((a) => a.apartmentCode === apartment.number) || null;
  const requiredMeters = aptAnnual?.requiredMeters || [];
  const submission = aptAnnual?.submission || null;
  const history = aptAnnual?.history || [];

  let statusBadge = `<span class="badge">Poza oknem (31 gru – 6 sty)</span>`;
  if (submission) {
    statusBadge =
      submission.source === 'manager_paper'
        ? `<span class="badge badge--manager">Wprowadziła spółdzielnia (${year})</span>`
        : `<span class="badge badge--positive">Wysłano za rok ${year}</span>`;
  } else if (requiredMeters.length === 0) {
    statusBadge = `<span class="badge">Brak przypisanych liczników</span>`;
  } else if (win.phase === 'open') {
    statusBadge = `<span class="badge badge--positive">Otwarte do 6 sty ${nextYear}</span>`;
  } else if (win.phase === 'upcoming') {
    statusBadge = `<span class="badge badge--warn">Start: 31 grudnia ${year}</span>`;
  }

  let bodyHtml = '';

  if (requiredMeters.length === 0 && !submission) {
    bodyHtml = `
      <div class="annual-info-box">
        <p style="margin:0;color:var(--text);">
          Lokal <strong>${escapeHtml(apartment.number)}</strong> nie ma obecnie przypisanych dodatkowych liczników wymagających corocznego odczytu (garaż z licznikiem prądu, piwnica z osobnym licznikiem prądu lub działka z prądem/wodą).
        </p>
        <p style="margin:6px 0 0;font-size:0.82rem;color:var(--text-dim);">
          Coroczne podawanie stanów liczników na dzień 31 grudnia odbywa się od <strong>31 grudnia do 6 stycznia</strong>. Jeśli posiadasz licznik, którego tu nie widać, zgłoś to zarządcy.
        </p>
      </div>
      ${renderHistoryHtml(history)}
    `;
  } else if (submission) {
    const isManagerPaper = submission.source === 'manager_paper';
    const methodLabel = submission.submissionMethodLabel || 'Kartka ze skrzynki';
    const enteredBy = submission.submittedByName || 'Zarządca';
    bodyHtml = `
      <div class="annual-submitted-box ${isManagerPaper ? 'annual-submitted-box--manager' : ''}">
        <div class="annual-submitted-box__head">
          <div style="display:flex;align-items:center;gap:10px;">
            <span class="annual-check-circle ${isManagerPaper ? 'annual-check-circle--manager' : ''}" aria-hidden="true">✓</span>
            <div>
              <strong style="color:#ffffff;font-size:0.96rem;display:block;">
                ${
                  isManagerPaper
                    ? `Spółdzielnia wprowadziła Twoje stany liczników za rok ${year}`
                    : `Stany liczników za rok ${year} zostały przesłane online i potwierdzone`
                }
              </strong>
              <span style="font-size:0.8rem;color:var(--text-muted);">
                ${
                  isManagerPaper
                    ? `Metoda: <strong style="color:#e2e8f0;">${escapeHtml(methodLabel)}</strong> · Wprowadził(a): <strong style="color:#e2e8f0;">${escapeHtml(enteredBy)}</strong> · Data: <span class="num">${formatDateTime(submission.submittedAt)}</span> · Lokal ${escapeHtml(apartment.number)}`
                    : `Data wysłania: <span class="num">${formatDateTime(submission.submittedAt)}</span> · Lokal ${escapeHtml(apartment.number)}`
                }
              </span>
            </div>
          </div>
          ${
            isManagerPaper
              ? `<span class="badge badge--manager">Wpis spółdzielni</span>`
              : `<span class="badge badge--positive">Potwierdzone</span>`
          }
        </div>

        ${
          isManagerPaper && submission.note
            ? `<div class="annual-manager-note">
                <span class="annual-manager-note__label">Notatka ze spółdzielni:</span>
                <span>${escapeHtml(submission.note)}</span>
              </div>`
            : ''
        }

        <div class="table-wrap" style="margin-top:14px;">
          <table class="data-table">
            <thead>
              <tr>
                <th>Licznik</th>
                <th>Kategoria</th>
                <th class="col-num">${isManagerPaper ? `Zapisany stan (31 gru ${year})` : `Podany stan (31 gru ${year})`}</th>
              </tr>
            </thead>
            <tbody>
              ${(submission.readings || [])
                .map(
                  (r) => `
                <tr>
                  <td><strong style="color:#ffffff;">${escapeHtml(r.label)}</strong></td>
                  <td><span class="prop-pill">${escapeHtml(getMeterCategoryLabel(r.type))}</span></td>
                  <td class="col-num num" style="font-weight:700;color:${isManagerPaper ? '#93c5fd' : 'var(--positive)'};">${escapeHtml(formatMeterValue(r.value, r.unit))}</td>
                </tr>`
                )
                .join('')}
            </tbody>
          </table>
        </div>
      </div>
      ${renderHistoryHtml(history)}
    `;
  } else if (win.phase === 'open') {
    bodyHtml = `
      <div id="annual-readings-error" class="alert alert--error" role="alert" style="margin-bottom:14px;" hidden></div>

      <form id="annual-readings-form" class="stack-lg" style="gap:16px;" novalidate>
        <div class="annual-meters-grid">
          ${requiredMeters
            .map((meter, idx) => {
              const savedVal = draftValues[meter.key] ?? '';
              const inputId = `annual-meter-${idx}`;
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
                      data-meter-key="${escapeHtml(meter.key)}"
                      type="number"
                      step="any"
                      min="0"
                      inputmode="decimal"
                      class="input input--num annual-meter-input"
                      placeholder="np. ${meter.unit === 'm³' ? '128.4' : '1542.5'}"
                      value="${escapeHtml(String(savedVal))}"
                      required
                    />
                    <span class="annual-input-unit">${escapeHtml(meter.unit)}</span>
                  </div>
                  <span class="annual-meter-field__hint">Wpisz dokładny odczyt licznika na dzień 31 grudnia ${year} (${escapeHtml(meter.unit)}).</span>
                </div>
              `;
            })
            .join('')}
        </div>

        <label class="annual-confirm-check">
          <input
            type="checkbox"
            id="annual-confirm-checkbox"
            name="confirmAccuracy"
            ${confirmChecked ? 'checked' : ''}
          />
          <span>
            <strong>Potwierdzam zgodność podanych danych</strong> — wpisane powyżej stany liczników są zgodne ze stanem faktycznym na dzień <strong>31 grudnia ${year}</strong>.
          </span>
        </label>

        <div class="annual-form-actions">
          <span style="font-size:0.8rem;color:var(--text-dim);">
            Po kliknięciu „Potwierdź” zobaczysz jeszcze podsumowanie do ostatecznego sprawdzenia przed wysłaniem.
          </span>
          <button type="submit" id="annual-confirm-open-btn" class="btn btn--silver">
            Potwierdź
          </button>
        </div>
      </form>
      ${renderHistoryHtml(history)}
    `;
  } else {
    const infoMsg =
      win.phase === 'upcoming'
        ? `Rozliczenie roczne za rok <strong>${year}</strong> rozpocznie się <strong>31 grudnia ${year}</strong> i potrwa do <strong>6 stycznia ${nextYear}</strong>. W tym terminie odblokujemy tutaj formularz do wpisania poniższych liczników.`
        : `Okno podawania rocznych stanów liczników jest obecnie zamknięte. Odczyty na dzień 31 grudnia przyjmujemy co roku od <strong>31 grudnia do 6 stycznia</strong>.`;

    bodyHtml = `
      <div class="annual-info-box ${win.phase === 'upcoming' ? 'annual-info-box--warn' : ''}">
        <p style="margin:0;color:var(--text);">${infoMsg}</p>
      </div>

      <div style="margin-top:14px;">
        <p style="margin:0 0 8px;font-size:0.82rem;font-weight:600;color:var(--text-muted);">
          Liczniki przypisane do lokalu ${escapeHtml(apartment.number)} (wymagane w rozliczeniu rocznym):
        </p>
        <div class="prop-list">
          ${requiredMeters
            .map(
              (m) => `
            <div class="prop-item">
              <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                <strong style="color:#ffffff;">${escapeHtml(m.label)}</strong>
                <span class="prop-pill">${escapeHtml(getMeterCategoryLabel(m.type))}</span>
              </div>
              <span class="prop-pill prop-pill--active">Jednostka: ${escapeHtml(m.unit)}</span>
            </div>`
            )
            .join('')}
        </div>
      </div>

      ${renderHistoryHtml(history)}
    `;
  }

  return `
    <section
      id="annual-readings-section"
      class="card annual-card ${win.phase === 'open' && !submission && requiredMeters.length > 0 ? 'annual-card--open' : ''}"
      aria-labelledby="annual-section-title"
      style="margin-bottom:22px;"
    >
      <div class="card__header">
        <div>
          <h2 id="annual-section-title" class="card__title">
            Rozliczenie roczne — stany liczników (na 31 grudnia ${year})
          </h2>
          <p class="card__sub">
            Lokal ${escapeHtml(apartment.number)} · Termin dostarczania stanów: 31 grudnia – 6 stycznia.
          </p>
        </div>
        ${statusBadge}
      </div>

      ${bodyHtml}
    </section>
  `;
}

function openConfirmModal(modalRoot, { apartment, year, rows, onConfirm }) {
  if (!modalRoot) return;
  let submitting = false;

  const renderModal = (errorMsg = '') => {
    modalRoot.innerHTML = `
      <div class="modal-backdrop" id="annual-confirm-backdrop" role="dialog" aria-modal="true" aria-labelledby="annual-confirm-modal-title">
        <div class="modal-dialog annual-modal">
          <div class="modal-dialog__head">
            <div>
              <p class="page-head__eyebrow" style="margin-bottom:4px;">Potwierdzenie przed wysłaniem · Lokal ${escapeHtml(apartment.number)}</p>
              <h2 id="annual-confirm-modal-title" class="card__title" style="font-size:1.22rem;">
                Czy na pewno te dane są poprawne?
              </h2>
              <p class="card__sub" style="margin-top:4px;">
                Sprawdź dokładnie wpisane stany liczników na dzień 31 grudnia ${year}. Po wysłaniu dane trafią bezpośrednio do zarządcy.
              </p>
            </div>
            <button type="button" class="icon-btn" id="annual-confirm-x" aria-label="Zamknij okno" ${submitting ? 'disabled' : ''}>×</button>
          </div>

          <div class="modal-dialog__body">
            ${
              errorMsg
                ? `<div class="alert alert--error" role="alert" style="margin-bottom:12px;">${escapeHtml(errorMsg)}</div>`
                : ''
            }

            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Licznik</th>
                    <th class="col-num">Wpisany stan (31 gru ${year})</th>
                  </tr>
                </thead>
                <tbody>
                  ${rows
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
              <button type="button" class="btn btn--ghost" id="annual-confirm-back-btn" ${submitting ? 'disabled' : ''}>
                Wróć i popraw
              </button>
              <button type="button" class="btn btn--silver" id="annual-confirm-send-btn" ${submitting ? 'disabled' : ''}>
                ${submitting ? 'Wysyłanie…' : 'Tak, potwierdzam i wysyłam'}
              </button>
            </div>
          </div>
        </div>
      </div>
    `;

    const close = () => {
      if (submitting) return;
      modalRoot.innerHTML = '';
      document.removeEventListener('keydown', onKeyDown);
    };

    const onKeyDown = (e) => {
      if (e.key === 'Escape') close();
    };
    document.addEventListener('keydown', onKeyDown);

    modalRoot.querySelector('#annual-confirm-x')?.addEventListener('click', close);
    modalRoot.querySelector('#annual-confirm-back-btn')?.addEventListener('click', close);
    modalRoot.querySelector('#annual-confirm-backdrop')?.addEventListener('click', (e) => {
      if (e.target.id === 'annual-confirm-backdrop') close();
    });

    modalRoot.querySelector('#annual-confirm-send-btn')?.addEventListener('click', async () => {
      if (submitting) return;
      submitting = true;
      renderModal('');
      try {
        await onConfirm();
        document.removeEventListener('keydown', onKeyDown);
      } catch (err) {
        submitting = false;
        renderModal(err.message || 'Nie udało się wysłać stanów liczników.');
      }
    });
  };

  renderModal('');
}

export function openSuccessModal(modalRoot, { submission, apartmentNumber }) {
  if (!modalRoot || !submission) return;

  const close = () => {
    modalRoot.innerHTML = '';
    document.removeEventListener('keydown', onKeyDown);
  };
  const onKeyDown = (e) => {
    if (e.key === 'Escape') close();
  };
  document.addEventListener('keydown', onKeyDown);

  modalRoot.innerHTML = `
    <div class="modal-backdrop" id="annual-success-backdrop" role="dialog" aria-modal="true" aria-labelledby="annual-success-modal-title">
      <div class="modal-dialog annual-modal annual-modal--success">
        <div class="modal-dialog__head">
          <div style="display:flex;align-items:center;gap:12px;">
            <span class="annual-check-circle annual-check-circle--lg" aria-hidden="true">✓</span>
            <div>
              <h2 id="annual-success-modal-title" class="card__title" style="font-size:1.25rem;">
                Dane zostały wysłane
              </h2>
              <p class="card__sub" style="margin-top:3px;">
                Lokal ${escapeHtml(apartmentNumber)} · Rozliczenie roczne za rok ${submission.year} · <span class="num">${formatDateTime(submission.submittedAt)}</span>
              </p>
            </div>
          </div>
          <button type="button" class="icon-btn" id="annual-success-x" aria-label="Zamknij okno">×</button>
        </div>

        <div class="modal-dialog__body">
          <div class="alert alert--positive" style="margin-bottom:14px;">
            Dziękujemy! Twoje stany liczników na dzień 31 grudnia ${submission.year} zostały zapisane i przekazane do Panelu Zarządcy.
          </div>

          <div class="table-wrap">
            <table class="data-table">
              <thead>
                <tr>
                  <th>Licznik</th>
                  <th class="col-num">Przesłany stan</th>
                </tr>
              </thead>
              <tbody>
                ${(submission.readings || [])
                  .map(
                    (r) => `
                  <tr>
                    <td><strong style="color:#ffffff;">${escapeHtml(r.label)}</strong></td>
                    <td class="col-num num" style="font-weight:700;color:var(--positive);">
                      ${escapeHtml(formatMeterValue(r.value, r.unit))}
                    </td>
                  </tr>`
                  )
                  .join('')}
              </tbody>
            </table>
          </div>

          <div class="annual-modal__footer" style="justify-content:flex-end;">
            <button type="button" class="btn btn--silver" id="annual-success-close-btn">
              Zamknij
            </button>
          </div>
        </div>
      </div>
    </div>
  `;

  modalRoot.querySelector('#annual-success-x')?.addEventListener('click', close);
  modalRoot.querySelector('#annual-success-close-btn')?.addEventListener('click', close);
  modalRoot.querySelector('#annual-success-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'annual-success-backdrop') close();
  });
}

export function bindAnnualReadingsSection(
  container,
  {
    annualData,
    apartment,
    draftStore,
    modalRoot,
    onSubmitted,
    showToast,
  }
) {
  const form = container.querySelector('#annual-readings-form');
  if (!form || !annualData?.window) return;

  const win = annualData.window;
  const aptAnnual = (annualData.apartments || []).find(
    (a) => a.apartmentCode === apartment.number
  );
  const requiredMeters = aptAnnual?.requiredMeters || [];
  if (requiredMeters.length === 0) return;

  if (!draftStore[apartment.number]) {
    draftStore[apartment.number] = { values: {}, checked: false };
  }
  const aptDraft = draftStore[apartment.number];

  form.querySelectorAll('[data-meter-key]').forEach((input) => {
    input.addEventListener('input', () => {
      aptDraft.values[input.dataset.meterKey] = input.value;
    });
  });

  const checkbox = form.querySelector('#annual-confirm-checkbox');
  checkbox?.addEventListener('change', () => {
    aptDraft.checked = Boolean(checkbox.checked);
  });

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const errBox = container.querySelector('#annual-readings-error');
    if (errBox) {
      errBox.hidden = true;
      errBox.textContent = '';
    }

    const parsedRows = [];
    const readingsMap = {};

    for (const meter of requiredMeters) {
      const input = form.querySelector(`[data-meter-key="${CSS.escape(meter.key)}"]`);
      const raw = String(input?.value ?? '').trim().replace(',', '.');
      const num = raw === '' ? Number.NaN : Number(raw);
      if (!Number.isFinite(num) || num < 0) {
        if (errBox) {
          errBox.textContent = `Podaj poprawny, nieujemny stan dla licznika: ${meter.label}.`;
          errBox.hidden = false;
        }
        input?.focus();
        return;
      }
      const rounded = Math.round(num * 1000) / 1000;
      readingsMap[meter.key] = rounded;
      parsedRows.push({ meter, value: rounded });
    }

    if (!checkbox?.checked) {
      if (errBox) {
        errBox.textContent = `Zaznacz potwierdzenie, że podane stany liczników są zgodne ze stanem na dzień 31 grudnia ${win.settlementYear}.`;
        errBox.hidden = false;
      }
      checkbox?.focus();
      return;
    }

    openConfirmModal(modalRoot, {
      apartment,
      year: win.settlementYear,
      rows: parsedRows,
      onConfirm: async () => {
        const res = await residentApi.submitAnnualReadings(apartment.number, {
          confirmed: true,
          readings: readingsMap,
        });
        delete draftStore[apartment.number];
        await onSubmitted?.(res.submission, apartment.number);
        openSuccessModal(modalRoot, {
          submission: res.submission,
          apartmentNumber: apartment.number,
        });
        showToast?.({
          title: 'Stany liczników wysłane',
          message: `Zapisano rozliczenie za rok ${res.submission.year} dla lokalu ${apartment.number}.`,
          variant: 'positive',
        });
      },
    });
  });
}
