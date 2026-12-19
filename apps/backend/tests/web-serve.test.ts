import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import request from 'supertest';
import { afterAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { prisma } from '../src/db/prisma';

/** Desktop and production installs: the API also serves the built web app (WEB_DIR). */
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'wfp-web-'));
fs.mkdirSync(path.join(dir, 'assets'));
fs.writeFileSync(path.join(dir, 'index.html'), '<!doctype html><title>app</title><div id="root"></div>');
fs.writeFileSync(path.join(dir, 'assets', 'main-abc.js'), 'console.log(1)');
process.env.WEB_DIR = dir; // read when the app is created
const app = createApp();

afterAll(async () => {
  fs.rmSync(dir, { recursive: true, force: true });
  delete process.env.WEB_DIR;
  await prisma.$disconnect();
});

describe('serving the web app', () => {
  it('answers the app\'s own pages with index.html and files from assets, cached for long', async () => {
    const page = await request(app).get('/accounts/ledger?x=1');
    expect(page.status).toBe(200);
    expect(page.text).toContain('<div id="root">');
    expect(page.headers['cache-control']).toBe('no-cache');
    const js = await request(app).get('/assets/main-abc.js');
    expect(js.status).toBe(200);
    expect(js.headers['cache-control']).toContain('immutable');
  });

  it('keeps API answers as JSON, and does not push the office network to https', async () => {
    const api = await request(app).get('/api/v1/nothing-here');
    expect(api.headers['content-type']).toContain('application/json');
    expect((await request(app).get('/health/live')).body).toEqual({ status: 'ok' });
    const csp = String((await request(app).get('/')).headers['content-security-policy']);
    expect(csp).not.toContain('upgrade-insecure-requests');
    expect(csp).toContain("img-src 'self' data: blob:");
    expect((await request(app).get('/')).headers['strict-transport-security']).toBeUndefined();
  });
});
