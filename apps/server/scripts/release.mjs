// Makes the server release: apps/server/release/workforce-payroll-server-<version>.zip
//
//   setup.cmd / update.cmd / uninstall.cmd (+ .ps1)  what the person on the server runs
//   app\        API (production packages only), web app, database updates and policies, manage.js
//   runtime\    Node.js (this computer's node.exe) and PostgreSQL (this computer's install, without pgAdmin)
//   tools\      WinSW (Windows service wrapper), Caddy (HTTPS), cloudflared (Cloudflare Tunnel)
//
// Needs, on this computer: the repository built tools (pnpm), PostgreSQL installed (C:\Program Files\PostgreSQL\<n>, or PG_HOME),
// and internet the first time (the three tools are downloaded once into apps/server/.cache).
// Run: pnpm server:release      (add --reuse-stage to skip building and staging the API again)
import { execFileSync, execSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { copyVcRuntime } from '../../../scripts/vc-runtime.mjs';

const kit = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repo = path.resolve(kit, '..', '..');
const version = JSON.parse(fs.readFileSync(path.join(kit, 'package.json'), 'utf8')).version;
// The name on the Windows services and in the kit's messages. The program itself shows the platform branding.
const PRODUCT = 'Workforce and payroll';
const name = `workforce-payroll-server-${version}`;
const out = path.join(kit, 'release', name);
const cache = path.join(kit, '.cache');
const run = (cmd, cwd = repo) => { console.log(`> ${cmd}`); execSync(cmd, { cwd, stdio: 'inherit' }); };
const copy = (from, to) => fs.cpSync(from, to, { recursive: true, dereference: true });

// ---- the three tools: downloaded once, pinned where the name allows, checked when a checksum is published ----
const TOOLS = {
  winsw: { version: '2.12.0', url: 'https://github.com/winsw/winsw/releases/download/v2.12.0/WinSW-x64.exe', file: 'winsw.exe' },
  cloudflared: { url: 'https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-windows-amd64.exe', file: 'cloudflared.exe' },
};

async function download(url, file) {
  const r = await fetch(url, { redirect: 'follow', headers: { 'user-agent': 'wfp-release' } });
  if (!r.ok) throw new Error(`Download failed (${r.status}): ${url}`);
  fs.writeFileSync(file, Buffer.from(await r.arrayBuffer()));
}

async function tool(key) {
  const t = TOOLS[key];
  const file = path.join(cache, t.file);
  if (!fs.existsSync(file)) { console.log(`downloading ${key}…`); await download(t.url, file); }
  return file;
}

/** Caddy: the latest release from GitHub, checked against its published checksums file. */
async function caddy() {
  const file = path.join(cache, 'caddy.exe');
  if (fs.existsSync(file)) return file;
  const rel = await (await fetch('https://api.github.com/repos/caddyserver/caddy/releases/latest', { headers: { 'user-agent': 'wfp-release' } })).json();
  const zipAsset = rel.assets.find((a) => /_windows_amd64\.zip$/.test(a.name));
  const sumAsset = rel.assets.find((a) => /_checksums\.txt$/.test(a.name));
  if (!zipAsset || !sumAsset) throw new Error('Caddy release files not found.');
  console.log(`downloading caddy ${rel.tag_name}…`);
  const zip = path.join(cache, zipAsset.name);
  await download(zipAsset.browser_download_url, zip);
  const sums = await (await fetch(sumAsset.browser_download_url)).text();
  const want = sums.split('\n').find((l) => l.trim().endsWith(zipAsset.name))?.split(/\s+/)[0];
  const got = crypto.createHash('sha512').update(fs.readFileSync(zip)).digest('hex');
  if (!want || want !== got) throw new Error('Caddy download does not match its published checksum.');
  const dir = path.join(cache, 'caddy-unzip');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-xf', zip, '-C', dir]);
  fs.copyFileSync(path.join(dir, 'caddy.exe'), file);
  return file;
}

function postgresHome() {
  if (process.env.PG_HOME) return process.env.PG_HOME;
  const base = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'PostgreSQL');
  const v = (fs.existsSync(base) ? fs.readdirSync(base) : [])
    .filter((d) => fs.existsSync(path.join(base, d, 'bin', 'pg_dump.exe')) && fs.existsSync(path.join(base, d, 'bin', 'initdb.exe')))
    .sort((a, b) => Number.parseFloat(b) - Number.parseFloat(a))[0];
  if (!v) throw new Error('PostgreSQL not found: install it, or set PG_HOME to its folder.');
  return path.join(base, v);
}

// ---- 1. build ----
const reuse = process.argv.includes('--reuse-stage') && fs.existsSync(path.join(out, 'app', 'backend'));
if (!reuse) run('pnpm build');
run('node scripts/build.mjs', kit);

// ---- 2. stage ----
fs.mkdirSync(cache, { recursive: true });
if (!reuse) {
  fs.rmSync(out, { recursive: true, force: true });
  const backend = path.join(out, 'app', 'backend');
  run(`pnpm --filter @wfp/backend deploy --prod --legacy --ignore-scripts --config.node-linker=hoisted "${backend}"`);
  fs.rmSync(path.join(backend, 'dist'), { recursive: true, force: true });
  copy(path.join(repo, 'apps', 'backend', 'dist'), path.join(backend, 'dist'));
  const pnpmDir = path.join(repo, 'node_modules', '.pnpm');
  const clientPkg = fs.readdirSync(pnpmDir).find((d) => d.startsWith('@prisma+client@'));
  if (!clientPkg) throw new Error('Prisma client not found: run pnpm install first.');
  copy(path.join(pnpmDir, clientPkg, 'node_modules', '.prisma'), path.join(backend, 'node_modules', '.prisma'));
  const shared = path.join(backend, 'node_modules', '@wfp', 'shared');
  fs.rmSync(shared, { recursive: true, force: true });
  copy(path.join(repo, 'packages', 'shared', 'dist'), path.join(shared, 'dist'));
  copy(path.join(repo, 'packages', 'shared', 'package.json'), path.join(shared, 'package.json'));
  for (const junk of ['src', 'tests', 'tests-e2e', 'tests-perf', 'tests-ops', 'vitest.e2e.config.ts', 'vitest.config.mts', 'vitest.e2e.config.ts', 'tsconfig.json', 'tsconfig.build.json']) fs.rmSync(path.join(backend, junk), { recursive: true, force: true });
  // Not needed to run the API: the Prisma CLI and TypeScript (manage.js applies updates), stale engine downloads,
  // query engines for other databases and edge runtimes.
  const nm = path.join(backend, 'node_modules');
  for (const pkg of ['prisma', 'typescript', 'effect', 'fast-check', 'jiti', '@prisma/engines', '@prisma/fetch-engine']) fs.rmSync(path.join(nm, pkg), { recursive: true, force: true });
  const prune = (dir, test) => { for (const f of fs.readdirSync(dir)) if (test(f)) fs.rmSync(path.join(dir, f), { recursive: true, force: true }); };
  prune(path.join(nm, '.prisma', 'client'), (f) => /\.tmp\d+$/.test(f));
  prune(path.join(nm, '@prisma', 'client', 'runtime'), (f) => /wasm|edge|react-native|index-browser/.test(f));

  copy(path.join(repo, 'apps', 'web', 'dist'), path.join(out, 'app', 'web'));
  copy(path.join(repo, 'database', 'migrations'), path.join(out, 'app', 'database', 'migrations'));
  copy(path.join(repo, 'database', 'policies'), path.join(out, 'app', 'database', 'policies'));

  // Node.js: this computer's own node.exe (the API's tests run on it).
  fs.mkdirSync(path.join(out, 'runtime', 'node'), { recursive: true });
  fs.copyFileSync(process.execPath, path.join(out, 'runtime', 'node', 'node.exe'));

  // PostgreSQL: program files only (bin, lib, share), no pgAdmin, StackBuilder, headers or docs.
  const pg = postgresHome();
  for (const d of ['bin', 'lib', 'share']) copy(path.join(pg, d), path.join(out, 'runtime', 'pgsql', d));
  for (const junk of ['stackbuilder.exe', 'pgbench.exe']) fs.rmSync(path.join(out, 'runtime', 'pgsql', 'bin', junk), { force: true });
  // PostgreSQL needs the Visual C++ runtime, which a fresh Windows may not have: copies go next to postgres.exe.
  console.log(`Visual C++ runtime for PostgreSQL: ${copyVcRuntime(path.join(out, 'runtime', 'pgsql', 'bin')).join(', ')}`);
  for (const lic of ['server_license.txt', 'commandlinetools_3rd_party_licenses.txt']) if (fs.existsSync(path.join(pg, lic))) fs.copyFileSync(path.join(pg, lic), path.join(out, 'runtime', 'pgsql', lic));
}

// ---- 3. tools, helper, scripts ----
const tools = path.join(out, 'tools');
fs.mkdirSync(tools, { recursive: true });
fs.copyFileSync(await tool('winsw'), path.join(tools, 'winsw.exe'));
fs.copyFileSync(await tool('cloudflared'), path.join(tools, 'cloudflared.exe'));
fs.copyFileSync(await caddy(), path.join(tools, 'caddy.exe'));
fs.copyFileSync(path.join(kit, 'dist', 'manage.js'), path.join(out, 'app', 'manage.js'));
for (const f of fs.readdirSync(path.join(kit, 'kit'))) fs.copyFileSync(path.join(kit, 'kit', f), path.join(out, f));

const pgVersion = execFileSync(path.join(out, 'runtime', 'pgsql', 'bin', 'postgres.exe'), ['--version'], { encoding: 'utf8' }).trim();
const nodeVersion = execFileSync(path.join(out, 'runtime', 'node', 'node.exe'), ['--version'], { encoding: 'utf8' }).trim();
const pgMajor = Number(/(\d+)\.\d+/.exec(pgVersion)?.[1]);
fs.writeFileSync(path.join(out, 'version.json'), JSON.stringify({ product: PRODUCT, version, postgresMajor: pgMajor, postgres: pgVersion, node: nodeVersion, built: new Date().toISOString() }, null, 2));
console.log(`PostgreSQL: ${pgVersion}; Node.js: ${nodeVersion}`);

// ---- 4. nothing private inside: settings files, keys, the owner's own files ----
const bad = [];
const walk = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
  const p = path.join(dir, e.name);
  if (e.isDirectory()) walk(p);
  else if (/^\.env(\..*)?$/i.test(e.name) && e.name !== '.env.example') bad.push(path.relative(out, p));
  // keys and the owner's files; packages may carry their own test certificates
  else if (!p.includes(`${path.sep}node_modules${path.sep}`) && /\.(pem|key|pfx|p12)$|^contact_card|licen[cs]e-signing/i.test(e.name)) bad.push(path.relative(out, p));
} };
walk(out);
if (bad.length) throw new Error(`Private files would go into the release: ${bad.join(', ')}`);
for (const need of ['app/manage.js', 'app/backend/dist/server.js', 'app/backend/dist/db/seed.js', 'app/backend/assets', 'app/web/index.html', 'runtime/node/node.exe', 'runtime/pgsql/bin/pg_dump.exe', 'tools/winsw.exe', 'setup.ps1']) {
  if (!fs.existsSync(path.join(out, need))) throw new Error(`The release misses ${need}`);
}
const migrations = fs.readdirSync(path.join(out, 'app', 'database', 'migrations')).filter((d) => d !== 'migration_lock.toml');
console.log(`checked: no private files; ${migrations.length} database updates, newest ${migrations.sort().pop()}`);

// ---- 5. zip ----
const zip = path.join(kit, 'release', `${name}.zip`);
fs.rmSync(zip, { force: true });
console.log('zipping…');
execFileSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe'), ['-a', '-c', '-f', zip, '-C', path.join(kit, 'release'), name], { stdio: 'inherit' });
console.log(`\nServer release: ${zip} (${(fs.statSync(zip).size / 1024 / 1024).toFixed(0)} MB)`);
