import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LOGIN_ID_PATTERN, normalizeLoginId, passwordProblem } from '@wfp/shared';
import { DB_NAME, MIGRATOR, applyPolicies, ensureRolesAndDatabase, initCluster, isInitialised, migrate, migratorUrl, portInUse } from './database';
import {
  DEFAULT_DB_PORT, DEFAULT_PORT, SERVICE, apiServiceXml, caddyServiceXml, caddyfile, copyDirProblem, databaseEnv, domainProblem, dumpName,
  newSecrets, paths, postgresConf, readEnvFile, secretsFromFiles, serverEnv, withBackupFolders, type Access, type ServerOptions,
} from './settings';

/**
 * The server kit's helper (app\manage.js), run with the bundled Node.js by setup.ps1 and update.ps1.
 * It does everything that needs no Windows admin rights; the PowerShell scripts do services, firewall and folder rights.
 *
 *   init      settings files, the database folder, service definitions          (setup; safe to run again)
 *   db-setup  roles, database, updates, policies, starting data (+ first owner)   (setup; needs the database running)
 *   db-update the same without a new owner                                       (update, setup again)
 *   backup    a whole-database copy into backups\database                       (update, before anything changes)
 *   wait      waits until the API answers                                        (setup, update)
 *   info      the addresses people use                                           (setup, update)
 * Every command prints one line of JSON at the end ({ ok, ... }) for the scripts, and exits 1 on a problem.
 * Never prints a password or a connection string.
 */

type Args = Record<string, string>;

function parseArgs(argv: string[]): { cmd: string; args: Args } {
  const [cmd = '', ...rest] = argv;
  const args: Args = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (!a.startsWith('--')) throw new Error(`Unknown argument ${a}`);
    const next = rest[i + 1];
    if (next === undefined || next.startsWith('--')) args[a.slice(2)] = 'true';
    else { args[a.slice(2)] = next; i++; }
  }
  return { cmd, args };
}

const installDirOf = (args: Args) => path.resolve(args['install-dir'] || path.join(__dirname, '..'));
const say = (s: string) => process.stderr.write(`${s}\n`);
const writePrivate = (file: string, text: string) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, text, { encoding: 'utf8', mode: 0o600 }); };

/** The name shown on the Windows services: version.json of the kit (the program itself shows the platform branding). */
function productName(installDir: string) {
  try { return String(JSON.parse(fs.readFileSync(path.join(installDir, 'version.json'), 'utf8')).product || '') || 'Workforce and payroll'; }
  catch { return 'Workforce and payroll'; }
}

function options(args: Args): ServerOptions {
  const installDir = installDirOf(args);
  const access = (args.access || 'lan').split(',').map((s) => s.trim()).filter(Boolean) as Access[];
  for (const a of access) if (!['lan', 'caddy', 'tunnel'].includes(a)) throw new Error(`Unknown access "${a}" (lan, caddy, tunnel).`);
  if (!access.includes('lan')) access.unshift('lan');
  const o: ServerOptions = {
    installDir,
    backupDir: path.resolve(args['backup-dir'] || path.join(installDir, 'backups')),
    // 'none' (or nothing after it): no second folder
    backupCopyDir: args['backup-copy-dir'] && !['true', 'none'].includes(args['backup-copy-dir']) ? path.resolve(args['backup-copy-dir']) : '',
    port: Number(args.port || DEFAULT_PORT),
    dbPort: Number(args['db-port'] || DEFAULT_DB_PORT),
    access,
    domain: args.domain?.trim().toLowerCase() || undefined,
  };
  for (const [name, p] of [['program', o.port], ['database', o.dbPort]] as const) {
    if (!Number.isInteger(p) || p < 1024 || p > 65535) throw new Error(`The ${name} port must be a number from 1024 to 65535.`);
  }
  if (o.port === o.dbPort) throw new Error('The program and the database need different ports.');
  if (access.includes('caddy')) { const d = domainProblem(o.domain); if (d) throw new Error(d); }
  const c = copyDirProblem(o.backupDir, o.backupCopyDir);
  if (c) throw new Error(c);
  return o;
}

/** Settings and database folder. Existing settings are kept (their passwords match the database already there). */
async function init(args: Args) {
  const o = options(args);
  const p = paths(o.installDir);
  for (const d of [p.config, p.logs, o.backupDir, p.files, path.dirname(p.pgData)]) fs.mkdirSync(d, { recursive: true });

  let created = false;
  if (!fs.existsSync(p.serverEnv) || !fs.existsSync(p.databaseEnv)) {
    if (isInitialised(p.pgData)) throw new Error(`There is a database in ${p.pgData} but its settings (config\\server.env, config\\database.env) are missing. Restore them, or move that folder away.`);
    if (await portInUse(o.dbPort)) throw new Error(`Port ${o.dbPort} is used by another program. Run setup again with -DbPort and a free port.`);
    const s = newSecrets();
    writePrivate(p.databaseEnv, databaseEnv(o, s));
    writePrivate(p.serverEnv, serverEnv(o, s));
    created = true;
  } else {
    say('Settings already there: kept.');
    // Setup run again may move the backups or add (or remove) the second folder.
    const changed = withBackupFolders(fs.readFileSync(p.serverEnv, 'utf8'),
      args['backup-dir'] ? o.backupDir : undefined, args['backup-copy-dir'] !== undefined ? o.backupCopyDir : undefined);
    if (changed !== null) { writePrivate(p.serverEnv, changed); say('Backup folders changed.'); }
  }
  const { secrets, dbPort } = secretsFromFiles(p.serverEnv, p.databaseEnv);

  let initialised = false;
  if (!isInitialised(p.pgData)) {
    say('Creating the database folder…');
    initCluster(p.pgBin, p.pgData, secrets.db);
    fs.appendFileSync(path.join(p.pgData, 'postgresql.conf'), postgresConf(dbPort));
    initialised = true;
  }

  const product = productName(o.installDir);
  fs.mkdirSync(p.tools, { recursive: true });
  fs.writeFileSync(path.join(p.tools, `${SERVICE.api}.xml`), apiServiceXml(o.installDir, product));
  const env = readEnvFile(p.serverEnv);
  if (o.access.includes('caddy') && o.domain) {
    fs.mkdirSync(p.caddyData, { recursive: true });
    fs.writeFileSync(p.caddyfile, caddyfile(o.domain, Number(env.PORT)));
    fs.writeFileSync(path.join(p.tools, `${SERVICE.caddy}.xml`), caddyServiceXml(o.installDir, product));
  }
  if (env.BACKUP_COPY_DIR) fs.mkdirSync(env.BACKUP_COPY_DIR, { recursive: true });
  return { created, initialised, port: Number(env.PORT), dbPort, pgData: p.pgData, backupDir: env.BACKUP_DIR, backupCopyDir: env.BACKUP_COPY_DIR || null };
}

function seed(installDir: string, owner: { loginId: string; password: string } | null): Promise<void> {
  const p = paths(installDir);
  const log = fs.openSync(path.join(p.logs, 'setup.log'), 'a');
  return new Promise((resolve, reject) => {
    const c = spawn(process.execPath, [path.join(p.backend, 'dist', 'db', 'seed.js')], {
      cwd: p.backend, windowsHide: true, stdio: ['ignore', log, log],
      env: {
        SystemRoot: process.env.SystemRoot, TEMP: process.env.TEMP, TMP: process.env.TMP, PATH: process.env.PATH,
        WFP_ENV_FILE: p.serverEnv, SEED_DEMO: 'false',
        ...(owner ? { SEED_PLATFORM_OWNER: 'true', SEED_PLATFORM_LOGIN: owner.loginId, SEED_PLATFORM_PASSWORD: owner.password } : { SEED_PLATFORM_OWNER: 'false' }),
      },
    });
    c.once('error', reject);
    c.once('exit', (code) => { fs.closeSync(log); code === 0 ? resolve() : reject(new Error(`Starting data could not be added (see ${path.join(p.logs, 'setup.log')}).`)); });
  });
}

/** Roles, database, updates, policies, starting data. With an owner (first setup) the platform owner is created. */
async function dbSetup(args: Args, withOwner: boolean) {
  const installDir = installDirOf(args);
  const p = paths(installDir);
  const { secrets, dbPort } = secretsFromFiles(p.serverEnv, p.databaseEnv);
  let owner: { loginId: string; password: string } | null = null;
  if (withOwner) {
    const loginId = normalizeLoginId(process.env.WFP_OWNER_LOGIN || '');
    const password = process.env.WFP_OWNER_PASSWORD || '';
    if (!LOGIN_ID_PATTERN.test(loginId)) throw new Error('Platform owner User ID: 3 to 30 letters, numbers, dot, dash or underscore.');
    const problem = passwordProblem(password);
    if (problem) throw new Error(`Platform owner password: ${problem}`);
    owner = { loginId, password };
  }
  say('Creating roles and the database…');
  await ensureRolesAndDatabase(secrets.db, dbPort);
  say('Applying database updates…');
  const applied = await migrate(migratorUrl(secrets.db, dbPort), p.migrations);
  say('Applying security policies…');
  await applyPolicies(migratorUrl(secrets.db, dbPort), p.policies);
  say('Adding starting data…');
  await seed(installDir, owner);
  return { applied };
}

/** A whole-database copy with pg_dump, named so the app lists it on Platform → Backups. */
function backup(args: Args) {
  const installDir = installDirOf(args);
  const p = paths(installDir);
  const env = readEnvFile(p.serverEnv);
  const { secrets, dbPort } = secretsFromFiles(p.serverEnv, p.databaseEnv);
  const dir = path.join(env.BACKUP_DIR || path.join(installDir, 'backups'), 'database');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, dumpName());
  const tmp = `${file}.part`;
  const r = spawnSync(path.join(p.pgBin, 'pg_dump.exe'), ['-h', '127.0.0.1', '-p', String(dbPort), '-U', MIGRATOR, '-d', DB_NAME, '-Fc', '--no-owner', '-f', tmp], {
    env: { ...process.env, PGPASSWORD: secrets.db.migratorPassword }, encoding: 'utf8', windowsHide: true,
  });
  if (r.status !== 0) { fs.rmSync(tmp, { force: true }); throw new Error(`The backup failed: ${(r.stderr || r.error?.message || '').trim()}`); }
  fs.renameSync(tmp, file);
  // the outside copy too, when there is one: an update should not leave its only backup on this disk
  let copied: string | null = null;
  if (env.BACKUP_COPY_DIR) {
    try {
      const to = path.join(env.BACKUP_COPY_DIR, 'database');
      fs.mkdirSync(to, { recursive: true });
      fs.copyFileSync(file, path.join(to, path.basename(file)));
      copied = path.join(to, path.basename(file));
    } catch (e) { say(`The copy to the second folder failed: ${(e as Error).message}`); }
  }
  return { file, size: fs.statSync(file).size, copied };
}

async function wait(args: Args) {
  const p = paths(installDirOf(args));
  const port = Number(readEnvFile(p.serverEnv).PORT);
  const until = Date.now() + Number(args.timeout || 90) * 1000;
  while (Date.now() < until) {
    try { const r = await fetch(`http://127.0.0.1:${port}/health/ready`); if (r.ok) return { port }; } catch { /* not yet */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  throw new Error(`The program did not answer on port ${port}. See the logs folder (${p.logs}).`);
}

function info(args: Args) {
  const p = paths(installDirOf(args));
  const env = readEnvFile(p.serverEnv);
  const port = Number(env.PORT);
  const lan = Object.values(os.networkInterfaces()).flat()
    .filter((a): a is os.NetworkInterfaceInfo => !!a && a.family === 'IPv4' && !a.internal)
    .map((a) => `http://${a.address}:${port}`);
  return { port, here: `http://localhost:${port}`, lan, backupDir: env.BACKUP_DIR, backupCopyDir: env.BACKUP_COPY_DIR || null };
}

async function main() {
  const { cmd, args } = parseArgs(process.argv.slice(2));
  const run: Record<string, () => unknown> = {
    init: () => init(args),
    'db-setup': () => dbSetup(args, true),
    'db-update': () => dbSetup(args, false),
    backup: () => backup(args),
    wait: () => wait(args),
    info: () => info(args),
  };
  if (!run[cmd]) throw new Error(`Commands: ${Object.keys(run).join(', ')}`);
  const result = await run[cmd]();
  process.stdout.write(`${JSON.stringify({ ok: true, ...(result as object) })}\n`);
}

main().catch((e: Error) => {
  process.stdout.write(`${JSON.stringify({ ok: false, error: e.message })}\n`);
  process.exit(1);
});
