/**
 * The program's side of the restore rehearsal (rehearse.ts starts it, pointed at one scratch database and its own folders).
 *   big                      add the speed test's company (2,000 people, a year of attendance)
 *   backup                   the daily run, as the scheduler makes it: one file per company, then the whole database (pg_dump)
 *   check                    the program works on a restored copy: sign-in, the main screens, every document sent unchanged
 *   big-owner                an owner for that company, perf.owner
 *   company-backup [login]   a company backup, made by its owner on the Backups page (demo.admin unless another is named)
 *   company-restore <name> [login]   that backup put back on the same page
 * Prints one line of JSON at the end; everything else goes to stderr.
 */
import '../tests/db-guard';
import { createHash } from 'node:crypto';
import request from 'supertest';
import { createApp } from '../src/app';
import { runAll } from '../src/modules/backups/database-backups';
import { fill } from '../tests-perf/fill';
import { admin, makeUser, signIn } from '../tests/helpers';

const [step, arg] = process.argv.slice(2);
const password = process.env.SEED_DEMO_PASSWORD!;
const app = createApp();
const say = (out: unknown) => process.stdout.write(`\n${JSON.stringify(out)}\n`);

async function main() {
  if (step === 'big') { await fill(); return say({}); }
  if (step === 'backup') return say(await runAll(''));

  if (step === 'check') {
    const hr = await signIn(app, 'demo.hr', password);
    const get = async (url: string) => {
      const r = await request(app).get(`/api/v1${url}`).set('Authorization', hr);
      if (r.status !== 200) throw new Error(`${url}: ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
      return r.body.data;
    };
    const screens: Record<string, number> = {};
    for (const [name, url] of [
      ['dashboard', '/reports/dashboard'], ['labor', '/employees?category=labor'], ['staff', '/employees?category=staff'], ['attendance days', '/attendance/days'],
      ['pending', '/attendance/pending'], ['leave', '/leave'], ['medical leave', '/medical-leave'], ['payroll runs', '/payroll/runs'],
    ] as const) {
      const d = await get(url);
      screens[name] = Array.isArray(d) ? d.length : Array.isArray(d?.rows) ? d.rows.length : Array.isArray(d?.sites) ? d.sites.length : 1;
    }
    const boss = await signIn(app, 'demo.admin', password);
    const log = await request(app).get('/api/v1/audit').set('Authorization', boss);
    if (log.status !== 200) throw new Error(`/audit: ${log.status}`);
    screens['audit log'] = log.body.data.rows?.length ?? 1;
    // Every document: the bytes the program sends are the bytes it stored (their SHA-256 is their name). Photos are checked on disk.
    // A medical certificate is sent from its medical leave.
    const files = await admin.employeeFile.findMany({ where: { kind: { not: 'photo' } }, select: { id: true, employeeId: true, sha256: true, kind: true } });
    const ills = new Map((await admin.medicalLeave.findMany({ where: { certificateId: { not: null } }, select: { id: true, certificateId: true } })).map((m) => [m.certificateId!, m.id]));
    let same = 0;
    const broken: string[] = [];
    for (const f of files) {
      const r = await request(app).get(f.kind === 'certificate' ? `/api/v1/medical-leave/${ills.get(f.id)}/certificate` : `/api/v1/employees/${f.employeeId}/documents/${f.id}/file`).set('Authorization', hr).buffer(true).parse((res, cb) => {
        const parts: Buffer[] = []; res.on('data', (c: Buffer) => parts.push(c)); res.on('end', () => cb(null, Buffer.concat(parts)));
      });
      if (r.status === 200 && createHash('sha256').update(r.body as Buffer).digest('hex') === f.sha256) same += 1; else broken.push(`${f.id}: ${r.status}`);
    }
    return say({ screens, files: files.length, sameFiles: same, broken });
  }

  if (step === 'big-owner') {
    const c = await admin.company.findUniqueOrThrow({ where: { code: 'T_PERF' } });
    await makeUser('perf.owner', password, 'company_owner', c.id);
    return say({});
  }
  const owner = await signIn(app, (step === 'company-restore' ? process.argv[4] : arg) ?? 'demo.admin', password);
  if (step === 'company-backup') {
    const r = await request(app).post('/api/v1/backups').set('Authorization', owner);
    if (r.status !== 201 && r.status !== 200) throw new Error(`backup: ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
    return say(r.body.data);
  }
  if (step === 'company-restore') {
    const r = await request(app).post(`/api/v1/backups/${arg}/restore?wait=true`).set('Authorization', owner);
    if (r.status !== 200) throw new Error(`restore: ${r.status} ${JSON.stringify(r.body).slice(0, 200)}`);
    return say(r.body.data);
  }
  throw new Error(`Unknown step "${step}".`);
}

main().then(async () => { await admin.$disconnect(); process.exit(0); }, async (e) => { console.error(e); await admin.$disconnect(); process.exit(1); });
