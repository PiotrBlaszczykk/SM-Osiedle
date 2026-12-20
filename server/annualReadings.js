// Annual meter readings window logic (Dec 31 – Jan 6) & dynamic meter detection

const WARSAW_TZ = 'Europe/Warsaw';

function getWarsawParts(date) {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: WARSAW_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  });
  const map = {};
  for (const part of formatter.formatToParts(date)) {
    if (part.type !== 'literal') {
      map[part.type] = Number.parseInt(part.value, 10);
    }
  }
  return {
    year: map.year,
    month: map.month,
    day: map.day,
    hour: map.hour === 24 ? 0 : map.hour,
    minute: map.minute,
    second: map.second,
  };
}

export function parseSimulatedDate(raw) {
  if (raw === null || raw === undefined || raw === '') return null;
  const parsed = new Date(String(raw));
  if (Number.isNaN(parsed.getTime())) return undefined; // invalid
  return parsed.toISOString();
}

export function computeAnnualWindow(simulatedDateIso = null, realNow = new Date()) {
  let effectiveNow = realNow;
  let isSimulated = false;
  let normalizedSim = null;

  if (simulatedDateIso) {
    const parsed = new Date(simulatedDateIso);
    if (!Number.isNaN(parsed.getTime())) {
      effectiveNow = parsed;
      isSimulated = true;
      normalizedSim = parsed.toISOString();
    }
  }

  const { year, month, day } = getWarsawParts(effectiveNow);

  let settlementYear;
  let phase;

  if (month === 12 && day === 31) {
    settlementYear = year;
    phase = 'open';
  } else if (month === 1 && day <= 6) {
    settlementYear = year - 1;
    phase = 'open';
  } else if (month === 12 && day >= 24 && day <= 30) {
    settlementYear = year;
    phase = 'upcoming';
  } else {
    settlementYear = year;
    phase = 'closed';
  }

  // Poland is always CET (+01:00) in December and January
  const upcomingStart = `${settlementYear}-12-24T00:00:00+01:00`;
  const windowStart = `${settlementYear}-12-31T00:00:00+01:00`;
  const windowEnd = `${settlementYear + 1}-01-06T23:59:59+01:00`;

  const nowMs = effectiveNow.getTime();
  const startMs = new Date(windowStart).getTime();
  const endMs = new Date(windowEnd).getTime();

  return {
    now: effectiveNow.toISOString(),
    isSimulated,
    simulatedDate: normalizedSim,
    settlementYear,
    phase,
    windowStart,
    windowEnd,
    upcomingStart,
    msUntilStart: Math.max(0, startMs - nowMs),
    msUntilEnd: Math.max(0, endMs - nowMs),
  };
}

export function getRequiredMetersForApartment(apartment) {
  const meters = [];
  if (!apartment) return meters;

  // 1. Garages with electricity meter
  const garages = Array.isArray(apartment.garages) ? apartment.garages : [];
  for (const garage of garages) {
    if (garage && garage.hasElectricityMeter === true) {
      meters.push({
        key: `garage_${garage.number}_electricity`,
        type: 'garage_electricity',
        label: `Garaż nr ${garage.number} — licznik prądu`,
        unit: 'kWh',
        garageNumber: garage.number,
      });
    }
  }

  // 2. Basement with separate electricity meter
  const basement = apartment.basement;
  if (basement && basement.hasBasement === true && basement.hasElectricityMeter === true) {
    meters.push({
      key: 'basement_electricity',
      type: 'basement_electricity',
      label: 'Piwnica — licznik prądu',
      unit: 'kWh',
    });
  }

  // 3. Allotments (71/21 or 71/22): electricity (1 or 2 meters) + water (Line 1 or 2)
  const allotments = Array.isArray(apartment.allotments) ? apartment.allotments : [];
  const plotCounts = new Map();
  for (const allot of allotments) {
    const p = allot?.parentPlot || 'działka';
    plotCounts.set(p, (plotCounts.get(p) || 0) + 1);
  }
  const plotSeen = new Map();

  allotments.forEach((allot, idx) => {
    if (!allot) return;
    const plot = allot.parentPlot || '71/21';
    const seen = (plotSeen.get(plot) || 0) + 1;
    plotSeen.set(plot, seen);
    const plotLabel = (plotCounts.get(plot) || 0) > 1 ? `${plot} (#${seen})` : plot;
    const allotId = allot.id || `idx-${idx + 1}`;

    if (allot.hasElectricity === true) {
      const count = Number(allot.electricityMeters) === 2 ? 2 : 1;
      if (count === 1) {
        meters.push({
          key: `allotment_${allotId}_electricity_1`,
          type: 'allotment_electricity',
          label: `Działka ${plotLabel} — licznik prądu`,
          unit: 'kWh',
          allotmentId: allot.id || null,
          parentPlot: plot,
          meterIndex: 1,
        });
      } else {
        meters.push({
          key: `allotment_${allotId}_electricity_1`,
          type: 'allotment_electricity',
          label: `Działka ${plotLabel} — licznik prądu #1`,
          unit: 'kWh',
          allotmentId: allot.id || null,
          parentPlot: plot,
          meterIndex: 1,
        });
        meters.push({
          key: `allotment_${allotId}_electricity_2`,
          type: 'allotment_electricity',
          label: `Działka ${plotLabel} — licznik prądu #2`,
          unit: 'kWh',
          allotmentId: allot.id || null,
          parentPlot: plot,
          meterIndex: 2,
        });
      }
    }

    if (allot.hasWaterConnection === true) {
      const lineLabel = allot.waterLine ? `Linia nr ${allot.waterLine}` : 'przyłącz wody';
      meters.push({
        key: `allotment_${allotId}_water`,
        type: 'allotment_water',
        label: `Działka ${plotLabel} — woda (${lineLabel})`,
        unit: 'm³',
        allotmentId: allot.id || null,
        parentPlot: plot,
        waterLine: allot.waterLine || null,
      });
    }
  });

  return meters;
}

export function computeBannerType(windowInfo, requiredMetersCount, hasSubmittedForYear) {
  if (requiredMetersCount <= 0 || hasSubmittedForYear) return 'none';
  if (windowInfo.phase === 'open') return 'green';
  if (windowInfo.phase === 'upcoming') return 'orange';
  return 'none';
}
