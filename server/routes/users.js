import crypto from 'node:crypto';
import { Router } from 'express';
import { hashPassword, loadStore, publicUser, saveStore } from '../store.js';

const router = Router();
const VALID_ROLES = new Set(['admin', 'zarzadca']);

router.get('/', (_req, res) => {
  const store = loadStore();
  res.json({ users: store.users.map(publicUser) });
});

router.post('/', (req, res) => {
  const { username, fullName, role = 'zarzadca', password } = req.body || {};
  const cleanUsername = String(username || '').trim();
  const cleanFullName = String(fullName || '').trim();
  const cleanRole = String(role || 'zarzadca').trim();
  const cleanPassword = String(password || '');

  if (!cleanUsername || !/^[a-zA-Z0-9._-]{3,32}$/.test(cleanUsername)) {
    return res.status(400).json({
      error: 'Login musi mieć od 3 do 32 znaków (litery, cyfry, kropka, myślnik, podkreślenie).',
    });
  }
  if (!cleanFullName || cleanFullName.length < 2) {
    return res.status(400).json({ error: 'Podaj imię i nazwisko użytkownika.' });
  }
  if (!VALID_ROLES.has(cleanRole)) {
    return res.status(400).json({ error: 'Nieprawidłowa rola. Dozwolone: admin, zarzadca.' });
  }
  if (cleanPassword.length < 6) {
    return res.status(400).json({ error: 'Hasło musi mieć co najmniej 6 znaków.' });
  }

  const store = loadStore();
  const exists = store.users.some(
    (u) => u.username.toLowerCase() === cleanUsername.toLowerCase()
  );
  if (exists) {
    return res.status(409).json({ error: `Konto o loginie „${cleanUsername}” już istnieje.` });
  }

  const newUser = {
    id: `usr-${crypto.randomUUID().slice(0, 8)}`,
    username: cleanUsername,
    fullName: cleanFullName,
    role: cleanRole,
    passwordHash: hashPassword(cleanPassword),
    createdAt: new Date().toISOString(),
  };

  store.users.push(newUser);
  saveStore(store);

  return res.status(201).json({ user: publicUser(newUser) });
});

router.delete('/:id', (req, res) => {
  const { id } = req.params;
  const store = loadStore();
  const targetIdx = store.users.findIndex((u) => u.id === id);
  if (targetIdx === -1) {
    return res.status(404).json({ error: 'Nie znaleziono konta użytkownika.' });
  }
  const target = store.users[targetIdx];

  if (req.user && req.user.id === target.id) {
    return res.status(400).json({ error: 'Nie możesz usunąć aktualnie zalogowanego konta.' });
  }

  if (target.role === 'admin') {
    const adminCount = store.users.filter((u) => u.role === 'admin').length;
    if (adminCount <= 1) {
      return res.status(400).json({ error: 'Nie można usunąć ostatniego konta administratora.' });
    }
  }

  store.users.splice(targetIdx, 1);
  saveStore(store);

  return res.json({ ok: true, deletedId: id });
});

export default router;
