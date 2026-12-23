import { MODULE_KEYS, rolePermissions, todayIn } from '@wfp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// The ten acceptance tests of docs/REQUIREMENTS.md section 23, from start to finish in a browser, as the people who use the
// program do them: once on a computer and once on a phone. Everything a person does goes through the screens: adding sites and
// users, entering and submitting attendance, corrections, rules, leave, medical leave, payroll and its steps, reports.
// The database is used only for what was there before: the company, its people, and earlier months of attendance.
// The same tests through the API alone: tests/acceptance-*.test.ts.
const PW = 'Ba#12345';
const SIZES = [
  { name: 'computer', tag: 'c', view: { width: 1280, height: 850 } },
  { name: 'phone', tag: 'p', view: { width: 390, height: 844 } },
] as const;
type Size = (typeof SIZES)[number];
let app: Awaited<ReturnType<typeof startApp>>;
const today = todayIn('Asia/Karachi');

beforeAll(async () => { app = await startApp(); });
afterAll(async () => { await app?.stop(); await admin.$disconnect(); });

// ---- What the screens are used with ----
const wide = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const line = (p: Page, name: string) => p.getByRole('listitem', { name, exact: true });
const rowOf = (p: Page, name: string | RegExp) => p.getByRole('row').filter({ hasText: name });
const confirmBox = (p: Page) => p.getByRole('alertdialog').or(p.getByRole('dialog'));
const fits = async (p: Page, what: string) => expect(await wide(p), `${what} fits the screen`).toBeLessThanOrEqual(0);

/** HR changes a rule on the Rules page. `fill` fills the answer; a refused change is shown, and `then` puts it right. */
async function changeRule(p: Page, question: string, o: { category?: 'labor' | 'staff'; fill: (d: ReturnType<Page["getByRole"]>) => Promise<unknown>; from: string; refused?: (d: ReturnType<Page["getByRole"]>) => Promise<unknown>; says?: RegExp }) {
  await p.goto(`${app.url}/rules`);
  await p.getByRole('link', { name: question }).click();
  await p.getByRole('heading', { name: question }).waitFor();
  await p.getByRole('button', { name: 'Change', exact: true }).click();
  const d = p.getByRole('dialog');
  if (o.category) await d.getByLabel('Labor or staff').selectOption(o.category);
  await o.fill(d);
  await d.getByLabel('First day').fill(o.from);
  await d.getByLabel('Reason', { exact: true }).fill('Company policy');
  await d.getByRole('button', { name: 'Save', exact: true }).click();
  if (o.refused) {
    const no = d.locator('.alert.danger, [role="alert"]').first();
    await no.waitFor();
    if (o.says) expect(await no.innerText()).toMatch(o.says);
    await o.refused(d);
    await d.getByRole('button', { name: 'Save', exact: true }).click();
  }
  await d.waitFor({ state: 'detached' });
}

/** HR makes a payroll on Labor Payroll or Staff Payroll, for one site. Returns its address. */
async function newPayroll(p: Page, category: 'labor' | 'staff', date: string, site: string) {
  await p.goto(`${app.url}/payroll/${category}`);
  await p.getByRole('button', { name: 'New payroll' }).click();
  const d = p.getByRole('dialog');
  await d.getByLabel(/^A day in the/).fill(date);
  await d.getByLabel(/^Site/).selectOption({ label: site });
  await d.getByRole('button', { name: 'Calculate' }).click();
  await p.getByRole('heading', { name: /^Payroll (LP|SP)-/ }).waitFor();
  return p.url();
}
/** Sent for approval, approved (HR may approve its own) and finalized. */
async function finalize(p: Page) {
  await p.getByRole('button', { name: 'Send for approval' }).click();
  await p.getByText('Sent for approval.').waitFor();
  await p.getByRole('button', { name: 'Approve' }).click();
  await p.getByText('Payroll approved.').waitFor();
  await p.getByRole('button', { name: 'Finalize' }).click();
  await confirmBox(p).getByRole('button', { name: 'Finalize', exact: true }).click();
  await p.getByText('Payroll finalized.').waitFor();
}
/** One person's pay, line by line, in its window. */
async function openPay(p: Page, name: string) {
  await p.getByRole('button', { name, exact: true }).click();
  const d = p.getByRole('dialog');
  await d.getByRole('heading', { name: 'Day by day' }).waitFor();
  return d;
}
const closePay = (p: Page) => p.getByRole('dialog').getByRole('button', { name: 'Close', exact: true }).last().click();

/** The timekeeper submits the sheet on the screen, and it locks. */
async function submit(p: Page) {
  await p.getByRole('button', { name: 'Submit', exact: true }).click();
  await confirmBox(p).getByRole('button', { name: 'Submit', exact: true }).click();
  await p.getByText('Locked', { exact: true }).first().waitFor();
}

// ---- What was there before: made directly in the database ----
async function company(code: string) {
  const { company: c, site } = await makeCompany(code, MODULE_KEYS);
  await admin.site.update({ where: { id: site.id }, data: { code: 'HO', name: 'Head Office' } });
  await admin.$transaction((tx) => provisionCompany(tx, c.id));
  const S: Record<string, string> = {};
  for (const s of await admin.attendanceStatus.findMany({ where: { tenantId: c.id } })) S[s.code] = s.id;
  S.PL = (await admin.attendanceStatus.findFirstOrThrow({ where: { tenantId: c.id, meaning: 'paid_leave' } })).id;
  S.A = (await admin.attendanceStatus.findFirstOrThrow({ where: { tenantId: c.id, meaning: 'absent' } })).id;
  const mason = (await admin.listItem.findFirstOrThrow({ where: { tenantId: c.id, kind: 'designation', code: 'MASON' } })).id;
  const active = (await admin.listItem.findFirstOrThrow({ where: { tenantId: c.id, kind: 'project_status', code: 'ACTIVE' } })).id;
  const tenantId = c.id;
  return {
    tenantId, office: site.id, S,
    project: async (pc: string, name: string) => (await admin.project.create({ data: { tenantId, code: pc, name, statusId: active } })).id,
    site: async (projectId: string, sc: string, name: string) => (await admin.site.create({ data: { tenantId, projectId, code: sc, name } })).id,
    person: async (siteId: string, number: string, name: string, category: 'labor' | 'staff', pay: number) => (await admin.employee.create({ data: {
      tenantId, number, category, name, designationId: mason, joiningDate: new Date('2026-01-01'),
      assignments: { create: [{ siteId, fromDate: new Date('2026-01-01') }] }, pay: { create: [{ fromDate: new Date('2026-01-01'), amount: pay, setBy: 'Test' }] },
    } })).id,
    user: async (loginId: string, role: string, sites: string[], owner = false) => {
      const u = await makeUser(loginId, PW, owner ? 'company_owner' : 'user', tenantId);
      for (const siteId of sites) await admin.userSite.create({ data: { tenantId, userId: u.id, siteId, permissions: rolePermissions(role, MODULE_KEYS) } });
      return u.id;
    },
    /** Every day but Sundays from `from` to `to`, submitted and locked: present, unless `marks` says otherwise; overtime approved. */
    days: async (siteId: string, employeeId: string, category: 'labor' | 'staff', from: string, to: string, marks: Record<string, string> = {}, overtime: Record<string, number> = {}) => {
      for (let d = new Date(`${from}T00:00:00Z`); d <= new Date(`${to}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + 1)) {
        if (d.getUTCDay() === 0) continue;
        const day = d.toISOString().slice(0, 10), date = new Date(`${day}T00:00:00Z`), at = new Date(`${day}T13:00:00Z`);
        const where = { tenantId_siteId_date_category: { tenantId, siteId, date, category } };
        const sheet = await admin.attendanceDay.findUnique({ where }) ?? await admin.attendanceDay.create({ data: { tenantId, siteId, date, category, status: 'submitted', submittedBy: 'Keeper', submittedAt: at, lockedAt: at } });
        const statusId = S[marks[day] ?? 'P']!, ot = overtime[day] ?? 0;
        await admin.attendanceEntry.create({ data: { tenantId, dayId: sheet.id, date, employeeId, statusId, hours: statusId === S.P ? 8 : 0, overtime: ot, overtimeStatus: ot ? 'approved' : 'none' } });
      }
    },
  };
}

for (const size of SIZES) {
  const at = (n: string) => `${n} (${size.name})`;
  const shot = (p: Page, n: string) => app.shot(p, `acc-${size.name}-${n}`);

  describe(at('acceptance test 1: twelve sites, twelve timekeepers'), () => {
    const CODE = `T_BA1${size.tag.toUpperCase()}`, pre = `t_ba1${size.tag}`;
    const N = Array.from({ length: 12 }, (_, i) => String(i + 1).padStart(2, '0'));
    let c: Awaited<ReturnType<typeof company>>;
    beforeAll(async () => {
      c = await company(CODE);
      await c.user(`${pre}_boss`, '', [], true);
      // HR gets every new site, with the rights it has at Head Office.
      const hr = await c.user(`${pre}_hr`, 'hr-manager', [c.office]);
      await admin.user.update({ where: { id: hr }, data: { newSites: true } });
    });
    afterAll(() => dropCompany(CODE));

    it('the Super Administrator adds a project, twelve timekeepers, and twelve sites each with its own timekeeper', async () => {
      const boss = await app.signIn(`${pre}_boss`, PW, size.view);
      await boss.goto(`${app.url}/projects`);
      await boss.getByRole('button', { name: 'Add project', exact: true }).click();
      let d = boss.getByRole('dialog');
      await d.getByLabel('Project name').fill('Motorway');
      await d.getByLabel('Project code').press('Tab');
      await d.getByRole('button', { name: 'Save', exact: true }).click();
      await d.waitFor({ state: 'detached' });

      // The timekeepers first, with no site yet: each gets the rights of their own site from that site.
      await boss.goto(`${app.url}/users`);
      for (const n of N) {
        await boss.getByRole('button', { name: 'Add user', exact: true }).click();
        d = boss.getByRole('dialog');
        await d.getByLabel('Name', { exact: true }).fill(`Keeper ${n}`);
        await d.getByLabel('User ID').fill(`${pre}_k${n}`);
        await d.getByLabel('Password').fill(PW);
        await d.getByRole('button', { name: 'Save', exact: true }).click();
        await d.waitFor({ state: 'detached' });
      }
      await rowOf(boss, `Keeper ${N.at(-1)}`).waitFor();

      await boss.goto(`${app.url}/projects`);
      for (const n of N) {
        await boss.getByRole('button', { name: 'Add site', exact: true }).click();
        d = boss.getByRole('dialog');
        await d.getByLabel('Code', { exact: false }).first().press('Tab'); // the suggested code
        expect(await d.getByLabel('Code', { exact: false }).first().inputValue()).toBe(`S${n}`);
        await d.getByLabel('Name', { exact: true }).first().fill(`Site ${n}`);
        await d.getByLabel(/^Project/).selectOption({ label: 'Motorway' });
        await d.getByRole('button', { name: 'Add person' }).click();
        await d.getByLabel('Role', { exact: true }).selectOption({ label: 'Timekeeper' });
        await d.getByLabel('Person', { exact: true }).selectOption({ label: `Keeper ${n}` });
        if (n === '01') await shot(boss, '1-site');
        await d.getByRole('button', { name: 'Save', exact: true }).click();
        await d.waitFor({ state: 'detached' });
        await boss.getByRole('cell', { name: new RegExp(`Site ${n}`) }).first().click();
        await d.getByRole('button', { name: 'Give timekeeper rights' }).click();
        await d.getByRole('button', { name: 'Give timekeeper rights' }).waitFor({ state: 'detached' });
        await d.getByRole('button', { name: 'Cancel' }).click();
        await d.waitFor({ state: 'detached' });
      }
      expect(await boss.getByText('Needs rights').count()).toBe(0);
      await shot(boss, '2-sites');
      if (size.tag === 'p') await fits(boss, 'Projects and Sites');
      await boss.context().close();
    }, 300_000);

    it('each timekeeper sees only their own site and its people, enters the day and submits it', async () => {
      const sites = await admin.site.findMany({ where: { tenantId: c.tenantId, kind: 'site' }, orderBy: { code: 'asc' } });
      expect(sites.map((s) => s.name)).toEqual(N.map((n) => `Site ${n}`));
      for (const [i, s] of sites.entries()) await c.person(s.id, `L-${N[i]}`, `Worker of Site ${N[i]}`, 'labor', 1500);
      for (const [i, s] of sites.entries()) {
        const n = N[i]!, other = sites[(i + 5) % sites.length]!;
        const k = await app.signIn(`${pre}_k${n}`, PW, size.view);
        await k.getByRole('heading', { name: 'Daily Attendance' }).waitFor();
        await line(k, `Worker of Site ${n}`).waitFor();
        expect(await k.locator('.register-line').count()).toBe(1);
        expect(await k.getByRole('combobox', { name: 'Site', exact: true }).count()).toBe(0);
        // The address of another site still opens their own.
        await k.goto(`${app.url}/attendance/daily?site=${other.id}`);
        await line(k, `Worker of Site ${n}`).waitFor();
        expect(await k.getByText(other.name).count()).toBe(0);
        await k.getByRole('button', { name: 'All present', exact: true }).click();
        await submit(k);
        if (n === '01') { await shot(k, '3-keeper'); if (size.tag === 'p') await fits(k, 'the register'); }
        // Attendance History: their own site only.
        await k.goto(`${app.url}/attendance/history`);
        // With one site there is no site column: the one sheet is theirs, and no other site is named.
        await k.locator('tbody tr').first().waitFor();
        expect(await k.locator('tbody tr').count()).toBe(1);
        expect((await k.locator('main').innerText()).match(/Site \d\d/g) ?? []).toEqual([]);
        await k.context().close();
      }
    }, 300_000);

    it('HR sees all twelve sites, each with today submitted', async () => {
      const hr = await app.signIn(`${pre}_hr`, PW, size.view);
      await hr.goto(`${app.url}/attendance/history`);
      for (const n of N) await hr.locator('td[data-label="Site"]', { hasText: new RegExp(`^Site ${n}$`) }).first().waitFor();
      await shot(hr, '4-hr-history');
      if (size.tag === 'p') await fits(hr, 'Attendance History');
      expect(await admin.attendanceDay.count({ where: { tenantId: c.tenantId, status: 'frozen' } }) + await admin.attendanceDay.count({ where: { tenantId: c.tenantId, status: 'submitted' } })).toBe(12);
      await hr.context().close();
      expect(app.problems).toEqual([]);
    }, 120_000);
  });

  describe(at('acceptance tests 2 and 3: attendance locking and an HR correction'), () => {
    const CODE = `T_BA2${size.tag.toUpperCase()}`, pre = `t_ba2${size.tag}`;
    let keeper: Page, hr: Page;
    beforeAll(async () => {
      const c = await company(CODE);
      const site = await c.site(await c.project('CANAL', 'Canal Road Housing'), 'S01', 'Canal Road Site');
      for (const [i, name] of ['Aslam Khan', 'Bashir Ahmed', 'Danish Ali'].entries()) await c.person(site, `L-000${i + 1}`, name, 'labor', 1500);
      await c.user(`${pre}_keeper`, 'timekeeper', [site]);
      await c.user(`${pre}_hr`, 'hr-manager', [c.office, site]);
      await c.user(`${pre}_boss`, '', [], true);
      keeper = await app.signIn(`${pre}_keeper`, PW, size.view);
      hr = await app.signIn(`${pre}_hr`, PW, size.view);
    });
    afterAll(async () => { await keeper?.context().close(); await hr?.context().close(); await dropCompany(CODE); });

    it('test 2: the timekeeper submits the day; the locked sheet cannot be changed, only a correction asked for', async () => {
      await line(keeper, 'Aslam Khan').waitFor();
      await keeper.getByRole('button', { name: 'All present', exact: true }).click();
      await line(keeper, 'Bashir Ahmed').getByRole('button', { name: 'Absent' }).click();
      await submit(keeper);
      for (const p of [keeper, null]) {
        if (!p) await keeper.reload();
        await line(keeper, 'Bashir Ahmed').getByText('Absent').waitFor();
        for (const name of ['Aslam Khan', 'Bashir Ahmed', 'Danish Ali']) {
          const l = line(keeper, name);
          expect(await l.getByRole('button', { name: /^(Present|Absent|Half day)$/ }).count()).toBe(0);
          await l.getByRole('button', { name: /^Correct/ }).waitFor();
        }
        expect(await keeper.getByRole('button', { name: /^(Save draft|Submit|All present)$/ }).count()).toBe(0);
      }
      await shot(keeper, '5-locked');
      if (size.tag === 'p') await fits(keeper, 'the locked register');
    });

    it('test 3: the timekeeper asks for a correction, HR approves it, and the log keeps the old and the new mark', async () => {
      await line(keeper, 'Bashir Ahmed').getByRole('button', { name: /^Correct/ }).click();
      const d = keeper.getByRole('dialog', { name: 'Correct this line' });
      await d.getByRole('button', { name: 'Half day' }).click();
      await d.getByLabel(/^Why/).fill('Came after lunch');
      await d.getByRole('button', { name: 'Send to HR' }).click();
      await d.waitFor({ state: 'detached' });
      await line(keeper, 'Bashir Ahmed').getByText('Correction waits for HR').waitFor();

      await hr.goto(`${app.url}/attendance/corrections`);
      await rowOf(hr, 'Bashir Ahmed').getByText('Half day, 4 h').waitFor();
      await shot(hr, '6-correction');
      if (size.tag === 'p') await fits(hr, 'Corrections');
      await rowOf(hr, 'Bashir Ahmed').getByRole('button', { name: 'Approve' }).click();
      await confirmBox(hr).getByRole('button', { name: 'Approve' }).click();
      await rowOf(hr, 'Bashir Ahmed').getByText('Corrected').waitFor();
      await keeper.reload();
      await line(keeper, 'Bashir Ahmed').getByText('Half day').waitFor();

      // The audit log keeps both: what the line was, and what it became.
      const boss = await app.signIn(`${pre}_boss`, PW, size.view);
      await boss.goto(`${app.url}/audit?entity=correction&action=approve`);
      await rowOf(boss, /approve/).first().click();
      const log = boss.getByRole('dialog');
      // The log writes marks by their codes: A (absent) before, HD (half day) after.
      const mark = log.getByRole('row').filter({ hasText: 'HD, 4 h' }).first();
      await mark.getByRole('cell', { name: 'A', exact: true }).waitFor();
      await shot(boss, '7-audit');
      await boss.context().close();
      expect(app.problems).toEqual([]);
    });
  });

  describe(at('acceptance tests 4, 5 and 8: leave allowance, salary divisor and medical leave'), () => {
    const CODE = `T_BA4${size.tag.toUpperCase()}`, pre = `t_ba4${size.tag}`;
    let c: Awaited<ReturnType<typeof company>>;
    const SITE: Record<string, string> = {};
    let hr: Page, keeper: Page;
    beforeAll(async () => {
      c = await company(CODE);
      const p = await c.project('P1', 'Housing');
      for (const [code, name] of [['S01', 'Canal Road'], ['S02', 'Mall Road'], ['S03', 'River View']]) SITE[code] = await c.site(p, code, name);
      await c.user(`${pre}_hr`, 'hr-manager', [c.office, ...Object.values(SITE)]);
      await c.user(`${pre}_keeper`, 'timekeeper', Object.values(SITE));
      hr = await app.signIn(`${pre}_hr`, PW, size.view);
      keeper = await app.signIn(`${pre}_keeper`, PW, size.view);
    });
    afterAll(async () => { await hr?.context().close(); await keeper?.context().close(); await dropCompany(CODE); });

    /** HR enters paid leave on the Leave page: approved at once, as HR may approve its own. */
    async function leave(name: string, from: string, to: string, left: string) {
      await hr.goto(`${app.url}/leave`);
      await hr.getByRole('button', { name: 'Ask for leave' }).click();
      const d = confirmBox(hr);
      await d.getByPlaceholder('Name or number').fill(name.split(' ')[0]!);
      await d.getByRole('button', { name: new RegExp(name) }).click();
      await d.getByLabel('First day').fill(from);
      await d.getByLabel('Last day').fill(to);
      await d.getByText('6 days of leave.').waitFor();
      await d.getByText(`Paid leave left in the first month, before this leave: ${left}`).waitFor();
      await d.getByLabel('Reason').fill('Family wedding');
      await d.getByRole('button', { name: 'Ask for leave' }).click();
      await hr.getByText('Approved. The leave is on the register.').waitFor();
    }

    it('test 4: paid leave goes from 4 to 6 days a month from May; six days of leave cost 2 days in April and nothing in May', async () => {
      const e = await c.person(SITE.S01!, 'S-001', 'Sana Riaz', 'staff', 60000);
      await c.days(SITE.S01!, e, 'staff', '2026-04-01', '2026-05-31');
      await changeRule(hr, 'How many days of paid leave a month?', { category: 'staff', from: '2026-05-01', fill: (d) => d.getByLabel(/^Days a month/).fill('6') });
      await leave('Sana Riaz', '2026-04-06', '2026-04-11', '4 days');
      await leave('Sana Riaz', '2026-05-04', '2026-05-09', '6 days');

      await newPayroll(hr, 'staff', '2026-04-15', 'Canal Road');
      // 60,000 ÷ 30 = 2,000 a day; 6 days of leave, 4 paid: 2 × 2,000 taken.
      await rowOf(hr, 'Sana Riaz').getByText('56,000.00').first().waitFor();
      let d = await openPay(hr, 'Sana Riaz');
      await d.getByRole('cell', { name: '−4,000.00' }).waitFor();
      await shot(hr, '8-april');
      await closePay(hr);
      await finalize(hr);

      await newPayroll(hr, 'staff', '2026-05-15', 'Canal Road');
      d = await openPay(hr, 'Sana Riaz');
      await d.getByRole('cell', { name: '60,000.00' }).first().waitFor();
      expect(await d.getByRole('cell', { name: /^−/ }).count()).toBe(0);
      await closePay(hr);
      await finalize(hr);
      if (size.tag === 'p') await fits(hr, 'Staff Payroll');
    }, 180_000);

    it('test 5: the divisor goes from 30 to the days in the month from February: one absent day is 2,000, then ÷ 28, then ÷ 31', async () => {
      const e = await c.person(SITE.S02!, 'S-002', 'Omer Saleem', 'staff', 60000);
      await c.days(SITE.S02!, e, 'staff', '2026-01-01', '2026-03-31', { '2026-01-14': 'A', '2026-02-11': 'A', '2026-03-11': 'A' });
      // April is finalized for the company, so a company-wide change from February is refused; for this site it is allowed.
      await changeRule(hr, 'By what is a salary divided to get one day?', {
        from: '2026-02-01', says: /has paid 01\/04\/2026 with the rule as it was/, fill: (d) => d.getByLabel('Divide by').selectOption('calendar'),
        refused: async (d) => {
          await d.getByLabel('Counts for').selectOption('site');
          await d.getByLabel(/^Site/).selectOption({ label: 'Mall Road' });
          await d.getByLabel('Divide by').selectOption('calendar');
        },
      });
      // 60,000 ÷ 30 = 2,000; ÷ 28 = 2,142.86; ÷ 31 = 1,935.48. Net is rounded to whole rupees.
      for (const [day, less, net] of [['2026-01-15', '−2,000.00', '58,000.00'], ['2026-02-15', '−2,142.86', '57,857.00'], ['2026-03-15', '−1,935.48', '58,065.00']]) {
        await newPayroll(hr, 'staff', day!, 'Mall Road');
        await rowOf(hr, 'Omer Saleem').getByText(net!).first().waitFor();
        const d = await openPay(hr, 'Omer Saleem');
        await d.getByRole('row').filter({ hasText: 'Absent days' }).getByText(less!).waitFor();
        if (day === '2026-02-15') await shot(hr, '9-february');
        await closePay(hr);
      }
    }, 180_000);

    it('test 8: a timekeeper reports medical leave; HR is told and approves; paid while the rule says so, taken off once it says not', async () => {
      const e = await c.person(SITE.S03!, 'S-003', 'Nadia Rashid', 'staff', 60000);
      await c.days(SITE.S03!, e, 'staff', '2026-06-01', '2026-07-31');
      const report = async (from: string, to: string, why: string) => {
        await keeper.goto(`${app.url}/medical-leave`);
        await keeper.getByRole('button', { name: 'Report medical leave' }).click();
        await keeper.getByLabel(/^Site/).selectOption({ label: 'River View' });
        await keeper.getByLabel('Find a name or number').fill('Nadia');
        await keeper.getByRole('button', { name: /Nadia Rashid/ }).click();
        await keeper.getByLabel('First day').fill(from);
        await keeper.getByLabel('Last day').fill(to);
        await keeper.getByLabel('What is wrong? What did the doctor say?').fill(why);
        await keeper.getByText('2 days of medical leave.').waitFor();
        await keeper.getByRole('button', { name: 'Send to HR' }).click();
        await keeper.getByText('Sent to HR.').waitFor();
        expect(await keeper.getByRole('button', { name: 'Approve' }).count()).toBe(0); // a timekeeper never approves it
      };
      const approve = async () => {
        await hr.goto(`${app.url}/medical-leave`);
        const row = rowOf(hr, 'Nadia Rashid').filter({ has: hr.getByRole('button', { name: 'Approve' }) });
        await row.getByRole('button', { name: 'Approve' }).click();
        await hr.getByRole('alertdialog').getByRole('button', { name: 'Approve' }).click();
        await hr.getByText(/^Approved. The medical leave is on the register./).waitFor();
      };
      await report('2026-06-09', '2026-06-10', 'Fever, the doctor says rest');
      if (size.tag === 'p') { await shot(keeper, '10-medical-phone'); await fits(keeper, 'Medical Leave'); }
      await hr.goto(`${app.url}/notifications`);
      await hr.getByText('Medical leave waits for you').first().waitFor();
      await approve();

      // Staff start with medical leave paid, 8 days a year: nothing is taken.
      await newPayroll(hr, 'staff', '2026-06-15', 'River View');
      let d = await openPay(hr, 'Nadia Rashid');
      expect(await d.getByRole('cell', { name: /^−/ }).count()).toBe(0);
      await closePay(hr);
      await rowOf(hr, 'Nadia Rashid').getByText('60,000.00').first().waitFor();
      await finalize(hr);

      await changeRule(hr, 'Is medical leave paid?', { category: 'staff', from: '2026-07-01', fill: (x) => x.getByLabel(/^Pay/).selectOption('unpaid') });
      await report('2026-07-07', '2026-07-08', 'Back pain');
      await approve();
      await newPayroll(hr, 'staff', '2026-07-15', 'River View');
      await rowOf(hr, 'Nadia Rashid').getByText('56,000.00').first().waitFor();
      d = await openPay(hr, 'Nadia Rashid');
      await d.getByRole('row').filter({ hasText: 'Unpaid medical leave' }).getByText('−4,000.00').waitFor();
      await shot(hr, '11-july');
      await closePay(hr);
      expect(app.problems).toEqual([]);
    }, 180_000);
  });

  describe(at('acceptance tests 6, 9 and 7: overtime multiplier, finalized payroll protected, payroll frequency'), () => {
    const CODE = `T_BA6${size.tag.toUpperCase()}`, pre = `t_ba6${size.tag}`;
    let c: Awaited<ReturnType<typeof company>>;
    let site = '', imran = '', hr: Page, march = '';
    beforeAll(async () => {
      c = await company(CODE);
      site = await c.site(await c.project('RAVI', 'Ravi Bridge'), 'S01', 'Canal Road');
      await c.user(`${pre}_hr`, 'hr-manager', [c.office, site]);
      hr = await app.signIn(`${pre}_hr`, PW, size.view);
    });
    afterAll(async () => { await hr?.context().close(); await dropCompany(CODE); });

    it('test 6: the multiplier goes from 1.5 to 2 on 9 March; hours before are paid at 281.25, hours after at 375', async () => {
      imran = await c.person(site, 'L-001', 'Imran Khalid', 'labor', 1500);
      await c.days(site, imran, 'labor', '2026-03-01', '2026-03-15', {}, { '2026-03-03': 2, '2026-03-10': 2 });
      await changeRule(hr, 'By how much is the hourly pay multiplied?', {
        category: 'labor', from: '2026-03-09',
        fill: async (d) => { await d.getByLabel(/^On a working day/).fill('2'); await d.getByLabel(/^On a holiday/).fill('2'); },
      });
      march = await newPayroll(hr, 'labor', '2026-03-10', 'Canal Road');
      // 1,500 ÷ 8 = 187.50 an hour; × 1.5 = 281.25 before 9 March, × 2 = 375 from then. 18,000 + 562.50 + 750 = 19,312.50, rounded.
      await rowOf(hr, 'Imran Khalid').getByText('19,313.00').first().waitFor();
      const d = await openPay(hr, 'Imran Khalid');
      for (const t of ['281.25', '562.50', '375.00', '750.00']) await d.getByRole('cell', { name: t, exact: true }).first().waitFor();
      await shot(hr, '12-overtime');
      if (size.tag === 'p') await fits(hr, 'the pay of one worker');
      await closePay(hr);
    }, 120_000);

    it('test 9: finalized, then a wage change and rule changes: the payroll stays exactly as it was; the next one uses them', async () => {
      await finalize(hr);
      const before = await hr.locator('main').innerText();

      // A raise cannot start on a day this payroll paid; from the day after, it can.
      await hr.goto(`${app.url}/employees/person/${imran}`);
      await hr.getByRole('button', { name: 'Change wage' }).click();
      const w = hr.getByRole('dialog');
      await w.getByLabel(/New daily wage/).fill('1800');
      await w.getByLabel('Starts on').fill('2026-03-01');
      await w.getByLabel(/^Reason/).fill('Yearly raise');
      await w.getByRole('button', { name: 'Save', exact: true }).click();
      const no = w.locator('.alert.danger, [role="alert"]').first();
      await no.waitFor();
      expect(await no.innerText()).toMatch(/already paid up to 15\/03\/2026/);
      await shot(hr, '13-wage-refused');
      await w.getByLabel('Starts on').fill('2026-03-16');
      await w.getByRole('button', { name: 'Save', exact: true }).click();
      await w.waitFor({ state: 'detached' });
      await hr.getByRole('cell', { name: 'Rs 1,800.00' }).first().waitFor();
      // The same for the rules: not from a paid day, from the next period yes.
      await changeRule(hr, 'By how much is the hourly pay multiplied?', {
        category: 'labor', from: '2026-03-12',
        fill: async (d) => { await d.getByLabel(/^On a working day/).fill('2.5'); await d.getByLabel(/^On a holiday/).fill('2.5'); },
        says: /has paid 12\/03\/2026 with the rule as it was/, refused: (d) => d.getByLabel('First day').fill('2026-03-16'),
      });
      await changeRule(hr, 'How long is a full working day?', { category: 'labor', from: '2026-03-16', fill: (d) => d.getByLabel(/^Hours/).fill('9') });

      await hr.goto(march);
      await rowOf(hr, 'Imran Khalid').getByText('19,313.00').first().waitFor();
      expect(await hr.locator('main').innerText()).toBe(before);
      expect(await hr.getByRole('button', { name: /^Calculate/ }).count()).toBe(0);
      await shot(hr, '14-finalized-unchanged');

      // The next payroll: 1,800 ÷ 9 hours = 200 an hour × 2.5 = 500; 14 days × 1,800 = 25,200.
      await c.days(site, imran, 'labor', '2026-03-16', '2026-03-31', {}, { '2026-03-17': 2 });
      await newPayroll(hr, 'labor', '2026-03-20', 'Canal Road');
      const d = await openPay(hr, 'Imran Khalid');
      await d.getByRole('row').filter({ hasText: 'Overtime hours' }).getByText('1,000.00').waitFor();
      await d.getByRole('row').filter({ hasText: 'Overtime hours' }).getByText('500.00', { exact: true }).waitFor();
      await d.getByRole('row').filter({ hasText: 'Days worked' }).getByText('25,200.00').waitFor();
      await closePay(hr);
    }, 180_000);

    it('test 7: twice a month until May, every week from Monday 1 June; the periods and payrolls follow', async () => {
      const period = async (date: string, shown: string) => {
        const d = hr.getByRole('dialog');
        await d.getByLabel(/^A day in the/).fill(date);
        await d.getByText(`Pay period: ${shown}.`).waitFor();
      };
      await hr.goto(`${app.url}/payroll/labor`);
      await hr.getByRole('button', { name: 'New payroll' }).click();
      await period('2026-05-20', '16/05/2026 to 31/05/2026');
      await period('2026-06-03', '01/06/2026 to 15/06/2026');
      await hr.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();

      // A new schedule starts on the first day of a period: 3 June is refused, 1 June is taken.
      await changeRule(hr, 'When are workers paid?', {
        from: '2026-06-03',
        fill: async (d) => { await d.getByLabel('Pay periods').selectOption('weekly'); await d.getByLabel('The week starts on').selectOption({ label: 'Monday' }); },
        says: /03\/06\/2026 is in the middle of a pay period/, refused: (d) => d.getByLabel('First day').fill('2026-06-01'),
      });
      await hr.goto(`${app.url}/payroll/labor`);
      await hr.getByRole('button', { name: 'New payroll' }).click();
      await period('2026-05-20', '16/05/2026 to 31/05/2026');
      await period('2026-06-03', '01/06/2026 to 07/06/2026');
      await period('2026-06-10', '08/06/2026 to 14/06/2026');
      await shot(hr, '15-weekly');
      await hr.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();

      // 16 to 31 May has 13 working days (17, 24 and 31 May are Sundays); 8 to 13 June has 6.
      const bilal = await c.person(site, 'L-002', 'Bilal Aslam', 'labor', 1200);
      await c.days(site, bilal, 'labor', '2026-05-16', '2026-06-14');
      await newPayroll(hr, 'labor', '2026-05-25', 'Canal Road');
      await hr.getByText(/16\/05\/2026 to 31\/05\/2026/).first().waitFor();
      await rowOf(hr, 'Bilal Aslam').getByText('15,600.00').first().waitFor();
      await newPayroll(hr, 'labor', '2026-06-10', 'Canal Road');
      await hr.getByText(/08\/06\/2026 to 14\/06\/2026/).first().waitFor();
      await rowOf(hr, 'Bilal Aslam').getByText('7,200.00').first().waitFor();
      expect(app.problems).toEqual([]);
    }, 180_000);
  });

  describe(at('acceptance test 10: daily cost at several sites'), () => {
    const CODE = `T_BA10${size.tag.toUpperCase()}`, pre = `t_ba10${size.tag}`;
    // Project P1 (Housing): S01 Aslam 1,500 present + 2 h overtime, Bashir 1,200 half day, Nadia staff 60,000 ÷ 30 = 2,000;
    // S02 Danish 1,300 present, Ejaz absent. Project P2 (Motorway): S03 Faisal 1,600, Gul staff 45,000 ÷ 30 = 1,500.
    // Company: 8,500.00 before the overtime is approved; 9,062.50 after (1,500 ÷ 8 × 1.5 × 2 = 562.50).
    const people: [string, string, 'labor' | 'staff', number, 'Present' | 'Half day' | 'Absent', number][] = [
      ['S01', 'Aslam Pervez', 'labor', 1500, 'Present', 2], ['S01', 'Bashir Khan', 'labor', 1200, 'Half day', 0], ['S01', 'Nadia Rashid', 'staff', 60000, 'Present', 0],
      ['S02', 'Danish Iqbal', 'labor', 1300, 'Present', 0], ['S02', 'Ejaz Ahmed', 'labor', 1400, 'Absent', 0],
      ['S03', 'Faisal Raza', 'labor', 1600, 'Present', 0], ['S03', 'Gul Bano', 'staff', 45000, 'Present', 0],
    ];
    let hr: Page;
    beforeAll(async () => {
      const c = await company(CODE);
      const P1 = await c.project('P1', 'Housing'), P2 = await c.project('P2', 'Motorway');
      const SITE: Record<string, string> = {};
      for (const [code, p] of [['S01', P1], ['S02', P1], ['S03', P2]] as const) {
        SITE[code] = await c.site(p, code, `Site ${code}`);
        await c.user(`${pre}_${code.toLowerCase()}`, 'timekeeper', [SITE[code]!]);
      }
      for (const [code, name, category, pay] of people) await c.person(SITE[code]!, `${category === 'labor' ? 'L' : 'S'}-${name.split(' ')[0]}`, name, category, pay);
      await c.user(`${pre}_hr`, 'hr-manager', [c.office, ...Object.values(SITE)]);
    });
    afterAll(async () => { await hr?.context().close(); await dropCompany(CODE); });

    it('each timekeeper enters and submits today at their own site', async () => {
      for (const code of ['S01', 'S02', 'S03']) {
        const k = await app.signIn(`${pre}_${code.toLowerCase()}`, PW, size.view);
        for (const category of ['labor', 'staff'] as const) {
          const mine = people.filter((p) => p[0] === code && p[2] === category);
          if (!mine.length) continue;
          await k.goto(`${app.url}/attendance/daily?category=${category}`);
          for (const [, name, , , mark, overtime] of mine) {
            const l = line(k, name);
            await l.getByRole('button', { name: mark, exact: true }).click();
            for (let h = 0; h < overtime; h += 1) await l.getByRole('button', { name: /One hour more/ }).click();
          }
          await submit(k);
        }
        await k.context().close();
      }
    }, 180_000);

    it('Daily Cost shows each site and the company; once HR approves the overtime it counts, the same on the dashboard', async () => {
      hr = await app.signIn(`${pre}_hr`, PW, size.view);
      /** The company total, and each line (a site and category, or a project) with its amount. */
      const cost = async (company: string, lines: [string, string][]) => {
        await hr.goto(`${app.url}/reports/daily-cost?from=${today}&to=${today}`);
        await hr.getByText('An estimate.').waitFor();
        await hr.locator('dl.month-sums').getByText(company).first().waitFor();
        for (const [name, amount] of lines) await rowOf(hr, name).filter({ hasText: amount }).first().waitFor();
      };
      // Each site by labor and staff; each project; the company.
      await cost('8,500.00', [['Site S01', '2,100.00'], ['Site S01', '2,000.00'], ['Site S02', '1,300.00'], ['Site S03', '1,600.00'], ['Site S03', '1,500.00'], ['Housing', '5,400.00'], ['Motorway', '3,100.00'], ['Total, an estimate', '8,500.00']]);
      await shot(hr, '16-daily-cost');
      if (size.tag === 'p') await fits(hr, 'Daily Cost');

      await hr.goto(`${app.url}/attendance/overtime`);
      await rowOf(hr, 'Aslam Pervez').waitFor();
      await rowOf(hr, 'Aslam Pervez').getByRole('button', { name: 'Approve' }).click();
      await confirmBox(hr).getByRole('button', { name: 'Approve' }).click();
      await hr.getByText('No overtime waits for approval.').waitFor();

      await cost('9,062.50', [['Site S01', '2,662.50'], ['Housing', '5,962.50'], ['Motorway', '3,100.00'], ['Total, an estimate', '9,062.50']]);
      await hr.goto(app.url);
      await hr.getByText('9,062.50').first().waitFor();
      await shot(hr, '17-dashboard');
      if (size.tag === 'p') await fits(hr, 'the dashboard');
      expect(app.problems).toEqual([]);
    }, 120_000);
  });
}
