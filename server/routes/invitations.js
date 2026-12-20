import crypto from 'node:crypto';
import { Router } from 'express';
import { sendMail } from '../mailer.js';
import {
  MAX_CODE_ATTEMPTS,
  generateSixDigitCode,
  hashVerificationCode,
  isValidEmail,
  loadStore,
  publicInvitation,
  saveStore,
} from '../store.js';

const router = Router();
const VALID_ROLES = new Set(['admin', 'zarzadca']);
const INVITATION_TTL_MS = 48 * 60 * 60 * 1000; // 48h

function refreshExpiredInvitations(store) {
  const now = Date.now();
  let dirty = false;
  for (const inv of store.invitations) {
    if (inv.status === 'pending' && now > new Date(inv.expiresAt).getTime()) {
      inv.status = 'expired';
      inv.updatedAt = new Date(now).toISOString();
      dirty = true;
    }
  }
  if (dirty) saveStore(store);
}

async function sendInvitationEmail(inv, code) {
  const roleLabel = inv.role === 'admin' ? 'Administrator' : 'Zarządca';
  await sendMail({
    to: inv.email,
    type: 'invitation',
    code,
    subject: 'SM „OSIEDLE” — Zaproszenie do Panelu Zarządcy',
    text: [
      `Witaj ${inv.fullName},`,
      '',
      `Zostałeś zaproszony do Panelu Zarządcy SM „OSIEDLE” Lasowice Wielkie (rola: ${roleLabel}).`,
      'Aby aktywować swoje konto i ustawić hasło, otwórz stronę /zarzadca, wybierz opcję „Mam kod zaproszenia” i wpisz:',
      '',
      `Adres e-mail: ${inv.email}`,
      `6-cyfrowy kod zaproszenia: ${code}`,
      '',
      'Kod zaproszenia jest ważny przez 48 godzin i można go użyć jednorazowo.',
    ].join('\n'),
  });
}

router.get('/', (_req, res) => {
  const store = loadStore();
  refreshExpiredInvitations(store);
  const invitations = [...store.invitations]
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime())
    .map(publicInvitation);
  return res.json({ invitations });
});

router.post('/', async (req, res, next) => {
  try {
    const { email, fullName, role = 'zarzadca' } = req.body || {};
    const cleanEmail = String(email || '').trim().toLowerCase();
    const cleanFullName = String(fullName || '').trim();
    const cleanRole = String(role || 'zarzadca').trim();

    if (!isValidEmail(cleanEmail)) {
      return res.status(400).json({ error: 'Podaj poprawny adres e-mail.' });
    }
    if (!cleanFullName || cleanFullName.length < 2) {
      return res.status(400).json({ error: 'Podaj imię i nazwisko zapraszanej osoby.' });
    }
    if (!VALID_ROLES.has(cleanRole)) {
      return res.status(400).json({ error: 'Nieprawidłowa rola. Dozwolone: admin, zarzadca.' });
    }

    const store = loadStore();
    refreshExpiredInvitations(store);

    if (store.users.some((u) => u.email && u.email.toLowerCase() === cleanEmail)) {
      return res.status(409).json({
        error: `Użytkownik z adresem e-mail „${cleanEmail}” już posiada konto.`,
      });
    }

    const now = Date.now();
    const nowIso = new Date(now).toISOString();

    // Cancel any earlier pending invitation for the same email
    for (const existing of store.invitations) {
      if (existing.status === 'pending' && existing.email.toLowerCase() === cleanEmail) {
        existing.status = 'cancelled';
        existing.updatedAt = nowIso;
      }
    }

    const code = generateSixDigitCode();
    const invitation = {
      id: `inv-${crypto.randomUUID().slice(0, 8)}`,
      email: cleanEmail,
      fullName: cleanFullName,
      role: cleanRole,
      codeHash: hashVerificationCode('invitation', cleanEmail, code),
      attempts: 0,
      maxAttempts: MAX_CODE_ATTEMPTS,
      status: 'pending',
      invitedBy: req.user?.username || 'admin',
      expiresAt: new Date(now + INVITATION_TTL_MS).toISOString(),
      acceptedAt: null,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    store.invitations.unshift(invitation);
    saveStore(store);

    await sendInvitationEmail(invitation, code);

    return res.status(201).json({ invitation: publicInvitation(invitation) });
  } catch (err) {
    return next(err);
  }
});

router.post('/:id/resend', async (req, res, next) => {
  try {
    const { id } = req.params;
    const store = loadStore();
    refreshExpiredInvitations(store);

    const invitation = store.invitations.find((inv) => inv.id === id);
    if (!invitation) {
      return res.status(404).json({ error: 'Nie znaleziono zaproszenia.' });
    }
    if (invitation.status === 'accepted') {
      return res.status(400).json({ error: 'To zaproszenie zostało już wykorzystane.' });
    }
    if (invitation.status === 'cancelled') {
      return res.status(400).json({ error: 'To zaproszenie zostało anulowane.' });
    }
    if (store.users.some((u) => u.email && u.email.toLowerCase() === invitation.email.toLowerCase())) {
      return res.status(409).json({ error: 'Użytkownik z tym adresem e-mail już posiada konto.' });
    }

    const now = Date.now();
    const code = generateSixDigitCode();
    invitation.codeHash = hashVerificationCode('invitation', invitation.email, code);
    invitation.attempts = 0;
    invitation.status = 'pending';
    invitation.expiresAt = new Date(now + INVITATION_TTL_MS).toISOString();
    invitation.updatedAt = new Date(now).toISOString();
    saveStore(store);

    await sendInvitationEmail(invitation, code);

    return res.json({ ok: true, invitation: publicInvitation(invitation) });
  } catch (err) {
    return next(err);
  }
});

router.delete('/:id', (req, res) => {
  const { id } = req.params;
  const store = loadStore();
  const invitation = store.invitations.find((inv) => inv.id === id);
  if (!invitation) {
    return res.status(404).json({ error: 'Nie znaleziono zaproszenia.' });
  }
  if (invitation.status === 'accepted') {
    return res.status(400).json({ error: 'Nie można anulować już wykorzystanego zaproszenia.' });
  }

  invitation.status = 'cancelled';
  invitation.updatedAt = new Date().toISOString();
  saveStore(store);

  return res.json({ ok: true, id: invitation.id, status: invitation.status });
});

export default router;
