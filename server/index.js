import './env.js';
import express from 'express';
import { requireAuth, requireRole } from './auth.js';
import {
  clearDevOutbox,
  getDevOutboxMessages,
  getMailMode,
  isDevOutboxEnabled,
} from './mailer.js';
import { loadStore, saveStore } from './store.js';
import { computeAnnualWindow, parseSimulatedDate } from './annualReadings.js';
import authRoutes from './routes/auth.js';
import usersRoutes from './routes/users.js';
import invitationsRoutes from './routes/invitations.js';
import ticketsRoutes, { residentTicketsRouter, ticketAttachmentsRouter } from './routes/tickets.js';
import {
  adminAnnouncementsRouter,
  publicAnnouncementsRouter,
  residentAnnouncementsRouter,
} from './routes/announcements.js';
import { adminMessagesRouter, residentMessagesRouter } from './routes/messages.js';
import ratesRoutes from './routes/rates.js';
import settlementsRoutes from './routes/settlements.js';
import apartmentsRoutes from './routes/apartments.js';
import residentRoutes from './routes/resident.js';
import {
  adminAnnualRouter,
  annualWindowRouter,
  residentAnnualRouter,
} from './routes/annualReadings.js';
import { adminWaterRouter, residentWaterRouter } from './routes/water.js';
import {
  adminAnnualSettlementsRouter,
  residentAnnualSettlementsRouter,
} from './routes/annualSettlements.js';

const PORT = Number.parseInt(process.env.PORT || '3001', 10);

// Initialize & migrate persistent store and signing secret on startup
loadStore();

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '5mb' }));

// Prevent CDN / proxy caching of dynamic API responses
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  next();
});

// Public health check
app.get('/api/health', (_req, res) => {
  res.json({
    ok: true,
    service: 'sm-lasowice-panel-zarzadcy-api',
    mailMode: getMailMode(),
    timestamp: new Date().toISOString(),
  });
});

// Dev Outbox endpoints (only active when SMTP_HOST is not configured and NODE_ENV !== 'production')
if (isDevOutboxEnabled()) {
  app.get('/api/dev/outbox', (_req, res) => {
    res.json({
      mode: getMailMode(),
      messages: getDevOutboxMessages(),
    });
  });

  app.delete('/api/dev/outbox', (_req, res) => {
    clearDevOutbox();
    res.json({
      ok: true,
      mode: getMailMode(),
      messages: [],
    });
  });
}

// Dev simulated date toggle (only when NODE_ENV !== production)
if (process.env.NODE_ENV !== 'production') {
  app.put('/api/dev/simulated-date', (req, res) => {
    const parsed = parseSimulatedDate(req.body?.simulatedDate);
    if (parsed === undefined) {
      return res.status(400).json({
        error: 'Nieprawidłowy format daty (ISO 8601 lub null).',
      });
    }
    const store = loadStore();
    store.settings = { ...(store.settings || {}), simulatedDate: parsed };
    saveStore(store);
    return res.json({ ok: true, window: computeAnnualWindow(store.settings.simulatedDate) });
  });
}

// Public/authenticated announcements board (strict redaction for locked items)
app.use('/api/announcements', publicAnnouncementsRouter);

// Protected support ticket attachments (requires auth: manager/admin OR ticket owner)
app.use('/api/tickets', ticketAttachmentsRouter);

// Auth endpoints
app.use('/api/auth', authRoutes);

// Shared annual readings window (resident or manager)
app.use('/api/annual-readings', annualWindowRouter);

// Protect ALL /api/admin/* endpoints
app.use('/api/resident/annual-readings', residentAnnualRouter);
app.use('/api/resident/annual-settlements', residentAnnualSettlementsRouter);
app.use('/api/resident/water', residentWaterRouter);
app.use('/api/resident/announcements', residentAnnouncementsRouter);
app.use('/api/resident/tickets', residentTicketsRouter);
app.use('/api/resident', residentMessagesRouter);
app.use('/api/resident', residentRoutes);

// Protect ALL /api/admin/* endpoints (exclusively for manager roles)
app.use('/api/admin', requireAuth, requireRole('admin', 'zarzadca'));
app.use('/api/admin/users', usersRoutes);
app.use('/api/admin/invitations', invitationsRoutes);
app.use('/api/admin', ticketsRoutes);
app.use('/api/admin/rates', ratesRoutes);
app.use('/api/admin/settlements', settlementsRoutes);
app.use('/api/admin/apartments', apartmentsRoutes);
app.use('/api/admin/annual-readings', adminAnnualRouter);
app.use('/api/admin/annual-settlements', adminAnnualSettlementsRouter);
app.use('/api/admin/water', adminWaterRouter);
app.use('/api/admin/announcements', adminAnnouncementsRouter);
app.use('/api/admin/messages', adminMessagesRouter);

// 404 for unknown API routes
app.use('/api', (_req, res) => {
  res.status(404).json({ error: 'Nie znaleziono endpointu API.' });
});

// Global error handler
app.use((err, _req, res, _next) => {
  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'Plik przekracza maksymalny rozmiar 15 MB.' });
  }
  console.error('[API ERROR]', err);
  return res.status(500).json({
    error: 'Wystąpił wewnętrzny błąd serwera.',
  });
});

app.listen(PORT, '0.0.0.0', () => {
  console.log(`[SM Lasowice API] Serwer działa na http://localhost:${PORT} (mailMode=${getMailMode()})`);
});
