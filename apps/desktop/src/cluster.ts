import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { isInitialised } from '../../server/src/database';

/**
 * The computer's own PostgreSQL, started and stopped by the app (no Windows service: it runs while the app runs).
 * The rest (creating the cluster, roles, updates, policies) is the server kit's code (apps/server/src/database.ts),
 * so a desktop and a server set up the database the same way.
 */
export interface DbPaths { bin: string; dataDir: string; logFile: string }

const exe = (bin: string, name: string) => path.join(bin, process.platform === 'win32' ? `${name}.exe` : name);

const running = (p: DbPaths) => spawnSync(exe(p.bin, 'pg_ctl'), ['status', '-D', p.dataDir], { windowsHide: true }).status === 0;

/** Starts PostgreSQL on 127.0.0.1 and waits until it answers. stdio is ignored: pg_ctl's server would otherwise hold the pipe open. */
export async function startCluster(p: DbPaths, port: number) {
  if (running(p)) return;
  fs.mkdirSync(path.dirname(p.logFile), { recursive: true });
  await new Promise<void>((resolve, reject) => {
    const c = spawn(exe(p.bin, 'pg_ctl'), ['start', '-D', p.dataDir, '-l', p.logFile, '-w', '-t', '90', '-o', `-p ${port} -c listen_addresses=127.0.0.1`], { stdio: 'ignore', windowsHide: true });
    c.once('error', reject);
    c.once('exit', (code) => (code === 0 ? resolve() : reject(new Error(`The database did not start (see ${p.logFile}).`))));
  });
}

/** Stops PostgreSQL cleanly (finishes what it is writing, then stops). */
export function stopCluster(p: DbPaths) {
  if (!isInitialised(p.dataDir) || !running(p)) return;
  spawnSync(exe(p.bin, 'pg_ctl'), ['stop', '-D', p.dataDir, '-m', 'fast', '-w', '-t', '60'], { windowsHide: true });
}

/** PostgreSQL's program files when run from source: PG_HOME, else the newest under Program Files. */
export function installedPostgres(): string | null {
  if (process.env.PG_HOME) return process.env.PG_HOME;
  const base = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'PostgreSQL');
  const v = (fs.existsSync(base) ? fs.readdirSync(base) : [])
    .filter((d) => fs.existsSync(path.join(base, d, 'bin', 'initdb.exe')) && fs.existsSync(path.join(base, d, 'bin', 'pg_dump.exe')))
    .sort((a, b) => Number.parseFloat(b) - Number.parseFloat(a))[0];
  return v ? path.join(base, v) : null;
}
