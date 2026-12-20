// Shared helpers for annual meter readings (Dec 31 – Jan 6 window, countdown, DEV date presets)

export const SIMULATED_DATE_PRESETS = [
  {
    id: 'real',
    label: 'Realna data',
    shortLabel: 'Realna',
    value: null,
    tone: 'neutral',
  },
  {
    id: 'upcoming',
    label: 'Tydzień przed — 27 gru (pomarańczowy)',
    shortLabel: '27 gru',
    value: '2026-12-27T12:00:00+01:00',
    tone: 'orange',
  },
  {
    id: 'open',
    label: 'Trwa rozliczenie — 2 sty (zielony)',
    shortLabel: '2 sty',
    value: '2027-01-02T12:00:00+01:00',
    tone: 'green',
  },
  {
    id: 'closed',
    label: 'Po terminie — 8 sty',
    shortLabel: '8 sty',
    value: '2027-01-08T12:00:00+01:00',
    tone: 'closed',
  },
];

export function detectActivePresetId(windowInfo) {
  if (!windowInfo || !windowInfo.isSimulated || !windowInfo.simulatedDate) {
    return 'real';
  }
  const targetMs = new Date(windowInfo.simulatedDate).getTime();
  if (Number.isNaN(targetMs)) return 'real';
  for (const preset of SIMULATED_DATE_PRESETS) {
    if (!preset.value) continue;
    const presetMs = new Date(preset.value).getTime();
    if (Math.abs(presetMs - targetMs) < 1000) {
      return preset.id;
    }
  }
  return 'custom';
}

export function formatCountdown(ms) {
  const totalSec = Math.max(0, Math.floor(Number(ms || 0) / 1000));
  const days = Math.floor(totalSec / 86400);
  const hours = Math.floor((totalSec % 86400) / 3600);
  const minutes = Math.floor((totalSec % 3600) / 60);
  const seconds = totalSec % 60;

  const parts = [];
  if (days > 0) {
    parts.push(`${days} ${days === 1 ? 'dzień' : 'dni'}`);
  }
  parts.push(`${hours} godz.`);
  parts.push(`${String(minutes).padStart(2, '0')} min`);
  parts.push(`${String(seconds).padStart(2, '0')} sek.`);
  return parts.join(' ');
}

export function computeRemainingMs(windowInfo, fetchedAtMs = Date.now()) {
  if (!windowInfo) return 0;
  const elapsed = Math.max(0, Date.now() - fetchedAtMs);
  if (windowInfo.phase === 'upcoming') {
    return Math.max(0, Number(windowInfo.msUntilStart || 0) - elapsed);
  }
  if (windowInfo.phase === 'open') {
    return Math.max(0, Number(windowInfo.msUntilEnd || 0) - elapsed);
  }
  return 0;
}

export function formatMeterValue(value, unit = '') {
  const num = Number(value);
  if (!Number.isFinite(num)) return '—';
  const formatted = new Intl.NumberFormat('pl-PL', {
    minimumFractionDigits: 0,
    maximumFractionDigits: 3,
  }).format(num);
  return unit ? `${formatted} ${unit}` : formatted;
}

export function formatWarsawDateTime(iso) {
  if (!iso) return '—';
  try {
    return new Intl.DateTimeFormat('pl-PL', {
      timeZone: 'Europe/Warsaw',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }).format(new Date(iso));
  } catch {
    return String(iso);
  }
}

export function getPhaseMeta(phase) {
  if (phase === 'open') {
    return {
      label: 'Okno aktywne (31 gru – 6 sty)',
      shortLabel: 'Trwa rozliczenie',
      badgeClass: 'badge--positive',
    };
  }
  if (phase === 'upcoming') {
    return {
      label: 'Tydzień przed (24–30 gru)',
      shortLabel: 'Zbliża się',
      badgeClass: 'badge--warn',
    };
  }
  return {
    label: 'Poza oknem rozliczeniowym',
    shortLabel: 'Zamknięte',
    badgeClass: '',
  };
}

export function getMeterCategoryLabel(type) {
  switch (type) {
    case 'garage_electricity':
      return 'Garaż · Prąd';
    case 'basement_electricity':
      return 'Piwnica · Prąd';
    case 'allotment_electricity':
      return 'Działka · Prąd';
    case 'allotment_water':
      return 'Działka · Woda';
    default:
      return 'Licznik';
  }
}
