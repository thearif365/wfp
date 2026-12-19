import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import { dropCompany, makeCompany, makeUser, signIn } from './helpers';

/**
 * Every route the API has, found by walking Express's own route list, so a route added later is checked too:
 *  - without signing in, only the public ones answer (the rest say 401);
 *  - a Super Administrator cannot use any platform owner route (403);
 *  - a user with no permissions cannot change anything (no write succeeds).
 */
const app = createApp();
const PW = 'Rt#12345';

interface Route { method: string; path: string }
type Layer = { route?: { path: string; methods: Record<string, boolean> }; name?: string; handle?: { stack?: Layer[] }; regexp?: RegExp };

function mountOf(re?: RegExp) {
  if (!re || re.source === '^\\/?$' || re.source === '^\\/?(?=\\/|$)') return '';
  return re.source.replace(/^\^/, '').replace('\\/?(?=\\/|$)', '').replace(/\\\//g, '/');
}

function routesOf(stack: Layer[], prefix = ''): Route[] {
  const out: Route[] = [];
  for (const l of stack) {
    if (l.route && typeof l.route.path === 'string') {
      for (const m of Object.keys(l.route.methods)) out.push({ method: m, path: prefix + l.route.path });
    } else if (l.name === 'router' && l.handle?.stack) {
      out.push(...routesOf(l.handle.stack, prefix + mountOf(l.regexp)));
    }
  }
  return out;
}

const all = routesOf((app as unknown as { _router: { stack: Layer[] } })._router.stack)
  .filter((r) => r.path.startsWith('/api/v1'));
const ID = '00000000-0000-4000-8000-000000000001';
const fill = (p: string) => p.replace(/:name/g, 'x').replace(/:kind/g, 'designation').replace(/:[A-Za-z]+/g, ID);
const send = (r: Route, auth?: string) => {
  const req = (request(app) as unknown as Record<string, (p: string) => request.Test>)[r.method](fill(r.path));
  if (auth) req.set('Authorization', auth);
  return r.method === 'get' || r.method === 'delete' ? req : req.send({});
};

/** Open to everyone: sign-in, and what the sign-in page shows. */
const PUBLIC = new Set([
  'post /api/v1/auth/login',
  'get /api/v1/themes', 'get /api/v1/brand', 'get /api/v1/manifest.webmanifest', 'get /api/v1/meta',
]);
const key = (r: Route) => `${r.method} ${r.path}`;

describe('every API route', () => {
  let owner = '';
  let user = '';
  beforeAll(async () => {
    const { company } = await makeCompany('T_RTS');
    await makeUser('t_rts_owner', PW, 'company_owner', company.id);
    await makeUser('t_rts_user', PW, 'user', company.id); // no sites, no permissions
    owner = await signIn(app, 't_rts_owner', PW);
    user = await signIn(app, 't_rts_user', PW);
  });
  afterAll(() => dropCompany('T_RTS'));

  it('finds the routes', () => {
    expect(all.length).toBeGreaterThan(40);
    for (const p of PUBLIC) expect(all.map(key)).toContain(p);
  });

  it('without signing in, only the public routes answer', async () => {
    const open: string[] = [];
    for (const r of all) {
      if (PUBLIC.has(key(r))) continue;
      const res = await send(r);
      if (res.status !== 401) open.push(`${key(r)} → ${res.status}`);
    }
    expect(open).toEqual([]);
  });

  it('a Super Administrator cannot use any platform owner route', async () => {
    const open: string[] = [];
    for (const r of all.filter((x) => x.path.startsWith('/api/v1/platform'))) {
      const res = await send(r, owner);
      if (res.status !== 403) open.push(`${key(r)} → ${res.status}`);
    }
    expect(open).toEqual([]);
  });

  it('a user with no permissions cannot change anything', async () => {
    // Their own profile (theme, favourites, menu, password) and signing out are theirs to change.
    const own = /^\/api\/v1\/auth\/(logout|me\/)/;
    const changed: string[] = [];
    for (const r of all.filter((x) => x.method !== 'get' && !PUBLIC.has(key(x)) && !own.test(x.path))) {
      const res = await send(r, user);
      if (res.status < 300) changed.push(`${key(r)} → ${res.status}`);
    }
    expect(changed).toEqual([]);
  });
});
