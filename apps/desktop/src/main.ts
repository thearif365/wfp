import { settingDef } from '@wfp/shared';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  BrowserWindow, Menu, Notification, Tray, app, dialog, ipcMain, nativeImage, safeStorage, shell,
  type IpcMainInvokeEvent, type MenuItemConstructorOptions,
} from 'electron';
import { isInitialised, newDbSecrets, newSecret } from '../../server/src/database';
import { installedPostgres } from './cluster';
import {
  ConfigStore, cleanServerUrl, configProblem, defaults, firstRunProblem, readKeys, writeKeys,
  type DesktopConfig, type FirstRun, type Secrets,
} from './config';
import { startLocal, stopLocal, type AppFiles, type LocalRun } from './local';

/**
 * The desktop version for Windows. One installer, two ways to work (chosen on first start):
 *   local:  this computer keeps the data. The app runs its own PostgreSQL and the API (which also serves the
 *           screens), and other computers on the network can open http://<this computer>:<port> in a browser.
 *   remote: the data is on the head-office server (or another computer); the app opens that address.
 * The screens are the same web app in both cases. The product name is the Branding default (packages/shared settings).
 */
const PRODUCT = String(settingDef('brandName')?.default ?? '').trim() || 'Workforce and payroll';
const FOLDER = PRODUCT.replace(/&/g, 'and').replace(/[\\/:*?"<>|]+/g, ' ').trim();
app.setName(PRODUCT);
if (process.env.WFP_DESKTOP_HOME) app.setPath('userData', process.env.WFP_DESKTOP_HOME);

const SMOKE = process.env.WFP_DESKTOP_SMOKE === '1';
const startHidden = process.argv.includes('--hidden');
const home = app.getPath('userData');
const logDir = path.join(home, 'logs');
const ui = (name: string) => path.join(__dirname, '..', 'ui', name);
const iconPath = path.join(__dirname, '..', 'build', 'icon.png');

/** A first start that stopped before the company was made: the setup screen asks for it again. */
const pendingMark = (dataDir: string) => path.join(dataDir, 'setup-pending');

/** The built-in branding (Branding defaults and apps/backend/assets/brand-logo.png), shown before any is set. */
export interface BuiltInBrand { name: string; tagline: string; color: string; supportPhone: string; supportEmail: string; supportWebsite: string; logo: string | null }
let brandCache: BuiltInBrand | null = null;
function builtInBrand(): BuiltInBrand {
  if (brandCache) return brandCache;
  const d = (k: string) => String(settingDef(k)?.default ?? '').trim();
  let logo: string | null = null;
  for (const [ext, type] of [['png', 'png'], ['jpg', 'jpeg'], ['jpeg', 'jpeg'], ['webp', 'webp']]) {
    const file = path.join(appFiles().backendDir, 'assets', `brand-logo.${ext}`);
    try { if (fs.existsSync(file)) { logo = `data:image/${type};base64,${fs.readFileSync(file).toString('base64')}`; break; } } catch { /* no logo */ }
  }
  return (brandCache = {
    name: d('brandName') || PRODUCT, tagline: d('brandTagline'), color: /^#[0-9a-f]{6}$/i.test(d('brandColor')) ? d('brandColor') : '',
    supportPhone: d('supportPhone'), supportEmail: d('supportEmail'), supportWebsite: d('supportWebsite'), logo,
  });
}

function appFiles(): AppFiles {
  if (app.isPackaged) {
    const r = process.resourcesPath;
    return {
      pgBin: path.join(r, 'postgres', 'bin'), backendDir: path.join(r, 'backend'), webDir: path.join(r, 'web'),
      migrationsDir: path.join(r, 'database', 'migrations'), policiesDir: path.join(r, 'database', 'policies'), node: process.execPath,
    };
  }
  // From source: the repository, and the PostgreSQL installed on this computer (PG_HOME or Program Files).
  const repo = path.resolve(app.getAppPath(), '..', '..');
  const pg = installedPostgres();
  return {
    pgBin: pg ? path.join(pg, 'bin') : '', backendDir: path.join(repo, 'apps', 'backend'), webDir: path.join(repo, 'apps', 'web', 'dist'),
    migrationsDir: path.join(repo, 'database', 'migrations'), policiesDir: path.join(repo, 'database', 'policies'), node: process.execPath,
  };
}

const store = new ConfigStore(path.join(home, 'desktop.json'), {
  available: async () => safeStorage.isEncryptionAvailable(),
  encrypt: async (s) => safeStorage.encryptString(s),
  decrypt: async (b) => safeStorage.decryptString(b),
});

let config: DesktopConfig | null = null;
let secrets: Secrets | null = null;
/** The platform owner, company and Super Administrator typed on the first start: in memory only, dropped once made. */
let firstRun: FirstRun | null = null;
let localRun: LocalRun | null = null;
let mainWin: BrowserWindow | null = null;
let setupWin: BrowserWindow | null = null;
let tray: Tray | null = null;
let quitting = false;
let trayHintShown = false;
let appOrigin = '';

if (!app.requestSingleInstanceLock()) app.quit();
app.on('second-instance', () => showMain());

// ---------- windows ----------

const secureWebPrefs = (preload: boolean) => ({
  contextIsolation: true, nodeIntegration: false, sandbox: true, spellcheck: false,
  ...(preload ? { preload: path.join(__dirname, 'preload.js') } : {}),
});

function createMain() {
  const win = new BrowserWindow({
    width: 1360, height: 860, minWidth: 900, minHeight: 600, show: false, title: PRODUCT,
    icon: iconPath, backgroundColor: '#ffffff', webPreferences: secureWebPrefs(true),
  });
  win.once('ready-to-show', () => { if (!startHidden || SMOKE) win.show(); });
  win.on('close', (e) => {
    if (quitting) return;
    e.preventDefault();
    win.hide();
    if (!trayHintShown && Notification.isSupported()) {
      trayHintShown = true;
      new Notification({ title: PRODUCT, body: config?.mode === 'local'
        ? 'Still running in the tray, so other computers can keep working. Right-click the tray icon to quit.'
        : 'Still running in the tray. Right-click the tray icon to quit.' }).show();
    }
  });
  // Windows is shutting down or signing out: stop the database cleanly.
  win.on('session-end', () => { quitting = true; void stopLocal(localRun); });
  guardNavigation(win);
  return win;
}

/** Pages of the app stay in the app; anything else opens in the normal browser. */
function guardNavigation(win: BrowserWindow) {
  const wc = win.webContents;
  wc.setWindowOpenHandler(({ url }) => {
    if (appOrigin && url.startsWith(appOrigin)) {
      return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, icon: iconPath, webPreferences: secureWebPrefs(false) } };
    }
    if (/^(https?|mailto):/i.test(url)) void shell.openExternal(url);
    return { action: 'deny' };
  });
  wc.on('will-navigate', (e, url) => {
    if (url.startsWith('file:') && !appOrigin) return; // the start-up page
    if (appOrigin && url.startsWith(appOrigin)) return;
    e.preventDefault();
    if (/^(https?|mailto):/i.test(url)) void shell.openExternal(url); // mailto: Email on lists opens the mail program
  });
  wc.on('did-create-window', (child) => guardNavigation(child));
}

function showMain() {
  if (setupWin && !setupWin.isDestroyed()) { setupWin.show(); setupWin.focus(); return; }
  if (!mainWin) return;
  if (mainWin.isMinimized()) mainWin.restore();
  mainWin.show();
  mainWin.focus();
}

function status(text: string) {
  mainWin?.webContents.send('desktop:status', text);
}

function openSetup(kind: 'first' | 'settings') {
  if (setupWin && !setupWin.isDestroyed()) { setupWin.focus(); return; }
  setupWin = new BrowserWindow({
    width: 760, height: 820, resizable: true, minimizable: false, title: kind === 'first' ? `Set up ${builtInBrand().name}` : 'Desktop settings',
    icon: iconPath, autoHideMenuBar: true, parent: kind === 'settings' && mainWin?.isVisible() ? mainWin : undefined,
    modal: kind === 'settings' && !!mainWin?.isVisible(), webPreferences: secureWebPrefs(true),
  });
  void setupWin.loadFile(ui('setup.html'), { query: { kind } });
  setupWin.on('closed', () => {
    setupWin = null;
    if (kind === 'first' && !config) app.quit();
  });
}

// ---------- starting ----------

async function start() {
  if (!config) return;
  if (!mainWin) mainWin = createMain();
  appOrigin = '';
  await mainWin.loadFile(ui('starting.html'));
  try {
    if (config.mode === 'remote') {
      appOrigin = cleanServerUrl(config.serverUrl);
      status(`Connecting to ${appOrigin}…`);
    } else {
      if (!secrets) throw new Error('The database passwords are missing. Open Desktop settings and choose the data folder again.');
      if (!appFiles().pgBin) throw new Error('PostgreSQL was not found on this computer. Install PostgreSQL 18, or set PG_HOME to its folder.');
      if (!firstRun && fs.existsSync(pendingMark(config.dataDir))) {
        throw new Error('The first start stopped before the company was made. Open Desktop settings and fill in the company again.');
      }
      checkBackupFolder();
      const r = await startLocal(appFiles(), config, secrets, app.getVersion(), logDir, status, firstRun);
      localRun = r.run;
      if (firstRun) { fs.rmSync(pendingMark(config.dataDir), { force: true }); firstRun = null; }
      localRun.api.onExit = () => {
        if (quitting) return;
        void dialog.showMessageBox({ type: 'error', title: PRODUCT, message: 'The program stopped unexpectedly.', detail: 'It will restart now. If this keeps happening, send the files in the logs folder to support.' })
          .then(() => restart());
      };
      if (r.applied) { config.appliedVersion = app.getVersion(); await store.save(config, secrets); }
      appOrigin = localRun.api.url;
    }
    await mainWin.loadURL(appOrigin);
    buildMenu();
    if (SMOKE) await smokeReport(null);
  } catch (e) {
    const msg = (e as Error).message;
    if (SMOKE) { await smokeReport(msg); return; }
    await mainWin.loadFile(ui('starting.html'), { query: { error: msg } });
    const pick = await dialog.showMessageBox(mainWin, {
      type: 'error', title: PRODUCT, message: 'The program could not start.', detail: msg,
      buttons: ['Desktop settings', 'Open logs folder', 'Try again', 'Quit'], defaultId: 2, cancelId: 3, noLink: true,
    });
    if (pick.response === 0) openSetup('settings');
    else if (pick.response === 1) { void shell.openPath(logDir); }
    else if (pick.response === 2) void restart();
    else void quit();
  }
}

async function restart() {
  await stopLocal(localRun);
  localRun = null;
  await start();
}

/** A USB drive that is not plugged in: warn, keep working (the backup is tried again every day). */
function checkBackupFolder() {
  if (!config || config.mode !== 'local') return;
  const warn = (dir: string) => {
    if (Notification.isSupported()) new Notification({ title: PRODUCT, body: `The backup folder ${dir} cannot be reached. Plug in the drive, or choose another folder in Desktop settings.` }).show();
  };
  for (const dir of [config.backupDir, config.backupCopyDir].filter(Boolean)) {
    try { fs.mkdirSync(dir, { recursive: true }); fs.accessSync(dir, fs.constants.W_OK); } catch { warn(dir); }
  }
}

async function quit() {
  quitting = true;
  try { await stopLocal(localRun); } finally { localRun = null; app.exit(0); }
}

// ---------- menu and tray ----------

function focusedContents() {
  return (BrowserWindow.getFocusedWindow() ?? mainWin)?.webContents;
}

async function saveAsPdf() {
  const wc = focusedContents();
  if (!wc) return;
  const title = (wc.getTitle() || PRODUCT).replace(/[\\/:*?"<>|]+/g, ' ').trim();
  const pick = await dialog.showSaveDialog({ title: 'Save page as PDF', defaultPath: path.join(app.getPath('documents'), `${title}.pdf`), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (pick.canceled || !pick.filePath) return;
  const pdf = await wc.printToPDF({ printBackground: true, pageSize: 'A4' });
  fs.writeFileSync(pick.filePath, pdf);
  void shell.openPath(pick.filePath);
}

function buildMenu() {
  const local = config?.mode === 'local';
  const nav = (fn: (wc: Electron.WebContents) => void) => () => { const wc = focusedContents(); if (wc) fn(wc); };
  const template: MenuItemConstructorOptions[] = [
    { label: '&File', submenu: [
      { label: 'Print…', accelerator: 'CmdOrCtrl+P', click: nav((wc) => wc.print({ printBackground: true })) },
      { label: 'Save page as PDF…', accelerator: 'CmdOrCtrl+Shift+P', click: () => void saveAsPdf() },
      { type: 'separator' },
      { label: 'Desktop settings…', click: () => openSetup('settings') },
      { type: 'separator' },
      { label: 'Quit', accelerator: 'CmdOrCtrl+Q', click: () => void quit() },
    ] },
    { label: '&Edit', submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'selectAll' }] },
    { label: '&View', submenu: [
      { label: 'Back', accelerator: 'Alt+Left', click: nav((wc) => { if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack(); }) },
      { label: 'Forward', accelerator: 'Alt+Right', click: nav((wc) => { if (wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward(); }) },
      { label: 'Reload', accelerator: 'F5', click: nav((wc) => wc.reload()) },
      { type: 'separator' },
      { role: 'zoomIn', accelerator: 'CmdOrCtrl+=' }, { role: 'zoomOut' }, { role: 'resetZoom' },
      { type: 'separator' },
      { role: 'togglefullscreen', accelerator: 'F11' },
      ...(app.isPackaged ? [] : [{ role: 'toggleDevTools' } as MenuItemConstructorOptions]),
    ] },
    { label: '&Help', submenu: [
      { label: 'User manual', accelerator: 'F1', click: () => { if (appOrigin) { showMain(); void mainWin?.loadURL(`${appOrigin}/help`); } } },
      { type: 'separator' },
      ...(local ? [
        { label: 'Open data folder', click: () => void shell.openPath(config!.dataDir) },
        { label: 'Open backups folder', click: () => void shell.openPath(config!.backupDir) },
      ] : []),
      { label: 'Open logs folder', click: () => void shell.openPath(logDir) },
      { type: 'separator' },
      { label: `About ${PRODUCT}`, click: () => void about() },
    ] },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
  buildTray();
}

function networkAddresses() {
  return Object.values(os.networkInterfaces()).flat()
    .filter((a): a is os.NetworkInterfaceInfo => !!a && a.family === 'IPv4' && !a.internal)
    .map((a) => `http://${a.address}:${config!.apiPort}`);
}

async function about() {
  const lines = [`Version ${app.getVersion()}`];
  if (config?.mode === 'local') {
    lines.push('This computer keeps the data.', `Data folder: ${config.dataDir}`, `Backups: ${config.backupDir}`);
    if (config.backupCopyDir) lines.push(`Second copy of the backups: ${config.backupCopyDir}`);
    if (config.allowNetwork) lines.push('', 'Other computers on the network can open:', ...networkAddresses());
  } else if (config) lines.push(`Connected to ${config.serverUrl}`);
  const b = builtInBrand();
  const contact = [b.supportPhone, b.supportEmail, b.supportWebsite].filter(Boolean).join(' · ');
  if (b.tagline) lines.unshift(b.tagline, '');
  if (contact) lines.push('', `Support: ${contact}`);
  await dialog.showMessageBox({ type: 'info', title: `About ${b.name}`, message: b.name, detail: lines.join('\n'), icon: nativeImage.createFromPath(iconPath) });
}

function buildTray() {
  if (!tray) {
    tray = new Tray(nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 }));
    tray.setToolTip(PRODUCT);
    tray.on('click', () => showMain());
  }
  const local = config?.mode === 'local';
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: `Open ${PRODUCT}`, click: () => showMain() },
    { label: 'Desktop settings…', click: () => openSetup('settings') },
    ...(local ? [{ label: 'Open backups folder', click: () => void shell.openPath(config!.backupDir) }] : []),
    { type: 'separator' },
    { label: local ? 'Quit (other computers lose the connection)' : 'Quit', click: () => void quit() },
  ]));
}

function applyLoginItem() {
  if (!app.isPackaged || !config) return; // from source it would register electron.exe
  app.setLoginItemSettings({ openAtLogin: config.startWithWindows, args: ['--hidden'] });
}

// ---------- setup screen (first start and Desktop settings) ----------

const fromOurPage = (e: IpcMainInvokeEvent) => (e.senderFrame?.url ?? '').startsWith('file:');

type SetupInput = Partial<DesktopConfig> & { firstRun?: FirstRun };

ipcMain.handle('desktop:info', (e) => {
  if (!fromOurPage(e)) return null;
  const base = config ?? defaults(app.getPath('documents'), FOLDER);
  return { config: base, first: !config, version: app.getVersion(), product: PRODUCT, brand: builtInBrand() };
});

/**
 * What is in this folder? New (asks for the platform owner and the company), data from an earlier installation
 * (opened as it is), or a first start that stopped half-way (asks again).
 */
function folderState(dataDir: string) {
  const hasData = isInitialised(path.join(dataDir, 'pgdata'));
  const pending = fs.existsSync(pendingMark(dataDir));
  const readable = hasData ? !!readKeys(dataDir) || (config?.dataDir === dataDir && !!secrets) : true;
  return { hasData, pending, readable, needsFirstRun: !hasData || pending };
}

ipcMain.handle('desktop:inspect', (e, dataDir: string) => {
  if (!fromOurPage(e) || typeof dataDir !== 'string' || !path.isAbsolute(dataDir)) return { hasData: false, pending: false, readable: false, needsFirstRun: true };
  return folderState(dataDir);
});

ipcMain.handle('desktop:pick-folder', async (e, current: string) => {
  if (!fromOurPage(e)) return null;
  const r = await dialog.showOpenDialog(setupWin ?? undefined!, { defaultPath: current || undefined, properties: ['openDirectory', 'createDirectory'] });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('desktop:test-server', async (e, url: string) => {
  if (!fromOurPage(e)) return { ok: false };
  try {
    const base = cleanServerUrl(url);
    const r = await fetch(`${base}/api/v1/brand`, { signal: AbortSignal.timeout(6000) });
    if (!r.ok) return { ok: false, message: `The server answered, but not as this program (${r.status}).` };
    const b = await r.json() as { data?: { name?: string } };
    return { ok: true, message: `Connected to ${b.data?.name ?? PRODUCT}.` };
  } catch {
    return { ok: false, message: 'No answer. Check the address, that the server is on, and that its firewall allows the program.' };
  }
});

ipcMain.handle('desktop:save', async (e, input: SetupInput) => {
  if (!fromOurPage(e)) return { error: 'Not allowed.' };
  const next: DesktopConfig = { ...(config ?? defaults(app.getPath('documents'), FOLDER)), ...pickConfig(input) };
  if (next.mode === 'remote') next.serverUrl = (() => { try { return cleanServerUrl(next.serverUrl); } catch { return next.serverUrl; } })();
  const problem = configProblem(next);
  if (problem) return { error: problem };

  let fresh = false;
  let nextSecrets = secrets;
  if (next.mode === 'local') {
    const state = folderState(next.dataDir);
    if (state.needsFirstRun) {
      const p = firstRunProblem(input.firstRun);
      if (p) return { error: p };
    }
    const sameData = config?.mode === 'local' && config.dataDir === next.dataDir && !!secrets;
    if (!sameData || state.pending) {
      if (state.hasData) {
        nextSecrets = (sameData ? secrets : null) ?? readKeys(next.dataDir);
        if (!nextSecrets) return { error: 'This folder has data from another installation, but its keys file (keys.json) is missing. Choose another folder.' };
      } else {
        nextSecrets = { db: newDbSecrets(), jwtSecret: newSecret(48) };
      }
      next.appliedVersion = ''; // apply this version's updates to that data
    }
    fresh = state.needsFirstRun;
    try {
      fs.mkdirSync(next.dataDir, { recursive: true });
      writeKeys(next.dataDir, nextSecrets!);
      if (fresh) fs.writeFileSync(pendingMark(next.dataDir), 'The first start has not finished yet.\r\n');
    } catch { return { error: `The data folder ${next.dataDir} cannot be written to. Choose another folder.` }; }
  }

  const before = config;
  config = next;
  secrets = next.mode === 'local' ? nextSecrets : secrets;
  firstRun = fresh ? input.firstRun! : null;
  await store.save(config, secrets);
  applyLoginItem();
  setupWin?.destroy();
  setupWin = null;

  const needsRestart = !before || before.mode !== next.mode || before.dataDir !== next.dataDir || before.serverUrl !== next.serverUrl
    || before.apiPort !== next.apiPort || before.dbPort !== next.dbPort || before.allowNetwork !== next.allowNetwork
    || before.backupDir !== next.backupDir || before.backupCopyDir !== next.backupCopyDir || fresh;
  if (needsRestart) { showMain(); void restart().then(() => showMain()); } else buildMenu();
  return { ok: true };
});

ipcMain.handle('desktop:cancel', (e) => { if (fromOurPage(e)) setupWin?.close(); });

function pickConfig(i: SetupInput): Partial<DesktopConfig> {
  const out: Partial<DesktopConfig> = {};
  if (i.mode === 'local' || i.mode === 'remote') out.mode = i.mode;
  if (typeof i.serverUrl === 'string') out.serverUrl = i.serverUrl.trim();
  if (typeof i.dataDir === 'string') out.dataDir = i.dataDir.trim();
  if (typeof i.backupDir === 'string') out.backupDir = i.backupDir.trim();
  if (typeof i.backupCopyDir === 'string') out.backupCopyDir = i.backupCopyDir.trim();
  if (i.apiPort !== undefined) out.apiPort = Number(i.apiPort);
  if (i.dbPort !== undefined) out.dbPort = Number(i.dbPort);
  if (typeof i.allowNetwork === 'boolean') out.allowNetwork = i.allowNetwork;
  if (typeof i.startWithWindows === 'boolean') out.startWithWindows = i.startWithWindows;
  return out;
}

// ---------- smoke check (automated: WFP_DESKTOP_SMOKE=1, with WFP_DESKTOP_HOME a throw-away folder) ----------

const SMOKE_RUN: FirstRun = {
  platform: { loginId: 'smoke.platform', password: 'Smoke-Platform-1' },
  company: { name: 'Smoke Construction', code: 'SMOKE' },
  owner: { name: 'Smoke Boss', loginId: 'smoke.boss', password: 'Smoke-Boss-1' },
};

async function smokeReport(error: string | null) {
  let title = '';
  let signIn = 0;
  let brand = '';
  if (!error && mainWin) {
    await new Promise((r) => setTimeout(r, 1500));
    title = await mainWin.webContents.executeJavaScript('document.title').catch(() => '');
    const r = await fetch(`${appOrigin}/api/v1/auth/login`, {
      method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ loginId: SMOKE_RUN.owner.loginId, password: SMOKE_RUN.owner.password }),
    }).catch(() => null);
    signIn = r?.status ?? 0;
    brand = await fetch(`${appOrigin}/api/v1/brand`).then((x) => x.json() as Promise<{ data?: { name?: string } }>).then((x) => x.data?.name ?? '').catch(() => '');
  }
  fs.writeFileSync(path.join(home, 'smoke.json'), JSON.stringify({ ok: !error && signIn === 200, error, title, brand, signIn, url: appOrigin, version: app.getVersion() }, null, 2));
  await quit();
}

async function smokeConfig() {
  config = {
    ...defaults(home), dataDir: path.join(home, 'Data'), backupDir: path.join(home, 'Backups'),
    apiPort: Number(process.env.WFP_SMOKE_API_PORT || 4391), dbPort: Number(process.env.WFP_SMOKE_DB_PORT || 54391), allowNetwork: false, startWithWindows: false,
  };
  const existing = readKeys(config.dataDir);
  secrets = existing ?? { db: newDbSecrets(), jwtSecret: newSecret(48) };
  writeKeys(config.dataDir, secrets);
  if (!existing) firstRun = SMOKE_RUN;
  await store.save(config, secrets);
}

// ---------- go ----------

app.whenReady().then(async () => {
  Menu.setApplicationMenu(null);
  const saved = store.exists() ? await store.load() : null;
  if (saved) { config = saved.config; secrets = saved.secrets ?? (saved.config.mode === 'local' ? readKeys(saved.config.dataDir) : null); }
  if (SMOKE && !config) {
    await smokeConfig();
    await start();
    return;
  }
  if (!config) { openSetup('first'); return; }
  applyLoginItem();
  await start();
});

app.on('window-all-closed', () => { /* stays in the tray */ });
app.on('before-quit', (e) => {
  if (quitting) return;
  e.preventDefault();
  void quit();
});
