import { api } from '../api.js';
import { escapeHtml, formatArea, formatDateTime, formatPLN } from '../calc.js';

const STATUS_META = {
  claimed: { label: 'Konto aktywne', cls: 'badge--positive' },
  invited: { label: 'Wysłano kod', cls: 'badge--info' },
  unassigned: { label: 'Brak mieszkańca', cls: '' },
};

function sideLabel(apt) {
  return apt.side === 'lewa'
    ? 'Lewa (parzyste · większe)'
    : 'Prawa (nieparzyste · mniejsze)';
}

function renderPropertyPills(apt) {
  const pills = [];
  if (apt.garages?.length > 0) {
    const nums = apt.garages.map((g) => `${g.number}${g.hasElectricityMeter ? '⚡' : ''}`).join(', ');
    pills.push(`<span class="prop-pill prop-pill--active">Garaż: ${escapeHtml(nums)}</span>`);
  }
  if (apt.basement?.hasBasement) {
    pills.push(
      `<span class="prop-pill prop-pill--active">Piwnica${apt.basement.hasElectricityMeter ? ' ⚡' : ''}</span>`
    );
  }
  if (apt.allotments?.length > 0) {
    if (apt.allotments.length === 1) {
      const a = apt.allotments[0];
      const extras = [
        a.hasWaterConnection ? `W${a.waterLine}` : '',
        a.hasElectricity ? `${a.electricityMeters}⚡` : '',
      ]
        .filter(Boolean)
        .join(' ');
      pills.push(
        `<span class="prop-pill prop-pill--active">Działka ${escapeHtml(a.parentPlot)}${extras ? ` · ${escapeHtml(extras)}` : ''}</span>`
      );
    } else {
      pills.push(`<span class="prop-pill prop-pill--active">Działki (${apt.allotments.length})</span>`);
    }
  }
  if (pills.length === 0) {
    return `<span style="font-size:0.76rem;color:var(--text-dim);">Brak dodatkowych</span>`;
  }
  return `<div class="prop-pills">${pills.join('')}</div>`;
}

function buildSearchHaystack(apt) {
  const garageStr = (apt.garages || []).map((g) => `garaz garaż ${g.number}`).join(' ');
  const basementStr = apt.basement?.hasBasement ? 'piwnica' : '';
  const allotStr = (apt.allotments || [])
    .map((a) => `dzialka działka ${a.parentPlot} ${a.waterLine ? `linia ${a.waterLine}` : ''}`)
    .join(' ');

  return [
    apt.number,
    apt.address,
    `blok ${apt.block}`,
    apt.owner?.fullName,
    apt.owner?.email,
    apt.owner?.phone,
    apt.activeInvitation?.email,
    garageStr,
    basementStr,
    allotStr,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

function filterApartments(apartments, f) {
  const searchQ = f.search.trim().toLowerCase();
  return apartments.filter((apt) => {
    if (f.block !== 'all' && apt.block !== f.block) return false;
    if (f.staircase !== 'all' && String(apt.staircase) !== String(f.staircase)) return false;
    if (f.status === 'requests') {
      if (!apt.pendingRequests || apt.pendingRequests.length === 0) return false;
    } else if (f.status !== 'all' && apt.status !== f.status) {
      return false;
    }
    if (searchQ && !buildSearchHaystack(apt).includes(searchQ)) {
      return false;
    }
    return true;
  });
}

function renderTableHtml(list, selectedApt) {
  if (list.length === 0) {
    return '<div class="empty-state">Brak mieszkań pasujących do wybranych filtrów.</div>';
  }
  return `<div class="table-wrap" style="max-height:700px;overflow:auto;">
    <table class="data-table">
      <thead>
        <tr>
          <th>Lokal</th>
          <th>Układ i metraż</th>
          <th>Dodatkowe nieruchomości</th>
          <th>Status / Właściciel</th>
          <th class="col-num">Opłata mies.</th>
        </tr>
      </thead>
      <tbody>
        ${list
          .map((apt) => {
            const meta = STATUS_META[apt.status] || { label: apt.status, cls: '' };
            const isSelected = selectedApt && apt.id === selectedApt.id;
            const reqBadge =
              apt.pendingRequests?.length > 0
                ? ` <span class="badge badge--warn">${apt.pendingRequests.length} prośba</span>`
                : '';

            let personCell = '<div style="font-size:0.78rem;color:var(--text-dim);margin-top:4px;">Profil pusty</div>';
            if (apt.owner) {
              const multiBadge =
                apt.owner.apartmentNumbers?.length > 1
                  ? ` <span class="prop-pill">${apt.owner.apartmentNumbers.length} lokale</span>`
                  : '';
              personCell = `<div style="margin-top:4px;"><strong style="color:#fff;font-size:0.84rem;">${escapeHtml(apt.owner.fullName)}</strong>${multiBadge}</div><div style="font-size:0.76rem;color:var(--text-muted);">${escapeHtml(apt.owner.email)}</div>`;
            } else if (apt.activeInvitation) {
              personCell = `<div style="font-size:0.78rem;color:var(--info);margin-top:4px;">Zaproszono: ${escapeHtml(apt.activeInvitation.email)}</div>`;
            }

            return `
            <tr class="${isSelected ? 'is-row-selected' : ''}" data-select-apt="${escapeHtml(apt.id)}" style="cursor:pointer;">
              <td>
                <strong style="color:#fff;">${escapeHtml(apt.number)}</strong>
                <div style="font-size:0.76rem;color:var(--text-dim);">Blok ${escapeHtml(apt.block)} · ${escapeHtml(apt.floorLabel)}</div>
              </td>
              <td>
                <div style="font-size:0.82rem;">${escapeHtml(sideLabel(apt))}</div>
                <div class="num" style="font-size:0.78rem;color:var(--text-muted);">${formatArea(apt.area)}</div>
              </td>
              <td>${renderPropertyPills(apt)}</td>
              <td>
                <span class="badge ${meta.cls}">${meta.label}</span>${reqBadge}
                ${personCell}
              </td>
              <td class="col-num num" style="font-weight:600;color:#fff;">
                ${apt.recurringFees ? formatPLN(apt.recurringFees.monthly.total) : '—'}
              </td>
            </tr>`;
          })
          .join('')}
      </tbody>
    </table>
  </div>`;
}

export function renderApartments(container, ctx) {
  const { state, showToast, refreshData, devOutbox, renderView } = ctx;
  const apartments = state.apartments || [];
  const residentAccounts = state.residentAccounts || [];
  const assignedGarages = state.assignedGarages || {};
  const counts = state.apartmentsCounts || {
    total: apartments.length,
    claimed: apartments.filter((a) => a.status === 'claimed').length,
    invited: apartments.filter((a) => a.status === 'invited').length,
    unassigned: apartments.filter((a) => a.status === 'unassigned').length,
    pendingRequests: apartments.reduce((acc, a) => acc + (a.pendingRequests?.length || 0), 0),
    garagesAssigned: apartments.reduce((acc, a) => acc + (a.garages?.length || 0), 0),
    basementsCount: apartments.filter((a) => a.basement?.hasBasement).length,
    allotmentsCount: apartments.reduce((acc, a) => acc + (a.allotments?.length || 0), 0),
  };

  if (!state.aptFilter) {
    state.aptFilter = {
      search: '',
      block: 'all',
      staircase: 'all',
      status: 'all',
    };
  }
  const f = state.aptFilter;

  const selectedId = state.selectedApartmentId || apartments[0]?.id || null;
  const selectedApt = apartments.find((a) => a.id === selectedId) || null;
  if (
    state.editingAllotmentId &&
    (!selectedApt || !selectedApt.allotments?.some((a) => a.id === state.editingAllotmentId))
  ) {
    state.editingAllotmentId = null;
  }

  const allPendingRequests = apartments.flatMap((a) =>
    (a.pendingRequests || []).map((r) => ({ ...r, apartment: a }))
  );

  const filtered = filterApartments(apartments, f);

  container.innerHTML = `
    <div class="page-head">
      <div>
        <p class="page-head__eyebrow">Ewidencja lokali · 12 klatek × 6 mieszkań</p>
        <h1 class="page-head__title"><span class="silver-text">Profile 72 mieszkań i nieruchomości</span></h1>
        <p class="page-head__sub">Zarządzaj profilami mieszkań, przypisuj garaże (1–72), piwnice oraz ogródki działkowe (71/21, 71/22) nawet przed przypisaniem konta właściciela. Jedno konto mieszkańca może obejmować wiele mieszkań.</p>
      </div>
    </div>

    <section class="kpi-grid" aria-label="Podsumowanie lokali" style="margin-bottom:20px;">
      <div class="kpi-card">
        <span class="kpi-card__label">Wszystkie lokale</span>
        <span class="kpi-card__value">${counts.total}</span>
        <span class="kpi-card__hint">4 bloki (A–D) · 12 klatek · 6 lokali/klatka</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-card__label">Aktywne / Oczekujące</span>
        <span class="kpi-card__value">${counts.claimed} <span style="font-size:0.95rem;color:var(--text-muted);">/ ${counts.invited}</span></span>
        <span class="kpi-card__hint">Przypisane konta / wysłane kody · prośby: ${counts.pendingRequests}</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-card__label">Garaże (1–72)</span>
        <span class="kpi-card__value">${counts.garagesAssigned ?? 0} <span style="font-size:0.95rem;color:var(--text-muted);">/ 72</span></span>
        <span class="kpi-card__hint">Przypisane jednostki garażowe</span>
      </div>
      <div class="kpi-card">
        <span class="kpi-card__label">Piwnice / Działki</span>
        <span class="kpi-card__value">${counts.basementsCount ?? 0} <span style="font-size:0.95rem;color:var(--text-muted);">/ ${counts.allotmentsCount ?? 0}</span></span>
        <span class="kpi-card__hint">Lokale z piwnicą / ogródki działkowe</span>
      </div>
    </section>

    ${
      allPendingRequests.length > 0
        ? `<section class="card" style="margin-bottom:20px;border-color:var(--warn-border);" aria-labelledby="apt-requests-title">
            <div class="card__header">
              <div>
                <h2 id="apt-requests-title" class="card__title">Oczekujące prośby mieszkańców o kod rejestracyjny (${allPendingRequests.length})</h2>
                <p class="card__sub">Sprawdź dane zgłaszającego i wyślij kod aktywacyjny jednym kliknięciem lub odrzuć prośbę.</p>
              </div>
            </div>
            <div class="table-wrap">
              <table class="data-table">
                <thead>
                  <tr>
                    <th>Lokal</th>
                    <th>Wnioskodawca</th>
                    <th>Kontakt</th>
                    <th>Złożono</th>
                    <th class="col-num">Decyzja</th>
                  </tr>
                </thead>
                <tbody>
                  ${allPendingRequests
                    .map(
                      (r) => `
                    <tr>
                      <td>
                        <button type="button" class="text-link" data-select-apt="${escapeHtml(r.apartmentId)}">
                          <strong>${escapeHtml(r.apartment.address)}</strong>
                        </button>
                        <div style="font-size:0.76rem;color:var(--text-dim);">Blok ${escapeHtml(r.apartment.block)} · ${escapeHtml(r.apartment.floorLabel)}</div>
                      </td>
                      <td><strong style="color:#fff;">${escapeHtml(r.fullName)}</strong></td>
                      <td>
                        <div style="font-size:0.84rem;">${escapeHtml(r.email)}</div>
                        <div style="font-size:0.78rem;color:var(--text-dim);">tel. ${escapeHtml(r.phone)}</div>
                      </td>
                      <td style="font-size:0.8rem;color:var(--text-dim);">${formatDateTime(r.createdAt)}</td>
                      <td class="col-num">
                        <div class="action-group" style="justify-content:flex-end;">
                          <button
                            type="button"
                            class="btn btn--silver btn--xs"
                            data-approve-req-apt="${escapeHtml(r.apartmentId)}"
                            data-approve-req-id="${escapeHtml(r.id)}"
                            data-approve-req-email="${escapeHtml(r.email)}"
                          >
                            Wyślij kod
                          </button>
                          <button
                            type="button"
                            class="btn btn--danger btn--xs"
                            data-reject-req-apt="${escapeHtml(r.apartmentId)}"
                            data-reject-req-id="${escapeHtml(r.id)}"
                          >
                            Odrzuć
                          </button>
                        </div>
                      </td>
                    </tr>`
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
          </section>`
        : ''
    }

    <div class="apt-workspace">
      <!-- Lewa kolumna: Filtry i lista 72 mieszkań -->
      <section class="card" aria-labelledby="apt-list-title">
        <div class="card__header">
          <div>
            <h2 id="apt-list-title" class="card__title">Lista lokali (<span id="apt-filtered-count">${filtered.length}</span> z ${apartments.length})</h2>
            <p class="card__sub">Parzyste po lewej od klatki (większe 78,5 m²), nieparzyste po prawej (mniejsze 64,7 m²).</p>
          </div>
        </div>

        <div class="apt-filters">
          <div class="field">
            <label for="apt-search">Szukaj lokalu, osoby, garażu lub działki</label>
            <input id="apt-search" type="search" class="input" placeholder="np. 11/2, Kowalski, garaż 5, 71/22…" value="${escapeHtml(f.search)}" />
          </div>
          <div class="field">
            <label for="apt-block">Blok</label>
            <select id="apt-block" class="select">
              <option value="all" ${f.block === 'all' ? 'selected' : ''}>Wszystkie (A–D)</option>
              <option value="A" ${f.block === 'A' ? 'selected' : ''}>Blok A (kl. 1–3)</option>
              <option value="B" ${f.block === 'B' ? 'selected' : ''}>Blok B (kl. 4–6)</option>
              <option value="C" ${f.block === 'C' ? 'selected' : ''}>Blok C (kl. 7–9)</option>
              <option value="D" ${f.block === 'D' ? 'selected' : ''}>Blok D (kl. 10–12)</option>
            </select>
          </div>
          <div class="field">
            <label for="apt-staircase">Klatka</label>
            <select id="apt-staircase" class="select">
              <option value="all" ${f.staircase === 'all' ? 'selected' : ''}>Wszystkie (1–12)</option>
              ${Array.from({ length: 12 }, (_, i) => i + 1)
                .map(
                  (k) =>
                    `<option value="${k}" ${String(f.staircase) === String(k) ? 'selected' : ''}>Klatka ${k}</option>`
                )
                .join('')}
            </select>
          </div>
          <div class="field">
            <label for="apt-status">Status</label>
            <select id="apt-status" class="select">
              <option value="all" ${f.status === 'all' ? 'selected' : ''}>Wszystkie</option>
              <option value="unassigned" ${f.status === 'unassigned' ? 'selected' : ''}>Brak mieszkańca</option>
              <option value="invited" ${f.status === 'invited' ? 'selected' : ''}>Wysłano kod</option>
              <option value="claimed" ${f.status === 'claimed' ? 'selected' : ''}>Konto aktywne</option>
              <option value="requests" ${f.status === 'requests' ? 'selected' : ''}>Z prośbą o kod</option>
            </select>
          </div>
        </div>

        <div id="apt-list-container">${renderTableHtml(filtered, selectedApt)}</div>
      </section>

      <!-- Prawa kolumna: Szczegóły wybranego profilu mieszkania -->
      <aside class="card apt-detail-card" aria-labelledby="apt-detail-title">
        ${
          !selectedApt
            ? `<div class="empty-state">Wybierz mieszkanie z listy, aby zobaczyć jego pełny profil i nieruchomości.</div>`
            : renderDetailHtml(selectedApt, {
                apartments,
                residentAccounts,
                assignedGarages,
                editingAllotmentId: state.editingAllotmentId,
                devOutbox,
              })
        }
      </aside>
    </div>
  `;

  function bindRowClicks(root) {
    root.querySelectorAll('[data-select-apt]').forEach((el) => {
      el.addEventListener('click', () => {
        state.selectedApartmentId = el.dataset.selectApt;
        state.editingAllotmentId = null;
        renderView();
      });
    });
  }

  // Filters binding (in-place list update for search so input never loses focus)
  const searchInput = container.querySelector('#apt-search');
  searchInput?.addEventListener('input', (e) => {
    state.aptFilter.search = e.target.value;
    const matches = filterApartments(apartments, state.aptFilter);
    const countEl = container.querySelector('#apt-filtered-count');
    if (countEl) countEl.textContent = String(matches.length);
    const listBox = container.querySelector('#apt-list-container');
    if (listBox) {
      listBox.innerHTML = renderTableHtml(matches, selectedApt);
      bindRowClicks(listBox);
    }
  });

  container.querySelector('#apt-block')?.addEventListener('change', (e) => {
    state.aptFilter.block = e.target.value;
    renderView();
  });
  container.querySelector('#apt-staircase')?.addEventListener('change', (e) => {
    state.aptFilter.staircase = e.target.value;
    renderView();
  });
  container.querySelector('#apt-status')?.addEventListener('change', (e) => {
    state.aptFilter.status = e.target.value;
    renderView();
  });

  bindRowClicks(container);

  // Approve / reject pending access request
  container.querySelectorAll('[data-approve-req-apt]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const aptId = btn.dataset.approveReqApt;
      const requestId = btn.dataset.approveReqId;
      const email = btn.dataset.approveReqEmail;
      btn.disabled = true;
      try {
        await api.inviteApartment(aptId, { email, requestId });
        state.selectedApartmentId = aptId;
        showToast({
          title: 'Kod rejestracyjny wysłany',
          message: `Wysłano jednorazowy kod na adres ${email}.`,
          variant: 'positive',
        });
        devOutbox?.refresh();
        await refreshData({ apartments: true, notifications: true });
      } catch (err) {
        showToast({ title: 'Błąd wysyłki kodu', message: err.message, variant: 'negative' });
        btn.disabled = false;
      }
    });
  });

  container.querySelectorAll('[data-reject-req-apt]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const aptId = btn.dataset.rejectReqApt;
      const requestId = btn.dataset.rejectReqId;
      btn.disabled = true;
      try {
        await api.rejectApartmentRequest(aptId, requestId, 'Odrzucono przez zarządcę');
        showToast({ title: 'Prośba odrzucona', variant: 'info' });
        await refreshData({ apartments: true });
      } catch (err) {
        showToast({ title: 'Błąd', message: err.message, variant: 'negative' });
        btn.disabled = false;
      }
    });
  });

  if (!selectedApt) return;

  container.querySelector('[data-open-apt-settlement]')?.addEventListener('click', (e) => {
    const code = e.currentTarget.dataset.openAptSettlement;
    if (!code) return;
    state.settlementsSubTab = 'pdf';
    if (!state.annualSettlementsUi) state.annualSettlementsUi = {};
    state.annualSettlementsUi.selectedApt = code;
    state.annualSettlementsUi.aptHistoryForCode = null;
    ctx.navigate?.('rozliczenia');
  });

  // Send new invitation form
  const inviteForm = container.querySelector('#apt-invite-form');
  inviteForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = container.querySelector('#apt-detail-error');
    if (errBox) errBox.hidden = true;
    const submitBtn = container.querySelector('#apt-invite-submit');
    const fd = new FormData(inviteForm);
    const email = String(fd.get('email') || '').trim();
    if (!email) return;

    submitBtn.disabled = true;
    try {
      await api.inviteApartment(selectedApt.id, { email });
      showToast({
        title: `Kod dla lokalu ${selectedApt.number} wysłany`,
        message: `Wiadomość z kodem aktywacyjnym wysłana do ${email}.`,
        variant: 'positive',
      });
      devOutbox?.refresh();
      await refreshData({ apartments: true });
    } catch (err) {
      if (errBox) {
        errBox.textContent = err.message;
        errBox.hidden = false;
      }
    } finally {
      submitBtn.disabled = false;
    }
  });

  // Assign existing resident account directly
  const assignExistingForm = container.querySelector('#apt-assign-existing-form');
  assignExistingForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = container.querySelector('#apt-detail-error');
    if (errBox) errBox.hidden = true;
    const fd = new FormData(assignExistingForm);
    const userId = String(fd.get('userId') || '').trim();
    if (!userId) return;
    const btn = container.querySelector('#apt-assign-existing-submit');
    btn.disabled = true;
    try {
      await api.assignResidentToApartment(selectedApt.id, userId);
      showToast({
        title: `Przypisano lokal ${selectedApt.number}`,
        message: 'Mieszkanie zostało dopisane do istniejącego konta mieszkańca.',
        variant: 'positive',
      });
      await refreshData({ apartments: true });
    } catch (err) {
      if (errBox) {
        errBox.textContent = err.message;
        errBox.hidden = false;
      }
    } finally {
      btn.disabled = false;
    }
  });

  // Resend / Cancel invite
  container.querySelector('#apt-resend-btn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await api.resendApartmentInvite(selectedApt.id);
      showToast({
        title: 'Wysłano nowy kod rejestracyjny',
        message: `Poprzedni kod dla lokalu ${selectedApt.number} został zastąpiony nowym.`,
        variant: 'positive',
      });
      devOutbox?.refresh();
      await refreshData({ apartments: true });
    } catch (err) {
      showToast({ title: 'Błąd', message: err.message, variant: 'negative' });
      btn.disabled = false;
    }
  });

  container.querySelector('#apt-cancel-invite-btn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await api.cancelApartmentInvite(selectedApt.id);
      showToast({ title: 'Zaproszenie anulowane', variant: 'info' });
      await refreshData({ apartments: true });
    } catch (err) {
      showToast({ title: 'Błąd', message: err.message, variant: 'negative' });
      btn.disabled = false;
    }
  });

  // --- GARAGES (1..72) ---
  const addGarageForm = container.querySelector('#apt-add-garage-form');
  addGarageForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = container.querySelector('#apt-detail-error');
    if (errBox) errBox.hidden = true;
    const fd = new FormData(addGarageForm);
    const number = Number.parseInt(fd.get('number'), 10);
    const hasElectricityMeter = fd.get('hasElectricityMeter') === 'on';
    const btn = container.querySelector('#apt-add-garage-btn');
    btn.disabled = true;
    try {
      await api.addApartmentGarage(selectedApt.id, { number, hasElectricityMeter });
      showToast({
        title: `Dodano garaż nr ${number}`,
        message: hasElectricityMeter ? 'Z licznikiem prądu.' : 'Bez licznika prądu.',
        variant: 'positive',
      });
      await refreshData({ apartments: true });
    } catch (err) {
      if (errBox) {
        errBox.textContent = err.message;
        errBox.hidden = false;
      }
      showToast({ title: 'Nie można dodać garażu', message: err.message, variant: 'negative' });
    } finally {
      btn.disabled = false;
    }
  });

  container.querySelectorAll('[data-toggle-garage-meter]').forEach((input) => {
    input.addEventListener('change', async () => {
      const garageNumber = input.dataset.toggleGarageMeter;
      const hasElectricityMeter = input.checked;
      input.disabled = true;
      try {
        await api.updateApartmentGarage(selectedApt.id, garageNumber, { hasElectricityMeter });
        showToast({
          title: `Garaż nr ${garageNumber}`,
          message: hasElectricityMeter ? 'Włączono licznik prądu.' : 'Wyłączono licznik prądu.',
          variant: 'positive',
        });
        await refreshData({ apartments: true });
      } catch (err) {
        showToast({ title: 'Błąd aktualizacji garażu', message: err.message, variant: 'negative' });
        input.disabled = false;
      }
    });
  });

  container.querySelectorAll('[data-delete-garage]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const garageNumber = btn.dataset.deleteGarage;
      btn.disabled = true;
      try {
        await api.deleteApartmentGarage(selectedApt.id, garageNumber);
        showToast({ title: `Odłączono garaż nr ${garageNumber}`, variant: 'info' });
        await refreshData({ apartments: true });
      } catch (err) {
        showToast({ title: 'Błąd usuwania garażu', message: err.message, variant: 'negative' });
        btn.disabled = false;
      }
    });
  });

  // --- BASEMENT (piwnica + warunkowy licznik prądu) ---
  const hasBasementCb = container.querySelector('#apt-has-basement');
  const basementMeterWrap = container.querySelector('#apt-basement-meter-wrap');
  const basementMeterCb = container.querySelector('#apt-basement-meter');

  const saveBasementState = async () => {
    const hasBasement = Boolean(hasBasementCb?.checked);
    const hasElectricityMeter = hasBasement ? Boolean(basementMeterCb?.checked) : false;
    if (basementMeterWrap) {
      basementMeterWrap.hidden = !hasBasement;
    }
    if (!hasBasement && basementMeterCb) {
      basementMeterCb.checked = false;
    }
    if (hasBasementCb) hasBasementCb.disabled = true;
    if (basementMeterCb) basementMeterCb.disabled = true;
    try {
      await api.updateApartment(selectedApt.id, {
        basement: { hasBasement, hasElectricityMeter },
      });
      showToast({
        title: `Zapisano piwnicę (${selectedApt.number})`,
        message: !hasBasement
          ? 'Brak przypisanej piwnicy.'
          : hasElectricityMeter
            ? 'Piwnica przypisana · osobny licznik prądu.'
            : 'Piwnica przypisana · bez osobnego licznika prądu.',
        variant: 'positive',
      });
      await refreshData({ apartments: true });
    } catch (err) {
      showToast({ title: 'Błąd zapisu piwnicy', message: err.message, variant: 'negative' });
      if (hasBasementCb) hasBasementCb.disabled = false;
      if (basementMeterCb) basementMeterCb.disabled = false;
    }
  };

  hasBasementCb?.addEventListener('change', saveBasementState);
  basementMeterCb?.addEventListener('change', saveBasementState);

  // --- ALLOTMENTS / DZIAŁKI (71/21, 71/22 + woda 1/2 + prąd 1/2 liczniki) ---
  const allotForm = container.querySelector('#apt-allotment-form');
  if (allotForm) {
    const waterCb = allotForm.querySelector('#allot-has-water');
    const waterWrap = allotForm.querySelector('#allot-water-wrap');
    const elecCb = allotForm.querySelector('#allot-has-elec');
    const elecWrap = allotForm.querySelector('#allot-elec-wrap');

    waterCb?.addEventListener('change', () => {
      if (waterWrap) waterWrap.hidden = !waterCb.checked;
    });
    elecCb?.addEventListener('change', () => {
      if (elecWrap) elecWrap.hidden = !elecCb.checked;
    });

    allotForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const errBox = container.querySelector('#apt-detail-error');
      if (errBox) errBox.hidden = true;
      const fd = new FormData(allotForm);
      const hasWaterConnection = fd.get('hasWaterConnection') === 'on';
      const hasElectricity = fd.get('hasElectricity') === 'on';
      const payload = {
        parentPlot: String(fd.get('parentPlot') || ''),
        hasWaterConnection,
        waterLine: hasWaterConnection ? String(fd.get('waterLine') || '1') : null,
        hasElectricity,
        electricityMeters: hasElectricity ? Number.parseInt(fd.get('electricityMeters') || '1', 10) : 0,
      };
      const btn = container.querySelector('#allot-submit-btn');
      btn.disabled = true;
      try {
        if (state.editingAllotmentId) {
          await api.updateApartmentAllotment(selectedApt.id, state.editingAllotmentId, payload);
          state.editingAllotmentId = null;
          showToast({ title: 'Zaktualizowano działkę', variant: 'positive' });
        } else {
          await api.addApartmentAllotment(selectedApt.id, payload);
          showToast({ title: `Dodano działkę (${payload.parentPlot})`, variant: 'positive' });
        }
        await refreshData({ apartments: true });
      } catch (err) {
        if (errBox) {
          errBox.textContent = err.message;
          errBox.hidden = false;
        }
        showToast({ title: 'Błąd zapisu działki', message: err.message, variant: 'negative' });
      } finally {
        btn.disabled = false;
      }
    });
  }

  container.querySelector('#allot-cancel-edit')?.addEventListener('click', () => {
    state.editingAllotmentId = null;
    renderView();
  });

  container.querySelectorAll('[data-edit-allotment]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.editingAllotmentId = btn.dataset.editAllotment;
      renderView();
    });
  });

  container.querySelectorAll('[data-delete-allotment]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const allotId = btn.dataset.deleteAllotment;
      btn.disabled = true;
      try {
        await api.deleteApartmentAllotment(selectedApt.id, allotId);
        if (state.editingAllotmentId === allotId) {
          state.editingAllotmentId = null;
        }
        showToast({ title: 'Usunięto działkę z lokalu', variant: 'info' });
        await refreshData({ apartments: true });
      } catch (err) {
        showToast({ title: 'Błąd usuwania działki', message: err.message, variant: 'negative' });
        btn.disabled = false;
      }
    });
  });

  // Update area / notes
  container.querySelector('#apt-meta-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const btn = container.querySelector('#apt-meta-save');
    btn.disabled = true;
    try {
      await api.updateApartment(selectedApt.id, {
        area: fd.get('area'),
        notes: fd.get('notes'),
      });
      showToast({ title: `Zapisano profil lokalu ${selectedApt.number}`, variant: 'positive' });
      await refreshData({ apartments: true });
    } catch (err) {
      showToast({ title: 'Błąd zapisu', message: err.message, variant: 'negative' });
    } finally {
      btn.disabled = false;
    }
  });

  // Unlink resident owner
  container.querySelector('#apt-unlink-btn')?.addEventListener('click', async (e) => {
    const ownedCount = selectedApt.owner?.apartmentNumbers?.length || 1;
    const msg =
      ownedCount > 1
        ? `Czy na pewno odłączyć lokal ${selectedApt.number} od konta ${selectedApt.owner?.fullName}? Konto pozostanie aktywne dla pozostałych lokali (${selectedApt.owner.apartmentNumbers.filter((n) => n !== selectedApt.number).join(', ')}).`
        : `Czy na pewno odłączyć i usunąć konto mieszkańca dla lokalu ${selectedApt.number} (${selectedApt.owner?.fullName})? Po tej operacji profil mieszkania znów stanie się wolny.`;

    if (!window.confirm(msg)) {
      return;
    }
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await api.unlinkApartment(selectedApt.id);
      showToast({
        title: `Odłączono konto z lokalu ${selectedApt.number}`,
        message: 'Profil mieszkania jest znów gotowy do przypisania.',
        variant: 'info',
      });
      await refreshData({ apartments: true });
    } catch (err) {
      showToast({ title: 'Błąd', message: err.message, variant: 'negative' });
      btn.disabled = false;
    }
  });

  container.querySelector('#apt-open-outbox')?.addEventListener('click', () => {
    devOutbox?.open();
  });
}

function renderDetailHtml(apt, { apartments, residentAccounts, assignedGarages, editingAllotmentId, devOutbox }) {
  const meta = STATUS_META[apt.status] || { label: apt.status, cls: '' };
  const fees = apt.recurringFees;
  const garages = apt.garages || [];
  const basement = apt.basement || { hasBasement: false, hasElectricityMeter: false };
  const allotments = apt.allotments || [];
  const editingAllot = editingAllotmentId
    ? allotments.find((a) => a.id === editingAllotmentId) || null
    : null;

  const garageOptions = Array.from({ length: 72 }, (_, idx) => idx + 1)
    .map((num) => {
      const taken = assignedGarages[String(num)];
      if (taken) {
        const label =
          taken.apartmentId === apt.id
            ? `Garaż nr ${num} (już przy tym lokalu)`
            : `Garaż nr ${num} (zajęty: ${taken.apartmentNumber})`;
        return `<option value="${num}" disabled>${escapeHtml(label)}</option>`;
      }
      return `<option value="${num}">Garaż nr ${num}</option>`;
    })
    .join('');

  const ownerOtherApts =
    apt.owner?.apartmentNumbers?.length > 1
      ? apt.owner.apartmentNumbers
          .map((num) => {
            const target = apartments.find((a) => a.number === num);
            if (!target) return escapeHtml(num);
            if (target.id === apt.id) {
              return `<span class="prop-pill prop-pill--active">${escapeHtml(num)} (bieżący)</span>`;
            }
            return `<button type="button" class="prop-pill" style="cursor:pointer;" data-select-apt="${escapeHtml(target.id)}">${escapeHtml(num)} →</button>`;
          })
          .join('')
      : '';

  const formPlot = editingAllot ? editingAllot.parentPlot : '71/21';
  const formHasWater = editingAllot ? Boolean(editingAllot.hasWaterConnection) : false;
  const formWaterLine = editingAllot?.waterLine || '1';
  const formHasElec = editingAllot ? Boolean(editingAllot.hasElectricity) : false;
  const formElecMeters = editingAllot?.electricityMeters === 2 ? 2 : 1;

  return `
    <div class="card__header" style="margin-bottom:14px;">
      <div>
        <p class="page-head__eyebrow" style="margin-bottom:4px;">Profil mieszkania</p>
        <h2 id="apt-detail-title" class="card__title" style="font-size:1.35rem;">${escapeHtml(apt.address)}</h2>
        <p class="card__sub">Blok ${escapeHtml(apt.block)} · Klatka ${apt.staircase} · ${escapeHtml(apt.floorLabel)}</p>
      </div>
      <div style="display:flex;flex-direction:column;align-items:flex-end;gap:8px;">
        <span class="badge ${meta.cls}">${meta.label}</span>
        <button type="button" class="btn btn--ghost btn--xs" data-open-apt-settlement="${escapeHtml(apt.number)}">
          Rozliczenie roczne →
        </button>
      </div>
    </div>

    <div class="apt-info-grid">
      <div class="apt-info-box">
        <span class="apt-info-box__label">Położenie na klatce</span>
        <strong>${apt.side === 'lewa' ? 'Lewa strona (parzyste)' : 'Prawa strona (nieparzyste)'}</strong>
      </div>
      <div class="apt-info-box">
        <span class="apt-info-box__label">Kategoria i metraż</span>
        <strong class="num">${apt.sizeCategory === 'wieksze' ? 'Większe' : 'Mniejsze'} · ${formatArea(apt.area)}</strong>
      </div>
    </div>

    <div id="apt-detail-error" class="alert alert--error" role="alert" style="margin:12px 0;" hidden></div>

    <!-- Sekcja konta mieszkańca / zaproszenia -->
    <div class="apt-section">
      <h3 class="apt-section__title">Konto właściciela</h3>
      ${
        apt.owner
          ? `<div class="apt-owner-card">
              <div class="apt-owner-row"><span>Imię i nazwisko</span><strong>${escapeHtml(apt.owner.fullName)}</strong></div>
              <div class="apt-owner-row"><span>Adres e-mail</span><strong>${escapeHtml(apt.owner.email)}</strong></div>
              <div class="apt-owner-row"><span>Telefon</span><strong class="num">${escapeHtml(apt.owner.phone || '—')}</strong></div>
              <div class="apt-owner-row"><span>Login techniczny</span><code>${escapeHtml(apt.owner.username)}</code></div>
              <div class="apt-owner-row"><span>Aktywowane</span><span class="num">${formatDateTime(apt.claimedAt || apt.owner.createdAt)}</span></div>
              ${
                ownerOtherApts
                  ? `<div class="apt-preview-box">
                      <span class="apt-info-box__label">Wszystkie lokale na tym koncie (${apt.owner.apartmentNumbers.length})</span>
                      <div class="prop-pills" style="margin-top:6px;">${ownerOtherApts}</div>
                    </div>`
                  : ''
              }
              <div class="apt-preview-box">
                <span class="apt-info-box__label">Widoczność przy zgłoszeniach</span>
                <p style="margin:4px 0 0;color:#fff;font-size:0.86rem;">${escapeHtml(apt.owner.ticketDisplayPreview || '—')}</p>
              </div>
              <button type="button" id="apt-unlink-btn" class="btn btn--danger btn--sm" style="margin-top:12px;width:100%;">
                Odłącz lokal od konta właściciela
              </button>
            </div>`
          : apt.activeInvitation
            ? `<div class="apt-owner-card">
                <p style="margin:0 0 8px;font-size:0.88rem;color:var(--text-muted);">
                  Kod rejestracyjny został wysłany na adres:
                </p>
                <p style="margin:0 0 6px;font-weight:600;color:#fff;">${escapeHtml(apt.activeInvitation.email)}</p>
                <p style="margin:0 0 12px;font-size:0.78rem;color:var(--text-dim);">
                  Wygasa: ${formatDateTime(apt.activeInvitation.expiresAt)}
                </p>
                <div class="action-group">
                  <button type="button" id="apt-resend-btn" class="btn btn--silver btn--sm">Wyślij nowy kod</button>
                  <button type="button" id="apt-cancel-invite-btn" class="btn btn--danger btn--sm">Anuluj zaproszenie</button>
                  ${
                    devOutbox?.isEnabled()
                      ? `<button type="button" id="apt-open-outbox" class="btn btn--ghost btn--sm">Skrzynka DEV</button>`
                      : ''
                  }
                </div>
              </div>`
            : `<div class="stack-lg" style="gap:12px;">
                <form id="apt-invite-form" class="prop-subcard">
                  <p style="margin:0;font-size:0.82rem;color:var(--text-muted);">
                    Wyślij jednorazowy 6-cyfrowy kod aktywacyjny na e-mail właściciela (działa zarówno dla nowego konta, jak i dopisania kolejnego lokalu do istniejącego konta).
                  </p>
                  <div class="field">
                    <label for="apt-invite-email">E-mail właściciela lokalu ${escapeHtml(apt.number)}</label>
                    <input id="apt-invite-email" name="email" type="email" class="input" placeholder="np. jan.kowalski@poczta.pl" required />
                  </div>
                  <div class="action-group">
                    <button type="submit" id="apt-invite-submit" class="btn btn--silver btn--sm">
                      Wyślij kod rejestracyjny
                    </button>
                    ${
                      devOutbox?.isEnabled()
                        ? `<button type="button" id="apt-open-outbox" class="btn btn--ghost btn--sm">Skrzynka DEV</button>`
                        : ''
                    }
                  </div>
                </form>

                ${
                  residentAccounts.length > 0
                    ? `<form id="apt-assign-existing-form" class="prop-subcard">
                        <div class="prop-subcard__head">
                          <h4 class="prop-subcard__title">Przypisz istniejące konto mieszkańca</h4>
                          <span class="prop-pill">Wiele mieszkań</span>
                        </div>
                        <p style="margin:0;font-size:0.8rem;color:var(--text-muted);">
                          Jeśli właściciel ma już aktywne konto (np. inne mieszkanie), przypisz ten lokal bezpośrednio:
                        </p>
                        <div class="apt-inline-form">
                          <div class="field">
                            <label for="apt-existing-resident">Wybierz konto mieszkańca</label>
                            <select id="apt-existing-resident" name="userId" class="select" required>
                              <option value="">Wybierz mieszkańca…</option>
                              ${residentAccounts
                                .map(
                                  (u) =>
                                    `<option value="${escapeHtml(u.id)}">${escapeHtml(u.fullName)} (${escapeHtml(u.email)} · lokale: ${escapeHtml((u.apartmentNumbers || []).join(', ') || 'brak')})</option>`
                                )
                                .join('')}
                            </select>
                          </div>
                          <button type="submit" id="apt-assign-existing-submit" class="btn btn--ghost btn--sm">Przypisz lokal</button>
                        </div>
                      </form>`
                    : ''
                }
              </div>`
      }
    </div>

    <!-- Sekcja dodatkowych nieruchomości: Garaże, Piwnica, Działki -->
    <div class="apt-section">
      <div style="margin-bottom:10px;">
        <h3 class="apt-section__title" style="margin-bottom:2px;">Dodatkowe nieruchomości lokalu</h3>
        <p style="margin:0;font-size:0.78rem;color:var(--text-dim);">Dostępne do konfiguracji także przed przypisaniem konta właściciela.</p>
      </div>

      <!-- A. Garaże 1-72 -->
      <div class="prop-subcard">
        <div class="prop-subcard__head">
          <h4 class="prop-subcard__title">Garaże (nr 1–72)</h4>
          <span class="prop-pill ${garages.length > 0 ? 'prop-pill--active' : ''}">${garages.length} przypisane</span>
        </div>

        ${
          garages.length > 0
            ? `<div class="prop-list">
                ${garages
                  .map(
                    (g) => `
                  <div class="prop-item">
                    <div class="prop-item__meta">
                      <strong style="color:#fff;">Garaż nr ${g.number}</strong>
                      <label style="display:inline-flex;align-items:center;gap:6px;font-size:0.78rem;color:var(--text-muted);cursor:pointer;margin-top:2px;">
                        <input type="checkbox" data-toggle-garage-meter="${g.number}" ${g.hasElectricityMeter ? 'checked' : ''} style="accent-color:#fff;" />
                        <span>Licznik prądu w garażu (${g.hasElectricityMeter ? 'Tak' : 'Nie'})</span>
                      </label>
                    </div>
                    <button type="button" class="btn btn--danger btn--xs" data-delete-garage="${g.number}">Usuń</button>
                  </div>`
                  )
                  .join('')}
              </div>`
            : `<p style="margin:0;font-size:0.8rem;color:var(--text-dim);">Brak przypisanych garaży do tego lokalu.</p>`
        }

        <form id="apt-add-garage-form" style="display:flex;flex-direction:column;gap:8px;padding-top:6px;border-top:1px solid var(--border);">
          <div class="apt-inline-form">
            <div class="field">
              <label for="apt-garage-number">Dodaj garaż (1–72)</label>
              <select id="apt-garage-number" name="number" class="select" required>
                <option value="">Wybierz numer garażu…</option>
                ${garageOptions}
              </select>
            </div>
            <button type="submit" id="apt-add-garage-btn" class="btn btn--silver btn--sm">Dodaj garaż</button>
          </div>
          <label style="display:inline-flex;align-items:center;gap:8px;font-size:0.82rem;color:var(--text-muted);cursor:pointer;">
            <input type="checkbox" id="apt-garage-meter" name="hasElectricityMeter" style="accent-color:#fff;" />
            <span>Garaż ma osobny licznik prądu</span>
          </label>
        </form>
      </div>

      <!-- B. Piwnica / Piwnice -->
      <div class="prop-subcard">
        <div class="prop-subcard__head">
          <h4 class="prop-subcard__title">Piwnica / piwnice</h4>
          <span class="prop-pill ${basement.hasBasement ? 'prop-pill--active' : ''}">${
            basement.hasBasement
              ? basement.hasElectricityMeter
                ? 'Przypisana · z licznikiem prądu'
                : 'Przypisana · bez licznika'
              : 'Brak'
          }</span>
        </div>

        <label style="display:inline-flex;align-items:center;gap:8px;font-size:0.84rem;color:#fff;cursor:pointer;">
          <input type="checkbox" id="apt-has-basement" ${basement.hasBasement ? 'checked' : ''} style="accent-color:#fff;" />
          <span>Piwnica / piwnice przypisane do lokalu</span>
        </label>

        <div id="apt-basement-meter-wrap" class="cond-subbox" ${basement.hasBasement ? '' : 'hidden'}>
          <label style="display:inline-flex;align-items:center;gap:8px;font-size:0.83rem;color:var(--text-muted);cursor:pointer;">
            <input type="checkbox" id="apt-basement-meter" ${basement.hasElectricityMeter ? 'checked' : ''} style="accent-color:#fff;" />
            <span>Osobny licznik prądu w piwnicy</span>
          </label>
        </div>
      </div>

      <!-- C. Działki / Ogródki działkowe (71/21, 71/22) -->
      <div class="prop-subcard">
        <div class="prop-subcard__head">
          <h4 class="prop-subcard__title">Działki / ogródki działkowe</h4>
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
                      <span style="font-size:0.78rem;color:var(--text-muted);">
                        Woda: ${a.hasWaterConnection ? `Linia nr ${escapeHtml(a.waterLine)}` : 'Brak podłączenia'}
                      </span>
                      <span style="font-size:0.78rem;color:var(--text-muted);">
                        Prąd: ${
                          a.hasElectricity
                            ? a.electricityMeters === 2
                              ? 'Przyłącz · 2 liczniki (połączone działki)'
                              : 'Przyłącz · 1 licznik'
                            : 'Brak przyłącza prądu'
                        }
                      </span>
                    </div>
                    <div class="action-group">
                      <button type="button" class="btn btn--ghost btn--xs" data-edit-allotment="${escapeHtml(a.id)}">Edytuj</button>
                      <button type="button" class="btn btn--danger btn--xs" data-delete-allotment="${escapeHtml(a.id)}">Usuń</button>
                    </div>
                  </div>`
                  )
                  .join('')}
              </div>`
            : `<p style="margin:0;font-size:0.8rem;color:var(--text-dim);">Brak przypisanych ogródków działkowych.</p>`
        }

        <form id="apt-allotment-form" style="display:flex;flex-direction:column;gap:10px;padding-top:8px;border-top:1px solid var(--border);">
          <div style="font-size:0.8rem;font-weight:600;color:#fff;">
            ${editingAllot ? 'Edycja przypisanej działki' : 'Dodaj ogródek działkowy do lokalu'}
          </div>

          <div class="field">
            <label for="allot-parent-plot">Działka macierzysta (71/21 lub 71/22)</label>
            <select id="allot-parent-plot" name="parentPlot" class="select" required>
              <option value="71/21" ${formPlot === '71/21' ? 'selected' : ''}>Wielka działka 71/21</option>
              <option value="71/22" ${formPlot === '71/22' ? 'selected' : ''}>Wielka działka 71/22</option>
            </select>
          </div>

          <div>
            <label style="display:inline-flex;align-items:center;gap:8px;font-size:0.83rem;color:#fff;cursor:pointer;">
              <input type="checkbox" id="allot-has-water" name="hasWaterConnection" ${formHasWater ? 'checked' : ''} style="accent-color:#fff;" />
              <span>Działka podłączona do linii wody</span>
            </label>
            <div id="allot-water-wrap" class="cond-subbox" style="margin-top:6px;" ${formHasWater ? '' : 'hidden'}>
              <div class="field">
                <label for="allot-water-line">Wybierz linię wody</label>
                <select id="allot-water-line" name="waterLine" class="select">
                  <option value="1" ${formWaterLine === '1' ? 'selected' : ''}>Linia wody nr 1</option>
                  <option value="2" ${formWaterLine === '2' ? 'selected' : ''}>Linia wody nr 2</option>
                </select>
              </div>
            </div>
          </div>

          <div>
            <label style="display:inline-flex;align-items:center;gap:8px;font-size:0.83rem;color:#fff;cursor:pointer;">
              <input type="checkbox" id="allot-has-elec" name="hasElectricity" ${formHasElec ? 'checked' : ''} style="accent-color:#fff;" />
              <span>Przyłącz prądu do działki</span>
            </label>
            <div id="allot-elec-wrap" class="cond-subbox" style="margin-top:6px;" ${formHasElec ? '' : 'hidden'}>
              <div class="field">
                <label for="allot-elec-meters">Liczba liczników prądu na działce</label>
                <select id="allot-elec-meters" name="electricityMeters" class="select">
                  <option value="1" ${formElecMeters === 1 ? 'selected' : ''}>1 licznik prądu</option>
                  <option value="2" ${formElecMeters === 2 ? 'selected' : ''}>2 liczniki prądu (np. dwie połączone działki)</option>
                </select>
              </div>
            </div>
          </div>

          <div class="action-group">
            <button type="submit" id="allot-submit-btn" class="btn btn--silver btn--sm">
              ${editingAllot ? 'Zapisz zmiany działki' : 'Dodaj działkę do lokalu'}
            </button>
            ${
              editingAllot
                ? `<button type="button" id="allot-cancel-edit" class="btn btn--ghost btn--sm">Anuluj edycję</button>`
                : ''
            }
          </div>
        </form>
      </div>
    </div>

    <!-- Sekcja powtarzających się opłat -->
    ${
      fees
        ? `<div class="apt-section">
            <h3 class="apt-section__title">Opłaty powtarzające się (stawki ${fees.year})</h3>
            <div class="apt-fees-mini">
              <div class="apt-owner-row"><span>Eksploatacja (${fees.rates.exploitationFeePerSqm.toFixed(2).replace('.', ',')} zł/m²)</span><strong class="num">${formatPLN(fees.monthly.exploitation)}</strong></div>
              <div class="apt-owner-row"><span>Fundusz remontowy</span><strong class="num">${formatPLN(fees.monthly.renovation)}</strong></div>
              <div class="apt-owner-row"><span>Zaliczka c.o. (${fees.rates.heatingRatePerSqm.toFixed(2).replace('.', ',')} zł/m²)</span><strong class="num">${formatPLN(fees.monthly.heatingAdvance)}</strong></div>
              <div class="apt-owner-row" style="border-top:1px solid var(--border);padding-top:8px;margin-top:4px;">
                <span style="color:#fff;font-weight:600;">Razem miesięcznie</span>
                <strong class="num" style="color:#fff;font-size:1.02rem;">${formatPLN(fees.monthly.total)}</strong>
              </div>
            </div>
          </div>`
        : ''
    }

    <!-- Edycja parametrów lokalu -->
    <div class="apt-section">
      <h3 class="apt-section__title">Parametry i notatka lokalu</h3>
      <form id="apt-meta-form" class="stack-lg" style="gap:10px;">
        <div class="field">
          <label for="apt-meta-area">Metraż (m²)</label>
          <input id="apt-meta-area" name="area" type="number" step="0.01" min="10" max="500" class="input num" value="${escapeHtml(apt.area)}" required />
        </div>
        <div class="field">
          <label for="apt-meta-notes">Notatka administracyjna</label>
          <textarea id="apt-meta-notes" name="notes" rows="2" class="textarea" placeholder="Opcjonalne uwagi zarządcy dla tego lokalu…">${escapeHtml(apt.notes || '')}</textarea>
        </div>
        <button type="submit" id="apt-meta-save" class="btn btn--ghost btn--sm">Zapisz parametry lokalu</button>
      </form>
    </div>
  `;
}
