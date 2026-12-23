import fs from 'node:fs';
import type { AddressInfo } from 'node:net';
import path from 'node:path';
import { createApp } from '../src/app';
import { chromium, type Browser, type Page } from 'playwright-core';

/** Starts the API with the built web app on a free port, and the Edge or Chrome already on this PC. E2E_SHOTS=<folder> saves screenshots. */
export async function startApp() {
  process.env.WEB_DIR = path.resolve(__dirname, '../../web/dist');
  if (!fs.existsSync(path.join(process.env.WEB_DIR, 'index.html'))) throw new Error('Run "pnpm build" first.');
  const server = createApp().listen(0);
  await new Promise((r) => server.once('listening', r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const headless = !process.env.E2E_HEADED;
  let browser: Browser;
  try { browser = await chromium.launch({ channel: 'msedge', headless }); } catch { browser = await chromium.launch({ channel: 'chrome', headless }); }
  const problems: string[] = [];

  /** A fresh window on the sign-in page, nobody signed in. */
  const open = async (size = { width: 1280, height: 850 }) => {
    const page = await (await browser.newContext({ viewport: size })).newPage();
    page.on('pageerror', (e) => problems.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push(m.text()); });
    await page.goto(url);
    return page;
  };
  /** A fresh signed-in window. */
  const signIn = async (loginId: string, password: string, size = { width: 1280, height: 850 }) => {
    const page = await open(size);
    await page.getByPlaceholder(/User ID/).fill(loginId);
    await page.getByPlaceholder(/Password/).fill(password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    await page.getByRole('navigation').first().waitFor({ state: 'attached' });
    return page;
  };
  const shot = async (page: Page, name: string) => {
    if (process.env.E2E_SHOTS) await page.screenshot({ path: path.join(process.env.E2E_SHOTS, `${name}.png`), animations: 'disabled' });
  };
  const stop = async () => { await browser.close(); await new Promise((r) => server.close(r)); };
  return { url, open, signIn, shot, stop, problems };
}
