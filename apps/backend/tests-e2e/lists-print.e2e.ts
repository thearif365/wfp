import fs from 'node:fs';
import { MODULE_KEYS } from '@wfp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Page } from 'playwright-core';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// Print, PDF and Excel on every list, in a real browser. E2E_SHOTS also saves how each list looks on paper.
const PW = 'Ee#12345';
let app: Awaited<ReturnType<typeof startApp>>;
let boss: Page;

/** Presses a button and reads the file it saves. */
async function download(page: Page, button: 'PDF' | 'Excel') {
  const [file] = await Promise.all([page.waitForEvent('download'), page.getByRole('button', { name: button, exact: true }).click()]);
  if (process.env.E2E_SHOTS) await file.saveAs(`${process.env.E2E_SHOTS}/${file.suggestedFilename()}`);
  return { name: file.suggestedFilename(), text: fs.readFileSync(await file.path(), 'utf8') };
}
async function paper(page: Page, name: string) {
  if (!process.env.E2E_SHOTS) return;
  await page.emulateMedia({ media: 'print' });
  await page.setViewportSize({ width: 718, height: 900 }); // A4 between the margins
  await app.shot(page, name);
  await page.emulateMedia({ media: null });
  await page.setViewportSize({ width: 1280, height: 850 });
}

beforeAll(async () => {
  const { company, site } = await makeCompany('T_E2EL', MODULE_KEYS);
  await admin.site.update({ where: { id: site.id }, data: { code: 'HO', name: 'Head Office' } });
  await admin.$transaction((tx) => provisionCompany(tx, company.id));
  await makeUser('t_e2el_boss', PW, 'company_owner', company.id);
  const status = await admin.listItem.findFirstOrThrow({ where: { tenantId: company.id, kind: 'project_status' } });
  const project = await admin.project.create({ data: { tenantId: company.id, code: 'CANAL', name: 'Canal Road Housing', statusId: status.id, startDate: new Date('2026-07-01') } });
  for (const n of [1, 2]) await admin.site.create({ data: { tenantId: company.id, projectId: project.id, code: `S0${n}`, name: `Block ${n}`, kind: 'site', address: 'Canal Road, Lahore' } });
  await admin.project.create({ data: { tenantId: company.id, code: 'RIVER', name: 'River View', statusId: status.id } });
  await admin.auditLog.createMany({ data: Array.from({ length: 230 }, (_, i) => ({ tenantId: company.id, action: 'update', entity: 'made_up', recordId: `row-${i}` })) });
  app = await startApp();
  boss = await app.signIn('t_e2el_boss', PW);
  await boss.addInitScript(() => { window.print = () => { document.body.dataset.printed = document.title; }; });
});
afterAll(async () => { await app?.stop(); await dropCompany('T_E2EL'); await admin.$disconnect(); });

describe('print, PDF and Excel on lists', () => {
  it('projects and sites: one line per site in Excel, only what the filter shows', async () => {
    await boss.goto(`${app.url}/projects`);
    await boss.getByText('Canal Road Housing').waitFor();
    await app.shot(boss, 'l1-projects');
    await paper(boss, 'l2-projects-paper');
    const x = await download(boss, 'Excel');
    expect(x.name).toBe('Projects and Sites.xlsx');
    for (const t of ['Project code', 'CANAL', 'Block 1', 'Block 2', 'Head Office', 'River View', '01/07/2026']) expect(x.text).toContain(t);
    expect(x.text).not.toContain('Add the first site');
    await boss.getByPlaceholder('Filter this list').fill('block 2');
    const less = await download(boss, 'Excel');
    expect(less.name).toBe('Projects and Sites - Filter- block 2.xlsx');
    expect(less.text).toContain('Block 2');
    expect(less.text).not.toContain('Block 1');
    const pdf = await download(boss, 'PDF');
    expect(pdf.name).toBe('Projects and Sites - Filter- block 2.pdf');
    expect(pdf.text.startsWith('%PDF')).toBe(true);
  });

  it('users, lists and number formats', async () => {
    for (const [path, name, text] of [['users', 'Users', 't_e2el_boss'], ['lists', 'Designations', 'Mason'], ['number-formats', 'Number formats - Head Office', 'PREFIX']] as const) {
      await boss.goto(`${app.url}/${path}`);
      await boss.getByRole('table').first().waitFor();
      const x = await download(boss, 'Excel');
      expect(x.name).toBe(`${name}.xlsx`);
      expect(x.text).toContain(text);
      expect((await download(boss, 'PDF')).name).toBe(`${name}.pdf`);
      await paper(boss, `l3-${path}-paper`);
    }
  });

  it('the audit log takes every page', async () => {
    await boss.goto(`${app.url}/audit?entity=made_up`);
    await boss.getByText('230 changes').waitFor();
    await app.shot(boss, 'l4-audit');
    await boss.getByRole('button', { name: 'Print', exact: true }).click();
    await boss.getByText('All 230 changes are shown.').waitFor();
    expect(await boss.locator('tbody tr').count()).toBe(230);
    await expect.poll(() => boss.evaluate(() => document.body.dataset.printed)).toMatch(/^Audit log - .* - made up$/);
    expect((await download(boss, 'Excel')).text.match(/>made up<\/t>/g)).toHaveLength(230);
    await download(boss, 'PDF');
  });

  it('paper is black on white in a dark theme too; buttons fit a phone', async () => {
    await admin.user.update({ where: { loginId: 't_e2el_boss' }, data: { themeKey: 'midnight' } });
    await boss.goto(`${app.url}/projects`);
    await boss.getByText('Canal Road Housing').waitFor();
    await boss.emulateMedia({ media: 'print' });
    const look = await boss.evaluate(() => ({
      colors: [...new Set([...document.querySelectorAll('.print-head *, .grid td *')].map((e) => getComputedStyle(e).color))],
      header: getComputedStyle(document.querySelector('.page-header')!).display, head: getComputedStyle(document.querySelector('.print-head')!).display,
    }));
    expect(look).toEqual({ colors: ['rgb(0, 0, 0)'], header: 'none', head: 'block' });
    await boss.emulateMedia({ media: null });
    await paper(boss, 'l5-dark-paper');
    await boss.setViewportSize({ width: 390, height: 800 });
    expect(await boss.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await app.shot(boss, 'l6-phone');
    expect(app.problems).toEqual([]);
  });
});
