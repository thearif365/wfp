import { useEffect, useSyncExternalStore } from 'react';
import { useSearchParams } from 'react-router-dom';
import { useAuth } from './auth';

/**
 * The working site: picked once in the top bar, next to the search box. Every form starts on it and every
 * list's site filter starts on it, so nobody has to pick the site on each entry. Kept per user on this
 * device (localStorage). Empty = all sites (forms then start on the first site the user may use).
 */
const listeners = new Set<() => void>();
const keyOf = (userId: string) => `wfp.workSite.${userId}`;

export function readWorkSite(userId: string | undefined) {
  if (!userId) return '';
  try { return localStorage.getItem(keyOf(userId)) ?? ''; } catch { return ''; }
}

export function writeWorkSite(userId: string, siteId: string) {
  try {
    if (siteId) localStorage.setItem(keyOf(userId), siteId);
    else localStorage.removeItem(keyOf(userId));
  } catch { /* private mode: keep it for this page only */ }
  memory.set(userId, siteId);
  for (const l of listeners) l();
}

const memory = new Map<string, string>();
const subscribe = (l: () => void) => { listeners.add(l); return () => listeners.delete(l); };

/** [working site id ('' = all), set it]. A site the user no longer has counts as all. */
export function useWorkSite(): [string, (id: string) => void] {
  const { me } = useAuth();
  const userId = me?.user.id;
  const raw = useSyncExternalStore(subscribe, () => (userId ? memory.get(userId) ?? readWorkSite(userId) : ''));
  const id = me?.sites.some((b) => b.id === raw) ? raw : '';
  return [id, (v: string) => userId && writeWorkSite(userId, v)];
}

/** The site a new entry starts on: the working site when it is one of `sites`, else the first. */
export const pickSite = (sites: { id: string }[], work: string) => (sites.some((b) => b.id === work) ? work : sites[0]?.id ?? '');

/** The site a list filter starts on: the working site when it is one of `sites`, else all (''). */
export const filterSite = (sites: { id: string }[], work: string) => (sites.some((b) => b.id === work) ? work : '');

/** Hook form of pickSite. */
export function useDefaultSite(sites: { id: string }[]) {
  const [work] = useWorkSite();
  return pickSite(sites, work);
}

/**
 * Lists: whether a row belongs on screen. With a working site only its rows show; with "All sites", all.
 * `scoped` is the working site when the user may see it (then the page hides its own site filter).
 */
export function useSiteScope(sites?: { id: string }[]) {
  const [work] = useWorkSite();
  const scoped = sites ? filterSite(sites, work) : work;
  return { work, scoped, shows: (siteId: string | null | undefined) => !scoped || siteId === scoped };
}

/**
 * Pages that keep the site in the address (?site=): daily attendance, reports.
 * The working site wins when the user may use it there; a link that names another site (from search or a
 * a document) switches the working site to it. With "All sites" the page's own picker (?site=) decides.
 * `fixed` = the site comes from the top bar, so the page hides its own picker and must not write ?site=.
 */
export function useUrlSite(allowed: { id: string }[], whenNone: 'first' | 'all' = 'first') {
  const { me } = useAuth();
  const [params, setParams] = useSearchParams();
  const [work, setWork] = useWorkSite();
  const p = params.get('site');
  useEffect(() => {
    if (!p || p === 'all' || !work || p === work || !me?.sites.some((b) => b.id === p)) return;
    setWork(p);
    const next = new URLSearchParams(params);
    next.delete('site');
    setParams(next, { replace: true });
  }, [p]); // eslint-disable-line react-hooks/exhaustive-deps
  const fixed = allowed.some((b) => b.id === work) ? work : '';
  const fromUrl = p && p !== 'all' && allowed.some((b) => b.id === p) ? p : '';
  const siteId = fixed || fromUrl || (p === 'all' || whenNone === 'all' ? '' : pickSite(allowed, work));
  return { siteId, fixed: !!fixed };
}
