import express from 'express';
import { requireAuth } from './auth.js';
import {
  clearDevOutbox,
  getDevOutboxMessages,
  getMailMode,
  isDevOutboxEnabled,
} from './mailer.js';
import { loadStore } from './store.js';
import authRoutes from './routes/auth.js';
import usersRoutes from './routes/users.js';
import invitationsRoutes from './routes/invitations.js';
import ticketsRoutes from './routes/tickets.js';
import ratesRoutes from './routes/rates.js';
import settlementsRoutes from './routes/settlements.js';

const PORT = Number.parseInt(process.env.PORT || '3001', 10);

// Initialize & migrate persistent store and signing secret on startup
loadStore();

const app = express();
app.disable('x-powered-by');
app.use(express.json({ limit: '5mb' }));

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

// Auth endpoints
app.use('/api/auth', authRoutes);

// Protect ALL /api/admin/* endpoints
app.use('/api/admin', requireAuth);
app.use('/api/admin/users', usersRoutes);
app.use('/api/admin/invitations', invitationsRoutes);
app.use('/api/admin', ticketsRoutes);
app.use('/api/admin/rates', ratesRoutes);
app.use('/api/admin/settlements', settlementsRoutes);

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
