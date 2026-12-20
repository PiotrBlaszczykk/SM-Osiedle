import { api } from '../api.js';
import { escapeHtml, formatDateTime, formatPLN, formatSignedPLN } from '../calc.js';
import {
  formatFullPeriodLabel,
  formatM3,
  formatM3Raw,
  formatVoltage,
  mountWaterChart,
} from '../../shared/waterChart.js';

function formatReadingDate(raw) {
  if (!raw) return '—';
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return formatDateTime(s);
  return s;
}

function renderBatteryBadge(meterOrApt, { isMain = false } = {}) {
  const voltage = meterOrApt?.voltage ?? meterOrApt?.minVoltage ?? null;
  const low = Boolean(meterOrApt?.batteryLow ?? meterOrApt?.hasLowBattery);
  const watch = Boolean(meterOrApt?.batteryWatch ?? meterOrApt?.hasWatchBattery);

  if (low) {
    return `<span class="badge badge--negative">Wymień baterię (&lt;&nbsp;3,00&nbsp;V) · ${formatVoltage(voltage)}</span>`;
  }
  if (watch) {
    const label = isMain
      ? 'Niskie napięcie — obserwuj (studnia)'
      : 'Niskie napięcie (3,0–3,15 V)';
    return `<span class="badge badge--warn">${label} · ${formatVoltage(voltage)}</span>`;
  }
  if (voltage !== null && voltage !== undefined) {
    return `<span class="badge badge--positive">Bateria OK · ${formatVoltage(voltage)}</span>`;
  }
  return `<span class="badge">Brak pomiaru napięcia</span>`;
}

function renderAdminFlagsForRow(apt) {
  const badges = [];
  if (apt.hasLowBattery) {
    badges.push(`<span class="badge badge--negative">Bateria &lt; 3 V</span>`);
  } else if (apt.hasWatchBattery) {
    badges.push(`<span class="badge badge--warn">Bateria ${formatVoltage(apt.minVoltage)}</span>`);
  }
  if (apt.hasMagnet) {
    badges.push(`<span class="badge badge--negative badge--strong">Magnes</span>`);
  }
  if (apt.hasFraud) {
    const note = (apt.fraudNotes || []).filter((n) => !/^magnes$/i.test(String(n).trim())).join(', ');
    if (note) {
      badges.push(`<span class="badge badge--negative" title="${escapeHtml(note)}">Fraud: ${escapeHtml(note)}</span>`);
    } else if (!apt.hasMagnet) {
      badges.push(`<span class="badge badge--negative">Fraud</span>`);
    }
  }
  if (apt.hasReverse) {
    const revTxt = apt.reverseM3Total > 0 ? `Wsteczne: ${formatM3Raw(apt.reverseM3Total, 3)} m³` : 'Przepływ wsteczny';
    badges.push(`<span class="badge badge--warn">${escapeHtml(revTxt)}</span>`);
  }
  if (badges.length === 0) {
    return `<span style="color:var(--text-dim);font-size:0.8rem;">Brak alertów</span>`;
  }
  return `<div class="water-flag-list">${badges.join('')}</div>`;
}

function renderMeterAdminFlagsBox(meter, label) {
  if (!meter) return '';
  const items = [];
  if (meter.batteryLow) items.push(`<strong>Bateria krytyczna:</strong> ${formatVoltage(meter.voltage)} (&lt; 3,00 V — konieczna wymiana)`);
  else if (meter.batteryWatch) items.push(`<strong>Niskie napięcie:</strong> ${formatVoltage(meter.voltage)} (3,00–3,15 V — do obserwacji)`);
  if (meter.magnetFlag) items.push(`<strong>Wykryto magnes:</strong> flaga Magnes aktywna`);
  if (meter.fraud) items.push(`<strong>Fraud:</strong> ${escapeHtml(meter.fraud)}`);
  if (meter.hasReverseAlert) {
    const m3Part = meter.reverseM3 > 0 ? `${formatM3Raw(meter.reverseM3, 3)} m³` : 'flaga aktywna';
    const monthsPart = meter.reverseMonths ? ` (${escapeHtml(meter.reverseMonths)})` : '';
    items.push(`<strong>Przepływ wsteczny:</strong> ${m3Part}${monthsPart}`);
  }
  if (meter.qmaxLeak) items.push(`<strong>Qmax / Utrata wody:</strong> ${escapeHtml(meter.qmaxLeak)}`);
  if (meter.alarms) items.push(`<strong>Alarmy:</strong> ${escapeHtml(meter.alarms)}`);
  if (meter.otherAlarms) items.push(`<strong>Inne alarmy:</strong> ${escapeHtml(meter.otherAlarms)}`);

  if (items.length === 0) return '';
  return `
    <div class="water-admin-flag-group">
      <div class="water-admin-flag-group__title">${escapeHtml(label)} · nr ${escapeHtml(meter.meterNumber || '—')}</div>
      <ul class="water-admin-flag-group__list">
        ${items.map((it) => `<li>${it}</li>`).join('')}
      </ul>
    </div>
  `;
}

function getAvailableYears(overview) {
  const years = new Set();
  const months = overview?.summary?.monthsRange?.months || [];
  for (const m of months) {
    const y = Number.parseInt(String(m).slice(0, 4), 10);
    if (Number.isFinite(y)) years.add(y);
  }
  if (overview?.summary?.year) years.add(Number(overview.summary.year));
  if (years.size === 0) years.add(new Date().getFullYear());
  return [...years].sort((a, b) => b - a);
}

function renderOverviewSubTab(overview, state) {
  const mainMeter = overview?.mainMeter || null;
  const summary = overview?.summary || {};
  const alerts = overview?.alerts || {
    lowBattery: [],
    watchBattery: [],
    fraud: [],
    magnet: [],
    reverseFlow: [],
  };
  const apartments = overview?.apartments || [];

  const fraudAptSet = new Set([
    ...alerts.fraud.filter((a) => !a.isMain && a.apartmentCode).map((a) => a.apartmentCode),
    ...alerts.magnet.filter((a) => !a.isMain && a.apartmentCode).map((a) => a.apartmentCode),
  ]);
  const reverseAptSet = new Set(
    alerts.reverseFlow.filter((a) => !a.isMain && a.apartmentCode).map((a) => a.apartmentCode)
  );
  const lowBattAptCount = apartments.filter((a) => a.hasLowBattery).length;
  const watchBattAptCount = apartments.filter((a) => a.hasWatchBattery).length;

  const activeFilter = state.waterFilter || 'all';
  const search = (state.waterSearch || '').trim().toLowerCase();

  const filteredApartments = apartments.filter((apt) => {
    if (activeFilter === 'low_battery' && !apt.hasLowBattery) return false;
    if (activeFilter === 'watch_battery' && !apt.hasWatchBattery && !apt.hasLowBattery) return false;
    if (activeFilter === 'fraud' && !apt.hasFraud && !apt.hasMagnet) return false;
    if (activeFilter === 'reverse' && !apt.hasReverse) return false;
    if (search) {
      const hay = `${apt.apartmentCode} ${apt.address} blok ${apt.block} ${apt.fraudNotes?.join(' ') || ''}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  const mainAdminFlags = mainMeter ? renderMeterAdminFlagsBox(mainMeter, 'Wodomierz główny — Osiedle 14') : '';

  const diffValue = summary.lastMonthDiffM3;
  const diffTone =
    diffValue === null || diffValue === undefined
      ? ''
      : diffValue > 25
        ? 'color:var(--warn);'
        : 'color:var(--text);';

  return `
    <!-- Wodomierz główny — Osiedle 14 -->
    <section class="card water-main-card" aria-labelledby="water-main-title">
      <div class="card__header">
        <div>
          <p class="water-eyebrow">Wodomierz główny całego osiedla · Studnia przy budynku administracji</p>
          <h2 id="water-main-title" class="card__title">Wodomierz główny — ${escapeHtml(mainMeter?.addressLabel || 'Osiedle 14')}</h2>
          <p class="card__sub">
            ${
              mainMeter
                ? `Nr wodomierza: <strong class="num" style="color:var(--text);">${escapeHtml(mainMeter.meterNumber || '—')}</strong> · Ostatni odczyt: <strong class="num" style="color:var(--text);">${escapeHtml(formatReadingDate(mainMeter.latestReadingAt))}</strong>`
                : 'Brak zaimportowanych danych wodomierza głównego.'
            }
          </p>
        </div>
        ${mainMeter ? renderBatteryBadge(mainMeter, { isMain: true }) : ''}
      </div>

      ${
        mainMeter
          ? `<div class="water-main-kpis">
              <div class="water-metric-box">
                <span class="water-metric-box__label">Aktualny stan licznika</span>
                <strong class="water-metric-box__val num">${formatM3(mainMeter.latestReading, 2)}</strong>
                <span class="water-metric-box__hint">Odczyt z ${escapeHtml(formatReadingDate(mainMeter.latestReadingAt))}</span>
              </div>
              <div class="water-metric-box ${mainMeter.batteryLow ? 'is-danger' : mainMeter.batteryWatch ? 'is-warn' : ''}">
                <span class="water-metric-box__label">Napięcie baterii (studnia)</span>
                <strong class="water-metric-box__val num">${formatVoltage(mainMeter.voltage)}</strong>
                <span class="water-metric-box__hint">
                  ${
                    mainMeter.batteryLow
                      ? 'Wymień baterię (&lt; 3,00 V)'
                      : mainMeter.batteryWatch
                        ? 'Niskie napięcie — obserwuj (studnia)'
                        : 'Prawidłowe (&ge; 3,15 V)'
                  }
                </span>
              </div>
              <div class="water-metric-box">
                <span class="water-metric-box__label">Zużycie główne (${escapeHtml(summary.latestPeriodLabel || 'ost. mies.')})</span>
                <strong class="water-metric-box__val num">${summary.mainLastMonthM3 !== null ? formatM3(summary.mainLastMonthM3, 2) : '—'}</strong>
                <span class="water-metric-box__hint">Suma 72 mieszkań: <strong class="num">${formatM3(summary.apartmentsLastMonthM3, 2)}</strong></span>
              </div>
              <div class="water-metric-box">
                <span class="water-metric-box__label">Różnica / ubytki w sieci</span>
                <strong class="water-metric-box__val num" style="${diffTone}">
                  ${diffValue !== null && diffValue !== undefined ? `${diffValue > 0 ? '+' : ''}${formatM3(diffValue, 2)}` : '—'}
                </strong>
                <span class="water-metric-box__hint">Wodomierz główny minus suma mieszkań</span>
              </div>
            </div>

            ${
              mainAdminFlags
                ? `<div class="water-admin-warning" role="region" aria-label="Flagi techniczne wodomierza głównego">
                    <div class="water-admin-warning__head">
                      <span class="badge badge--negative">Tylko dla zarządcy</span>
                      <strong>Wykryte flagi na wodomierzu głównym</strong>
                    </div>
                    ${mainAdminFlags}
                  </div>`
                : ''
            }

            <div id="water-main-chart-host" class="water-chart-host"></div>`
          : `<div class="empty-state">Wgraj plik CSV z systemu BMeters HydroLink, aby wyświetlić dane wodomierza głównego.</div>`
      }
    </section>

    <!-- Podsumowanie alertów — klikane filtry tabeli -->
    <section aria-label="Podsumowanie alertów wodomierzy" class="water-alerts-grid">
      <button
        type="button"
        class="water-alert-tile water-alert-tile--danger ${activeFilter === 'low_battery' ? 'is-active' : ''}"
        data-water-filter-tile="low_battery"
      >
        <span class="water-alert-tile__label">Bateria &lt; 3,00 V</span>
        <strong class="water-alert-tile__count num">${alerts.lowBattery.length}</strong>
        <span class="water-alert-tile__sub">${lowBattAptCount > 0 ? `${lowBattAptCount} lokali do wymiany` : 'Wszystkie powyżej 3,00 V'}</span>
      </button>

      <button
        type="button"
        class="water-alert-tile water-alert-tile--warn ${activeFilter === 'watch_battery' ? 'is-active' : ''}"
        data-water-filter-tile="watch_battery"
      >
        <span class="water-alert-tile__label">Bateria niska (3,0–3,15 V)</span>
        <strong class="water-alert-tile__count num">${alerts.watchBattery.length}</strong>
        <span class="water-alert-tile__sub">
          ${
            alerts.watchBattery.some((x) => x.isMain)
              ? `W tym wodomierz główny Osiedle 14 (${formatVoltage(mainMeter?.voltage)})`
              : watchBattAptCount > 0
                ? `${watchBattAptCount} lokali do obserwacji`
                : 'Brak liczników w strefie ostrzegawczej'
          }
        </span>
      </button>

      <button
        type="button"
        class="water-alert-tile water-alert-tile--danger ${activeFilter === 'fraud' ? 'is-active' : ''}"
        data-water-filter-tile="fraud"
      >
        <span class="water-alert-tile__label">Fraud / Magnes</span>
        <strong class="water-alert-tile__count num">${alerts.fraud.length}</strong>
        <span class="water-alert-tile__sub">
          ${alerts.magnet.length > 0 ? `W tym ${alerts.magnet.length}× Magnes · ` : ''}${fraudAptSet.size} lokali (+ główny)
        </span>
      </button>

      <button
        type="button"
        class="water-alert-tile water-alert-tile--amber ${activeFilter === 'reverse' ? 'is-active' : ''}"
        data-water-filter-tile="reverse"
      >
        <span class="water-alert-tile__label">Przepływ wsteczny (m³ wsteczne)</span>
        <strong class="water-alert-tile__count num">${alerts.reverseFlow.length}</strong>
        <span class="water-alert-tile__sub">${reverseAptSet.size} lokali z odnotowanym przepływem wstecznym</span>
      </button>
    </section>

    <!-- Tabela 72 mieszkań -->
    <section class="card" id="water-apartments-card" aria-labelledby="water-apts-title">
      <div class="card__header">
        <div>
          <h2 id="water-apts-title" class="card__title">Wodomierze mieszkań (${summary.apartmentsWithDataCount || 0} / ${summary.totalApartments || 72})</h2>
          <p class="card__sub">Kliknij wybrany lokal, aby otworzyć interaktywny wykres ZW/CW, pełne flagi zarządcy i ustawić zaliczkę miesięczną.</p>
        </div>
        <span class="badge badge--info">
          Zakres historii: ${escapeHtml(summary.monthsRange?.fromLabel || '—')} – ${escapeHtml(summary.monthsRange?.toLabel || '—')}
        </span>
      </div>

      <div class="water-table-toolbar">
        <input
          type="search"
          id="water-apt-search"
          class="input input--compact"
          placeholder="Szukaj lokalu (np. 10/2, 12/3, 1/6, Magnes)…"
          value="${escapeHtml(state.waterSearch || '')}"
          style="max-width:300px;"
        />

        <div class="filter-tabs" role="tablist" aria-label="Filtruj listę mieszkań">
          <button type="button" class="filter-tab ${activeFilter === 'all' ? 'is-active' : ''}" data-water-filter="all">
            Wszystkie (${apartments.length})
          </button>
          <button type="button" class="filter-tab ${activeFilter === 'fraud' ? 'is-active' : ''}" data-water-filter="fraud">
            Alerty Fraud / Magnes (${apartments.filter((a) => a.hasFraud || a.hasMagnet).length})
          </button>
          <button type="button" class="filter-tab ${activeFilter === 'reverse' ? 'is-active' : ''}" data-water-filter="reverse">
            Przepływ wsteczny (${apartments.filter((a) => a.hasReverse).length})
          </button>
          <button type="button" class="filter-tab ${activeFilter === 'low_battery' || activeFilter === 'watch_battery' ? 'is-active' : ''}" data-water-filter="watch_battery">
            Niska bateria (${apartments.filter((a) => a.hasLowBattery || a.hasWatchBattery).length})
          </button>
        </div>
      </div>

      <div class="table-wrap">
        <table class="data-table water-table">
          <thead>
            <tr>
              <th>Lokal</th>
              <th class="col-num">Stan ZW</th>
              <th class="col-num">Stan CW</th>
              <th class="col-num">Ost. mies. (${escapeHtml(summary.latestPeriodLabel || '—')})</th>
              <th class="col-num">Bateria (min)</th>
              <th>Flagi zarządcy</th>
              <th class="col-num">Zaliczka / mies.</th>
              <th style="width:105px;"></th>
            </tr>
          </thead>
          <tbody>
            ${
              filteredApartments.length === 0
                ? `<tr><td colspan="8" class="empty-state" style="padding:28px;">Brak lokali pasujących do wybranego filtra.</td></tr>`
                : filteredApartments
                    .map((apt) => {
                      const rowTone =
                        apt.hasMagnet || apt.hasFraud || apt.hasLowBattery
                          ? 'water-row--danger'
                          : apt.hasReverse || apt.hasWatchBattery
                            ? 'water-row--warn'
                            : '';
                      const battStyle = apt.hasLowBattery
                        ? 'color:var(--negative);font-weight:700;'
                        : apt.hasWatchBattery
                          ? 'color:var(--warn);font-weight:650;'
                          : 'color:var(--text-muted);';
                      return `
                        <tr class="water-row ${rowTone}" data-water-open-apt="${escapeHtml(apt.apartmentCode)}" tabindex="0">
                          <td>
                            <strong style="color:#fff;">${escapeHtml(apt.apartmentCode)}</strong>
                            <span style="display:block;font-size:0.75rem;color:var(--text-dim);">Blok ${escapeHtml(apt.block)} · kl. ${apt.staircase}</span>
                          </td>
                          <td class="col-num num">${apt.zwLatestReading !== null ? formatM3(apt.zwLatestReading, 2) : '—'}</td>
                          <td class="col-num num">${apt.cwLatestReading !== null ? formatM3(apt.cwLatestReading, 2) : '—'}</td>
                          <td class="col-num num" style="font-weight:600;">${apt.hasData ? formatM3(apt.lastMonthM3, 2) : '—'}</td>
                          <td class="col-num num" style="${battStyle}">${formatVoltage(apt.minVoltage)}</td>
                          <td>${renderAdminFlagsForRow(apt)}</td>
                          <td class="col-num num" style="color:${apt.monthlyAdvance !== null ? '#fff' : 'var(--text-dim)'};">
                            ${apt.monthlyAdvance !== null ? formatPLN(apt.monthlyAdvance) : 'Nieustawiona'}
                          </td>
                          <td style="text-align:right;">
                            <button type="button" class="btn btn--ghost btn--xs" data-water-open-apt-btn="${escapeHtml(apt.apartmentCode)}">
                              Wykres →
                            </button>
                          </td>
                        </tr>
                      `;
                    })
                    .join('')
            }
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function getRateComponents(rate) {
  const cold = Number(rate?.coldWaterPricePerM3 ?? 0);
  const sewage = Number(rate?.sewagePricePerM3 ?? 0);
  const heating = Number(rate?.hotWaterHeatingPricePerM3 ?? 0);
  const coldTotal =
    rate?.coldWaterTotalPricePerM3 !== undefined && rate?.coldWaterTotalPricePerM3 !== null
      ? Number(rate.coldWaterTotalPricePerM3)
      : Math.round((cold + sewage) * 100) / 100;
  const hotTotal =
    rate?.hotWaterTotalPricePerM3 !== undefined && rate?.hotWaterTotalPricePerM3 !== null
      ? Number(rate.hotWaterTotalPricePerM3)
      : Math.round((cold + sewage + heating) * 100) / 100;
  return { cold, sewage, heating, coldTotal, hotTotal };
}

function renderRatesSubTab(overview, state) {
  const rates = overview?.rates || [];
  const latest = rates[rates.length - 1] || {
    effectiveFrom: '2025-01',
    coldWaterPricePerM3: 4.46,
    sewagePricePerM3: 0.0,
    hotWaterHeatingPricePerM3: 40.0,
    coldWaterTotalPricePerM3: 4.46,
    hotWaterTotalPricePerM3: 44.46,
  };
  const latestComp = getRateComponents(latest);
  const editingId = state.waterEditingRateId || null;

  return `
    <section class="card" aria-labelledby="water-rates-title">
      <div class="card__header">
        <div>
          <h2 id="water-rates-title" class="card__title">Stawki wody, ścieków i podgrzania (od wybranego miesiąca)</h2>
          <p class="card__sub">Stawka za ścieki doliczana jest w mieszkaniach do każdego 1 m³ wody zimnej i ciepłej. Każdy wpis obowiązuje od wskazanego miesiąca aż do kolejnej zmiany.</p>
        </div>
        <span class="badge badge--info">ZW: ${formatPLN(latestComp.coldTotal)}/m³ · CW: ${formatPLN(latestComp.hotTotal)}/m³</span>
      </div>

      <div class="water-rate-hero">
        <div class="water-metric-box">
          <span class="water-metric-box__label">Woda zimna (sama woda)</span>
          <strong class="water-metric-box__val num">${formatPLN(latestComp.cold)} / m³</strong>
          <span class="water-metric-box__hint">Obowiązuje od ${escapeHtml(formatFullPeriodLabel(latest.effectiveFrom))}</span>
        </div>
        <div class="water-metric-box">
          <span class="water-metric-box__label">Ścieki (odprowadzanie)</span>
          <strong class="water-metric-box__val num">${formatPLN(latestComp.sewage)} / m³</strong>
          <span class="water-metric-box__hint">Doliczane do wody zimnej (ZW) i ciepłej (CW)</span>
        </div>
        <div class="water-metric-box">
          <span class="water-metric-box__label">Podgrzanie wody ciepłej (CW)</span>
          <strong class="water-metric-box__val num">+${formatPLN(latestComp.heating)} / m³</strong>
          <span class="water-metric-box__hint">Koszt podgrzania przez spółdzielnię</span>
        </div>
      </div>

      <div class="water-rate-totals">
        <div class="water-metric-box is-highlight">
          <span class="water-metric-box__label">Łączna cena 1 m³ wody zimnej (ZW) w mieszkaniu</span>
          <strong class="water-metric-box__val num">${formatPLN(latestComp.coldTotal)} / m³</strong>
          <span class="water-metric-box__hint">Woda zimna (${formatPLN(latestComp.cold)}) + ścieki (${formatPLN(latestComp.sewage)})</span>
        </div>
        <div class="water-metric-box is-highlight-warm">
          <span class="water-metric-box__label">Łączna cena 1 m³ wody ciepłej (CW) w mieszkaniu</span>
          <strong class="water-metric-box__val num">${formatPLN(latestComp.hotTotal)} / m³</strong>
          <span class="water-metric-box__hint">Woda zimna (${formatPLN(latestComp.cold)}) + ścieki (${formatPLN(latestComp.sewage)}) + podgrzanie (${formatPLN(latestComp.heating)})</span>
        </div>
      </div>

      <div class="water-rate-form-card">
        <h3 style="margin:0 0 10px;font-size:0.96rem;color:#fff;">Dodaj nową stawkę od miesiąca</h3>
        <form id="water-add-rate-form" class="water-rate-form">
          <div class="field">
            <label for="wr-effective">Obowiązuje od (miesiąc)</label>
            <input id="wr-effective" name="effectiveFrom" type="month" class="input" value="2026-04" required />
          </div>
          <div class="field">
            <label for="wr-cold">Woda zimna (zł/m³)</label>
            <input id="wr-cold" name="coldWaterPricePerM3" type="number" step="0.01" min="0" class="input input--num" value="${latestComp.cold.toFixed(2)}" required />
          </div>
          <div class="field">
            <label for="wr-sewage">Ścieki (zł/m³)</label>
            <input id="wr-sewage" name="sewagePricePerM3" type="number" step="0.01" min="0" class="input input--num" value="${latestComp.sewage.toFixed(2)}" required />
          </div>
          <div class="field">
            <label for="wr-heat">Podgrzanie CW (zł/m³)</label>
            <input id="wr-heat" name="hotWaterHeatingPricePerM3" type="number" step="0.01" min="0" class="input input--num" value="${latestComp.heating.toFixed(2)}" required />
          </div>
          <div class="field field--span-full">
            <label for="wr-note">Uwagi (opcjonalnie)</label>
            <input id="wr-note" name="note" type="text" class="input" placeholder="np. Nowa taryfa wody i ścieków od kwietnia" />
          </div>
          <div class="water-rate-form__actions">
            <div class="water-rate-preview">
              <span class="water-rate-preview__item">
                <span>ZW łącznie (woda + ścieki):</span>
                <strong id="wr-cold-total-preview" class="num" style="color:#7dd3fc;">${formatPLN(latestComp.coldTotal)} / m³</strong>
              </span>
              <span class="water-rate-preview__item">
                <span>CW łącznie (woda + ścieki + podgrz.):</span>
                <strong id="wr-total-preview" class="num" style="color:#fbbf24;">${formatPLN(latestComp.hotTotal)} / m³</strong>
              </span>
            </div>
            <button type="submit" class="btn btn--silver btn--sm" id="wr-submit-btn">Dodaj stawkę</button>
          </div>
        </form>
      </div>

      <div class="table-wrap" style="margin-top:18px;">
        <table class="data-table">
          <thead>
            <tr>
              <th>Obowiązuje od</th>
              <th class="col-num">Woda zimna</th>
              <th class="col-num">Ścieki</th>
              <th class="col-num">Podgrzanie CW</th>
              <th class="col-num">ZW łącznie</th>
              <th class="col-num">CW łącznie</th>
              <th>Uwagi</th>
              <th style="width:160px;text-align:right;">Akcje</th>
            </tr>
          </thead>
          <tbody>
            ${rates
              .map((r) => {
                const comp = getRateComponents(r);
                if (editingId === r.id) {
                  return `
                    <tr class="water-row--editing" data-rate-edit-row="${escapeHtml(r.id)}">
                      <td><input type="month" class="input input--compact" data-edit-from value="${escapeHtml(r.effectiveFrom)}" /></td>
                      <td class="col-num"><input type="number" step="0.01" min="0" class="input input--compact input--num" data-edit-cold value="${comp.cold.toFixed(2)}" style="width:92px;" /></td>
                      <td class="col-num"><input type="number" step="0.01" min="0" class="input input--compact input--num" data-edit-sewage value="${comp.sewage.toFixed(2)}" style="width:92px;" /></td>
                      <td class="col-num"><input type="number" step="0.01" min="0" class="input input--compact input--num" data-edit-heat value="${comp.heating.toFixed(2)}" style="width:92px;" /></td>
                      <td class="col-num num" data-edit-cold-total style="font-weight:700;color:#7dd3fc;">${formatPLN(comp.coldTotal)}</td>
                      <td class="col-num num" data-edit-total style="font-weight:700;color:#fbbf24;">${formatPLN(comp.hotTotal)}</td>
                      <td><input type="text" class="input input--compact" data-edit-note value="${escapeHtml(r.note || '')}" /></td>
                      <td style="text-align:right;white-space:nowrap;">
                        <button type="button" class="btn btn--silver btn--xs" data-rate-save="${escapeHtml(r.id)}">Zapisz</button>
                        <button type="button" class="btn btn--ghost btn--xs" data-rate-cancel>Anuluj</button>
                      </td>
                    </tr>
                  `;
                }
                return `
                  <tr>
                    <td>
                      <strong style="color:#fff;">${escapeHtml(formatFullPeriodLabel(r.effectiveFrom))}</strong>
                      <span class="num" style="display:block;font-size:0.75rem;color:var(--text-dim);">${escapeHtml(r.effectiveFrom)}</span>
                    </td>
                    <td class="col-num num">${formatPLN(comp.cold)} / m³</td>
                    <td class="col-num num">${formatPLN(comp.sewage)} / m³</td>
                    <td class="col-num num">+${formatPLN(comp.heating)} / m³</td>
                    <td class="col-num num" style="font-weight:700;color:#7dd3fc;">${formatPLN(comp.coldTotal)} / m³</td>
                    <td class="col-num num" style="font-weight:700;color:#fbbf24;">${formatPLN(comp.hotTotal)} / m³</td>
                    <td style="color:var(--text-muted);font-size:0.84rem;">${escapeHtml(r.note || '—')}</td>
                    <td style="text-align:right;white-space:nowrap;">
                      <button type="button" class="btn btn--ghost btn--xs" data-rate-edit="${escapeHtml(r.id)}">Edytuj</button>
                      <button type="button" class="btn btn--danger btn--xs" data-rate-delete="${escapeHtml(r.id)}" ${rates.length <= 1 ? 'disabled title="Musi pozostać co najmniej jedna stawka"' : ''}>Usuń</button>
                    </td>
                  </tr>
                `;
              })
              .join('')}
          </tbody>
        </table>
      </div>
    </section>
  `;
}

function renderSettlementSubTab(overview, state) {
  const years = getAvailableYears(overview);
  const selectedYear = state.waterSettlementYear || years[0];
  const settlement = state.waterSettlement;
  const sSummary = settlement?.summary || null;
  const items = settlement?.items || [];

  const filter = state.waterSettlementFilter || 'all';
  const search = (state.waterSettlementSearch || '').trim().toLowerCase();

  const filteredItems = items.filter((item) => {
    if (filter !== 'all' && item.status !== filter) return false;
    if (search) {
      const hay = `${item.apartmentCode} ${item.address} blok ${item.block}`.toLowerCase();
      if (!hay.includes(search)) return false;
    }
    return true;
  });

  const statusBadge = (st) => {
    if (st === 'nadplata') return `<span class="badge badge--positive">Nadpłata</span>`;
    if (st === 'niedoplata') return `<span class="badge badge--negative">Niedopłata</span>`;
    if (st === 'rozliczone') return `<span class="badge badge--info">Rozliczone</span>`;
    return `<span class="badge">Brak zaliczki</span>`;
  };

  return `
    <section class="card" aria-labelledby="water-settlement-title">
      <div class="card__header">
        <div>
          <h2 id="water-settlement-title" class="card__title">Wyrównanie roczne wody — rok ${selectedYear}</h2>
          <p class="card__sub">Rzeczywiste zużycie ZW i CW przeliczone wg stawek obowiązujących w każdym miesiącu vs. indywidualne zaliczki mieszkań.</p>
        </div>
        <div style="display:flex;align-items:center;gap:8px;">
          <label for="water-settlement-year" style="font-size:0.82rem;color:var(--text-muted);">Rok:</label>
          <select id="water-settlement-year" class="select" style="width:auto;min-width:105px;">
            ${years.map((y) => `<option value="${y}" ${y === selectedYear ? 'selected' : ''}>${y}</option>`).join('')}
          </select>
        </div>
      </div>

      ${
        !sSummary
          ? `<div class="empty-state">Ładowanie wyrównania rocznego…</div>`
          : `
            <div class="kpi-grid water-settlement-kpis">
              <div class="kpi-card">
                <span class="kpi-card__label">Zużycie ZW / CW (${selectedYear})</span>
                <span class="kpi-card__value num">${formatM3(sSummary.totalZwM3 + sSummary.totalCwM3, 1)}</span>
                <span class="kpi-card__hint">ZW: <strong class="num">${formatM3(sSummary.totalZwM3, 1)}</strong> · CW: <strong class="num">${formatM3(sSummary.totalCwM3, 1)}</strong></span>
              </div>
              <div class="kpi-card">
                <span class="kpi-card__label">Łączny koszt wody i ścieków</span>
                <span class="kpi-card__value num">${formatPLN(sSummary.totalCost)}</span>
                <span class="kpi-card__hint">${
                  sSummary.totalSewageCost > 0
                    ? `${sSummary.apartmentsCount} lokali · w tym ścieki: ${formatPLN(sSummary.totalSewageCost)}`
                    : `${sSummary.apartmentsCount} rozliczanych lokali (woda + ścieki + podgrz.)`
                }</span>
              </div>
              <div class="kpi-card">
                <span class="kpi-card__label">Suma zaliczek (${sSummary.withAdvanceCount}/${sSummary.apartmentsCount})</span>
                <span class="kpi-card__value num">${formatPLN(sSummary.totalAdvances)}</span>
                <span class="kpi-card__hint">Wpisz zaliczki w tabeli poniżej</span>
              </div>
              <div class="kpi-card">
                <span class="kpi-card__label">Nadpłaty / Niedopłaty</span>
                <span class="kpi-card__value num" style="font-size:1.1rem;">
                  <span style="color:var(--positive);">+${formatPLN(sSummary.totalOverpayment)}</span>
                  <span style="color:var(--text-dim);margin:0 4px;">/</span>
                  <span style="color:var(--negative);">−${formatPLN(sSummary.totalUnderpayment)}</span>
                </span>
                <span class="kpi-card__hint">Bilans netto: <strong class="num" style="color:${sSummary.netBalance >= 0 ? 'var(--positive)' : 'var(--negative)'};">${formatSignedPLN(sSummary.netBalance)}</strong></span>
              </div>
            </div>

            <div class="water-table-toolbar">
              <input
                type="search"
                id="water-settle-search"
                class="input input--compact"
                placeholder="Szukaj lokalu (np. 10/2, 12/3)…"
                value="${escapeHtml(state.waterSettlementSearch || '')}"
                style="max-width:260px;"
              />
              <div class="filter-tabs">
                <button type="button" class="filter-tab ${filter === 'all' ? 'is-active' : ''}" data-settle-filter="all">Wszystkie (${items.length})</button>
                <button type="button" class="filter-tab ${filter === 'nadplata' ? 'is-active' : ''}" data-settle-filter="nadplata">Nadpłata (${items.filter((i) => i.status === 'nadplata').length})</button>
                <button type="button" class="filter-tab ${filter === 'niedoplata' ? 'is-active' : ''}" data-settle-filter="niedoplata">Niedopłata (${items.filter((i) => i.status === 'niedoplata').length})</button>
                <button type="button" class="filter-tab ${filter === 'brak_zaliczki' ? 'is-active' : ''}" data-settle-filter="brak_zaliczki">Brak zaliczki (${items.filter((i) => i.status === 'brak_zaliczki').length})</button>
              </div>
            </div>

            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Lokal</th>
                    <th class="col-num">Mies.</th>
                    <th class="col-num">ZW (m³)</th>
                    <th class="col-num">CW (m³)</th>
                    <th class="col-num">Koszt rzeczywisty</th>
                    <th class="col-num">Zaliczka / mies. (zł)</th>
                    <th class="col-num">Zaliczki razem</th>
                    <th class="col-num">Saldo wyrównania</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  ${
                    filteredItems.length === 0
                      ? `<tr><td colspan="9" class="empty-state" style="padding:28px;">Brak lokali w tym filtrze.</td></tr>`
                      : filteredItems
                          .map((item) => {
                            const balColor =
                              item.balance === null
                                ? 'var(--text-dim)'
                                : item.balance > 0
                                  ? 'var(--positive)'
                                  : item.balance < 0
                                    ? 'var(--negative)'
                                    : '#fff';
                            return `
                              <tr>
                                <td>
                                  <button type="button" class="water-link-btn" data-water-open-apt-btn="${escapeHtml(item.apartmentCode)}">
                                    <strong>${escapeHtml(item.apartmentCode)}</strong>
                                  </button>
                                </td>
                                <td class="col-num num">${item.monthsCount}</td>
                                <td class="col-num num">${formatM3Raw(item.zwM3, 2)}</td>
                                <td class="col-num num">${formatM3Raw(item.cwM3, 2)}</td>
                                <td class="col-num num" style="font-weight:600;color:#fff;" title="ZW: ${formatPLN(item.coldCost)} + CW baza: ${formatPLN(item.hotBaseCost)} + podgrz.: ${formatPLN(item.hotHeatingCost)}">
                                  ${formatPLN(item.totalCost)}
                                </td>
                                <td class="col-num">
                                  <div class="water-inline-advance">
                                    <input
                                      type="number"
                                      step="1"
                                      min="0"
                                      placeholder="np. 200"
                                      class="input input--compact input--num"
                                      data-settle-adv-input="${escapeHtml(item.apartmentCode)}"
                                      value="${item.monthlyAdvance !== null ? Number(item.monthlyAdvance).toFixed(2) : ''}"
                                      aria-label="Zaliczka miesięczna za wodę dla lokalu ${escapeHtml(item.apartmentCode)}"
                                    />
                                    <button type="button" class="btn btn--ghost btn--xs" data-settle-adv-save="${escapeHtml(item.apartmentCode)}">Zapisz</button>
                                  </div>
                                </td>
                                <td class="col-num num">${item.annualAdvance !== null ? formatPLN(item.annualAdvance) : '—'}</td>
                                <td class="col-num num" style="font-weight:700;color:${balColor};">
                                  ${item.balance !== null ? formatSignedPLN(item.balance) : '—'}
                                </td>
                                <td>${statusBadge(item.status)}</td>
                              </tr>
                            `;
                          })
                          .join('')
                  }
                </tbody>
              </table>
            </div>
          `
      }
    </section>
  `;
}

function renderApartmentDetailModal(detail, loading) {
  if (!detail && !loading) return '';
  if (loading && !detail) {
    return `
      <div class="modal-backdrop" id="water-apt-modal-backdrop" role="dialog" aria-modal="true" aria-label="Szczegóły wodomierzy lokalu">
        <div class="modal-dialog water-detail-modal">
          <div class="modal-dialog__body" style="text-align:center;padding:42px;">
            <span class="spinner" aria-hidden="true"></span>
            <p style="margin:12px 0 0;color:var(--text-muted);">Ładowanie historii wodomierzy…</p>
          </div>
        </div>
      </div>
    `;
  }

  const apt = detail.apartment;
  const zw = detail.meters?.ZW || null;
  const cw = detail.meters?.CW || null;
  const costs = detail.costs || {};
  const allRows = detail.allMonthsBreakdown || [];

  const zwSeriesMap = new Map((zw?.series || []).map((s) => [s.period, s]));
  const cwSeriesMap = new Map((cw?.series || []).map((s) => [s.period, s]));
  const costRowMap = new Map(allRows.map((r) => [r.period, r]));
  const allPeriods = [...new Set([...zwSeriesMap.keys(), ...cwSeriesMap.keys()])].sort().reverse();

  const zwFlagBox = renderMeterAdminFlagsBox(zw, 'Woda zimna (ZW)');
  const cwFlagBox = renderMeterAdminFlagsBox(cw, 'Woda ciepła (CW)');
  const hasAnyAdminFlag = Boolean(zwFlagBox || cwFlagBox);

  const balColor =
    costs.balance === null || costs.balance === undefined
      ? 'var(--text-dim)'
      : costs.balance > 0
        ? 'var(--positive)'
        : costs.balance < 0
          ? 'var(--negative)'
          : '#fff';

  return `
    <div class="modal-backdrop" id="water-apt-modal-backdrop" role="dialog" aria-modal="true" aria-labelledby="water-detail-title">
      <div class="modal-dialog water-detail-modal">
        <div class="modal-dialog__head">
          <div>
            <p class="water-eyebrow" style="margin-bottom:4px;">Szczegóły wodomierzy · Widok zarządcy</p>
            <h2 id="water-detail-title" class="modal-dialog__title">Lokal ${escapeHtml(apt.apartmentCode)} — ${escapeHtml(apt.address)}</h2>
            <p style="margin:2px 0 0;font-size:0.82rem;color:var(--text-muted);">Blok ${escapeHtml(apt.block)} · Metraż ${Number(apt.area).toLocaleString('pl-PL')} m² · Rok rozliczeniowy ${detail.year}</p>
          </div>
          <button type="button" class="icon-btn" id="water-detail-close" aria-label="Zamknij szczegóły lokalu">✕</button>
        </div>

        <div class="modal-dialog__body stack-lg">
          ${
            hasAnyAdminFlag
              ? `<div class="water-admin-warning">
                  <div class="water-admin-warning__head">
                    <span class="badge badge--negative">Tylko dla zarządcy</span>
                    <strong>Flagi techniczne i ostrzeżenia (niewidoczne dla mieszkańca)</strong>
                  </div>
                  ${zwFlagBox}
                  ${cwFlagBox}
                </div>`
              : ''
          }

          <div class="water-meter-cards">
            <div class="water-meter-card water-meter-card--zw">
              <div class="water-meter-card__head">
                <span class="water-meter-card__tag">ZW · Woda zimna</span>
                ${zw ? renderBatteryBadge(zw) : '<span class="badge">Brak licznika</span>'}
              </div>
              <div class="water-meter-card__val num">${zw ? formatM3(zw.latestReading, 2) : '—'}</div>
              <div class="water-meter-card__meta">
                <span>Nr: <strong class="num">${escapeHtml(zw?.meterNumber || '—')}</strong></span>
                <span>Odczyt: <strong class="num">${escapeHtml(formatReadingDate(zw?.latestReadingAt))}</strong></span>
              </div>
            </div>

            <div class="water-meter-card water-meter-card--cw">
              <div class="water-meter-card__head">
                <span class="water-meter-card__tag">CW · Woda ciepła</span>
                ${cw ? renderBatteryBadge(cw) : '<span class="badge">Brak licznika</span>'}
              </div>
              <div class="water-meter-card__val num">${cw ? formatM3(cw.latestReading, 2) : '—'}</div>
              <div class="water-meter-card__meta">
                <span>Nr: <strong class="num">${escapeHtml(cw?.meterNumber || '—')}</strong></span>
                <span>Odczyt: <strong class="num">${escapeHtml(formatReadingDate(cw?.latestReadingAt))}</strong></span>
              </div>
            </div>
          </div>

          <div class="water-detail-chart-box">
            <div id="water-apt-chart-host"></div>
          </div>

          <div class="water-advance-box">
            <form id="water-detail-advance-form" class="water-advance-form">
              <div class="field" style="flex:1;min-width:200px;">
                <label for="water-detail-adv-input">Stała zaliczka miesięczna za wodę (zł/mies.)</label>
                <input
                  id="water-detail-adv-input"
                  type="number"
                  step="0.01"
                  min="0"
                  class="input input--num"
                  placeholder="np. 220,00"
                  value="${detail.monthlyAdvance !== null ? Number(detail.monthlyAdvance).toFixed(2) : ''}"
                />
              </div>
              <button type="submit" class="btn btn--silver btn--sm" id="water-detail-adv-save">Zapisz zaliczkę</button>
              ${
                detail.monthlyAdvance !== null
                  ? `<button type="button" class="btn btn--ghost btn--sm" id="water-detail-adv-clear">Wyczyść</button>`
                  : ''
              }
            </form>

            <div class="water-advance-summary">
              <div>
                <span>Zużycie ${detail.year} (${costs.monthsCount || 0} mies.)</span>
                <strong class="num">ZW ${formatM3(costs.zwM3, 2)} · CW ${formatM3(costs.cwM3, 2)}</strong>
              </div>
              <div>
                <span>Koszt rzeczywisty (${detail.year})</span>
                <strong class="num">${formatPLN(costs.totalCost)}</strong>
              </div>
              <div>
                <span>Suma zaliczek (${costs.monthsCount || 0} mies.)</span>
                <strong class="num">${costs.annualAdvance !== null && costs.annualAdvance !== undefined ? formatPLN(costs.annualAdvance) : '—'}</strong>
              </div>
              <div>
                <span>Saldo wyrównania</span>
                <strong class="num" style="color:${balColor};">${costs.balance !== null && costs.balance !== undefined ? formatSignedPLN(costs.balance) : 'Brak zaliczki'}</strong>
              </div>
            </div>
          </div>

          <div>
            <h3 style="margin:0 0 10px;font-size:0.95rem;color:#fff;">Historia odczytów i kosztów miesięcznych</h3>
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Miesiąc</th>
                    <th class="col-num">Stan ZW</th>
                    <th class="col-num">Zużycie ZW</th>
                    <th class="col-num">Stan CW</th>
                    <th class="col-num">Zużycie CW</th>
                    <th class="col-num">Koszt mies.</th>
                  </tr>
                </thead>
                <tbody>
                  ${allPeriods
                    .map((p) => {
                      const z = zwSeriesMap.get(p);
                      const c = cwSeriesMap.get(p);
                      const cr = costRowMap.get(p);
                      return `
                        <tr>
                          <td><strong style="color:#fff;">${escapeHtml(formatFullPeriodLabel(p))}</strong></td>
                          <td class="col-num num">${z ? formatM3(z.reading, 2) : '—'}</td>
                          <td class="col-num num" style="color:#7dd3fc;">${z && z.consumption !== null ? formatM3(z.consumption, 2) : '—'}</td>
                          <td class="col-num num">${c ? formatM3(c.reading, 2) : '—'}</td>
                          <td class="col-num num" style="color:#fbbf24;">${c && c.consumption !== null ? formatM3(c.consumption, 2) : '—'}</td>
                          <td class="col-num num" style="font-weight:600;" ${
                            cr
                              ? `title="Woda: ${formatPLN((cr.coldCost || 0) + (cr.hotBaseCost || 0))} · Ścieki: ${formatPLN(cr.sewageCost || 0)} · Podgrzanie CW: ${formatPLN(cr.hotHeatingCost || 0)}"`
                              : ''
                          }>${cr ? formatPLN(cr.totalCost) : '—'}</td>
                        </tr>
                      `;
                    })
                    .join('')}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;
}

export function renderWater(root, ctx) {
  const { state, showToast, refreshData, renderView } = ctx;
  const overview = state.waterOverview;
  const subTab = state.waterSubTab || 'overview';
  const imports = overview?.imports || [];
  const importBanner = state.waterImportBanner || null;

  const ensureSettlementLoaded = async (year) => {
    try {
      const data = await api.getWaterSettlement(year);
      state.waterSettlement = data;
      state.waterSettlementYear = data.year;
      renderView();
    } catch (err) {
      showToast({ title: 'Błąd wyrównania wody', message: err.message, variant: 'negative' });
    }
  };

  if (subTab === 'settlement' && !state.waterSettlement && !state._waterSettlementFetching) {
    state._waterSettlementFetching = true;
    const yrs = getAvailableYears(overview);
    api
      .getWaterSettlement(state.waterSettlementYear || yrs[0])
      .then((d) => {
        state.waterSettlement = d;
        state.waterSettlementYear = d.year;
      })
      .catch(() => {})
      .finally(() => {
        state._waterSettlementFetching = false;
        renderView();
      });
  }

  root.innerHTML = `
    <div class="page-head">
      <div>
        <p class="page-head__eyebrow">Odczyty radiowe · BMeters HydroLink</p>
        <h1 class="page-head__title"><span class="silver-text">Woda i wodomierze</span></h1>
        <p class="page-head__sub">Import plików CSV, kontrola wodomierza głównego i baterii, flagi techniczne tylko dla zarządcy, harmonogram stawek oraz wyrównanie roczne.</p>
      </div>
      <div class="water-top-actions">
        <input type="file" id="water-csv-input" accept=".csv,text/csv" hidden />
        <button type="button" class="btn btn--silver" id="water-csv-upload-btn" ${state.waterUploading ? 'disabled' : ''}>
          ${state.waterUploading ? '<span class="spinner" style="width:15px;height:15px;border-width:2px;"></span> Importowanie CSV…' : '↑ Wgraj nowy plik CSV (BMeters HydroLink)'}
        </button>
      </div>
    </div>

    ${
      importBanner
        ? `<div class="alert alert--positive water-import-banner" role="status">
            <div style="display:flex;justify-content:space-between;align-items:flex-start;gap:12px;">
              <div>
                <strong>Zaimportowano plik: ${escapeHtml(importBanner.fileName)}</strong>
                <p style="margin:4px 0 0;font-size:0.84rem;">
                  Zaktualizowano <strong>${importBanner.totalMeters}</strong> wodomierzy (${importBanner.apartmentsCount} lokali${importBanner.mainMeterFound ? ' + wodomierz główny Osiedle 14' : ''}),
                  zakres miesięcy: <strong>${escapeHtml(importBanner.monthsRange)}</strong>.
                  Wykryte alerty: Bateria &lt;3V: <strong>${importBanner.lowBatteryCount}</strong>,
                  Bateria niska: <strong>${importBanner.watchBatteryCount}</strong>,
                  Fraud/Magnes: <strong>${importBanner.fraudCount}</strong> (${importBanner.magnetCount}× Magnes),
                  Wsteczne: <strong>${importBanner.reverseCount}</strong>.
                </p>
              </div>
              <button type="button" class="btn btn--ghost btn--xs" id="water-banner-close">Zamknij</button>
            </div>
          </div>`
        : ''
    }

    <div class="water-nav-bar">
      <div class="seg-toggle" role="tablist" aria-label="Pod-widoki modułu wody">
        <button type="button" role="tab" aria-selected="${subTab === 'overview'}" class="seg-toggle__btn ${subTab === 'overview' ? 'is-active' : ''}" data-water-subtab="overview">
          Przegląd i mieszkania (${overview?.summary?.totalApartments || 72})
        </button>
        <button type="button" role="tab" aria-selected="${subTab === 'rates'}" class="seg-toggle__btn ${subTab === 'rates' ? 'is-active' : ''}" data-water-subtab="rates">
          Stawki wody (od miesiąca)
        </button>
        <button type="button" role="tab" aria-selected="${subTab === 'settlement'}" class="seg-toggle__btn ${subTab === 'settlement' ? 'is-active' : ''}" data-water-subtab="settlement">
          Wyrównanie roczne wody
        </button>
      </div>

      ${
        imports.length > 0
          ? `<details class="water-imports-pill">
              <summary>Historia wgrań CSV (${imports.length}) · ost.: ${escapeHtml(imports[0].fileName)}</summary>
              <div class="water-imports-dropdown">
                ${imports
                  .slice(0, 8)
                  .map(
                    (imp) => `
                  <div class="water-import-item">
                    <strong>${escapeHtml(imp.fileName)}</strong>
                    <span class="num">${escapeHtml(formatDateTime(imp.importedAt))} · ${imp.metersUpdated || imp.rowsParsed || 0} liczników · ${
                      imp.monthsUpdated?.length > 0
                        ? `${imp.monthsUpdated[0]} – ${imp.monthsUpdated[imp.monthsUpdated.length - 1]}`
                        : imp.referenceDate || '—'
                    }</span>
                  </div>`
                  )
                  .join('')}
              </div>
            </details>`
          : ''
      }
    </div>

    <div class="stack-lg">
      ${
        !overview
          ? `<div class="card"><div class="empty-state">Ładowanie danych modułu wodomierzy…</div></div>`
          : subTab === 'rates'
            ? renderRatesSubTab(overview, state)
            : subTab === 'settlement'
              ? renderSettlementSubTab(overview, state)
              : renderOverviewSubTab(overview, state)
      }
    </div>

    ${renderApartmentDetailModal(state.waterAptDetail, state.waterAptLoading)}
  `;

  if (subTab === 'overview' && overview?.mainMeter) {
    const mainHost = root.querySelector('#water-main-chart-host');
    if (mainHost) {
      mountWaterChart(mainHost, {
        idPrefix: 'admin-main-water',
        zwSeries: overview.mainMeter.series || [],
        isMain: true,
        defaultMode: 'consumption',
        height: 268,
      });
    }
  }

  if (state.waterAptDetail) {
    const aptHost = root.querySelector('#water-apt-chart-host');
    if (aptHost) {
      mountWaterChart(aptHost, {
        idPrefix: 'admin-apt-water',
        zwSeries: state.waterAptDetail.meters?.ZW?.series || [],
        cwSeries: state.waterAptDetail.meters?.CW?.series || [],
        isMain: false,
        defaultMode: 'consumption',
        defaultSeries: 'both',
        height: 256,
      });
    }
  }

  const fileInput = root.querySelector('#water-csv-input');
  root.querySelector('#water-csv-upload-btn')?.addEventListener('click', () => {
    fileInput?.click();
  });
  fileInput?.addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    state.waterUploading = true;
    renderView();
    try {
      const res = await api.importWaterCsv(file);
      const s = res.summary || {};
      state.waterImportBanner = {
        fileName: res.importRecord?.fileName || file.name,
        totalMeters: s.totalMeters ?? 0,
        apartmentsCount: s.apartmentsCount ?? 0,
        mainMeterFound: Boolean(s.mainMeterFound),
        lowBatteryCount: s.lowBatteryCount ?? 0,
        watchBatteryCount: s.watchBatteryCount ?? 0,
        fraudCount: s.fraudCount ?? 0,
        magnetCount: s.magnetCount ?? 0,
        reverseCount: s.reverseCount ?? 0,
        monthsRange: s.monthsRange?.from && s.monthsRange?.to ? `${s.monthsRange.from} – ${s.monthsRange.to}` : '—',
      };
      state.waterSettlement = null;
      await refreshData({ water: true });
      showToast({
        title: 'Plik CSV zaimportowany',
        message: `Zaktualizowano ${s.totalMeters || 0} wodomierzy (${s.apartmentsCount || 0} lokali).`,
        variant: 'positive',
      });
    } catch (err) {
      showToast({ title: 'Błąd importu CSV', message: err.message, variant: 'negative' });
    } finally {
      state.waterUploading = false;
      renderView();
    }
  });

  root.querySelector('#water-banner-close')?.addEventListener('click', () => {
    state.waterImportBanner = null;
    renderView();
  });

  root.querySelectorAll('[data-water-subtab]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.dataset.waterSubtab;
      if (next !== state.waterSubTab) {
        state.waterSubTab = next;
        if (next === 'settlement') {
          state.waterSettlement = null;
        }
        renderView();
      }
    });
  });

  root.querySelectorAll('[data-water-filter-tile]').forEach((tile) => {
    tile.addEventListener('click', () => {
      const f = tile.dataset.waterFilterTile;
      state.waterFilter = state.waterFilter === f ? 'all' : f;
      renderView();
      document.getElementById('water-apartments-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  root.querySelectorAll('[data-water-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.waterFilter = btn.dataset.waterFilter;
      renderView();
    });
  });

  const searchInput = root.querySelector('#water-apt-search');
  searchInput?.addEventListener('input', (e) => {
    state.waterSearch = e.target.value;
    const pos = e.target.selectionStart;
    renderView();
    const restored = document.getElementById('water-apt-search');
    if (restored) {
      restored.focus();
      if (typeof pos === 'number') restored.setSelectionRange(pos, pos);
    }
  });

  const openApartmentDetail = async (code) => {
    if (!code) return;
    state.waterSelectedApt = code;
    state.waterAptLoading = true;
    state.waterAptDetail = null;
    renderView();
    try {
      const detail = await api.getWaterApartment(code, overview?.summary?.year);
      state.waterAptDetail = detail;
    } catch (err) {
      state.waterSelectedApt = null;
      showToast({ title: 'Błąd pobierania lokalu', message: err.message, variant: 'negative' });
    } finally {
      state.waterAptLoading = false;
      renderView();
    }
  };

  root.querySelectorAll('[data-water-open-apt]').forEach((tr) => {
    tr.addEventListener('click', () => openApartmentDetail(tr.dataset.waterOpenApt));
    tr.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        openApartmentDetail(tr.dataset.waterOpenApt);
      }
    });
  });

  root.querySelectorAll('[data-water-open-apt-btn]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      openApartmentDetail(btn.dataset.waterOpenAptBtn);
    });
  });

  const closeModal = () => {
    state.waterSelectedApt = null;
    state.waterAptDetail = null;
    state.waterAptLoading = false;
    renderView();
  };
  root.querySelector('#water-detail-close')?.addEventListener('click', closeModal);
  root.querySelector('#water-apt-modal-backdrop')?.addEventListener('click', (e) => {
    if (e.target.id === 'water-apt-modal-backdrop') closeModal();
  });

  const advForm = root.querySelector('#water-detail-advance-form');
  advForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = state.waterAptDetail?.apartment?.apartmentCode;
    if (!code) return;
    const raw = root.querySelector('#water-detail-adv-input')?.value;
    const val = raw === '' || raw === undefined ? null : Number(String(raw).replace(',', '.'));
    try {
      await api.setWaterAdvance(code, val);
      showToast({
        title: `Zapisano zaliczkę dla lokalu ${code}`,
        message: val !== null ? `Zaliczka miesięczna: ${formatPLN(val)}` : 'Usunięto zaliczkę miesięczną.',
        variant: 'positive',
      });
      state.waterSettlement = null;
      const [detail] = await Promise.all([
        api.getWaterApartment(code, overview?.summary?.year),
        refreshData({ water: true }),
      ]);
      state.waterAptDetail = detail;
      renderView();
    } catch (err) {
      showToast({ title: 'Błąd zapisu zaliczki', message: err.message, variant: 'negative' });
    }
  });

  root.querySelector('#water-detail-adv-clear')?.addEventListener('click', async () => {
    const code = state.waterAptDetail?.apartment?.apartmentCode;
    if (!code) return;
    try {
      await api.setWaterAdvance(code, null);
      showToast({ title: `Usunięto zaliczkę lokalu ${code}`, variant: 'info' });
      state.waterSettlement = null;
      const [detail] = await Promise.all([
        api.getWaterApartment(code, overview?.summary?.year),
        refreshData({ water: true }),
      ]);
      state.waterAptDetail = detail;
      renderView();
    } catch (err) {
      showToast({ title: 'Błąd', message: err.message, variant: 'negative' });
    }
  });

  const addRateForm = root.querySelector('#water-add-rate-form');
  if (addRateForm) {
    const coldIn = addRateForm.querySelector('#wr-cold');
    const sewageIn = addRateForm.querySelector('#wr-sewage');
    const heatIn = addRateForm.querySelector('#wr-heat');
    const coldPreviewEl = addRateForm.querySelector('#wr-cold-total-preview');
    const previewEl = addRateForm.querySelector('#wr-total-preview');
    const syncPreview = () => {
      const c = Number(coldIn?.value || 0);
      const s = Number(sewageIn?.value || 0);
      const h = Number(heatIn?.value || 0);
      if (coldPreviewEl) coldPreviewEl.textContent = `${formatPLN(c + s)} / m³`;
      if (previewEl) previewEl.textContent = `${formatPLN(c + s + h)} / m³`;
    };
    coldIn?.addEventListener('input', syncPreview);
    sewageIn?.addEventListener('input', syncPreview);
    heatIn?.addEventListener('input', syncPreview);

    addRateForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(addRateForm);
      try {
        await api.createWaterRate({
          effectiveFrom: String(fd.get('effectiveFrom') || '').trim(),
          coldWaterPricePerM3: Number(fd.get('coldWaterPricePerM3')),
          sewagePricePerM3: Number(fd.get('sewagePricePerM3')),
          hotWaterHeatingPricePerM3: Number(fd.get('hotWaterHeatingPricePerM3')),
          note: String(fd.get('note') || '').trim(),
        });
        state.waterSettlement = null;
        await refreshData({ water: true });
        showToast({ title: 'Dodano nową stawkę wody i ścieków', variant: 'positive' });
      } catch (err) {
        showToast({ title: 'Nie udało się dodać stawki', message: err.message, variant: 'negative' });
      }
    });
  }

  root.querySelectorAll('[data-rate-edit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.waterEditingRateId = btn.dataset.rateEdit;
      renderView();
    });
  });

  root.querySelector('[data-rate-cancel]')?.addEventListener('click', () => {
    state.waterEditingRateId = null;
    renderView();
  });

  const editRow = root.querySelector('[data-rate-edit-row]');
  if (editRow) {
    const cIn = editRow.querySelector('[data-edit-cold]');
    const sIn = editRow.querySelector('[data-edit-sewage]');
    const hIn = editRow.querySelector('[data-edit-heat]');
    const ctEl = editRow.querySelector('[data-edit-cold-total]');
    const tEl = editRow.querySelector('[data-edit-total]');
    const syncEditTotal = () => {
      const c = Number(cIn?.value || 0);
      const s = Number(sIn?.value || 0);
      const h = Number(hIn?.value || 0);
      if (ctEl) ctEl.textContent = formatPLN(c + s);
      if (tEl) tEl.textContent = formatPLN(c + s + h);
    };
    cIn?.addEventListener('input', syncEditTotal);
    sIn?.addEventListener('input', syncEditTotal);
    hIn?.addEventListener('input', syncEditTotal);
  }

  root.querySelector('[data-rate-save]')?.addEventListener('click', async (btnEv) => {
    const id = btnEv.currentTarget.dataset.rateSave;
    const row = root.querySelector(`[data-rate-edit-row="${id}"]`);
    if (!row) return;
    try {
      await api.updateWaterRate(id, {
        effectiveFrom: row.querySelector('[data-edit-from]')?.value,
        coldWaterPricePerM3: Number(row.querySelector('[data-edit-cold]')?.value),
        sewagePricePerM3: Number(row.querySelector('[data-edit-sewage]')?.value),
        hotWaterHeatingPricePerM3: Number(row.querySelector('[data-edit-heat]')?.value),
        note: row.querySelector('[data-edit-note]')?.value || '',
      });
      state.waterEditingRateId = null;
      state.waterSettlement = null;
      await refreshData({ water: true });
      showToast({ title: 'Zaktualizowano stawkę wody', variant: 'positive' });
    } catch (err) {
      showToast({ title: 'Błąd aktualizacji stawki', message: err.message, variant: 'negative' });
    }
  });

  root.querySelectorAll('[data-rate-delete]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.rateDelete;
      try {
        await api.deleteWaterRate(id);
        state.waterSettlement = null;
        await refreshData({ water: true });
        showToast({ title: 'Usunięto wpis stawki', variant: 'info' });
      } catch (err) {
        showToast({ title: 'Nie można usunąć stawki', message: err.message, variant: 'negative' });
      }
    });
  });

  root.querySelector('#water-settlement-year')?.addEventListener('change', (e) => {
    const y = Number.parseInt(e.target.value, 10);
    state.waterSettlementYear = y;
    ensureSettlementLoaded(y);
  });

  root.querySelectorAll('[data-settle-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.waterSettlementFilter = btn.dataset.settleFilter;
      renderView();
    });
  });

  const settleSearch = root.querySelector('#water-settle-search');
  settleSearch?.addEventListener('input', (e) => {
    state.waterSettlementSearch = e.target.value;
    const pos = e.target.selectionStart;
    renderView();
    const restored = document.getElementById('water-settle-search');
    if (restored) {
      restored.focus();
      if (typeof pos === 'number') restored.setSelectionRange(pos, pos);
    }
  });

  const saveInlineAdvance = async (code) => {
    const input = root.querySelector(`[data-settle-adv-input="${code}"]`);
    if (!input) return;
    const raw = input.value.trim();
    const val = raw === '' ? null : Number(raw.replace(',', '.'));
    try {
      await api.setWaterAdvance(code, val);
      showToast({
        title: `Zaliczka lokalu ${code} zapisana`,
        message: val !== null ? `${formatPLN(val)} / mies. — przeliczono wyrównanie.` : 'Usunięto zaliczkę.',
        variant: 'positive',
      });
      await Promise.all([
        ensureSettlementLoaded(state.waterSettlementYear || getAvailableYears(overview)[0]),
        refreshData({ water: true }),
      ]);
    } catch (err) {
      showToast({ title: 'Błąd zapisu zaliczki', message: err.message, variant: 'negative' });
    }
  };

  root.querySelectorAll('[data-settle-adv-save]').forEach((btn) => {
    btn.addEventListener('click', () => saveInlineAdvance(btn.dataset.settleAdvSave));
  });

  root.querySelectorAll('[data-settle-adv-input]').forEach((input) => {
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        saveInlineAdvance(input.dataset.settleAdvInput);
      }
    });
  });
}
