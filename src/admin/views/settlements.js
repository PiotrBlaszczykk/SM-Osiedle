import { api } from '../api.js';
import {
  computeStandardFees,
  escapeHtml,
  exportSettlementCsv,
  formatArea,
  formatDateTime,
  formatPLN,
  formatSignedPLN,
  recalculateSettlement,
} from '../calc.js';
import { renderAdminAnnualReadingsSection } from './annualReadingsSection.js';
import { renderAdminAnnualSettlementsSection } from './annualSettlementsSection.js';

const METHOD_LABELS = {
  excel: 'Excel (.xlsx/.xls)',
  csv: 'Plik CSV',
  pdf: 'Dokument PDF',
  ocr: 'Skan / obraz (OCR)',
  manual: 'Wpis ręczny',
};

function renderFeeCardsHtml(rate, prevRate) {
  if (!rate) return '<div class="empty-state">Brak stawek dla wybranego roku.</div>';
  const areas = [64.7, 78.5];

  return areas
    .map((area) => {
      const f = computeStandardFees(area, rate);
      const prevF = prevRate ? computeStandardFees(area, prevRate) : null;
      const diffMonthly = prevF ? f.monthly.total - prevF.monthly.total : null;
      const diffBadge =
        diffMonthly !== null && Math.abs(diffMonthly) >= 0.01
          ? `<span class="badge ${diffMonthly < 0 ? 'badge--positive' : 'badge--warn'}">${
              diffMonthly < 0 ? '−' : '+'
            }${formatPLN(Math.abs(diffMonthly))}/m vs ${prevRate.year}</span>`
          : `<span class="badge">Rok ${rate.year}</span>`;

      return `
        <div class="calc-box">
          <div class="calc-box__head">
            <span class="calc-box__area num">${formatArea(area)}</span>
            ${diffBadge}
          </div>
          <div class="calc-rows">
            <div class="calc-row">
              <span>Fundusz eksploatacyjny</span>
              <strong>${formatPLN(f.monthly.exploitation)}/m · ${formatPLN(f.annual.exploitation)}/rok</strong>
            </div>
            <div class="calc-row">
              <span>Fundusz remontowy</span>
              <strong>${formatPLN(f.monthly.renovation)}/m · ${formatPLN(f.annual.renovation)}/rok</strong>
            </div>
            <div class="calc-row">
              <span>Zaliczka na ogrzewanie</span>
              <strong>${formatPLN(f.monthly.heatingAdvance)}/m · ${formatPLN(f.annual.heatingAdvance)}/rok</strong>
            </div>
          </div>
          <div class="calc-total">
            <span class="calc-total__label">Stała opłata łącznie</span>
            <div class="calc-total__val">
              <strong>${formatPLN(f.monthly.total)} / mies.</strong>
              <span>${formatPLN(f.annual.totalAdvances)} / rok</span>
            </div>
          </div>
        </div>
      `;
    })
    .join('');
}

function renderSummaryKpisHtml(summary) {
  return `
    <div class="kpi-card">
      <span class="kpi-card__label">Rozliczane lokale</span>
      <span class="kpi-card__value">${summary.apartmentCount}</span>
      <span class="kpi-card__hint">Łącznie ${formatArea(summary.totalArea)}</span>
    </div>
    <div class="kpi-card">
      <span class="kpi-card__label">Suma zaliczek rocznych</span>
      <span class="kpi-card__value">${formatPLN(summary.totalAdvances)}</span>
      <span class="kpi-card__hint">Wpłacone wg stawek / pliku</span>
    </div>
    <div class="kpi-card">
      <span class="kpi-card__label">Koszt rzeczywisty</span>
      <span class="kpi-card__value">${formatPLN(summary.totalActualCost)}</span>
      <span class="kpi-card__hint">Z dokumentu i korekt</span>
    </div>
    <div class="kpi-card kpi-card--positive">
      <span class="kpi-card__label">Suma nadpłat (zwrotów)</span>
      <span class="kpi-card__value">+${formatPLN(summary.totalOverpayment)}</span>
      <span class="kpi-card__hint">Lokali z nadpłatą: ${summary.overpaymentCount}</span>
    </div>
    <div class="kpi-card kpi-card--negative">
      <span class="kpi-card__label">Suma niedopłat (dopłat)</span>
      <span class="kpi-card__value">−${formatPLN(summary.totalUnderpayment)}</span>
      <span class="kpi-card__hint">Lokali z niedopłatą: ${summary.underpaymentCount}</span>
    </div>
    <div class="kpi-card">
      <span class="kpi-card__label">Bilans netto</span>
      <span class="kpi-card__value" style="color:${
        summary.netBalance > 0 ? 'var(--positive)' : summary.netBalance < 0 ? 'var(--negative)' : '#ffffff'
      }">${formatSignedPLN(summary.netBalance)}</span>
      <span class="kpi-card__hint">Rozliczone na zero: ${summary.settledCount}</span>
    </div>
  `;
}

function renderStatusCellHtml(item) {
  if (item.status === 'nadplata') {
    return `
      <div class="balance-cell">
        <span class="balance-val balance-val--positive">${formatSignedPLN(item.balance)}</span>
        <span class="badge badge--positive">Nadpłata (zwrot)</span>
      </div>
    `;
  }
  if (item.status === 'niedoplata') {
    return `
      <div class="balance-cell">
        <span class="balance-val balance-val--negative">${formatSignedPLN(item.balance)}</span>
        <span class="badge badge--negative">Niedopłata (dopłata)</span>
      </div>
    `;
  }
  return `
    <div class="balance-cell">
      <span class="balance-val">0,00 zł</span>
      <span class="badge">Rozliczone</span>
    </div>
  `;
}

export function renderSettlements(container, ctx) {
  const { state, showToast, refreshData } = ctx;
  const { rates, settlements } = state;

  if (!state.selectedYear || !rates.some((r) => r.year === state.selectedYear)) {
    const has2025 = rates.find((r) => r.year === 2025);
    state.selectedYear = has2025 ? 2025 : rates[rates.length - 1]?.year || 2025;
  }

  const currentRate = rates.find((r) => r.year === state.selectedYear) || rates[0];
  const prevRate = rates.find((r) => r.year === (currentRate?.year || 0) - 1) || null;
  const draft = state.settlementDraft;

  const yearPillsHtml = rates
    .map(
      (r) => `
      <button
        type="button"
        class="year-pill ${r.year === state.selectedYear ? 'is-active' : ''}"
        data-select-year="${r.year}"
      >
        Rok ${r.year}
      </button>`
    )
    .join('');

  const activeSubTab = state.settlementsSubTab || 'pdf';
  const arSummary = state.annualReadings?.summary || null;
  const readingsPill = arSummary
    ? `${arSummary.submittedCount}/${arSummary.totalWithMeters}`
    : null;
  const pdfCov = state.annualSettlementsOverview?.coverage || null;
  const pdfPill = pdfCov
    ? `${pdfCov.uploadedCount}/${pdfCov.totalApartments || 72}`
    : null;

  const subTabsHtml = `
    <div class="subtab-bar" role="tablist" aria-label="Sekcje rozliczeń rocznych">
      <button
        type="button"
        role="tab"
        aria-selected="${activeSubTab === 'pdf'}"
        class="subtab-btn ${activeSubTab === 'pdf' ? 'is-active' : ''}"
        data-settlements-subtab="pdf"
      >
        <span>Rozliczenia roczne PDF (szyfrowane)</span>
        ${pdfPill !== null ? `<span class="subtab-btn__pill num">${pdfPill}</span>` : ''}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected="${activeSubTab === 'finance'}"
        class="subtab-btn ${activeSubTab === 'finance' ? 'is-active' : ''}"
        data-settlements-subtab="finance"
      >
        <span>Kalkulator stawek (XLSX / PNG)</span>
        ${settlements.length > 0 ? `<span class="subtab-btn__pill num">${settlements.length}</span>` : ''}
      </button>
      <button
        type="button"
        role="tab"
        aria-selected="${activeSubTab === 'readings'}"
        class="subtab-btn ${activeSubTab === 'readings' ? 'is-active' : ''}"
        data-settlements-subtab="readings"
      >
        <span>Stany liczników od mieszkańców (31 gru – 6 sty)</span>
        ${readingsPill !== null ? `<span class="subtab-btn__pill num">${readingsPill}</span>` : ''}
      </button>
    </div>
  `;

  const bindSubTabs = () => {
    container.querySelectorAll('[data-settlements-subtab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextTab = btn.dataset.settlementsSubtab;
        if (state.settlementsSubTab === nextTab) return;
        state.settlementsSubTab = nextTab;
        if (nextTab === 'readings' && !state.annualReadings) {
          refreshData({ annualReadings: true });
        } else if (nextTab === 'pdf' && !state.annualSettlementsOverview) {
          refreshData({ annualSettlements: true });
        } else {
          ctx.renderView();
        }
      });
    });
  };

  if (activeSubTab === 'pdf') {
    container.innerHTML = `
      <div class="page-head">
        <div>
          <p class="page-head__eyebrow">Moduł rozliczeń rocznych PDF · AES-256-GCM</p>
          <h1 class="page-head__title"><span class="silver-text">Rozliczenia roczne PDF (szyfrowane)</span></h1>
          <p class="page-head__sub">Wgrywaj indywidualne rozliczenia PDF dla wszystkich 72 lokali i kolejnych lat, przeglądaj szczegółowe zestawienia oraz udostępniaj je mieszkańcom w pełni zaszyfrowanej formie.</p>
        </div>
      </div>

      ${subTabsHtml}
      <div id="admin-annual-settlements-root"></div>
    `;
    bindSubTabs();
    const pdfRoot = container.querySelector('#admin-annual-settlements-root');
    if (pdfRoot) {
      renderAdminAnnualSettlementsSection(pdfRoot, ctx);
    }
    return;
  }

  if (activeSubTab === 'readings') {
    container.innerHTML = `
      <div class="page-head">
        <div>
          <p class="page-head__eyebrow">Moduł rozliczeń rocznych</p>
          <h1 class="page-head__title"><span class="silver-text">Rozliczenia roczne i stany liczników</span></h1>
          <p class="page-head__sub">Zbieraj roczne odczyty liczników od mieszkańców (31 grudnia – 6 stycznia), zarządzaj stawkami oraz importuj rozliczenia kosztów.</p>
        </div>
      </div>

      ${subTabsHtml}
      <div id="admin-annual-readings-root"></div>
    `;
    bindSubTabs();
    const readingsRoot = container.querySelector('#admin-annual-readings-root');
    if (readingsRoot) {
      renderAdminAnnualReadingsSection(readingsRoot, ctx);
    }
    return;
  }

  container.innerHTML = `
    <div class="page-head">
      <div>
        <p class="page-head__eyebrow">Moduł finansowy</p>
        <h1 class="page-head__title"><span class="silver-text">Rozliczenia roczne i stawki</span></h1>
        <p class="page-head__sub">Ustaw stawki roczne, wgraj arkusz Excel, CSV, PDF lub skan faktury i automatycznie wylicz nadpłaty oraz niedopłaty dla każdego mieszkania.</p>
      </div>
    </div>

    ${subTabsHtml}

    <div class="stack-lg">
      <!-- 1. Stawki roczne + kalkulator bazowy -->
      <section class="card" aria-labelledby="rates-section-title">
        <div class="card__header">
          <div>
            <h2 id="rates-section-title" class="card__title">1. Stawki na wybrany rok</h2>
            <p class="card__sub">Wybierz rok rozliczeniowy lub dodaj nowy. Zmiany stawek na żywo przeliczają opłaty dla lokali 64,7 m² i 78,5 m².</p>
          </div>
          <button type="button" class="btn btn--ghost btn--sm" id="toggle-add-year">
            + Dodaj nowy rok
          </button>
        </div>

        <div class="year-bar" role="tablist" aria-label="Wybór roku rozliczeniowego">
          ${yearPillsHtml}
        </div>

        <div id="add-year-panel" class="inline-panel" ${state.showAddYear ? '' : 'hidden'}>
          <form id="add-year-form" class="stack-lg" style="gap:12px;">
            <div class="rates-form-grid" style="grid-template-columns:repeat(4, minmax(0, 1fr));">
              <div class="field">
                <label for="new-year">Rok</label>
                <input id="new-year" name="year" type="number" min="2020" max="2050" class="input input--num" value="${
                  (rates[rates.length - 1]?.year || 2026) + 1
                }" required />
              </div>
              <div class="field">
                <label for="new-expl">Eksploatacyjny (zł/m²/m)</label>
                <input id="new-expl" name="exploitationFeePerSqm" type="number" step="0.01" min="0" class="input input--num" value="${
                  currentRate?.exploitationFeePerSqm ?? 2.5
                }" required />
              </div>
              <div class="field">
                <label for="new-reno">Remontowy (zł/lokal/m)</label>
                <input id="new-reno" name="renovationFundPerApt" type="number" step="0.01" min="0" class="input input--num" value="${
                  currentRate?.renovationFundPerApt ?? 100
                }" required />
              </div>
              <div class="field">
                <label for="new-heat">Ogrzewanie (zł/m²/m)</label>
                <input id="new-heat" name="heatingRatePerSqm" type="number" step="0.01" min="0" class="input input--num" value="${
                  currentRate?.heatingRatePerSqm ?? 6.75
                }" required />
              </div>
            </div>
            <div class="action-group">
              <button type="submit" class="btn btn--silver btn--sm">Utwórz rocznik stawek</button>
              <button type="button" class="btn btn--ghost btn--sm" id="cancel-add-year">Anuluj</button>
            </div>
          </form>
        </div>

        ${
          currentRate
            ? `<div class="split-rates" style="margin-bottom:0;">
                <form id="rate-edit-form" class="stack-lg" style="gap:14px;">
                  <div class="rates-form-grid">
                    <div class="field">
                      <label for="rate-expl">Fundusz eksploatacyjny<br /><span style="color:var(--text-dim);font-size:0.74rem;">zł / m² / mies.</span></label>
                      <input id="rate-expl" name="exploitationFeePerSqm" type="number" step="0.01" min="0" class="input input--num" value="${currentRate.exploitationFeePerSqm.toFixed(2)}" required />
                    </div>
                    <div class="field">
                      <label for="rate-reno">Fundusz remontowy<br /><span style="color:var(--text-dim);font-size:0.74rem;">zł / mieszkanie / mies.</span></label>
                      <input id="rate-reno" name="renovationFundPerApt" type="number" step="0.01" min="0" class="input input--num" value="${currentRate.renovationFundPerApt.toFixed(2)}" required />
                    </div>
                    <div class="field">
                      <label for="rate-heat">Ogrzewanie (zaliczka)<br /><span style="color:var(--text-dim);font-size:0.74rem;">zł / m² / mies.</span></label>
                      <input id="rate-heat" name="heatingRatePerSqm" type="number" step="0.01" min="0" class="input input--num" value="${currentRate.heatingRatePerSqm.toFixed(2)}" required />
                    </div>
                  </div>
                  <div class="field">
                    <label for="rate-notes">Notatka do stawek ${currentRate.year} (opcjonalnie)</label>
                    <input id="rate-notes" name="notes" type="text" class="input" value="${escapeHtml(currentRate.notes || '')}" placeholder="np. Uchwała Rady Nadzorczej…" />
                  </div>
                  <div class="action-row">
                    <span style="font-size:0.77rem;color:var(--text-dim);">Ostatnia aktualizacja: <span class="num">${formatDateTime(currentRate.updatedAt)}</span></span>
                    <button type="submit" id="save-rate-btn" class="btn btn--silver btn--sm">Zapisz stawki ${currentRate.year}</button>
                  </div>
                </form>

                <div>
                  <p style="margin:0 0 10px;font-size:0.82rem;font-weight:560;color:var(--text-muted);">
                    Kalkulacja bazowa — ile wynosi stała opłata miesięczna i roczna (${currentRate.year})
                  </p>
                  <div id="live-fee-cards" class="calc-compare">
                    ${renderFeeCardsHtml(currentRate, prevRate)}
                  </div>
                </div>
              </div>`
            : ''
        }
      </section>

      <!-- 2. Wgrywanie dokumentu -->
      <section class="card" aria-labelledby="upload-section-title">
        <div class="card__header">
          <div>
            <h2 id="upload-section-title" class="card__title">2. Wgraj dokument z kosztami (${state.selectedYear})</h2>
            <p class="card__sub">Obsługiwane formaty: Excel (<code>.xlsx</code>, <code>.xls</code>), <code>.csv</code>, <code>.pdf</code> oraz skany/zdjęcia (<code>.png</code>, <code>.jpg</code> — odczyt OCR).</p>
          </div>
          <div class="field" style="min-width:240px;">
            <label for="cost-scope-select">Zakres kosztów w dokumencie</label>
            <select id="cost-scope-select" class="select" style="height:38px;padding:6px 10px;">
              <option value="heating" ${state.costScope !== 'total' ? 'selected' : ''}>Tylko ogrzewanie (zaliczka CO)</option>
              <option value="total" ${state.costScope === 'total' ? 'selected' : ''}>Koszt całkowity (wszystkie opłaty)</option>
            </select>
          </div>
        </div>

        <div id="upload-error" class="alert alert--error" role="alert" style="margin-bottom:14px;" hidden></div>

        <div id="dropzone" class="dropzone ${state.isParsing ? 'is-loading' : ''}" role="button" tabindex="0" aria-label="Wybierz lub upuść plik do rozliczenia">
          <input id="settlement-file-input" type="file" accept=".xlsx,.xls,.csv,.pdf,.png,.jpg,.jpeg" hidden />
          ${
            state.isParsing
              ? `<div style="display:flex;flex-direction:column;align-items:center;gap:12px;">
                  <span class="spinner"></span>
                  <p class="dropzone__title">Analizuję dokument „${escapeHtml(state.parsingFileName || '')}”…</p>
                  <p class="dropzone__sub">Dla plików Excel i CSV trwa to ułamek sekundy. Przy skanach (OCR) rozpoznawanie tabeli może potrwać 3–8 sekund.</p>
                </div>`
              : `<div class="dropzone__icon" aria-hidden="true">
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.7">
                    <path d="M12 16V4m0 0-4 4m4-4 4 4" stroke-linecap="round" stroke-linejoin="round"/>
                    <path d="M4 16v2a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-2" stroke-linecap="round"/>
                  </svg>
                </div>
                <p class="dropzone__title">Przeciągnij plik tutaj lub kliknij, aby wybrać z dysku</p>
                <p class="dropzone__sub">Excel (.xlsx, .xls), CSV, PDF lub skan obrazu (.png, .jpg) — maks. 15 MB · aktywne stawki: <strong>Rok ${state.selectedYear}</strong></p>`
          }
        </div>

        <div class="sample-links">
          <span class="sample-links__label">Pliki testowe (${state.selectedYear}):</span>
          <a class="btn btn--ghost btn--xs" href="${api.getSampleUrl('xlsx', state.selectedYear)}" download>
            Pobierz przykład Excel (.xlsx)
          </a>
          <a class="btn btn--ghost btn--xs" href="${api.getSampleUrl('png', state.selectedYear)}" download>
            Pobierz przykład skanu (.png)
          </a>
          <a class="btn btn--ghost btn--xs" href="${api.getSampleUrl('csv', state.selectedYear)}" download>
            Pobierz CSV (.csv)
          </a>
        </div>
      </section>

      <!-- 3. Wyniki rozliczenia i korekta -->
      ${
        draft
          ? `<section class="card" id="settlement-results" aria-labelledby="results-title">
              <div class="card__header">
                <div>
                  <h2 id="results-title" class="card__title">3. Wyniki rozliczenia i korekta lokali</h2>
                  <p class="card__sub">
                    Plik: <strong>${escapeHtml(draft.fileName || 'Wpis ręczny')}</strong> ·
                    Rok stawek: <strong class="num">${draft.year}</strong> ·
                    Zakres: <strong>${draft.costScope === 'total' ? 'Koszt całkowity' : 'Ogrzewanie'}</strong>
                  </p>
                </div>
                <div class="action-group">
                  <span class="badge badge--info">${escapeHtml(METHOD_LABELS[draft.parseMethod] || draft.parseMethod)}</span>
                  ${
                    draft.ocrConfidence !== null && draft.ocrConfidence !== undefined
                      ? `<span class="badge ${draft.ocrConfidence >= 75 ? 'badge--positive' : 'badge--warn'}">Pewność OCR: ${Math.round(draft.ocrConfidence)}%</span>`
                      : ''
                  }
                  ${
                    draft.year !== state.selectedYear
                      ? `<button type="button" class="btn btn--ghost btn--xs" id="recalc-to-selected-year">Przelicz wg stawek ${state.selectedYear}</button>`
                      : ''
                  }
                </div>
              </div>

              ${
                Array.isArray(draft.warnings) && draft.warnings.length > 0
                  ? `<div class="alert alert--warn" style="margin-bottom:16px;">
                      <div>
                        <strong>Uwagi z odczytu dokumentu:</strong>
                        <ul style="margin:4px 0 0 18px;padding:0;">
                          ${draft.warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}
                        </ul>
                      </div>
                    </div>`
                  : ''
              }

              <div id="draft-kpi-grid" class="kpi-grid kpi-grid--6">
                ${renderSummaryKpisHtml(draft.summary)}
              </div>

              <div class="table-wrap" style="margin-bottom:16px;">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Lokal</th>
                      <th class="col-num">Metraż (m²)</th>
                      <th class="col-num">Zaliczka roczna</th>
                      <th class="col-num">Koszt rzeczywisty (zł)</th>
                      <th class="col-num">Nadpłata / Niedopłata</th>
                      <th style="width:44px;"></th>
                    </tr>
                  </thead>
                  <tbody id="draft-items-body">
                    ${draft.items
                      .map(
                        (item, idx) => `
                      <tr data-row-idx="${idx}">
                        <td>
                          <input
                            type="text"
                            class="input input--compact"
                            data-edit="apartment"
                            data-idx="${idx}"
                            value="${escapeHtml(item.apartment)}"
                            aria-label="Nazwa lokalu"
                            style="min-width:130px;"
                          />
                        </td>
                        <td class="col-num">
                          <div style="display:inline-flex;align-items:center;gap:6px;">
                            <input
                              type="number"
                              step="0.1"
                              min="1"
                              class="input input--compact input--num"
                              data-edit="area"
                              data-idx="${idx}"
                              value="${item.area.toFixed(1)}"
                              aria-label="Metraż lokalu w m2"
                              style="width:84px;"
                            />
                            <span style="color:var(--text-dim);font-size:0.78rem;">m²</span>
                          </div>
                        </td>
                        <td class="col-num" data-cell="advance">
                          <span>${formatPLN(item.paidAdvance)}</span>
                        </td>
                        <td class="col-num">
                          <input
                            type="number"
                            step="0.01"
                            min="0"
                            class="input input--compact input--num"
                            data-edit="actualCost"
                            data-idx="${idx}"
                            value="${item.actualCost.toFixed(2)}"
                            aria-label="Koszt rzeczywisty lokalu"
                            style="width:118px;margin-left:auto;"
                          />
                        </td>
                        <td class="col-num" data-cell="status">
                          ${renderStatusCellHtml(item)}
                        </td>
                        <td>
                          <button type="button" class="btn btn--ghost btn--xs" data-remove-row="${idx}" title="Usuń wiersz" aria-label="Usuń wiersz">×</button>
                        </td>
                      </tr>`
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>

              <div class="action-row" style="padding-top:4px;">
                <div class="action-group" style="flex:1;min-width:260px;">
                  <input
                    type="text"
                    id="draft-title-input"
                    class="input input--compact"
                    value="${escapeHtml(draft.title || `Rozliczenie roczne ${draft.year}`)}"
                    placeholder="Nazwa rozliczenia do zapisu"
                    style="max-width:340px;"
                  />
                  <button type="button" class="btn btn--ghost btn--sm" id="add-manual-row-btn">+ Dodaj lokal</button>
                </div>

                <div class="action-group">
                  <button type="button" class="btn btn--ghost btn--sm" id="clear-draft-btn">Zamknij podgląd</button>
                  <button type="button" class="btn btn--ghost btn--sm" id="export-draft-csv-btn">Eksportuj CSV</button>
                  <button type="button" class="btn btn--silver btn--sm" id="save-settlement-btn">Zapisz rozliczenie</button>
                </div>
              </div>
            </section>`
          : ''
      }

      <!-- 4. Zapisane rozliczenia -->
      <section class="card" aria-labelledby="saved-settlements-title">
        <div class="card__header">
          <div>
            <h2 id="saved-settlements-title" class="card__title">Zapisane rozliczenia (${settlements.length})</h2>
            <p class="card__sub">Historia zatwierdzonych rozliczeń z możliwością podglądu, ponownego przeliczenia lub eksportu do CSV.</p>
          </div>
        </div>

        ${
          settlements.length === 0
            ? `<div class="empty-state">Brak zapisanych rozliczeń. Wgraj plik powyżej i kliknij „Zapisz rozliczenie”.</div>`
            : `<div class="table-wrap">
                <table class="data-table">
                  <thead>
                    <tr>
                      <th>Tytuł i plik</th>
                      <th>Rok</th>
                      <th class="col-num">Lokale</th>
                      <th class="col-num">Nadpłaty (zwroty)</th>
                      <th class="col-num">Niedopłaty (dopłaty)</th>
                      <th class="col-num">Zapisano</th>
                      <th class="col-num">Akcje</th>
                    </tr>
                  </thead>
                  <tbody>
                    ${settlements
                      .map(
                        (s) => `
                      <tr>
                        <td>
                          <strong style="color:#ffffff;">${escapeHtml(s.title)}</strong>
                          <div style="font-size:0.77rem;color:var(--text-dim);">
                            ${escapeHtml(s.fileName || METHOD_LABELS[s.parseMethod] || s.parseMethod)} · ${
                          s.costScope === 'total' ? 'Koszt całkowity' : 'Ogrzewanie'
                        }
                          </div>
                        </td>
                        <td><span class="badge">${s.year}</span></td>
                        <td class="col-num">${s.summary?.apartmentCount ?? s.items?.length ?? 0}</td>
                        <td class="col-num" style="color:var(--positive);font-weight:560;">+${formatPLN(s.summary?.totalOverpayment ?? 0)}</td>
                        <td class="col-num" style="color:var(--negative);font-weight:560;">−${formatPLN(s.summary?.totalUnderpayment ?? 0)}</td>
                        <td class="col-num" style="color:var(--text-dim);font-size:0.8rem;">${formatDateTime(s.createdAt)}</td>
                        <td class="col-num">
                          <div class="action-group" style="justify-content:flex-end;">
                            <button type="button" class="btn btn--ghost btn--xs" data-view-settlement="${escapeHtml(s.id)}">Podgląd</button>
                            <button type="button" class="btn btn--ghost btn--xs" data-csv-settlement="${escapeHtml(s.id)}">CSV</button>
                            <button type="button" class="btn btn--danger btn--xs" data-del-settlement="${escapeHtml(s.id)}">Usuń</button>
                          </div>
                        </td>
                      </tr>`
                      )
                      .join('')}
                  </tbody>
                </table>
              </div>`
        }
      </section>
    </div>
  `;

  bindSubTabs();

  // --- Year switching ---
  container.querySelectorAll('[data-select-year]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedYear = Number(btn.dataset.selectYear);
      state.showAddYear = false;
      ctx.renderView();
    });
  });

  // --- Toggle Add Year ---
  const toggleAddYearBtn = container.querySelector('#toggle-add-year');
  const cancelAddYearBtn = container.querySelector('#cancel-add-year');
  toggleAddYearBtn?.addEventListener('click', () => {
    state.showAddYear = !state.showAddYear;
    ctx.renderView();
  });
  cancelAddYearBtn?.addEventListener('click', () => {
    state.showAddYear = false;
    ctx.renderView();
  });

  // --- Submit Add Year ---
  const addYearForm = container.querySelector('#add-year-form');
  addYearForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(addYearForm);
    try {
      const { rate } = await api.createRate({
        year: Number(fd.get('year')),
        exploitationFeePerSqm: Number(fd.get('exploitationFeePerSqm')),
        renovationFundPerApt: Number(fd.get('renovationFundPerApt')),
        heatingRatePerSqm: Number(fd.get('heatingRatePerSqm')),
      });
      state.selectedYear = rate.year;
      state.showAddYear = false;
      await refreshData({ rates: true });
      showToast({
        title: `Dodano stawki na rok ${rate.year}`,
        message: `Ogrzewanie: ${formatPLN(rate.heatingRatePerSqm)}/m²`,
        variant: 'positive',
      });
    } catch (err) {
      showToast({ title: 'Nie udało się dodać roku', message: err.message, variant: 'negative' });
    }
  });

  // --- Live Rate Editor & Save ---
  const rateForm = container.querySelector('#rate-edit-form');
  const liveFeeCards = container.querySelector('#live-fee-cards');
  if (rateForm && currentRate) {
    const updatePreview = () => {
      const fd = new FormData(rateForm);
      const previewRate = {
        ...currentRate,
        exploitationFeePerSqm: Number(fd.get('exploitationFeePerSqm')) || 0,
        renovationFundPerApt: Number(fd.get('renovationFundPerApt')) || 0,
        heatingRatePerSqm: Number(fd.get('heatingRatePerSqm')) || 0,
      };
      if (liveFeeCards) {
        liveFeeCards.innerHTML = renderFeeCardsHtml(previewRate, prevRate);
      }
    };

    rateForm.addEventListener('input', updatePreview);
    rateForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const saveBtn = container.querySelector('#save-rate-btn');
      const fd = new FormData(rateForm);
      saveBtn.disabled = true;
      try {
        const { rate } = await api.updateRate(currentRate.year, {
          exploitationFeePerSqm: Number(fd.get('exploitationFeePerSqm')),
          renovationFundPerApt: Number(fd.get('renovationFundPerApt')),
          heatingRatePerSqm: Number(fd.get('heatingRatePerSqm')),
          notes: String(fd.get('notes') || ''),
        });
        if (state.settlementDraft && state.settlementDraft.year === rate.year) {
          const recalculated = recalculateSettlement(
            state.settlementDraft.items,
            rate,
            state.settlementDraft.costScope
          );
          state.settlementDraft = {
            ...state.settlementDraft,
            rate,
            items: recalculated.items,
            summary: recalculated.summary,
          };
        }
        await refreshData({ rates: true });
        showToast({
          title: `Zapisano stawki na rok ${rate.year}`,
          message: `Eksploatacja ${rate.exploitationFeePerSqm.toFixed(2)} zł/m², remontowy ${rate.renovationFundPerApt.toFixed(2)} zł, ogrzewanie ${rate.heatingRatePerSqm.toFixed(2)} zł/m².`,
          variant: 'positive',
        });
      } catch (err) {
        showToast({ title: 'Błąd zapisu stawek', message: err.message, variant: 'negative' });
        saveBtn.disabled = false;
      }
    });
  }

  // --- Cost Scope ---
  const scopeSelect = container.querySelector('#cost-scope-select');
  scopeSelect?.addEventListener('change', () => {
    state.costScope = scopeSelect.value === 'total' ? 'total' : 'heating';
    if (state.settlementDraft) {
      const rate = rates.find((r) => r.year === state.settlementDraft.year) || currentRate;
      const recalculated = recalculateSettlement(
        state.settlementDraft.items,
        rate,
        state.costScope
      );
      state.settlementDraft = {
        ...state.settlementDraft,
        costScope: state.costScope,
        items: recalculated.items,
        summary: recalculated.summary,
      };
      ctx.renderView();
    }
  });

  // --- File Upload / Drag & Drop ---
  const dropzone = container.querySelector('#dropzone');
  const fileInput = container.querySelector('#settlement-file-input');
  const uploadError = container.querySelector('#upload-error');

  async function handleFileUpload(file) {
    if (!file) return;
    uploadError.hidden = true;
    state.isParsing = true;
    state.parsingFileName = file.name;
    ctx.renderView();

    try {
      const parsed = await api.parseSettlement(file, state.selectedYear, state.costScope || 'heating');
      state.isParsing = false;
      state.parsingFileName = '';
      state.settlementDraft = {
        ...parsed,
        title: `Rozliczenie ${parsed.year} — ${parsed.fileName || 'dokument'}`,
      };
      ctx.renderView();
      showToast({
        title: `Odczytano ${parsed.summary.apartmentCount} lokali`,
        message: `Metoda: ${METHOD_LABELS[parsed.parseMethod] || parsed.parseMethod}. Zweryfikuj dane i zapisz rozliczenie.`,
        variant: 'positive',
      });
      setTimeout(() => {
        document.getElementById('settlement-results')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    } catch (err) {
      state.isParsing = false;
      state.parsingFileName = '';
      ctx.renderView();
      const errBox = container.querySelector('#upload-error');
      if (errBox) {
        errBox.hidden = false;
        errBox.textContent = err.message || 'Nie udało się przeanalizować pliku.';
      }
      showToast({ title: 'Błąd odczytu pliku', message: err.message, variant: 'negative' });
    }
  }

  dropzone?.addEventListener('click', () => fileInput?.click());
  dropzone?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      fileInput?.click();
    }
  });
  fileInput?.addEventListener('change', () => {
    const file = fileInput.files?.[0];
    if (file) handleFileUpload(file);
  });
  dropzone?.addEventListener('dragover', (e) => {
    e.preventDefault();
    dropzone.classList.add('is-dragover');
  });
  dropzone?.addEventListener('dragleave', () => dropzone.classList.remove('is-dragover'));
  dropzone?.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('is-dragover');
    const file = e.dataTransfer?.files?.[0];
    if (file) handleFileUpload(file);
  });

  // --- Draft Live Editing ---
  if (draft) {
    const tbody = container.querySelector('#draft-items-body');
    const kpiGrid = container.querySelector('#draft-kpi-grid');
    const titleInput = container.querySelector('#draft-title-input');

    titleInput?.addEventListener('input', () => {
      draft.title = titleInput.value;
    });

    tbody?.addEventListener('input', (e) => {
      const target = e.target;
      if (!(target instanceof HTMLInputElement)) return;
      const field = target.dataset.edit;
      const idx = Number(target.dataset.idx);
      if (!field || !Number.isInteger(idx) || !draft.items[idx]) return;

      if (field === 'apartment') {
        draft.items[idx].apartment = target.value;
        return;
      }

      const numVal = Number(target.value.replace(',', '.'));
      if (!Number.isFinite(numVal) || numVal < 0) return;

      draft.items[idx][field] = numVal;
      if (field === 'area') {
        draft.items[idx].paidAdvanceSource = 'calculated';
      }

      const activeRate = rates.find((r) => r.year === draft.year) || currentRate;
      const recalculated = recalculateSettlement(draft.items, activeRate, draft.costScope);
      draft.items = recalculated.items;
      draft.summary = recalculated.summary;

      // Update row cells & KPI cards in place without losing focus
      const tr = tbody.querySelector(`tr[data-row-idx="${idx}"]`);
      if (tr) {
        const advCell = tr.querySelector('[data-cell="advance"]');
        const statusCell = tr.querySelector('[data-cell="status"]');
        if (advCell) advCell.innerHTML = `<span>${formatPLN(draft.items[idx].paidAdvance)}</span>`;
        if (statusCell) statusCell.innerHTML = renderStatusCellHtml(draft.items[idx]);
      }
      if (kpiGrid) {
        kpiGrid.innerHTML = renderSummaryKpisHtml(draft.summary);
      }
    });

    container.querySelectorAll('[data-remove-row]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.removeRow);
        draft.items.splice(idx, 1);
        const activeRate = rates.find((r) => r.year === draft.year) || currentRate;
        const recalculated = recalculateSettlement(draft.items, activeRate, draft.costScope);
        draft.items = recalculated.items;
        draft.summary = recalculated.summary;
        ctx.renderView();
      });
    });

    container.querySelector('#add-manual-row-btn')?.addEventListener('click', () => {
      const nextNum = draft.items.length + 1;
      draft.items.push({
        apartment: `Osiedle 1/${nextNum}`,
        area: 64.7,
        actualCost: 5200,
        paidAdvanceSource: 'calculated',
      });
      const activeRate = rates.find((r) => r.year === draft.year) || currentRate;
      const recalculated = recalculateSettlement(draft.items, activeRate, draft.costScope);
      draft.items = recalculated.items;
      draft.summary = recalculated.summary;
      ctx.renderView();
    });

    container.querySelector('#recalc-to-selected-year')?.addEventListener('click', () => {
      const targetRate = rates.find((r) => r.year === state.selectedYear);
      if (!targetRate) return;
      const rows = draft.items.map((item) => ({
        ...item,
        paidAdvanceSource: 'calculated',
      }));
      const recalculated = recalculateSettlement(rows, targetRate, draft.costScope);
      state.settlementDraft = {
        ...draft,
        year: targetRate.year,
        rate: targetRate,
        title: `Rozliczenie ${targetRate.year} — ${draft.fileName || 'korekta'}`,
        items: recalculated.items,
        summary: recalculated.summary,
      };
      ctx.renderView();
      showToast({
        title: `Przeliczono według stawek ${targetRate.year}`,
        message: `Nowy bilans netto: ${formatSignedPLN(recalculated.summary.netBalance)}`,
        variant: 'info',
      });
    });

    container.querySelector('#clear-draft-btn')?.addEventListener('click', () => {
      state.settlementDraft = null;
      ctx.renderView();
    });

    container.querySelector('#export-draft-csv-btn')?.addEventListener('click', () => {
      exportSettlementCsv(draft);
      showToast({ title: 'Wyeksportowano plik CSV', message: 'Plik został pobrany na dysk.', variant: 'positive' });
    });

    const saveSettlementBtn = container.querySelector('#save-settlement-btn');
    saveSettlementBtn?.addEventListener('click', async () => {
      if (!draft.items.length) {
        showToast({ title: 'Brak lokali', message: 'Dodaj co najmniej jeden lokal przed zapisem.', variant: 'negative' });
        return;
      }
      saveSettlementBtn.disabled = true;
      try {
        await api.saveSettlement({
          title: (titleInput?.value || draft.title || `Rozliczenie roczne ${draft.year}`).trim(),
          year: draft.year,
          costScope: draft.costScope,
          parseMethod: draft.parseMethod || 'manual',
          fileName: draft.fileName || '',
          items: draft.items,
        });
        await refreshData({ settlements: true });
        showToast({
          title: 'Rozliczenie zostało zapisane',
          message: `Zapisano rozliczenie dla ${draft.items.length} lokali (rok ${draft.year}).`,
          variant: 'positive',
        });
      } catch (err) {
        showToast({ title: 'Błąd zapisu rozliczenia', message: err.message, variant: 'negative' });
        saveSettlementBtn.disabled = false;
      }
    });
  }

  // --- Saved Settlements Actions ---
  container.querySelectorAll('[data-view-settlement]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const found = settlements.find((s) => s.id === btn.dataset.viewSettlement);
      if (!found) return;
      state.settlementDraft = {
        ...structuredClone(found),
        warnings: [],
        ocrConfidence: null,
      };
      state.selectedYear = found.year;
      ctx.renderView();
      setTimeout(() => {
        document.getElementById('settlement-results')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 60);
    });
  });

  container.querySelectorAll('[data-csv-settlement]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const found = settlements.find((s) => s.id === btn.dataset.csvSettlement);
      if (found) exportSettlementCsv(found);
    });
  });

  container.querySelectorAll('[data-del-settlement]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.delSettlement;
      btn.disabled = true;
      try {
        await api.deleteSettlement(id);
        await refreshData({ settlements: true });
        showToast({ title: 'Usunięto zapisane rozliczenie', message: 'Wpis został usunięty z historii.', variant: 'info' });
      } catch (err) {
        showToast({ title: 'Nie udało się usunąć', message: err.message, variant: 'negative' });
        btn.disabled = false;
      }
    });
  });
}
