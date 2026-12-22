import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, ensureDataDir } from './store.js';

export const SETTLEMENT_KEY_PATH = path.join(DATA_DIR, '.settlement-key');
export const ANNUAL_SETTLEMENTS_DIR = path.join(DATA_DIR, 'annual-settlements');

const ALGORITHM = 'aes-256-gcm';
const IV_LENGTH = 12;
const AUTH_TAG_LENGTH = 16;
const FILE_MAGIC = Buffer.from('SMAS1', 'ascii'); // 5-byte envelope header (never starts with %PDF)

let cachedKey = null;
let cachedKeySource = null;

export function ensureAnnualSettlementsDir() {
  ensureDataDir();
  if (!fs.existsSync(ANNUAL_SETTLEMENTS_DIR)) {
    fs.mkdirSync(ANNUAL_SETTLEMENTS_DIR, { recursive: true, mode: 0o700 });
  }
}

function parseKeyMaterial(raw) {
  const cleaned = String(raw || '').trim();
  if (!cleaned) return null;

  // 64 hex characters -> 32 bytes
  if (/^[0-9a-fA-F]{64}$/.test(cleaned)) {
    return Buffer.from(cleaned, 'hex');
  }

  // Standard or URL-safe base64 -> must decode to exactly 32 bytes
  if (/^[A-Za-z0-9+/=_-]{43,48}$/.test(cleaned)) {
    const normalized = cleaned.replace(/-/g, '+').replace(/_/g, '/');
    const buf = Buffer.from(normalized, 'base64');
    if (buf.length === 32) {
      return buf;
    }
  }

  throw new Error(
    'Nieprawidłowy format SETTLEMENTS_ENCRYPTION_KEY: wymagany 32-bajtowy klucz w base64 lub 64 znaki hex.'
  );
}

export function getSettlementEncryptionKey() {
  if (cachedKey) return cachedKey;

  const isProd = process.env.NODE_ENV === 'production';
  const envRaw = (process.env.SETTLEMENTS_ENCRYPTION_KEY || '').trim();

  if (envRaw) {
    cachedKey = parseKeyMaterial(envRaw);
    cachedKeySource = 'env';
    return cachedKey;
  }

  ensureDataDir();

  if (fs.existsSync(SETTLEMENT_KEY_PATH)) {
    const fileRaw = fs.readFileSync(SETTLEMENT_KEY_PATH, 'utf8').trim();
    if (fileRaw) {
      cachedKey = parseKeyMaterial(fileRaw);
      cachedKeySource = 'file';
      if (isProd) {
        console.warn(
          '[SECURITY WARNING] Brak SETTLEMENTS_ENCRYPTION_KEY w środowisku produkcyjnym — użyto pliku server/data/.settlement-key. Ustaw zmienną środowiskową SETTLEMENTS_ENCRYPTION_KEY!'
        );
      }
      return cachedKey;
    }
  }

  if (isProd) {
    console.error(
      '[SECURITY ERROR] Brak zmiennej środowiskowej SETTLEMENTS_ENCRYPTION_KEY w środowisku produkcyjnym! Szyfrowanie rocznych rozliczeń wymaga skonfigurowanego klucza 256-bit.'
    );
    throw new Error(
      'Brak zmiennej SETTLEMENTS_ENCRYPTION_KEY w środowisku produkcyjnym.'
    );
  }

  // Dev mode: generate once and persist with 0600 permissions
  const generated = crypto.randomBytes(32);
  fs.writeFileSync(SETTLEMENT_KEY_PATH, `${generated.toString('base64')}\n`, {
    encoding: 'utf8',
    mode: 0o600,
  });
  try {
    fs.chmodSync(SETTLEMENT_KEY_PATH, 0o600);
  } catch {
    // Ignore chmod error on filesystems that don't support POSIX modes
  }
  cachedKey = generated;
  cachedKeySource = 'dev-generated';
  return cachedKey;
}

export function getEncryptionMeta() {
  getSettlementEncryptionKey();
  return {
    algorithm: ALGORITHM,
    keySource: cachedKeySource,
    keyBits: 256,
  };
}

/**
 * Encrypts a binary Buffer using AES-256-GCM.
 * Envelope format: [5B 'SMAS1'][12B IV][16B AuthTag][Ciphertext]
 */
export function encryptBuffer(plainBuf, aad = null) {
  if (!Buffer.isBuffer(plainBuf)) {
    throw new TypeError('encryptBuffer wymaga obiektu Buffer.');
  }
  const key = getSettlementEncryptionKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });
  if (aad) {
    cipher.setAAD(Buffer.isBuffer(aad) ? aad : Buffer.from(String(aad), 'utf8'));
  }
  const ciphertext = Buffer.concat([cipher.update(plainBuf), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return Buffer.concat([FILE_MAGIC, iv, authTag, ciphertext]);
}

/**
 * Decrypts a Buffer created by encryptBuffer().
 */
export function decryptBuffer(encBuf, aad = null) {
  if (!Buffer.isBuffer(encBuf)) {
    throw new TypeError('decryptBuffer wymaga obiektu Buffer.');
  }
  const minLen = FILE_MAGIC.length + IV_LENGTH + AUTH_TAG_LENGTH;
  if (encBuf.length < minLen) {
    throw new Error('Zaszyfrowany bufor jest zbyt krótki lub uszkodzony.');
  }
  const magic = encBuf.subarray(0, FILE_MAGIC.length);
  if (!magic.equals(FILE_MAGIC)) {
    throw new Error('Nieprawidłowy nagłówek zaszyfrowanego pliku rozliczenia.');
  }
  const ivStart = FILE_MAGIC.length;
  const tagStart = ivStart + IV_LENGTH;
  const ctStart = tagStart + AUTH_TAG_LENGTH;

  const iv = encBuf.subarray(ivStart, tagStart);
  const authTag = encBuf.subarray(tagStart, ctStart);
  const ciphertext = encBuf.subarray(ctStart);

  const key = getSettlementEncryptionKey();
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });
  if (aad) {
    decipher.setAAD(Buffer.isBuffer(aad) ? aad : Buffer.from(String(aad), 'utf8'));
  }
  decipher.setAuthTag(authTag);
  return Buffer.concat([decipher.update(ciphertext), decipher.final()]);
}

/**
 * Encrypts a JSON-serializable object using AES-256-GCM with random 12B IV and 16B authTag.
 */
export function encryptJson(obj, aad = null) {
  const key = getSettlementEncryptionKey();
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });
  if (aad) {
    cipher.setAAD(Buffer.isBuffer(aad) ? aad : Buffer.from(String(aad), 'utf8'));
  }
  const plaintext = Buffer.from(JSON.stringify(obj), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return {
    v: 1,
    alg: ALGORITHM,
    iv: iv.toString('base64'),
    tag: authTag.toString('base64'),
    ct: ciphertext.toString('base64'),
  };
}

/**
 * Decrypts a payload object produced by encryptJson().
 */
export function decryptJson(enc, aad = null) {
  if (!enc || typeof enc !== 'object' || !enc.iv || !enc.tag || typeof enc.ct !== 'string') {
    throw new Error('Nieprawidłowy zaszyfrowany obiekt JSON.');
  }
  const iv = Buffer.from(enc.iv, 'base64');
  const authTag = Buffer.from(enc.tag, 'base64');
  const ciphertext = Buffer.from(enc.ct, 'base64');
  if (iv.length !== IV_LENGTH || authTag.length !== AUTH_TAG_LENGTH) {
    throw new Error('Nieprawidłowa długość IV lub authTag w zaszyfrowanym JSON.');
  }

  const key = getSettlementEncryptionKey();
  const decipher = crypto.createDecipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });
  if (aad) {
    decipher.setAAD(Buffer.isBuffer(aad) ? aad : Buffer.from(String(aad), 'utf8'));
  }
  decipher.setAuthTag(authTag);
  const plain = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(plain.toString('utf8'));
}
