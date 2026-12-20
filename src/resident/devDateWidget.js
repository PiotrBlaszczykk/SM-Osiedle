import {
  SIMULATED_DATE_PRESETS,
  detectActivePresetId,
  formatWarsawDateTime,
  getPhaseMeta,
} from '../admin/annualHelpers.js';
import { escapeHtml } from '../admin/calc.js';
import { residentApi } from './api.js';

export function createDevDateController(rootEl, { onDateChanged, showToast } = {}) {
  const state = {
    enabled: false,
    open: false,
    busy: false,
    hasOutboxBelow: false,
    windowInfo: null,
  };

  function render() {
    if (!rootEl) return;
    if (!state.enabled) {
      rootEl.innerHTML = '';
      return;
    }

    const activeId = detectActivePresetId(state.windowInfo);
    const activePreset =
      SIMULATED_DATE_PRESETS.find((p) => p.id === activeId) || SIMULATED_DATE_PRESETS[0];
    const phaseMeta = getPhaseMeta(state.windowInfo?.phase);
    const pillToneClass =
      activePreset.tone === 'orange'
        ? 'dev-date-pill--orange'
        : activePreset.tone === 'green'
          ? 'dev-date-pill--green'
          : activePreset.tone === 'closed'
            ? 'dev-date-pill--closed'
            : '';

    rootEl.innerHTML = `
      <div class="dev-date-dock ${state.hasOutboxBelow ? 'dev-date-dock--stacked' : ''}">
        ${
          state.open
            ? `<div class="dev-date-popover" role="dialog" aria-label="Symulacja daty (DEV)">
                <div class="dev-date-popover__head">
                  <div>
                    <strong style="color:#ffffff;font-size:0.86rem;">Symulacja daty (DEV)</strong>
                    <p class="dev-date-popover__sub">
                      ${
                        state.windowInfo
                          ? `${escapeHtml(formatWarsawDateTime(state.windowInfo.now))} · ${escapeHtml(phaseMeta.shortLabel)}`
                          : 'Przełącz datę rozliczenia rocznego'
                      }
                    </p>
                  </div>
                  <button type="button" class="icon-btn" id="dev-date-close" aria-label="Zamknij panel daty" style="width:28px;height:28px;">×</button>
                </div>
                <div class="dev-date-list">
                  ${SIMULATED_DATE_PRESETS.map((preset) => {
                    const isActive = preset.id === activeId;
                    return `
                      <button
                        type="button"
                        class="dev-date-option ${isActive ? 'is-active' : ''} dev-date-option--${preset.tone}"
                        data-dev-date-preset="${escapeHtml(preset.id)}"
                        ${state.busy ? 'disabled' : ''}
                      >
                        <span class="dev-date-option__dot" aria-hidden="true"></span>
                        <span class="dev-date-option__label">${escapeHtml(preset.label)}</span>
                        ${isActive ? '<span class="dev-date-option__check" aria-hidden="true">✓</span>' : ''}
                      </button>
                    `;
                  }).join('')}
                </div>
              </div>`
            : ''
        }

        <button
          type="button"
          class="dev-date-fab"
          id="dev-date-fab"
          aria-expanded="${state.open}"
          title="Symulacja daty rozliczenia rocznego (tryb testowy DEV)"
        >
          <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" style="width:16px;height:16px;" aria-hidden="true">
            <circle cx="10" cy="10" r="7.2" />
            <path d="M10 6v4.2l2.8 1.8" stroke-linecap="round" stroke-linejoin="round" />
          </svg>
          <span>Symulacja daty (DEV)</span>
          <span class="dev-date-pill ${pillToneClass}">${escapeHtml(activePreset.shortLabel)}</span>
        </button>
      </div>
    `;

    rootEl.querySelector('#dev-date-fab')?.addEventListener('click', (e) => {
      e.stopPropagation();
      state.open = !state.open;
      render();
    });

    rootEl.querySelector('#dev-date-close')?.addEventListener('click', (e) => {
      e.stopPropagation();
      state.open = false;
      render();
    });

    rootEl.querySelectorAll('[data-dev-date-preset]').forEach((btn) => {
      btn.addEventListener('click', async (e) => {
        e.stopPropagation();
        const preset = SIMULATED_DATE_PRESETS.find((p) => p.id === btn.dataset.devDatePreset);
        if (!preset || state.busy) return;
        state.busy = true;
        render();
        try {
          const res = await residentApi.setDevSimulatedDate(preset.value);
          state.windowInfo = res.window || null;
          if (typeof onDateChanged === 'function') {
            await onDateChanged(res.window);
          }
          showToast?.({
            title: 'Zmieniono symulowaną datę (DEV)',
            message: preset.label,
            variant: preset.tone === 'green' ? 'positive' : 'info',
            duration: 3200,
          });
        } catch (err) {
          showToast?.({
            title: 'Nie udało się zmienić daty',
            message: err.message,
            variant: 'negative',
          });
        } finally {
          state.busy = false;
          render();
        }
      });
    });
  }

  document.addEventListener('click', (e) => {
    if (!state.open || !rootEl) return;
    if (!rootEl.contains(e.target)) {
      state.open = false;
      render();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.open) {
      state.open = false;
      render();
    }
  });

  return {
    configure({ enabled, hasOutboxBelow = false, windowInfo = null }) {
      state.enabled = Boolean(enabled);
      state.hasOutboxBelow = Boolean(hasOutboxBelow);
      if (windowInfo !== undefined) {
        state.windowInfo = windowInfo;
      }
      render();
    },
    setWindowInfo(windowInfo) {
      state.windowInfo = windowInfo || null;
      render();
    },
    close() {
      state.open = false;
      render();
    },
  };
}
