import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Runs the same API a server runs (apps/backend/dist/server.js), with Electron's own Node.js
 * (ELECTRON_RUN_AS_NODE), so nothing else needs installing. The API also serves the web app (WEB_DIR).
 */
export interface ApiOptions {
  backendDir: string;
  webDir: string;
  port: number;
  host: string;
  databaseUrl: string;
  adminUrl: string;
  jwtSecret: string;
  backupDir: string;
  backupCopyDir: string;
  filesDir: string;
  pgDump: string;
  logDir: string;
  /** Usually process.execPath (Electron, run as Node.js). */
  node: string;
}

function baseEnv(o: ApiOptions): NodeJS.ProcessEnv {
  return {
    SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP, PATH: process.env.PATH,
    APPDATA: process.env.APPDATA, LOCALAPPDATA: process.env.LOCALAPPDATA, USERPROFILE: process.env.USERPROFILE,
    ProgramFiles: process.env.ProgramFiles,
    ELECTRON_RUN_AS_NODE: '1',
    NODE_ENV: 'production',
    // An empty settings file name: the API must not read a developer's .env by accident.
    WFP_ENV_FILE: path.join(o.logDir, 'no-settings-file.env'),
    DATABASE_URL: o.databaseUrl,
    DATABASE_URL_ADMIN: o.adminUrl,
    JWT_SECRET: o.jwtSecret,
    BACKUP_DIR: o.backupDir,
    ...(o.backupCopyDir ? { BACKUP_COPY_DIR: o.backupCopyDir } : {}),
    FILES_DIR: o.filesDir,
    PG_DUMP_PATH: o.pgDump,
    WEB_DIR: o.webDir,
    PORT: String(o.port),
    HOST: o.host,
    CORS_ORIGINS: `http://127.0.0.1:${o.port},http://localhost:${o.port}`,
    TRUST_PROXY: 'loopback',
    LOG_LEVEL: 'info',
  };
}

function logStream(dir: string, name: string) {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, name);
  // Keep the log small: start again once it passes 5 MB.
  try { if (fs.statSync(file).size > 5 * 1024 * 1024) fs.renameSync(file, `${file}.old`); } catch { /* none yet */ }
  return fs.openSync(file, 'a');
}

/**
 * Starting data (themes, platform settings, lists for every company). Runs on new data and after each update.
 * Never the demo company. With an owner (first start on new data) the platform owner is made; otherwise left as it is.
 */
export function runSeed(o: ApiOptions, owner: { loginId: string; password: string } | null = null): Promise<void> {
  const out = logStream(o.logDir, 'setup.log');
  return new Promise((resolve, reject) => {
    const c = spawn(o.node, [path.join(o.backendDir, 'dist', 'db', 'seed.js')], {
      cwd: o.backendDir, windowsHide: true, stdio: ['ignore', out, out],
      env: {
        ...baseEnv(o), SEED_DEMO: 'false',
        ...(owner ? { SEED_PLATFORM_OWNER: 'true', SEED_PLATFORM_LOGIN: owner.loginId, SEED_PLATFORM_PASSWORD: owner.password } : { SEED_PLATFORM_OWNER: 'false' }),
      },
    });
    c.once('error', reject);
    c.once('exit', (code) => { fs.closeSync(out); code === 0 ? resolve() : reject(new Error(`Starting data could not be added (see ${path.join(o.logDir, 'setup.log')}).`)); });
  });
}

export class ApiProcess {
  private child: ChildProcess | null = null;
  private stopping = false;
  /** Called when the API stops by itself (not by stop()). */
  onExit: ((code: number | null) => void) | null = null;

  constructor(private o: ApiOptions) {}

  get url() { return `http://127.0.0.1:${this.o.port}`; }

  async start(timeoutMs = 60_000) {
    const out = logStream(this.o.logDir, 'api.log');
    this.stopping = false;
    const child = spawn(this.o.node, [path.join(this.o.backendDir, 'dist', 'server.js')], {
      cwd: this.o.backendDir, windowsHide: true, stdio: ['ignore', out, out], env: baseEnv(this.o),
    });
    this.child = child;
    let exited: number | null | undefined;
    child.once('exit', (code) => {
      exited = code;
      fs.closeSync(out);
      this.child = null;
      if (!this.stopping) this.onExit?.(code);
    });
    const until = Date.now() + timeoutMs;
    while (Date.now() < until) {
      if (exited !== undefined) throw new Error(`The program stopped while starting (see ${path.join(this.o.logDir, 'api.log')}).`);
      try {
        const r = await fetch(`${this.url}/health/ready`);
        if (r.ok) return;
      } catch { /* not listening yet */ }
      await new Promise((r) => setTimeout(r, 300));
    }
    await this.stop();
    throw new Error('The program did not start in time.');
  }

  /** Asks the API to stop; kills it if it has not stopped after a few seconds. */
  stop(): Promise<void> {
    const c = this.child;
    if (!c) return Promise.resolve();
    this.stopping = true;
    return new Promise((resolve) => {
      const t = setTimeout(() => { c.kill('SIGKILL'); }, 5000);
      c.once('exit', () => { clearTimeout(t); resolve(); });
      c.kill(); // On Windows this ends the process at once: the database keeps whatever was committed.
    });
  }
}
