import fs from 'node:fs';
import { MODULE_KEYS, rolePermissions } from '@wfp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// HR brings a list of workers from Excel: gets the empty sheet, picks a filled one, sees the problems, adds the rest.
const PW = 'Ei#12345';
let app: Awaited<ReturnType<typeof startApp>>;
let hr: Page;
let tenantId = '';
const wide = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

beforeAll(async () => {
  const { company, site } = await makeCompany('T_E2I', MODULE_KEYS);
  tenantId = company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  const status = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } });
  const p = await admin.project.create({ data: { tenantId, code: 'CANAL', name: 'Canal Road Housing', statusId: status.id } });
  const s1 = await admin.site.create({ data: { tenantId, code: 'S01', name: 'Canal Road Site', projectId: p.id } });
  for (const [id, role] of [['hr', 'hr-manager'], ['keeper', 'timekeeper']] as const) {
    const u = await makeUser(`t_e2i_${id}`, PW, 'user', tenantId);
    for (const s of [site.id, s1.id]) await admin.userSite.create({ data: { tenantId, userId: u.id, siteId: s, permissions: rolePermissions(role, MODULE_KEYS) } });
  }
  app = await startApp();
  hr = await app.signIn('t_e2i_hr', PW);
});
afterAll(async () => { await app?.stop(); await dropCompany('T_E2I'); await admin.$disconnect(); });

describe('people from Excel in a browser', () => {
  it('gives an empty sheet with the headings and the choices', async () => {
    await hr.getByRole('link', { name: 'Labor', exact: true }).first().click();
    await app.shot(hr, 'i0-labor');
    await hr.getByRole('link', { name: 'Add from Excel' }).click();
    const [f] = await Promise.all([hr.waitForEvent('download'), hr.getByRole('button', { name: 'Get the empty sheet' }).click()]);
    expect(f.suggestedFilename()).toBe('Labor to add.xlsx');
    const text = fs.readFileSync((await f.path())!).toString('latin1');
    for (const part of ['Full name', 'Daily wage', 'Mason', 'Canal Road Site']) expect(text).toContain(part);
    expect(text).not.toContain('Accountant'); // a staff designation
  });

  it('shows the problems, then adds only the rows that are right', async () => {
    const { xlsxBytes } = await import('../../web/src/lib/xlsx.js');
    const heads = ['Name', "Father's name", 'CNIC', 'Trade', 'Joined', 'Daily wage', 'Blood group'];
    const good = (n: number) => [`Sheet Worker ${n}`, 'Made-up Father', 35202_0000000_1 + n * 10, 'Mason', 46204, 1500, 'B+'];
    const buffer = Buffer.from(xlsxBytes({ name: 'x', rows: [heads, good(1), good(2), ['Sheet Worker 3', '', '123', 'Astronaut', '31/02/2026', 1500], good(4), ['Sheet Worker 5', '', good(1)[2]!, 'Helper', '1/8/2026', null]] }));
    await hr.getByLabel('Pick the Excel file').setInputFiles({ name: 'workers.xlsx', mimeType: XLSX, buffer });
    await hr.getByRole('radio', { name: 'With a problem 5' }).waitFor(); // no site in the sheet yet
    await hr.getByLabel('Site for rows without one').selectOption({ label: 'Canal Road Site' });
    await hr.getByRole('radio', { name: 'With a problem 2' }).waitFor();
    await hr.getByText('Designation: not in the list.').waitFor();
    await hr.getByText('A CNIC number has 13 digits, like 35202-1234567-1.').waitFor(); // together with the other mistakes of that row
    await hr.getByText('CNIC: the same as in row 2.').waitFor();
    await hr.getByText('Columns not used: Blood group.').waitFor();
    await app.shot(hr, 'i1-problems');
    const [f] = await Promise.all([hr.waitForEvent('download'), hr.getByRole('button', { name: 'Save the rows with a problem' }).click()]);
    expect(f.suggestedFilename()).toBe('Labor to correct.xlsx');
    expect(fs.readFileSync((await f.path())!).toString('latin1')).toContain('Designation: not in the list.');
    await hr.getByRole('radio', { name: 'All 5' }).click();
    await app.shot(hr, 'i2-all');
    expect(await admin.employee.count({ where: { tenantId } })).toBe(0);
    await hr.setViewportSize({ width: 390, height: 844 });
    expect(await wide(hr)).toBeLessThanOrEqual(0);
    await app.shot(hr, 'i3-phone');
    await hr.setViewportSize({ width: 1280, height: 1400 });
    const look = (v: string | undefined) => hr.evaluate((x) => { document.documentElement.dataset.view = x; }, v);
    const view = await hr.evaluate(() => document.documentElement.dataset.view);
    await look('classic');
    await app.shot(hr, 'i5-classic');
    await look(view);
    await hr.setViewportSize({ width: 1280, height: 850 });

    await hr.getByRole('button', { name: 'Add 3 people' }).click();
    await hr.getByRole('alertdialog').getByText('2 rows with a problem will be left out').waitFor();
    await hr.getByRole('alertdialog').getByRole('button', { name: 'Add' }).click();
    await hr.getByText('3 people added, L-0001 to L-0003.').waitFor();
    await app.shot(hr, 'i4-done');
    await hr.getByRole('link', { name: 'See the list' }).click();
    await hr.getByRole('cell', { name: /Sheet Worker 4/ }).waitFor();
    expect(await hr.getByText('01/07/2026').count()).toBe(3);
  });

  it('says it plainly when the file is not an Excel file, and timekeepers have no such button', async () => {
    await hr.goto(`${app.url}/employees/import/staff`);
    await hr.getByLabel('Pick the Excel file').setInputFiles({ name: 'old.xlsx', mimeType: XLSX, buffer: Buffer.from('not excel') });
    await hr.getByText(/This is not an Excel file/).waitFor();
    await admin.user.update({ where: { loginId: 't_e2i_hr' }, data: { themeKey: 'dark' } });
    await hr.reload();
    await hr.locator('html[data-theme="dark"]').waitFor({ state: 'attached' });
    await hr.getByLabel('Pick the Excel file').setInputFiles({ name: 'old.xlsx', mimeType: XLSX, buffer: Buffer.from('not excel') });
    await hr.getByText(/This is not an Excel file/).waitFor();
    await app.shot(hr, 'i6-dark');
    const keeper = await app.signIn('t_e2i_keeper', PW);
    await keeper.getByRole('link', { name: 'Labor', exact: true }).first().click();
    await keeper.getByRole('cell', { name: /Sheet Worker 4/ }).waitFor();
    expect(await keeper.getByRole('link', { name: 'Add from Excel' }).count()).toBe(0);
  });
});
