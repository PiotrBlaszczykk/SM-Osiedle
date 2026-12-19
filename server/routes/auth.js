import { Router } from 'express';
import {
  clearSessionCookie,
  createSessionToken,
  getAuthenticatedUser,
  setSessionCookie,
} from '../auth.js';
import { loadStore, publicUser, verifyPassword } from '../store.js';

const router = Router();

router.post('/login', (req, res) => {
  const { username, password } = req.body || {};
  if (!username || !password) {
    return res.status(400).json({ error: 'Podaj login oraz hasło.' });
  }
  const store = loadStore();
  const normalized = String(username).trim().toLowerCase();
  const user = store.users.find((u) => u.username.toLowerCase() === normalized);
  if (!user || !verifyPassword(String(password), user.passwordHash)) {
    return res.status(401).json({ error: 'Nieprawidłowy login lub hasło.' });
  }
  const token = createSessionToken(user);
  setSessionCookie(res, token);
  return res.json({
    authenticated: true,
    user: publicUser(user),
    token,
  });
});

router.post('/logout', (_req, res) => {
  clearSessionCookie(res);
  return res.json({ ok: true });
});

router.get('/me', (req, res) => {
  const user = getAuthenticatedUser(req);
  if (!user) {
    return res.status(401).json({
      authenticated: false,
      error: 'Brak aktywnej sesji.',
    });
  }
  return res.json({ authenticated: true, user });
});

export default router;
