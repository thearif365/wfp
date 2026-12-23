import fs from 'node:fs';
import path from 'node:path';
import { LOGIN_ID_PATTERN, normalizeLoginId, passwordProblem } from '@wfp/shared';
import type { DbSecrets } from '../../server/src/database';

/**
 * The desktop app's own settings (not company data). Kept in the Windows user's app folder (desktop.json).
 * Passwords for the computer's own database and the sign-in key are encrypted with Windows (Electron safeStorage)
 * when that is available. A copy of the database passwords is also kept in the data folder (keys.json), so a new
 * installation, or another Windows user, can open data that already exists in that folder.
 */
export type Mode = 'local' | 'remote';

export interface DesktopConfig {
  mode: Mode;
  /** remote: the address of the head-office server (or a computer that keeps the data), e.g. http://192.168.1.10:4320 */
  serverUrl: string;
  /** local: where the database, photos and documents live. */
  dataDir: string;
  /** local: where daily backups go. */
  backupDir: string;
  /** local: a second folder for a copy of every daily backup (USB disk, another disk, OneDrive). '' = none. */
  backupCopyDir: string;
  apiPort: number;
  dbPort: number;
  /** local: other computers on the network may connect. */
  allowNetwork: boolean;
  startWithWindows: boolean;
  /** The app version whose database updates were applied (they run again after an update). */
  appliedVersion: string;
}

export interface Secrets { db: DbSecrets; jwtSecret: string }

export interface Cipher { available(): Promise<boolean>; encrypt(s: string): Promise<Buffer>; decrypt(b: Buffer): Promise<string> }

/** Not the server's 4320 (a developer's own copy uses it too) and not the server kit's database port 54332. */
export const DEFAULT_API_PORT = 4330;
export const DEFAULT_DB_PORT = 54333;
export const DEFAULT_SERVER_PORT = 4320;

export function defaults(documents: string, folderName = 'Workforce and payroll'): DesktopConfig {
  const base = path.join(documents, folderName);
  return {
    mode: 'local', serverUrl: '', dataDir: path.join(base, 'Data'), backupDir: path.join(base, 'Backups'), backupCopyDir: '',
    apiPort: DEFAULT_API_PORT, dbPort: DEFAULT_DB_PORT, allowNetwork: true, startWithWindows: true, appliedVersion: '',
  };
}

interface Stored extends DesktopConfig { secrets?: { enc: 'safe' | 'plain'; value: string } }

export class ConfigStore {
  constructor(private file: string, private cipher: Cipher) {}

  exists() { return fs.existsSync(this.file); }

  async load(): Promise<{ config: DesktopConfig; secrets: Secrets | null } | null> {
    if (!this.exists()) return null;
    const raw = JSON.parse(fs.readFileSync(this.file, 'utf8')) as Stored;
    const { secrets: s, ...config } = raw;
    let secrets: Secrets | null = null;
    if (s) {
      const text = s.enc === 'safe' ? await this.cipher.decrypt(Buffer.from(s.value, 'base64')) : Buffer.from(s.value, 'base64').toString('utf8');
      secrets = JSON.parse(text) as Secrets;
    }
    return { config: { ...defaults(''), ...config }, secrets };
  }

  async save(config: DesktopConfig, secrets: Secrets | null) {
    const out: Stored = { ...config };
    if (secrets) {
      const text = JSON.stringify(secrets);
      out.secrets = (await this.cipher.available())
        ? { enc: 'safe', value: (await this.cipher.encrypt(text)).toString('base64') }
        : { enc: 'plain', value: Buffer.from(text, 'utf8').toString('base64') };
    }
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(out, null, 2));
    fs.renameSync(tmp, this.file);
  }
}

/** keys.json in the data folder: lets a reinstall open the database already there. */
export const keysFile = (dataDir: string) => path.join(dataDir, 'keys.json');

export function readKeys(dataDir: string): Secrets | null {
  try { return JSON.parse(fs.readFileSync(keysFile(dataDir), 'utf8')) as Secrets; } catch { return null; }
}

export function writeKeys(dataDir: string, secrets: Secrets) {
  fs.mkdirSync(dataDir, { recursive: true });
  fs.writeFileSync(keysFile(dataDir), JSON.stringify(secrets, null, 2), { mode: 0o600 });
}

const inside = (a: string, b: string) => {
  const x = path.resolve(a).toLowerCase(), y = path.resolve(b).toLowerCase();
  return x === y || x.startsWith(y + path.sep) || y.startsWith(x + path.sep);
};

/** What the setup screen sends, checked. Returns a plain message for the first problem, or null. */
export function configProblem(c: Partial<DesktopConfig>): string | null {
  if (c.mode !== 'local' && c.mode !== 'remote') return 'Choose where the data is kept.';
  if (c.mode === 'remote') {
    try {
      const u = new URL(String(c.serverUrl ?? ''));
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return 'The server address must start with http:// or https://';
    } catch { return `Type the server address, for example http://192.168.1.10:${DEFAULT_SERVER_PORT}`; }
    return null;
  }
  if (!c.dataDir || !path.isAbsolute(c.dataDir)) return 'Choose a folder for the data.';
  if (!c.backupDir || !path.isAbsolute(c.backupDir)) return 'Choose a folder for the backups.';
  if (inside(c.backupDir, path.join(c.dataDir, 'pgdata'))) return 'The backup folder must not be inside the database folder.';
  if (c.backupCopyDir) {
    if (!path.isAbsolute(c.backupCopyDir)) return 'The second backup folder must be a full folder path, like E:\\Backups.';
    if (inside(c.backupCopyDir, c.backupDir)) return 'The second backup folder must be outside the backup folder, best on another disk.';
  }
  for (const [name, p] of [['program', c.apiPort], ['database', c.dbPort]] as const) {
    if (!Number.isInteger(p) || (p as number) < 1024 || (p as number) > 65535) return `The ${name} port must be a number from 1024 to 65535.`;
  }
  if (c.apiPort === c.dbPort) return 'The program and the database need different ports.';
  return null;
}

/** http://host:port without a trailing slash or path. A bare address gets http:// and the server's port. */
export const cleanServerUrl = (s: string) => {
  const t = s.trim();
  const u = new URL(/^[a-z]+:\/\//i.test(t) ? t : `http://${t}${/:\d+$/.test(t) ? '' : `:${DEFAULT_SERVER_PORT}`}`);
  return `${u.protocol}//${u.host}`;
};

/**
 * The first start on new data: the platform owner (looks after the installation), then the company and its
 * Super Administrator, as on a server. Asked on the setup screen, never saved: used once, then forgotten.
 */
export interface FirstRun {
  platform: { loginId: string; password: string };
  company: { name: string; code: string };
  owner: { name: string; loginId: string; password: string };
}

export function firstRunProblem(f: Partial<FirstRun> | undefined): string | null {
  if (!f?.platform || !f.company || !f.owner) return 'Fill in the platform owner, the company and its Super Administrator.';
  const p = normalizeLoginId(f.platform.loginId ?? ''), o = normalizeLoginId(f.owner.loginId ?? '');
  if (!LOGIN_ID_PATTERN.test(p)) return 'Platform owner User ID: 3 to 30 letters, numbers, dot, dash or underscore.';
  const pp = passwordProblem(f.platform.password ?? '');
  if (pp) return `Platform owner: ${pp}`;
  if (!f.company.name?.trim()) return 'Type the company name.';
  if (!/^[A-Za-z0-9_-]{2,10}$/.test(f.company.code?.trim() ?? '')) return 'Company code: 2 to 10 letters or digits, for example TAMEER.';
  if (!f.owner.name?.trim()) return 'Type the Super Administrator\'s name.';
  if (!LOGIN_ID_PATTERN.test(o)) return 'Super Administrator User ID: 3 to 30 letters, numbers, dot, dash or underscore.';
  if (o === p) return 'The Super Administrator needs a User ID of their own, not the platform owner\'s.';
  const op = passwordProblem(f.owner.password ?? '');
  if (op) return `Super Administrator: ${op}`;
  return null;
}
