import { escapeHtml, formatDateTime } from '../../admin/calc.js';
import { residentApi } from '../api.js';
import {
  computeSafetyNumber,
  decryptEnvelope,
  encryptEnvelope,
  ensureE2eeKeyState,
  formatShortFingerprint,
  isSafetyNumberVerified,
  rotateE2eeKey,
  saveLocalKey,
} from '../../shared/e2ee.js';
import {
  LOCK_ICON_SVG,
  openE2eeSecurityModal,
  SHIELD_ICON_SVG,
} from '../../shared/e2eeUi.js';

const STATUS_META = {
  nowe: { label: 'Nowe', cls: 'badge--info' },
  w_trakcie: { label: 'W trakcie', cls: 'badge--warn' },
  zakonczone: { label: 'Zakończone', cls: 'badge--positive' },
};

const PRIORITY_META = {
  wysoki: { label: 'Pilne', cls: 'badge--negative' },
  sredni: { label: 'Średni', cls: 'badge--warn' },
  normalny: { label: 'Normalny', cls: '' },
};

const CATEGORY_LABELS = {
  usterka: 'Usterka',
  awaria: 'Awaria',
  administracja: 'Administracja',
  czystosc: 'Porządek / czystość',
  inne: 'Inne',
};

function formatBytes(bytes) {
  const b = Number(bytes || 0);
  if (b >= 1024 * 1024) return `${(b / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
  if (b >= 1024) return `${Math.round(b / 1024)} kB`;
  return `${b} B`;
}

export function renderResidentAnnouncements(container, ctx) {
  const { announcements = [], filter = 'all', onFilterChange, onOpenImportant } = ctx;
  const countAll = announcements.length;
  const countPublic = announcements.filter((a) => a.visibility === 'public').length;
  const countMembers = announcements.filter((a) => a.visibility === 'members_only').length;
  const countImportant = announcements.filter((a) => a.important).length;
  const visible =
    filter === 'all'
      ? announcements
      : filter === 'important'
        ? announcements.filter((a) => a.important)
        : announcements.filter((a) => a.visibility === filter);

  container.innerHTML = `
    <div class="stack-lg" style="gap:16px;">
      <section class="card">
        <div class="card__header">
          <div>
            <h1 class="card__title">Tablica ogłoszeń i uchwały</h1>
            <p class="card__sub">Jako zalogowany mieszkaniec widzisz wszystkie ogłoszenia publiczne oraz uchwały i dokumenty chronione kłódką na stronie głównej.</p>
          </div>
          <span class="badge badge--positive">Odblokowano: ${countMembers}</span>
        </div>

        <div class="filter-tabs" role="tablist" style="margin-bottom:0;">
          <button type="button" class="filter-tab ${filter === 'all' ? 'is-active' : ''}" data-res-ann-filter="all">
            <span>Wszystkie</span><span class="sidenav__pill" style="margin-left:0;">${countAll}</span>
          </button>
          <button type="button" class="filter-tab ${filter === 'important' ? 'is-active' : ''}" data-res-ann-filter="important">
            <span>Ważne</span><span class="sidenav__pill" style="margin-left:0;">${countImportant}</span>
          </button>
          <button type="button" class="filter-tab ${filter === 'public' ? 'is-active' : ''}" data-res-ann-filter="public">
            <span>Publiczne</span><span class="sidenav__pill" style="margin-left:0;">${countPublic}</span>
          </button>
          <button type="button" class="filter-tab ${filter === 'members_only' ? 'is-active' : ''}" data-res-ann-filter="members_only">
            <span>Tylko dla zalogowanych</span><span class="sidenav__pill" style="margin-left:0;">${countMembers}</span>
          </button>
        </div>
      </section>

      ${
        visible.length === 0
          ? `<div class="card"><div class="empty-state">Brak ogłoszeń lub dokumentów w wybranej kategorii.</div></div>`
          : `<div class="ann-admin-list">
              ${visible
                .map(
                  (a) => `
                <article class="card ann-admin-card ${a.pinned ? 'is-pinned' : ''} ${a.important ? 'is-important' : ''}">
                  ${
                    a.imageUrl
                      ? `<a href="${escapeHtml(a.imageUrl)}" target="_blank" rel="noopener" title="Otwórz zdjęcie w pełnym rozmiarze">
                          <img class="ann-admin-thumb" src="${escapeHtml(a.imageUrl)}" alt="${escapeHtml(a.title || 'Zdjęcie')}" loading="lazy" />
                        </a>`
                      : ''
                  }
                  <div class="ann-admin-body">
                    <div class="ticket-card__badges">
                      ${a.important ? '<span class="badge badge--important">Ważne</span>' : ''}
                      <span class="badge ${a.visibility === 'members_only' ? 'badge--warn' : 'badge--positive'}">
                        ${a.visibility === 'members_only' ? 'Uchwała / dla zalogowanych' : 'Publiczne'}
                      </span>
                      <span class="badge">${escapeHtml(a.categoryLabel || 'Ogłoszenie')}</span>
                      ${a.pinned ? '<span class="badge badge--info">Przypięte</span>' : ''}
                      <span style="font-size:0.78rem;color:var(--text-dim);" class="num">${formatDateTime(a.createdAt)}</span>
                    </div>
                    <h2 class="ann-admin-title">${escapeHtml(a.title || '')}</h2>
                    <p class="ann-admin-text" style="white-space:pre-line;">${escapeHtml(a.content || '')}</p>
                    ${
                      a.attachments?.length
                        ? `<div class="ann-att-list">
                            ${a.attachments
                              .map(
                                (att) => `<a class="ann-att-pill" href="${escapeHtml(att.url)}" target="_blank" rel="noopener">📎 ${escapeHtml(att.originalName)} (${formatBytes(att.size)})</a>`
                              )
                              .join('')}
                          </div>`
                        : ''
                    }
                    <div class="ann-admin-actions">
                      <span style="font-size:0.78rem;color:var(--text-dim);">Opublikował: ${escapeHtml(a.authorName || 'Zarząd Spółdzielni')}</span>
                      ${
                        a.important
                          ? a.acknowledged
                            ? `<span class="badge badge--positive">✓ Zapoznano się${a.acknowledgedAt ? ` · ${formatDateTime(a.acknowledgedAt)}` : ''}</span>`
                            : `<button type="button" class="btn important-banner__cta btn--xs" data-res-ann-ack-open="${escapeHtml(a.id)}">Wyświetl i potwierdź zapoznanie</button>`
                          : ''
                      }
                    </div>
                  </div>
                </article>`
                )
                .join('')}
            </div>`
      }
    </div>
  `;

  container.querySelectorAll('[data-res-ann-filter]').forEach((btn) => {
    btn.addEventListener('click', () => onFilterChange?.(btn.dataset.resAnnFilter));
  });

  container.querySelectorAll('[data-res-ann-ack-open]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const ann = announcements.find((a) => a.id === btn.dataset.resAnnAckOpen);
      if (ann) onOpenImportant?.(ann);
    });
  });
}

export function renderResidentTickets(container, ctx) {
  const { user, apartments = [], tickets = [], onTicketCreated, onOpenMessages, showToast } = ctx;

  container.innerHTML = `
    <div class="stack-lg" style="gap:16px;">
      <section class="card">
        <div class="card__header">
          <div>
            <h1 class="card__title">Zgłoś usterkę lub sprawę</h1>
            <p class="card__sub">Twoje zgłoszenie trafi bezpośrednio do zarządcy. Status realizacji i odpowiedź zarządcy pojawią się poniżej oraz w dzwonku powiadomień.</p>
          </div>
          <span class="badge badge--info">Tylko zalogowani</span>
        </div>

        <form id="res-ticket-form" class="stack-lg" style="gap:12px;" novalidate>
          <div class="alert alert--error" id="res-ticket-error" hidden></div>

          <div class="ann-form-grid">
            <div class="field">
              <label for="rt-title">Temat zgłoszenia *</label>
              <input id="rt-title" name="title" type="text" class="input" maxlength="140" required placeholder="np. Nie świeci lampa na klatce" />
            </div>
            <div class="field">
              <label for="rt-category">Kategoria</label>
              <select id="rt-category" name="category" class="select">
                <option value="usterka">Usterka</option>
                <option value="awaria">Pilna awaria</option>
                <option value="administracja">Sprawa administracyjna</option>
                <option value="czystosc">Porządek / czystość</option>
                <option value="inne">Inne</option>
              </select>
            </div>
          </div>

          <div class="ann-form-grid">
            ${
              apartments.length > 0
                ? `<div class="field">
                    <label for="rt-apt">Dotyczy lokalu</label>
                    <select id="rt-apt" name="apartmentNumber" class="select">
                      ${apartments
                        .map(
                          (a) => `<option value="${escapeHtml(a.number)}">ul. Osiedle ${escapeHtml(a.number)} (Blok ${escapeHtml(a.block)})</option>`
                        )
                        .join('')}
                    </select>
                  </div>`
                : ''
            }
            <div class="field">
              <label for="rt-priority">Priorytet</label>
              <select id="rt-priority" name="priority" class="select">
                <option value="normalny">Normalny</option>
                <option value="sredni">Średni</option>
                <option value="wysoki">Pilny</option>
              </select>
            </div>
          </div>

          <div class="field">
            <label for="rt-location">Dokładne miejsce (opcjonalne)</label>
            <input id="rt-location" name="location" type="text" class="input" maxlength="160" placeholder="np. klatka schodowa parter, piwnica, rząd garaży" />
          </div>

          <div class="field">
            <label for="rt-desc">Opis problemu *</label>
            <textarea id="rt-desc" name="description" class="textarea" rows="4" maxlength="4000" required placeholder="Opisz krótko, co się stało i od kiedy występuje problem…"></textarea>
          </div>

          <div class="action-row" style="flex-wrap:wrap;gap:10px;">
            <span style="font-size:0.8rem;color:var(--text-dim);">Podpis przy zgłoszeniu: <strong style="color:#eef1f6;">${escapeHtml(user?.ticketDisplayPreview || user?.fullName || 'Mieszkaniec')}</strong></span>
            <button type="submit" id="rt-submit-btn" class="btn btn--silver">Wyślij zgłoszenie do zarządcy</button>
          </div>
        </form>
      </section>

      <section class="card">
        <div class="card__header">
          <div>
            <h2 class="card__title">Moje zgłoszenia (${tickets.length})</h2>
            <p class="card__sub">Widzisz wyłącznie zgłoszenia wysłane ze swojego konta.</p>
          </div>
        </div>

        ${
          tickets.length === 0
            ? `<div class="empty-state">Nie wysłałeś jeszcze żadnych zgłoszeń.</div>`
            : `<div class="stack-lg" style="gap:12px;">
                ${tickets
                  .map((t) => {
                    const st = STATUS_META[t.status] || { label: t.status, cls: '' };
                    const pr = PRIORITY_META[t.priority] || { label: t.priority, cls: '' };
                    return `
                    <article class="prop-subcard">
                      <div class="ticket-card__badges">
                        <span class="badge ${st.cls}">${st.label}</span>
                        <span class="badge ${pr.cls}">Priorytet: ${pr.label}</span>
                        <span class="badge">${escapeHtml(CATEGORY_LABELS[t.category] || t.category || 'Usterka')}</span>
                        <span style="font-size:0.78rem;color:var(--text-dim);" class="num">${formatDateTime(t.createdAt)}</span>
                      </div>
                      <h3 style="margin:6px 0 4px;font-size:1.02rem;color:#fff;">${escapeHtml(t.title)}</h3>
                      <p style="margin:0 0 6px;font-size:0.84rem;color:var(--text-dim);">${escapeHtml(t.location || '')}</p>
                      <p style="margin:0;font-size:0.9rem;color:#e6ebf2;white-space:pre-line;">${escapeHtml(t.description || '')}</p>
                      ${
                        t.managerNote
                          ? `<div class="alert alert--info" style="margin-top:10px;">
                              <div><strong>Odpowiedź / notatka zarządcy:</strong><br />${escapeHtml(t.managerNote)}</div>
                            </div>`
                          : ''
                      }
                      <div style="margin-top:10px;display:flex;justify-content:flex-end;">
                        <button type="button" class="btn btn--ghost btn--xs" data-res-ticket-dm>Napisz prywatnie w tej sprawie</button>
                      </div>
                    </article>`;
                  })
                  .join('')}
              </div>`
        }
      </section>
    </div>
  `;

  container.querySelectorAll('[data-res-ticket-dm]').forEach((btn) => {
    btn.addEventListener('click', () => onOpenMessages?.());
  });

  const form = container.querySelector('#res-ticket-form');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const errBox = container.querySelector('#res-ticket-error');
    if (errBox) errBox.hidden = true;
    const btn = container.querySelector('#rt-submit-btn');
    const fd = new FormData(form);
    btn.disabled = true;
    try {
      await residentApi.createTicket({
        title: String(fd.get('title') || '').trim(),
        category: String(fd.get('category') || 'usterka'),
        priority: String(fd.get('priority') || 'normalny'),
        apartmentNumber: fd.get('apartmentNumber') ? String(fd.get('apartmentNumber')) : '',
        location: String(fd.get('location') || '').trim(),
        description: String(fd.get('description') || '').trim(),
      });
      showToast({
        title: 'Zgłoszenie wysłane',
        message: 'Zarządca otrzymał powiadomienie na żywo.',
        variant: 'positive',
      });
      await onTicketCreated?.();
    } catch (err) {
      if (errBox) {
        errBox.textContent = err.message;
        errBox.hidden = false;
      }
      btn.disabled = false;
    }
  });
}

export function renderResidentMessages(container, ctx) {
  const {
    user,
    messages = [],
    e2eeState,
    managerKeys = [],
    decryptedCache = {},
    safetyPairIds = {},
    onE2eeStateChange,
    onRequestRender,
    onMessageSent,
    showToast,
  } = ctx;

  const ownKey = e2eeState?.key || null;
  const e2eeStatus = e2eeState?.status || 'loading';
  const primaryManagerKey = managerKeys[0] || null;
  const peerReady = managerKeys.length > 0 && Boolean(primaryManagerKey?.publicKeySpki);
  const ownReady = e2eeStatus === 'ready' && Boolean(ownKey?.privateKey);
  const canSend = ownReady && peerReady;

  const safetyCacheKey =
    ownKey?.fingerprint && primaryManagerKey?.fingerprint
      ? `${ownKey.fingerprint.slice(0, 12)}:${primaryManagerKey.fingerprint.slice(0, 12)}`
      : null;
  const isVerified =
    safetyCacheKey && safetyPairIds[safetyCacheKey]
      ? isSafetyNumberVerified(safetyPairIds[safetyCacheKey])
      : false;

  if (!e2eeState && user && onE2eeStateChange) {
    onE2eeStateChange({ initRequested: true });
    residentApi
      .getMessageKeys()
      .then(async (keyInfo) => {
        const nextState = await ensureE2eeKeyState({
          userId: user.id,
          serverKey: keyInfo.ownKey || null,
          uploadPublicKey: (payload) => residentApi.uploadMessagePublicKey(payload),
        });
        onE2eeStateChange({ e2eeState: nextState, managerKeys: keyInfo.managerKeys || [] });
      })
      .catch((err) => {
        onE2eeStateChange({ e2eeState: { status: 'error', key: null, error: err.message } });
      });
  }

  if (safetyCacheKey && !safetyPairIds[safetyCacheKey]) {
    computeSafetyNumber(ownKey.publicKeySpki, primaryManagerKey.publicKeySpki)
      .then((sn) => {
        if (!sn) return;
        safetyPairIds[safetyCacheKey] = sn.pairId;
        onRequestRender?.();
      })
      .catch(() => {});
  }

  container.innerHTML = `
    <section class="card dm-chat dm-chat--resident">
      <div class="dm-chat__head">
        <div>
          <h1 class="card__title">Prywatne wiadomości z zarządcą</h1>
          <p class="card__sub">Szyfrowanie end-to-end (<strong>RSA-OAEP 2048 + AES-256-GCM</strong>). Treść jest szyfrowana w Twojej przeglądarce — serwer przechowuje wyłącznie szyfrogram.</p>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
          ${
            peerReady && ownReady
              ? `<button type="button" class="badge ${isVerified ? 'badge--positive' : 'badge--info'} dm-verify-pill" id="res-dm-security-btn">
                  ${isVerified ? SHIELD_ICON_SVG : LOCK_ICON_SVG}
                  <span>${isVerified ? 'E2EE zweryfikowane' : 'Klucze i Numer bezp.'}</span>
                </button>`
              : `<button type="button" class="btn btn--ghost btn--sm" id="res-dm-security-btn">
                  ${SHIELD_ICON_SVG}
                  <span>Klucze E2EE</span>
                </button>`
          }
        </div>
      </div>

      ${
        e2eeStatus === 'loading'
          ? `<div class="alert alert--info" style="margin-top:12px;">Przygotowywanie lokalnych kluczy szyfrowania RSA…</div>`
          : e2eeStatus === 'mismatch'
            ? `<div class="alert alert--warning" style="margin-top:12px;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;">
                <span>Twoje konto ma już klucz szyfrowania z innego urządzenia/przeglądarki. Zaimportuj kopię <code>.json</code> albo wygeneruj nowy klucz.</span>
                <button type="button" class="btn btn--silver btn--sm" id="res-dm-fix-key-btn">Importuj lub zresetuj klucz</button>
              </div>`
            : e2eeStatus === 'unsupported' || e2eeStatus === 'error'
              ? `<div class="alert alert--error" style="margin-top:12px;">${escapeHtml(e2eeState?.error || 'Szyfrowanie E2EE jest niedostępne.')}</div>`
              : !peerReady
                ? `<div class="alert alert--info" style="margin-top:12px;">Zarządca nie aktywował jeszcze swojego klucza szyfrowania. Wiadomość będzie można wysłać po jego pierwszym otwarciu zakładki „Wiadomości”.</div>`
                : ''
      }

      ${
        ownKey?.fingerprint
          ? `<div class="e2ee-fp-strip">Twój odcisk klucza: <code>${escapeHtml(formatShortFingerprint(ownKey.fingerprint))}</code></div>`
          : ''
      }

      <div class="dm-messages" id="res-dm-scroll">
        ${
          messages.length === 0
            ? `<div class="empty-state">Brak wiadomości. Możesz napisać poniżej — wiadomość zostanie zaszyfrowana w przeglądarce i dotrze wyłącznie do zarządcy.</div>`
            : messages
                .map((m) => {
                  const fromMe = m.senderRole === 'mieszkaniec';
                  const dec = decryptedCache[m.id] || null;
                  let bodyHtml = '';
                  if (!m.encrypted) {
                    bodyHtml = `
                      ${m.subject ? `<div class="dm-bubble__subject">${escapeHtml(m.subject)}</div>` : ''}
                      <div class="dm-bubble__body">${escapeHtml(m.body)}</div>
                    `;
                  } else if (!dec) {
                    bodyHtml = `<div class="dm-bubble__body dm-bubble__body--muted">Odszyfrowywanie…</div>`;
                  } else if (!dec.ok) {
                    const why =
                      dec.reason === 'key_mismatch'
                        ? 'Zaszyfrowano starszym kluczem. Zaimportuj poprzednią kopię klucza.'
                        : dec.reason === 'no_key'
                          ? 'Brak lokalnego klucza prywatnego w tej przeglądarce.'
                          : 'Nie udało się odszyfrować wiadomości tym kluczem.';
                    bodyHtml = `<div class="dm-bubble__body dm-bubble__body--locked">${LOCK_ICON_SVG} <span>${escapeHtml(why)}</span></div>`;
                  } else {
                    bodyHtml = `
                      ${dec.subject ? `<div class="dm-bubble__subject">${escapeHtml(dec.subject)}</div>` : ''}
                      <div class="dm-bubble__body">${escapeHtml(dec.body)}</div>
                    `;
                  }
                  return `
                  <div class="dm-bubble ${fromMe ? 'dm-bubble--out' : 'dm-bubble--in'}">
                    <div class="dm-bubble__meta">
                      <strong>${escapeHtml(fromMe ? 'Ty' : `${m.senderName} (Zarząd)`)}</strong>
                      <span class="dm-bubble__time">
                        ${m.encrypted ? `<span class="dm-lock-tag" title="Zaszyfrowano end-to-end RSA-OAEP + AES-256-GCM">${LOCK_ICON_SVG} E2EE</span>` : ''}
                        <span class="num">${formatDateTime(m.createdAt)}</span>
                      </span>
                    </div>
                    ${bodyHtml}
                    ${m.relatedTicketId ? `<div class="dm-bubble__ref">Dotyczy zgłoszenia: ${escapeHtml(m.relatedTicketId)}</div>` : ''}
                  </div>`;
                })
                .join('')
        }
      </div>

      <form id="res-dm-form" class="dm-compose">
        <div class="field">
          <label for="res-dm-subject">Temat (opcjonalny, też szyfrowany)</label>
          <input id="res-dm-subject" name="subject" type="text" class="input" maxlength="140" ${canSend ? '' : 'disabled'} placeholder="np. Pytanie o rozliczenie lub termin wizyty" />
        </div>
        <div class="field">
          <label for="res-dm-body">Twoja wiadomość *</label>
          <textarea id="res-dm-body" name="body" class="textarea" rows="3" maxlength="4000" required ${canSend ? '' : 'disabled'} placeholder="${canSend ? 'Wpisz wiadomość — zostanie zaszyfrowana w przeglądarce przed wysłaniem…' : 'Oczekiwanie na aktywne klucze E2EE obu stron…'}"></textarea>
        </div>
        <div class="action-row" style="justify-content:flex-end;">
          <button type="submit" id="res-dm-send-btn" class="btn btn--silver" ${canSend ? '' : 'disabled'}>
            ${LOCK_ICON_SVG}
            <span>Zaszyfruj i wyślij</span>
          </button>
        </div>
      </form>
    </section>
  `;

  const scrollBox = container.querySelector('#res-dm-scroll');
  if (scrollBox) scrollBox.scrollTop = scrollBox.scrollHeight;

  const openModal = () => {
    openE2eeSecurityModal({
      user,
      e2eeState,
      peerLabel: 'Zarząd SM „OSIEDLE”',
      peerPublicKey: primaryManagerKey,
      showToast,
      onImportKey: async (restored) => {
        await saveLocalKey(user.id, restored);
        const uploaded = await residentApi.uploadMessagePublicKey({
          publicKeySpki: restored.publicKeySpki,
          algorithm: restored.algorithm,
        });
        onE2eeStateChange?.({
          resetCache: true,
          e2eeState: { status: 'ready', key: restored, mismatchReason: null, serverKey: uploaded.key },
          managerKeys: uploaded.managerKeys || managerKeys,
        });
      },
      onRotateKey: async () => {
        const next = await rotateE2eeKey({
          userId: user.id,
          uploadPublicKey: (payload) => residentApi.uploadMessagePublicKey(payload),
        });
        onE2eeStateChange?.({
          resetCache: true,
          e2eeState: next,
        });
      },
      onVerificationChanged: () => onRequestRender?.(),
    });
  };

  container.querySelector('#res-dm-security-btn')?.addEventListener('click', openModal);
  container.querySelector('#res-dm-fix-key-btn')?.addEventListener('click', openModal);

  // Decrypt any encrypted messages not yet decrypted
  if (ownReady) {
    const fp = ownKey.fingerprint;
    const pending = messages.filter(
      (m) => m.encrypted && (!decryptedCache[m.id] || decryptedCache[m.id].fp !== fp)
    );
    if (pending.length > 0) {
      (async () => {
        let changed = false;
        for (const m of pending) {
          const res = await decryptEnvelope({
            message: m,
            userId: user.id,
            privateKey: ownKey.privateKey,
            localFingerprint: fp,
          });
          decryptedCache[m.id] = { ...res, fp, attempted: true };
          changed = true;
        }
        if (changed) onRequestRender?.();
      })();
    }
  }

  const form = container.querySelector('#res-dm-form');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!canSend) return;
    const fd = new FormData(form);
    const body = String(fd.get('body') || '').trim();
    const subject = String(fd.get('subject') || '').trim();
    if (!body) return;
    const btn = container.querySelector('#res-dm-send-btn');
    btn.disabled = true;
    try {
      const recipientKeys = [
        { userId: user.id, publicKeySpki: ownKey.publicKeySpki, fingerprint: ownKey.fingerprint },
        ...managerKeys
          .filter((mk) => mk.publicKeySpki)
          .map((mk) => ({ userId: mk.userId, publicKeySpki: mk.publicKeySpki, fingerprint: mk.fingerprint })),
      ];
      const envelope = await encryptEnvelope({
        payload: { subject, body, relatedTicketId: null },
        recipientKeys,
      });
      const res = await residentApi.sendMessage(envelope);
      decryptedCache[res.message.id] = {
        ok: true,
        subject,
        body,
        relatedTicketId: null,
        fp: ownKey.fingerprint,
        attempted: true,
      };
      showToast({
        title: 'Wysłano zaszyfrowaną wiadomość',
        message: 'Treść została zaszyfrowana E2EE i wysłana do zarządcy.',
        variant: 'positive',
      });
      await onMessageSent?.();
    } catch (err) {
      showToast({ title: 'Błąd wysyłania', message: err.message, variant: 'negative' });
      btn.disabled = false;
    }
  });
}
