import crypto from 'node:crypto';

const MONTH_COLUMNS = [
  { index: 1, key: 'styczen', short: 'Sty' },
  { index: 2, key: 'luty', short: 'Lut' },
  { index: 3, key: 'marzec', short: 'Mar' },
  { index: 4, key: 'kwiecien', short: 'Kwi' },
  { index: 5, key: 'maj', short: 'Maj' },
  { index: 6, key: 'czerwiec', short: 'Cze' },
  { index: 7, key: 'lipiec', short: 'Lip' },
  { index: 8, key: 'sierpien', short: 'Sie' },
  { index: 9, key: 'wrzesien', short: 'Wrz' },
  { index: 10, key: 'pazdziernik', short: 'Paź' },
  { index: 11, key: 'listopad', short: 'Lis' },
  { index: 12, key: 'grudzien', short: 'Gru' },
];

const SHORT_BY_MONTH = Object.fromEntries(MONTH_COLUMNS.map((m) => [m.index, m.short]));

export function round2(val) {
  return Math.round((Number(val) + Number.EPSILON) * 100) / 100;
}

export function round3(val) {
  return Math.round((Number(val) + Number.EPSILON) * 1000) / 1000;
}

function pad2(n) {
  return String(n).padStart(2, '0');
}

export function normalizeHeaderName(str) {
  return String(str || '')
    .replace(/^\uFEFF/, '')
    .replace(/^"|"$/g, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[łŁ]/g, 'l')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function decodeCsvBuffer(buffer) {
  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  // UTF-8 BOM
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return {
      text: new TextDecoder('utf-8').decode(buf.subarray(3)),
      encoding: 'utf-8-bom',
    };
  }
  // Try strict UTF-8 first; CP1250 Polish bytes (e.g. 0xF1 'ń', 0xB3 'ł', 0xEA 'ę') fail fatal UTF-8
  try {
    const utf8Text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
    return { text: utf8Text, encoding: 'utf-8' };
  } catch {
    const cp1250Text = new TextDecoder('windows-1250').decode(buf);
    return { text: cp1250Text, encoding: 'windows-1250' };
  }
}

function parseSemicolonLine(line) {
  const fields = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ';' && !inQuotes) {
      fields.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  fields.push(cur.trim());
  return fields;
}

function parseDecimal(raw) {
  if (raw === null || raw === undefined) return null;
  const s = String(raw).trim().replace(/\s+/g, '');
  if (!s) return null;
  const normalized = s.includes(',') && !s.includes('.') ? s.replace(',', '.') : s;
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

function parseTimestampParts(rawTs) {
  const s = String(rawTs || '').trim();
  // Matches "2026-12-01 16:23:13" or "2026.12.01 17:25:00" or "2026-12-01"
  const m = s.match(/^(\d{4})[-./](\d{1,2})[-./](\d{1,2})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (!m) return null;
  const year = Number.parseInt(m[1], 10);
  const month = Number.parseInt(m[2], 10);
  const day = Number.parseInt(m[3], 10);
  const hour = m[4] ? Number.parseInt(m[4], 10) : 0;
  const minute = m[5] ? Number.parseInt(m[5], 10) : 0;
  const second = m[6] ? Number.parseInt(m[6], 10) : 0;
  const iso = `${year}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}:${pad2(second)}`;
  return { year, month, day, iso, raw: s };
}

export function assignMonthPeriod(monthNum, refYear, refMonth, refDay) {
  const targetYear =
    monthNum < refMonth || (monthNum === refMonth && refDay >= 20) ? refYear : refYear - 1;
  return `${targetYear}-${pad2(monthNum)}`;
}

export function formatPeriodLabel(period) {
  const m = String(period || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return String(period || '');
  const monthNum = Number.parseInt(m[2], 10);
  return `${SHORT_BY_MONTH[monthNum] || m[2]} ${m[1]}`;
}

export function previousPeriod(period) {
  const m = String(period || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return null;
  let year = Number.parseInt(m[1], 10);
  let month = Number.parseInt(m[2], 10) - 1;
  if (month < 1) {
    month = 12;
    year -= 1;
  }
  return `${year}-${pad2(month)}`;
}

function resolveApartmentAndScope(streetRaw, unitRaw, opis1Raw, typeRaw) {
  const street = String(streetRaw || '').trim();
  const unit = String(unitRaw || '').trim();
  const opis1 = String(opis1Raw || '').trim();
  const typeClean = String(typeRaw || '').trim().toUpperCase();

  const isMain =
    /wodomierz\s+g[łl]owny/i.test(opis1) ||
    (/osiedle\s*14/i.test(street) && !unit);

  if (isMain) {
    return {
      isMain: true,
      type: 'MAIN',
      rawWaterType: typeClean || 'ZW',
      apartmentCode: null,
      addressLabel: street || 'Osiedle 14',
    };
  }

  // e.g. "Lasowice Wielkie blok nr 4 10" + Nr "2" => "10/2"
  let staircase = null;
  const blockMatch = street.match(/blok\s*nr\s*\d+\s+(\d{1,2})\b/i);
  if (blockMatch) {
    staircase = Number.parseInt(blockMatch[1], 10);
  } else {
    const trailingMatch = street.match(/(\d{1,2})\s*$/);
    if (trailingMatch) {
      staircase = Number.parseInt(trailingMatch[1], 10);
    }
  }

  const unitNum = Number.parseInt(unit, 10);
  const apartmentCode =
    Number.isInteger(staircase) && Number.isInteger(unitNum)
      ? `${staircase}/${unitNum}`
      : null;

  const meterType = typeClean === 'CW' ? 'CW' : typeClean === 'ZW' ? 'ZW' : typeClean || 'ZW';

  return {
    isMain: false,
    type: meterType,
    rawWaterType: meterType,
    apartmentCode,
    addressLabel: apartmentCode ? `ul. Osiedle ${apartmentCode}` : street,
  };
}

export function parseHydroLinkCsv(buffer) {
  const { text, encoding } = decodeCsvBuffer(buffer);
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length < 2) {
    throw new Error('Plik CSV nie zawiera nagłówka ani wierszy danych.');
  }

  const rawHeaders = parseSemicolonLine(lines[0]);
  const normHeaders = rawHeaders.map(normalizeHeaderName);

  const findExact = (names) => {
    for (const n of names) {
      const idx = normHeaders.indexOf(n);
      if (idx !== -1) return idx;
    }
    return -1;
  };

  const col = {
    id: findExact(['id']),
    meterNumber: findExact(['wodom nr', 'wodomierz nr', 'nr wodomierza']),
    radioNumber: findExact(['radio nr', 'nr radia']),
    waterType: findExact(['cw zw inne', 'typ', 'rodzaj']),
    street: findExact(['ul i nr bud', 'ulica', 'adres']),
    unit: findExact(['nr', 'lokal', 'nr lokalu']),
    opis1: findExact(['opis 1', 'opis']),
    opis2: findExact(['opis 2']),
    m3: findExact(['m3']),
    readTime: findExact(['czas odczytu']),
    alarms: findExact(['alarmy']),
    qmaxLeak: findExact(['qmax utrata wody', 'qmax', 'utrata wody']),
    reverseFlag: findExact(['wsteczny']),
    magnetFlag: findExact(['magnes']),
    opticsFlag: findExact(['optyka']),
    sealFlag: findExact(['plomba']),
    batteryFlag: findExact(['bateria']),
    voltage: findExact(['napiecie']),
    fraud: findExact(['fraud']),
    otherAlarms: findExact(['inne alarmy']),
    reverseM3: findExact(['m3 wsteczne']),
    reverseMonths: findExact(['mies wsteczne']),
  };

  if (col.meterNumber === -1 || col.m3 === -1 || col.street === -1) {
    throw new Error(
      'Nie rozpoznano formatu BMeters HydroLink CSV (brak wymaganych kolumn: Wodom. Nr, Ul. i nr bud., m3).'
    );
  }

  const monthColIndices = MONTH_COLUMNS.map((m) => ({
    monthNum: m.index,
    idx: normHeaders.indexOf(m.key),
  })).filter((m) => m.idx !== -1);

  const warnings = [];
  const rows = [];
  let maxRefDate = null;

  for (let i = 1; i < lines.length; i += 1) {
    const fields = parseSemicolonLine(lines[i]);
    const get = (idx) => (idx >= 0 && idx < fields.length ? fields[idx] : '');

    const meterNumber = get(col.meterNumber);
    const street = get(col.street);
    const unit = get(col.unit);
    const opis1 = get(col.opis1);
    const waterTypeRaw = get(col.waterType);

    if (!meterNumber && !street) continue;

    const resolved = resolveApartmentAndScope(street, unit, opis1, waterTypeRaw);
    if (!resolved.isMain && !resolved.apartmentCode) {
      warnings.push(`Wiersz ${i + 1}: nie udało się ustalić kodu lokalu dla „${street}” / „${unit}”.`);
      continue;
    }

    const latestReading = parseDecimal(get(col.m3));
    const tsParts = parseTimestampParts(get(col.readTime));
    if (tsParts && (!maxRefDate || tsParts.iso > maxRefDate.iso)) {
      maxRefDate = tsParts;
    }

    const voltage = parseDecimal(get(col.voltage));
    const reverseM3 = parseDecimal(get(col.reverseM3)) ?? 0;

    const monthlyReadings = {};
    if (tsParts) {
      for (const mc of monthColIndices) {
        const val = parseDecimal(get(mc.idx));
        if (val !== null) {
          const period = assignMonthPeriod(mc.monthNum, tsParts.year, tsParts.month, tsParts.day);
          monthlyReadings[period] = round3(val);
        }
      }
    } else {
      warnings.push(`Wiersz ${i + 1} (licznik ${meterNumber}): brak daty w „Czas odczytu”, pominięto mapowanie miesięcy.`);
    }

    const alarmsRaw = get(col.alarms);
    const reverseRaw = get(col.reverseFlag);
    const magnetRaw = get(col.magnetFlag);
    const opticsRaw = get(col.opticsFlag);
    const sealRaw = get(col.sealFlag);
    const batteryRaw = get(col.batteryFlag);
    const fraudRaw = get(col.fraud);
    const qmaxRaw = get(col.qmaxLeak);
    const otherAlarmsRaw = get(col.otherAlarms);
    const reverseMonthsRaw = get(col.reverseMonths);

    const isFlagTruthy = (v) => Boolean(v && v !== '0');

    rows.push({
      meterNumber: meterNumber || (resolved.isMain ? 'MAIN' : `${resolved.apartmentCode}-${resolved.type}`),
      radioNumber: get(col.radioNumber) || null,
      type: resolved.type,
      isMain: resolved.isMain,
      apartmentCode: resolved.apartmentCode,
      addressLabel: resolved.addressLabel,
      description: [opis1, get(col.opis2)].filter(Boolean).join(' — '),
      latestReading: latestReading !== null ? round3(latestReading) : null,
      latestReadingAt: tsParts ? tsParts.iso : null,
      voltage: voltage !== null ? round2(voltage) : null,
      batteryLow: voltage !== null && voltage < 3.0,
      batteryWatch: voltage !== null && voltage >= 3.0 && voltage < 3.15,
      // Admin-only diagnostic/tamper fields
      alarms: alarmsRaw && alarmsRaw !== '0' ? alarmsRaw : null,
      qmaxLeak: qmaxRaw || null,
      reverseFlag: isFlagTruthy(reverseRaw),
      magnetFlag: isFlagTruthy(magnetRaw) || /magnes/i.test(fraudRaw),
      opticsFlag: isFlagTruthy(opticsRaw),
      sealFlag: isFlagTruthy(sealRaw),
      batteryFlag: isFlagTruthy(batteryRaw),
      fraud: fraudRaw || null,
      otherAlarms: otherAlarmsRaw || null,
      reverseM3: round3(reverseM3),
      reverseMonths: reverseMonthsRaw || null,
      monthlyReadings,
    });
  }

  return {
    encoding,
    rows,
    warnings,
    referenceDate: maxRefDate ? maxRefDate.iso : null,
  };
}

export function isSignificantReverse(meter) {
  return Boolean(meter.reverseFlag) || Number(meter.reverseM3 || 0) >= 0.1;
}

export function mergeWaterImportIntoStore(store, parsed, { fileName, importedBy }) {
  const nowIso = new Date().toISOString();
  const monthsTouched = new Set();
  let metersUpdated = 0;

  if (!Array.isArray(store.waterMeters)) store.waterMeters = [];
  if (!Array.isArray(store.waterImports)) store.waterImports = [];

  for (const row of parsed.rows) {
    let existing = store.waterMeters.find(
      (m) =>
        (row.meterNumber && m.meterNumber === row.meterNumber) ||
        (row.isMain && m.isMain) ||
        (!row.isMain && !m.isMain && m.apartmentCode === row.apartmentCode && m.type === row.type)
    );

    for (const period of Object.keys(row.monthlyReadings)) {
      monthsTouched.add(period);
    }

    if (!existing) {
      const snapshots = [];
      if (row.latestReading !== null && row.latestReadingAt) {
        snapshots.push({
          reading: row.latestReading,
          readingAt: row.latestReadingAt,
          importedAt: nowIso,
        });
      }
      existing = {
        id: row.isMain ? 'wm-main' : `wm-${row.apartmentCode.replace('/', '-')}-${row.type.toLowerCase()}`,
        meterNumber: row.meterNumber,
        radioNumber: row.radioNumber,
        type: row.type,
        isMain: row.isMain,
        apartmentCode: row.apartmentCode,
        addressLabel: row.addressLabel,
        description: row.description,
        latestReading: row.latestReading,
        latestReadingAt: row.latestReadingAt,
        voltage: row.voltage,
        batteryLow: row.batteryLow,
        batteryWatch: row.batteryWatch,
        alarms: row.alarms,
        qmaxLeak: row.qmaxLeak,
        reverseFlag: row.reverseFlag,
        magnetFlag: row.magnetFlag,
        opticsFlag: row.opticsFlag,
        sealFlag: row.sealFlag,
        batteryFlag: row.batteryFlag,
        fraud: row.fraud,
        otherAlarms: row.otherAlarms,
        reverseM3: row.reverseM3,
        reverseMonths: row.reverseMonths,
        monthlyReadings: { ...row.monthlyReadings },
        snapshots,
        updatedAt: nowIso,
      };
      store.waterMeters.push(existing);
    } else {
      // Merge monthly readings: keep all historical months, upsert incoming months
      existing.monthlyReadings = {
        ...(existing.monthlyReadings || {}),
        ...row.monthlyReadings,
      };

      const isNewerOrEqual =
        !existing.latestReadingAt ||
        !row.latestReadingAt ||
        row.latestReadingAt >= existing.latestReadingAt;

      if (isNewerOrEqual) {
        existing.meterNumber = row.meterNumber;
        existing.radioNumber = row.radioNumber;
        existing.addressLabel = row.addressLabel;
        if (row.description) existing.description = row.description;
        if (row.latestReading !== null) existing.latestReading = row.latestReading;
        if (row.latestReadingAt) existing.latestReadingAt = row.latestReadingAt;
        if (row.voltage !== null) {
          existing.voltage = row.voltage;
          existing.batteryLow = row.batteryLow;
          existing.batteryWatch = row.batteryWatch;
        }
        existing.alarms = row.alarms;
        existing.qmaxLeak = row.qmaxLeak;
        existing.reverseFlag = row.reverseFlag;
        existing.magnetFlag = row.magnetFlag;
        existing.opticsFlag = row.opticsFlag;
        existing.sealFlag = row.sealFlag;
        existing.batteryFlag = row.batteryFlag;
        existing.fraud = row.fraud;
        existing.otherAlarms = row.otherAlarms;
        existing.reverseM3 = row.reverseM3;
        existing.reverseMonths = row.reverseMonths;
      }

      if (row.latestReading !== null && row.latestReadingAt) {
        if (!Array.isArray(existing.snapshots)) existing.snapshots = [];
        const dupIdx = existing.snapshots.findIndex((s) => s.readingAt === row.latestReadingAt);
        const snap = {
          reading: row.latestReading,
          readingAt: row.latestReadingAt,
          importedAt: nowIso,
        };
        if (dupIdx >= 0) {
          existing.snapshots[dupIdx] = snap;
        } else {
          existing.snapshots.push(snap);
          existing.snapshots.sort((a, b) => a.readingAt.localeCompare(b.readingAt));
          if (existing.snapshots.length > 36) {
            existing.snapshots = existing.snapshots.slice(-36);
          }
        }
      }

      existing.updatedAt = nowIso;
    }

    metersUpdated += 1;
  }

  const sortedMonths = [...monthsTouched].sort();
  const importRecord = {
    id: `wimp-${crypto.randomUUID().slice(0, 8)}`,
    fileName: String(fileName || 'wodomierze.csv'),
    encoding: parsed.encoding,
    importedAt: nowIso,
    importedBy: String(importedBy || 'admin'),
    referenceDate: parsed.referenceDate,
    rowsParsed: parsed.rows.length,
    metersUpdated,
    monthsUpdated: sortedMonths,
    warnings: parsed.warnings,
  };

  store.waterImports.unshift(importRecord);
  if (store.waterImports.length > 50) {
    store.waterImports = store.waterImports.slice(0, 50);
  }

  return importRecord;
}

export function buildMonthlySeries(monthlyReadings) {
  const readingsMap = monthlyReadings || {};
  const periods = Object.keys(readingsMap).sort();
  return periods.map((period) => {
    const reading = round3(readingsMap[period]);
    const prevKey = previousPeriod(period);
    const hasPrev = prevKey && readingsMap[prevKey] !== undefined && readingsMap[prevKey] !== null;
    let consumption = null;
    if (hasPrev) {
      const diff = round3(reading - Number(readingsMap[prevKey]));
      consumption = diff >= 0 ? diff : null;
    }
    return {
      period,
      label: formatPeriodLabel(period),
      reading,
      consumption,
    };
  });
}

export function getSortedWaterRates(waterRates) {
  const list = Array.isArray(waterRates) ? [...waterRates] : [];
  list.sort((a, b) => String(a.effectiveFrom).localeCompare(String(b.effectiveFrom)));
  return list;
}

export function enrichWaterRate(rate) {
  const cold = Number.isFinite(Number(rate?.coldWaterPricePerM3))
    ? round2(Number(rate.coldWaterPricePerM3))
    : 0;
  const sewage = Number.isFinite(Number(rate?.sewagePricePerM3))
    ? round2(Number(rate.sewagePricePerM3))
    : 0;
  const heat = Number.isFinite(Number(rate?.hotWaterHeatingPricePerM3))
    ? round2(Number(rate.hotWaterHeatingPricePerM3))
    : 0;
  return {
    ...rate,
    coldWaterPricePerM3: cold,
    sewagePricePerM3: sewage,
    hotWaterHeatingPricePerM3: heat,
    coldWaterTotalPricePerM3: round2(cold + sewage),
    hotWaterTotalPricePerM3: round2(cold + sewage + heat),
  };
}

export function getEffectiveWaterRate(waterRates, periodYYYYMM) {
  const sorted = getSortedWaterRates(waterRates);
  if (sorted.length === 0) {
    return enrichWaterRate({
      id: 'default',
      effectiveFrom: '2025-01',
      coldWaterPricePerM3: 4.46,
      sewagePricePerM3: 0.0,
      hotWaterHeatingPricePerM3: 40.0,
      note: 'Stawka domyślna',
    });
  }
  let chosen = sorted[0];
  for (const r of sorted) {
    if (!periodYYYYMM || r.effectiveFrom <= periodYYYYMM) {
      chosen = r;
    } else {
      break;
    }
  }
  return enrichWaterRate(chosen);
}

export function computeApartmentWaterCosts(zwMeter, cwMeter, waterRates, yearFilter = null) {
  const zwSeries = zwMeter ? buildMonthlySeries(zwMeter.monthlyReadings) : [];
  const cwSeries = cwMeter ? buildMonthlySeries(cwMeter.monthlyReadings) : [];

  const zwByPeriod = new Map(zwSeries.map((s) => [s.period, s]));
  const cwByPeriod = new Map(cwSeries.map((s) => [s.period, s]));
  const allPeriods = [...new Set([...zwByPeriod.keys(), ...cwByPeriod.keys()])].sort();

  const targetPeriods = yearFilter
    ? allPeriods.filter((p) => p.startsWith(`${yearFilter}-`))
    : allPeriods;

  let zwM3 = 0;
  let cwM3 = 0;
  let coldCost = 0;
  let coldSewageCost = 0;
  let hotBaseCost = 0;
  let hotSewageCost = 0;
  let sewageCost = 0;
  let hotHeatingCost = 0;
  let monthsWithConsumption = 0;

  const monthlyBreakdown = [];

  for (const period of targetPeriods) {
    const zwItem = zwByPeriod.get(period);
    const cwItem = cwByPeriod.get(period);
    const zwCons = zwItem?.consumption ?? null;
    const cwCons = cwItem?.consumption ?? null;

    if (zwCons === null && cwCons === null) continue;

    monthsWithConsumption += 1;
    const rate = getEffectiveWaterRate(waterRates, period);
    const zVal = zwCons ?? 0;
    const cVal = cwCons ?? 0;

    // Apartments pay:
    // ZW = coldWater + sewage
    // CW = coldWater + sewage + hotWaterHeating
    const mCold = round2(zVal * rate.coldWaterPricePerM3);
    const mColdSewage = round2(zVal * rate.sewagePricePerM3);
    const mHotBase = round2(cVal * rate.coldWaterPricePerM3);
    const mHotSewage = round2(cVal * rate.sewagePricePerM3);
    const mSewage = round2(mColdSewage + mHotSewage);
    const mHotHeat = round2(cVal * rate.hotWaterHeatingPricePerM3);
    const mColdTotal = round2(mCold + mColdSewage);
    const mHotTotal = round2(mHotBase + mHotSewage + mHotHeat);
    const mTotal = round2(mColdTotal + mHotTotal);

    zwM3 = round3(zwM3 + zVal);
    cwM3 = round3(cwM3 + cVal);
    coldCost = round2(coldCost + mCold);
    coldSewageCost = round2(coldSewageCost + mColdSewage);
    hotBaseCost = round2(hotBaseCost + mHotBase);
    hotSewageCost = round2(hotSewageCost + mHotSewage);
    sewageCost = round2(sewageCost + mSewage);
    hotHeatingCost = round2(hotHeatingCost + mHotHeat);

    monthlyBreakdown.push({
      period,
      label: formatPeriodLabel(period),
      zwConsumption: zwCons,
      cwConsumption: cwCons,
      coldRate: rate.coldWaterPricePerM3,
      sewageRate: rate.sewagePricePerM3,
      hotHeatingRate: rate.hotWaterHeatingPricePerM3,
      coldTotalRate: rate.coldWaterTotalPricePerM3,
      hotTotalRate: rate.hotWaterTotalPricePerM3,
      coldCost: mCold,
      coldSewageCost: mColdSewage,
      hotBaseCost: mHotBase,
      hotSewageCost: mHotSewage,
      sewageCost: mSewage,
      hotHeatingCost: mHotHeat,
      coldWaterTotalCost: mColdTotal,
      hotWaterTotalCost: mHotTotal,
      totalCost: mTotal,
    });
  }

  const coldWaterTotalCost = round2(coldCost + coldSewageCost);
  const hotWaterTotalCost = round2(hotBaseCost + hotSewageCost + hotHeatingCost);

  return {
    monthsCount: monthsWithConsumption,
    zwM3,
    cwM3,
    totalM3: round3(zwM3 + cwM3),
    coldCost,
    coldSewageCost,
    hotBaseCost,
    hotSewageCost,
    sewageCost,
    hotHeatingCost,
    coldWaterTotalCost,
    hotWaterTotalCost,
    totalCost: round2(coldWaterTotalCost + hotWaterTotalCost),
    monthlyBreakdown,
  };
}

// STRICT WHITELIST for Resident API — NEVER includes fraud, magnet, reverse, qmax, alarms, etc.
export function sanitizeMeterForResident(meter) {
  return {
    id: meter.id,
    meterNumber: meter.meterNumber,
    type: meter.type,
    latestReading: meter.latestReading,
    latestReadingAt: meter.latestReadingAt,
    voltage: meter.voltage,
    batteryLow: Boolean(meter.batteryLow),
    series: buildMonthlySeries(meter.monthlyReadings),
  };
}

export function formatMeterForAdmin(meter) {
  const series = buildMonthlySeries(meter.monthlyReadings);
  return {
    id: meter.id,
    meterNumber: meter.meterNumber,
    radioNumber: meter.radioNumber,
    type: meter.type,
    isMain: Boolean(meter.isMain),
    apartmentCode: meter.apartmentCode,
    addressLabel: meter.addressLabel,
    description: meter.description || '',
    latestReading: meter.latestReading,
    latestReadingAt: meter.latestReadingAt,
    voltage: meter.voltage,
    batteryLow: Boolean(meter.batteryLow),
    batteryWatch: Boolean(meter.batteryWatch),
    alarms: meter.alarms || null,
    qmaxLeak: meter.qmaxLeak || null,
    reverseFlag: Boolean(meter.reverseFlag),
    magnetFlag: Boolean(meter.magnetFlag),
    opticsFlag: Boolean(meter.opticsFlag),
    sealFlag: Boolean(meter.sealFlag),
    batteryFlag: Boolean(meter.batteryFlag),
    fraud: meter.fraud || null,
    otherAlarms: meter.otherAlarms || null,
    reverseM3: Number(meter.reverseM3 || 0),
    reverseMonths: meter.reverseMonths || null,
    hasReverseAlert: isSignificantReverse(meter),
    series,
    snapshots: Array.isArray(meter.snapshots) ? meter.snapshots : [],
    updatedAt: meter.updatedAt,
  };
}
