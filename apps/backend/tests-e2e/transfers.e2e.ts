import { addDays, MODULE_KEYS, rolePermissions, todayIn } from '@wfp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// An HR officer asks to move a crew; the HR manager says yes or no; the history tab tells the story.
const PW = 'Et#12345';
let app: Awaited<ReturnType<typeof startApp>>;
let officer: Page, hr: Page;
const wide = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const day = (n: number) => addDays(todayIn('Asia/Karachi'), n);

beforeAll(async () => {
  const { company, site } = await makeCompany('T_E2T', MODULE_KEYS);
  const tenantId = company.id;
  await admin.site.update({ where: { id: site.id }, data: { code: 'HO', name: 'Head Office' } });
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  const status = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } });
  const sites: string[] = [site.id];
  for (const [code, name, siteName] of [['CANAL', 'Canal Road Housing', 'Canal Road Site'], ['RING', 'Ring Road Flyover', 'Ring Road Site']] as const) {
    const p = await admin.project.create({ data: { tenantId, code, name, statusId: status.id } });
    sites.push((await admin.site.create({ data: { tenantId, code: `S0${sites.length}`, name: siteName, projectId: p.id } })).id);
  }
  for (const [id, role] of [['hr', 'hr-manager'], ['officer', 'hr-officer']] as const) {
    const u = await makeUser(`t_e2t_${id}`, PW, 'user', tenantId);
    for (const s of sites) await admin.userSite.create({ data: { tenantId, userId: u.id, siteId: s, permissions: rolePermissions(role, MODULE_KEYS) } });
  }
  const mason = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } });
  for (let i = 1; i <= 6; i += 1) {
    await admin.employee.create({ data: {
      tenantId, number: `L-000${i}`, category: 'labor', name: `Crew ${i}`, cnic: `222220000000${i}`, designationId: mason.id, joiningDate: new Date('2026-07-01'),
      assignments: { create: [{ siteId: sites[1]!, fromDate: new Date('2026-07-01') }] }, pay: { create: [{ fromDate: new Date('2026-07-01'), amount: 1500, setBy: 'Test' }] },
    } });
  }
  app = await startApp();
  officer = await app.signIn('t_e2t_officer', PW);
  hr = await app.signIn('t_e2t_hr', PW);
});
afterAll(async () => { await app?.stop(); await dropCompany('T_E2T'); await admin.$disconnect(); });

describe('site transfers in a browser', () => {
  it('an officer asks to move a crew of three', async () => {
    await officer.getByRole('link', { name: 'Site Transfers', exact: true }).first().click();
    await officer.getByText('No transfers yet.').waitFor();
    await officer.getByRole('button', { name: 'New transfer', exact: true }).first().click();
    const d = officer.getByRole('dialog');
    await d.getByLabel(/^From site/).selectOption({ label: 'Canal Road Site' });
    for (const n of [1, 2, 3]) await d.getByLabel(new RegExp(`^Crew ${n}`)).check();
    await d.getByText('Who moves: 3 picked').waitFor();
    await d.getByLabel(/^New site/).selectOption({ label: 'Ring Road Site' });
    await d.getByLabel(/^First day/).fill(day(2));
    expect(await d.getByText('Approve it now').count()).toBe(0);
    await d.getByRole('button', { name: 'Send for approval' }).click();
    await d.getByText('Enter the reason.').waitFor();
    await d.getByLabel('Reason', { exact: true }).fill('Steel work begins');
    await app.shot(officer, 't1-new-transfer');
    expect((await d.getByLabel(/^Crew 1/).boundingBox())!.width).toBeLessThan(24);
    await d.getByRole('button', { name: 'Send for approval' }).click();
    await d.waitFor({ state: 'detached' });
    await officer.getByText('Waiting', { exact: true }).nth(2).waitFor(); // the list loads again after the form closes
    expect(await officer.getByText('Waiting', { exact: true }).count()).toBe(3);
    expect(await officer.getByRole('button', { name: 'Approve', exact: true }).count()).toBe(0);
  });

  it('the manager sees the notice on Home, refuses one and approves the rest', async () => {
    await hr.reload();
    await hr.getByText('3 site transfers wait for your approval').waitFor();
    await app.shot(hr, 't2-home');
    await hr.getByText('3 site transfers wait for your approval').click();
    await hr.getByRole('row', { name: /Crew 3/ }).getByRole('button', { name: 'Refuse' }).click();
    const d = hr.getByRole('dialog');
    await d.getByLabel(/^Note/).fill('Needed at Canal Road');
    await d.getByRole('button', { name: 'Refuse', exact: true }).click();
    await d.waitFor({ state: 'detached' });
    await hr.getByRole('row', { name: /Crew 3/ }).waitFor({ state: 'detached' });
    await hr.getByRole('button', { name: 'Pick all waiting' }).click();
    await app.shot(hr, 't3-waiting');
    await hr.getByRole('button', { name: 'Approve 2 picked' }).click();
    await hr.getByRole('alertdialog').getByRole('button', { name: 'Approve' }).click();
    await hr.getByText('No transfers match.').waitFor();
    await hr.getByLabel('Status', { exact: true }).selectOption('all');
    await hr.getByRole('row', { name: /Crew 1/ }).getByText('Approved', { exact: true }).waitFor();
    await app.shot(hr, 't4-all');
    await hr.evaluate(() => { document.documentElement.dataset.view = 'classic'; });
    await app.shot(hr, 't4-all-classic');
    await hr.evaluate(() => { document.documentElement.dataset.view = 'modern'; });
  });

  it('one person is moved from their own page, today, approved by the same person', async () => {
    await hr.getByLabel('Search').or(hr.getByPlaceholder('Filter this list')).first().waitFor();
    await hr.getByRole('link', { name: 'Labor', exact: true }).first().click();
    await hr.getByRole('cell', { name: /Crew 4/ }).click();
    await hr.getByRole('button', { name: 'Move', exact: true }).click();
    const d = hr.getByRole('dialog');
    await d.getByLabel(/^New site/).selectOption({ label: 'Ring Road Site' });
    await d.getByLabel('Reason', { exact: true }).fill('Plaster work');
    await d.getByText('Approve it now').waitFor();
    await app.shot(hr, 't5-move-one');
    await d.getByRole('button', { name: 'Move', exact: true }).click();
    await d.waitFor({ state: 'detached' });
    await hr.getByRole('cell', { name: 'Ring Road Site' }).waitFor();
    expect(await hr.getByRole('cell', { name: 'Canal Road Site' }).count()).toBe(1);
  });

  it('the history tab tells it, also on a phone', async () => {
    await hr.getByRole('button', { name: 'Change wage' }).click();
    const d = hr.getByRole('dialog');
    await d.getByLabel(/New daily wage/).fill('1700');
    await d.getByLabel(/^Reason/).fill('Raise');
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await d.waitFor({ state: 'detached' });
    await hr.getByRole('radio', { name: 'History' }).click();
    await hr.getByText('Transfer approved').waitFor();
    await hr.getByText('Site: Canal Road Site → Ring Road Site').waitFor();
    await hr.getByText('Amount: Rs 1,500.00 → Rs 1,700.00').waitFor();
    await app.shot(hr, 't6-history');
    await hr.getByRole('radio', { name: 'Wages' }).click();
    expect(await hr.getByText('Transfer approved').count()).toBe(0);
    await hr.setViewportSize({ width: 390, height: 844 });
    await hr.getByRole('radio', { name: 'All', exact: true }).click();
    expect(await wide(hr)).toBeLessThanOrEqual(0);
    await app.shot(hr, 't7-history-phone');
  });

  it('a waiting move shows on the person\'s page, and the list works on a phone', async () => {
    await hr.goto(new URL('/employees/transfers', hr.url()).href);
    await hr.getByText('Crew 1', { exact: true }).click();
    await hr.getByText(/Moves: Ring Road Site/).waitFor();
    expect(await hr.getByRole('button', { name: 'Move', exact: true }).count()).toBe(0);
    expect(await wide(hr)).toBeLessThanOrEqual(0);
    await app.shot(hr, 't8-person-phone');
    await hr.getByRole('link', { name: 'See the transfer' }).click();
    await hr.getByRole('button', { name: 'Cancel', exact: true }).click();
    await hr.getByRole('dialog').getByRole('button', { name: 'Cancel the transfer' }).click();
    await hr.getByText('Cancelled', { exact: true }).last().waitFor();
    expect(await wide(hr)).toBeLessThanOrEqual(0);
    await app.shot(hr, 't9-list-phone');
  });

  it('reads well in a dark theme', async () => {
    await admin.user.update({ where: { loginId: 't_e2t_hr' }, data: { themeKey: 'dark' } });
    await hr.setViewportSize({ width: 1280, height: 850 });
    await hr.goto(new URL('/employees/transfers?add=1', hr.url()).href);
    await hr.locator('html[data-theme="dark"]').waitFor({ state: 'attached' });
    const d = hr.getByRole('dialog');
    await d.getByLabel(/^From site/).selectOption({ label: 'Canal Road Site' });
    await d.getByLabel(/^Crew 5/).check();
    await app.shot(hr, 't10-dark');
  });
});
