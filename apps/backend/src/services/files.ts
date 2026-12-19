import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { env, repoRoot } from '../config/env';
import { AppError, notFound } from '../utils/errors';
import { pictureType } from './image-check';

/**
 * Photos and documents on disk: FILES_DIR/<company id>/<SHA-256 of the content>. Never inside the web folder: the API reads a
 * file only after checking the rights to the record it belongs to. A file named by its content never changes, so the
 * same picture is kept once, and a backup only copies what it does not have yet.
 * Deleting a document deletes its row; the content goes with the next daily backup run (sweepFiles), never under a running save.
 */
export const filesRoot = () => path.resolve(
  process.env.FILES_DIR || env.FILES_DIR || (env.NODE_ENV === 'test' ? path.join(os.tmpdir(), 'wfp-test-files') : path.join(repoRoot, 'files')));
export const companyFiles = (companyId: string) => path.join(filesRoot(), companyId);

const HASH = /^[0-9a-f]{64}$/;
/** Also guards against a path hidden in a tampered backup file. */
function within(dir: string, hash: string) {
  if (!HASH.test(hash)) throw notFound('File');
  return path.join(dir, hash);
}

export const FILE_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] as const;
export type FileType = (typeof FILE_TYPES)[number];
/** What the bytes really are, whatever the name says; null = not a kind we keep. */
export function fileType(b: Buffer): FileType | null {
  if (b.subarray(0, 1024).includes('%PDF-')) return 'application/pdf';
  const picture = pictureType(b);
  return picture ? `image/${picture}` : null;
}

async function put(to: string, write: (tmp: string) => Promise<void>) {
  // A temporary name first, so a half-written file never counts as the file.
  const tmp = `${to}.${crypto.randomBytes(6).toString('hex')}.part`;
  try { await write(tmp); await fs.rename(tmp, to); } catch (e) { await fs.rm(tmp, { force: true }); throw e; }
}
const exists = (file: string) => fs.stat(file).then((s) => s.isFile(), () => false);

export async function saveFile(companyId: string, bytes: Buffer) {
  const sha256 = crypto.createHash('sha256').update(bytes).digest('hex');
  const dir = companyFiles(companyId);
  const to = path.join(dir, sha256);
  await fs.mkdir(dir, { recursive: true });
  // Already there: mark it as new, so the sweep leaves it alone until this save is complete.
  if (await exists(to)) await fs.utimes(to, new Date(), new Date());
  else await put(to, (tmp) => fs.writeFile(tmp, bytes));
  return { sha256, size: bytes.length };
}

export const readStored = (companyId: string, hash: string) =>
  fs.readFile(within(companyFiles(companyId), hash)).catch(() => { throw new AppError(404, 'file_missing', 'This file is missing on the server. Ask your administrator to bring it back from a backup.'); });

/** Copies the files that `to` does not have yet. Returns how many could not be found. */
export async function copyMissing(from: string, to: string, hashes: Iterable<string>) {
  let missing = 0;
  await fs.mkdir(to, { recursive: true });
  for (const hash of new Set(hashes)) {
    const target = within(to, hash);
    if (await exists(target)) continue;
    const source = within(from, hash);
    if (await exists(source)) await put(target, (tmp) => fs.copyFile(source, tmp));
    else missing += 1;
  }
  return missing;
}

/** After a company is deleted. */
export async function removeCompanyFiles(companyId: string) {
  if (/^[0-9a-f-]{36}$/i.test(companyId)) await fs.rm(companyFiles(companyId), { recursive: true, force: true });
}

const DAY = 86_400_000;
/** Removes content no record uses any more. Files from the last day stay: their record may still be on its way. */
export async function sweepFiles(companyId: string, used: Set<string>, now = Date.now()) {
  const dir = companyFiles(companyId);
  let removed = 0;
  for (const name of await fs.readdir(dir).catch(() => [] as string[])) {
    if (used.has(name) || !(HASH.test(name) || name.endsWith('.part'))) continue;
    const st = await fs.stat(path.join(dir, name)).catch(() => null);
    if (!st?.isFile() || now - st.mtimeMs < DAY) continue;
    await fs.rm(path.join(dir, name), { force: true });
    removed += 1;
  }
  return removed;
}
