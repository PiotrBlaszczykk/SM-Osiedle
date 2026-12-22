import { escapeHtml, formatArea, formatPLN } from '../../admin/calc.js';
import {
  bindAnnualReadingsSection,
  renderAnnualReadingsSectionHtml,
} from '../annualReadingsSection.js';
import {
  bindResidentWaterSection,
  renderResidentWaterSectionHtml,
} from '../waterSection.js';
import { residentApi } from '../api.js';
import { renderAnnualSettlementDashboardHtml } from '../../shared/annualSettlementUi.js';

function computePreview(user, apartmentLabel, settings) {
  const parts = [];
  const fullName = `${user.firstName || ''} ${user.lastName || ''}`.trim();
  if (settings.showFullName && fullName) parts.push(fullName);
  if (settings.showApartmentNumber && apartmentLabel) parts.push(`ul. Osiedle ${apartmentLabel}`);
  if (settings.showPhone && user.phone) parts.push(`tel. ${user.phone}`);
  if (settings.showEmail && user.email) parts.push(user.email);
  return parts.length > 0 ? parts.join(' · ') : 'Mieszkaniec (dane ukryte)';
}

function renderPropertiesSection(apartment) {
  const garages = apartment.garages || [];
  const basement = apartment.basement || { hasBasement: false, hasElectricityMeter: false };
  const allotments = apartment.allotments || [];

  return `
    <section class="card" aria-labelledby="res-props-title">
      <div class="card__header">
        <div>
          <h2 id="res-props-title" class="card__title">Dodatkowe nieruchomości lokalu ${escapeHtml(apartment.number)}</h2>
          <p class="card__sub">Przypisane garaże, piwnica oraz ogródki działkowe (konfigurowane przez zarządcę).</p>
        </div>
      </div>

      <div class="stack-lg" style="gap:10px;">
        <!-- Garaże -->
        <div class="prop-subcard">
          <div class="prop-subcard__head">
            <h3 class="prop-subcard__title">Garaże (nr 1–72)</h3>
            <span class="prop-pill ${garages.length > 0 ? 'prop-pill--active' : ''}">${garages.length} przypisane</span>
          </div>
          ${
            garages.length > 0
              ? `<div class="prop-list">
                  ${garages
                    .map(
                      (g) => `
                    <div class="prop-item">
                      <strong style="color:#fff;">Garaż nr ${g.number}</strong>
                      <span class="prop-pill ${g.hasElectricityMeter ? 'prop-pill--active' : ''}">
                        ${g.hasElectricityMeter ? 'Z licznikiem prądu' : 'Bez licznika prądu'}
                      </span>
                    </div>`
                    )
                    .join('')}
                </div>`
              : `<p style="margin:0;font-size:0.82rem;color:var(--text-dim);">Brak przypisanych garaży do tego mieszkania.</p>`
          }
        </div>

        <!-- Piwnica -->
        <div class="prop-subcard">
          <div class="prop-subcard__head">
            <h3 class="prop-subcard__title">Piwnica / piwnice</h3>
            <span class="prop-pill ${basement.hasBasement ? 'prop-pill--active' : ''}">
              ${basement.hasBasement ? 'Przypisana' : 'Brak'}
            </span>
          </div>
          ${
            basement.hasBasement
              ? `<div class="prop-item">
                  <span style="color:#fff;">Piwnica przypisana do lokalu</span>
                  <span class="prop-pill ${basement.hasElectricityMeter ? 'prop-pill--active' : ''}">
                    ${basement.hasElectricityMeter ? 'Osobny licznik prądu' : 'Bez osobnego licznika prądu'}
                  </span>
                </div>`
              : `<p style="margin:0;font-size:0.82rem;color:var(--text-dim);">Brak przypisanej piwnicy do tego mieszkania.</p>`
          }
        </div>

        <!-- Działki / ogródki działkowe -->
        <div class="prop-subcard">
          <div class="prop-subcard__head">
            <h3 class="prop-subcard__title">Działki / ogródki działkowe</h3>
            <span class="prop-pill ${allotments.length > 0 ? 'prop-pill--active' : ''}">${allotments.length} przypisane</span>
          </div>
          ${
            allotments.length > 0
              ? `<div class="prop-list">
                  ${allotments
                    .map(
                      (a, idx) => `
                    <div class="prop-item" style="align-items:flex-start;">
                      <div class="prop-item__meta">
                        <strong style="color:#fff;">Ogródek #${idx + 1} · Działka ${escapeHtml(a.parentPlot)}</strong>
                        <span style="font-size:0.8rem;color:var(--text-muted);">
                          Woda: ${a.hasWaterConnection ? `Linia nr ${escapeHtml(a.waterLine)}` : 'Brak podłączenia do linii wody'}
                        </span>
                        <span style="font-size:0.8rem;color:var(--text-muted);">
                          Prąd: ${
                            a.hasElectricity
                              ? a.electricityMeters === 2
                                ? 'Przyłącz prądu · 2 liczniki (połączone działki)'
                                : 'Przyłącz prądu · 1 licznik'
                              : 'Brak przyłącza prądu'
                          }
                        </span>
                      </div>
                    </div>`
                    )
                    .join('')}
                </div>`
              : `<p style="margin:0;font-size:0.82rem;color:var(--text-dim);">Brak przypisanych ogródków działkowych do tego mieszkania.</p>`
          }
        </div>
      </div>
    </section>
  `;
}

export function renderResidentPanel(
  container,
  {
    data,
    selectedApartmentId,
    selectedFeeYear,
    annualData,
    annualDrafts = {},
    waterData = null,
    annualSettlementsData = null,
    selectedSettlementYearByApt = {},
    annualModalRoot,
    onSelectApartment,
    onSelectYear,
    onSelectSettlementYear,
    onProfileUpdated,
    onAnnualSubmitted,
    showToast,
  }
) {
  const { user, totalMonthlyFees } = data;
  const apartments = data.apartments || (data.apartment ? [data.apartment] : []);
  const apartment = apartments.find((a) => a.id === selectedApartmentId) || apartments[0];
  const recurringFeesByYear = apartment.recurringFeesByYear || data.recurringFeesByYear || [];
  const activeFees =
    recurringFeesByYear.find((r) => r.year === selectedFeeYear) || recurringFeesByYear[0] || null;

  const isEvenLeft = apartment.side === 'lewa';
  const sideBadge = isEvenLeft
    ? 'Lewa strona od klatki · mieszkanie parzyste (większe)'
    : 'Prawa strona od klatki · mieszkanie nieparzyste (mniejsze)';

  const floorBase = apartment.floor * 2;
  const rightUnitNum = floorBase + 1;
  const leftUnitNum = floorBase + 2;

  const ds = user.displaySettings || {
    showFullName: true,
    showApartmentNumber: true,
    showPhone: false,
    showEmail: false,
  };
  const aptLabelForPreview =
    user.apartmentNumbers?.length > 0 ? user.apartmentNumbers.join(', ') : apartment.number;

  const aptDraft = annualDrafts[apartment.number] || { values: {}, checked: false };

  const allSettlementRecords = Array.isArray(annualSettlementsData?.records)
    ? annualSettlementsData.records
    : [];
  const aptSettlementRecords = allSettlementRecords
    .filter((r) => r.apartmentCode === apartment.number)
    .sort((a, b) => Number(b.year) - Number(a.year));
  const aptSettlementYears = [...new Set(aptSettlementRecords.map((r) => Number(r.year)).filter(Number.isFinite))].sort(
    (a, b) => b - a
  );
  const chosenSettlementYear = selectedSettlementYearByApt[apartment.number] || aptSettlementYears[0] || null;
  const activeSettlementRecord =
    aptSettlementRecords.find((r) => Number(r.year) === Number(chosenSettlementYear)) ||
    aptSettlementRecords[0] ||
    null;

  const annualSettlementSectionHtml = `
    <section class="card as-resident-section" id="res-annual-settlement-section" aria-labelledby="res-annual-settlement-title" style="margin-bottom:22px;">
      <div class="card__header" style="margin-bottom:4px;">
        <div>
          <h2 id="res-annual-settlement-title" class="card__title">Roczne rozliczenie lokalu ${escapeHtml(apartment.number)}</h2>
          <p class="card__sub">Pełne, szyfrowane zestawienie roczne czynszu, wody, ścieków, pozostałych opłat oraz salda końcowego wraz z pobraniem oryginalnego PDF.</p>
        </div>
        ${
          aptSettlementYears.length > 0
            ? `<span class="as-security-badge" title="Dokumenty przechowywane w postaci zaszyfrowanej AES-256-GCM">
                <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true">
                  <path d="M10 2.5 4.2 5v4.6c0 3.7 2.5 6.9 5.8 7.9 3.3-1 5.8-4.2 5.8-7.9V5L10 2.5Z" stroke-linejoin="round"/>
                  <path d="m7.6 10.1 1.7 1.7 3.3-3.5" stroke-linecap="round" stroke-linejoin="round"/>
                </svg>
                <span>Dostępne lata: ${aptSettlementYears.length}</span>
              </span>`
            : ''
        }
      </div>
      ${
        activeSettlementRecord
          ? renderAnnualSettlementDashboardHtml({
              record: activeSettlementRecord,
              availableYears: aptSettlementYears,
              mode: 'resident',
              showDelete: false,
            })
          : `<div class="as-empty-card">
              <strong>Brak wgranego rozliczenia rocznego PDF dla tego lokalu.</strong>
              <span>Gdy zarządca wgra roczne rozliczenie lokalu ${escapeHtml(apartment.number)}, pojawi się ono automatycznie w tym miejscu wraz z możliwością pobrania pliku PDF.</span>
            </div>`
      }
    </section>
  `;

  container.innerHTML = `
    <div class="page-head">
      <div>
        <p class="page-head__eyebrow">Konto mieszkańca · ${
          apartments.length > 1
            ? `Przypisane lokale (${apartments.length}): ${escapeHtml(apartments.map((a) => a.number).join(', '))}`
            : escapeHtml(apartment.address)
        }</p>
        <h1 class="page-head__title"><span class="silver-text">Witaj, ${escapeHtml(user.firstName || user.fullName)}</span></h1>
        <p class="page-head__sub">Twój profil lokali i dodatkowych nieruchomości w SM „OSIEDLE” Lasowice Wielkie, roczne podawanie stanów liczników oraz stałe opłaty miesięczne.</p>
      </div>
    </div>

    ${
      apartments.length > 1
        ? `<div class="apt-switcher" role="tablist" aria-label="Wybierz swoje mieszkanie">
            ${apartments
              .map(
                (apt) => `
              <button
                type="button"
                role="tab"
                aria-selected="${apt.id === apartment.id}"
                class="apt-switcher__btn ${apt.id === apartment.id ? 'is-active' : ''}"
                data-res-apt-switch="${escapeHtml(apt.id)}"
              >
                <span>Lokal ${escapeHtml(apt.number)}</span>
                <span style="font-size:0.76rem;color:var(--text-dim);">Blok ${escapeHtml(apt.block)}</span>
              </button>`
              )
              .join('')}
            ${
              totalMonthlyFees
                ? `<div class="prop-pill prop-pill--active" style="margin-left:auto;padding:6px 12px;font-size:0.8rem;">
                    Łącznie dla ${apartments.length} lokali (${totalMonthlyFees.year || '—'}): <strong class="num" style="margin-left:4px;">${formatPLN(totalMonthlyFees.total)} / mies.</strong>
                  </div>`
                : ''
            }
          </div>`
        : ''
    }

    <!-- KPI podsumowujące -->
    <section class="kpi-grid" aria-label="Najważniejsze informacje" style="margin-bottom:22px;">
      <div class="kpi-card">
        <span class="kpi-card__label">${apartments.length > 1 ? 'Wybrany lokal' : 'Twój lokal'}</span>
        <span class="kpi-card__value">${escapeHtml(apartment.number)}</span>
        <span class="kpi-card__hint">Blok ${escapeHtml(apartment.block)} · Klatka ${apartment.staircase} · ${escapeHtml(apartment.floorLabel)}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-card__label">Położenie i metraż</span>
        <span class="kpi-card__value num">${formatArea(apartment.area)}</span>
        <span class="kpi-card__hint">${isEvenLeft ? 'Lewa strona (parzyste · większe)' : 'Prawa strona (nieparzyste · mniejsze)'}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-card__label">Powtarzające się opłaty (${activeFees ? activeFees.year : '—'})</span>
        <span class="kpi-card__value num">${activeFees ? formatPLN(activeFees.monthly.total) : '—'}</span>
        <span class="kpi-card__hint">Stała suma miesięczna dla lokalu ${escapeHtml(apartment.number)}</span>
      </div>
    </section>

    <!-- Sekcja Rozliczenia rocznego — stany liczników -->
    ${renderAnnualReadingsSectionHtml({
      annualData,
      apartment,
      draftValues: aptDraft.values,
      confirmChecked: aptDraft.checked,
    })}

    <!-- Sekcja Roczne rozliczenie lokalu (PDF szyfrowane) -->
    ${annualSettlementSectionHtml}

    <!-- Sekcja Woda i historia zużycia -->
    ${renderResidentWaterSectionHtml({ waterData, apartment })}

    <div class="split-2" style="align-items:start;">
      <!-- LEWA KOLUMNA: Profil mieszkania + Dodatkowe nieruchomości + Powtarzające się opłaty -->
      <div class="stack-lg">
        <section class="card" aria-labelledby="res-apt-title">
          <div class="card__header">
            <div>
              <h2 id="res-apt-title" class="card__title">Profil mieszkania ${escapeHtml(apartment.number)}</h2>
              <p class="card__sub">${escapeHtml(sideBadge)}</p>
            </div>
            <span class="badge badge--positive">Zweryfikowane konto</span>
          </div>

          <div class="apt-owner-card">
            <div class="apt-owner-row"><span>Adres lokalu</span><strong>${escapeHtml(apartment.address)}</strong></div>
            <div class="apt-owner-row"><span>Blok i klatka</span><strong>Blok ${escapeHtml(apartment.block)} · Klatka nr ${apartment.staircase}</strong></div>
            <div class="apt-owner-row"><span>Kondygnacja</span><strong>${escapeHtml(apartment.floorLabel)}</strong></div>
            <div class="apt-owner-row"><span>Strona od klatki</span><strong>${isEvenLeft ? 'Lewa (lokale parzyste)' : 'Prawa (lokale nieparzyste)'}</strong></div>
            <div class="apt-owner-row"><span>Powierzchnia lokalu</span><strong class="num">${formatArea(apartment.area)}</strong></div>
          </div>

          <!-- Czytelny schemat piętra w klatce -->
          <div class="staircase-diagram" aria-label="Schemat piętra w klatce schodowej">
            <div class="staircase-diagram__side ${isEvenLeft ? 'is-mine' : ''}">
              <span class="apt-info-box__label">Lewa strona od klatki</span>
              <strong style="color:#fff;">Lokal ${apartment.staircase}/${leftUnitNum} (parzyste)</strong>
              <span style="font-size:0.8rem;color:var(--text-muted);">Mieszkanie większe · 78,5 m²</span>
              ${isEvenLeft ? `<span class="badge badge--positive" style="margin-top:4px;align-self:flex-start;">Twoje mieszkanie</span>` : ''}
            </div>
            <div class="staircase-diagram__hall">
              <span>Klatka ${apartment.staircase}</span>
              <span style="color:var(--text-muted);">${escapeHtml(apartment.floorLabel)}</span>
            </div>
            <div class="staircase-diagram__side ${!isEvenLeft ? 'is-mine' : ''}">
              <span class="apt-info-box__label">Prawa strona od klatki</span>
              <strong style="color:#fff;">Lokal ${apartment.staircase}/${rightUnitNum} (nieparzyste)</strong>
              <span style="font-size:0.8rem;color:var(--text-muted);">Mieszkanie mniejsze · 64,7 m²</span>
              ${!isEvenLeft ? `<span class="badge badge--positive" style="margin-top:4px;align-self:flex-start;">Twoje mieszkanie</span>` : ''}
            </div>
          </div>
        </section>

        ${renderPropertiesSection(apartment)}

        <!-- Stałe / powtarzające się opłaty -->
        <section class="card" aria-labelledby="res-fees-title">
          <div class="card__header">
            <div>
              <h2 id="res-fees-title" class="card__title">Powtarzające się opłaty miesięczne</h2>
              <p class="card__sub">Wyłącznie stałe opłaty miesięczne wynikające z metrażu (${formatArea(apartment.area)}) i aktualnych stawek spółdzielni.</p>
            </div>
            ${
              recurringFeesByYear.length > 1
                ? `<select id="res-fee-year" class="select" style="width:auto;min-width:110px;" aria-label="Wybierz rok stawek">
                    ${recurringFeesByYear
                      .map(
                        (r) =>
                          `<option value="${r.year}" ${activeFees && r.year === activeFees.year ? 'selected' : ''}>Rok ${r.year}</option>`
                      )
                      .join('')}
                  </select>`
                : ''
            }
          </div>

          ${
            !activeFees
              ? `<div class="empty-state">Brak skonfigurowanych stawek opłat.</div>`
              : `<div class="table-wrap">
                  <table class="data-table">
                    <thead>
                      <tr>
                        <th>Składnik opłaty stałej</th>
                        <th>Podstawa naliczenia</th>
                        <th class="col-num">Kwota miesięczna</th>
                      </tr>
                    </thead>
                    <tbody>
                      <tr>
                        <td><strong style="color:#fff;">Opłata eksploatacyjna</strong></td>
                        <td class="num" style="color:var(--text-muted);">${formatArea(activeFees.area)} × ${activeFees.rates.exploitationFeePerSqm.toFixed(2).replace('.', ',')} zł/m²</td>
                        <td class="col-num num" style="font-weight:600;">${formatPLN(activeFees.monthly.exploitation)}</td>
                      </tr>
                      <tr>
                        <td><strong style="color:#fff;">Fundusz remontowy</strong></td>
                        <td class="num" style="color:var(--text-muted);">Stała stawka na lokal</td>
                        <td class="col-num num" style="font-weight:600;">${formatPLN(activeFees.monthly.renovation)}</td>
                      </tr>
                      <tr>
                        <td><strong style="color:#fff;">Zaliczka na centralne ogrzewanie (c.o.)</strong></td>
                        <td class="num" style="color:var(--text-muted);">${formatArea(activeFees.area)} × ${activeFees.rates.heatingRatePerSqm.toFixed(2).replace('.', ',')} zł/m²</td>
                        <td class="col-num num" style="font-weight:600;">${formatPLN(activeFees.monthly.heatingAdvance)}</td>
                      </tr>
                    </tbody>
                    <tfoot>
                      <tr>
                        <td colspan="2" style="font-weight:600;color:#fff;">Łącznie powtarzające się opłaty miesięczne</td>
                        <td class="col-num num" style="font-weight:700;color:#fff;font-size:1.08rem;">${formatPLN(activeFees.monthly.total)}</td>
                      </tr>
                    </tfoot>
                  </table>
                </div>
                ${
                  activeFees.notes
                    ? `<p style="margin:12px 0 0;font-size:0.82rem;color:var(--text-dim);">${escapeHtml(activeFees.notes)}</p>`
                    : ''
                }`
          }
        </section>
      </div>

      <!-- PRAWA KOLUMNA: Dane osobowe i widoczność przy zgłoszeniach -->
      <section class="card" aria-labelledby="res-profile-title">
        <div class="card__header">
          <div>
            <h2 id="res-profile-title" class="card__title">Twoje dane i widoczność</h2>
            <p class="card__sub">Zaktualizuj dane kontaktowe oraz zdecyduj, co będzie pokazywane przy Twoich zgłoszeniach.</p>
          </div>
        </div>

        <div id="res-profile-error" class="alert alert--error" role="alert" style="margin-bottom:12px;" hidden></div>

        <form id="res-profile-form" class="stack-lg" style="gap:14px;">
          <div class="apt-info-grid" style="margin-bottom:0;">
            <div class="field">
              <label for="prof-first">Imię</label>
              <input id="prof-first" name="firstName" type="text" class="input" value="${escapeHtml(user.firstName)}" required />
            </div>
            <div class="field">
              <label for="prof-last">Nazwisko</label>
              <input id="prof-last" name="lastName" type="text" class="input" value="${escapeHtml(user.lastName)}" required />
            </div>
          </div>

          <div class="field">
            <label for="prof-email">Adres e-mail (zweryfikowany)</label>
            <input id="prof-email" type="email" class="input" value="${escapeHtml(user.email || '')}" readonly style="opacity:0.75;" />
          </div>

          <div class="field">
            <label for="prof-phone">Numer telefonu</label>
            <input id="prof-phone" name="phone" type="tel" class="input" value="${escapeHtml(user.phone || '')}" required />
          </div>

          <div class="field">
            <label>Co ma się wyświetlać np. przy zgłoszeniach?</label>
            <div class="visibility-options">
              <label class="visibility-option">
                <input type="checkbox" name="showFullName" ${ds.showFullName ? 'checked' : ''} />
                <span><strong>Imię i nazwisko</strong></span>
              </label>
              <label class="visibility-option">
                <input type="checkbox" name="showApartmentNumber" ${ds.showApartmentNumber ? 'checked' : ''} />
                <span><strong>Numer mieszkania</strong></span>
              </label>
              <label class="visibility-option">
                <input type="checkbox" name="showPhone" ${ds.showPhone ? 'checked' : ''} />
                <span><strong>Numer telefonu</strong></span>
              </label>
              <label class="visibility-option">
                <input type="checkbox" name="showEmail" ${ds.showEmail ? 'checked' : ''} />
                <span><strong>Adres e-mail</strong></span>
              </label>
            </div>
            <div class="apt-preview-box">
              <span class="apt-info-box__label">Tak wyświetli się Twój podpis przy zgłoszeniu</span>
              <p id="prof-display-preview" style="margin:4px 0 0;color:#fff;font-size:0.86rem;">${escapeHtml(user.ticketDisplayPreview || '')}</p>
            </div>
          </div>

          <button type="submit" id="prof-save-btn" class="btn btn--silver">
            Zapisz dane i ustawienia widoczności
          </button>
        </form>
      </section>
    </div>
  `;

  bindAnnualReadingsSection(container, {
    annualData,
    apartment,
    draftStore: annualDrafts,
    modalRoot: annualModalRoot,
    onSubmitted: onAnnualSubmitted,
    showToast,
  });

  bindResidentWaterSection(container, { waterData, apartment });

  container.querySelectorAll('[data-res-apt-switch]').forEach((btn) => {
    btn.addEventListener('click', () => {
      onSelectApartment?.(btn.dataset.resAptSwitch);
    });
  });

  container.querySelector('#res-fee-year')?.addEventListener('change', (e) => {
    onSelectYear(Number.parseInt(e.target.value, 10));
  });

  container.querySelectorAll('#res-annual-settlement-section [data-as-select-year]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const y = Number.parseInt(btn.dataset.asSelectYear, 10);
      if (Number.isInteger(y)) {
        onSelectSettlementYear?.(apartment.number, y);
      }
    });
  });

  container.querySelector('#res-annual-settlement-section [data-as-year-select]')?.addEventListener('change', (e) => {
    const y = Number.parseInt(e.target.value, 10);
    if (Number.isInteger(y)) {
      onSelectSettlementYear?.(apartment.number, y);
    }
  });

  const form = container.querySelector('#res-profile-form');
  if (form) {
    const updatePreview = () => {
      const fd = new FormData(form);
      const preview = computePreview(
        {
          firstName: String(fd.get('firstName') || '').trim(),
          lastName: String(fd.get('lastName') || '').trim(),
          phone: String(fd.get('phone') || '').trim(),
          email: user.email,
        },
        aptLabelForPreview,
        {
          showFullName: fd.get('showFullName') === 'on',
          showApartmentNumber: fd.get('showApartmentNumber') === 'on',
          showPhone: fd.get('showPhone') === 'on',
          showEmail: fd.get('showEmail') === 'on',
        }
      );
      const el = container.querySelector('#prof-display-preview');
      if (el) el.textContent = preview;
    };
    form.addEventListener('input', updatePreview);
    form.addEventListener('change', updatePreview);

    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = container.querySelector('#res-profile-error');
      if (errBox) errBox.hidden = true;
      const fd = new FormData(form);
      const btn = container.querySelector('#prof-save-btn');
      btn.disabled = true;
      try {
        const res = await residentApi.updateResidentProfile({
          firstName: String(fd.get('firstName') || '').trim(),
          lastName: String(fd.get('lastName') || '').trim(),
          phone: String(fd.get('phone') || '').trim(),
          displaySettings: {
            showFullName: fd.get('showFullName') === 'on',
            showApartmentNumber: fd.get('showApartmentNumber') === 'on',
            showPhone: fd.get('showPhone') === 'on',
            showEmail: fd.get('showEmail') === 'on',
          },
        });
        showToast({
          title: 'Zapisano ustawienia profilu',
          message: `Podpis przy zgłoszeniach: ${res.user.ticketDisplayPreview}`,
          variant: 'positive',
        });
        await onProfileUpdated();
      } catch (err) {
        if (errBox) {
          errBox.textContent = err.message;
          errBox.hidden = false;
        }
      } finally {
        btn.disabled = false;
      }
    });
  }
}
