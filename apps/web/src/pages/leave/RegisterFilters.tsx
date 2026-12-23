import { monthEnd, todayIn } from '@wfp/shared';
import { useEffect, useState } from 'react';
import { useAuth } from '@/lib/auth';
import { useFormat } from '@/lib/format';
import { useProjectBox } from '@/components/ProjectBox';

/**
 * The filters of a register (leave or medical leave): a period, this month to start with, labor or staff, a site and a search.
 * Gives the query string for the API, the filter boxes and the words for the printed heading.
 */
export function useRegisterFilters(sites: { id: string; name: string }[], scoped: string) {
  const { me } = useAuth();
  const fmt = useFormat();
  const today = todayIn(String(me!.settings.timezone ?? 'Asia/Karachi'));
  const [from, setFrom] = useState(`${today.slice(0, 7)}-01`), [to, setTo] = useState(monthEnd(today.slice(0, 7)));
  const [category, setCategory] = useState('');
  const [siteId, setSiteId] = useState('');
  const [typed, setTyped] = useState(''), [q, setQ] = useState('');
  useEffect(() => { const t = setTimeout(() => setQ(typed.trim()), 250); return () => clearTimeout(t); }, [typed]);

  const site = scoped || siteId;
  const project = useProjectBox(!!site);
  const ready = !!from && !!to && from <= to;
  const key = new URLSearchParams({ from, to, category, siteId: site, projectId: project.projectId, q }).toString();
  const siteName = sites.find((s) => s.id === site)?.name;
  const period = from && to ? `${fmt.date(from)} to ${fmt.date(to)}` : '';
  const filters = <>
    <label className="from-to">From<input type="date" value={from} max={to || undefined} onChange={(e) => setFrom(e.target.value)} /></label>
    <label className="from-to">To<input type="date" value={to} min={from || undefined} onChange={(e) => setTo(e.target.value)} /></label>
    <select aria-label="Labor or staff" value={category} onChange={(e) => setCategory(e.target.value)}><option value="">Labor and staff</option><option value="staff">Staff</option><option value="labor">Labor</option></select>
    {project.box}
    {!scoped && sites.length > 1 && <select aria-label="Site" value={siteId} onChange={(e) => setSiteId(e.target.value)}><option value="">All sites</option>{sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select>}
  </>;
  const details = [period, category === 'labor' ? 'Labor' : category === 'staff' ? 'Staff' : '', project.name, siteName, q && `Filter: ${q}`];
  const filtered = !!(q || site || category || project.projectId);
  return { key, ready, from, to, typed, setTyped, filters, details, filtered, period };
}
