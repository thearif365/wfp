import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  apiServiceXml, caddyServiceXml, caddyfile, copyDirProblem, databaseEnv, domainProblem, dumpName, newSecrets, parseEnv, postgresConf,
  secretsFromFiles, serverEnv, withBackupFolders, type ServerOptions,
} from '../src/settings';

const o: ServerOptions = {
  installDir: 'C:\\WorkforcePayroll', backupDir: 'D:\\Backups', backupCopyDir: 'E:\\Copy', port: 4320, dbPort: 54332,
  access: ['lan', 'caddy'], domain: 'payroll.example.com',
};

describe('server settings files', () => {
  it('the API settings name the restricted role, the bundled pg_dump, the data folders and only a local proxy', () => {
    const s = newSecrets();
    const env = parseEnv(serverEnv(o, s));
    expect(env.DATABASE_URL).toContain('wfp_app:');
    expect(env.DATABASE_URL).toMatch(/@127\.0\.0\.1:54332\/wfp$/);
    expect(env.DATABASE_URL_ADMIN).toContain('wfp_migrator:');
    expect(env.JWT_SECRET.length).toBeGreaterThanOrEqual(48);
    expect(env.PG_DUMP_PATH).toBe('C:\\WorkforcePayroll\\runtime\\pgsql\\bin\\pg_dump.exe');
    expect(env.BACKUP_DIR).toBe('D:\\Backups');
    expect(env.BACKUP_COPY_DIR).toBe('E:\\Copy');
    expect(env.FILES_DIR).toBe('C:\\WorkforcePayroll\\data\\files');
    expect(env.WEB_DIR).toBe('C:\\WorkforcePayroll\\app\\web');
    expect(env.CORS_ORIGINS).toBe('http://localhost:4320,https://payroll.example.com');
    expect(env.TRUST_PROXY).toBe('loopback');
    expect(env.NODE_ENV).toBe('production');
    // the database owner's password is not in the API's file
    expect(serverEnv(o, s)).not.toContain(s.db.superPassword);
    expect(parseEnv(serverEnv({ ...o, backupCopyDir: '' }, s)).BACKUP_COPY_DIR).toBeUndefined();
  });

  it('reads both files back into the same passwords', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfp-kit-'));
    const s = newSecrets();
    fs.writeFileSync(path.join(dir, 'server.env'), `\uFEFF${serverEnv(o, s)}`.replace(/\n/g, '\r\n'));
    fs.writeFileSync(path.join(dir, 'database.env'), databaseEnv(o, s));
    expect(secretsFromFiles(path.join(dir, 'server.env'), path.join(dir, 'database.env'))).toEqual({ secrets: s, dbPort: 54332 });
    fs.rmSync(dir, { recursive: true, force: true });
  });

  it('setup again changes only the backup folders', () => {
    const s = newSecrets();
    const text = serverEnv({ ...o, backupCopyDir: '' }, s);
    expect(withBackupFolders(text, undefined, undefined)).toBeNull();
    const added = withBackupFolders(text, undefined, 'F:\\Second')!;
    expect(parseEnv(added)).toEqual({ ...parseEnv(text), BACKUP_COPY_DIR: 'F:\\Second' });
    const moved = withBackupFolders(added, 'G:\\Backups', 'H:\\Copy')!;
    expect(parseEnv(moved)).toMatchObject({ BACKUP_DIR: 'G:\\Backups', BACKUP_COPY_DIR: 'H:\\Copy', JWT_SECRET: s.jwtSecret });
    expect(parseEnv(withBackupFolders(moved, undefined, '')!).BACKUP_COPY_DIR).toBeUndefined();
    expect(withBackupFolders(added, undefined, 'F:\\Second')).toBeNull();
  });

  it('the second backup folder must be a full path outside the backups folder', () => {
    expect(copyDirProblem('D:\\Backups', '')).toBeNull();
    expect(copyDirProblem('D:\\Backups', 'E:\\Backups')).toBeNull();
    expect(copyDirProblem('D:\\Backups', '\\\\nas\\share\\backups')).toBeNull();
    expect(copyDirProblem('D:\\Backups', 'D:\\Backups\\copy')).toMatch(/outside the backups folder/);
    expect(copyDirProblem('D:\\Backups', 'd:\\backups')).toMatch(/outside the backups folder/);
    expect(copyDirProblem('D:\\Backups\\wfp', 'D:\\Backups')).toMatch(/outside the backups folder/);
    expect(copyDirProblem('D:\\Backups', 'copy')).toMatch(/not a full folder path/);
  });

  it('the database listens on this computer only', () => {
    const c = postgresConf(54332);
    expect(c).toContain("listen_addresses = '127.0.0.1'");
    expect(c).toContain('port = 54332');
  });

  it('service definitions point at the installed files, name the settings file and escape them', () => {
    const api = apiServiceXml('C:\\Pay & Staff', 'Tameer <HR>');
    expect(api).toContain('<executable>C:\\Pay &amp; Staff\\runtime\\node\\node.exe</executable>');
    expect(api).toContain('<depend>WFPDB</depend>');
    expect(api).toContain('<env name="WFP_ENV_FILE" value="C:\\Pay &amp; Staff\\config\\server.env"/>');
    expect(api).toContain('<name>Tameer &lt;HR&gt; (program)</name>');
    expect(caddyServiceXml('C:\\WorkforcePayroll', 'X')).toContain('run --config "C:\\WorkforcePayroll\\config\\Caddyfile" --adapter caddyfile');
    expect(caddyfile('payroll.example.com', 4320)).toContain('reverse_proxy 127.0.0.1:4320');
  });

  it('checks the domain', () => {
    expect(domainProblem('payroll.example.com')).toBeNull();
    expect(domainProblem('https://payroll.example.com')).toMatch(/not a domain/);
    expect(domainProblem('localhost')).toMatch(/not a domain/);
    expect(domainProblem('')).toMatch(/Type the internet address/);
  });

  it('names a backup the way the program lists it', () => {
    expect(dumpName(new Date('2026-12-11T09:05:07Z'))).toBe('database-20261211-090507-manual.dump');
  });
});

describe('kit scripts', () => {
  const kit = path.resolve(__dirname, '..', 'kit');
  const read = (f: string) => fs.readFileSync(path.join(kit, f), 'utf8');

  it('ask for an 8-character password, as the program does', () => {
    expect(read('common.ps1')).toContain('$pa.Length -lt 8');
    expect(read('common.ps1')).not.toMatch(/exactly 6/);
    expect(read('README.txt')).toContain('at least 8 characters');
  });

  it('every script can be tried with -DryRun and never names a product in its code', () => {
    for (const f of ['setup.ps1', 'update.ps1', 'uninstall.ps1']) {
      expect(read(f)).toContain('[switch]$DryRun');
      expect(read(f)).not.toMatch(/__[A-Z_]+__/);
    }
    expect(read('setup.ps1')).toContain('-BackupCopyDir');
    for (const f of ['setup.cmd', 'update.cmd', 'uninstall.cmd']) expect(read(f)).toMatch(/\r\n/);
  });
});
