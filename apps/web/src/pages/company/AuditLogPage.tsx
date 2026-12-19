import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { flushSync } from 'react-dom';
import { useSearchParams } from 'react-router-dom';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Badge, Field, FormDialog, FormGrid, PageHeader, TableState } from '@/components/ui';
import { useFormat } from '@/lib/format';
import { get } from '@/lib/api';

interface Row {
  id: string; at: string; action: string; entity: string; recordId: string | null; user: string | null; userId: string | null;
  site: string | null; company?: string; before: unknown; after: unknown;
}
interface Data { page: number; pageSize: number; total: number; entities: string[]; rows: Row[] }

const ACTIONS = ['create', 'update', 'delete', 'approve', 'refuse', 'cancel', 'login', 'logout', 'login_failed', 'password', 'password_reset', 'phone_code_on', 'phone_code_off', 'recovery_code', 'recovery_codes_new', 'restore', 'backup'];
/** Most changes in one print or file. */
const MOST = 5000;
const words = (s: string) => s.replace(/_/g, ' ');
const tone = (a: string) => (a === 'delete' ? 'danger' : a === 'create' ? 'ok' : a === 'update' ? 'neutral' : 'warn');

/**
 * Audit log (Phase 9): who changed what and when, newest first, with what it was before and after.
 * Super Administrator: their company, without the platform owner's work. Platform owner (`platform`): every company and the platform's own actions.
 */
export function AuditLogPage({ platform = false }: { platform?: boolean }) {
  const fmt = useFormat();
  const [params, setParams] = useSearchParams();
  const today = fmt.today();
  const f = {
    from: params.get('from') ?? today.slice(0, 8) + '01', to: params.get('to') ?? today, entity: params.get('entity') ?? '', action: params.get('action') ?? '',
    q: params.get('q') ?? '', page: Number(params.get('page') ?? 1), companyId: params.get('company') ?? '',
  };
  const set = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? p.set(k, v) : p.delete(k));
    if (!('page' in patch)) p.delete('page');
    setParams(p, { replace: true });
  };
  const qs = new URLSearchParams({ from: f.from, to: f.to, entity: f.entity, action: f.action, q: f.q, page: String(f.page), ...(platform ? { companyId: f.companyId } : {}) });
  const address = (p: URLSearchParams) => `/api/v1/${platform ? 'platform/audit' : 'audit'}?${p}`;
  const data = useQuery({ queryKey: ['audit', platform, qs.toString()], queryFn: () => get<Data>(address(qs)) });
  const companies = useQuery({ queryKey: ['companies'], queryFn: () => get<{ id: string; name: string }[]>('/api/v1/platform/companies'), enabled: platform });
  const [open, setOpen] = useState<Row | null>(null);
  const d = data.data;
  const pages = d ? Math.max(1, Math.ceil(d.total / d.pageSize)) : 1;
  const time = fmt.dateTime;
  // Printing and files take every change in these dates, not only the 100 on the screen. They stay on the screen until the filter changes.
  const [whole, setWhole] = useState<{ key: string; rows: Row[] } | null>(null);
  const all = whole?.key === qs.toString() ? whole.rows : null;
  const rows = all ?? d?.rows ?? [];
  const loadAll = async () => {
    if (!d || d.total <= d.pageSize || all) return;
    if (d.total > MOST) throw new Error(`These dates have ${d.total.toLocaleString('en')} changes. Pick shorter dates: up to ${MOST.toLocaleString('en')} fit in one file.`);
    const found = new Map<string, Row>(); // by id: a change made meanwhile moves the others one place down
    for (let page = 1; page <= pages; page++) {
      const p = new URLSearchParams(qs);
      p.set('page', String(page));
      for (const r of (await get<Data>(address(p))).rows) found.set(r.id, r);
    }
    flushSync(() => setWhole({ key: qs.toString(), rows: [...found.values()] }));
  };
  const excel = () => [['When', 'Who', 'Action', 'Record', ...(platform ? ['Company'] : []), 'Site'],
    ...rows.map((r) => [time(r.at), r.user ?? 'System', words(r.action), words(r.entity), ...(platform ? [r.company] : []), r.site])];

  return (
    <div className="report-page">
      <PageHeader title="Audit log" subtitle={platform ? 'Every change in every company, and platform actions. It cannot be edited or deleted.' : 'Every change in your company: who, what and when. It cannot be edited or deleted.'}
        actions={<ExportButtons disabled={!rows.length} rows={excel} prepare={loadAll} />} />
      <PrintHead title="Audit log" details={[`${fmt.date(f.from)} to ${fmt.date(f.to)}`, f.entity && words(f.entity), f.action && words(f.action),
        platform && f.companyId && (f.companyId === 'platform' ? 'Platform only' : companies.data?.find((c) => c.id === f.companyId)?.name),
        f.q && `Search: ${f.q}`, !all && pages > 1 && `page ${f.page} of ${pages}`]} />
      <div className="no-print"><FormGrid cols={4}>
        <Field label="From"><input type="date" value={f.from} onChange={(e) => set({ from: e.target.value })} /></Field>
        <Field label="To"><input type="date" value={f.to} onChange={(e) => set({ to: e.target.value })} /></Field>
        <Field label="Record">
          <select value={f.entity} onChange={(e) => set({ entity: e.target.value })}>
            <option value="">All records</option>
            {(d?.entities ?? []).map((e) => <option key={e} value={e}>{words(e)}</option>)}
          </select>
        </Field>
        <Field label="Action">
          <select value={f.action} onChange={(e) => set({ action: e.target.value })}>
            <option value="">All actions</option>
            {ACTIONS.map((a) => <option key={a} value={a}>{words(a)}</option>)}
          </select>
        </Field>
        {platform && (
          <Field label="Company">
            <select value={f.companyId} onChange={(e) => set({ company: e.target.value })}>
              <option value="">All</option><option value="platform">Platform only</option>
              {(companies.data ?? []).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </Field>
        )}
        <Field label="Search" hint="Record id or word"><input type="search" defaultValue={f.q} onKeyDown={(e) => e.key === 'Enter' && set({ q: (e.target as HTMLInputElement).value })} onBlur={(e) => e.target.value !== f.q && set({ q: e.target.value })} /></Field>
      </FormGrid></div>

      <div className="table-wrap" style={{ marginTop: 16 }}>
        <table className="grid">
          <thead><tr><th>When</th><th>Who</th><th>What</th>{platform && <th>Company</th>}<th>Site</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className="clickable" onClick={() => setOpen(r)}>
                <td className="nowrap">{time(r.at)}</td>
                <td>{r.user ?? <span className="muted">System</span>}</td>
                <td><Badge tone={tone(r.action)}>{words(r.action)}</Badge> {words(r.entity)}</td>
                {platform && <td className="muted">{r.company}</td>}
                <td className="muted">{r.site}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <TableState loading={data.isLoading} error={data.error} empty={!!d && !d.rows.length} emptyText="No changes in these dates." />
      </div>
      {all && <p className="table-note no-print">All {all.length} changes are shown.</p>}
      {!all && d && d.total > d.pageSize && (
        <p className="table-note no-print">
          {d.total} changes · page {f.page} of {pages}{' '}
          {f.page > 1 && <button type="button" className="link" onClick={() => set({ page: String(f.page - 1) })}>Newer</button>}{' '}
          {f.page < pages && <button type="button" className="link" onClick={() => set({ page: String(f.page + 1) })}>Older</button>}
        </p>
      )}

      <FormDialog size="lg" open={!!open} title={open ? `${words(open.action)} ${words(open.entity)}` : ''} subtitle={open ? `${time(open.at)} · ${open.user ?? 'System'}` : undefined}
        onClose={() => setOpen(null)} onSubmit={() => setOpen(null)} submitLabel="Close">
        {open && <Changes before={open.before} after={open.after} recordId={open.recordId} />}
      </FormDialog>
    </div>
  );
}

/** Before and after, field by field; changed fields first. Long values (e.g. a logo) are shortened. */
export function Changes({ before, after, recordId }: { before: unknown; after: unknown; recordId: string | null }) {
  const obj = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : v === null || v === undefined ? {} : { value: v });
  const b = obj(before), a = obj(after);
  const keys = [...new Set([...Object.keys(b), ...Object.keys(a)])].filter((k) => !['tenantId', 'passwordHash'].includes(k));
  const show = (v: unknown) => {
    if (v === undefined) return '';
    const s = typeof v === 'string' ? v : JSON.stringify(v);
    return s.length > 160 ? `${s.slice(0, 160)}…` : s;
  };
  const changed = (k: string) => JSON.stringify(b[k]) !== JSON.stringify(a[k]);
  const sorted = keys.sort((x, y) => Number(changed(y)) - Number(changed(x)));
  if (!keys.length) return <p className="muted">No details were saved for this action.{recordId && <> Record: <span className="code">{recordId}</span></>}</p>;
  return (
    <div className="table-wrap">
      <table className="grid">
        <thead><tr><th>Field</th><th>Before</th><th>After</th></tr></thead>
        <tbody>
          {sorted.map((k) => (
            <tr key={k} className={changed(k) ? undefined : 'muted'}>
              <td className={changed(k) ? 'cell-main' : undefined}>{k}</td><td className="code">{show(b[k])}</td><td className="code">{show(a[k])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
