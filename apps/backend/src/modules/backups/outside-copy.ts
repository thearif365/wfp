import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * The outside copy (Phase 10): after the daily run, the backups folder is copied to a second folder
 * (BACKUP_COPY_DIR in the server settings, chosen at setup): another disk, a USB disk, a network folder, or a folder
 * that OneDrive or Google Drive keeps in the cloud. A fire or a broken disk then does not take the backups too.
 *
 * Only our own files are copied (company backups, their photos and documents, whole-database copies), each to the same
 * place under the second folder. New and changed files are copied; nothing there is deleted except daily copies older
 * than the days the platform owner keeps them (the same rule as the backups folder). So an empty or wrong backups
 * folder can never empty the outside copy.
 */
const COMPANY_FILE = /^[A-Za-z0-9_-]{1,40}-(\d{8}-\d{6})-(manual|auto|safety)\.json\.gz$/;
const DUMP_FILE = /^database-(\d{8}-\d{6})-(manual|auto)\.dump$/;
const STORED_FILE = /^[a-f0-9]{64}$/;
const ID = /^[0-9a-f-]{36}$/;

const timeOf = (t: string) => Date.parse(`${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}T${t.slice(9, 11)}:${t.slice(11, 13)}:${t.slice(13, 15)}Z`);
const names = (dir: string) => fs.readdir(dir).catch(() => [] as string[]);

/** Relative paths of our own files under the backups folder. */
async function ownFiles(root: string) {
  const out: string[] = [];
  for (const n of await names(path.join(root, 'database'))) if (DUMP_FILE.test(n)) out.push(path.join('database', n));
  for (const id of (await names(path.join(root, 'companies'))).filter((d) => ID.test(d))) {
    for (const n of await names(path.join(root, 'companies', id))) if (COMPANY_FILE.test(n)) out.push(path.join('companies', id, n));
    for (const n of await names(path.join(root, 'companies', id, 'files'))) if (STORED_FILE.test(n)) out.push(path.join('companies', id, 'files', n));
  }
  return out;
}

export interface CopyResult { dir: string; copied: number; removed: number }

export async function copyOutside(root: string, dest: string, keepDays: number): Promise<CopyResult> {
  if (path.resolve(dest).toLowerCase().startsWith(path.resolve(root).toLowerCase() + path.sep) || path.resolve(dest).toLowerCase() === path.resolve(root).toLowerCase()) {
    throw new Error('The second folder is inside the backups folder. Pick a folder on another disk.');
  }
  await fs.mkdir(dest, { recursive: true });
  let copied = 0;
  for (const rel of await ownFiles(root)) {
    const from = path.join(root, rel), to = path.join(dest, rel);
    const [a, b] = await Promise.all([fs.stat(from).catch(() => null), fs.stat(to).catch(() => null)]);
    if (!a?.isFile() || (b && b.size === a.size)) continue;
    await fs.mkdir(path.dirname(to), { recursive: true });
    await fs.copyFile(from, `${to}.part`);
    await fs.rename(`${to}.part`, to);
    copied += 1;
  }
  // Old daily copies, by the time in their name: as in the backups folder.
  let removed = 0;
  if (keepDays > 0) {
    const cutoff = Date.now() - keepDays * 86_400_000;
    for (const rel of await ownFiles(dest)) {
      const m = DUMP_FILE.exec(path.basename(rel)) ?? COMPANY_FILE.exec(path.basename(rel));
      if (m && m[2] === 'auto' && timeOf(m[1]) < cutoff) { await fs.unlink(path.join(dest, rel)).catch(() => undefined); removed += 1; }
    }
  }
  return { dir: dest, copied, removed };
}
