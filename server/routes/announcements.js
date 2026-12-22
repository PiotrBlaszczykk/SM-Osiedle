import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import multer from 'multer';
import { getAuthenticatedUser } from '../auth.js';
import { UPLOADS_DIR, ensureUploadsDir, loadStore, saveStore } from '../store.js';

const VALID_CATEGORIES = new Set(['ogloszenie', 'uchwala', 'dokument', 'awaria', 'zebranie']);
const VALID_VISIBILITIES = new Set(['public', 'members_only']);

const CATEGORY_LABELS = {
  ogloszenie: 'Ogłoszenie',
  uchwala: 'Uchwała',
  dokument: 'Dokument',
  awaria: 'Awaria / Przegląd',
  zebranie: 'Zebranie',
};

const IMAGE_MIMES = new Map([
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['image/gif', '.gif'],
]);

const DOC_MIMES = new Map([
  ['application/pdf', '.pdf'],
  ['image/jpeg', '.jpg'],
  ['image/png', '.png'],
  ['image/webp', '.webp'],
  ['image/gif', '.gif'],
  ['text/plain', '.txt'],
  ['text/csv', '.csv'],
  ['application/msword', '.doc'],
  ['application/vnd.openxmlformats-officedocument.wordprocessingml.document', '.docx'],
  ['application/vnd.ms-excel', '.xls'],
  ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', '.xlsx'],
  ['application/vnd.oasis.opendocument.text', '.odt'],
]);

const INLINE_MIMES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'text/plain',
]);

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_DOC_BYTES = 15 * 1024 * 1024;

function sanitizeOriginalFilename(rawName) {
  const base = path.basename(String(rawName || 'plik'));
  return base.replace(/[\r\n"\\<>|?*]/g, '_').slice(0, 140) || 'plik';
}

function removeStoredFile(storedName) {
  if (!storedName) return;
  const safeName = path.basename(String(storedName));
  const fullPath = path.join(UPLOADS_DIR, safeName);
  try {
    if (fs.existsSync(fullPath)) fs.unlinkSync(fullPath);
  } catch {
    // ignore cleanup error
  }
}

const storage = multer.diskStorage({
  destination: (_req, _file, cb) => {
    ensureUploadsDir();
    cb(null, UPLOADS_DIR);
  },
  filename: (_req, file, cb) => {
    const extMap = file.fieldname === 'image' ? IMAGE_MIMES : DOC_MIMES;
    const ext = extMap.get(file.mimetype) || path.extname(file.originalname || '').toLowerCase().slice(0, 10) || '';
    const safeExt = /^\.[a-z0-9]+$/.test(ext) ? ext : '';
    cb(null, `ann-${crypto.randomUUID()}${safeExt}`);
  },
});

const upload = multer({
  storage,
  limits: {
    fileSize: MAX_DOC_BYTES,
    files: 6,
  },
  fileFilter: (_req, file, cb) => {
    if (file.fieldname === 'image') {
      if (!IMAGE_MIMES.has(file.mimetype)) {
        return cb(new Error('INVALID_IMAGE_TYPE'));
      }
      return cb(null, true);
    }
    if (file.fieldname === 'attachments') {
      if (!DOC_MIMES.has(file.mimetype)) {
        return cb(new Error('INVALID_DOC_TYPE'));
      }
      return cb(null, true);
    }
    return cb(new Error('UNEXPECTED_FILE_FIELD'));
  },
});

function parseMultipartIfNeeded(req, res, next) {
  const ct = String(req.headers['content-type'] || '');
  if (!ct.toLowerCase().includes('multipart/form-data')) {
    return next();
  }
  upload.fields([
    { name: 'image', maxCount: 1 },
    { name: 'attachments', maxCount: 5 },
  ])(req, res, (err) => {
    if (!err) return next();
    if (err.code === 'LIMIT_FILE_SIZE') {
      return res.status(400).json({ error: 'Plik przekracza dozwolony rozmiar (maks. 15 MB).' });
    }
    if (err.code === 'LIMIT_FILE_COUNT' || err.code === 'LIMIT_UNEXPECTED_FILE') {
      return res.status(400).json({ error: 'Maksymalnie 1 zdjęcie oraz 5 załączników.' });
    }
    if (err.message === 'INVALID_IMAGE_TYPE') {
      return res.status(400).json({ error: 'Zdjęcie musi być w formacie JPG, PNG, WEBP lub GIF.' });
    }
    if (err.message === 'INVALID_DOC_TYPE') {
      return res.status(400).json({
        error: 'Niedozwolony format załącznika. Dozwolone: PDF, DOC, DOCX, XLS, XLSX, CSV, TXT, ODT, JPG, PNG, WEBP, GIF.',
      });
    }
    return res.status(400).json({ error: 'Błąd przesyłania plików.' });
  });
}

function cleanupReqFiles(req) {
  if (!req.files) return;
  for (const list of Object.values(req.files)) {
    if (!Array.isArray(list)) continue;
    for (const file of list) {
      removeStoredFile(file.filename);
    }
  }
}

function serializeFull(a) {
  const attachments = Array.isArray(a.attachments)
    ? a.attachments.map((att) => ({
        id: att.id,
        originalName: att.originalName,
        mimeType: att.mimeType,
        size: att.size,
        url: `/api/announcements/${encodeURIComponent(a.id)}/attachments/${encodeURIComponent(att.id)}`,
      }))
    : [];

  return {
    id: a.id,
    title: a.title,
    content: a.content,
    category: a.category,
    categoryLabel: CATEGORY_LABELS[a.category] || 'Ogłoszenie',
    visibility: a.visibility,
    locked: false,
    pinned: Boolean(a.pinned),
    hasImage: Boolean(a.image),
    imageUrl: a.image ? `/api/announcements/${encodeURIComponent(a.id)}/image` : null,
    imageName: a.image?.originalName || null,
    attachmentCount: attachments.length,
    attachments,
    authorName: a.authorName || 'Zarząd Spółdzielni',
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
  };
}

// Strict redaction: never leak real title, content, or file names/URLs to unauthenticated visitors
function serializeLockedStub(a) {
  return {
    id: a.id,
    title: null,
    content: null,
    category: a.category,
    categoryLabel: CATEGORY_LABELS[a.category] || 'Dokument',
    visibility: 'members_only',
    locked: true,
    pinned: Boolean(a.pinned),
    hasImage: Boolean(a.image),
    imageUrl: null,
    imageName: null,
    attachmentCount: Array.isArray(a.attachments) ? a.attachments.length : 0,
    attachments: [],
    authorName: null,
    createdAt: a.createdAt,
    updatedAt: a.updatedAt,
  };
}

function sortAnnouncements(list) {
  return [...list].sort((a, b) => {
    if (Boolean(a.pinned) !== Boolean(b.pinned)) {
      return a.pinned ? -1 : 1;
    }
    return new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime();
  });
}

function parseBool(val) {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'string') {
    const low = val.trim().toLowerCase();
    return low === 'true' || low === '1' || low === 'on' || low === 'yes';
  }
  return Boolean(val);
}

// Public router: /api/announcements
export const publicAnnouncementsRouter = Router();

publicAnnouncementsRouter.get('/', (req, res) => {
  const user = getAuthenticatedUser(req);
  const isAuthenticated = Boolean(user);
  const store = loadStore();
  const sorted = sortAnnouncements(store.announcements || []);

  const announcements = sorted.map((a) =>
    a.visibility === 'members_only' && !isAuthenticated
      ? serializeLockedStub(a)
      : serializeFull(a)
  );

  const counts = {
    total: sorted.length,
    public: sorted.filter((a) => a.visibility === 'public').length,
    membersOnly: sorted.filter((a) => a.visibility === 'members_only').length,
  };

  return res.json({
    authenticated: isAuthenticated,
    userRole: user?.role || null,
    announcements,
    counts,
  });
});

publicAnnouncementsRouter.get('/:id/image', (req, res) => {
  const store = loadStore();
  const announcement = (store.announcements || []).find((a) => a.id === req.params.id);
  if (!announcement || !announcement.image) {
    return res.status(404).json({ error: 'Nie znaleziono zdjęcia.' });
  }

  if (announcement.visibility === 'members_only') {
    const user = getAuthenticatedUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Zaloguj się, aby zobaczyć to zdjęcie.' });
    }
    res.setHeader('Cache-Control', 'private, no-store');
  } else {
    res.setHeader('Cache-Control', 'public, max-age=300');
  }

  const safeName = path.basename(String(announcement.image.storedName || ''));
  const filePath = path.join(UPLOADS_DIR, safeName);
  if (!safeName || !fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Plik zdjęcia jest niedostępny.' });
  }

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', announcement.image.mimeType || 'image/jpeg');
  return res.sendFile(filePath);
});

publicAnnouncementsRouter.get('/:id/attachments/:attId', (req, res) => {
  const store = loadStore();
  const announcement = (store.announcements || []).find((a) => a.id === req.params.id);
  if (!announcement) {
    return res.status(404).json({ error: 'Nie znaleziono ogłoszenia.' });
  }

  if (announcement.visibility === 'members_only') {
    const user = getAuthenticatedUser(req);
    if (!user) {
      return res.status(401).json({ error: 'Zaloguj się, aby pobrać ten dokument.' });
    }
    res.setHeader('Cache-Control', 'private, no-store');
  } else {
    res.setHeader('Cache-Control', 'public, max-age=300');
  }

  const att = (announcement.attachments || []).find((x) => x.id === req.params.attId);
  if (!att) {
    return res.status(404).json({ error: 'Nie znaleziono załącznika.' });
  }

  const safeName = path.basename(String(att.storedName || ''));
  const filePath = path.join(UPLOADS_DIR, safeName);
  if (!safeName || !fs.existsSync(filePath)) {
    return res.status(404).json({ error: 'Plik załącznika jest niedostępny.' });
  }

  const mime = att.mimeType || 'application/octet-stream';
  const disposition = INLINE_MIMES.has(mime) ? 'inline' : 'attachment';
  const encodedName = encodeURIComponent(att.originalName || 'dokument');
  const asciiFallback = sanitizeOriginalFilename(att.originalName || 'dokument').replace(/[^\x20-\x7E]/g, '_');

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Type', mime);
  res.setHeader('Content-Disposition', `${disposition}; filename="${asciiFallback}"; filename*=UTF-8''${encodedName}`);
  return res.sendFile(filePath);
});

// Admin/Manager router: /api/admin/announcements (already behind requireAuth + requireRole('admin', 'zarzadca'))
export const adminAnnouncementsRouter = Router();

adminAnnouncementsRouter.get('/', (_req, res) => {
  const store = loadStore();
  const sorted = sortAnnouncements(store.announcements || []);
  const counts = {
    total: sorted.length,
    public: sorted.filter((a) => a.visibility === 'public').length,
    membersOnly: sorted.filter((a) => a.visibility === 'members_only').length,
    pinned: sorted.filter((a) => a.pinned).length,
  };
  return res.json({
    announcements: sorted.map(serializeFull),
    counts,
  });
});

adminAnnouncementsRouter.post('/', parseMultipartIfNeeded, (req, res) => {
  const title = String(req.body?.title || '').trim();
  const content = String(req.body?.content || '').trim();
  const category = String(req.body?.category || 'ogloszenie').trim().toLowerCase();
  const visibility = String(req.body?.visibility || 'public').trim().toLowerCase();
  const pinned = parseBool(req.body?.pinned);

  if (title.length < 3 || title.length > 160) {
    cleanupReqFiles(req);
    return res.status(400).json({ error: 'Tytuł musi mieć od 3 do 160 znaków.' });
  }
  if (content.length < 3 || content.length > 8000) {
    cleanupReqFiles(req);
    return res.status(400).json({ error: 'Treść ogłoszenia musi mieć od 3 do 8000 znaków.' });
  }
  if (!VALID_CATEGORIES.has(category)) {
    cleanupReqFiles(req);
    return res.status(400).json({ error: 'Nieprawidłowa kategoria ogłoszenia.' });
  }
  if (!VALID_VISIBILITIES.has(visibility)) {
    cleanupReqFiles(req);
    return res.status(400).json({ error: 'Nieprawidłowy tryb widoczności.' });
  }

  const uploadedImage = req.files?.image?.[0] || null;
  if (uploadedImage && uploadedImage.size > MAX_IMAGE_BYTES) {
    cleanupReqFiles(req);
    return res.status(400).json({ error: 'Zdjęcie nie może przekraczać 8 MB.' });
  }

  const uploadedAttachments = Array.isArray(req.files?.attachments) ? req.files.attachments : [];
  const nowIso = new Date().toISOString();

  const entry = {
    id: `ann-${crypto.randomUUID().slice(0, 8)}`,
    title,
    content,
    category,
    visibility,
    pinned,
    image: uploadedImage
      ? {
          id: `img-${crypto.randomUUID().slice(0, 8)}`,
          originalName: sanitizeOriginalFilename(uploadedImage.originalname),
          storedName: uploadedImage.filename,
          mimeType: uploadedImage.mimetype,
          size: uploadedImage.size,
        }
      : null,
    attachments: uploadedAttachments.map((f) => ({
      id: `att-${crypto.randomUUID().slice(0, 8)}`,
      originalName: sanitizeOriginalFilename(f.originalname),
      storedName: f.filename,
      mimeType: f.mimetype,
      size: f.size,
    })),
    authorId: req.user.id,
    authorName: req.user.fullName || (req.user.role === 'admin' ? 'Administrator' : 'Zarządca'),
    authorRole: req.user.role,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  const store = loadStore();
  if (!Array.isArray(store.announcements)) store.announcements = [];
  store.announcements.unshift(entry);
  saveStore(store);

  return res.status(201).json({ announcement: serializeFull(entry) });
});

adminAnnouncementsRouter.patch('/:id', parseMultipartIfNeeded, (req, res) => {
  const store = loadStore();
  const entry = (store.announcements || []).find((a) => a.id === req.params.id);
  if (!entry) {
    cleanupReqFiles(req);
    return res.status(404).json({ error: 'Nie znaleziono ogłoszenia.' });
  }

  if (req.body?.title !== undefined) {
    const title = String(req.body.title).trim();
    if (title.length < 3 || title.length > 160) {
      cleanupReqFiles(req);
      return res.status(400).json({ error: 'Tytuł musi mieć od 3 do 160 znaków.' });
    }
    entry.title = title;
  }
  if (req.body?.content !== undefined) {
    const content = String(req.body.content).trim();
    if (content.length < 3 || content.length > 8000) {
      cleanupReqFiles(req);
      return res.status(400).json({ error: 'Treść ogłoszenia musi mieć od 3 do 8000 znaków.' });
    }
    entry.content = content;
  }
  if (req.body?.category !== undefined) {
    const category = String(req.body.category).trim().toLowerCase();
    if (!VALID_CATEGORIES.has(category)) {
      cleanupReqFiles(req);
      return res.status(400).json({ error: 'Nieprawidłowa kategoria.' });
    }
    entry.category = category;
  }
  if (req.body?.visibility !== undefined) {
    const visibility = String(req.body.visibility).trim().toLowerCase();
    if (!VALID_VISIBILITIES.has(visibility)) {
      cleanupReqFiles(req);
      return res.status(400).json({ error: 'Nieprawidłowy tryb widoczności.' });
    }
    entry.visibility = visibility;
  }
  if (req.body?.pinned !== undefined) {
    entry.pinned = parseBool(req.body.pinned);
  }

  const removeImage = parseBool(req.body?.removeImage);
  const uploadedImage = req.files?.image?.[0] || null;
  if (uploadedImage && uploadedImage.size > MAX_IMAGE_BYTES) {
    cleanupReqFiles(req);
    return res.status(400).json({ error: 'Zdjęcie nie może przekraczać 8 MB.' });
  }
  if (uploadedImage) {
    if (entry.image?.storedName) removeStoredFile(entry.image.storedName);
    entry.image = {
      id: `img-${crypto.randomUUID().slice(0, 8)}`,
      originalName: sanitizeOriginalFilename(uploadedImage.originalname),
      storedName: uploadedImage.filename,
      mimeType: uploadedImage.mimetype,
      size: uploadedImage.size,
    };
  } else if (removeImage && entry.image) {
    removeStoredFile(entry.image.storedName);
    entry.image = null;
  }

  if (req.body?.removeAttachmentIds !== undefined) {
    let ids = req.body.removeAttachmentIds;
    if (typeof ids === 'string') {
      try {
        ids = JSON.parse(ids);
      } catch {
        ids = ids.split(',').map((s) => s.trim()).filter(Boolean);
      }
    }
    if (Array.isArray(ids) && ids.length > 0) {
      const idSet = new Set(ids.map(String));
      const keep = [];
      for (const att of entry.attachments || []) {
        if (idSet.has(att.id)) {
          removeStoredFile(att.storedName);
        } else {
          keep.push(att);
        }
      }
      entry.attachments = keep;
    }
  }

  const uploadedAttachments = Array.isArray(req.files?.attachments) ? req.files.attachments : [];
  if (uploadedAttachments.length > 0) {
    if (!Array.isArray(entry.attachments)) entry.attachments = [];
    for (const f of uploadedAttachments) {
      if (entry.attachments.length >= 5) {
        removeStoredFile(f.filename);
        continue;
      }
      entry.attachments.push({
        id: `att-${crypto.randomUUID().slice(0, 8)}`,
        originalName: sanitizeOriginalFilename(f.originalname),
        storedName: f.filename,
        mimeType: f.mimetype,
        size: f.size,
      });
    }
  }

  entry.updatedAt = new Date().toISOString();
  saveStore(store);

  return res.json({ announcement: serializeFull(entry) });
});

adminAnnouncementsRouter.delete('/:id', (req, res) => {
  const store = loadStore();
  const idx = (store.announcements || []).findIndex((a) => a.id === req.params.id);
  if (idx === -1) {
    return res.status(404).json({ error: 'Nie znaleziono ogłoszenia.' });
  }
  const [removed] = store.announcements.splice(idx, 1);
  if (removed.image?.storedName) removeStoredFile(removed.image.storedName);
  for (const att of removed.attachments || []) {
    removeStoredFile(att.storedName);
  }
  saveStore(store);
  return res.json({ ok: true, id: removed.id });
});
