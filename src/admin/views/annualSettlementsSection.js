import { api } from '../api.js';
import { escapeHtml } from '../calc.js';
import {
  formatSettlementBytes,
  formatSettlementPln,
  formatSettlementSignedPln,
  getBalanceMeta,
  renderAnnualSettlementDashboardHtml,
} from '../../shared/annualSettlementUi.js';

const MAX_UPLOAD_FILES = 75;
const BATCH_CHUNK_SIZE = 8;

function ensurePdfState(state) {
  const defaults = {
    selectedYear: null,
    search: '',
    balanceFilter: 'all',
    selectedApt: null,
    aptHistory: null,
    aptHistoryForCode: null,
    aptSelectedYear: null,
    aptLoading: false,
    aptError: '',
    confirmDeleteId: null,
    deleting: false,
    uploaderOpen: false,
    files: [],
    yearOverride: '',
    overwrite: false,
    previewing: false,
    preview: null,
    uploading: false,
    uploadProgress: null,
    uploadReport: null,
    uploadError: '',
  };
  if (!state.annualSettlementsUi) {
    state.annualSettlementsUi = { ...defaults };
  } else {
    for (const [k, v] of Object.entries(defaults)) {
      if (state.annualSettlementsUi[k] === undefined) {
        state.annualSettlementsUi[k] = v;
      }
    }
  }
  return state.annualSettlementsUi;
}

function getFilteredRecords(records, { year, search, balanceFilter }) {
  const q = String(search || '').trim().toLowerCase();
  return (records || []).filter((r) => {
    if (year !== null && year !== undefined && Number(r.year) !== Number(year)) {
      return false;
    }
    const bal = getBalanceMeta(r.summary?.finalBalance, r.summary?.balanceStatus);
    if (balanceFilter && balanceFilter !== 'all' && bal.status !== balanceFilter) {
      return false;
    }
    if (q) {
      const hay = `${r.apartmentCode || ''} ${r.ownerName || ''} ${r.apartment?.address || ''}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function summarizeYearRecords(records, year) {
  const inYear = (records || []).filter((r) => year === null || Number(r.year) === Number(year));
  let over = 0;
  let under = 0;
  let settled = 0;
  for (const r of inYear) {
    const status = getBalanceMeta(r.summary?.finalBalance, r.summary?.balanceStatus).status;
    if (status === 'overpayment') over += 1;
    else if (status === 'underpayment') under += 1;
    else settled += 1;
  }
  return { total: inYear.length, over, under, settled };
}

function renderPreviewTableHtml(preview) {
  if (!preview || !Array.isArray(preview.items)) return '';
  return `
    <div class="stack-lg" style="gap:10px;margin-top:6px;">
      <div class="as-file-summary">
        <div>
          <strong style="color:#fff;">Podgląd parsera PDF (${preview.totalFiles} plików):</strong>
          <span class="badge badge--positive" style="margin-left:8px;">Poprawne: ${preview.validCount}</span>
          ${preview.existingCount > 0 ? `<span class="badge badge--warn" style="margin-left:6px;">Już istnieje: ${preview.existingCount}</span>` : ''}
          ${preview.invalidCount > 0 ? `<span class="badge badge--negative" style="margin-left:6px;">Błędy: ${preview.invalidCount}</span>` : ''}
        </div>
        <span style="font-size:0.78rem;color:var(--text-muted);">Dane nie zostały jeszcze zapisane — kliknij „Zaszyfruj i zapisz”, aby zatwierdzić.</span>
      </div>

      <div class="table-wrap">
        <table class="as-table">
          <thead>
            <tr>
              <th>Plik PDF</th>
              <th>Lokal</th>
              <th>Właściciel</th>
              <th class="col-num">Rok</th>
              <th class="col-num">Obciążenie D</th>
              <th class="col-num">Saldo końcowe</th>
              <th>Ostrzeżenia</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            ${preview.items
              .map((item) => {
                let statusBadge = `<span class="badge badge--positive">Nowy</span>`;
                if (!item.valid) {
                  statusBadge = `<span class="badge badge--negative">Błąd</span>`;
                } else if (item.alreadyExists) {
                  statusBadge = `<span class="badge badge--warn">Już istnieje</span>`;
                }

                const balVal = item.summary?.finalBalance;
                const balMeta = Number.isFinite(Number(balVal))
                  ? getBalanceMeta(balVal, item.summary?.balanceStatus)
                  : null;

                const warnList = [];
                if (item.error) warnList.push(item.error);
                if (item.valid && item.apartmentExists === false) {
                  warnList.push('Lokal nie istnieje w bazie 72 lokali.');
                }
                if (Array.isArray(item.warnings)) {
                  warnList.push(...item.warnings);
                }

                return `
                  <tr>
                    <td>
                      <div style="max-width:210px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;" title="${escapeHtml(item.filename || '')}">
                        <strong>${escapeHtml(item.filename || '—')}</strong>
                      </div>
                      <span style="font-size:0.74rem;color:var(--text-dim);">${formatSettlementBytes(item.sizeBytes)}</span>
                    </td>
                    <td class="num"><strong>${escapeHtml(item.apartmentCode || '—')}</strong></td>
                    <td>${escapeHtml(item.ownerName || '—')}</td>
                    <td class="col-num num">${escapeHtml(item.year ?? '—')}</td>
                    <td class="col-num num">${item.summary ? formatSettlementPln(item.summary.totalChargeD) : '—'}</td>
                    <td class="col-num num ${balMeta ? balMeta.valClass : ''}">
                      ${item.summary ? `<strong>${formatSettlementSignedPln(item.summary.finalBalance)}</strong>` : '—'}
                    </td>
                    <td style="font-size:0.8rem;color:${warnList.length ? '#fde68a' : 'var(--text-dim)'};">
                      ${
                        warnList.length > 0
                          ? warnList.map((w) => `<div>• ${escapeHtml(w)}</div>`).join('')
                          : 'Brak uwag'
                      }
                    </td>
                    <td>${statusBadge}</td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderUploadReportHtml(report) {
  if (!report) return '';
  const results = Array.isArray(report.results) ? report.results : [];
  return `
    <div class="stack-lg" style="gap:10px;margin-top:6px;">
      <div class="alert ${report.errorCount > 0 ? 'alert--warn' : 'alert--positive'}" role="status">
        <strong>Wynik szyfrowania i zapisu:</strong>
        Utworzono: <strong class="num">${report.createdCount}</strong> ·
        Zaktualizowano: <strong class="num">${report.updatedCount}</strong> ·
        Pominięto (już istnieje): <strong class="num">${report.existingCount}</strong> ·
        Błędy: <strong class="num">${report.errorCount}</strong>
      </div>
      ${
        results.length > 0
          ? `<div class="table-wrap">
              <table class="as-table">
                <thead>
                  <tr>
                    <th>Plik</th>
                    <th>Lokal</th>
                    <th class="col-num">Rok</th>
                    <th>Właściciel</th>
                    <th>Wynik</th>
                    <th>Uwagi</th>
                  </tr>
                </thead>
                <tbody>
                  ${results
                    .map((r) => {
                      const badge =
                        r.status === 'created'
                          ? '<span class="badge badge--positive">Zapisano (nowy)</span>'
                          : r.status === 'updated'
                            ? '<span class="badge badge--info">Nadpisano</span>'
                            : r.status === 'exists'
                              ? '<span class="badge badge--warn">Już istnieje (pominięto)</span>'
                              : '<span class="badge badge--negative">Błąd</span>';
                      const note =
                        r.error ||
                        (Array.isArray(r.warnings) && r.warnings.length > 0
                          ? r.warnings.join('; ')
                          : 'Zaszyfrowano AES-256-GCM');
                      return `
                        <tr>
                          <td>${escapeHtml(r.filename || '—')}</td>
                          <td class="num"><strong>${escapeHtml(r.apartmentCode || '—')}</strong></td>
                          <td class="col-num num">${escapeHtml(r.year ?? '—')}</td>
                          <td>${escapeHtml(r.ownerName || '—')}</td>
                          <td>${badge}</td>
                          <td style="font-size:0.8rem;color:var(--text-muted);">${escapeHtml(note)}</td>
                        </tr>
                      `;
                    })
                    .join('')}
                </tbody>
              </table>
            </div>`
          : ''
      }
    </div>
  `;
}

export function renderAdminAnnualSettlementsSection(container, ctx) {
  const { state, showToast, refreshData } = ctx;
  const ui = ensurePdfState(state);
  const overview = state.annualSettlementsOverview;

  if (!overview && !state.annualSettlementsLoading) {
    state.annualSettlementsLoading = true;
    api
      .listAnnualSettlements()
      .then((data) => {
        state.annualSettlementsOverview = data;
      })
      .catch((err) => {
        showToast({ title: 'Błąd wczytywania rozliczeń PDF', message: err.message, variant: 'negative' });
      })
      .finally(() => {
        state.annualSettlementsLoading = false;
        ctx.renderView();
      });

    container.innerHTML = `
      <div class="card" style="padding:28px;text-align:center;">
        <span class="spinner" aria-hidden="true" style="margin:0 auto 10px;"></span>
        <p style="margin:0;color:var(--text-muted);">Odszyfrowywanie listy rozliczeń rocznych PDF…</p>
      </div>
    `;
    return;
  }

  const allRecords = Array.isArray(overview?.records) ? overview.records : [];
  const availableYears = Array.isArray(overview?.years) ? overview.years : [];
  const totalApartments = Number(overview?.coverage?.totalApartments || 72);

  if (availableYears.length > 0 && (ui.selectedYear === null || !availableYears.includes(ui.selectedYear))) {
    ui.selectedYear = availableYears[0];
  } else if (availableYears.length === 0) {
    ui.selectedYear = null;
  }

  const activeYear = ui.selectedYear;
  const covEntry =
    (overview?.coverageByYear || []).find((c) => Number(c.year) === Number(activeYear)) ||
    overview?.coverage ||
    { year: activeYear, uploadedCount: 0, totalApartments };
  const uploadedCount = Number(covEntry.uploadedCount || 0);
  const coveragePct = totalApartments > 0 ? Math.min(100, Math.round((uploadedCount / totalApartments) * 1000) / 10) : 0;

  const yearStats = summarizeYearRecords(allRecords, activeYear);
  const filteredRecords = getFilteredRecords(allRecords, {
    year: activeYear,
    search: ui.search,
    balanceFilter: ui.balanceFilter,
  });

  if (!ui.selectedApt && filteredRecords.length > 0) {
    ui.selectedApt = filteredRecords[0].apartmentCode;
  }

  const loadApartmentHistory = async (aptCode, preferredYear = null) => {
    if (!aptCode) return;
    ui.selectedApt = aptCode;
    ui.aptLoading = true;
    ui.aptError = '';
    ui.confirmDeleteId = null;
    if (preferredYear) ui.aptSelectedYear = preferredYear;
    ctx.renderView();
    try {
      const hist = await api.getAnnualSettlementsByApartment(aptCode);
      ui.aptHistory = hist;
      ui.aptHistoryForCode = aptCode;
      const histYears = Array.isArray(hist?.years) ? hist.years : [];
      if (preferredYear && histYears.includes(preferredYear)) {
        ui.aptSelectedYear = preferredYear;
      } else if (activeYear && histYears.includes(activeYear)) {
        ui.aptSelectedYear = activeYear;
      } else {
        ui.aptSelectedYear = histYears[0] ?? null;
      }
    } catch (err) {
      ui.aptError = err.message || 'Nie udało się pobrać historii rozliczeń lokalu.';
      ui.aptHistory = null;
      ui.aptHistoryForCode = aptCode;
    } finally {
      ui.aptLoading = false;
      ctx.renderView();
    }
  };

  if (ui.selectedApt && ui.aptHistoryForCode !== ui.selectedApt && !ui.aptLoading) {
    loadApartmentHistory(ui.selectedApt, activeYear);
  }

  const historyRecords =
    ui.aptHistoryForCode === ui.selectedApt && Array.isArray(ui.aptHistory?.records)
      ? ui.aptHistory.records
      : [];
  const historyYears =
    ui.aptHistoryForCode === ui.selectedApt && Array.isArray(ui.aptHistory?.years)
      ? ui.aptHistory.years
      : [];

  const activeDetailRecord =
    historyRecords.find((r) => Number(r.year) === Number(ui.aptSelectedYear)) ||
    historyRecords[0] ||
    allRecords.find((r) => r.apartmentCode === ui.selectedApt && (activeYear === null || Number(r.year) === Number(activeYear))) ||
    null;

  const detailYears =
    historyYears.length > 0
      ? historyYears
      : activeDetailRecord
        ? [activeDetailRecord.year]
        : [];

  const selectedFilesCount = ui.files.length;
  const totalSelectedBytes = ui.files.reduce((sum, f) => sum + (f.size || 0), 0);

  container.innerHTML = `
    <div class="stack-lg">
      <!-- 1. Górny pasek stanu, pokrycia lokali i filtrów -->
      <section class="as-admin-bar" aria-label="Stan i filtry rozliczeń rocznych PDF">
        <div class="as-admin-bar__top">
          <div style="display:flex;flex-wrap:wrap;align-items:center;gap:10px;">
            ${
              availableYears.length > 0
                ? `<div class="as-year-pills" role="tablist" aria-label="Rok rozliczenia w zestawieniu">
                    ${availableYears
                      .map(
                        (y) => `
                        <button
                          type="button"
                          role="tab"
                          aria-selected="${Number(y) === Number(activeYear) ? 'true' : 'false'}"
                          class="year-pill ${Number(y) === Number(activeYear) ? 'is-active' : ''}"
                          data-as-admin-year="${y}"
                        >
                          Rok ${y}
                        </button>`
                      )
                      .join('')}
                  </div>`
                : `<span class="badge">Brak wgranych lat</span>`
            }
            <span class="as-security-badge" title="Dane i pliki PDF są szyfrowane algorytmem AES-256-GCM przed zapisem na dysk">
              <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
                <rect x="4" y="9" width="12" height="8" rx="2" />
                <path d="M7 9V6.5a3 3 0 1 1 6 0V9" stroke-linecap="round" />
              </svg>
              <span>AES-256-GCM · szyfrowane na dysku</span>
            </span>
          </div>

          <button type="button" class="btn btn--silver btn--sm" id="as-toggle-upload-btn" aria-expanded="${ui.uploaderOpen ? 'true' : 'false'}">
            ${ui.uploaderOpen ? 'Zwiń moduł wgrywania PDF' : '+ Wgraj rozliczenia PDF'}
          </button>
        </div>

        <div class="as-coverage-wrap">
          <div class="as-coverage-box">
            <div class="as-coverage-box__head">
              <span class="as-coverage-box__label">Pokrycie lokali${activeYear ? ` (rok ${activeYear})` : ''}</span>
              <span class="as-coverage-box__val num">${uploadedCount} / ${totalApartments} lokali</span>
            </div>
            <div class="as-progress-track" aria-hidden="true">
              <div class="as-progress-fill" style="width:${Math.max(coveragePct, uploadedCount > 0 ? 2 : 0)}%;"></div>
            </div>
            <span style="font-size:0.76rem;color:var(--text-muted);" class="num">Wgrano ${coveragePct.toFixed(1).replace('.', ',')}% wszystkich lokali spółdzielni</span>
          </div>

          <div class="as-coverage-box">
            <span class="as-coverage-box__label">Zaległości (do dopłaty)</span>
            <span class="as-coverage-box__val num as-val--negative">${yearStats.under}</span>
            <span style="font-size:0.75rem;color:var(--text-muted);">Saldo ujemne (−)</span>
          </div>

          <div class="as-coverage-box">
            <span class="as-coverage-box__label">Nadpłaty (do zwrotu)</span>
            <span class="as-coverage-box__val num as-val--positive">${yearStats.over}</span>
            <span style="font-size:0.75rem;color:var(--text-muted);">Saldo dodatnie (+)</span>
          </div>

          <div class="as-coverage-box">
            <span class="as-coverage-box__label">Rozliczone na zero</span>
            <span class="as-coverage-box__val num">${yearStats.settled}</span>
            <span style="font-size:0.75rem;color:var(--text-muted);">Saldo 0,00 zł</span>
          </div>
        </div>

        <div class="as-admin-filters">
          <div class="field">
            <label for="as-admin-search">Szukaj lokalu lub nazwiska</label>
            <input
              id="as-admin-search"
              type="search"
              class="input"
              placeholder="np. 10/2, Malejki…"
              value="${escapeHtml(ui.search)}"
            />
          </div>
          <div class="field">
            <label for="as-admin-balance-filter">Filtr salda</label>
            <select id="as-admin-balance-filter" class="select">
              <option value="all" ${ui.balanceFilter === 'all' ? 'selected' : ''}>Wszystkie (${yearStats.total})</option>
              <option value="underpayment" ${ui.balanceFilter === 'underpayment' ? 'selected' : ''}>Zaległość (${yearStats.under})</option>
              <option value="overpayment" ${ui.balanceFilter === 'overpayment' ? 'selected' : ''}>Nadpłata (${yearStats.over})</option>
              <option value="settled" ${ui.balanceFilter === 'settled' ? 'selected' : ''}>Rozliczone (${yearStats.settled})</option>
            </select>
          </div>
          <div style="display:flex;align-items:center;gap:8px;padding-bottom:2px;">
            <span class="badge num">Widoczne: ${filteredRecords.length}</span>
          </div>
        </div>
      </section>

      <!-- 2. Bezpieczny moduł wgrywania PDF (1 do 75 plików) -->
      <section class="as-upload-card" id="as-upload-module" aria-labelledby="as-upload-title" ${ui.uploaderOpen || selectedFilesCount > 0 || ui.preview || ui.uploadReport ? '' : 'hidden'}>
        <div class="card__header" style="margin-bottom:0;">
          <div>
            <h2 id="as-upload-title" class="card__title">Wgrywanie rocznych rozliczeń PDF (do ${MAX_UPLOAD_FILES} plików naraz)</h2>
            <p class="card__sub">Pliki są parsowane i szyfrowane algorytmem AES-256-GCM przed zapisem. Kolejne lata (np. 2026) są dopisywane do historii lokalu bez nadpisywania starszych rozliczeń.</p>
          </div>
        </div>

        <label class="as-dropzone" id="as-pdf-dropzone" for="as-pdf-file-input">
          <input
            id="as-pdf-file-input"
            type="file"
            accept="application/pdf,.pdf"
            multiple
            class="sr-only"
            ${ui.previewing || ui.uploading ? 'disabled' : ''}
          />
          <svg class="as-dropzone__icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
            <path d="M12 16V4m0 0-4 4m4-4 4 4" stroke-linecap="round" stroke-linejoin="round" />
            <path d="M4 16.5v1.5A2 2 0 0 0 6 20h12a2 2 0 0 0 2-2v-1.5" stroke-linecap="round" />
          </svg>
          <p class="as-dropzone__title">Przeciągnij i upuść pliki PDF tutaj lub kliknij, aby wybrać z dysku</p>
          <p class="as-dropzone__sub">Obsługuje 1 lub wiele rozliczeń jednocześnie (maksymalnie ${MAX_UPLOAD_FILES} plików PDF, do 10 MB każdy)</p>
        </label>

        ${
          selectedFilesCount > 0
            ? `<div class="as-file-summary">
                <div>
                  <strong style="color:#fff;">Wybrane pliki PDF: <span class="num">${selectedFilesCount}</span></strong>
                  <span style="color:var(--text-muted);margin-left:8px;" class="num">(${formatSettlementBytes(totalSelectedBytes)})</span>
                  <div style="font-size:0.78rem;color:var(--text-muted);margin-top:3px;">
                    ${ui.files
                      .slice(0, 6)
                      .map((f) => escapeHtml(f.name))
                      .join(', ')}${selectedFilesCount > 6 ? ` i jeszcze ${selectedFilesCount - 6}…` : ''}
                  </div>
                </div>
                <button type="button" class="btn btn--ghost btn--xs" id="as-clear-files-btn" ${ui.previewing || ui.uploading ? 'disabled' : ''}>
                  Wyczyść wybór
                </button>
              </div>`
            : ''
        }

        <div class="as-upload-options">
          <div class="as-upload-options__left">
            <div class="field" style="min-width:200px;">
              <label for="as-year-override">Rok rozliczenia (opcjonalnie)</label>
              <input
                id="as-year-override"
                type="number"
                min="2000"
                max="2100"
                class="input input--num"
                placeholder="Automatycznie z PDF"
                value="${escapeHtml(ui.yearOverride)}"
                ${ui.previewing || ui.uploading ? 'disabled' : ''}
              />
            </div>

            <label class="as-checkbox" style="margin-top:20px;">
              <input
                id="as-overwrite-checkbox"
                type="checkbox"
                ${ui.overwrite ? 'checked' : ''}
                ${ui.previewing || ui.uploading ? 'disabled' : ''}
              />
              <span>Nadpisz, jeśli ten lokal i rok już istnieje</span>
            </label>
          </div>

          <div class="action-group">
            <button
              type="button"
              class="btn btn--ghost btn--sm"
              id="as-preview-btn"
              ${selectedFilesCount === 0 || ui.previewing || ui.uploading ? 'disabled' : ''}
            >
              ${ui.previewing ? 'Sprawdzanie PDF…' : '1. Sprawdź i pokaż podgląd'}
            </button>
            <button
              type="button"
              class="btn btn--silver btn--sm"
              id="as-upload-btn"
              ${selectedFilesCount === 0 || ui.previewing || ui.uploading ? 'disabled' : ''}
            >
              ${
                ui.uploading
                  ? 'Szyfrowanie i zapis…'
                  : `2. Zaszyfruj i zapisz (${selectedFilesCount} ${selectedFilesCount === 1 ? 'plik' : selectedFilesCount >= 2 && selectedFilesCount <= 4 ? 'pliki' : 'plików'})`
              }
            </button>
          </div>
        </div>

        ${
          ui.uploadProgress
            ? `<div class="as-progress-banner" role="status">
                <div style="display:flex;justify-content:space-between;gap:10px;">
                  <span>${escapeHtml(ui.uploadProgress.label)}</span>
                  <strong class="num">${ui.uploadProgress.done} / ${ui.uploadProgress.total}</strong>
                </div>
                <div class="as-progress-track">
                  <div class="as-progress-fill" style="width:${Math.round((ui.uploadProgress.done / Math.max(ui.uploadProgress.total, 1)) * 100)}%;"></div>
                </div>
              </div>`
            : ''
        }

        ${ui.uploadError ? `<div class="alert alert--error" role="alert">${escapeHtml(ui.uploadError)}</div>` : ''}
        ${renderPreviewTableHtml(ui.preview)}
        ${renderUploadReportHtml(ui.uploadReport)}
      </section>

      <!-- 3. Lista lokali + Dashboard szczegółowy (master-detail) -->
      <div class="as-workspace">
        <aside class="as-list-panel" aria-label="Lista lokali z wgranym rozliczeniem">
          <div class="as-list-panel__head">
            <h2 class="as-list-panel__title">Rozliczenia${activeYear ? ` (${activeYear})` : ''}</h2>
            <span class="badge num">${filteredRecords.length}</span>
          </div>

          ${
            filteredRecords.length === 0
              ? `<div class="as-empty-card">
                  <strong>Brak pasujących rozliczeń</strong>
                  <span>Zmień filtry lub wgraj pliki PDF powyżej.</span>
                </div>`
              : `<div class="as-list-items" role="listbox" aria-label="Lokale w wybranym roku">
                  ${filteredRecords
                    .map((rec) => {
                      const isSel = rec.apartmentCode === ui.selectedApt;
                      const bal = getBalanceMeta(rec.summary?.finalBalance, rec.summary?.balanceStatus);
                      return `
                        <button
                          type="button"
                          role="option"
                          aria-selected="${isSel ? 'true' : 'false'}"
                          class="as-list-item ${isSel ? 'is-selected' : ''}"
                          data-as-select-apt="${escapeHtml(rec.apartmentCode)}"
                        >
                          <div class="as-list-item__top">
                            <span class="as-list-item__apt">Lokal ${escapeHtml(rec.apartmentCode)}</span>
                            <span class="badge ${bal.badgeClass} num">${formatSettlementSignedPln(rec.summary?.finalBalance)}</span>
                          </div>
                          <div class="as-list-item__owner">${escapeHtml(rec.ownerName || 'Brak nazwiska')}</div>
                          <div class="as-list-item__meta">
                            <span>Rok <strong class="num">${escapeHtml(rec.year)}</strong></span>
                            <span class="num">Obciążenie D: ${formatSettlementPln(rec.summary?.totalChargeD)}</span>
                          </div>
                        </button>
                      `;
                    })
                    .join('')}
                </div>`
          }
        </aside>

        <section class="as-detail-panel" aria-label="Szczegółowy dashboard rozliczenia rocznego">
          ${
            ui.aptLoading && !activeDetailRecord
              ? `<div class="as-empty-card">
                  <span class="spinner" aria-hidden="true" style="margin:0 auto 10px;"></span>
                  <strong>Wczytywanie historii lokalu ${escapeHtml(ui.selectedApt || '')}…</strong>
                </div>`
              : ui.aptError && !activeDetailRecord
                ? `<div class="alert alert--error" role="alert">${escapeHtml(ui.aptError)}</div>`
                : activeDetailRecord
                  ? renderAnnualSettlementDashboardHtml({
                      record: activeDetailRecord,
                      availableYears: detailYears,
                      mode: 'admin',
                      showDelete: true,
                      deleting: ui.deleting,
                      confirmDeleteId: ui.confirmDeleteId,
                    })
                  : `<div class="as-empty-card">
                      <strong>${ui.selectedApt ? `Brak wgranego rozliczenia PDF dla lokalu ${escapeHtml(ui.selectedApt)}` : 'Wybierz lokal z listy po lewej stronie'}</strong>
                      <span>${ui.selectedApt ? 'Użyj przycisku „+ Wgraj rozliczenia PDF” powyżej, aby dodać dokument dla tego lokalu, lub wybierz inny lokal z listy.' : 'Zobaczysz tutaj pełne rozliczenie roczne (identyczne jak w panelu mieszkańca), historię wszystkich wgranych lat oraz przycisk pobrania pliku PDF.'}</span>
                    </div>`
          }
        </section>
      </div>
    </div>
  `;

  container.querySelector('#as-toggle-upload-btn')?.addEventListener('click', () => {
    ui.uploaderOpen = !ui.uploaderOpen;
    ctx.renderView();
  });

  container.querySelectorAll('[data-as-admin-year]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const y = Number.parseInt(btn.dataset.asAdminYear, 10);
      if (!Number.isInteger(y)) return;
      ui.selectedYear = y;
      if (ui.aptHistoryForCode === ui.selectedApt && Array.isArray(ui.aptHistory?.years) && ui.aptHistory.years.includes(y)) {
        ui.aptSelectedYear = y;
      }
      ctx.renderView();
    });
  });

  const searchInput = container.querySelector('#as-admin-search');
  searchInput?.addEventListener('input', (e) => {
    const pos = e.target.selectionStart;
    ui.search = e.target.value;
    ctx.renderView();
    const nextEl = document.getElementById('as-admin-search');
    if (nextEl) {
      nextEl.focus();
      if (typeof pos === 'number') nextEl.setSelectionRange(pos, pos);
    }
  });

  container.querySelector('#as-admin-balance-filter')?.addEventListener('change', (e) => {
    ui.balanceFilter = e.target.value;
    ctx.renderView();
  });

  const acceptFiles = (fileList) => {
    const picked = Array.from(fileList || []).filter((f) => {
      const name = String(f.name || '').toLowerCase();
      return f.type === 'application/pdf' || name.endsWith('.pdf');
    });
    if (picked.length === 0) {
      ui.uploadError = 'Wybierz co najmniej jeden plik PDF (.pdf).';
      ctx.renderView();
      return;
    }
    if (picked.length > MAX_UPLOAD_FILES) {
      ui.uploadError = `Możesz wybrać maksymalnie ${MAX_UPLOAD_FILES} plików PDF jednocześnie (wybrano ${picked.length}).`;
      ui.files = picked.slice(0, MAX_UPLOAD_FILES);
    } else {
      ui.uploadError = '';
      ui.files = picked;
    }
    ui.uploaderOpen = true;
    ui.preview = null;
    ui.uploadReport = null;
    ctx.renderView();
  };

  container.querySelector('#as-pdf-file-input')?.addEventListener('change', (e) => {
    if (e.target.files?.length) acceptFiles(e.target.files);
  });

  const dropzone = container.querySelector('#as-pdf-dropzone');
  if (dropzone) {
    dropzone.addEventListener('dragover', (e) => {
      e.preventDefault();
      dropzone.classList.add('is-dragover');
    });
    dropzone.addEventListener('dragleave', () => {
      dropzone.classList.remove('is-dragover');
    });
    dropzone.addEventListener('drop', (e) => {
      e.preventDefault();
      dropzone.classList.remove('is-dragover');
      if (e.dataTransfer?.files?.length) acceptFiles(e.dataTransfer.files);
    });
  }

  container.querySelector('#as-clear-files-btn')?.addEventListener('click', () => {
    ui.files = [];
    ui.preview = null;
    ui.uploadReport = null;
    ui.uploadError = '';
    ctx.renderView();
  });

  container.querySelector('#as-year-override')?.addEventListener('input', (e) => {
    ui.yearOverride = e.target.value;
  });

  container.querySelector('#as-overwrite-checkbox')?.addEventListener('change', (e) => {
    ui.overwrite = Boolean(e.target.checked);
  });

  container.querySelector('#as-preview-btn')?.addEventListener('click', async () => {
    if (ui.files.length === 0 || ui.previewing || ui.uploading) return;
    const rawYear = String(ui.yearOverride || '').trim();
    const yearOverride = rawYear ? Number.parseInt(rawYear, 10) : null;
    if (rawYear && (!Number.isInteger(yearOverride) || yearOverride < 2000 || yearOverride > 2100)) {
      ui.uploadError = 'Rok rozliczenia musi być liczbą z zakresu 2000–2100 lub pozostać pusty.';
      ctx.renderView();
      return;
    }

    ui.previewing = true;
    ui.uploadError = '';
    ui.uploadReport = null;
    ctx.renderView();

    try {
      const chunks = [];
      if (ui.files.length > 10) {
        for (let i = 0; i < ui.files.length; i += BATCH_CHUNK_SIZE) {
          chunks.push(ui.files.slice(i, i + BATCH_CHUNK_SIZE));
        }
      } else {
        chunks.push(ui.files);
      }

      const aggregated = {
        totalFiles: 0,
        validCount: 0,
        invalidCount: 0,
        existingCount: 0,
        items: [],
      };

      let processed = 0;
      for (const chunk of chunks) {
        if (chunks.length > 1) {
          ui.uploadProgress = {
            label: 'Analizowanie i podgląd plików PDF…',
            done: processed,
            total: ui.files.length,
          };
          ctx.renderView();
        }
        const res = await api.previewAnnualSettlements(chunk, { yearOverride });
        aggregated.totalFiles += Number(res.totalFiles || chunk.length);
        aggregated.validCount += Number(res.validCount || 0);
        aggregated.invalidCount += Number(res.invalidCount || 0);
        aggregated.existingCount += Number(res.existingCount || 0);
        if (Array.isArray(res.items)) aggregated.items.push(...res.items);
        processed += chunk.length;
      }

      ui.preview = aggregated;
    } catch (err) {
      ui.uploadError = err.message || 'Nie udało się sprawdzić plików PDF.';
    } finally {
      ui.previewing = false;
      ui.uploadProgress = null;
      ctx.renderView();
    }
  });

  container.querySelector('#as-upload-btn')?.addEventListener('click', async () => {
    if (ui.files.length === 0 || ui.previewing || ui.uploading) return;
    const rawYear = String(ui.yearOverride || '').trim();
    const yearOverride = rawYear ? Number.parseInt(rawYear, 10) : null;
    if (rawYear && (!Number.isInteger(yearOverride) || yearOverride < 2000 || yearOverride > 2100)) {
      ui.uploadError = 'Rok rozliczenia musi być liczbą z zakresu 2000–2100 lub pozostać pusty.';
      ctx.renderView();
      return;
    }

    ui.uploading = true;
    ui.uploadError = '';
    ui.uploadReport = null;
    ctx.renderView();

    const chunks = [];
    if (ui.files.length > 10) {
      for (let i = 0; i < ui.files.length; i += BATCH_CHUNK_SIZE) {
        chunks.push(ui.files.slice(i, i + BATCH_CHUNK_SIZE));
      }
    } else {
      chunks.push(ui.files);
    }

    const report = {
      createdCount: 0,
      updatedCount: 0,
      existingCount: 0,
      errorCount: 0,
      results: [],
    };
    let lastSavedApt = null;
    let lastSavedYear = null;

    try {
      let processed = 0;
      for (const chunk of chunks) {
        ui.uploadProgress = {
          label: 'Szyfrowanie AES-256-GCM i zapisywanie rozliczeń…',
          done: processed,
          total: ui.files.length,
        };
        ctx.renderView();

        try {
          const res = await api.uploadAnnualSettlements(chunk, {
            yearOverride,
            overwrite: ui.overwrite,
          });
          report.createdCount += Number(res.createdCount || 0);
          report.updatedCount += Number(res.updatedCount || 0);
          report.existingCount += Number(res.existingCount || 0);
          report.errorCount += Number(res.errorCount || 0);
          if (Array.isArray(res.results)) {
            report.results.push(...res.results);
            for (const r of res.results) {
              if ((r.status === 'created' || r.status === 'updated') && r.apartmentCode) {
                lastSavedApt = r.apartmentCode;
                lastSavedYear = r.year;
              }
            }
          }
        } catch (err) {
          if (err.status === 409 && err.code === 'ALREADY_EXISTS') {
            report.existingCount += 1;
            report.results.push({
              filename: chunk[0]?.name || 'rozliczenie.pdf',
              status: 'exists',
              apartmentCode: err.data?.apartmentCode || '',
              year: err.data?.year || yearOverride || '',
              ownerName: '',
              error: err.message,
            });
          } else {
            report.errorCount += chunk.length;
            for (const f of chunk) {
              report.results.push({
                filename: f.name,
                status: 'error',
                apartmentCode: '',
                year: yearOverride || '',
                ownerName: '',
                error: err.message,
              });
            }
          }
        }
        processed += chunk.length;
      }

      ui.uploadReport = report;
      ui.preview = null;
      if (report.createdCount > 0 || report.updatedCount > 0) {
        ui.files = [];
        await refreshData({ annualSettlements: true });
        if (lastSavedYear) ui.selectedYear = lastSavedYear;
        if (lastSavedApt) {
          ui.aptHistoryForCode = null;
          await loadApartmentHistory(lastSavedApt, lastSavedYear);
        } else if (ui.selectedApt) {
          ui.aptHistoryForCode = null;
          await loadApartmentHistory(ui.selectedApt, ui.selectedYear);
        }
        showToast({
          title: 'Zaszyfrowano i zapisano rozliczenia',
          message: `Nowe: ${report.createdCount}, zaktualizowane: ${report.updatedCount}, pominięte: ${report.existingCount}.`,
          variant: 'positive',
        });
      } else if (report.existingCount > 0 && report.errorCount === 0) {
        showToast({
          title: 'Rozliczenia już istnieją',
          message: 'Nic nie nadpisano. Zaznacz opcję nadpisania tylko jeśli celowo chcesz podmienić dany rok.',
          variant: 'info',
        });
      }
    } finally {
      ui.uploading = false;
      ui.uploadProgress = null;
      ctx.renderView();
    }
  });

  container.querySelectorAll('[data-as-select-apt]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const code = btn.dataset.asSelectApt;
      if (!code) return;
      loadApartmentHistory(code, activeYear);
    });
  });

  container.querySelectorAll('.as-detail-panel [data-as-select-year]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const y = Number.parseInt(btn.dataset.asSelectYear, 10);
      if (Number.isInteger(y)) {
        ui.aptSelectedYear = y;
        ui.confirmDeleteId = null;
        ctx.renderView();
      }
    });
  });

  container.querySelector('.as-detail-panel [data-as-year-select]')?.addEventListener('change', (e) => {
    const y = Number.parseInt(e.target.value, 10);
    if (Number.isInteger(y)) {
      ui.aptSelectedYear = y;
      ui.confirmDeleteId = null;
      ctx.renderView();
    }
  });

  container.querySelector('[data-as-delete-ask]')?.addEventListener('click', (e) => {
    ui.confirmDeleteId = e.currentTarget.dataset.asDeleteAsk;
    ctx.renderView();
  });

  container.querySelector('[data-as-delete-cancel]')?.addEventListener('click', () => {
    ui.confirmDeleteId = null;
    ctx.renderView();
  });

  container.querySelector('[data-as-delete-confirm]')?.addEventListener('click', async (e) => {
    const id = e.currentTarget.dataset.asDeleteConfirm;
    if (!id || ui.deleting) return;
    ui.deleting = true;
    ctx.renderView();
    try {
      const res = await api.deleteAnnualSettlementRecord(id);
      ui.confirmDeleteId = null;
      showToast({
        title: 'Usunięto rozliczenie roczne',
        message: `Usunięto lokal ${res.apartmentCode} za rok ${res.year} oraz zaszyfrowany plik PDF.`,
        variant: 'info',
      });
      await refreshData({ annualSettlements: true });
      const nextRecords = state.annualSettlementsOverview?.records || [];
      const stillHasApt = nextRecords.some((r) => r.apartmentCode === ui.selectedApt);
      if (stillHasApt) {
        ui.aptHistoryForCode = null;
        await loadApartmentHistory(ui.selectedApt);
      } else {
        ui.aptHistory = null;
        ui.aptHistoryForCode = null;
        ui.selectedApt = nextRecords[0]?.apartmentCode || null;
        if (ui.selectedApt) {
          await loadApartmentHistory(ui.selectedApt);
        }
      }
    } catch (err) {
      showToast({ title: 'Nie udało się usunąć rozliczenia', message: err.message, variant: 'negative' });
    } finally {
      ui.deleting = false;
      ctx.renderView();
    }
  });
}
