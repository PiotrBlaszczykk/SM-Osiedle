import { escapeHtml } from '../admin/calc.js';

export function formatSettlementPln(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  return (
    num.toLocaleString('pl-PL', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
      useGrouping: 'always',
    }) + '\u00A0zł'
  );
}

export function formatSettlementSignedPln(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  const rounded = Math.round((num + Number.EPSILON) * 100) / 100;
  if (Math.abs(rounded) < 0.005) return '0,00\u00A0zł';
  const sign = rounded > 0 ? '+' : '−';
  return (
    sign +
    Math.abs(rounded).toLocaleString('pl-PL', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
      useGrouping: 'always',
    }) +
    '\u00A0zł'
  );
}

export function formatSettlementNum(value, decimals = 2) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  return num.toLocaleString('pl-PL', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
    useGrouping: 'always',
  });
}

export function formatSettlementDatePl(isoDate) {
  if (!isoDate) return '—';
  const raw = String(isoDate).trim();
  const m = raw.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) return `${m[3]}.${m[2]}.${m[1]}`;
  return raw;
}

export function formatSettlementBytes(bytes) {
  const n = Number(bytes);
  if (!Number.isFinite(n) || n <= 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2).replace('.', ',')} MB`;
}

export function getBalanceMeta(balance, explicitStatus = null) {
  const num = Number(balance);
  const rounded = Number.isFinite(num) ? Math.round((num + Number.EPSILON) * 100) / 100 : 0;
  let status = explicitStatus;
  if (!status) {
    if (rounded > 0.005) status = 'overpayment';
    else if (rounded < -0.005) status = 'underpayment';
    else status = 'settled';
  }
  if (status === 'overpayment') {
    return {
      status: 'overpayment',
      label: 'Nadpłata',
      hint: 'Nadpłata na koncie lokalu',
      badgeClass: 'badge--positive',
      cardClass: 'as-kpi--positive',
      valClass: 'as-val--positive',
    };
  }
  if (status === 'underpayment') {
    return {
      status: 'underpayment',
      label: 'Zaległość',
      hint: 'Kwota do dopłaty na koncie lokalu',
      badgeClass: 'badge--negative',
      cardClass: 'as-kpi--negative',
      valClass: 'as-val--negative',
    };
  }
  return {
    status: 'settled',
    label: 'Rozliczone',
    hint: 'Saldo zerowe — opłaty wyrównane',
    badgeClass: '',
    cardClass: 'as-kpi--settled',
    valClass: 'as-val--settled',
  };
}

function formatSharePct(part, total) {
  const p = Number(part) || 0;
  const t = Number(total) || 0;
  if (t <= 0 || p <= 0) return '0,0%';
  const pct = (p / t) * 100;
  if (pct > 0 && pct < 0.1) return '<0,1%';
  return `${pct.toFixed(1).replace('.', ',')}%`;
}

function renderYearSwitcherHtml(availableYears, activeYear) {
  const years = Array.isArray(availableYears)
    ? [...new Set(availableYears.map((y) => Number(y)).filter(Number.isFinite))].sort((a, b) => b - a)
    : [];
  if (years.length === 0) return '';

  if (years.length > 6) {
    return `
      <div class="as-year-switch">
        <label class="as-year-switch__label" for="as-year-select">Rok rozliczenia</label>
        <select id="as-year-select" class="select as-year-select" data-as-year-select aria-label="Wybierz rok rozliczenia">
          ${years
            .map(
              (y) =>
                `<option value="${y}" ${y === activeYear ? 'selected' : ''}>Rok ${y}</option>`
            )
            .join('')}
        </select>
      </div>
    `;
  }

  return `
    <div class="as-year-pills" role="tablist" aria-label="Dostępne lata rozliczeń">
      ${years
        .map(
          (y) => `
          <button
            type="button"
            role="tab"
            aria-selected="${y === activeYear ? 'true' : 'false'}"
            class="year-pill ${y === activeYear ? 'is-active' : ''}"
            data-as-select-year="${y}"
          >
            Rok ${y}
          </button>`
        )
        .join('')}
    </div>
  `;
}

function renderColdWaterBlockHtml(coldWater) {
  if (!coldWater) return '';
  const isTwoTier =
    coldWater.pricingMode === 'two_tier' ||
    (coldWater.meterMid !== null && coldWater.meterMid !== undefined);

  if (isTwoTier) {
    const startDate = coldWater.startDate ? ` (${formatSettlementDatePl(coldWater.startDate)})` : '';
    const midDate = coldWater.midDate ? ` (${formatSettlementDatePl(coldWater.midDate)})` : '';
    const endDate = coldWater.endDate ? ` (${formatSettlementDatePl(coldWater.endDate)})` : '';
    const p1Label = coldWater.period1Label ? escapeHtml(coldWater.period1Label) : 'Okres 1';
    const p2Label = coldWater.period2Label ? escapeHtml(coldWater.period2Label) : 'Okres 2';

    return `
      <div class="as-utility-block">
        <div class="as-utility-block__head">
          <div>
            <h4 class="as-utility-block__title">Woda zimna (ZW)</h4>
            <p class="as-utility-block__sub">Rozliczenie dwuokresowe (zmiana stawki w trakcie roku)</p>
          </div>
          <div class="as-utility-block__total">
            <span class="as-utility-block__usage num">${formatSettlementNum(coldWater.totalUsage, 2)} m³</span>
            <strong class="num">${formatSettlementPln(coldWater.cost)}</strong>
          </div>
        </div>
        <div class="table-wrap">
          <table class="as-table">
            <thead>
              <tr>
                <th>Etap / okres</th>
                <th class="col-num">Stan licznika [m³]</th>
                <th class="col-num">Zużycie [m³]</th>
                <th class="col-num">Stawka [zł/m³]</th>
                <th class="col-num">Kwota</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <td>Odczyt początkowy<span class="as-muted-inline">${escapeHtml(startDate)}</span></td>
                <td class="col-num num">${formatSettlementNum(coldWater.meterStart, 2)}</td>
                <td class="col-num as-dim">—</td>
                <td class="col-num as-dim">—</td>
                <td class="col-num as-dim">—</td>
              </tr>
              <tr>
                <td>
                  <strong>Okres 1: ${p1Label}</strong>
                  <span class="as-muted-inline"> · odczyt pośredni${escapeHtml(midDate)}</span>
                </td>
                <td class="col-num num">${formatSettlementNum(coldWater.meterMid, 2)}</td>
                <td class="col-num num">${formatSettlementNum(coldWater.usagePeriod1, 2)}</td>
                <td class="col-num num">${formatSettlementPln(coldWater.ratePeriod1)}</td>
                <td class="col-num num"><strong>${formatSettlementPln(coldWater.costPeriod1)}</strong></td>
              </tr>
              <tr>
                <td>
                  <strong>Okres 2: ${p2Label}</strong>
                  <span class="as-muted-inline"> · odczyt końcowy${escapeHtml(endDate)}</span>
                </td>
                <td class="col-num num">${formatSettlementNum(coldWater.meterEnd, 2)}</td>
                <td class="col-num num">${formatSettlementNum(coldWater.usagePeriod2, 2)}</td>
                <td class="col-num num">${formatSettlementPln(coldWater.ratePeriod2)}</td>
                <td class="col-num num"><strong>${formatSettlementPln(coldWater.costPeriod2)}</strong></td>
              </tr>
            </tbody>
          </table>
        </div>
      </div>
    `;
  }

  return `
    <div class="as-utility-block">
      <div class="as-utility-block__head">
        <div>
          <h4 class="as-utility-block__title">Woda zimna (ZW)</h4>
          <p class="as-utility-block__sub">Jednolita stawka roczna</p>
        </div>
        <div class="as-utility-block__total">
          <span class="as-utility-block__usage num">${formatSettlementNum(coldWater.totalUsage, 2)} m³</span>
          <strong class="num">${formatSettlementPln(coldWater.cost)}</strong>
        </div>
      </div>
      <div class="table-wrap">
        <table class="as-table">
          <thead>
            <tr>
              <th>Odczyt początkowy [m³]</th>
              <th class="col-num">Odczyt końcowy [m³]</th>
              <th class="col-num">Zużycie [m³]</th>
              <th class="col-num">Stawka [zł/m³]</th>
              <th class="col-num">Kwota</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td class="num">${formatSettlementNum(coldWater.meterStart, 2)}</td>
              <td class="col-num num">${formatSettlementNum(coldWater.meterEnd, 2)}</td>
              <td class="col-num num">${formatSettlementNum(coldWater.totalUsage, 2)}</td>
              <td class="col-num num">${formatSettlementPln(coldWater.rate ?? coldWater.ratePeriod1)}</td>
              <td class="col-num num"><strong>${formatSettlementPln(coldWater.cost)}</strong></td>
            </tr>
          </tbody>
        </table>
      </div>
    </div>
  `;
}

function renderElectricityRowHtml(label, item) {
  const m = item || {};
  const replaced = Boolean(m.meterReplaced || (m.meterDismantle !== null && m.meterDismantle !== undefined));
  const dismantleCell = replaced
    ? `<div class="as-dismantle-cell">
         <span class="badge badge--warn">Wymiana licznika</span>
         <span class="as-dismantle-val num">Demontaż: ${formatSettlementNum(m.meterDismantle, 2)} kWh</span>
       </div>`
    : `<span class="as-dim">Bez wymiany</span>`;

  return `
    <tr class="${replaced ? 'as-row--highlight' : ''}">
      <td>
        <strong>${escapeHtml(label)}</strong>
        <span class="as-unit-tag">kWh</span>
      </td>
      <td class="col-num num">${formatSettlementNum(m.meterStart, 2)}</td>
      <td>${dismantleCell}</td>
      <td class="col-num num">${formatSettlementNum(m.meterEnd, 2)}</td>
      <td class="col-num num">${formatSettlementNum(m.usage, 2)} kWh</td>
      <td class="col-num num">${formatSettlementPln(m.rate)}</td>
      <td class="col-num num"><strong>${formatSettlementPln(m.cost)}</strong></td>
    </tr>
  `;
}

export function renderAnnualSettlementDashboardHtml({
  record,
  availableYears = [],
  mode = 'resident',
  showDelete = false,
  deleting = false,
  confirmDeleteId = null,
} = {}) {
  if (!record) return '';

  const fixed = record.fixedRent || record.data?.fixedRent || {};
  const water = record.waterAndSewage || record.data?.waterAndSewage || {};
  const other = record.otherCharges || record.data?.otherCharges || {};
  const summary = record.summary || record.data?.summary || {};
  const coop = record.cooperative || record.data?.cooperative || {};
  const warnings = Array.isArray(record.warnings) ? record.warnings : [];

  const totalA = Number(summary.totalA ?? fixed.totalA ?? fixed.annualFixed ?? 0);
  const totalB = Number(summary.totalB ?? water.totalB ?? 0);
  const totalC = Number(summary.totalC ?? other.totalC ?? 0);
  const totalD = Number(summary.totalChargeD ?? totalA + totalB + totalC);
  const paymentsE = Number(summary.paymentsE ?? 0);
  const priorF = Number(summary.priorBalanceF ?? 0);
  const finalBalance = Number(summary.finalBalance ?? 0);
  const balMeta = getBalanceMeta(finalBalance, summary.balanceStatus);

  const shareBase = Math.max(totalA + totalB + totalC, totalD, 0);
  const pctA = shareBase > 0 ? Math.max(0, (totalA / shareBase) * 100) : 0;
  const pctB = shareBase > 0 ? Math.max(0, (totalB / shareBase) * 100) : 0;
  const pctC = shareBase > 0 ? Math.max(0, (totalC / shareBase) * 100) : 0;

  const yearSwitcherHtml = renderYearSwitcherHtml(
    availableYears.length > 0 ? availableYears : [record.year],
    record.year
  );

  const safeAptSlug = String(record.apartmentCode || 'lokal').replace(/[^0-9a-zA-Z_-]+/g, '_');
  const downloadName = `rozliczenie-${record.year || ''}-${safeAptSlug}.pdf`;
  const pdfSizeLabel = formatSettlementBytes(record.pdfSizeBytes);

  const isConfirmingDelete = showDelete && confirmDeleteId && confirmDeleteId === record.id;

  const renovationRateText =
    fixed.renovationUnit === 'per_apt'
      ? `${formatSettlementPln(fixed.renovationFlatMonthly ?? fixed.renovationRatePerM2)} / lokal`
      : `${formatSettlementPln(fixed.renovationRatePerM2)} / m²`;

  const hotWater = water.hotWater || {};
  const sewage = water.sewage || {};
  const allotmentWater = other.allotmentWater || {};

  const coopParts = [
    coop.name ? escapeHtml(coop.name) : '',
    coop.address ? escapeHtml(coop.address) : '',
    coop.nip ? `NIP: ${escapeHtml(coop.nip)}` : '',
  ].filter(Boolean);

  return `
    <article class="as-dashboard" aria-label="Roczne rozliczenie lokalu ${escapeHtml(record.apartmentCode || '')} za rok ${escapeHtml(record.year || '')}">
      <!-- 1. Nagłówek rozliczenia -->
      <header class="as-header">
        <div class="as-header__info">
          <div class="as-header__badges">
            <span class="as-apt-chip">Lokal ${escapeHtml(record.apartmentCode || '—')}</span>
            <span class="as-date-chip">Stan na <strong class="num">${escapeHtml(formatSettlementDatePl(record.asOfDate))}</strong></span>
            <span class="badge ${balMeta.badgeClass}">${balMeta.label}</span>
          </div>
          <h3 class="as-header__title">
            <span class="silver-text">Rozliczenie roczne ${escapeHtml(record.year || '')}</span>
          </h3>
          <div class="as-header__owner">
            <span class="as-header__owner-label">Właściciel z dokumentu:</span>
            <strong class="as-header__owner-name">${escapeHtml(record.ownerName || 'Brak danych')}</strong>
          </div>
          ${
            coopParts.length > 0
              ? `<p class="as-header__coop">${coopParts.join(' · ')}</p>`
              : ''
          }
        </div>

        <div class="as-header__controls">
          ${yearSwitcherHtml}
          <div class="as-header__actions">
            ${
              record.pdfUrl
                ? `<a
                    href="${escapeHtml(record.pdfUrl)}"
                    download="${escapeHtml(downloadName)}"
                    class="btn btn--silver btn--sm as-download-btn"
                    data-as-download-pdf="${escapeHtml(record.pdfUrl)}"
                  >
                    <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
                      <path d="M10 3v9.5m0 0-3.5-3.5M10 12.5 13.5 9" stroke-linecap="round" stroke-linejoin="round" />
                      <path d="M4 14.5v1a1.5 1.5 0 0 0 1.5 1.5h9a1.5 1.5 0 0 0 1.5-1.5v-1" stroke-linecap="round" />
                    </svg>
                    <span>Pobierz PDF (${escapeHtml(record.year || '')})${pdfSizeLabel ? ` · ${pdfSizeLabel}` : ''}</span>
                  </a>`
                : ''
            }
            ${
              mode === 'admin' && showDelete
                ? isConfirmingDelete
                  ? `<div class="as-delete-confirm" role="alert">
                      <span>Usunąć rok ${escapeHtml(record.year)}?</span>
                      <button type="button" class="btn btn--danger btn--xs" data-as-delete-confirm="${escapeHtml(record.id)}" ${deleting ? 'disabled' : ''}>
                        ${deleting ? 'Usuwanie…' : 'Tak, usuń'}
                      </button>
                      <button type="button" class="btn btn--ghost btn--xs" data-as-delete-cancel ${deleting ? 'disabled' : ''}>
                        Anuluj
                      </button>
                    </div>`
                  : `<button type="button" class="btn btn--danger btn--sm" data-as-delete-ask="${escapeHtml(record.id)}">
                      Usuń ten rok
                    </button>`
                : ''
            }
          </div>
        </div>
      </header>

      ${
        warnings.length > 0
          ? `<div class="as-warnings" role="note" aria-label="Ostrzeżenia parsera PDF">
              <div class="as-warnings__title">
                <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
                  <path d="M10 3.2 2.6 16.2h14.8L10 3.2Z" stroke-linejoin="round" />
                  <path d="M10 8.2v3.6M10 14.2h.01" stroke-linecap="round" />
                </svg>
                <span>Uwagi parsera dokumentu (${warnings.length})</span>
              </div>
              <ul class="as-warnings__list">
                ${warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}
              </ul>
            </div>`
          : ''
      }

      <!-- 2. Karty KPI -->
      <section class="as-kpi-grid" aria-label="Podsumowanie kwot rozliczenia">
        <div class="as-kpi ${balMeta.cardClass}">
          <span class="as-kpi__label">Saldo końcowe (E + F − D)</span>
          <span class="as-kpi__value num ${balMeta.valClass}">${formatSettlementSignedPln(finalBalance)}</span>
          <span class="as-kpi__hint">${balMeta.hint}</span>
        </div>
        <div class="as-kpi">
          <span class="as-kpi__label">Obciążenie razem (D)</span>
          <span class="as-kpi__value num">${formatSettlementPln(totalD)}</span>
          <span class="as-kpi__hint">Suma sekcji A + B + C</span>
        </div>
        <div class="as-kpi">
          <span class="as-kpi__label">Wpłaty w roku (E)</span>
          <span class="as-kpi__value num">${formatSettlementPln(paymentsE)}</span>
          <span class="as-kpi__hint">Wpłaty bankowe w ${escapeHtml(summary.paymentsYear ?? record.year ?? '')} r.</span>
        </div>
        <div class="as-kpi">
          <span class="as-kpi__label">Stan po roku poprz. (F)</span>
          <span class="as-kpi__value num ${priorF > 0.005 ? 'as-val--positive' : priorF < -0.005 ? 'as-val--negative' : ''}">${formatSettlementSignedPln(priorF)}</span>
          <span class="as-kpi__hint">Bilans po rozliczeniu ${escapeHtml(summary.priorYear ?? (record.year ? record.year - 1 : ''))} r.</span>
        </div>
        <div class="as-kpi">
          <span class="as-kpi__label">Stały czynsz miesięczny</span>
          <span class="as-kpi__value num">${formatSettlementPln(fixed.monthlyFixed)}</span>
          <span class="as-kpi__hint">Rocznie: ${formatSettlementPln(totalA)}</span>
        </div>
      </section>

      <!-- 3. Proporcjonalny pasek udziału kosztów A / B / C -->
      <section class="as-share-card" aria-label="Struktura kosztów rocznych">
        <div class="as-share-card__head">
          <span class="as-share-card__title">Struktura obciążenia rocznego (D = ${formatSettlementPln(totalD)})</span>
          <span class="as-share-card__sub">Udział poszczególnych kategorii kosztów</span>
        </div>
        <div class="as-share-bar" role="img" aria-label="A Stały czynsz ${formatSharePct(totalA, shareBase)}, B Woda i ścieki ${formatSharePct(totalB, shareBase)}, C Pozostałe opłaty ${formatSharePct(totalC, shareBase)}">
          ${totalA > 0 ? `<div class="as-share-seg as-share-seg--a" style="flex-grow:${Math.max(pctA, 0.1)};"></div>` : ''}
          ${totalB > 0 ? `<div class="as-share-seg as-share-seg--b" style="flex-grow:${Math.max(pctB, 0.1)};"></div>` : ''}
          ${totalC > 0 ? `<div class="as-share-seg as-share-seg--c" style="flex-grow:${Math.max(pctC, 0.4)};"></div>` : ''}
        </div>
        <div class="as-share-legend">
          <div class="as-share-legend__item">
            <span class="as-share-dot as-share-dot--a" aria-hidden="true"></span>
            <span class="as-share-legend__name">A. Stały czynsz</span>
            <strong class="num">${formatSettlementPln(totalA)}</strong>
            <span class="as-share-legend__pct num">(${formatSharePct(totalA, shareBase)})</span>
          </div>
          <div class="as-share-legend__item">
            <span class="as-share-dot as-share-dot--b" aria-hidden="true"></span>
            <span class="as-share-legend__name">B. Woda i ścieki</span>
            <strong class="num">${formatSettlementPln(totalB)}</strong>
            <span class="as-share-legend__pct num">(${formatSharePct(totalB, shareBase)})</span>
          </div>
          <div class="as-share-legend__item">
            <span class="as-share-dot as-share-dot--c" aria-hidden="true"></span>
            <span class="as-share-legend__name">C. Pozostałe opłaty</span>
            <strong class="num">${formatSettlementPln(totalC)}</strong>
            <span class="as-share-legend__pct num">(${formatSharePct(totalC, shareBase)})</span>
          </div>
        </div>
      </section>

      <!-- 4. Sekcja A — Stały czynsz za mieszkanie -->
      <section class="as-section" aria-labelledby="as-sec-a-${escapeHtml(record.id)}">
        <div class="as-section__head">
          <div>
            <h4 id="as-sec-a-${escapeHtml(record.id)}" class="as-section__title">A. Stały czynsz za mieszkanie</h4>
            <p class="as-section__sub">Stawki opłat stałych obowiązujące w rozliczeniu za ${escapeHtml(record.year || '')} r.</p>
          </div>
          <div class="as-section__sum">
            <span>Suma A</span>
            <strong class="num">${formatSettlementPln(totalA)}</strong>
          </div>
        </div>

        <div class="as-fixed-grid">
          <div class="as-fixed-item">
            <span class="as-fixed-item__label">Fundusz eksploatacyjny</span>
            <strong class="as-fixed-item__val num">${formatSettlementPln(fixed.exploitationRatePerM2)} / m²</strong>
          </div>
          <div class="as-fixed-item">
            <span class="as-fixed-item__label">Fundusz remontowy</span>
            <strong class="as-fixed-item__val num">${renovationRateText}</strong>
          </div>
          <div class="as-fixed-item">
            <span class="as-fixed-item__label">Centralne ogrzewanie</span>
            <strong class="as-fixed-item__val num">${formatSettlementPln(fixed.heatingRatePerM2)} / m²</strong>
          </div>
          <div class="as-fixed-item as-fixed-item--accent">
            <span class="as-fixed-item__label">Czynsz stały (miesięcznie / rocznie)</span>
            <strong class="as-fixed-item__val num">${formatSettlementPln(fixed.monthlyFixed)} / mies.</strong>
            <span class="as-fixed-item__sub num">Rocznie (12 mies.): ${formatSettlementPln(totalA)}</span>
          </div>
        </div>
      </section>

      <!-- 5. Sekcja B — Woda i ścieki w mieszkaniu -->
      <section class="as-section" aria-labelledby="as-sec-b-${escapeHtml(record.id)}">
        <div class="as-section__head">
          <div>
            <h4 id="as-sec-b-${escapeHtml(record.id)}" class="as-section__title">B. Woda i ścieki w mieszkaniu</h4>
            <p class="as-section__sub">Rozliczenie rzeczywistego zużycia wody zimnej (ZW), gorącej (CW) oraz odprowadzania ścieków.</p>
          </div>
          <div class="as-section__sum">
            <span>Suma B</span>
            <strong class="num">${formatSettlementPln(totalB)}</strong>
          </div>
        </div>

        <div class="as-utility-stack">
          ${renderColdWaterBlockHtml(water.coldWater)}

          <div class="as-utility-block">
            <div class="as-utility-block__head">
              <div>
                <h4 class="as-utility-block__title">Woda gorąca (CW)</h4>
                <p class="as-utility-block__sub">Podgrzanie i dostawa wody ciepłej w lokalu</p>
              </div>
              <div class="as-utility-block__total">
                <span class="as-utility-block__usage num">${formatSettlementNum(hotWater.usage, 2)} m³</span>
                <strong class="num">${formatSettlementPln(hotWater.cost)}</strong>
              </div>
            </div>
            <div class="table-wrap">
              <table class="as-table">
                <thead>
                  <tr>
                    <th>Odczyt początkowy [m³]</th>
                    <th class="col-num">Odczyt końcowy [m³]</th>
                    <th class="col-num">Zużycie [m³]</th>
                    <th class="col-num">Stawka [zł/m³]</th>
                    <th class="col-num">Kwota</th>
                  </tr>
                </thead>
                <tbody>
                  <tr>
                    <td class="num">${formatSettlementNum(hotWater.meterStart, 2)}</td>
                    <td class="col-num num">${formatSettlementNum(hotWater.meterEnd, 2)}</td>
                    <td class="col-num num">${formatSettlementNum(hotWater.usage, 2)}</td>
                    <td class="col-num num">${formatSettlementPln(hotWater.rate)}</td>
                    <td class="col-num num"><strong>${formatSettlementPln(hotWater.cost)}</strong></td>
                  </tr>
                </tbody>
              </table>
            </div>
          </div>

          <div class="as-utility-block">
            <div class="as-utility-block__head">
              <div>
                <h4 class="as-utility-block__title">Ścieki (CW + ZW)</h4>
                <p class="as-utility-block__sub">Suma zużycia wody gorącej i zimnej pomnożona przez stawkę za m³</p>
              </div>
              <div class="as-utility-block__total">
                <span class="as-utility-block__usage num">${formatSettlementNum(sewage.totalUsage, 2)} m³</span>
                <strong class="num">${formatSettlementPln(sewage.cost)}</strong>
              </div>
            </div>
            <div class="as-sewage-formula num">
              <span>CW <strong>${formatSettlementNum(sewage.hotWaterUsage, 2)} m³</strong></span>
              <span class="as-dim">+</span>
              <span>ZW <strong>${formatSettlementNum(sewage.coldWaterUsage, 2)} m³</strong></span>
              <span class="as-dim">=</span>
              <span><strong>${formatSettlementNum(sewage.totalUsage, 2)} m³</strong></span>
              <span class="as-dim">×</span>
              <span>${formatSettlementPln(sewage.rate)} / m³</span>
              <span class="as-dim">=</span>
              <strong class="as-sewage-formula__cost">${formatSettlementPln(sewage.cost)}</strong>
            </div>
          </div>
        </div>
      </section>

      <!-- 6. Sekcja C — Pozostałe opłaty -->
      <section class="as-section" aria-labelledby="as-sec-c-${escapeHtml(record.id)}">
        <div class="as-section__head">
          <div>
            <h4 id="as-sec-c-${escapeHtml(record.id)}" class="as-section__title">C. Pozostałe opłaty (prąd i ogródki)</h4>
            <p class="as-section__sub">Energia elektryczna w piwnicy, garażu i na ogródkach oraz woda na ogródkach działkowych.</p>
          </div>
          <div class="as-section__sum">
            <span>Suma C</span>
            <strong class="num">${formatSettlementPln(totalC)}</strong>
          </div>
        </div>

        <div class="table-wrap">
          <table class="as-table">
            <thead>
              <tr>
                <th>Pozycja</th>
                <th class="col-num">Stan pocz.</th>
                <th>Wymiana licznika</th>
                <th class="col-num">Stan końc.</th>
                <th class="col-num">Zużycie</th>
                <th class="col-num">Stawka</th>
                <th class="col-num">Kwota</th>
              </tr>
            </thead>
            <tbody>
              ${renderElectricityRowHtml('Prąd w piwnicy', other.basementElectricity)}
              ${renderElectricityRowHtml('Prąd na ogródkach', other.allotmentElectricity)}
              ${renderElectricityRowHtml('Prąd w garażach', other.garageElectricity)}
              <tr>
                <td>
                  <strong>Woda na ogródkach</strong>
                  <span class="as-unit-tag">m³</span>
                </td>
                <td class="col-num as-dim">—</td>
                <td><span class="as-dim">Rozliczenie ryczałtowe / licznik</span></td>
                <td class="col-num as-dim">—</td>
                <td class="col-num num">${formatSettlementNum(allotmentWater.usage, 3)} m³</td>
                <td class="col-num num">${formatSettlementPln(allotmentWater.rate)}</td>
                <td class="col-num num"><strong>${formatSettlementPln(allotmentWater.cost)}</strong></td>
              </tr>
            </tbody>
          </table>
        </div>
      </section>

      <!-- 7. Podsumowanie finansowe D / E / F -->
      <section class="as-section as-section--summary" aria-labelledby="as-sec-def-${escapeHtml(record.id)}">
        <div class="as-section__head">
          <div>
            <h4 id="as-sec-def-${escapeHtml(record.id)}" class="as-section__title">Podsumowanie finansowe (D / E / F)</h4>
            <p class="as-section__sub">Zestawienie obciążeń rocznych, dokonanych wpłat oraz bilansu z roku poprzedniego.</p>
          </div>
        </div>

        <div class="as-recon-table" role="table" aria-label="Tabela wyrównawcza rozliczenia">
          <div class="as-recon-row" role="row">
            <span role="cell">A. Stały czynsz za mieszkanie</span>
            <strong role="cell" class="num">${formatSettlementPln(totalA)}</strong>
          </div>
          <div class="as-recon-row" role="row">
            <span role="cell">B. Woda i ścieki w mieszkaniu</span>
            <strong role="cell" class="num">${formatSettlementPln(totalB)}</strong>
          </div>
          <div class="as-recon-row" role="row">
            <span role="cell">C. Pozostałe opłaty (prąd, ogródki)</span>
            <strong role="cell" class="num">${formatSettlementPln(totalC)}</strong>
          </div>
          <div class="as-recon-row as-recon-row--subtotal" role="row">
            <span role="cell"><strong>D. Obciążenie razem (A + B + C)</strong></span>
            <strong role="cell" class="num">${formatSettlementPln(totalD)}</strong>
          </div>
          <div class="as-recon-row" role="row">
            <span role="cell">E. Wpłaty w roku ${escapeHtml(summary.paymentsYear ?? record.year ?? '')} (konto bankowe)</span>
            <strong role="cell" class="num">${formatSettlementPln(paymentsE)}</strong>
          </div>
          <div class="as-recon-row" role="row">
            <span role="cell">F. Stan wpłat po rozliczeniu roku ${escapeHtml(summary.priorYear ?? (record.year ? record.year - 1 : ''))}</span>
            <strong role="cell" class="num ${priorF > 0.005 ? 'as-val--positive' : priorF < -0.005 ? 'as-val--negative' : ''}">${formatSettlementSignedPln(priorF)}</strong>
          </div>
          <div class="as-recon-row as-recon-row--final ${balMeta.cardClass}" role="row">
            <div role="cell" class="as-recon-final-label">
              <strong>Obecna kwota (E + F − D)</strong>
              <span class="badge ${balMeta.badgeClass}">${balMeta.label}</span>
            </div>
            <strong role="cell" class="as-recon-final-val num ${balMeta.valClass}">${formatSettlementSignedPln(finalBalance)}</strong>
          </div>
        </div>
      </section>
    </article>
  `;
}
