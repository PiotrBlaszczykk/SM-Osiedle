import { escapeHtml } from '../admin/calc.js';

const POLISH_MONTHS_FULL = [
  'Styczeń',
  'Luty',
  'Marzec',
  'Kwiecień',
  'Maj',
  'Czerwiec',
  'Lipiec',
  'Sierpień',
  'Wrzesień',
  'Październik',
  'Listopad',
  'Grudzień',
];

const POLISH_MONTHS_SHORT = [
  'Sty',
  'Lut',
  'Mar',
  'Kwi',
  'Maj',
  'Cze',
  'Lip',
  'Sie',
  'Wrz',
  'Paź',
  'Lis',
  'Gru',
];

export function formatFullPeriodLabel(period) {
  if (!period || typeof period !== 'string') return '—';
  const match = /^(\d{4})-(\d{2})$/.exec(period.trim());
  if (!match) return period;
  const year = match[1];
  const monthIdx = Number.parseInt(match[2], 10) - 1;
  const monthName = POLISH_MONTHS_FULL[monthIdx] || match[2];
  return `${monthName} ${year}`;
}

export function formatShortPeriodLabel(period) {
  if (!period || typeof period !== 'string') return '—';
  const match = /^(\d{4})-(\d{2})$/.exec(period.trim());
  if (!match) return period;
  const year = match[1];
  const monthIdx = Number.parseInt(match[2], 10) - 1;
  const monthName = POLISH_MONTHS_SHORT[monthIdx] || match[2];
  return `${monthName} ${year}`;
}

export function formatM3(value, decimals = 2) {
  if (value === null || value === undefined || value === '') return '—';
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  return (
    num.toLocaleString('pl-PL', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    }) + '\u00A0m³'
  );
}

export function formatM3Raw(value, decimals = 2) {
  if (value === null || value === undefined || value === '') return '—';
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  return num.toLocaleString('pl-PL', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatVoltage(value) {
  if (value === null || value === undefined || value === '') return '—';
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  return (
    num.toLocaleString('pl-PL', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }) + '\u00A0V'
  );
}

function niceStep(range, targetTicks = 4) {
  if (!Number.isFinite(range) || range <= 0) return 1;
  const rough = range / Math.max(1, targetTicks);
  const exp = Math.floor(Math.log10(rough));
  const pow = 10 ** exp;
  const frac = rough / pow;
  let nice;
  if (frac <= 1) nice = 1;
  else if (frac <= 2) nice = 2;
  else if (frac <= 2.5) nice = 2.5;
  else if (frac <= 5) nice = 5;
  else nice = 10;
  return nice * pow;
}

function computeYDomain(values, mode) {
  const valid = values.filter((v) => typeof v === 'number' && Number.isFinite(v));
  if (valid.length === 0) {
    return { min: 0, max: 10, ticks: [0, 2.5, 5, 7.5, 10] };
  }
  const dataMin = Math.min(...valid);
  const dataMax = Math.max(...valid);

  if (mode === 'consumption') {
    const rawMax = Math.max(dataMax, 0.5);
    const step = niceStep(rawMax * 1.12, 4);
    const max = Math.ceil((rawMax * 1.08) / step) * step;
    const ticks = [];
    for (let t = 0; t <= max + step * 0.001; t += step) {
      ticks.push(Number(t.toFixed(4)));
    }
    return { min: 0, max: ticks[ticks.length - 1] || max, ticks };
  }

  const span = dataMax - dataMin;
  if (span < 0.01) {
    const pad = Math.max(1, Math.abs(dataMax) * 0.05);
    const min = Math.max(0, Math.floor(dataMin - pad));
    const max = Math.ceil(dataMax + pad);
    const step = niceStep(max - min, 4);
    const ticks = [];
    for (let t = min; t <= max + step * 0.001; t += step) {
      ticks.push(Number(t.toFixed(4)));
    }
    return { min, max: ticks[ticks.length - 1] || max, ticks };
  }

  const paddedMin = Math.max(0, dataMin - span * 0.16);
  const paddedMax = dataMax + span * 0.14;
  const step = niceStep(paddedMax - paddedMin, 4);
  const min = Math.max(0, Math.floor(paddedMin / step) * step);
  const max = Math.ceil(paddedMax / step) * step;
  const ticks = [];
  for (let t = min; t <= max + step * 0.001; t += step) {
    ticks.push(Number(t.toFixed(4)));
  }
  return { min, max: ticks[ticks.length - 1] || max, ticks };
}

function buildSmoothPath(points) {
  if (points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  let d = `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) / 6;
    const cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    const cp2y = p2.y - (p3.y - p1.y) / 6;
    d += ` C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`;
  }
  return d;
}

function formatAxisTick(value) {
  if (Math.abs(value) >= 1000) {
    return value.toLocaleString('pl-PL', { maximumFractionDigits: 0 });
  }
  if (Number.isInteger(value)) {
    return value.toLocaleString('pl-PL', { maximumFractionDigits: 0 });
  }
  return value.toLocaleString('pl-PL', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
}

let chartInstanceSeq = 0;

/**
 * Mounts an interactive, zero-dependency SVG water chart into `container`.
 */
export function mountWaterChart(container, options = {}) {
  if (!container) return null;

  chartInstanceSeq += 1;
  const uid = options.idPrefix || `wchart-${chartInstanceSeq}`;
  const isMain = Boolean(options.isMain);
  const zwSeries = Array.isArray(options.zwSeries) ? options.zwSeries : [];
  const cwSeries = !isMain && Array.isArray(options.cwSeries) ? options.cwSeries : [];
  const hasZw = zwSeries.length > 0;
  const hasCw = cwSeries.length > 0;

  let mode = options.defaultMode === 'reading' ? 'reading' : 'consumption';
  let seriesFilter = options.defaultSeries;
  if (isMain || (hasZw && !hasCw)) {
    seriesFilter = 'ZW';
  } else if (!hasZw && hasCw) {
    seriesFilter = 'CW';
  } else if (!['both', 'ZW', 'CW'].includes(seriesFilter)) {
    seriesFilter = 'both';
  }

  let pinnedIndex = null;

  const zwMap = new Map(zwSeries.map((pt) => [pt.period, pt]));
  const cwMap = new Map(cwSeries.map((pt) => [pt.period, pt]));
  const allPeriods = [...new Set([...zwMap.keys(), ...cwMap.keys()])].sort();

  const colors = {
    ZW: {
      stroke: '#7dd3fc',
      barTop: '#93ddfd',
      barBottom: 'rgba(56, 189, 248, 0.28)',
      label: isMain ? 'Wodomierz główny (ZW)' : 'ZW (Zimna)',
    },
    CW: {
      stroke: '#f59e0b',
      barTop: '#fbbf24',
      barBottom: 'rgba(217, 119, 6, 0.28)',
      label: 'CW (Ciepła)',
    },
  };

  function getVisibleData() {
    const showZw = hasZw && (seriesFilter === 'both' || seriesFilter === 'ZW');
    const showCw = hasCw && (seriesFilter === 'both' || seriesFilter === 'CW');
    const field = mode === 'reading' ? 'reading' : 'consumption';

    const rows = [];
    for (const period of allPeriods) {
      const zwPt = zwMap.get(period);
      const cwPt = cwMap.get(period);
      const zwVal = showZw && zwPt && zwPt[field] !== null && zwPt[field] !== undefined ? Number(zwPt[field]) : null;
      const cwVal = showCw && cwPt && cwPt[field] !== null && cwPt[field] !== undefined ? Number(cwPt[field]) : null;

      if (zwVal === null && cwVal === null) continue;

      rows.push({
        period,
        shortLabel: (zwPt?.label || cwPt?.label) || formatShortPeriodLabel(period),
        fullLabel: formatFullPeriodLabel(period),
        zw: zwVal,
        cw: cwVal,
        zwReading: zwPt?.reading ?? null,
        cwReading: cwPt?.reading ?? null,
        zwConsumption: zwPt?.consumption ?? null,
        cwConsumption: cwPt?.consumption ?? null,
      });
    }
    return { rows, showZw, showCw };
  }

  function buildTooltipHtml(row, showZw, showCw) {
    const metricLabel = mode === 'reading' ? 'Stan licznika' : 'Zużycie';
    const lines = [];

    if (showZw && !showCw) {
      const valText = row.zw !== null ? formatM3(row.zw, 2) : 'brak danych';
      const titleText = isMain
        ? `${row.fullLabel} — ${metricLabel}: ${valText}`
        : `${row.fullLabel} — ${metricLabel} ZW: ${valText}`;
      lines.push(`
        <div class="wchart-tip__single">
          <span class="wchart-tip__dot" style="background:${colors.ZW.stroke};"></span>
          <span>${escapeHtml(titleText)}</span>
        </div>
      `);
      if (mode === 'consumption' && row.zwReading !== null) {
        lines.push(`<div class="wchart-tip__meta">Stan na koniec mies.: <strong class="num">${formatM3(row.zwReading, 2)}</strong></div>`);
      } else if (mode === 'reading' && row.zwConsumption !== null) {
        lines.push(`<div class="wchart-tip__meta">Zużycie w mies.: <strong class="num">${formatM3(row.zwConsumption, 2)}</strong></div>`);
      }
      return lines.join('');
    }

    if (!showZw && showCw) {
      const valText = row.cw !== null ? formatM3(row.cw, 2) : 'brak danych';
      lines.push(`
        <div class="wchart-tip__single">
          <span class="wchart-tip__dot" style="background:${colors.CW.stroke};"></span>
          <span>${escapeHtml(`${row.fullLabel} — ${metricLabel} CW: ${valText}`)}</span>
        </div>
      `);
      if (mode === 'consumption' && row.cwReading !== null) {
        lines.push(`<div class="wchart-tip__meta">Stan na koniec mies.: <strong class="num">${formatM3(row.cwReading, 2)}</strong></div>`);
      } else if (mode === 'reading' && row.cwConsumption !== null) {
        lines.push(`<div class="wchart-tip__meta">Zużycie w mies.: <strong class="num">${formatM3(row.cwConsumption, 2)}</strong></div>`);
      }
      return lines.join('');
    }

    lines.push(`<div class="wchart-tip__head">${escapeHtml(row.fullLabel)}</div>`);
    if (showZw) {
      lines.push(`
        <div class="wchart-tip__row">
          <span class="wchart-tip__lbl"><span class="wchart-tip__dot" style="background:${colors.ZW.stroke};"></span>${metricLabel} ZW</span>
          <strong class="num">${row.zw !== null ? formatM3(row.zw, 2) : '—'}</strong>
        </div>
      `);
    }
    if (showCw) {
      lines.push(`
        <div class="wchart-tip__row">
          <span class="wchart-tip__lbl"><span class="wchart-tip__dot" style="background:${colors.CW.stroke};"></span>${metricLabel} CW</span>
          <strong class="num">${row.cw !== null ? formatM3(row.cw, 2) : '—'}</strong>
        </div>
      `);
    }
    if (mode === 'consumption' && row.zw !== null && row.cw !== null) {
      lines.push(`
        <div class="wchart-tip__sum">
          <span>Razem w miesiącu</span>
          <strong class="num">${formatM3(row.zw + row.cw, 2)}</strong>
        </div>
      `);
    }
    return lines.join('');
  }

  function render() {
    const { rows, showZw, showCw } = getVisibleData();
    const chartH = Number(options.height) || 272;
    const vbW = 760;
    const vbH = chartH;
    const pad = { top: 22, right: 20, bottom: 44, left: 66 };
    const plotW = vbW - pad.left - pad.right;
    const plotH = vbH - pad.top - pad.bottom;

    const allVals = [];
    for (const r of rows) {
      if (showZw && r.zw !== null) allVals.push(r.zw);
      if (showCw && r.cw !== null) allVals.push(r.cw);
    }
    const domain = computeYDomain(allVals, mode);
    const ySpan = Math.max(0.0001, domain.max - domain.min);

    const xAt = (idx) => {
      if (rows.length <= 1) return pad.left + plotW / 2;
      if (mode === 'consumption') {
        const slot = plotW / rows.length;
        return pad.left + slot * (idx + 0.5);
      }
      return pad.left + (plotW * idx) / (rows.length - 1);
    };

    const yAt = (val) => {
      const ratio = (val - domain.min) / ySpan;
      return pad.top + plotH - ratio * plotH;
    };

    const baseY = pad.top + plotH;
    const labelEvery = rows.length > 16 ? 2 : 1;

    const gridSvg = domain.ticks
      .map((tick) => {
        const y = yAt(tick);
        return `
          <g class="wchart-grid">
            <line x1="${pad.left}" y1="${y.toFixed(1)}" x2="${vbW - pad.right}" y2="${y.toFixed(1)}" stroke="rgba(255,255,255,0.08)" stroke-dasharray="${tick === domain.min ? 'none' : '3 4'}" />
            <text x="${pad.left - 10}" y="${(y + 4).toFixed(1)}" text-anchor="end" fill="#8b95a5" font-size="11" class="num">${escapeHtml(formatAxisTick(tick))}</text>
          </g>
        `;
      })
      .join('');

    const xLabelsSvg = rows
      .map((row, idx) => {
        if (idx % labelEvery !== 0 && idx !== rows.length - 1) return '';
        const x = xAt(idx);
        const parts = row.shortLabel.split(' ');
        const mPart = parts[0] || row.shortLabel;
        const yPart = parts[1] || '';
        return `
          <text x="${x.toFixed(1)}" y="${(baseY + 18).toFixed(1)}" text-anchor="middle" fill="#a9b1be" font-size="11" font-weight="500">${escapeHtml(mPart)}</text>
          ${yPart ? `<text x="${x.toFixed(1)}" y="${(baseY + 32).toFixed(1)}" text-anchor="middle" fill="#6f7887" font-size="10" class="num">${escapeHtml(yPart)}</text>` : ''}
        `;
      })
      .join('');

    let seriesSvg = '';
    const dotCoords = [];

    if (rows.length > 0) {
      if (mode === 'consumption') {
        const slot = plotW / Math.max(1, rows.length);
        const bothActive = showZw && showCw;
        const barW = Math.min(bothActive ? 20 : 32, Math.max(8, slot * (bothActive ? 0.34 : 0.46)));
        const gap = bothActive ? Math.min(6, barW * 0.25) : 0;

        rows.forEach((row, idx) => {
          const cx = xAt(idx);
          if (showZw && row.zw !== null) {
            const x = bothActive ? cx - barW - gap / 2 : cx - barW / 2;
            const y = yAt(row.zw);
            const h = Math.max(2, baseY - y);
            const dotX = x + barW / 2;
            seriesSvg += `
              <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="5" fill="url(#${uid}-bar-zw)" stroke="${colors.ZW.stroke}" stroke-opacity="0.65" stroke-width="1" class="wchart-bar" data-wchart-idx="${idx}" />
              <circle cx="${dotX.toFixed(1)}" cy="${y.toFixed(1)}" r="4.2" fill="#0b0c0f" stroke="${colors.ZW.stroke}" stroke-width="2.2" class="wchart-dot" data-wchart-idx="${idx}" data-wchart-series="ZW" />
            `;
            dotCoords.push({ idx, cx: dotX, cy: y, series: 'ZW' });
          }
          if (showCw && row.cw !== null) {
            const x = bothActive ? cx + gap / 2 : cx - barW / 2;
            const y = yAt(row.cw);
            const h = Math.max(2, baseY - y);
            const dotX = x + barW / 2;
            seriesSvg += `
              <rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${barW.toFixed(1)}" height="${h.toFixed(1)}" rx="5" fill="url(#${uid}-bar-cw)" stroke="${colors.CW.stroke}" stroke-opacity="0.65" stroke-width="1" class="wchart-bar" data-wchart-idx="${idx}" />
              <circle cx="${dotX.toFixed(1)}" cy="${y.toFixed(1)}" r="4.2" fill="#0b0c0f" stroke="${colors.CW.stroke}" stroke-width="2.2" class="wchart-dot" data-wchart-idx="${idx}" data-wchart-series="CW" />
            `;
            dotCoords.push({ idx, cx: dotX, cy: y, series: 'CW' });
          }
        });
      } else {
        const renderLineSeries = (key, gradId) => {
          const pts = [];
          rows.forEach((row, idx) => {
            const val = key === 'ZW' ? row.zw : row.cw;
            if (val === null) return;
            pts.push({ idx, x: xAt(idx), y: yAt(val), val });
          });
          if (pts.length === 0) return '';
          const linePath = buildSmoothPath(pts);
          const areaPath =
            pts.length > 1
              ? `${linePath} L ${pts[pts.length - 1].x.toFixed(1)} ${baseY.toFixed(1)} L ${pts[0].x.toFixed(1)} ${baseY.toFixed(1)} Z`
              : '';
          const dots = pts
            .map((p) => {
              dotCoords.push({ idx: p.idx, cx: p.x, cy: p.y, series: key });
              return `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="4.5" fill="#0b0c0f" stroke="${colors[key].stroke}" stroke-width="2.4" class="wchart-dot" data-wchart-idx="${p.idx}" data-wchart-series="${key}" />`;
            })
            .join('');

          return `
            ${areaPath ? `<path d="${areaPath}" fill="url(#${gradId})" />` : ''}
            <path d="${linePath}" fill="none" stroke="${colors[key].stroke}" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" />
            ${dots}
          `;
        };

        if (showZw) seriesSvg += renderLineSeries('ZW', `${uid}-area-zw`);
        if (showCw) seriesSvg += renderLineSeries('CW', `${uid}-area-cw`);
      }
    }

    const slotW = rows.length > 0 ? plotW / rows.length : plotW;
    const hitTargetsSvg = rows
      .map((row, idx) => {
        const cx = xAt(idx);
        const x = Math.max(pad.left, cx - slotW / 2);
        const w = Math.min(vbW - pad.right - x, slotW);
        const ariaParts = [];
        if (showZw && row.zw !== null) ariaParts.push(`ZW ${formatM3Raw(row.zw, 2)} m3`);
        if (showCw && row.cw !== null) ariaParts.push(`CW ${formatM3Raw(row.cw, 2)} m3`);
        return `
          <rect
            x="${x.toFixed(1)}"
            y="${pad.top}"
            width="${Math.max(12, w).toFixed(1)}"
            height="${plotH}"
            fill="transparent"
            class="wchart-hit"
            tabindex="0"
            role="button"
            aria-label="${escapeHtml(`${row.fullLabel}: ${ariaParts.join(', ')}`)}"
            data-wchart-hit="${idx}"
          />
        `;
      })
      .join('');

    const legendItems = [];
    if (showZw) {
      legendItems.push(
        `<span class="wchart-legend__item"><span class="wchart-legend__swatch" style="background:${colors.ZW.stroke};"></span>${escapeHtml(colors.ZW.label)}</span>`
      );
    }
    if (showCw) {
      legendItems.push(
        `<span class="wchart-legend__item"><span class="wchart-legend__swatch" style="background:${colors.CW.stroke};"></span>${escapeHtml(colors.CW.label)}</span>`
      );
    }

    container.innerHTML = `
      <div class="wchart">
        <div class="wchart__controls">
          <div class="seg-toggle" role="tablist" aria-label="Tryb wykresu wody">
            <button type="button" role="tab" aria-selected="${mode === 'consumption'}" class="seg-toggle__btn ${mode === 'consumption' ? 'is-active' : ''}" data-wchart-mode="consumption">
              Zużycie miesięczne (m³)
            </button>
            <button type="button" role="tab" aria-selected="${mode === 'reading'}" class="seg-toggle__btn ${mode === 'reading' ? 'is-active' : ''}" data-wchart-mode="reading">
              Stan licznika (m³)
            </button>
          </div>

          ${
            !isMain && hasZw && hasCw
              ? `<div class="seg-toggle" role="tablist" aria-label="Seria danych wody">
                  <button type="button" role="tab" aria-selected="${seriesFilter === 'ZW'}" class="seg-toggle__btn ${seriesFilter === 'ZW' ? 'is-active' : ''}" data-wchart-series-btn="ZW">ZW (Zimna)</button>
                  <button type="button" role="tab" aria-selected="${seriesFilter === 'CW'}" class="seg-toggle__btn ${seriesFilter === 'CW' ? 'is-active' : ''}" data-wchart-series-btn="CW">CW (Ciepła)</button>
                  <button type="button" role="tab" aria-selected="${seriesFilter === 'both'}" class="seg-toggle__btn ${seriesFilter === 'both' ? 'is-active' : ''}" data-wchart-series-btn="both">Obie razem</button>
                </div>`
              : ''
          }
        </div>

        ${
          rows.length === 0
            ? `<div class="empty-state" style="padding:28px 16px;">Brak wystarczających odczytów miesięcznych do narysowania tego wykresu.</div>`
            : `<div class="wchart__stage">
                <svg class="wchart__svg" viewBox="0 0 ${vbW} ${vbH}" role="img" aria-label="Wykres ${mode === 'reading' ? 'stanu wodomierza' : 'zużycia miesięcznego wody'} w m³">
                  <defs>
                    <linearGradient id="${uid}-area-zw" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stop-color="${colors.ZW.stroke}" stop-opacity="0.34" />
                      <stop offset="100%" stop-color="${colors.ZW.stroke}" stop-opacity="0.01" />
                    </linearGradient>
                    <linearGradient id="${uid}-area-cw" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stop-color="${colors.CW.stroke}" stop-opacity="0.32" />
                      <stop offset="100%" stop-color="${colors.CW.stroke}" stop-opacity="0.01" />
                    </linearGradient>
                    <linearGradient id="${uid}-bar-zw" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stop-color="${colors.ZW.barTop}" stop-opacity="0.92" />
                      <stop offset="100%" stop-color="${colors.ZW.barBottom}" stop-opacity="0.35" />
                    </linearGradient>
                    <linearGradient id="${uid}-bar-cw" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stop-color="${colors.CW.barTop}" stop-opacity="0.92" />
                      <stop offset="100%" stop-color="${colors.CW.barBottom}" stop-opacity="0.35" />
                    </linearGradient>
                  </defs>

                  <text x="${pad.left - 10}" y="12" text-anchor="end" fill="#6f7887" font-size="10">m³</text>
                  ${gridSvg}
                  <line x1="${pad.left}" y1="${baseY.toFixed(1)}" x2="${vbW - pad.right}" y2="${baseY.toFixed(1)}" stroke="rgba(255,255,255,0.16)" />
                  <line data-wchart-guide x1="0" y1="${pad.top}" x2="0" y2="${baseY.toFixed(1)}" stroke="rgba(255,255,255,0.28)" stroke-dasharray="3 3" visibility="hidden" />
                  ${seriesSvg}
                  ${xLabelsSvg}
                  ${hitTargetsSvg}
                </svg>

                <div class="wchart-tip" data-wchart-tip hidden></div>
              </div>

              <div class="wchart__footer">
                <div class="wchart-legend">${legendItems.join('')}</div>
                <span class="wchart__hint">Najedź lub kliknij punkt na wykresie, aby sprawdzić dokładną wartość.</span>
              </div>`
        }
      </div>
    `;

    container.querySelectorAll('[data-wchart-mode]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextMode = btn.dataset.wchartMode;
        if (nextMode !== mode) {
          mode = nextMode;
          pinnedIndex = null;
          render();
        }
      });
    });

    container.querySelectorAll('[data-wchart-series-btn]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextSeries = btn.dataset.wchartSeriesBtn;
        if (nextSeries !== seriesFilter) {
          seriesFilter = nextSeries;
          pinnedIndex = null;
          render();
        }
      });
    });

    if (rows.length === 0) return;

    const stageEl = container.querySelector('.wchart__stage');
    const tipEl = container.querySelector('[data-wchart-tip]');
    const guideEl = container.querySelector('[data-wchart-guide]');
    const allDots = [...container.querySelectorAll('.wchart-dot')];
    const allBars = [...container.querySelectorAll('.wchart-bar')];

    const showIndex = (idx) => {
      if (idx === null || idx === undefined || idx < 0 || idx >= rows.length) {
        if (tipEl) tipEl.hidden = true;
        if (guideEl) guideEl.setAttribute('visibility', 'hidden');
        allDots.forEach((d) => {
          d.setAttribute('r', mode === 'reading' ? '4.5' : '4.2');
          d.classList.remove('is-active');
        });
        allBars.forEach((b) => b.classList.remove('is-active'));
        return;
      }

      const row = rows[idx];
      const cx = xAt(idx);

      if (guideEl) {
        guideEl.setAttribute('x1', cx.toFixed(1));
        guideEl.setAttribute('x2', cx.toFixed(1));
        guideEl.setAttribute('visibility', 'visible');
      }

      allDots.forEach((d) => {
        const isHit = Number(d.dataset.wchartIdx) === idx;
        d.setAttribute('r', isHit ? '6.6' : mode === 'reading' ? '4.5' : '4.2');
        d.classList.toggle('is-active', isHit);
      });

      allBars.forEach((b) => {
        b.classList.toggle('is-active', Number(b.dataset.wchartIdx) === idx);
      });

      if (tipEl && stageEl) {
        tipEl.innerHTML = buildTooltipHtml(row, showZw, showCw);
        tipEl.hidden = false;

        const pctX = (cx / vbW) * 100;
        const ptsForIdx = dotCoords.filter((c) => c.idx === idx);
        const topY = ptsForIdx.length > 0 ? Math.min(...ptsForIdx.map((c) => c.cy)) : pad.top + 30;
        const pctY = (topY / vbH) * 100;

        tipEl.style.left = `${Math.min(82, Math.max(18, pctX))}%`;
        if (pctY < 34) {
          tipEl.style.top = `${Math.min(68, pctY + 12)}%`;
          tipEl.classList.add('is-below');
        } else {
          tipEl.style.top = `${Math.max(8, pctY - 6)}%`;
          tipEl.classList.remove('is-below');
        }
      }
    };

    container.querySelectorAll('[data-wchart-hit]').forEach((hitEl) => {
      const idx = Number(hitEl.dataset.wchartHit);
      hitEl.addEventListener('mouseenter', () => showIndex(idx));
      hitEl.addEventListener('focus', () => showIndex(idx));
      hitEl.addEventListener('click', (e) => {
        e.stopPropagation();
        pinnedIndex = pinnedIndex === idx ? null : idx;
        showIndex(pinnedIndex !== null ? pinnedIndex : idx);
      });
      hitEl.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          pinnedIndex = pinnedIndex === idx ? null : idx;
          showIndex(pinnedIndex !== null ? pinnedIndex : idx);
        }
      });
    });

    stageEl?.addEventListener('mouseleave', () => {
      if (pinnedIndex !== null) {
        showIndex(pinnedIndex);
      } else {
        showIndex(null);
      }
    });
  }

  render();

  return {
    setMode(nextMode) {
      if (nextMode === 'consumption' || nextMode === 'reading') {
        mode = nextMode;
        pinnedIndex = null;
        render();
      }
    },
    setSeries(nextSeries) {
      if (!isMain && ['both', 'ZW', 'CW'].includes(nextSeries)) {
        seriesFilter = nextSeries;
        pinnedIndex = null;
        render();
      }
    },
  };
}