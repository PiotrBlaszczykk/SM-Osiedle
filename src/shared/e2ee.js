// Client-side End-to-End Encryption (RSA-OAEP 2048 SHA-256 + AES-256-GCM)
// Zero external dependencies — uses native Web Crypto API + IndexedDB.

export const E2EE_ALG = 'RSA-OAEP-256+AES-256-GCM';
export const E2EE_KEY_ALG = 'RSA-OAEP-2048-SHA256';
export const E2EE_BACKUP_VERSION = 1;
const PBKDF2_ITERATIONS = 250000;
const IDB_NAME = 'sm-osiedle-e2ee';
const IDB_STORE = 'keys';
const VERIFIED_STORAGE_KEY = 'sm-e2ee-verified-v1';

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

export function isWebCryptoAvailable() {
  return Boolean(globalThis.crypto && globalThis.crypto.subtle && globalThis.crypto.getRandomValues);
}

export function bytesToBase64(bytes) {
  const arr = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < arr.length; i += chunkSize) {
    binary += String.fromCharCode(...arr.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToBytes(b64) {
  const binary = atob(String(b64 || ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function bytesToHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

export function formatShortFingerprint(hex) {
  const clean = String(hex || '').replace(/[^a-fA-F0-9]/g, '').toUpperCase().slice(0, 16);
  if (!clean) return '';
  return clean.match(/.{1,4}/g)?.join(' ') || clean;
}

export async function computeKeyFingerprint(publicKeySpki) {
  const der = base64ToBytes(publicKeySpki);
  const hash = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', der));
  return bytesToHex(hash);
}

/**
 * Signal-style 60-digit Safety Number derived canonically from both SPKI public keys.
 * Both parties see the exact same 12 blocks of 5 digits regardless of order.
 */
export async function computeSafetyNumber(spkiA, spkiB) {
  if (!spkiA || !spkiB) return null;
  const sorted = [String(spkiA), String(spkiB)].sort();
  const combined = textEncoder.encode(`SM-OSIEDLE-E2EE-SN-v1|${sorted[0]}|${sorted[1]}`);

  const digest1 = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-512', combined));
  const secondInput = new Uint8Array(combined.length + digest1.length);
  secondInput.set(digest1, 0);
  secondInput.set(combined, digest1.length);
  const digest2 = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-512', secondInput));

  const stream = new Uint8Array(64);
  stream.set(digest1.subarray(0, 32), 0);
  stream.set(digest2.subarray(0, 32), 32);

  const groups = [];
  for (let i = 0; i < 12; i += 1) {
    const off = i * 4;
    const num =
      (((stream[off] << 24) |
        (stream[off + 1] << 16) |
        (stream[off + 2] << 8) |
        stream[off + 3]) >>>
        0) %
      100000;
    groups.push(String(num).padStart(5, '0'));
  }

  const pairHash = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', combined));
  return {
    digits: groups.join(''),
    groups,
    rows: [
      groups.slice(0, 4).join(' '),
      groups.slice(4, 8).join(' '),
      groups.slice(8, 12).join(' '),
    ],
    pairId: bytesToHex(pairHash).slice(0, 32),
  };
}

export async function generateKeyPair() {
  if (!isWebCryptoAvailable()) {
    throw new Error('Twoja przeglądarka nie obsługuje szyfrowania Web Crypto (wymagane HTTPS lub localhost).');
  }
  const kp = await globalThis.crypto.subtle.generateKey(
    {
      name: 'RSA-OAEP',
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: 'SHA-256',
    },
    true,
    ['encrypt', 'decrypt']
  );

  const spkiBuf = await globalThis.crypto.subtle.exportKey('spki', kp.publicKey);
  const publicKeySpki = bytesToBase64(new Uint8Array(spkiBuf));
  const fingerprint = await computeKeyFingerprint(publicKeySpki);

  return {
    publicKey: kp.publicKey,
    privateKey: kp.privateKey,
    publicKeySpki,
    fingerprint,
    algorithm: E2EE_KEY_ALG,
    createdAt: new Date().toISOString(),
  };
}

export async function importPublicKeySpki(publicKeySpki) {
  const der = base64ToBytes(publicKeySpki);
  return globalThis.crypto.subtle.importKey(
    'spki',
    der,
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    true,
    ['encrypt']
  );
}

/**
 * Encrypts a private message payload using hybrid RSA-OAEP-256 + AES-256-GCM.
 * Wraps the fresh per-message AES-256 key separately for every recipient userId.
 */
export async function encryptEnvelope({ payload, recipientKeys }) {
  if (!isWebCryptoAvailable()) {
    throw new Error('Brak obsługi Web Crypto API w tej przeglądarce.');
  }
  if (!Array.isArray(recipientKeys) || recipientKeys.length === 0) {
    throw new Error('Brak kluczy publicznych odbiorców do zaszyfrowania wiadomości.');
  }

  const aesKey = await globalThis.crypto.subtle.generateKey(
    { name: 'AES-GCM', length: 256 },
    true,
    ['encrypt', 'decrypt']
  );
  const rawAesKey = new Uint8Array(await globalThis.crypto.subtle.exportKey('raw', aesKey));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const plaintext = textEncoder.encode(JSON.stringify(payload));
  const ciphertext = new Uint8Array(
    await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, plaintext)
  );

  const encryptedKeys = {};
  const seen = new Set();
  for (const rk of recipientKeys) {
    if (!rk || !rk.userId || !rk.publicKeySpki || seen.has(rk.userId)) continue;
    seen.add(rk.userId);
    const pubKey = await importPublicKeySpki(rk.publicKeySpki);
    const wrapped = new Uint8Array(
      await globalThis.crypto.subtle.encrypt({ name: 'RSA-OAEP' }, pubKey, rawAesKey)
    );
    const fp = rk.fingerprint || (await computeKeyFingerprint(rk.publicKeySpki));
    encryptedKeys[rk.userId] = {
      key: bytesToBase64(wrapped),
      fp: String(fp).slice(0, 16),
    };
  }

  if (Object.keys(encryptedKeys).length === 0) {
    throw new Error('Nie udało się przygotować żadnego klucza odbiorcy.');
  }

  return {
    encrypted: true,
    alg: E2EE_ALG,
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(ciphertext),
    encryptedKeys,
  };
}

/**
 * Decrypts a received or sent E2EE message envelope using the local RSA private key.
 */
export async function decryptEnvelope({ message, userId, privateKey, localFingerprint = null }) {
  if (!message || !message.encrypted) {
    return {
      ok: true,
      legacyPlaintext: true,
      subject: message?.subject || '',
      body: message?.body || '',
      relatedTicketId: message?.relatedTicketId || null,
    };
  }
  if (!privateKey || !userId) {
    return { ok: false, reason: 'no_key' };
  }
  const slot = message.encryptedKeys?.[userId];
  if (!slot || !slot.key) {
    return { ok: false, reason: 'not_wrapped_for_user' };
  }
  if (localFingerprint && slot.fp && slot.fp !== String(localFingerprint).slice(0, 16)) {
    return { ok: false, reason: 'key_mismatch' };
  }

  try {
    const wrappedBytes = base64ToBytes(slot.key);
    const rawAes = new Uint8Array(
      await globalThis.crypto.subtle.decrypt({ name: 'RSA-OAEP' }, privateKey, wrappedBytes)
    );
    const aesKey = await globalThis.crypto.subtle.importKey(
      'raw',
      rawAes,
      { name: 'AES-GCM', length: 256 },
      false,
      ['decrypt']
    );
    const iv = base64ToBytes(message.iv);
    const ciphertext = base64ToBytes(message.ciphertext);
    const plainBytes = new Uint8Array(
      await globalThis.crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, ciphertext)
    );
    const parsed = JSON.parse(textDecoder.decode(plainBytes));
    return {
      ok: true,
      legacyPlaintext: false,
      subject: typeof parsed.subject === 'string' ? parsed.subject : '',
      body: typeof parsed.body === 'string' ? parsed.body : '',
      relatedTicketId: parsed.relatedTicketId || message.relatedTicketId || null,
    };
  } catch {
    return { ok: false, reason: 'decrypt_failed' };
  }
}

/**
 * Exports a user-passphrase-encrypted backup file (PBKDF2 250k SHA-256 + AES-256-GCM).
 * The server never sees the passphrase or the private key.
 */
export async function exportKeyBackupJson({ userId, email = '', publicKeySpki, privateKey, fingerprint, password }) {
  if (!password || String(password).length < 8) {
    throw new Error('Hasło kopii klucza musi mieć co najmniej 8 znaków.');
  }
  const salt = globalThis.crypto.getRandomValues(new Uint8Array(16));
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const baseKey = await globalThis.crypto.subtle.importKey(
    'raw',
    textEncoder.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  const aesKey = await globalThis.crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations: PBKDF2_ITERATIONS, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt']
  );
  const pkcs8 = new Uint8Array(await globalThis.crypto.subtle.exportKey('pkcs8', privateKey));
  const encryptedPkcs8 = new Uint8Array(
    await globalThis.crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, pkcs8)
  );

  return JSON.stringify(
    {
      format: 'sm-osiedle-e2ee-key-backup',
      version: E2EE_BACKUP_VERSION,
      algorithm: E2EE_KEY_ALG,
      userId,
      email,
      fingerprint,
      publicKeySpki,
      kdf: { name: 'PBKDF2', hash: 'SHA-256', iterations: PBKDF2_ITERATIONS, salt: bytesToBase64(salt) },
      cipher: { name: 'AES-GCM', iv: bytesToBase64(iv) },
      encryptedPrivateKey: bytesToBase64(encryptedPkcs8),
      exportedAt: new Date().toISOString(),
    },
    null,
    2
  );
}

/**
 * Restores a keypair from an encrypted JSON backup file.
 */
export async function importKeyBackupJson(jsonText, password, expectedUserId = null) {
  let data;
  try {
    data = JSON.parse(jsonText);
  } catch {
    throw new Error('Wybrany plik nie jest prawidłową kopią klucza JSON.');
  }
  if (
    !data ||
    data.format !== 'sm-osiedle-e2ee-key-backup' ||
    !data.publicKeySpki ||
    !data.encryptedPrivateKey ||
    !data.kdf?.salt ||
    !data.cipher?.iv
  ) {
    throw new Error('Nieprawidłowy format pliku kopii klucza SM Osiedle.');
  }
  if (expectedUserId && data.userId && data.userId !== expectedUserId) {
    throw new Error('Ten plik kopii klucza należy do innego konta użytkownika.');
  }
  if (!password) {
    throw new Error('Podaj hasło, którym zabezpieczono kopię klucza.');
  }

  const salt = base64ToBytes(data.kdf.salt);
  const iv = base64ToBytes(data.cipher.iv);
  const iterations = Number.parseInt(data.kdf.iterations, 10) || PBKDF2_ITERATIONS;
  const encryptedPkcs8 = base64ToBytes(data.encryptedPrivateKey);

  const baseKey = await globalThis.crypto.subtle.importKey(
    'raw',
    textEncoder.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  const aesKey = await globalThis.crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['decrypt']
  );

  let pkcs8Bytes;
  try {
    pkcs8Bytes = new Uint8Array(
      await globalThis.crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, encryptedPkcs8)
    );
  } catch {
    throw new Error('Nieprawidłowe hasło kopii klucza lub plik jest uszkodzony.');
  }

  const privateKey = await globalThis.crypto.subtle.importKey(
    'pkcs8',
    pkcs8Bytes,
    { name: 'RSA-OAEP', hash: 'SHA-256' },
    true,
    ['decrypt']
  );
  const publicKey = await importPublicKeySpki(data.publicKeySpki);
  const fingerprint = await computeKeyFingerprint(data.publicKeySpki);

  if (data.fingerprint && data.fingerprint !== fingerprint) {
    throw new Error('Odcisk klucza w kopii zapasowej nie zgadza się z kluczem publicznym.');
  }

  return {
    publicKey,
    privateKey,
    publicKeySpki: data.publicKeySpki,
    fingerprint,
    algorithm: E2EE_KEY_ALG,
    createdAt: data.exportedAt || new Date().toISOString(),
  };
}

// --- IndexedDB local key storage (private key never leaves this browser) ---

function openKeyDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('Przeglądarka nie obsługuje IndexedDB.'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE, { keyPath: 'userId' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Nie udało się otworzyć bazy kluczy IndexedDB.'));
  });
}

export async function loadLocalKey(userId) {
  if (!userId || typeof indexedDB === 'undefined') return null;
  const db = await openKeyDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readonly');
    const req = tx.objectStore(IDB_STORE).get(userId);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

export async function saveLocalKey(userId, keyRecord) {
  const db = await openKeyDb();
  const entry = {
    userId,
    publicKey: keyRecord.publicKey,
    privateKey: keyRecord.privateKey,
    publicKeySpki: keyRecord.publicKeySpki,
    fingerprint: keyRecord.fingerprint,
    algorithm: keyRecord.algorithm || E2EE_KEY_ALG,
    createdAt: keyRecord.createdAt || new Date().toISOString(),
  };
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(entry);
    tx.oncomplete = () => resolve(entry);
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteLocalKey(userId) {
  if (!userId || typeof indexedDB === 'undefined') return;
  const db = await openKeyDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).delete(userId);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// --- Local Signal-style verification markers ---

function readVerifiedMap() {
  try {
    return JSON.parse(localStorage.getItem(VERIFIED_STORAGE_KEY) || '{}') || {};
  } catch {
    return {};
  }
}

export function isSafetyNumberVerified(pairId) {
  if (!pairId) return false;
  return Boolean(readVerifiedMap()[pairId]);
}

export function setSafetyNumberVerified(pairId, verified) {
  if (!pairId) return;
  const map = readVerifiedMap();
  if (verified) {
    map[pairId] = new Date().toISOString();
  } else {
    delete map[pairId];
  }
  try {
    localStorage.setItem(VERIFIED_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Ensures local key state matches server's registered public key.
 * NEVER silently overwrites an existing server key from a different browser!
 */
export async function ensureE2eeKeyState({ userId, serverKey, uploadPublicKey }) {
  if (!isWebCryptoAvailable()) {
    return {
      status: 'unsupported',
      key: null,
      error: 'Szyfrowanie E2EE wymaga bezpiecznego połączenia (https:// lub http://localhost).',
    };
  }

  try {
    const local = await loadLocalKey(userId);

    if (local && serverKey && local.fingerprint === serverKey.fingerprint) {
      return { status: 'ready', key: local, mismatchReason: null, serverKey };
    }

    if (local && !serverKey) {
      const uploaded = await uploadPublicKey({
        publicKeySpki: local.publicKeySpki,
        algorithm: local.algorithm || E2EE_KEY_ALG,
      });
      return { status: 'ready', key: local, mismatchReason: null, serverKey: uploaded?.key || { fingerprint: local.fingerprint, publicKeySpki: local.publicKeySpki } };
    }

    if (!local && !serverKey) {
      const generated = await generateKeyPair();
      const uploaded = await uploadPublicKey({
        publicKeySpki: generated.publicKeySpki,
        algorithm: generated.algorithm,
      });
      const saved = await saveLocalKey(userId, generated);
      return { status: 'ready', key: saved, mismatchReason: null, serverKey: uploaded?.key || { fingerprint: saved.fingerprint, publicKeySpki: saved.publicKeySpki } };
    }

    return {
      status: 'mismatch',
      key: local || null,
      serverKey,
      mismatchReason: local ? 'different_local' : 'missing_local',
    };
  } catch (err) {
    return {
      status: 'error',
      key: null,
      error: err?.message || 'Nie udało się zainicjalizować kluczy szyfrowania E2EE.',
    };
  }
}

export async function rotateE2eeKey({ userId, uploadPublicKey }) {
  const generated = await generateKeyPair();
  const uploaded = await uploadPublicKey({
    publicKeySpki: generated.publicKeySpki,
    algorithm: generated.algorithm,
  });
  const saved = await saveLocalKey(userId, generated);
  return {
    status: 'ready',
    key: saved,
    mismatchReason: null,
    serverKey: uploaded?.key || { fingerprint: saved.fingerprint, publicKeySpki: saved.publicKeySpki },
  };
}
