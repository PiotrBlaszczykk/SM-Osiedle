import { escapeHtml, formatDateTime, formatPLN, formatSignedPLN } from '../admin/calc.js';
import {
  formatFullPeriodLabel,
  formatM3,
  mountWaterChart,
} from '../shared/waterChart.js';

function formatReadingDate(raw) {
  if (!raw) return '—';
  const s = String(raw).trim();
  if (/^\d{4}-\d{2}-\d{2}T/.test(s)) return formatDateTime(s);
  return s;
}

function renderResidentMeterCard(meter, typeLabel, toneClass) {
  if (!meter) {
    return `
      <div class="water-meter-card ${toneClass}">
        <div class="water-meter-card__head">
          <span class="water-meter-card__tag">${escapeHtml(typeLabel)}</span>
        </div>
        <div class="water-meter-card__val num" style="color:var(--text-dim);">—</div>
        <div class="water-meter-card__meta"><span>Brak przypisanego odczytu radiowego</span></div>
      </div>
    `;
  }

  return `
    <div class="water-meter-card ${toneClass}">
      <div class="water-meter-card__head">
        <span class="water-meter-card__tag">${escapeHtml(typeLabel)}</span>
        <span class="badge">Nr ${escapeHtml(meter.meterNumber || '—')}</span>
      </div>
      <div class="water-meter-card__val num">${formatM3(meter.latestReading, 2)}</div>
      <div class="water-meter-card__meta">
        <span>Ostatni odczyt: <strong class="num">${escapeHtml(formatReadingDate(meter.latestReadingAt))}</strong></span>
      </div>
      ${
        meter.batteryLow === true
          ? `<div class="res-water-battery-warn" role="alert">
              Niski stan baterii wodomierza — prosimy zgłosić wymianę
            </div>`
          : ''
      }
    </div>
  `;
}

export function renderResidentWaterSectionHtml({ waterData, apartment }) {
  const aptCode = apartment?.number;
  const aptWater = (waterData?.apartments || []).find((a) => a.apartmentCode === aptCode) || null;
  const rates = waterData?.waterRates || null;
  const coldBase = Number(rates?.coldWaterPricePerM3 ?? 0);
  const sewageRate = Number(rates?.sewagePricePerM3 ?? 0);
  const heatingRate = Number(rates?.hotWaterHeatingPricePerM3 ?? 0);
  const coldTotalRate =
    rates?.coldWaterTotalPricePerM3 !== undefined && rates?.coldWaterTotalPricePerM3 !== null
      ? Number(rates.coldWaterTotalPricePerM3)
      : Math.round((coldBase + sewageRate) * 100) / 100;
  const hotTotalRate =
    rates?.hotWaterTotalPricePerM3 !== undefined && rates?.hotWaterTotalPricePerM3 !== null
      ? Number(rates.hotWaterTotalPricePerM3)
      : Math.round((coldBase + sewageRate + heatingRate) * 100) / 100;

  if (!waterData) {
    return '';
  }

  const meters = aptWater?.meters || [];
  const zw = meters.find((m) => m.type === 'ZW') || null;
  const cw = meters.find((m) => m.type === 'CW') || null;
  const hasAnyMeter = Boolean(zw || cw);

  const summary = aptWater?.yearSummary || null;
  const year = aptWater?.year || new Date().getFullYear();
  const monthlyAdvance = aptWater?.monthlyAdvance ?? null;

  const zwSeriesMap = new Map((zw?.series || []).map((s) => [s.period, s]));
  const cwSeriesMap = new Map((cw?.series || []).map((s) => [s.period, s]));
  const periodsDesc = [...new Set([...zwSeriesMap.keys(), ...cwSeriesMap.keys()])].sort().reverse();

  const balColor =
    summary?.estimatedBalance === null || summary?.estimatedBalance === undefined
      ? 'var(--text-muted)'
      : summary.estimatedBalance > 0
        ? 'var(--positive)'
        : summary.estimatedBalance < 0
          ? 'var(--negative)'
          : '#fff';

  return `
    <section class="card res-water-section" id="res-water-section" aria-labelledby="res-water-title">
      <div class="card__header">
        <div>
          <p class="water-eyebrow">Odczyty radiowe · Lokal ${escapeHtml(aptCode || '—')}</p>
          <h2 id="res-water-title" class="card__title">Woda i historia zużycia</h2>
          <p class="card__sub">Aktualny stan wodomierzy wody zimnej (ZW) i ciepłej (CW), miesięczne zużycie oraz obowiązujące stawki spółdzielni.</p>
        </div>
        ${
          rates
            ? `<span class="badge badge--info">ZW ${formatPLN(coldTotalRate)}/m³ · CW ${formatPLN(hotTotalRate)}/m³</span>`
            : ''
        }
      </div>

      ${
        !hasAnyMeter
          ? `<div class="empty-state">Brak zaimportowanych odczytów wodomierzy dla lokalu ${escapeHtml(aptCode || '—')}.</div>`
          : `
            <div class="water-meter-cards">
              ${renderResidentMeterCard(zw, 'Woda zimna (ZW)', 'water-meter-card--zw')}
              ${renderResidentMeterCard(cw, 'Woda ciepła (CW)', 'water-meter-card--cw')}
            </div>

            <div id="res-water-chart-host" class="water-chart-host"></div>

            <div class="res-water-info-bar">
              ${
                rates
                  ? `<div class="res-water-info-item">
                      <span>Aktualne stawki w mieszkaniu (woda i ścieki)</span>
                      <strong class="num">
                        ZW: ${formatPLN(coldTotalRate)}/m³ · CW: ${formatPLN(hotTotalRate)}/m³
                      </strong>
                      <small>Składowe (od ${escapeHtml(formatFullPeriodLabel(rates.effectiveFrom))}): woda zimna ${formatPLN(coldBase)} + ścieki ${formatPLN(sewageRate)} · podgrzanie CW +${formatPLN(heatingRate)}</small>
                    </div>`
                  : ''
              }
              ${
                summary && summary.monthsCount > 0
                  ? `<div class="res-water-info-item">
                      <span>Szacunkowy koszt (${year}, ${summary.monthsCount} mies.)</span>
                      <strong class="num">${formatPLN(summary.totalCost)}</strong>
                      <small>ZW: ${formatM3(summary.zwM3, 2)} · CW: ${formatM3(summary.cwM3, 2)}${
                        summary.sewageCost > 0 ? ` · w tym ścieki: ${formatPLN(summary.sewageCost)}` : ''
                      }</small>
                    </div>`
                  : ''
              }
              ${
                monthlyAdvance !== null && summary
                  ? `<div class="res-water-info-item">
                      <span>Zaliczka miesięczna i bilans</span>
                      <strong class="num" style="color:${balColor};">
                        ${formatPLN(monthlyAdvance)}/mies. ${
                          summary.estimatedBalance !== null && summary.estimatedBalance !== undefined
                            ? `(${summary.estimatedBalance >= 0 ? 'nadpłata ' : 'niedopłata '}${formatSignedPLN(summary.estimatedBalance)})`
                            : ''
                        }
                      </strong>
                      <small>Suma zaliczek za ${summary.monthsCount} mies.: ${formatPLN(summary.annualAdvance)}</small>
                    </div>`
                  : ''
              }
            </div>

            ${
              periodsDesc.length > 0
                ? `<details class="water-details">
                    <summary>Tabela odczytów miesięcznych (${periodsDesc.length} mies.)</summary>
                    <div class="table-wrap" style="margin-top:12px;">
                      <table class="data-table">
                        <thead>
                          <tr>
                            <th>Miesiąc</th>
                            <th class="col-num">Stan ZW</th>
                            <th class="col-num">Zużycie ZW</th>
                            <th class="col-num">Stan CW</th>
                            <th class="col-num">Zużycie CW</th>
                            <th class="col-num">Zużycie razem</th>
                          </tr>
                        </thead>
                        <tbody>
                          ${periodsDesc
                            .map((period) => {
                              const z = zwSeriesMap.get(period);
                              const c = cwSeriesMap.get(period);
                              const zCons = z && z.consumption !== null ? z.consumption : null;
                              const cCons = c && c.consumption !== null ? c.consumption : null;
                              const sumCons =
                                zCons !== null || cCons !== null
                                  ? (zCons || 0) + (cCons || 0)
                                  : null;
                              return `
                                <tr>
                                  <td><strong style="color:#fff;">${escapeHtml(formatFullPeriodLabel(period))}</strong></td>
                                  <td class="col-num num">${z ? formatM3(z.reading, 2) : '—'}</td>
                                  <td class="col-num num" style="color:#7dd3fc;">${zCons !== null ? formatM3(zCons, 2) : '—'}</td>
                                  <td class="col-num num">${c ? formatM3(c.reading, 2) : '—'}</td>
                                  <td class="col-num num" style="color:#fbbf24;">${cCons !== null ? formatM3(cCons, 2) : '—'}</td>
                                  <td class="col-num num" style="font-weight:600;color:#fff;">${sumCons !== null ? formatM3(sumCons, 2) : '—'}</td>
                                </tr>
                              `;
                            })
                            .join('')}
                        </tbody>
                      </table>
                    </div>
                  </details>`
                : ''
            }
          `
      }
    </section>
  `;
}

export function bindResidentWaterSection(container, { waterData, apartment }) {
  if (!container || !waterData || !apartment) return;
  const host = container.querySelector('#res-water-chart-host');
  if (!host) return;

  const aptWater = (waterData.apartments || []).find((a) => a.apartmentCode === apartment.number);
  if (!aptWater) return;

  const zw = (aptWater.meters || []).find((m) => m.type === 'ZW') || null;
  const cw = (aptWater.meters || []).find((m) => m.type === 'CW') || null;
  if (!zw && !cw) return;

  mountWaterChart(host, {
    idPrefix: `res-water-${String(apartment.number).replace(/[^a-z0-9]/gi, '_')}`,
    zwSeries: zw?.series || [],
    cwSeries: cw?.series || [],
    isMain: false,
    defaultMode: 'consumption',
    defaultSeries: 'both',
    height: 274,
  });
}
