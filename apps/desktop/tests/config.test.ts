import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { newDbSecrets } from '../../server/src/database';
import {
  ConfigStore, cleanServerUrl, configProblem, defaults, firstRunProblem, readKeys, writeKeys, type Cipher, type FirstRun, type Secrets,
} from '../src/config';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfp-desktop-cfg-'));
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

// Stands in for Windows encryption: reverses the bytes, so the file never holds the plain text.
const fake: Cipher = { available: async () => true, encrypt: async (s) => Buffer.from(s, 'utf8').reverse(), decrypt: async (b) => Buffer.from(b).reverse().toString('utf8') };
const secrets: Secrets = { db: newDbSecrets(), jwtSecret: 'x'.repeat(48) };

describe('desktop settings', () => {
  it('saves and loads, with the passwords encrypted in the file', async () => {
    const store = new ConfigStore(path.join(dir, 'desktop.json'), fake);
    expect(await store.load()).toBeNull();
    const cfg = { ...defaults(dir), appliedVersion: '1.0.0', backupCopyDir: 'E:\\Copies' };
    await store.save(cfg, secrets);
    const text = fs.readFileSync(path.join(dir, 'desktop.json'), 'utf8');
    expect(text).not.toContain(secrets.db.appPassword);
    expect(text).not.toContain(secrets.jwtSecret);
    expect(await store.load()).toEqual({ config: cfg, secrets });
  });

  it('a settings file from an older version gains the new settings with their defaults', async () => {
    const file = path.join(dir, 'old.json');
    const { backupCopyDir: _, ...old } = defaults(dir);
    fs.writeFileSync(file, JSON.stringify(old));
    expect((await new ConfigStore(file, fake).load())?.config.backupCopyDir).toBe('');
  });

  it('still works when Windows encryption is not available', async () => {
    const store = new ConfigStore(path.join(dir, 'plain.json'), { ...fake, available: async () => false });
    await store.save(defaults(dir), secrets);
    expect((await store.load())?.secrets).toEqual(secrets);
  });

  it('keeps a copy of the database passwords in the data folder', () => {
    const data = path.join(dir, 'Data');
    expect(readKeys(data)).toBeNull();
    writeKeys(data, secrets);
    expect(readKeys(data)).toEqual(secrets);
  });

  it('default folders are under Documents, in a folder named after the product', () => {
    const d = defaults('C:\\Users\\x\\Documents', 'Workforce and Payroll');
    expect(d.dataDir).toBe(path.join('C:\\Users\\x\\Documents', 'Workforce and Payroll', 'Data'));
    expect(d.backupDir).toBe(path.join('C:\\Users\\x\\Documents', 'Workforce and Payroll', 'Backups'));
    expect(d).toMatchObject({ mode: 'local', apiPort: 4330, dbPort: 54333, backupCopyDir: '' });
  });

  it('checks what the setup screen sends', () => {
    const ok = defaults(dir);
    expect(configProblem(ok)).toBeNull();
    expect(configProblem({ ...ok, mode: undefined })).toMatch(/where the data/);
    expect(configProblem({ ...ok, dataDir: 'relative' })).toMatch(/folder for the data/);
    expect(configProblem({ ...ok, backupDir: path.join(ok.dataDir, 'pgdata', 'b') })).toMatch(/inside the database/);
    expect(configProblem({ ...ok, backupCopyDir: 'relative' })).toMatch(/full folder path/);
    expect(configProblem({ ...ok, backupCopyDir: path.join(ok.backupDir, 'copy') })).toMatch(/outside the backup folder/);
    expect(configProblem({ ...ok, backupCopyDir: path.join(dir, 'Elsewhere') })).toBeNull();
    expect(configProblem({ ...ok, apiPort: 80 })).toMatch(/program port/);
    expect(configProblem({ ...ok, dbPort: ok.apiPort })).toMatch(/different ports/);
    expect(configProblem({ mode: 'remote', serverUrl: 'not a url' })).toMatch(/server address/);
    expect(configProblem({ mode: 'remote', serverUrl: 'ftp://x' })).toMatch(/http/);
    expect(configProblem({ mode: 'remote', serverUrl: 'http://192.168.1.10:4320' })).toBeNull();
  });

  it('a server address is cleaned, and a bare one gets http:// and the server port', () => {
    expect(cleanServerUrl(' http://192.168.1.10:4320/login?x=1 ')).toBe('http://192.168.1.10:4320');
    expect(cleanServerUrl('192.168.1.10')).toBe('http://192.168.1.10:4320');
    expect(cleanServerUrl('hr.example.com:8080')).toBe('http://hr.example.com:8080');
    expect(cleanServerUrl('https://hr.example.com')).toBe('https://hr.example.com');
  });
});

describe('first start on new data', () => {
  const good: FirstRun = {
    platform: { loginId: 'platform', password: 'Platform-123' },
    company: { name: 'Hill Side Builders', code: 'HSB' },
    owner: { name: 'Site Boss', loginId: 'boss', password: 'Boss-12345' },
  };

  it('accepts a complete form', () => {
    expect(firstRunProblem(good)).toBeNull();
  });

  it('names the first thing to fix', () => {
    expect(firstRunProblem(undefined)).toMatch(/Fill in/);
    expect(firstRunProblem({ ...good, platform: { ...good.platform, loginId: 'a' } })).toMatch(/Platform owner User ID/);
    expect(firstRunProblem({ ...good, platform: { ...good.platform, password: 'short' } })).toMatch(/^Platform owner: /);
    expect(firstRunProblem({ ...good, company: { ...good.company, name: ' ' } })).toMatch(/company name/);
    expect(firstRunProblem({ ...good, company: { ...good.company, code: 'H' } })).toMatch(/Company code/);
    expect(firstRunProblem({ ...good, company: { ...good.company, code: 'TOO LONG CODE' } })).toMatch(/Company code/);
    expect(firstRunProblem({ ...good, owner: { ...good.owner, name: '' } })).toMatch(/Super Administrator's name/);
    expect(firstRunProblem({ ...good, owner: { ...good.owner, loginId: 'x' } })).toMatch(/Super Administrator User ID/);
    expect(firstRunProblem({ ...good, owner: { ...good.owner, loginId: 'Platform' } })).toMatch(/of their own/);
    expect(firstRunProblem({ ...good, owner: { ...good.owner, password: '1234567' } })).toMatch(/^Super Administrator: /);
  });
});
