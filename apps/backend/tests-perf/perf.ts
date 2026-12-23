/**
 * Speed with realistic volume (Phase 10): 12 sites in 4 projects, 2,000 people (1,700 labor, 300 staff) and a year of attendance,
 * then the heavy screens and payrolls are timed through the API, as the browser asks for them.
 *
 *   pnpm --filter @wfp/backend perf            fill, time, remove the company again
 *   pnpm --filter @wfp/backend perf -- --keep  leave the company in the test database to look at
 *   SLOW_QUERY_MS=200 pnpm --filter @wfp/backend perf   also write every database query slower than 200 ms
 *
 * Each step has a budget; the run ends with exit code 1 when one is over it. A company left by --keep is removed first.
 * Only ever on the test database: it stops unless the database name ends in _test. Everybody in it is made up.
 */
import '../tests/db-guard';
import { addDays, MODULE_KEYS, rolePermissions, todayIn } from '@wfp/shared';
import request from 'supertest';
import { createApp } from '../src/app';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser, signIn } from '../tests/helpers';

const CODE = 'T_PERF', PW = 'Sp#12345';
const SITES = 12, LABOR = 1700, STAFF = 300;
const keep = process.argv.includes('--keep');
const app = createApp();
const today = todayIn('Asia/Karachi'), first = addDays(today, -365), last = addDays(today, -1);
const month = addDays(`${today.slice(0, 7)}-01`, -1).slice(0, 7); // last full month

interface Timing { what: string; ms: number; again: number | null; budget: number; slow: boolean; note: string }
const timings: Timing[] = [];
/**
 * Times one request. A read (look) is asked twice: the first time also pays for warming up (code not yet optimised, plans not yet
 * cached), the second is what somebody using the screen waits. A read is slow when the second time is over the budget, or the
 * first more than half over it; a write (time) is asked once.
 */
async function time(what: string, budget: number, fn: () => Promise<request.Response>, note: (r: request.Response) => string = () => '', twice = false): Promise<request.Response> {
  const once = async () => {
    const t0 = performance.now();
    const r = await fn();
    if (r.status >= 300) throw new Error(`${what}: ${r.status} ${JSON.stringify(r.body).slice(0, 300)}`);
    return { r, ms: Math.round(performance.now() - t0) };
  };
  const first = await once(), again = twice ? (await once()).ms : null;
  const slow = again === null ? first.ms > budget : again > budget || first.ms > budget * 1.5;
  const said = note(first.r);
  timings.push({ what, ms: first.ms, again, budget, slow, note: said });
  const times = again === null ? `${String(first.ms).padStart(6)} ms        ` : `${String(first.ms).padStart(6)} ms, again ${String(again).padStart(5)}`;
  console.log(`${slow ? 'SLOW' : 'ok  '} ${times}  (budget ${budget})  ${what}${said ? ` (${said})` : ''}`);
  return first.r;
}
const look = (what: string, budget: number, fn: () => Promise<request.Response>, note?: (r: request.Response) => string) => time(what, budget, fn, note, true);

async function fill() {
  const t0 = performance.now();
  await dropCompany(CODE); // left by an earlier --keep
  const { company } = await makeCompany(CODE, MODULE_KEYS);
  const t = company.id;
  await admin.$transaction((tx) => provisionCompany(tx, t));
  const status = (await admin.listItem.findFirstOrThrow({ where: { tenantId: t, kind: 'project_status', code: 'ACTIVE' } })).id;
  const mason = (await admin.listItem.findFirstOrThrow({ where: { tenantId: t, kind: 'designation', code: 'MASON' } })).id;
  const sites: string[] = [];
  for (let p = 1; p <= 4; p++) {
    const project = await admin.project.create({ data: { tenantId: t, code: `P${p}`, name: `Project ${p}`, statusId: status } });
    for (let s = 1; s <= SITES / 4; s++) sites.push((await admin.site.create({ data: { tenantId: t, projectId: project.id, code: `S${p}${s}`, name: `Site ${p}-${s}` } })).id);
  }
  const people = LABOR + STAFF, joined = addDays(first, -30), moved = addDays(first, 180);
  // People: names made up from two short lists; every 20th moves to the next site half-way through the year.
  await admin.$executeRaw`
    INSERT INTO employees (tenant_id, number, category, name, cnic, designation_id, joining_date)
    SELECT ${t}::uuid,
           CASE WHEN g <= ${LABOR} THEN 'L-' || lpad(g::text, 5, '0') ELSE 'S-' || lpad((g - ${LABOR})::text, 4, '0') END,
           CASE WHEN g <= ${LABOR} THEN 'labor' ELSE 'staff' END,
           (ARRAY['Aslam','Bashir','Danish','Ejaz','Faisal','Ghulam','Haider','Imran','Junaid','Kamran','Luqman','Majid'])[1 + g % 12] || ' ' ||
           (ARRAY['Khan','Ahmed','Ali','Hussain','Mehmood','Rasool','Abbas','Shah','Iqbal','Raza','Butt','Malik','Qureshi'])[1 + (g / 12) % 13],
           '35202' || lpad(g::text, 7, '0') || '1', ${mason}::uuid, ${joined}::date
    FROM generate_series(1, ${people}) g`;
  await admin.$executeRaw`
    WITH e AS (SELECT id, row_number() OVER (ORDER BY number) - 1 AS i FROM employees WHERE tenant_id = ${t}::uuid)
    INSERT INTO assignments (tenant_id, employee_id, site_id, from_date, to_date)
    SELECT ${t}::uuid, e.id, (${sites}::uuid[])[1 + e.i % ${SITES}], ${joined}::date, CASE WHEN e.i % 20 = 19 THEN ${moved}::date - 1 END FROM e
    UNION ALL
    SELECT ${t}::uuid, e.id, (${sites}::uuid[])[1 + (e.i + 1) % ${SITES}], ${moved}::date, NULL FROM e WHERE e.i % 20 = 19`;
  await admin.$executeRaw`
    INSERT INTO employee_pay (tenant_id, employee_id, from_date, amount, set_by)
    SELECT ${t}::uuid, id, ${joined}::date,
           CASE WHEN category = 'labor' THEN 1200 + (abs(hashtext(number)) % 9) * 100 ELSE 40000 + (abs(hashtext(number)) % 17) * 5000 END, 'Speed test'
    FROM employees WHERE tenant_id = ${t}::uuid`;
  // A sheet for every site, kind and day but Sundays (the weekly holiday), sent and locked the same day.
  await admin.$executeRaw`
    INSERT INTO attendance_days (tenant_id, site_id, date, category, status, submitted_by, submitted_at, locked_at)
    SELECT ${t}::uuid, s, d::date, c, 'submitted', 'Speed test', d + interval '13 hours', d + interval '13 hours'
    FROM unnest(${sites}::uuid[]) s CROSS JOIN unnest(ARRAY['labor','staff']) c CROSS JOIN generate_series(${first}::date, ${last}::date, interval '1 day') d
    WHERE extract(dow FROM d) <> 0`;
  const S = Object.fromEntries((await admin.attendanceStatus.findMany({ where: { tenantId: t } })).map((s) => [s.code, s.id]));
  // Each person each day: present 85 in 100, absent 7, half day 3, paid leave 3, unpaid leave 2; two hours of approved overtime on one present day in five.
  await admin.$executeRaw`
    INSERT INTO attendance_entries (tenant_id, day_id, date, employee_id, status_id, hours, overtime, overtime_status)
    SELECT ${t}::uuid, ad.id, ad.date, x.employee_id,
           CASE WHEN x.r < 85 THEN ${S.P}::uuid WHEN x.r < 92 THEN ${S.A}::uuid WHEN x.r < 95 THEN ${S.HD}::uuid WHEN x.r < 98 THEN ${S.PL}::uuid ELSE ${S.UL}::uuid END,
           CASE WHEN x.r < 85 THEN 8 WHEN x.r >= 92 AND x.r < 95 THEN 4 ELSE 0 END,
           CASE WHEN x.r < 85 AND x.r2 < 20 THEN 2 ELSE 0 END,
           CASE WHEN x.r < 85 AND x.r2 < 20 THEN 'approved' ELSE 'none' END
    FROM (
      SELECT e.id AS employee_id, e.category, a.site_id, d::date AS date,
             abs(hashtext(e.id::text || d::text)) % 100 AS r, abs(hashtext(d::text || e.id::text)) % 100 AS r2
      FROM employees e JOIN assignments a ON a.employee_id = e.id
      CROSS JOIN generate_series(${first}::date, ${last}::date, interval '1 day') d
      WHERE e.tenant_id = ${t}::uuid AND d >= a.from_date AND (a.to_date IS NULL OR d <= a.to_date) AND extract(dow FROM d) <> 0
    ) x JOIN attendance_days ad ON ad.tenant_id = ${t}::uuid AND ad.site_id = x.site_id AND ad.date = x.date AND ad.category = x.category`;
  const entries = await admin.attendanceEntry.count({ where: { tenantId: t } });
  // As a database in use for a while: rows already checked once (hint bits, visibility map) and measured for the planner. Without it
  // the first read of each table pays for writing that, which no real screen does.
  await admin.$executeRawUnsafe('VACUUM (ANALYZE) employees, assignments, employee_pay, attendance_days, attendance_entries');
  console.log(`filled: ${SITES} sites, ${people} people, ${entries.toLocaleString('en')} attendance marks from ${first} to ${last} in ${Math.round((performance.now() - t0) / 1000)} s`);
  return { t, sites, S };
}

(async () => {
  const { t, sites, S } = await fill();
  await makeUser('t_perf_owner', PW, 'company_owner', t);
  const hrUser = await makeUser('t_perf_hr', PW, 'user', t);
  for (const s of sites) await admin.userSite.create({ data: { tenantId: t, userId: hrUser.id, siteId: s, permissions: rolePermissions('hr-manager', MODULE_KEYS) } });
  const keeper = await makeUser('t_perf_keeper', PW, 'user', t);
  await admin.userSite.create({ data: { tenantId: t, userId: keeper.id, siteId: sites[0]!, permissions: rolePermissions('timekeeper', MODULE_KEYS) } });
  const [owner, hr, tk] = await Promise.all(['owner', 'hr', 'keeper'].map((u) => signIn(app, `t_perf_${u}`, PW)));
  const get = (auth: string, p: string) => request(app).get(`/api/v1${p}`).set('Authorization', auth);
  const post = (auth: string, p: string, b: object) => request(app).post(`/api/v1${p}`).set('Authorization', auth).send(b);
  const put = (auth: string, p: string, b: object) => request(app).put(`/api/v1${p}`).set('Authorization', auth).send(b);
  const yearAgo = addDays(today, -364), monthFrom = `${month}-01`, monthTo = addDays(`${addDays(monthFrom, 31).slice(0, 7)}-01`, -1);
  const rows = (r: request.Response) => { const d = r.body.data; const n = Array.isArray(d) ? d.length : d?.rows?.length ?? d?.items?.length ?? d?.entries?.length; return n === undefined ? '' : `${n} rows`; };

  console.log('\n— Timekeeper and daily work —');
  await look('Home of a timekeeper (me)', 500, () => get(tk, '/auth/me'));
  await look("Daily register of one site, yesterday's labor sheet", 1500, () => get(tk, `/attendance/register?siteId=${sites[0]}&date=${last}&category=labor`), (r) => `${r.body.data.entries?.length ?? r.body.data.people?.length ?? ''} people`);
  const blank = await get(tk, `/attendance/register?siteId=${sites[0]}&date=${today}&category=labor`);
  const people = (blank.body.data.people ?? blank.body.data.entries ?? []) as { employeeId?: string; id?: string }[];
  await time("Save today's labor sheet of one site (a draft)", 2000, () => put(tk, '/attendance/register', {
    siteId: sites[0], date: today, category: 'labor', version: blank.body.data.version ?? 0, entries: people.map((p) => ({ employeeId: p.employeeId ?? p.id, statusId: S.P, hours: 8 })),
  }), () => `${people.length} people`);

  console.log('\n— HR —');
  await look('Home: HR dashboard, 12 sites', 2000, () => get(hr, '/reports/dashboard'));
  await look('Labor list, first page', 1000, () => get(hr, '/employees?category=labor'), rows);
  await look('Search everything for "Khan"', 1000, () => get(hr, '/search?q=Khan'), rows);
  await look('Attendance history: days, first page', 1000, () => get(hr, '/attendance/days'), rows);
  await look(`Attendance history: month ${month}, labor, first page`, 2000, () => get(hr, `/attendance/month?month=${month}&category=labor`), rows);
  await look('Pending submissions', 1500, () => get(hr, '/attendance/pending'), rows);
  await look(`Leave balances, ${month}, everyone`, 3000, () => get(hr, `/leave/balances?month=${month}`), rows);
  await look('Leave register, a whole year', 4000, () => get(hr, `/leave/register?from=${yearAgo}&to=${last}`), rows);
  await look('Medical leave register, a whole year', 2000, () => get(hr, `/medical-leave/register?from=${yearAgo}&to=${last}`), rows);

  console.log('\n— Payroll —');
  const day = (n: number) => `${month}-${String(n).padStart(2, '0')}`;
  const one = await time(`Labor payroll, one site, ${day(1)} half-month`, 5000, () => post(hr, '/payroll/runs', { category: 'labor', date: day(5), scope: 'site', siteId: sites[0] }), (r) => `${r.body.data.items.length} people`);
  const all = await time(`Labor payroll, whole company, ${day(16)} half-month`, 30000, () => post(owner, '/payroll/runs', { category: 'labor', date: day(20), scope: 'company' }), (r) => `${r.body.data.items.length} people`);
  const staff = await time(`Staff payroll, whole company, ${month}`, 15000, () => post(owner, '/payroll/runs', { category: 'staff', date: day(10), scope: 'company' }), (r) => `${r.body.data.items.length} people`);
  await look('Open the company labor payroll', 2000, () => get(owner, `/payroll/runs/${all.body.data.id}`));
  await time('Calculate it again', 30000, () => post(owner, `/payroll/runs/${all.body.data.id}/calculate`, {}));
  await look('Wage register and slips of it (print data)', 3000, () => get(owner, `/payroll/runs/${all.body.data.id}/print`));
  // Finalized by hand, so the reports of paid payroll have something to add up.
  await admin.payrollRun.updateMany({ where: { id: { in: [one.body.data.id, all.body.data.id, staff.body.data.id] } }, data: { status: 'finalized', finalizedAt: new Date() } });
  await look(`Payroll by site, ${month}`, 3000, () => get(hr, `/payroll/summary?from=${monthFrom}&to=${monthTo}`), rows);

  console.log('\n— Reports and management —');
  await look(`Daily cost, ${month}`, 4000, () => get(owner, `/reports/daily-cost?from=${monthFrom}&to=${monthTo}`));
  await look('Site comparison, 12 months', 6000, () => get(owner, `/reports/site-comparison?from=${addDays(today, -330).slice(0, 7)}&to=${month}`));
  await look('Absent employees, a whole year', 5000, () => get(owner, `/reports/attendance-lines/absent?from=${yearAgo}&to=${last}`), rows);
  await look('Overtime register, a whole year', 5000, () => get(owner, `/reports/attendance-lines/overtime?from=${yearAgo}&to=${last}`), rows);
  await look('Overtime paid, a whole year', 3000, () => get(owner, `/reports/payroll-lines/overtime?from=${yearAgo}&to=${last}`), rows);

  const slow = timings.filter((x) => x.slow);
  console.log(`\n${timings.length} timed, ${slow.length} over budget${slow.length ? `: ${slow.map((x) => x.what).join('; ')}` : ''}.`);
  if (!keep) await dropCompany(CODE);
  await admin.$disconnect();
  process.exit(slow.length ? 1 : 0);
})().catch(async (e) => { console.error(e); if (!keep) await dropCompany(CODE).catch(() => undefined); await admin.$disconnect(); process.exit(2); });
