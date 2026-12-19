export function round2(value) {
  return Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export function formatPLN(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '0,00\u00A0zł';
  return (
    num.toLocaleString('pl-PL', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }) + '\u00A0zł'
  );
}

export function formatSignedPLN(value) {
  const num = round2(value);
  if (!Number.isFinite(num)) return '0,00\u00A0zł';
  const sign = num > 0 ? '+' : num < 0 ? '−' : '';
  return (
    sign +
    Math.abs(num).toLocaleString('pl-PL', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }) +
    '\u00A0zł'
  );
}

export function formatArea(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  return (
    num.toLocaleString('pl-PL', {
      minimumFractionDigits: 1,
      maximumFractionDigits: 2,
    }) + ' m²'
  );
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('pl-PL', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function computeStandardFees(area, rate) {
  const a = Number(area) || 0;
  const explRate = Number(rate?.exploitationFeePerSqm) || 0;
  const renoRate = Number(rate?.renovationFundPerApt) || 0;
  const heatRate = Number(rate?.heatingRatePerSqm) || 0;

  const monthlyExpl = round2(a * explRate);
  const monthlyReno = round2(renoRate);
  const monthlyHeat = round2(a * heatRate);
  const monthlyTotal = round2(monthlyExpl + monthlyReno + monthlyHeat);

  return {
    area: a,
    monthly: {
      exploitation: monthlyExpl,
      renovation: monthlyReno,
      heatingAdvance: monthlyHeat,
      total: monthlyTotal,
    },
    annual: {
      exploitation: round2(monthlyExpl * 12),
      renovation: round2(monthlyReno * 12),
      heatingAdvance: round2(monthlyHeat * 12),
      totalAdvances: round2(monthlyTotal * 12),
    },
  };
}

export function recalculateSettlement(rows, rate, costScope = 'heating') {
  const standardAreas = Array.isArray(rate?.standardAreas) ? rate.standardAreas : [64.7, 78.5];

  const items = rows.map((row, index) => {
    const area = round2(Number(row.area) || 0);
    const actualCost = round2(Number(row.actualCost) || 0);
    const fees = computeStandardFees(area, rate);
    const calculatedAdvance =
      costScope === 'total' ? fees.annual.totalAdvances : fees.annual.heatingAdvance;

    const useFileAdvance =
      row.paidAdvanceSource === 'file' && Number.isFinite(Number(row.paidAdvance));
    const paidAdvance = useFileAdvance ? round2(Number(row.paidAdvance)) : calculatedAdvance;
    const balance = round2(paidAdvance - actualCost);

    let status = 'rozliczone';
    if (balance > 0.009) status = 'nadplata';
    else if (balance < -0.009) status = 'niedoplata';

    const isStandardArea = standardAreas.some((sa) => Math.abs(sa - area) < 0.05);

    return {
      id: row.id || `row-${index + 1}`,
      apartment: String(row.apartment || '').trim() || `Lokal ${index + 1}`,
      area,
      isStandardArea,
      monthly: fees.monthly,
      annual: fees.annual,
      paidAdvance,
      paidAdvanceSource: useFileAdvance ? 'file' : 'calculated',
      actualCost,
      balance,
      status,
    };
  });

  const summary = {
    apartmentCount: items.length,
    totalArea: round2(items.reduce((acc, i) => acc + i.area, 0)),
    totalAdvances: round2(items.reduce((acc, i) => acc + i.paidAdvance, 0)),
    totalActualCost: round2(items.reduce((acc, i) => acc + i.actualCost, 0)),
    totalOverpayment: round2(
      items.filter((i) => i.balance > 0).reduce((acc, i) => acc + i.balance, 0)
    ),
    totalUnderpayment: round2(
      items.filter((i) => i.balance < 0).reduce((acc, i) => acc + Math.abs(i.balance), 0)
    ),
    netBalance: round2(items.reduce((acc, i) => acc + i.balance, 0)),
    overpaymentCount: items.filter((i) => i.status === 'nadplata').length,
    underpaymentCount: items.filter((i) => i.status === 'niedoplata').length,
    settledCount: items.filter((i) => i.status === 'rozliczone').length,
  };

  return { items, summary };
}

export function exportSettlementCsv(data) {
  const { year, title, items = [], summary } = data;
  const statusLabel = (s) =>
    s === 'nadplata' ? 'Nadpłata (zwrot)' : s === 'niedoplata' ? 'Niedopłata (dopłata)' : 'Rozliczone';

  const escapeCsv = (val) => {
    const str = String(val ?? '');
    if (str.includes(';') || str.includes('"') || str.includes('\n')) {
      return `"${str.replaceAll('"', '""')}"`;
    }
    return str;
  };

  const fmtNum = (n) => round2(n).toFixed(2).replace('.', ',');

  const header = [
    'Lokal',
    'Metraż (m²)',
    'Zaliczka roczna (zł)',
    'Koszt rzeczywisty (zł)',
    'Bilans (zł)',
    'Wynik rozliczenia',
  ];

  const lines = [header.join(';')];
  for (const item of items) {
    lines.push(
      [
        escapeCsv(item.apartment),
        fmtNum(item.area),
        fmtNum(item.paidAdvance),
        fmtNum(item.actualCost),
        fmtNum(item.balance),
        escapeCsv(statusLabel(item.status)),
      ].join(';')
    );
  }

  if (summary) {
    lines.push('');
    lines.push(
      [
        'PODSUMOWANIE',
        fmtNum(summary.totalArea),
        fmtNum(summary.totalAdvances),
        fmtNum(summary.totalActualCost),
        fmtNum(summary.netBalance),
        `Nadpłaty: ${fmtNum(summary.totalOverpayment)} zł | Niedopłaty: ${fmtNum(summary.totalUnderpayment)} zł`,
      ].join(';')
    );
  }

  const blob = new Blob(['\uFEFF' + lines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  const safeName = String(title || `rozliczenie-${year || ''}`)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  a.href = url;
  a.download = `${safeName || 'rozliczenie'}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}
