import crypto from 'node:crypto';
import { getOrCreateSecret, loadStore, publicUser } from './store.js';

export const SESSION_COOKIE_NAME = 'sm_session';
const SESSION_TTL_SEC = 60 * 60 * 24; // 24h

const SECRET = getOrCreateSecret();

function base64urlEncode(input) {
  return Buffer.from(input).toString('base64url');
}

function base64urlDecode(input) {
  return Buffer.from(input, 'base64url').toString('utf8');
}

function signData(data) {
  return crypto.createHmac('sha256', SECRET).update(data).digest('base64url');
}

export function createSessionToken(user) {
  const nowSec = Math.floor(Date.now() / 1000);
  const payload = {
    uid: user.id,
    username: user.username,
    role: user.role,
    tv: user.tokenVersion ?? 1,
    iat: nowSec,
    exp: nowSec + SESSION_TTL_SEC,
  };
  const encodedPayload = base64urlEncode(JSON.stringify(payload));
  const signature = signData(encodedPayload);
  return `${encodedPayload}.${signature}`;
}

export function verifySessionToken(token) {
  if (!token || typeof token !== 'string' || !token.includes('.')) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, providedSig] = parts;
  const expectedSig = signData(encodedPayload);
  const a = Buffer.from(providedSig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const payload = JSON.parse(base64urlDecode(encodedPayload));
    if (!payload || typeof payload.exp !== 'number') return null;
    if (Math.floor(Date.now() / 1000) > payload.exp) return null;
    return payload;
  } catch {
    return null;
  }
}

export function parseCookies(req) {
  const header = req.headers?.cookie;
  const cookies = {};
  if (!header) return cookies;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      cookies[key] = decodeURIComponent(val);
    } catch {
      cookies[key] = val;
    }
  }
  return cookies;
}

export function extractTokenFromRequest(req) {
  const authHeader = req.headers?.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.slice(7).trim();
  }
  const cookies = parseCookies(req);
  if (cookies[SESSION_COOKIE_NAME]) {
    return cookies[SESSION_COOKIE_NAME];
  }
  return null;
}

const IS_PROD = process.env.NODE_ENV === 'production';

export function setSessionCookie(res, token) {
  const parts = [
    `${SESSION_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${SESSION_TTL_SEC}`,
  ];
  if (IS_PROD) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearSessionCookie(res) {
  const parts = [
    `${SESSION_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=0',
  ];
  if (IS_PROD) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function getAuthenticatedUser(req) {
  const token = extractTokenFromRequest(req);
  const payload = verifySessionToken(token);
  if (!payload) return null;
  const store = loadStore();
  const user = store.users.find((u) => u.id === payload.uid);
  if (!user) return null;
  if ((user.tokenVersion ?? 1) !== (payload.tv ?? 1)) return null;
  if (user.emailVerified === false) return null;
  return publicUser(user, store);
}

export function requireAuth(req, res, next) {
  const user = getAuthenticatedUser(req);
  if (!user) {
    return res.status(401).json({
      error: 'Brak autoryzacji. Zaloguj się do konta.',
      code: 'UNAUTHORIZED',
    });
  }
  req.user = user;
  return next();
}

export function requireRole(...allowedRoles) {
  const allowed = new Set(allowedRoles);
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({
        error: 'Brak autoryzacji. Zaloguj się do konta.',
        code: 'UNAUTHORIZED',
      });
    }
    if (!allowed.has(req.user.role)) {
      return res.status(403).json({
        error: 'Brak uprawnień dla tej roli konta.',
        code: 'FORBIDDEN',
      });
    }
    return next();
  };
}
