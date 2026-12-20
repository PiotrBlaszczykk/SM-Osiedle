import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import nodemailer from 'nodemailer';
import { loadStore, saveStore } from './store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT_ENV_PATH = path.resolve(__dirname, '..', '.env');
const DEV_OUTBOX_LIMIT = 30;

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

export function isSmtpConfigured() {
  return Boolean(process.env.SMTP_HOST && process.env.SMTP_HOST.trim());
}

export function getMailMode() {
  return isSmtpConfigured() ? 'smtp' : 'dev_outbox';
}

export function isDevOutboxEnabled() {
  return !isSmtpConfigured() && process.env.NODE_ENV !== 'production';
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
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS || '',
    };
  }

  smtpTransport = nodemailer.createTransport(config);
  return smtpTransport;
}

export async function sendMail({ to, subject, text, type = 'general', code }) {
  const from =
    process.env.SMTP_FROM || 'SM OSIEDLE Lasowice Wielkie <no-reply@sm-lasowice.pl>';

  if (isSmtpConfigured()) {
    const transport = getSmtpTransport();
    await transport.sendMail({
      from,
      to,
      subject,
      text,
    });
    return { delivered: true, mode: 'smtp' };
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
