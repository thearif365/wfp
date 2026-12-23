/**
 * The speed test's company (Phase 10): 12 sites in 4 projects, 2,000 people (1,700 labor, 300 staff) and a year of attendance,
 * written straight into the database as its owner. Used by perf.ts and by the restore rehearsal (rehearse.ts --big).
 * Only ever on a database whose name ends in _test. Everybody in it is made up.
 */
import '../tests/db-guard';
import { addDays, MODULE_KEYS, todayIn } from '@wfp/shared';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany } from '../tests/helpers';

export const CODE = 'T_PERF';
export const SITES = 12, LABOR = 1700, STAFF = 300;
export const today = todayIn('Asia/Karachi'), first = addDays(today, -365), last = addDays(today, -1);

export async function fill() {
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
