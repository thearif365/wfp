import { createApp } from './app';
import { env } from './config/env';
import { prisma } from './db/prisma';
import { startBackupScheduler } from './modules/backups/database-backups';
import { startNotificationScheduler } from './modules/notifications/notifications.service';
import { logger } from './utils/logger';

const server = env.HOST
  ? createApp().listen(env.PORT, env.HOST, () => logger.info(`API listening on ${env.HOST}:${env.PORT}`))
  : createApp().listen(env.PORT, () => logger.info(`API listening on :${env.PORT}`));
// Daily backups (Phase 9): checks every minute whether the platform's backup time has come.
startBackupScheduler();
// Notifications (Phase 4): overdue attendance sheets, old notifications removed, other channels sent; every five minutes.
startNotificationScheduler();

function shutdown(signal: string) {
  logger.info(`${signal} received, shutting down`);
  server.close(async () => { await prisma.$disconnect(); process.exit(0); });
  setTimeout(() => process.exit(1), 10_000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));
