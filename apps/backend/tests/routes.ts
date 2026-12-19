import type { Express } from 'express';

/** Every API route, found by walking Express's own route list, so a route added later is found too. */
export interface Route { method: string; path: string }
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

export const apiRoutes = (app: Express) => routesOf((app as unknown as { _router: { stack: Layer[] } })._router.stack).filter((r) => r.path.startsWith('/api/v1'));
/** Open to everyone: sign-in, and what the sign-in page shows. */
export const PUBLIC = new Set([
  'post /api/v1/auth/login',
  'get /api/v1/themes', 'get /api/v1/brand', 'get /api/v1/manifest.webmanifest', 'get /api/v1/meta',
]);
export const key = (r: Route) => `${r.method} ${r.path}`;
