import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { copyOutside } from '../src/modules/backups/outside-copy';
import { settled } from '../src/modules/backups/restore-jobs';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

/**
 * Phase 10: a restore runs in the background (a large one takes longer than Cloudflare waits for an answer),
 * and the daily backups get an outside copy in a second folder.
 */
const app = createApp();
process.env.BACKUP_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'wfp-test-'));
const PW = 'Bk#12345';
const api = '/api/v1';
let A: Awaited<ReturnType<typeof makeCompany>>, B: Awaited<ReturnType<typeof makeCompany>>;
let boss = '', other = '', platform = '';
const as = (auth: string) => ({
  get: (p: string) => request(app).get(api + p).set('Authorization', auth),
  post: (p: string) => request(app).post(api + p).set('Authorization', auth).send({}),
  upload: (p: string, b: Buffer) => request(app).post(api + p).set('Authorization', auth).set('Content-Type', 'application/octet-stream').send(b),
});

beforeAll(async () => {
  A = await makeCompany('T_BK');
  B = await makeCompany('T_BK2');
  await makeUser('t_bk_boss', PW, 'company_owner', A.company.id);
  await makeUser('t_bk_other', PW, 'company_owner', B.company.id);
  await makeUser('t_bk_platform', PW, 'platform_owner');
  [boss, other, platform] = await Promise.all(['t_bk_boss', 't_bk_other', 't_bk_platform'].map((u) => signIn(app, u, PW)));
});
afterAll(async () => {
  await settled(A.company.id);
  await dropCompany('T_BK');
  await dropCompany('T_BK2');
  await admin.user.deleteMany({ where: { loginId: 't_bk_platform' } });
  await admin.$disconnect();
  fs.rmSync(process.env.BACKUP_DIR!, { recursive: true, force: true });
});

describe('restore in the background', () => {
  it('answers at once, says it is running, then gives the result; a second one waits its turn', async () => {
    const made = await as(boss).post('/backups');
    expect(made.status).toBe(201);
    await admin.site.update({ where: { id: A.site.id }, data: { name: 'Renamed after the backup' } });
    expect((await as(boss).get('/backups/restore-status')).body.data).toBeNull();

    const r = await as(boss).post(`/backups/${made.body.data.name}/restore`);
    expect(r.status).toBe(202);
    expect(r.body.data).toMatchObject({ status: 'running', result: null });
    const again = await as(boss).post(`/backups/${made.body.data.name}/restore`);
    expect(again.status).toBe(409);
    expect(again.body.error.message).toMatch(/already running/);

    await settled(A.company.id);
    const s = await as(boss).get('/backups/restore-status');
    expect(s.body.data).toMatchObject({ status: 'done', error: null, result: { usersSkipped: [] } });
    expect(s.body.data.result.rows).toBeGreaterThan(0);
    expect(s.body.data.finishedAt).toBeTruthy();
    expect((await admin.site.findUniqueOrThrow({ where: { id: A.site.id } })).name).toBe('Site 1');
    // the safety copy of the data before the restore is listed
    expect((await as(boss).get('/backups')).body.data.map((b: { kind: string }) => b.kind)).toContain('safety');
  });

  it('a wrong file is refused at once, and another company sees nothing of it', async () => {
    const theirs = await as(other).post('/backups');
    const bytes = (await as(other).get(`/backups/${theirs.body.data.name}/download`).buffer(true).parse((res, cb) => {
      const parts: Buffer[] = []; res.on('data', (c: Buffer) => parts.push(c)); res.on('end', () => cb(null, Buffer.concat(parts)));
    })).body as Buffer;
    const r = await as(boss).upload('/backups/restore', bytes);
    expect(r.status).toBe(400);
    expect(r.body.error.message).toMatch(/belongs to another company \(T_BK2\)/);
    expect((await as(boss).upload('/backups/restore', Buffer.from('not a backup'))).status).toBe(400);
    expect((await as(boss).get('/backups/restore-status')).body.data.status).toBe('done'); // the earlier one, unchanged
    expect((await as(other).get('/backups/restore-status')).body.data).toBeNull();
  });

  it('the platform owner restores a company the same way', async () => {
    const list = await as(platform).get(`/platform/backups/companies/${A.company.id}`);
    const name = list.body.data.find((b: { kind: string }) => b.kind === 'manual').name;
    const r = await as(platform).post(`/platform/backups/companies/${A.company.id}/${name}/restore`);
    expect(r.status).toBe(202);
    await settled(A.company.id);
    expect((await as(platform).get(`/platform/backups/companies/${A.company.id}/restore-status`)).body.data).toMatchObject({ status: 'done' });
    // a restore by the platform owner signs out all the company's users; a company owner cannot use the platform routes
    expect((await as(boss).get('/backups')).status).toBe(401);
    boss = await signIn(app, 't_bk_boss', PW);
    expect((await as(boss).get(`/platform/backups/companies/${A.company.id}/restore-status`)).status).toBe(403);
  });

  it('?wait=true answers with the result at the end (scripts)', async () => {
    const made = await as(boss).post('/backups');
    const r = await as(boss).post(`/backups/${made.body.data.name}/restore?wait=true`);
    expect(r.status).toBe(200);
    expect(r.body.data).toMatchObject({ safetyCopy: expect.stringMatching(/-safety\.json\.gz$/) });
  });
});

describe('outside copy of the daily backups', () => {
  const day = (daysAgo: number) => new Date(Date.now() - daysAgo * 86_400_000).toISOString().replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  const id = '11111111-2222-3333-4444-555555555555';
  const hash = 'a'.repeat(64);

  function folders() {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'wfp-copy-src-'));
    const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'wfp-copy-dest-'));
    const put = (rel: string, text = 'x') => { fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true }); fs.writeFileSync(path.join(root, rel), text); };
    return { root, dest, put, done: () => { fs.rmSync(root, { recursive: true, force: true }); fs.rmSync(dest, { recursive: true, force: true }); } };
  }

  it('copies our own files to the same places, then only what is new or changed', async () => {
    const f = folders();
    f.put(`database/database-${day(0)}-auto.dump`, 'dump');
    f.put(`companies/${id}/ACME-${day(0)}-auto.json.gz`, 'company');
    f.put(`companies/${id}/files/${hash}`, 'photo');
    f.put(`companies/${id}/ACME-${day(0)}-auto.json.gz.part`, 'half written');
    f.put('notes.txt', 'not ours');
    expect(await copyOutside(f.root, f.dest, 14)).toEqual({ dir: f.dest, copied: 3, removed: 0 });
    expect(fs.readFileSync(path.join(f.dest, 'companies', id, 'files', hash), 'utf8')).toBe('photo');
    expect(fs.existsSync(path.join(f.dest, 'notes.txt'))).toBe(false);
    expect(fs.existsSync(path.join(f.dest, 'companies', id, `ACME-${day(0)}-auto.json.gz.part`))).toBe(false);
    expect((await copyOutside(f.root, f.dest, 14)).copied).toBe(0);
    f.put(`companies/${id}/ACME-${day(0)}-manual.json.gz`, 'by hand');
    expect((await copyOutside(f.root, f.dest, 14)).copied).toBe(1);
    f.done();
  });

  it('removes only old daily copies there, never the rest, even when the backups folder is empty', async () => {
    const f = folders();
    f.put(`database/database-${day(30)}-auto.dump`);
    f.put(`database/database-${day(30)}-manual.dump`);
    f.put(`companies/${id}/ACME-${day(30)}-auto.json.gz`);
    f.put(`companies/${id}/ACME-${day(30)}-safety.json.gz`);
    f.put(`companies/${id}/ACME-${day(2)}-auto.json.gz`);
    await copyOutside(f.root, f.dest, 0); // 0: keep everything
    fs.rmSync(f.root, { recursive: true, force: true });
    fs.mkdirSync(f.root);
    expect(await copyOutside(f.root, f.dest, 14)).toMatchObject({ copied: 0, removed: 2 });
    expect(fs.readdirSync(path.join(f.dest, 'database'))).toEqual([`database-${day(30)}-manual.dump`]);
    expect(fs.readdirSync(path.join(f.dest, 'companies', id)).sort()).toEqual([`ACME-${day(2)}-auto.json.gz`, `ACME-${day(30)}-safety.json.gz`].sort());
    f.done();
  });

  it('refuses a second folder inside the backups folder', async () => {
    const f = folders();
    await expect(copyOutside(f.root, path.join(f.root, 'copy'), 14)).rejects.toThrow(/inside the backups folder/);
    await expect(copyOutside(f.root, f.root, 14)).rejects.toThrow(/inside the backups folder/);
    f.done();
  });
});
