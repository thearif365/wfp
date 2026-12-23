// Builds the Windows installer: apps/desktop/release/<Product> Setup <version>.exe
//   1. builds shared, backend, web and the desktop main process
//   2. stages what the installed app runs: the API with its production packages, the web app, the database
//      updates and policies, and PostgreSQL's program files (from the PostgreSQL installed on this computer)
//   3. draws the installer's pictures and welcome text from the built-in branding (Branding defaults in
//      packages/shared/src/settings.ts, logo apps/backend/assets/brand-logo.png)
//   4. electron-builder makes the NSIS installer (x64), then the result is checked: nothing private inside
// Run: pnpm desktop:package   (never runs the installer)
import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { copyVcRuntime } from '../../../scripts/vc-runtime.mjs';

const desktop = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const repo = path.resolve(desktop, '..', '..');
const stage = path.join(desktop, '.stage');
const run = (cmd, cwd = repo) => { console.log(`> ${cmd}`); execSync(cmd, { cwd, stdio: 'inherit' }); };
const copy = (from, to) => { fs.cpSync(from, to, { recursive: true, dereference: true }); };
const version = JSON.parse(fs.readFileSync(path.join(desktop, 'package.json'), 'utf8')).version;

function postgresHome() {
  if (process.env.PG_HOME) return process.env.PG_HOME;
  const base = path.join(process.env.ProgramFiles || 'C:\\Program Files', 'PostgreSQL');
  const v = (fs.existsSync(base) ? fs.readdirSync(base) : [])
    .filter((d) => fs.existsSync(path.join(base, d, 'bin', 'pg_dump.exe')) && fs.existsSync(path.join(base, d, 'bin', 'initdb.exe')))
    .sort((a, b) => Number.parseFloat(b) - Number.parseFloat(a))[0];
  if (!v) throw new Error('PostgreSQL not found: install it, or set PG_HOME to its folder.');
  return path.join(base, v);
}

const reuse = process.argv.includes('--reuse-stage') && fs.existsSync(stage);

// 1. Build
if (!reuse) run('pnpm build');
run('node scripts/build-main.mjs', desktop);
if (!fs.existsSync(path.join(desktop, 'build', 'icon.png'))) run('node scripts/make-icon.mjs', desktop);

// 2. Stage
const backend = path.join(stage, 'backend');
if (!reuse) {
  fs.rmSync(stage, { recursive: true, force: true });
  fs.mkdirSync(stage, { recursive: true });

  // The API with only its production packages, in a plain node_modules folder (no links). Same as the server kit.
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
  for (const junk of ['src', 'tests', 'tests-e2e', 'tests-perf', 'tests-ops', 'vitest.config.mts', 'vitest.e2e.config.ts', 'tsconfig.json', 'tsconfig.build.json']) fs.rmSync(path.join(backend, junk), { recursive: true, force: true });
  const nm = path.join(backend, 'node_modules');
  for (const pkg of ['prisma', 'typescript', 'effect', 'fast-check', 'jiti', '@prisma/engines', '@prisma/fetch-engine']) fs.rmSync(path.join(nm, pkg), { recursive: true, force: true });
  const prune = (dir, test) => { for (const f of fs.readdirSync(dir)) if (test(f)) fs.rmSync(path.join(dir, f), { recursive: true, force: true }); };
  prune(path.join(nm, '.prisma', 'client'), (f) => /\.tmp\d+$/.test(f));
  prune(path.join(nm, '@prisma', 'client', 'runtime'), (f) => /wasm|edge|react-native|index-browser/.test(f));

  copy(path.join(repo, 'apps', 'web', 'dist'), path.join(stage, 'web'));
  copy(path.join(repo, 'database', 'migrations'), path.join(stage, 'database', 'migrations'));
  copy(path.join(repo, 'database', 'policies'), path.join(stage, 'database', 'policies'));

  // PostgreSQL: program files only (bin, lib, share), no pgAdmin, StackBuilder, headers or docs.
  const pg = postgresHome();
  for (const d of ['bin', 'lib', 'share']) copy(path.join(pg, d), path.join(stage, 'postgres', d));
  for (const junk of ['stackbuilder.exe', 'pgbench.exe']) fs.rmSync(path.join(stage, 'postgres', 'bin', junk), { force: true });
  console.log(`Visual C++ runtime for PostgreSQL: ${copyVcRuntime(path.join(stage, 'postgres', 'bin')).join(', ')}`);
  for (const lic of ['server_license.txt', 'commandlinetools_3rd_party_licenses.txt']) if (fs.existsSync(path.join(pg, lic))) fs.copyFileSync(path.join(pg, lic), path.join(stage, 'postgres', lic));
}

// 3. Built-in branding on the installer
const { settingDef } = await import(pathToFileURL(path.join(repo, 'packages', 'shared', 'dist', 'index.js')).href);
const def = (k) => String(settingDef(k)?.default ?? '').trim();
const brand = {
  name: def('brandName') || 'Workforce and payroll', tagline: def('brandTagline'), color: def('brandColor'),
  supportPhone: def('supportPhone'), supportEmail: def('supportEmail'), supportWebsite: def('supportWebsite'),
};
// Names for files and Windows: "Workforce & Payroll" -> "Workforce and Payroll", "Workforce-and-Payroll", "WorkforceAndPayroll".
const productName = brand.name.replace(/&/g, 'and').replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim();
const dashed = productName.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '');
const word = productName.split(/[^A-Za-z0-9]+/).filter(Boolean).map((w) => w[0].toUpperCase() + w.slice(1)).join('');

const art = path.join(desktop, 'build');
const brandFile = path.join(os.tmpdir(), `wfp-brand-${process.pid}.json`);
fs.writeFileSync(brandFile, JSON.stringify(brand), 'utf8');
const logo = ['png', 'jpg', 'jpeg'].map((e) => path.join(repo, 'apps', 'backend', 'assets', `brand-logo.${e}`)).find((p) => fs.existsSync(p)) ?? '';
try {
  run(`powershell -NoProfile -ExecutionPolicy Bypass -File "${path.join(desktop, 'scripts', 'make-installer-art.ps1')}" -Brand "${brandFile}" -Logo "${logo}" -OutDir "${art}"`, desktop);
} finally { fs.rmSync(brandFile, { force: true }); }
// NSIS text: $ doubled, quotes and line breaks escaped.
const nsis = (t) => t.replace(/\$/g, () => '$$').replace(/"/g, '$\\"').replace(/\r?\n/g, '$\\r$\\n');
const contact = [brand.supportPhone, brand.supportEmail, brand.supportWebsite].filter(Boolean).join('  ·  ');
const welcome = [brand.tagline, '', 'This installs the program on this computer. On the first start you choose: connect to the head-office server, or keep the data on this computer.', '', contact && `Support: ${contact}`].filter((l) => l !== undefined && l !== false).join('\n').trim();
const finish = [`${brand.name} is installed.`, '', 'On the first start it asks where the data is kept. For data on this computer you then name the platform owner, the company and its Super Administrator.', '', contact && `Support: ${contact}`].filter((l) => l !== false).join('\n').trim();
fs.writeFileSync(path.join(art, 'installer.nsh'), '\ufeff' + [
  '; Made by scripts/package.mjs from the built-in branding. Do not edit.',
  '!ifndef BUILD_UNINSTALLER',
  '  !macro customWelcomePage',
  `    !define MUI_WELCOMEPAGE_TITLE "Welcome to ${nsis(brand.name)}"`,
  `    !define MUI_WELCOMEPAGE_TEXT "${nsis(welcome)}"`,
  '    !insertmacro MUI_PAGE_WELCOME',
  '  !macroend',
  `  !define MUI_FINISHPAGE_TEXT "${nsis(finish)}"`,
  '!endif',
  '',
].join('\r\n'), 'utf8');

// 4. Installer
const artifactName = `${dashed} Setup ${version}.exe`;
const config = {
  appId: `app.${dashed.toLowerCase()}.desktop`,
  productName,
  executableName: word,
  copyright: `Copyright © ${new Date().getFullYear()} ${brand.name}`,
  directories: { output: 'release', buildResources: 'build' },
  files: ['dist/**', 'ui/**', 'build/icon.png', 'package.json'],
  extraResources: [
    { from: '.stage/web', to: 'web' },
    { from: '.stage/database', to: 'database' },
    { from: '.stage/postgres', to: 'postgres' },
  ],
  asar: true,
  npmRebuild: false,
  win: { target: [{ target: 'nsis', arch: ['x64'] }], icon: 'build/icon.png' },
  nsis: {
    oneClick: false,
    perMachine: false,
    allowToChangeInstallationDirectory: true,
    createDesktopShortcut: true,
    createStartMenuShortcut: true,
    shortcutName: productName,
    deleteAppDataOnUninstall: false, // settings stay; the data folder is never touched by the installer
    artifactName,
    installerSidebar: 'build/installerSidebar.bmp',
    uninstallerSidebar: 'build/installerSidebar.bmp',
    installerHeader: 'build/installerHeader.bmp',
    include: 'build/installer.nsh',
  },
  extraMetadata: { name: dashed.toLowerCase(), main: 'dist/main.js' },
};
// electron-builder leaves every node_modules folder out of extraResources, so the API is copied in after packing.
config.afterPack = async (context) => {
  copy(backend, path.join(context.appOutDir, 'resources', 'backend'));
};
const { build, Platform } = await import('electron-builder');
await build({ targets: Platform.WINDOWS.createTarget('nsis', 1 /* x64 */), config, projectDir: desktop, publish: 'never' });

// 5. Nothing private inside the packed app: settings files, keys, the owner's own files.
const unpacked = path.join(desktop, 'release', 'win-unpacked');
const bad = [];
const walk = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
  const p = path.join(dir, e.name);
  if (e.isDirectory()) walk(p);
  else if (/^\.env(\..*)?$/i.test(e.name) && e.name !== '.env.example') bad.push(path.relative(unpacked, p));
  else if (!p.includes(`${path.sep}node_modules${path.sep}`) && /\.(pem|key|pfx|p12)$|^contact_card|licen[cs]e-signing/i.test(e.name)) bad.push(path.relative(unpacked, p));
} };
walk(unpacked);
const installer = path.join(desktop, 'release', artifactName);
if (bad.length) {
  fs.rmSync(installer, { force: true });
  throw new Error(`Private files would go into the installer (removed it): ${bad.join(', ')}`);
}
for (const need of ['resources/backend/dist/server.js', 'resources/backend/dist/db/seed.js', 'resources/backend/assets', 'resources/web/index.html', 'resources/postgres/bin/initdb.exe', 'resources/postgres/bin/pg_dump.exe', 'resources/app.asar']) {
  if (!fs.existsSync(path.join(unpacked, need))) throw new Error(`The installer misses ${need}`);
}
const migrations = fs.readdirSync(path.join(unpacked, 'resources', 'database', 'migrations')).filter((d) => d !== 'migration_lock.toml').sort();
console.log(`checked: no private files; ${migrations.length} database updates, newest ${migrations.pop()}`);
console.log(`\nInstaller: ${installer} (${(fs.statSync(installer).size / 1024 / 1024).toFixed(0)} MB)`);
