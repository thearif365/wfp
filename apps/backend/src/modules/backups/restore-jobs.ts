import type { DbCtx } from '../../db/prisma';
import { AppError } from '../../utils/errors';
import { logger } from '../../utils/logger';
import { checkRestore, restoreFile, type RestoreResult } from './backups.service';

/**
 * Company restores run in the background (Phase 10). A large company takes about two minutes, longer than a
 * Cloudflare Tunnel or a browser waits for one answer (about 100 seconds), so the request only checks the file and
 * starts the work; the Backups page then asks every few seconds how it is going.
 *
 * Kept in this API's memory: one restore per company at a time. If the API stops part-way, the restore's single
 * transaction is rolled back (the company is as it was) and the state is gone; the page then shows nothing running.
 */
export interface RestoreJob {
  status: 'running' | 'done' | 'failed';
  startedAt: string;
  finishedAt: string | null;
  result: RestoreResult | null;
  error: string | null;
}

const jobs = new Map<string, RestoreJob>();

export const restoreJob = (companyId: string): RestoreJob | null => jobs.get(companyId) ?? null;

function refuseIfRunning(companyId: string) {
  if (jobs.get(companyId)?.status === 'running') throw new AppError(409, 'restore_running', 'A restore of this company is already running. Wait until it finishes.');
}

/** Checks the file now (wrong company, not a backup: a message at once), then restores without waiting. */
export function startRestore(ctx: DbCtx, companyId: string, bytes: Buffer): RestoreJob {
  refuseIfRunning(companyId);
  const f = checkRestore(companyId, bytes);
  const job: RestoreJob = { status: 'running', startedAt: new Date().toISOString(), finishedAt: null, result: null, error: null };
  jobs.set(companyId, job);
  restoreFile(ctx, companyId, f).then(
    (r) => { job.status = 'done'; job.result = r; job.finishedAt = new Date().toISOString(); },
    (e: unknown) => {
      logger.error({ err: e, company: companyId }, 'company restore failed');
      job.status = 'failed';
      job.finishedAt = new Date().toISOString();
      job.error = e instanceof AppError ? e.message : 'The restore stopped with an error, so nothing was changed: the data is as it was. The API log has the details.';
    },
  );
  return job;
}

/** The same, waiting for the end (scripts and tests: ?wait=true). */
export async function restoreNow(ctx: DbCtx, companyId: string, bytes: Buffer): Promise<RestoreResult> {
  refuseIfRunning(companyId);
  const f = checkRestore(companyId, bytes);
  const job: RestoreJob = { status: 'running', startedAt: new Date().toISOString(), finishedAt: null, result: null, error: null };
  jobs.set(companyId, job);
  try {
    job.result = await restoreFile(ctx, companyId, f);
    job.status = 'done';
    return job.result;
  } catch (e) {
    job.status = 'failed';
    job.error = e instanceof AppError ? e.message : 'The restore stopped with an error.';
    throw e;
  } finally {
    job.finishedAt = new Date().toISOString();
  }
}

/** Test helper: wait until no restore of the company is running. */
export async function settled(companyId: string, ms = 600_000) {
  const until = Date.now() + ms;
  while (jobs.get(companyId)?.status === 'running' && Date.now() < until) await new Promise((r) => setTimeout(r, 100));
  return restoreJob(companyId);
}
