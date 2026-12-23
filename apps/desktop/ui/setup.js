// First start and Desktop settings. Talks to the main process only through window.desktop (preload.js).
const $ = (id) => document.getElementById(id);
const kind = new URLSearchParams(location.search).get('kind') || 'first';
let mode = 'local';
let first = true;
let needsFirstRun = true;

function say(text, type = '') {
  const m = $('message');
  m.textContent = text;
  m.className = `message ${type}`;
}

function setMode(next) {
  mode = next;
  for (const b of document.querySelectorAll('.choice')) b.setAttribute('aria-pressed', String(b.dataset.mode === mode));
  $('local').hidden = mode !== 'local';
  $('remote').hidden = mode !== 'remote';
  say('');
}

/** New data asks for the platform owner, the company and its Super Administrator; existing data opens as it is. */
async function inspectData() {
  const r = await window.desktop.inspect($('dataDir').value.trim());
  needsFirstRun = r.needsFirstRun;
  $('firstRun').hidden = !needsFirstRun;
  $('existing').hidden = !r.hasData || r.pending || (!first && $('dataDir').value.trim() === window.currentDataDir);
}

/** The same suggestion as the company code boxes in the app: the first letters of the name, upper case. */
function suggestCode(name) {
  const words = name.toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ').split(/\s+/).filter((w) => w && !['PVT', 'LTD', 'THE', 'AND', 'CO'].includes(w));
  if (!words.length) return '';
  const code = words.length === 1 ? words[0].slice(0, 6) : words.map((w) => w[0]).join('').slice(0, 10);
  return code.length >= 2 ? code : words[0].slice(0, 6);
}

async function init() {
  const info = await window.desktop.info();
  first = info.first;
  const c = info.config;
  window.currentDataDir = info.first ? '' : c.dataDir;
  const name = (info.brand && info.brand.name) || info.product;
  $('title').textContent = `Set up ${name}`;
  if (kind === 'settings') {
    $('title').textContent = 'Desktop settings';
    $('intro').textContent = `Version ${info.version}. Changes to the data, folders or ports restart the program.`;
    $('save').textContent = 'Save';
  } else {
    $('cancel').textContent = 'Quit';
  }
  setMode(c.mode);
  $('dataDir').value = c.dataDir;
  $('backupDir').value = c.backupDir;
  $('backupCopyDir').value = c.backupCopyDir || '';
  $('serverUrl').value = c.serverUrl;
  $('allowNetwork').checked = c.allowNetwork;
  $('startWithWindows').checked = c.startWithWindows;
  $('apiPort').value = c.apiPort;
  $('dbPort').value = c.dbPort;
  await inspectData();
}

for (const b of document.querySelectorAll('.choice')) b.addEventListener('click', () => setMode(b.dataset.mode));

for (const b of document.querySelectorAll('[data-pick]')) {
  b.addEventListener('click', async () => {
    const input = $(b.dataset.pick);
    const picked = await window.desktop.pickFolder(input.value);
    if (picked) { input.value = picked; if (input.id === 'dataDir') await inspectData(); }
  });
}
$('dataDir').addEventListener('change', inspectData);

// Tab in an empty code box fills the suggestion, as in the app.
$('companyCode').addEventListener('keydown', (e) => {
  if (e.key === 'Tab' && !e.shiftKey && !$('companyCode').value.trim()) {
    const s = suggestCode($('companyName').value);
    if (s) { $('companyCode').value = s; e.preventDefault(); }
  }
});
$('companyCode').addEventListener('input', () => { $('companyCode').value = $('companyCode').value.toUpperCase(); });
$('companyCode').placeholder = '';
$('companyName').addEventListener('input', () => { $('companyCode').placeholder = suggestCode($('companyName').value); });

$('test').addEventListener('click', async () => {
  say('Testing…');
  const r = await window.desktop.testServer($('serverUrl').value);
  say(r.message || '', r.ok ? 'ok' : 'error');
});

$('cancel').addEventListener('click', () => window.desktop.cancel());

$('save').addEventListener('click', async () => {
  const btn = $('save');
  btn.disabled = true;
  const fresh = mode === 'local' && needsFirstRun;
  say(fresh ? 'Setting up… the first start takes about a minute.' : 'Saving…');
  const r = await window.desktop.save({
    mode,
    serverUrl: $('serverUrl').value,
    dataDir: $('dataDir').value,
    backupDir: $('backupDir').value,
    backupCopyDir: $('backupCopyDir').value,
    allowNetwork: $('allowNetwork').checked,
    startWithWindows: $('startWithWindows').checked,
    apiPort: Number($('apiPort').value),
    dbPort: Number($('dbPort').value),
    firstRun: fresh ? {
      platform: { loginId: $('platformLogin').value, password: $('platformPassword').value },
      company: { name: $('companyName').value, code: $('companyCode').value },
      owner: { name: $('ownerName').value, loginId: $('ownerLogin').value, password: $('ownerPassword').value },
    } : undefined,
  });
  if (r && r.error) { say(r.error, 'error'); btn.disabled = false; }
});

document.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') $('save').click(); });

init().catch((e) => say(String(e && e.message || e), 'error'));
