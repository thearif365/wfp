import { addDays, formatDate, MODULE_KEYS, rolePermissions, todayIn } from '@wfp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// One HR person asks for a change of a rule, the HR manager approves it, and the page "Which Rule Applies?" explains the result.
const PW = 'Et#12345';
let app: Awaited<ReturnType<typeof startApp>>;
let hr: Page, asker: Page;
let personId = '';
const wide = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const day = (n: number) => addDays(todayIn('Asia/Karachi'), n);
const shown = (n: number) => formatDate(day(n), 'DD/MM/YYYY');
const to = (p: Page, path: string) => p.goto(new URL(path, p.url()).href);
const HOURS = 'How long is a full working day?', APPROVAL = 'Does a change of these rules need approval?';

beforeAll(async () => {
  const { company, site } = await makeCompany('T_E2RA', MODULE_KEYS);
  const tenantId = company.id;
  await admin.site.update({ where: { id: site.id }, data: { code: 'HO', name: 'Head Office' } });
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  const status = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } });
  const p = await admin.project.create({ data: { tenantId, code: 'CANAL', name: 'Canal Road Housing', statusId: status.id } });
  const canal = await admin.site.create({ data: { tenantId, code: 'S01', name: 'Canal Road Site', projectId: p.id } });
  const manager = rolePermissions('hr-manager', MODULE_KEYS);
  for (const [id, permissions] of [['hr', manager], ['ask', manager.filter((k) => k !== 'rules.approve')]] as const) {
    const u = await makeUser(`t_e2ra_${id}`, PW, 'user', tenantId);
    for (const s of [site.id, canal.id]) await admin.userSite.create({ data: { tenantId, userId: u.id, siteId: s, permissions } });
  }
  const mason = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } });
  personId = (await admin.employee.create({ data: {
    tenantId, number: 'L-0001', category: 'labor', name: 'Crew One', cnic: '2222200000001', designationId: mason.id, joiningDate: new Date('2026-07-01'),
    assignments: { create: [{ siteId: canal.id, fromDate: new Date('2026-07-01') }] },
  } })).id;
  app = await startApp();
  hr = await app.signIn('t_e2ra_hr', PW);
  asker = await app.signIn('t_e2ra_ask', PW);
});
afterAll(async () => { await app?.stop(); await dropCompany('T_E2RA'); await admin.$disconnect(); });

describe('approval of rule changes in a browser', () => {
  it('HR switches approval on; the rule is one for everybody', async () => {
    await to(hr, '/rules/rules.approval');
    await hr.getByRole('heading', { name: APPROVAL }).waitFor();
    await hr.getByRole('button', { name: 'Change', exact: true }).click();
    const d = hr.getByRole('dialog');
    expect(await d.getByLabel('Labor or staff').count()).toBe(0);
    await d.getByRole('radio', { name: 'Yes' }).or(d.getByRole('button', { name: 'Yes' })).first().click();
    await d.getByLabel('Reason').fill('Two pairs of eyes');
    await d.getByRole('button', { name: 'Save' }).click();
    await hr.getByRole('cell', { name: /Yes/ }).first().waitFor();
  });

  it('a change by somebody who may not approve waits, and says so', async () => {
    await to(asker, '/rules/hours.standard');
    await asker.getByRole('button', { name: 'Change', exact: true }).click();
    const d = asker.getByRole('dialog');
    await d.getByLabel('Counts for').selectOption('site');
    await d.getByLabel(/^Site/).selectOption({ label: 'Canal Road Site' });
    await d.getByLabel(/^Hours/).fill('7');
    await d.getByLabel('Reason').fill('Summer heat');
    await d.getByText('This change waits until somebody approves it.').waitFor();
    expect(await d.getByText('Approve it now').count()).toBe(0);
    await app.shot(asker, 'w1-ask');
    await d.getByRole('button', { name: 'Send for approval' }).click();
    await asker.getByText('Sent for approval.').waitFor();
    const row = asker.getByRole('row', { name: /Canal Road Site/ });
    await row.getByText('Waiting').waitFor();
    expect(await row.getByRole('button', { name: 'Approve' }).count()).toBe(0);
    expect(await row.getByRole('button', { name: 'Withdraw' }).count()).toBe(1);
  });

  it('the manager finds it from the home page and approves it', async () => {
    await to(hr, '/');
    await hr.getByText('1 rule change waits for your approval').click();
    await hr.getByRole('region', { name: 'Waiting for approval' }).getByText(/Canal Road Site: 7 hours/).waitFor();
    await app.shot(hr, 'w2-waiting');
    await hr.getByRole('region', { name: 'Waiting for approval' }).getByRole('link', { name: HOURS }).click();
    const row = hr.getByRole('row', { name: /Canal Road Site/ });
    await row.getByText('Without it: 8 hours').waitFor();
    await app.shot(hr, 'w3-decide');
    await row.getByRole('button', { name: 'Approve' }).click();
    await hr.getByRole('alertdialog').getByRole('button', { name: 'Approve' }).click();
    await row.getByText('In force').waitFor();
    await row.getByText('Approved by Test t_e2ra_hr').waitFor();
  });

  it('refusing keeps the answer in the history', async () => {
    await asker.reload();
    const row = asker.getByRole('row', { name: /Canal Road Site/ });
    await row.getByRole('button', { name: 'End it' }).click();
    const d = asker.getByRole('dialog');
    await d.getByLabel('Last day').fill(day(5));
    await d.getByLabel('Reason').fill('Cooler now');
    await d.getByRole('button', { name: 'Send for approval' }).click();
    await asker.getByText('Sent for approval.').waitFor();
    await hr.reload();
    await hr.getByRole('row', { name: /End: 7 hours/ }).getByRole('button', { name: 'Refuse' }).click();
    const no = hr.getByRole('dialog');
    await no.getByLabel('Why? (optional)').fill('Still too hot');
    await no.getByRole('button', { name: 'Refuse' }).click();
    await hr.getByRole('row', { name: /End: 7 hours/ }).waitFor({ state: 'detached' });
    await hr.getByRole('button', { name: 'With history' }).or(hr.getByRole('radio', { name: 'With history' })).first().click();
    await hr.getByText('Answer: Still too hot').waitFor();
    expect(await hr.getByRole('row', { name: /In force/ }).getByText(shown(5)).count()).toBe(0);
    await app.shot(hr, 'w4-history');
  });

  it('whoever may approve does both in one step', async () => {
    await hr.getByRole('button', { name: 'Change', exact: true }).click();
    const d = hr.getByRole('dialog');
    await d.getByText('Approve it now').waitFor();
    await d.getByLabel(/^Hours/).fill('9');
    await d.getByLabel('Reason').fill('Longer days');
    await app.shot(hr, 'w5-approve-now');
    await d.getByRole('button', { name: 'Save' }).click();
    await hr.getByRole('row', { name: /Whole company 9 hours/ }).getByText('In force').waitFor();
  });
});

describe('which rule applies, in a browser', () => {
  it('find a person, and see the value, its place and what it stands above', async () => {
    await hr.getByRole('link', { name: 'Which Rule Applies?' }).first().click();
    await hr.getByText('Pick a person first.').waitFor();
    await hr.getByLabel('Person', { exact: true }).fill('crew');
    await hr.getByRole('button', { name: /Crew One/ }).click();
    const row = hr.getByRole('row', { name: new RegExp(HOURS.replace('?', '\\?')) });
    await row.getByText('7 hours').waitFor();
    await row.getByText(/Stands above: Whole company: 9 hours; Starting value: 8 hours/).waitFor();
    await row.getByText(/Summer heat · set by Test t_e2ra_ask · approved by Test t_e2ra_hr/).waitFor();
    await app.shot(hr, 'w6-which');
    await hr.getByLabel('Show').selectOption('own');
    expect(await hr.locator('table.which tbody tr:not(.group-row)').count()).toBe(1);
    await hr.getByLabel('Show').selectOption('all');
    await hr.getByLabel('Day', { exact: true }).fill(day(-1));
    await row.getByText('8 hours').waitFor();
    await hr.getByLabel('Day', { exact: true }).fill('2026-06-01');
    await hr.getByText('Their first day is 01/07/2026.').waitFor();
  });

  it('opens from the page of a person, and fits a phone and the other looks', async () => {
    await to(hr, `/employees/person/${personId}`);
    await hr.getByRole('link', { name: 'Rules', exact: true }).click();
    await hr.locator('.rule-now').getByText('Canal Road Housing').waitFor();
    await hr.setViewportSize({ width: 390, height: 844 });
    expect(await wide(hr)).toBeLessThanOrEqual(0);
    await app.shot(hr, 'w7-phone-which');
    await to(hr, '/rules/hours.standard');
    await hr.getByRole('heading', { name: HOURS }).waitFor();
    expect(await wide(hr)).toBeLessThanOrEqual(0);
    await app.shot(hr, 'w8-phone-rule');
    await hr.setViewportSize({ width: 1280, height: 850 });
    await to(hr, `/which-rule?person=${personId}`);
    await hr.getByRole('row', { name: new RegExp(HOURS.replace('?', '\\?')) }).waitFor();
    await hr.evaluate(() => { document.documentElement.dataset.view = 'classic'; });
    await app.shot(hr, 'w9-classic');
    await admin.user.update({ where: { loginId: 't_e2ra_hr' }, data: { themeKey: 'dark' } });
    await hr.reload();
    await hr.locator('html[data-theme="dark"]').waitFor({ state: 'attached' });
    await hr.getByRole('row', { name: new RegExp(HOURS.replace('?', '\\?')) }).waitFor();
    await app.shot(hr, 'w10-dark');
  });
});
