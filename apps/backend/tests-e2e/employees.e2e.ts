import fs from 'node:fs';
import { MODULE_KEYS, rolePermissions } from '@wfp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// A made-up company: HR adds people, changes a wage, lets someone go and takes them back; a timekeeper looks on.
const PW = 'Ep#12345';
let app: Awaited<ReturnType<typeof startApp>>;
let hr: Page;
let siteId = '';
const wide = (p: Page) => p.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);

beforeAll(async () => {
  const { company, site } = await makeCompany('T_E2P', MODULE_KEYS);
  const tenantId = company.id;
  await admin.site.update({ where: { id: site.id }, data: { code: 'HO', name: 'Head Office' } });
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  const status = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } });
  const project = await admin.project.create({ data: { tenantId, code: 'CANAL', name: 'Canal Road Housing', statusId: status.id } });
  siteId = (await admin.site.create({ data: { tenantId, code: 'S01', name: 'Canal Road Site', projectId: project.id } })).id;
  for (const [id, role, sites] of [['hr', 'hr-manager', [site.id, siteId]], ['keeper', 'timekeeper', [siteId]]] as const) {
    const u = await makeUser(`t_e2p_${id}`, PW, 'user', tenantId);
    for (const s of sites) await admin.userSite.create({ data: { tenantId, userId: u.id, siteId: s, permissions: rolePermissions(role, MODULE_KEYS) } });
  }
  // Enough people for a second page.
  const mason = await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } });
  for (let i = 1; i <= 55; i += 1) {
    const n = String(i).padStart(3, '0');
    await admin.employee.create({ data: {
      tenantId, number: `W-${n}`, category: 'labor', name: `Crew ${n}`, cnic: `222220000${n}1`.padEnd(13, '0'), designationId: mason.id, joiningDate: new Date('2026-07-01'),
      assignments: { create: [{ siteId, fromDate: new Date('2026-07-01') }] }, pay: { create: [{ fromDate: new Date('2026-07-01'), amount: 1500, setBy: 'Test' }] },
    } });
  }
  app = await startApp();
  hr = await app.signIn('t_e2p_hr', PW);
});
afterAll(async () => { await app?.stop(); await dropCompany('T_E2P'); await admin.$disconnect(); });

describe('employees in a browser', () => {
  it('HR adds a worker: the number comes by itself, the dashes in the CNIC too', async () => {
    await hr.getByRole('link', { name: 'Labor', exact: true }).first().click();
    await hr.getByRole('cell', { name: /Crew 001/ }).waitFor();
    await app.shot(hr, '1-labor');
    await hr.getByRole('button', { name: 'Add worker', exact: true }).click();
    const d = hr.getByRole('dialog');
    await d.getByLabel('Full name').fill('Made-up Aslam');
    await d.getByLabel("Father's name").fill('Made-up Rafiq');
    await d.getByLabel('CNIC').pressSequentially('3520212345671');
    expect(await d.getByLabel('CNIC').inputValue()).toBe('35202-1234567-1');
    await d.getByLabel('Mobile', { exact: true }).fill('0300-1112223');
    await d.getByLabel('Designation').selectOption({ label: 'Mason' });
    expect(await d.getByLabel('Designation').locator('option', { hasText: 'Accountant' }).count()).toBe(0);
    await d.getByLabel(/^Site/).selectOption({ label: 'Canal Road Site' });
    await d.getByLabel(/^Joining date/).fill('2026-09-01');
    expect(await d.getByLabel(/Employee number/).getAttribute('placeholder')).toBe('L-0001');
    await d.getByLabel(/Daily wage/).fill('1800');
    await app.shot(hr, '2-add-worker');
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await d.waitFor({ state: 'detached' });
    await hr.getByPlaceholder('Filter this list').fill('35202-12345');
    await hr.getByRole('cell', { name: /Made-up Aslam/ }).waitFor();
    await hr.getByText('1 person', { exact: true }).waitFor();
    await hr.getByRole('cell', { name: 'L-0001' }).click();
    await hr.getByRole('heading', { name: 'Made-up Aslam' }).waitFor();
  });

  it('a raise from a date shows in the wage history', async () => {
    await hr.getByRole('button', { name: 'Change wage' }).click();
    const d = hr.getByRole('dialog');
    await d.getByLabel(/New daily wage/).fill('2,000');
    await d.getByLabel('Starts on').fill('2026-12-01');
    await d.getByLabel(/^Reason/).fill('Yearly raise');
    await app.shot(hr, '3-change-wage');
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await hr.getByRole('cell', { name: 'Rs 2,000.00' }).waitFor();
    expect(await hr.getByRole('cell', { name: 'Rs 1,800.00' }).count()).toBe(1);
    await app.shot(hr, '4-profile');
    await hr.evaluate(() => { document.documentElement.dataset.view = 'classic'; });
    await app.shot(hr, '4-profile-classic');
    await hr.evaluate(() => { document.documentElement.dataset.view = 'modern'; });
  });

  it('a photo from a phone is made small and shows on the profile', async () => {
    // A big picture, drawn in the page itself: 3000 x 2000.
    const big = await hr.evaluate(() => {
      const c = document.createElement('canvas'); c.width = 3000; c.height = 2000;
      const g = c.getContext('2d')!; g.fillStyle = '#8aa'; g.fillRect(0, 0, 3000, 2000); g.fillStyle = '#c96'; g.beginPath(); g.arc(1500, 800, 450, 0, 7); g.fill();
      return c.toDataURL('image/png').split(',')[1]!;
    });
    await hr.getByLabel('Pick a photo').setInputFiles({ name: 'IMG_1.png', mimeType: 'image/png', buffer: Buffer.from(big, 'base64') });
    const photo = hr.getByRole('img', { name: 'Photo of Made-up Aslam' });
    await photo.waitFor();
    expect(await photo.evaluate((i: HTMLImageElement) => [i.naturalWidth, i.naturalHeight])).toEqual([480, 480]);
  });

  it('a document is added, opened, corrected and removed', async () => {
    await hr.getByRole('button', { name: 'Add document' }).click();
    const d = hr.getByRole('dialog');
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await d.getByText('Pick a file.').waitFor();
    await d.getByLabel('Pick a document').setInputFiles({ name: 'cnic.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4\n%%EOF') });
    await d.getByText(/cnic\.pdf/).waitFor();
    await d.getByLabel(/^Document type/).selectOption({ label: 'CNIC copy' });
    await d.getByLabel(/^Valid until/).fill('2026-01-31');
    await app.shot(hr, '3a-add-document');
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await hr.getByText('Expired', { exact: true }).waitFor();
    await app.shot(hr, '3b-documents');
    const [tab] = await Promise.all([hr.context().waitForEvent('page'), hr.getByRole('button', { name: 'CNIC copy', exact: true }).click()]);
    await tab.waitForURL(/^blob:/);
    await tab.close();
    await hr.getByRole('button', { name: 'Change CNIC copy' }).click();
    await d.getByLabel(/^Valid until/).fill('2035-01-31');
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await hr.getByRole('cell', { name: '31/01/2035' }).waitFor();
    expect(await hr.getByText('Expired', { exact: true }).count()).toBe(0);
    await hr.getByRole('button', { name: 'Remove CNIC copy' }).click();
    await hr.getByRole('alertdialog').or(hr.getByRole('dialog')).getByRole('button', { name: /^(Delete|Remove|Yes)/ }).click();
    await hr.getByText('No documents yet.').waitFor();
  });

  it('someone leaves and comes back', async () => {
    await hr.getByRole('button', { name: 'Left work' }).click();
    const d = hr.getByRole('dialog');
    await d.getByLabel('Last day of work').fill('2026-12-10');
    await d.getByLabel(/^Reason/).fill('Went home');
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await hr.getByText('Went home').waitFor();
    expect(await hr.getByRole('button', { name: 'Change wage' }).count()).toBe(0);
    await hr.getByRole('button', { name: 'Came back' }).click();
    await d.getByLabel('First day back').fill('2026-12-15');
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await hr.getByRole('button', { name: 'Left work' }).waitFor();
    expect(await hr.getByRole('cell', { name: 'Canal Road Site' }).count()).toBe(2);
  });

  it('a CNIC that is already here is refused with the name', async () => {
    await hr.goto(`${app.url}/employees/staff?add=1`);
    const d = hr.getByRole('dialog');
    await d.getByLabel('Full name').fill('Same card');
    await d.getByLabel('CNIC').fill('3520212345671');
    await d.getByLabel('Designation').selectOption({ label: 'Accountant' });
    await d.getByRole('button', { name: 'Save', exact: true }).click();
    await d.getByText(/Made-up Aslam \(L-0001/).waitFor();
    await d.getByRole('button', { name: 'Cancel' }).click();
    await hr.getByRole('button', { name: 'Close without saving' }).click();
    await d.waitFor({ state: 'detached' });
    await hr.getByText('No staff yet').waitFor();
  });

  it('pages, filters, and an Excel file with everyone in it', async () => {
    await hr.goto(`${app.url}/employees/labor`);
    await hr.getByText(/56 people · page 1 of 2/).waitFor();
    await hr.getByRole('button', { name: 'Next' }).click();
    await hr.getByText(/people · page 2 of 2/).waitFor();
    // A slow connection: nothing that happens on the page meanwhile may leave people out of the file.
    await hr.route(/pageSize=500/, async (r) => { await new Promise((ok) => setTimeout(ok, 700)); await r.continue(); });
    const [file] = await Promise.all([hr.waitForEvent('download'), hr.getByRole('button', { name: 'Excel' }).click()]);
    await hr.unroute(/pageSize=500/);
    const text = fs.readFileSync((await file.path())!).toString('latin1');
    expect(file.suggestedFilename()).toBe('Labor.xlsx');
    for (const name of ['Crew 001', 'Crew 055', 'Made-up Aslam']) expect(text).toContain(name);
    await hr.getByLabel(/^Status/).selectOption('left');
    await hr.getByText('Nobody matches.').waitFor();
  });

  it('the search box finds people and opens their page', async () => {
    await hr.getByRole('combobox').first().or(hr.getByPlaceholder(/Search/).first()).first().fill('Made-up Aslam');
    await hr.getByText(/L-0001 · Mason/).first().click();
    await hr.waitForURL(/employees\/person\//);
    await hr.getByRole('heading', { name: 'Made-up Aslam' }).waitFor();
  });

  it('reads well in a dark theme', async () => {
    await admin.user.update({ where: { loginId: 't_e2p_hr' }, data: { themeKey: 'dark' } });
    await hr.reload();
    await hr.locator('html[data-theme="dark"]').waitFor({ state: 'attached' });
    await hr.getByRole('heading', { name: 'Made-up Aslam' }).waitFor();
    await app.shot(hr, '8-dark');
  });

  it('a timekeeper sees the people on a phone, and no wages', async () => {
    const page = await app.signIn('t_e2p_keeper', PW, { width: 390, height: 800 });
    await page.goto(`${app.url}/employees/labor`);
    await page.getByRole('cell', { name: /Crew 001/ }).waitFor();
    expect(await page.getByText(/Daily wage|1,500/).count()).toBe(0);
    expect(await page.getByRole('button', { name: 'Add worker' }).count()).toBe(0);
    await app.shot(page, '5-phone-list');
    expect(await wide(page)).toBeLessThanOrEqual(0);
    await page.getByRole('cell', { name: /Crew 001/ }).click();
    await page.getByRole('heading', { name: 'Crew 001' }).waitFor();
    await app.shot(page, '6-phone-profile');
    expect(await page.getByText(/Daily wage|1,500|Bank|Documents|Add photo/).count()).toBe(0);
    expect(await page.getByRole('button', { name: /Edit|Left work/ }).count()).toBe(0);
    expect(await wide(page)).toBeLessThanOrEqual(0);
  });

  it('the form fits a phone', async () => {
    const page = await app.signIn('t_e2p_hr', PW, { width: 390, height: 800 });
    await page.goto(`${app.url}/employees/labor?add=1`);
    await page.getByRole('dialog').getByLabel('Full name').waitFor();
    await app.shot(page, '7-phone-form');
    expect(await wide(page)).toBeLessThanOrEqual(0);
  });

  it('shows no errors in the browser', () => expect(app.problems).toEqual([]));
});
