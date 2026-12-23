import { MODULE_KEYS, rolePermissions } from '@wfp/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser } from '../tests/helpers';
import { startApp } from './browser';

// Help: the user manual and the guides beside it. A timekeeper on a phone starts on their own guide, in the phone's language;
// the Super Administrator reaches the go-live checklist from "Getting ready" on Home.
const PW = 'Hg#12345';
let app: Awaited<ReturnType<typeof startApp>>;

beforeAll(async () => {
  const { company, site } = await makeCompany('T_E2HG', MODULE_KEYS);
  await admin.$transaction((tx) => provisionCompany(tx, company.id));
  await makeUser('t_e2hg_boss', PW, 'company_owner', company.id);
  const keeper = await makeUser('t_e2hg_keeper', PW, 'user', company.id);
  await admin.userSite.create({ data: { tenantId: company.id, userId: keeper.id, siteId: site.id, permissions: rolePermissions('timekeeper', MODULE_KEYS) } });
  app = await startApp();
});
afterAll(async () => { await app?.stop(); await dropCompany('T_E2HG'); await admin.$disconnect(); });

describe('Help and the guides, in a browser', () => {
  it('a timekeeper on a phone opens their guide, in Urdu right to left once the phone speaks Urdu', async () => {
    const keeper = await app.signIn('t_e2hg_keeper', PW, { width: 390, height: 800 });
    await keeper.goto(`${app.url}/help`);
    await keeper.getByRole('heading', { name: 'Timekeeper guide', level: 1 }).waitFor();
    await keeper.getByRole('heading', { name: 'Every day: the attendance' }).waitFor();
    expect(await keeper.getByRole('radio', { name: 'HR guide' }).count()).toBe(0);
    await app.shot(keeper, 'h1-phone-guide-en');

    await keeper.getByRole('radio', { name: 'اردو' }).click();
    await keeper.getByRole('heading', { name: 'ٹائم کیپر کے لیے ہدایات', level: 1 }).waitFor();
    expect(await keeper.locator('article.help-doc').getAttribute('dir')).toBe('rtl');
    await keeper.getByRole('heading', { name: 'ہر روز: حاضری' }).waitFor();
    // Nothing runs off the side of the phone.
    expect(await keeper.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    // "Go to a section" jumps to a heading of the Urdu guide.
    await keeper.getByRole('combobox', { name: 'Go to a section' }).selectOption({ label: 'سگنل نہیں ہے' });
    await app.shot(keeper, 'h2-phone-guide-ur');

    // The user manual is one tap away.
    await keeper.getByRole('radio', { name: 'User manual' }).click();
    await keeper.getByRole('heading', { name: 'Daily attendance' }).waitFor();
    expect(await keeper.locator('article.help-doc').getAttribute('dir')).toBeNull();
  });

  it('the Super Administrator reaches the go-live checklist from Home, and has the HR guide', async () => {
    const boss = await app.signIn('t_e2hg_boss', PW);
    await boss.getByRole('heading', { name: 'Getting ready' }).waitFor();
    await boss.getByRole('link', { name: 'Go-live checklist' }).click();
    await boss.waitForURL(`${app.url}/help?guide=golive`);
    await boss.getByRole('heading', { name: 'Go-live checklist', level: 1 }).waitFor();
    const boxes = boss.locator('article.help-doc input[type=checkbox]');
    expect(await boxes.count()).toBeGreaterThan(20);
    await boxes.first().check();
    expect(await boxes.first().isChecked()).toBe(true);
    await boss.getByRole('searchbox', { name: 'Find in this guide' }).fill('backup');
    await boss.getByText(/Found in \d+ parts?:/).waitFor();
    await app.shot(boss, 'h3-golive');

    await boss.getByRole('radio', { name: 'HR guide' }).click();
    await boss.getByRole('heading', { name: 'Each labor pay period' }).waitFor();
    await app.shot(boss, 'h4-hr-guide');

    // On a phone the four guides wrap instead of running off the side.
    const phone = await app.signIn('t_e2hg_boss', PW, { width: 390, height: 800 });
    await phone.goto(`${app.url}/help?guide=golive`);
    await phone.getByRole('heading', { name: 'Go-live checklist', level: 1 }).waitFor();
    expect(await phone.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
    await app.shot(phone, 'h5-phone-golive');
    expect(app.problems).toEqual([]);
  });
});
