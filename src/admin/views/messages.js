import { api } from '../api.js';
import { escapeHtml, formatDateTime } from '../calc.js';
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

function getDecryptedEntry(state, messageId) {
  return state.dmDecryptedCache?.[messageId] || null;
}

async function ensureAdminE2eeInitialized(state, ctx) {
  if (state.e2eeInitializing) return;
  if (state.e2eeState && state.e2eeState.status === 'ready') return;
  state.e2eeInitializing = true;
  try {
    const keyInfo = await api.getMessageKeys();
    state.managerMessageKeys = keyInfo.managerKeys || [];
    state.e2eeState = await ensureE2eeKeyState({
      userId: state.user.id,
      serverKey: keyInfo.ownKey || null,
      uploadPublicKey: (payload) => api.uploadMessagePublicKey(payload),
    });
    if (state.e2eeState.status === 'ready' && state.e2eeState.serverKey) {
      const idx = state.managerMessageKeys.findIndex((k) => k.userId === state.user.id);
      if (idx === -1) state.managerMessageKeys.push(state.e2eeState.serverKey);
      else state.managerMessageKeys[idx] = state.e2eeState.serverKey;
    }
  } catch (err) {
    state.e2eeState = { status: 'error', key: null, error: err.message };
  } finally {
    state.e2eeInitializing = false;
    ctx.renderView();
  }
}

async function decryptBatch(messages, state) {
  if (!state.dmDecryptedCache) state.dmDecryptedCache = {};
  const privKey = state.e2eeState?.key?.privateKey || null;
  const fp = state.e2eeState?.key?.fingerprint || null;
  const userId = state.user?.id || null;
  let changed = false;

  for (const m of messages) {
    if (!m || !m.id) continue;
    if (!m.encrypted) {
      if (!state.dmDecryptedCache[m.id]) {
        state.dmDecryptedCache[m.id] = {
          ok: true,
          legacyPlaintext: true,
          subject: m.subject || '',
          body: m.body || m.snippet || '',
        };
        changed = true;
      }
      continue;
    }
    const prev = state.dmDecryptedCache[m.id];
    if (prev && prev.fp === fp && (prev.ok || prev.attempted)) continue;
    if (!privKey) continue;

    const result = await decryptEnvelope({
      message: m,
      userId,
      privateKey: privKey,
      localFingerprint: fp,
    });
    state.dmDecryptedCache[m.id] = { ...result, fp, attempted: true };
    changed = true;
  }
  return changed;
}

export function renderMessages(container, ctx) {
  const { state, showToast, refreshData } = ctx;
  if (!state.dmDecryptedCache) state.dmDecryptedCache = {};

  const threads = state.messageThreads || [];
  const search = (state.messageSearch || '').trim().toLowerCase();
  const filteredThreads = search
    ? threads.filter((t) => {
        const hay = `${t.fullName} ${t.email} ${(t.apartmentNumbers || []).join(' ')}`.toLowerCase();
        return hay.includes(search);
      })
    : threads;

  const selectedId = state.selectedThreadUserId || (filteredThreads[0]?.residentUserId ?? null);
  const selectedThread = threads.find((t) => t.residentUserId === selectedId) || null;
  const activeMessages =
    state.activeThreadUserId === selectedId ? state.activeThreadMessages || [] : [];

  const e2eeStatus = state.e2eeState?.status || 'loading';
  const ownKey = state.e2eeState?.key || null;
  const residentPubKey =
    (state.activeThreadUserId === selectedId ? state.activeThreadResidentKey : null) ||
    selectedThread?.publicKey ||
    null;

  const peerReady = Boolean(residentPubKey?.publicKeySpki);
  const ownReady = e2eeStatus === 'ready' && Boolean(ownKey?.privateKey);
  const canSend = ownReady && peerReady;

  const safetyPairCacheKey =
    ownKey?.fingerprint && residentPubKey?.fingerprint
      ? `${ownKey.fingerprint.slice(0, 12)}:${residentPubKey.fingerprint.slice(0, 12)}`
      : null;
  const isPeerVerified =
    safetyPairCacheKey && state.dmSafetyPairIds?.[safetyPairCacheKey]
      ? isSafetyNumberVerified(state.dmSafetyPairIds[safetyPairCacheKey])
      : false;

  if (!state.e2eeState && !state.e2eeInitializing) {
    ensureAdminE2eeInitialized(state, ctx);
  }

  // Trigger async safety number compute for verified pill
  if (safetyPairCacheKey && (!state.dmSafetyPairIds || !state.dmSafetyPairIds[safetyPairCacheKey])) {
    computeSafetyNumber(ownKey.publicKeySpki, residentPubKey.publicKeySpki)
      .then((sn) => {
        if (!sn) return;
        state.dmSafetyPairIds = { ...(state.dmSafetyPairIds || {}), [safetyPairCacheKey]: sn.pairId };
        if (state.activeTab === 'wiadomosci') ctx.renderView();
      })
      .catch(() => {});
  }

  const snippetHtml = (t) => {
    const last = t.lastMessage;
    if (!last) return 'Brak wiadomości — kliknij, aby napisać';
    const prefix = last.senderRole === 'mieszkaniec' ? '' : 'Ty: ';
    if (!last.encrypted) {
      return `${prefix}${escapeHtml(last.snippet || '')}`;
    }
    const dec = getDecryptedEntry(state, last.id);
    if (dec?.ok) {
      const preview = (dec.body || dec.subject || '').slice(0, 90);
      return `${prefix}${escapeHtml(preview)}`;
    }
    return `${LOCK_ICON_SVG} <span>Wiadomość zaszyfrowana</span>`;
  };

  container.innerHTML = `
    <div class="page-head dm-page-head">
      <div>
        <p class="page-head__eyebrow">Korespondencja 1:1 · E2EE</p>
        <h1 class="page-head__title"><span class="silver-text">Wiadomości prywatne</span></h1>
        <p class="page-head__sub">Wiadomości są szyfrowane w przeglądarce (<strong>RSA-OAEP 2048 + AES-256-GCM</strong>). Serwer przechowuje wyłącznie szyfrogram — nikt poza Tobą i mieszkańcem nie odczyta treści.</p>
      </div>
      <div class="page-head__actions" style="flex-shrink:0;">
        <button type="button" class="btn btn--ghost btn--sm" id="dm-security-btn">
          ${SHIELD_ICON_SVG}
          <span>Klucze i bezpieczeństwo</span>
        </button>
      </div>
    </div>

    ${
      e2eeStatus === 'loading'
        ? `<div class="alert alert--info" style="margin-bottom:14px;">Przygotowywanie lokalnych kluczy szyfrowania RSA…</div>`
        : e2eeStatus === 'mismatch'
          ? `<div class="alert alert--warning" style="margin-bottom:14px;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;">
              <span>To konto ma już aktywny klucz szyfrowania z innego urządzenia/przeglądarki. Aby czytać historię i wysyłać wiadomości, zaimportuj zaszyfrowaną kopię klucza <code>.json</code> (albo wygeneruj nową parę kluczy).</span>
              <button type="button" class="btn btn--silver btn--sm" id="dm-fix-key-btn">Importuj lub zresetuj klucz</button>
            </div>`
          : e2eeStatus === 'unsupported' || e2eeStatus === 'error'
            ? `<div class="alert alert--error" style="margin-bottom:14px;">${escapeHtml(state.e2eeState?.error || 'Szyfrowanie E2EE jest niedostępne w tej przeglądarce.')}</div>`
            : ''
    }

    ${
      threads.length === 0
        ? `<div class="card"><div class="empty-state">Brak aktywnych kont mieszkańców. Gdy mieszkaniec aktywuje swoje konto w Panelu Mieszkańca, pojawi się tutaj do prywatnej szyfrowanej korespondencji.</div></div>`
        : `<div class="dm-layout">
            <aside class="card dm-sidebar" aria-label="Lista mieszkańców">
              <div class="field" style="margin-bottom:10px;">
                <label for="dm-search" class="sr-only">Szukaj mieszkańca</label>
                <input id="dm-search" type="search" class="input" placeholder="Szukaj po lokalu, nazwisku, e-mailu…" value="${escapeHtml(state.messageSearch || '')}" />
              </div>
              <ul class="dm-thread-list">
                ${filteredThreads
                  .map((t) => {
                    const aptLabel = t.apartmentNumbers?.length ? t.apartmentNumbers.join(', ') : 'Brak lokalu';
                    const isActive = t.residentUserId === selectedId;
                    const hasKey = Boolean(t.publicKey?.publicKeySpki);
                    return `
                    <li>
                      <button type="button" class="dm-thread-item ${isActive ? 'is-active' : ''}" data-dm-select="${escapeHtml(t.residentUserId)}">
                        <div class="dm-thread-item__head">
                          <strong>Lokal ${escapeHtml(aptLabel)}</strong>
                          <span style="display:inline-flex;align-items:center;gap:5px;">
                            ${hasKey ? `<span class="dm-key-dot dm-key-dot--on" title="Klucz E2EE aktywny"></span>` : `<span class="dm-key-dot" title="Oczekuje na klucz E2EE"></span>`}
                            ${t.unreadCount > 0 ? `<span class="sidenav__pill" style="margin-left:0;">${t.unreadCount}</span>` : ''}
                          </span>
                        </div>
                        <span class="dm-thread-item__name">${escapeHtml(t.fullName)}</span>
                        <span class="dm-thread-item__snippet dm-thread-item__snippet--flex">
                          ${snippetHtml(t)}
                        </span>
                      </button>
                    </li>`;
                  })
                  .join('')}
              </ul>
            </aside>

            <section class="card dm-chat">
              ${
                !selectedThread
                  ? `<div class="empty-state">Wybierz mieszkańca z listy po lewej.</div>`
                  : `<div class="dm-chat__head">
                      <div>
                        <h2 class="card__title">
                          ${escapeHtml(selectedThread.fullName)}
                          <span class="badge" style="margin-left:8px;">Lokal ${escapeHtml(selectedThread.apartmentNumbers?.join(', ') || '—')}</span>
                        </h2>
                        <p class="card__sub">
                          ${escapeHtml(selectedThread.email)}${selectedThread.phone ? ` · tel. ${escapeHtml(selectedThread.phone)}` : ''}
                          ${residentPubKey?.fingerprint ? ` · klucz: <code>${escapeHtml(formatShortFingerprint(residentPubKey.fingerprint).slice(0, 9))}</code>` : ''}
                        </p>
                      </div>
                      <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
                        ${
                          peerReady && ownReady
                            ? `<button type="button" class="badge ${isPeerVerified ? 'badge--positive' : 'badge--info'} dm-verify-pill" id="dm-peer-verify-btn">
                                ${isPeerVerified ? SHIELD_ICON_SVG : LOCK_ICON_SVG}
                                <span>${isPeerVerified ? 'E2EE zweryfikowane' : 'E2EE aktywne · Numer bezp.'}</span>
                              </button>`
                            : `<span class="badge badge--warning">Oczekuje na klucz mieszkańca</span>`
                        }
                      </div>
                    </div>

                    ${
                      !peerReady
                        ? `<div class="alert alert--info" style="margin-top:12px;display:flex;flex-wrap:wrap;gap:10px;align-items:center;justify-content:space-between;">
                            <span>Ten mieszkaniec nie otwierał jeszcze zakładki „Wiadomości” — brak jego klucza publicznego RSA, więc nie można wysłać zaszyfrowanej wiadomości.</span>
                            <button type="button" class="btn btn--ghost btn--sm" id="dm-invite-key-btn">Wyślij prośbę o aktywację E2EE</button>
                          </div>`
                        : ''
                    }

                    <div class="dm-messages" id="dm-messages-scroll">
                      ${
                        state.activeThreadLoading
                          ? `<div class="empty-state">Wczytywanie i odszyfrowywanie wiadomości…</div>`
                          : activeMessages.length === 0
                            ? `<div class="empty-state">Rozpocznij szyfrowaną korespondencję z mieszkańcem. Treść jest szyfrowana przed wysłaniem i zapisana wyłącznie jako szyfrogram.</div>`
                            : activeMessages
                                .map((m) => {
                                  const fromMe = m.senderRole !== 'mieszkaniec';
                                  const dec = getDecryptedEntry(state, m.id);
                                  let bodyHtml = '';
                                  if (m.encrypted && !dec) {
                                    bodyHtml = `<div class="dm-bubble__body dm-bubble__body--muted">Odszyfrowywanie…</div>`;
                                  } else if (m.encrypted && !dec.ok) {
                                    const why =
                                      dec.reason === 'key_mismatch'
                                        ? 'Wiadomość zaszyfrowana starszym kluczem. Zaimportuj poprzednią kopię klucza, aby ją odczytać.'
                                        : dec.reason === 'no_key'
                                          ? 'Brak lokalnego klucza prywatnego w tej przeglądarce.'
                                          : 'Nie udało się odszyfrować tej wiadomości tym kluczem.';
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
                                      <strong>${escapeHtml(fromMe ? m.senderName || 'Zarząd' : selectedThread.fullName)}</strong>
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

                    <form id="dm-compose-form" class="dm-compose">
                      <div class="field">
                        <label for="dm-subject">Temat (opcjonalny, też szyfrowany)</label>
                        <input id="dm-subject" name="subject" type="text" class="input" maxlength="140" ${canSend ? '' : 'disabled'} placeholder="np. Termin wizyty hydraulika lub prośba o kontakt" value="${escapeHtml(state.dmDraftSubject || '')}" />
                      </div>
                      <div class="field">
                        <label for="dm-body">Treść wiadomości prywatnej *</label>
                        <textarea id="dm-body" name="body" class="textarea" rows="3" maxlength="4000" required ${canSend ? '' : 'disabled'} placeholder="${canSend ? 'Wpisz wiadomość — zostanie zaszyfrowana w przeglądarce przed wysłaniem…' : 'Najpierw obie strony muszą mieć aktywny klucz E2EE…'}"></textarea>
                      </div>
                      <div class="action-row" style="flex-wrap:wrap;gap:10px;">
                        <label style="display:inline-flex;align-items:center;gap:7px;font-size:0.84rem;color:var(--text-muted);cursor:pointer;">
                          <input type="checkbox" name="sendEmailCopy" ${canSend ? '' : 'disabled'} />
                          Wyślij powiadomienie na e-mail (bez treści — treść zostaje zaszyfrowana)
                        </label>
                        <button type="submit" id="dm-send-btn" class="btn btn--silver" ${canSend ? '' : 'disabled'}>
                          ${LOCK_ICON_SVG}
                          <span>Zaszyfruj i wyślij</span>
                        </button>
                      </div>
                    </form>`
              }
            </section>
          </div>`
    }
  `;

  const scrollBox = container.querySelector('#dm-messages-scroll');
  if (scrollBox) scrollBox.scrollTop = scrollBox.scrollHeight;

  const openSecurityModal = () => {
    openE2eeSecurityModal({
      user: state.user,
      e2eeState: state.e2eeState,
      peerLabel: selectedThread ? `${selectedThread.fullName} (lokal ${selectedThread.apartmentNumbers?.join(', ') || '—'})` : 'Mieszkaniec',
      peerPublicKey: residentPubKey,
      showToast,
      onImportKey: async (restored) => {
        await saveLocalKey(state.user.id, restored);
        const uploaded = await api.uploadMessagePublicKey({
          publicKeySpki: restored.publicKeySpki,
          algorithm: restored.algorithm,
        });
        state.e2eeState = {
          status: 'ready',
          key: restored,
          mismatchReason: null,
          serverKey: uploaded.key,
        };
        state.managerMessageKeys = uploaded.managerKeys || state.managerMessageKeys || [];
        state.dmDecryptedCache = {};
        state.dmSafetyPairIds = {};
        ctx.renderView();
      },
      onRotateKey: async () => {
        const next = await rotateE2eeKey({
          userId: state.user.id,
          uploadPublicKey: (payload) => api.uploadMessagePublicKey(payload),
        });
        state.e2eeState = next;
        state.dmDecryptedCache = {};
        state.dmSafetyPairIds = {};
        await refreshData({ messageThreads: true });
        ctx.renderView();
      },
      onVerificationChanged: () => {
        ctx.renderView();
      },
    });
  };

  container.querySelector('#dm-security-btn')?.addEventListener('click', openSecurityModal);
  container.querySelector('#dm-fix-key-btn')?.addEventListener('click', openSecurityModal);
  container.querySelector('#dm-peer-verify-btn')?.addEventListener('click', openSecurityModal);

  container.querySelector('#dm-invite-key-btn')?.addEventListener('click', async (e) => {
    if (!selectedId) return;
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      await api.inviteResidentKey(selectedId, { sendEmail: true });
      showToast({
        title: 'Wysłano prośbę',
        message: 'Mieszkaniec otrzymał powiadomienie z prośbą o aktywację szyfrowania.',
        variant: 'positive',
      });
    } catch (err) {
      showToast({ title: 'Błąd', message: err.message, variant: 'negative' });
    } finally {
      btn.disabled = false;
    }
  });

  // Decrypt sidebar previews and active messages asynchronously when key is ready
  if (ownReady) {
    const toDecrypt = [
      ...activeMessages,
      ...threads.map((t) => t.lastMessage).filter(Boolean),
    ];
    decryptBatch(toDecrypt, state).then((changed) => {
      if (changed && state.activeTab === 'wiadomosci') {
        ctx.renderView();
      }
    });
  }

  const loadSelected = async (userId) => {
    state.selectedThreadUserId = userId;
    state.activeThreadLoading = true;
    ctx.renderView();
    try {
      const res = await api.getMessageThread(userId);
      state.activeThreadUserId = userId;
      state.activeThreadMessages = res.messages || [];
      state.activeThreadResidentKey = res.residentPublicKey || null;
      state.managerMessageKeys = res.managerKeys || state.managerMessageKeys || [];
      state.activeThreadLoading = false;
      if (state.e2eeState?.status === 'ready') {
        await decryptBatch(state.activeThreadMessages, state);
      }
      await refreshData({ messageThreads: true });
    } catch (err) {
      state.activeThreadLoading = false;
      showToast({ title: 'Błąd wczytywania wiadomości', message: err.message, variant: 'negative' });
      ctx.renderView();
    }
  };

  if (selectedId && state.activeThreadUserId !== selectedId && !state.activeThreadLoading) {
    loadSelected(selectedId);
    return;
  }

  const searchInput = container.querySelector('#dm-search');
  searchInput?.addEventListener('input', () => {
    state.messageSearch = searchInput.value;
    const pos = searchInput.selectionStart;
    ctx.renderView();
    const next = container.querySelector('#dm-search');
    if (next) {
      next.focus();
      try { next.setSelectionRange(pos, pos); } catch {}
    }
  });

  container.querySelectorAll('[data-dm-select]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.dmDraftSubject = '';
      state.dmDraftTicketId = null;
      loadSelected(btn.dataset.dmSelect);
    });
  });

  const form = container.querySelector('#dm-compose-form');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!selectedId || !canSend) return;
    const fd = new FormData(form);
    const body = String(fd.get('body') || '').trim();
    const subject = String(fd.get('subject') || '').trim();
    const sendEmailCopy = fd.get('sendEmailCopy') === 'on';
    if (!body) return;

    const btn = container.querySelector('#dm-send-btn');
    btn.disabled = true;
    try {
      const recipientKeys = [
        { userId: selectedId, publicKeySpki: residentPubKey.publicKeySpki, fingerprint: residentPubKey.fingerprint },
        { userId: state.user.id, publicKeySpki: ownKey.publicKeySpki, fingerprint: ownKey.fingerprint },
        ...(state.managerMessageKeys || [])
          .filter((mk) => mk.userId !== state.user.id && mk.publicKeySpki)
          .map((mk) => ({ userId: mk.userId, publicKeySpki: mk.publicKeySpki, fingerprint: mk.fingerprint })),
      ];

      const envelope = await encryptEnvelope({
        payload: {
          subject,
          body,
          relatedTicketId: state.dmDraftTicketId || null,
        },
        recipientKeys,
      });

      const res = await api.sendDirectMessage(selectedId, {
        ...envelope,
        relatedTicketId: state.dmDraftTicketId || null,
        sendEmailCopy,
      });

      state.dmDecryptedCache[res.message.id] = {
        ok: true,
        subject,
        body,
        relatedTicketId: state.dmDraftTicketId || null,
        fp: ownKey.fingerprint,
        attempted: true,
      };
      state.dmDraftSubject = '';
      state.dmDraftTicketId = null;
      state.activeThreadMessages = [...(state.activeThreadMessages || []), res.message];
      state.activeThreadUserId = selectedId;
      await refreshData({ messageThreads: true });
      showToast({
        title: 'Wysłano zaszyfrowaną wiadomość',
        message: res.emailSent
          ? 'Mieszkaniec dostał alert w panelu i e-mail (bez treści).'
          : 'Treść zaszyfrowana E2EE i zapisana jako szyfrogram.',
        variant: 'positive',
      });
    } catch (err) {
      showToast({ title: 'Błąd wysyłania', message: err.message, variant: 'negative' });
      btn.disabled = false;
    }
  });
}
