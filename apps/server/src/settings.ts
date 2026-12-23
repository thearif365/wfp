import fs from 'node:fs';
import path from 'node:path';
import { appUrl, migratorUrl, newDbSecrets, newSecret, type DbSecrets } from './database';

/**
 * The server install's own files (C:\WorkforcePayroll by default). Pure functions: what each file says.
 *
 *   app\        the program (API, web app, database updates, manage.js)      replaced by each update
 *   runtime\    Node.js and PostgreSQL                                       replaced by each update (PostgreSQL only within a major version)
 *   tools\      service wrapper (WinSW), Caddy, Cloudflare Tunnel            replaced by each update
 *   config\     server.env (the API's settings), database.env (database owner passwords)   kept
 *   data\pgdata the database                                                 kept
 *   data\files  employee photos and documents                                kept
 *   backups\    daily and manual backups                                     kept
 *   logs\       API, Caddy and update logs                                   kept
 *
 * The product's name is not written here: the program shows the name set on the platform branding page.
 */
export type Access = 'lan' | 'caddy' | 'tunnel';

export interface ServerOptions {
  installDir: string;
  backupDir: string;
  /** A second folder for a copy of every daily backup (another disk, USB, network or cloud-synced folder). '' = none. */
  backupCopyDir: string;
  port: number;
  dbPort: number;
  access: Access[];
  /** caddy: the public name, e.g. payroll.example.com */
  domain?: string;
}

export const DEFAULT_INSTALL_DIR = 'C:\\WorkforcePayroll';
export const DEFAULT_PORT = 4320;
/** Not PostgreSQL's usual 5432, so an existing PostgreSQL on the server is left alone. */
export const DEFAULT_DB_PORT = 54332;
export const SERVICE = { db: 'WFPDB', api: 'WFPAPI', caddy: 'WFPCaddy', tunnel: 'Cloudflared' } as const;

export const paths = (installDir: string) => ({
  app: path.join(installDir, 'app'),
  backend: path.join(installDir, 'app', 'backend'),
  web: path.join(installDir, 'app', 'web'),
  migrations: path.join(installDir, 'app', 'database', 'migrations'),
  policies: path.join(installDir, 'app', 'database', 'policies'),
  node: path.join(installDir, 'runtime', 'node', 'node.exe'),
  pgBin: path.join(installDir, 'runtime', 'pgsql', 'bin'),
  tools: path.join(installDir, 'tools'),
  config: path.join(installDir, 'config'),
  serverEnv: path.join(installDir, 'config', 'server.env'),
  databaseEnv: path.join(installDir, 'config', 'database.env'),
  pgData: path.join(installDir, 'data', 'pgdata'),
  files: path.join(installDir, 'data', 'files'),
  logs: path.join(installDir, 'logs'),
  caddyfile: path.join(installDir, 'config', 'Caddyfile'),
  caddyData: path.join(installDir, 'data', 'caddy'),
});

/** KEY=value lines (values never quoted: secrets are base64url, paths have no line breaks). */
export function renderEnv(values: Record<string, string>, header: string) {
  return `# ${header}\n${Object.entries(values).map(([k, v]) => `${k}=${v}`).join('\n')}\n`;
}

export function parseEnv(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const raw of text.replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const i = line.indexOf('=');
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return out;
}

export const readEnvFile = (file: string) => parseEnv(fs.readFileSync(file, 'utf8'));

export interface Secrets { db: DbSecrets; jwtSecret: string }
export const newSecrets = (): Secrets => ({ db: newDbSecrets(), jwtSecret: newSecret(48) });

/** The API's settings file. Origins: the browser addresses people use (CORS only matters for other origins). */
export function serverEnv(o: ServerOptions, s: Secrets) {
  const p = paths(o.installDir);
  const origins = [`http://localhost:${o.port}`, ...(o.domain ? [`https://${o.domain}`] : [])];
  return renderEnv({
    NODE_ENV: 'production',
    PORT: String(o.port),
    HOST: '0.0.0.0',
    DATABASE_URL: appUrl(s.db, o.dbPort),
    DATABASE_URL_ADMIN: migratorUrl(s.db, o.dbPort),
    JWT_SECRET: s.jwtSecret,
    CORS_ORIGINS: origins.join(','),
    WEB_DIR: p.web,
    BACKUP_DIR: o.backupDir,
    ...(o.backupCopyDir ? { BACKUP_COPY_DIR: o.backupCopyDir } : {}),
    FILES_DIR: p.files,
    PG_DUMP_PATH: path.join(p.pgBin, 'pg_dump.exe'),
    TRUST_PROXY: 'loopback',
    LOG_LEVEL: 'info',
  }, 'Server settings. Keep this file private: it holds the database passwords and the sign-in key.');
}

/**
 * Running setup again may change where backups go and the second folder; the passwords and everything else stay.
 * Returns the file's new text, or null when nothing changes.
 */
export function withBackupFolders(text: string, backupDir: string | undefined, backupCopyDir: string | undefined) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  const set = (key: string, value: string | undefined) => {
    if (value === undefined) return;
    const i = lines.findIndex((l) => l.startsWith(`${key}=`));
    if (value === '') { if (i >= 0) lines.splice(i, 1); return; }
    if (i >= 0) lines[i] = `${key}=${value}`;
    else { const end = lines.length && lines[lines.length - 1] === '' ? lines.length - 1 : lines.length; lines.splice(end, 0, `${key}=${value}`); }
  };
  set('BACKUP_DIR', backupDir);
  set('BACKUP_COPY_DIR', backupCopyDir);
  const out = lines.join('\n');
  return out === text.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n') ? null : out;
}

/** Only for setup and updates (creating roles); the API never reads it. */
export function databaseEnv(o: ServerOptions, s: Secrets) {
  return renderEnv({
    DB_PORT: String(o.dbPort),
    PG_SUPER_PASSWORD: s.db.superPassword,
    MIGRATOR_PASSWORD: s.db.migratorPassword,
    APP_PASSWORD: s.db.appPassword,
  }, 'Database owner passwords. Used only by setup and update. Keep this file private.');
}

export function secretsFromFiles(serverEnvFile: string, databaseEnvFile: string): { secrets: Secrets; dbPort: number } {
  const srv = readEnvFile(serverEnvFile);
  const db = readEnvFile(databaseEnvFile);
  return {
    secrets: { db: { superPassword: db.PG_SUPER_PASSWORD, migratorPassword: db.MIGRATOR_PASSWORD, appPassword: db.APP_PASSWORD }, jwtSecret: srv.JWT_SECRET },
    dbPort: Number(db.DB_PORT),
  };
}

/** Added to postgresql.conf: this computer only, logs kept in the data folder. */
export function postgresConf(dbPort: number) {
  return [
    '',
    '# Workforce and payroll server',
    `port = ${dbPort}`,
    "listen_addresses = '127.0.0.1'",
    'logging_collector = on',
    "log_directory = 'log'",
    "log_filename = 'postgresql-%a.log'",
    'log_truncate_on_rotation = on',
    'log_rotation_age = 1d',
    '',
  ].join('\n');
}

const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** WinSW service definition for the API (runs Node.js with the API, restarts it if it stops). */
export function apiServiceXml(installDir: string, product: string) {
  const p = paths(installDir);
  return `<service>
  <id>${SERVICE.api}</id>
  <name>${xml(product)} (program)</name>
  <description>${xml(product)}: the program and its screens. Needs ${SERVICE.db}.</description>
  <executable>${xml(p.node)}</executable>
  <arguments>"${xml(path.join(p.backend, 'dist', 'server.js'))}"</arguments>
  <workingdirectory>${xml(p.backend)}</workingdirectory>
  <env name="WFP_ENV_FILE" value="${xml(p.serverEnv)}"/>
  <depend>${SERVICE.db}</depend>
  <startmode>Automatic</startmode>
  <onfailure action="restart" delay="10 sec"/>
  <onfailure action="restart" delay="30 sec"/>
  <onfailure action="restart" delay="60 sec"/>
  <resetfailure>1 hour</resetfailure>
  <stoptimeout>15 sec</stoptimeout>
  <logpath>${xml(p.logs)}</logpath>
  <log mode="roll-by-size">
    <sizeThreshold>10240</sizeThreshold>
    <keepFiles>8</keepFiles>
  </log>
</service>
`;
}

/** WinSW service definition for Caddy (HTTPS in front of the API). */
export function caddyServiceXml(installDir: string, product: string) {
  const p = paths(installDir);
  return `<service>
  <id>${SERVICE.caddy}</id>
  <name>${xml(product)} (HTTPS)</name>
  <description>${xml(product)}: HTTPS for the internet address, in front of ${SERVICE.api}.</description>
  <executable>${xml(path.join(p.tools, 'caddy.exe'))}</executable>
  <arguments>run --config "${xml(p.caddyfile)}" --adapter caddyfile</arguments>
  <workingdirectory>${xml(p.tools)}</workingdirectory>
  <env name="XDG_DATA_HOME" value="${xml(p.caddyData)}"/>
  <env name="XDG_CONFIG_HOME" value="${xml(p.caddyData)}"/>
  <startmode>Automatic</startmode>
  <onfailure action="restart" delay="10 sec"/>
  <onfailure action="restart" delay="60 sec"/>
  <resetfailure>1 hour</resetfailure>
  <logpath>${xml(p.logs)}</logpath>
  <log mode="roll-by-size">
    <sizeThreshold>10240</sizeThreshold>
    <keepFiles>4</keepFiles>
  </log>
</service>
`;
}

/** Caddy fetches and renews the certificate for the domain by itself (ports 80 and 443 must reach this computer). */
export function caddyfile(domain: string, port: number) {
  return `# HTTPS for ${domain}
${domain} {
\tencode gzip
\treverse_proxy 127.0.0.1:${port}
}
`;
}

/** A domain name Caddy can get a certificate for (no scheme, no path, at least one dot). */
export function domainProblem(d: string | undefined): string | null {
  if (!d) return 'Type the internet address (domain), for example payroll.example.com';
  if (!/^(?=.{4,253}$)([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,}$/i.test(d)) return `"${d}" is not a domain name. Type it like payroll.example.com (no http://, no slash).`;
  return null;
}

/** The second backup folder must not be inside the backups folder (a broken disk would take both). */
export function copyDirProblem(backupDir: string, copyDir: string): string | null {
  if (!copyDir) return null;
  if (!path.isAbsolute(copyDir)) return `"${copyDir}" is not a full folder path. Type it like E:\\Backups or \\\\server\\share\\backups.`;
  const a = path.resolve(backupDir).toLowerCase(), b = path.resolve(copyDir).toLowerCase();
  if (b === a || b.startsWith(a + path.sep) || a.startsWith(b + path.sep)) return 'The second backup folder must be outside the backups folder, best on another disk.';
  return null;
}

/** Name used by the app's backup list for a whole-database copy (backups/database/database-YYYYMMDD-HHMMSS-manual.dump). */
export function dumpName(d = new Date()) {
  const t = d.toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  return `database-${t}-manual.dump`;
}
