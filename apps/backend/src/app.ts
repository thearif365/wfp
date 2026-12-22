import fs from 'node:fs';
import path from 'node:path';
import cors from 'cors';
import express from 'express';
import rateLimit from 'express-rate-limit';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { corsOrigins, env } from './config/env';
import { prisma } from './db/prisma';
import { errorHandler, notFoundHandler } from './middleware/error';
import { attendanceRouter } from './modules/attendance/attendance.routes';
import { leaveRouter } from './modules/leave/leave.routes';
import { medicalRouter } from './modules/medical/medical.routes';
import { payrollRouter } from './modules/payroll/payroll.routes';
import { notificationsRouter } from './modules/notifications/notifications.routes';
import { calendarRouter } from './modules/calendar/calendar.routes';
import { listsRouter } from './modules/lists/lists.routes';
import { rulesRouter } from './modules/rules/rules.routes';
import { settingsRouter } from './modules/settings/settings.routes';
import { backupsRouter } from './modules/backups/backups.routes';
import { authRouter } from './modules/auth/auth.routes';
import { companyRouter } from './modules/company/company.routes';
import { employeesRouter } from './modules/employees/employees.routes';
import { projectsRouter } from './modules/projects/projects.routes';
import { metaRouter } from './modules/meta/meta.routes';
import { platformRouter } from './modules/platform/platform.routes';
import { searchRouter } from './modules/search/search.routes';
import { reportsRouter } from './modules/reports/reports.routes';
import { openapi } from './openapi';
import { logger } from './utils/logger';

/** /api/docs: on while developing, off on installed copies (production) unless API_DOCS=true. */
export const apiDocsShown = (nodeEnv: string, flag?: string) => (flag ?? (nodeEnv === 'production' ? 'false' : 'true')) === 'true';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  // Behind Caddy or a Cloudflare tunnel every request comes from this computer: take the real address from the proxy
  // (sign-in limits are per person, not shared by everyone). Only a proxy on this computer is believed.
  app.set('trust proxy', env.TRUST_PROXY === 'false' ? false : env.TRUST_PROXY);
  app.use(helmet({
    contentSecurityPolicy: {
      directives: {
        // Pictures: logos and photos are data URLs; PDFs are made as blob URLs.
        'img-src': ["'self'", 'data:', 'blob:'],
        // Served over plain http on the office network: do not ask the browser to switch to https.
        'upgrade-insecure-requests': null,
      },
    },
    // No https on the office network: HSTS would only confuse browsers.
    strictTransportSecurity: false,
  }));
  // Reached over the internet (through Caddy or a Cloudflare tunnel on this computer): always https. A plain-http request
  // that came through the proxy is sent to the https address, and browsers are told to use https from then on.
  // Direct use on the office network (http://<computer>:4320, no proxy) is left as it is.
  app.use((req, res, next) => {
    const viaProxy = !!req.headers['x-forwarded-proto'] && req.app.get('trust proxy fn')(req.socket.remoteAddress ?? '', 0);
    if (viaProxy && !req.secure && req.hostname) {
      if (req.method === 'GET' || req.method === 'HEAD') return res.redirect(308, `https://${req.hostname}${req.originalUrl}`);
      return res.status(403).json({ error: { code: 'https_required', message: 'Use the https address.' } });
    }
    if (req.secure) res.setHeader('Strict-Transport-Security', 'max-age=15552000');
    next();
  });
  app.use(cors({ origin: (o, cb) => cb(null, !o || corsOrigins.includes(o)), credentials: true }));
  app.use(pinoHttp({ logger, autoLogging: { ignore: (r) => !!r.url?.startsWith('/health') } }));
  app.use(express.json({ limit: '1mb' }));
  if (env.NODE_ENV !== 'test') app.use('/api', rateLimit({ windowMs: 60_000, limit: 600, standardHeaders: true, legacyHeaders: false }));

  // Health checks (used by the web app's status line and by deployment scripts).
  app.get('/health/live', (_req, res) => res.json({ status: 'ok' }));
  app.get('/health/ready', async (_req, res) => {
    try { await prisma.$queryRaw`SELECT 1`; res.json({ status: 'ready' }); }
    catch { res.status(503).json({ status: 'database_unavailable' }); }
  });

  // The API description is for developers: hidden on installed copies unless API_DOCS=true.
  if (apiDocsShown(env.NODE_ENV, env.API_DOCS)) app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(openapi));

  // Routers. Each phase mounts its modules here.
  app.use('/api/v1', metaRouter);
  app.use('/api/v1/auth', authRouter);
  app.use('/api/v1/platform', platformRouter);
  app.use('/api/v1', companyRouter);
  app.use('/api/v1', projectsRouter);
  app.use('/api/v1', employeesRouter);
  app.use('/api/v1', listsRouter);
  app.use('/api/v1', rulesRouter);
  app.use('/api/v1', calendarRouter);
  app.use('/api/v1', attendanceRouter);
  app.use('/api/v1', leaveRouter);
  app.use('/api/v1', medicalRouter);
  app.use('/api/v1', payrollRouter);
  app.use('/api/v1', notificationsRouter);
  app.use('/api/v1', settingsRouter);
  app.use('/api/v1', backupsRouter);
  app.use('/api/v1', searchRouter);
  app.use('/api/v1', reportsRouter);

  // The web app itself (desktop and production installs): files from WEB_DIR, and index.html for its own routes.
  const web = process.env.WEB_DIR || env.WEB_DIR;
  const webDir = web && path.resolve(web);
  if (webDir && fs.existsSync(path.join(webDir, 'index.html'))) {
    app.use(express.static(webDir, { index: false, maxAge: '1h', setHeaders: (res, file) => { if (/[\\/]assets[\\/]/.test(file)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable'); else if (/[\\/]sw\.js$/.test(file)) res.setHeader('Cache-Control', 'no-cache'); } }));
    app.get(/^\/(?!api\/|health\/).*/, (_req, res) => { res.setHeader('Cache-Control', 'no-cache'); res.sendFile(path.join(webDir, 'index.html')); });
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
