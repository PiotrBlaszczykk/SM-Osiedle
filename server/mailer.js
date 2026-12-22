import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';
import { loadStore, saveStore } from './store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_ENV_PATH = path.resolve(__dirname, '..', '.env');
const DEV_OUTBOX_LIMIT = 30;
const DEFAULT_FROM = 'SM OSIEDLE Lasowice Wielkie <no-reply@sm-lasowice.pl>';
const DEFAULT_MAILEROO_API_URL = 'https://smtp.maileroo.com/api/v2/emails';

// Load .env from project root without requiring external dotenv package
function loadDotEnvIfPresent() {
  if (!fs.existsSync(ROOT_ENV_PATH)) return;
  try {
    const content = fs.readFileSync(ROOT_ENV_PATH, 'utf8');
    for (const rawLine of content.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (!line || line.startsWith('#')) continue;
      const eqIdx = line.indexOf('=');
      if (eqIdx <= 0) continue;
      const key = line.slice(0, eqIdx).trim();
      let value = line.slice(eqIdx + 1).trim();
      if (
        (value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))
      ) {
        value = value.slice(1, -1);
      }
      if (process.env[key] === undefined) {
        process.env[key] = value;
      }
    }
  } catch {
    // Ignore malformed .env silently
  }
}

loadDotEnvIfPresent();

export function isMailerooApiConfigured() {
  return Boolean(process.env.MAILEROO_API_KEY && process.env.MAILEROO_API_KEY.trim());
}

export function isSmtpConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_HOST.trim());
}

export function isRealMailConfigured() {
  return isMailerooApiConfigured() || isSmtpConfigured();
}

export function getMailMode() {
  if (isMailerooApiConfigured()) return 'maileroo_api';
  if (isSmtpConfigured()) return 'smtp';
  return 'dev_outbox';
}

export function isDevOutboxEnabled() {
  return !isRealMailConfigured() && process.env.NODE_ENV !== 'production';
}

export function getConfiguredFromRaw() {
  const candidate =
    process.env.MAIL_FROM ||
    process.env.MAILEROO_FROM ||
    process.env.SMTP_FROM ||
    DEFAULT_FROM;
  return candidate.trim() || DEFAULT_FROM;
}

export function parseEmailIdentity(raw) {
  const str = String(raw || '').trim();
  const angleMatch = str.match(/^(.*?)<\s*([^<>\s]+@[^<>\s]+)\s*>$/);
  if (angleMatch) {
    const displayName = angleMatch[1].trim().replace(/^["']|["']$/g, '');
    const address = angleMatch[2].trim();
    return displayName ? { address, display_name: displayName } : { address };
  }
  return { address: str };
}

function escapeHtmlText(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

function buildSimpleHtmlFromText(text, code) {
  const safeCode = code ? String(code).trim() : '';
  const paragraphs = String(text || '')
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => {
      const escaped = escapeHtmlText(block).replace(/\n/g, '<br />');
      if (safeCode && block.includes(safeCode)) {
        return `<p style="margin:16px 0;padding:14px 18px;background:#f4f6f8;border:1px solid #d9dfe6;border-radius:8px;font-size:16px;font-weight:600;letter-spacing:0.04em;color:#111827;">${escaped}</p>`;
      }
      return `<p style="margin:0 0 12px;line-height:1.55;color:#1f2937;">${escaped}</p>`;
    })
    .join('');

  return `<!doctype html><html lang="pl"><body style="margin:0;padding:24px;background:#f9fafb;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;font-size:15px;"><div style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e5e7eb;border-radius:12px;padding:28px;">${paragraphs}</div></body></html>`;
}

let smtpTransport = null;

function getSmtpTransport() {
  if (smtpTransport) return smtpTransport;
  const port = Number.parseInt(process.env.SMTP_PORT || '587', 10) || 587;
  const secure =
    process.env.SMTP_SECURE === 'true' || process.env.SMTP_SECURE === '1' || port === 465;

  const config = {
    host: process.env.SMTP_HOST.trim(),
    port,
    secure,
  };

  if (process.env.SMTP_USER) {
    config.auth = {
      user: process.env.SMTP_USER.trim(),
      pass: (process.env.SMTP_PASS || '').trim(),
    };
  }

  smtpTransport = nodemailer.createTransport(config);
  return smtpTransport;
}

async function sendViaMailerooApi({ fromRaw, to, subject, text, html, type }) {
  const apiUrl = (process.env.MAILEROO_API_URL || DEFAULT_MAILEROO_API_URL).trim();
  const apiKey = process.env.MAILEROO_API_KEY.trim();
  const from = parseEmailIdentity(fromRaw);
  const toList = String(to)
    .split(',')
    .map((addr) => parseEmailIdentity(addr))
    .filter((entry) => entry.address);

  if (!from.address || !from.address.includes('@')) {
    throw new Error(`Nieprawidłowy adres nadawcy (MAIL_FROM / MAILEROO_FROM): "${fromRaw}".`);
  }
  if (toList.length === 0) {
    throw new Error('Brak poprawnego adresu odbiorcy.');
  }

  const payload = {
    from,
    to: toList,
    subject: String(subject),
    plain: String(text || ''),
    html: html || undefined,
    tags: type ? { type: String(type) } : undefined,
  };

  const res = await fetch(apiUrl, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Api-Key': apiKey,
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(15000),
  });

  let data = null;
  try {
    data = await res.json();
  } catch {
    data = null;
  }

  if (!res.ok || (data && data.success === false)) {
    const detail = data?.message || data?.error || `HTTP ${res.status}`;
    const err = new Error(`Maileroo API error (${res.status}): ${detail}`);
    err.status = res.status;
    err.response = data;
    throw err;
  }

  return {
    delivered: true,
    mode: 'maileroo_api',
    messageId: data?.data?.reference_id || data?.reference_id || undefined,
  };
}

export async function verifyMailConfig() {
  const mode = getMailMode();
  const from = getConfiguredFromRaw();

  if (mode === 'maileroo_api') {
    const parsedFrom = parseEmailIdentity(from);
    if (!parsedFrom.address || !parsedFrom.address.includes('@')) {
      return {
        ok: false,
        mode,
        error: `Nieprawidłowy adres nadawcy: "${from}". Ustaw MAIL_FROM (np. "SM OSIEDLE <no-reply@twoja-domena.maileroo.org>").`,
      };
    }
    return {
      ok: true,
      mode,
      endpoint: (process.env.MAILEROO_API_URL || DEFAULT_MAILEROO_API_URL).trim(),
      from,
    };
  }

  if (mode === 'smtp') {
    const transport = getSmtpTransport();
    await transport.verify();
    return {
      ok: true,
      mode,
      host: process.env.SMTP_HOST.trim(),
      port: Number.parseInt(process.env.SMTP_PORT || '587', 10) || 587,
      from,
    };
  }

  return {
    ok: false,
    mode: 'dev_outbox',
    error: 'Brak konfiguracji Maileroo (MAILEROO_API_KEY ani SMTP_HOST) w pliku .env.',
  };
}

export const verifySmtp = verifyMailConfig;

export async function sendMail({ to, subject, text, html, type = 'general', code }) {
  const from = getConfiguredFromRaw();
  const renderedHtml = html || buildSimpleHtmlFromText(text, code);

  if (isMailerooApiConfigured()) {
    return sendViaMailerooApi({
      fromRaw: from,
      to,
      subject,
      text,
      html: renderedHtml,
      type,
    });
  }

  if (isSmtpConfigured()) {
    const transport = getSmtpTransport();
    const info = await transport.sendMail({
      from,
      to,
      subject,
      text,
      html: renderedHtml,
    });
    return { delivered: true, mode: 'smtp', messageId: info?.messageId };
  }

  const store = loadStore();
  const message = {
    id: `mail-${crypto.randomUUID().slice(0, 8)}`,
    to: String(to).trim(),
    from,
    subject: String(subject),
    text: String(text),
    type,
    code: code ? String(code) : undefined,
    createdAt: new Date().toISOString(),
  };

  store.devOutbox.unshift(message);
  if (store.devOutbox.length > DEV_OUTBOX_LIMIT) {
    store.devOutbox = store.devOutbox.slice(0, DEV_OUTBOX_LIMIT);
  }
  saveStore(store);

  return { delivered: true, mode: 'dev_outbox', messageId: message.id };
}

export function getDevOutboxMessages() {
  const store = loadStore();
  return store.devOutbox.slice(0, DEV_OUTBOX_LIMIT);
}

export function clearDevOutbox() {
  const store = loadStore();
  store.devOutbox = [];
  saveStore(store);
}
