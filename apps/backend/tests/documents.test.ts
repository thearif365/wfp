import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DOCUMENT_MAX_MB, documentWarning, isIsoDate, MODULE_KEYS, rolePermissions } from '@wfp/shared';
import { createApp } from '../src/app';
import { backupFiles } from '../src/modules/backups/backups.service';
import { cleanName } from '../src/modules/employees/documents.service';
import { provisionCompany } from '../src/services/company-setup';
import { companyFiles, readStored, sweepFiles } from '../src/services/files';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';

const app = createApp();
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'wfp-docs-'));
process.env.BACKUP_DIR = path.join(temp, 'backups');
process.env.FILES_DIR = path.join(temp, 'files');
const PW = 'Do#12345';
const PNG = (n: number) => Buffer.concat([Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'), Buffer.from([n])]);
const PDF = Buffer.from('%PDF-1.4\n% made up\n%%EOF');

let tenantId = '', ali = '', sara = '', cnic = '', medical = '';
let boss = '', hr = '', viewer = '', keeper = '', stranger = '';
const call = (auth: string, m: 'get' | 'post' | 'put' | 'delete', p: string) => request(app)[m](`/api/v1${p}`).set('Authorization', auth);
const send = (auth: string, m: 'post' | 'put', p: string, b: Buffer) => call(auth, m, p).set('Content-Type', 'application/octet-stream').send(b);
const add = (auth: string, b: Buffer, query = '', id = ali) => send(auth, 'post', `/employees/${id}/documents?typeId=${cnic}&name=front.png${query}`, b);
const message = (r: request.Response) => r.body.error?.message as string;
const stored = () => fs.readdirSync(companyFiles(tenantId)).sort();

beforeAll(async () => {
  const co = await makeCompany('T_DOC', MODULE_KEYS);
  const other = await makeCompany('T_DOC2', MODULE_KEYS);
  tenantId = co.company.id;
  for (const c of [co, other]) await admin.$transaction((tx) => provisionCompany(tx, c.company.id));
  const item = async (kind: string, code: string) => (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind, code } })).id;
  [cnic, medical] = [await item('document_type', 'CNIC'), await item('document_type', 'MEDICAL')];
  const mason = await item('designation', 'MASON');
  const person = async (number: string, name: string) => (await admin.employee.create({ data: {
    tenantId, number, category: 'labor', name, designationId: mason, joiningDate: new Date('2026-01-01'), assignments: { create: [{ siteId: co.site.id, fromDate: new Date('2026-01-01') }] },
  } })).id;
  [ali, sara] = [await person('L-1', 'Made-up Ali'), await person('L-2', 'Made-up Sara')];
  const make = async (id: string, permissions: string[]) => {
    const u = await makeUser(`t_doc_${id}`, PW, 'user', tenantId);
    await admin.userSite.create({ data: { tenantId, userId: u.id, siteId: co.site.id, permissions } });
  };
  await makeUser('t_doc_boss', PW, 'company_owner', tenantId);
  await makeUser('t_doc_other', PW, 'company_owner', other.company.id);
  await make('hr', rolePermissions('hr-officer', MODULE_KEYS));
  await make('viewer', [...rolePermissions('management', MODULE_KEYS), 'documents.view']);
  await make('keeper', rolePermissions('timekeeper', MODULE_KEYS));
  [boss, hr, viewer, keeper, stranger] = (await Promise.all(['boss', 'hr', 'viewer', 'keeper', 'other'].map((u) => signIn(app, `t_doc_${u}`, PW)))) as [string, string, string, string, string];
});
afterAll(async () => {
  await dropCompany('T_DOC'); await dropCompany('T_DOC2');
  await admin.$disconnect();
  fs.rmSync(temp, { recursive: true, force: true });
});

describe('helpers', () => {
  it('warns before a document runs out; its last day still counts', () => {
    expect(documentWarning(null, '2026-12-19', 30)).toBeNull();
    expect(documentWarning('2026-12-18', '2026-12-19', 0)).toBe('expired');
    expect(documentWarning('2026-12-19', '2026-12-19', 0)).toBeNull();
    expect(documentWarning('2026-12-19', '2026-12-19', 30)).toBe('soon');
    expect(documentWarning('2027-01-18', '2026-12-19', 30)).toBe('soon');
    expect(documentWarning('2027-01-19', '2026-12-19', 30)).toBeNull();
  });
  it('knows which days exist', () => {
    expect(['2027-02-28', '2028-02-29', '2027-12-31'].every(isIsoDate)).toBe(true);
    expect(['2027-02-29', '2027-02-31', '2027-04-31', '2027-13-01', '27-01-01', ''].some(isIsoDate)).toBe(false);
  });
  it('cleans file names', () => {
    expect(cleanName('C:\\Users\\x\\cnic "front".jpg')).toBe('cnic front.jpg');
    expect(cleanName('../../etc/passwd')).toBe('passwd');
    expect(cleanName('شناختی کارڈ.pdf')).toBe('شناختی کارڈ.pdf');
    expect(cleanName('')).toBe('document');
  });
});

describe('photo', () => {
  it('everyone who sees the person sees it; only people who may change the record set it', async () => {
    expect((await send(keeper, 'put', `/employees/${ali}/photo`, PNG(1))).status).toBe(403);
    expect((await call(hr, 'get', `/employees/${ali}/photo`)).status).toBe(404);
    const first = (await send(hr, 'put', `/employees/${ali}/photo`, PNG(1))).body.data.photo;
    expect(first).toBeTruthy();
    const seen = await call(keeper, 'get', `/employees/${ali}/photo`);
    expect(seen.status).toBe(200);
    expect(seen.headers['content-type']).toBe('image/png');
    expect(Buffer.compare(seen.body, PNG(1))).toBe(0);
    const second = (await send(hr, 'put', `/employees/${ali}/photo`, PNG(2))).body.data.photo;
    expect(second).not.toBe(first);
    expect(await admin.employeeFile.count({ where: { employeeId: ali, kind: 'photo' } })).toBe(1);
    expect((await call(stranger, 'get', `/employees/${ali}/photo`)).status).toBe(404);
    expect((await call(hr, 'delete', `/employees/${ali}/photo`)).body.data.photo).toBeNull();
    expect((await call(keeper, 'get', `/employees/${ali}/photo`)).status).toBe(404);
  });
  it('must be a small picture', async () => {
    expect(message(await send(hr, 'put', `/employees/${ali}/photo`, PDF))).toMatch(/JPG, PNG or WebP/);
    expect(message(await send(hr, 'put', `/employees/${ali}/photo`, Buffer.concat([PNG(1), Buffer.alloc(600 * 1024)])))).toMatch(/too big/);
    expect(message(await call(hr, 'put', `/employees/${ali}/photo`))).toMatch(/Pick a file/);
  });
});

describe('documents', () => {
  let doc = '';
  it('HR adds one, with type, date and note, and reads it back', async () => {
    const r = await add(hr, PNG(3), '&validUntil=2027-01-05&note=Front');
    expect(r.status).toBe(201);
    expect(r.body.data.documents).toMatchObject([{ type: { name: 'CNIC copy' }, name: 'front.png', mime: 'image/png', validUntil: '2027-01-05', note: 'Front', addedBy: 'Test t_doc_hr' }]);
    doc = r.body.data.documents[0].id;
    const file = await call(hr, 'get', `/employees/${ali}/documents/${doc}/file`);
    expect(Buffer.compare(file.body, PNG(3))).toBe(0);
    expect(file.headers['content-security-policy']).toContain('sandbox');
    expect(file.headers['cache-control']).toContain('no-store');
    expect(file.headers['x-content-type-options']).toBe('nosniff');
  });

  it('are hidden without the right "See documents"', async () => {
    const r = await call(keeper, 'get', `/employees/${ali}`);
    expect(r.status).toBe(200);
    expect(r.body.data).not.toHaveProperty('documents');
    expect((await call(keeper, 'get', `/employees/${ali}/documents/${doc}/file`)).status).toBe(403);
    expect((await add(keeper, PNG(4))).status).toBe(403);
    expect((await call(stranger, 'get', `/employees/${ali}/documents/${doc}/file`)).status).toBe(404);
  });

  it('seeing is not changing', async () => {
    expect((await call(viewer, 'get', `/employees/${ali}`)).body.data.documents).toHaveLength(1);
    expect((await call(viewer, 'get', `/employees/${ali}/documents/${doc}/file`)).status).toBe(200);
    expect((await add(viewer, PNG(4))).status).toBe(403);
    expect((await call(viewer, 'put', `/employees/${ali}/documents/${doc}`).send({ typeId: cnic })).status).toBe(403);
    expect((await call(viewer, 'delete', `/employees/${ali}/documents/${doc}`)).status).toBe(403);
  });

  it('goes by what is inside the file, not its name', async () => {
    for (const bad of ['<html><script>alert(1)</script>', 'MZ program', '<svg xmlns="http://www.w3.org/2000/svg"/>']) {
      expect(message(await add(hr, Buffer.from(bad)))).toMatch(/PDF file or a JPG/);
    }
    expect((await add(hr, PDF)).body.data.documents).toHaveLength(2);
  });

  it('refuses a file that is too big, the same file twice, and a wrong type or date', async () => {
    const big = await add(hr, Buffer.concat([PNG(5), Buffer.alloc(DOCUMENT_MAX_MB * 1024 * 1024)]));
    expect(big.status).toBe(413);
    expect(message(big)).toMatch(/too big/);
    expect(message(await add(hr, PNG(3)))).toBe('This file is already here, as CNIC copy.');
    expect((await add(hr, PNG(3), '', sara)).status).toBe(201); // another person may share it
    expect((await send(hr, 'post', `/employees/${ali}/documents?typeId=${tenantId}&name=a.png`, PNG(6))).status).toBe(400);
    expect((await add(hr, PNG(6), '&validUntil=2027-02-31')).status).toBe(400);
  });

  it('details can be corrected; another person\'s document cannot be reached through this one', async () => {
    const r = await call(hr, 'put', `/employees/${ali}/documents/${doc}`).send({ typeId: medical, validUntil: '', note: '' });
    expect(r.body.data.documents.find((d: { id: string }) => d.id === doc)).toMatchObject({ type: { name: 'Medical certificate' }, validUntil: null, note: null });
    for (const m of ['get', 'put', 'delete'] as const) {
      const p = `/employees/${sara}/documents/${doc}${m === 'get' ? '/file' : ''}`;
      expect((await (m === 'put' ? call(hr, m, p).send({ typeId: cnic }) : call(hr, m, p))).status).toBe(404);
    }
  });

  it('a document type in use cannot be deleted, and the log says who did what', async () => {
    expect(message(await call(boss, 'delete', `/lists/document_type/${cnic}`))).toMatch(/is used/);
    const log = await admin.auditLog.findMany({ where: { tenantId, entity: 'employee_document' } });
    expect(log.map((l) => l.action).sort()).toEqual(['create', 'create', 'create', 'update']);
  });

  it('one removed is gone at once; its content goes later, and only when nobody else uses it', async () => {
    expect((await call(hr, 'delete', `/employees/${ali}/documents/${doc}`)).status).toBe(200);
    expect((await call(hr, 'get', `/employees/${ali}/documents/${doc}/file`)).status).toBe(404);
    const used = new Set((await admin.employeeFile.findMany({ where: { tenantId } })).map((f) => f.sha256));
    const before = stored().length;
    expect(await sweepFiles(tenantId, used)).toBe(0); // younger than a day
    expect(stored()).toHaveLength(before);
    expect(await sweepFiles(tenantId, used, Date.now() + 2 * 86_400_000)).toBeGreaterThan(0);
    expect(stored()).toEqual([...used].sort()); // Sara's copy of the same file is still there
  });
});

describe('backup', () => {
  it('brings back a document and its content after both were lost', async () => {
    const made = await call(boss, 'post', '/backups');
    expect(made.body.data.filesMissing).toBe(0);
    expect(fs.readdirSync(backupFiles(tenantId)).sort()).toEqual(stored());
    const doc = (await call(hr, 'get', `/employees/${sara}`)).body.data.documents[0];
    await call(hr, 'delete', `/employees/${sara}/documents/${doc.id}`);
    fs.rmSync(companyFiles(tenantId), { recursive: true });
    const back = await call(boss, 'post', `/backups/${made.body.data.name}/restore?wait=true`);
    expect(back.body.data).toMatchObject({ filesMissing: 0 });
    hr = await signIn(app, 't_doc_hr', PW); // a restore signs everyone else out
    expect(Buffer.compare((await call(hr, 'get', `/employees/${sara}/documents/${doc.id}/file`)).body, PNG(3))).toBe(0);
  });
  it('a missing file is said plainly, and a path is never followed', async () => {
    const doc = (await call(hr, 'get', `/employees/${sara}`)).body.data.documents[0];
    fs.rmSync(companyFiles(tenantId), { recursive: true });
    const r = await call(hr, 'get', `/employees/${sara}/documents/${doc.id}/file`);
    expect(r.status).toBe(404);
    expect(message(r)).toMatch(/missing on the server/);
    await expect((async () => readStored(tenantId, '../../.env'))()).rejects.toThrow();
  });
});
