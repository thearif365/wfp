import { datePresets, reportDef, type ReportKey } from '@wfp/shared';
import { useState, type ReactNode } from 'react';
import { ExportButtons, PrintHead } from './PrintPage';
import { ListHeader, TableState } from './ui';
import { useFormat } from '@/lib/format';
import { useAuth } from '@/lib/auth';
import { useReportFilters } from '@/lib/reports';
import type { XlsxCell } from '@/lib/xlsx';

/**
 * Frame of every report (Phase 9), in the Modern design: the title with Print · PDF · Excel · Email (Excel uses the report's own rows,
 * a column for each detail), the filters on one line (period, dates or one date, site, the report's own), a heading that shows only
 * on paper (company, report, period, site and filters), then the report. Printing hides the menu, the top bar and the filters.
 */
export function ReportPage({ report, mode = 'range', filters, details = [], rows, loading, error, empty, emptyText, note, children, search }: {
  report: ReportKey; mode?: 'range' | 'date'; filters?: ReactNode;
  /** More words for the paper heading: the report's own filters. */
  details?: (string | null | undefined | false)[];
  rows?: () => XlsxCell[][];
  loading?: boolean; error?: unknown; empty?: boolean; emptyText?: string; note?: ReactNode; children?: ReactNode;
  /** The filter box, when the report has one. */
  search?: [string, (s: string) => void];
}) {
  const f = useReportFilters();
  const fmt = useFormat();
  const { me } = useAuth();
  const [own, setOwn] = useState('');
  const def = reportDef(report)!;
  const period = mode === 'date' ? `On ${fmt.date(f.date)}` : `${fmt.date(f.from)} to ${fmt.date(f.to)}`;
  const ready = !loading && !error && !empty;
  // Quick periods (company today and financial year). One-date reports use each period's last day.
  const presets = datePresets(fmt.today(), Number(me?.settings.fiscalYearStartMonth) || 1).filter((p) => mode === 'range' || ['today', 'yesterday', 'last-month', 'last-year'].includes(p.key));
  const current = presets.find((p) => (mode === 'range' ? p.from === f.from && p.to === f.to : p.to === f.date))?.key ?? '';
  const pick = (key: string) => { const p = presets.find((x) => x.key === key); if (p) f.set(mode === 'range' ? { from: p.from, to: p.to } : { date: p.to }); };
  const [typed, setTyped] = search ?? [own, setOwn];
  return (
    <div className="report-page">
      <ListHeader title={def.label} subtitle={def.about} search={typed} onSearch={setTyped}
        tools={<ExportButtons disabled={!ready} rows={rows} name={`${def.label} - ${period} - ${f.siteName}`} />}
        filters={<>
          <select value={current} onChange={(e) => pick(e.target.value)} aria-label="Period">
            {!current && <option value="">Your dates</option>}
            {presets.map((p) => <option key={p.key} value={p.key}>{mode === 'date' && p.key === 'last-month' ? 'End of last month' : mode === 'date' && p.key === 'last-year' ? 'End of last financial year' : p.label}</option>)}
          </select>
          {mode === 'range' ? <>
            <label className="from-to">From<input type="date" value={f.from} max={f.to || undefined} onChange={(e) => f.set({ from: e.target.value })} /></label>
            <label className="from-to">To<input type="date" value={f.to} min={f.from || undefined} onChange={(e) => f.set({ to: e.target.value })} /></label>
          </> : <label className="from-to">On<input type="date" value={f.date} onChange={(e) => f.set({ date: e.target.value })} /></label>}
          {!f.siteFixed && f.sites.length > 1 && (
            <select aria-label="Site" value={f.siteId} onChange={(e) => f.set({ site: e.target.value || 'all' })}>
              <option value="">All my sites</option>
              {f.sites.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          )}
          {filters}
        </>} />
      <PrintHead title={def.label} details={[period, f.siteName, ...details, typed.trim() && `Filter: ${typed.trim()}`]} />
      {note && <div className="report-note">{note}</div>}
      <div className="report-body">
        {ready && children}
        <TableState loading={loading} error={error} empty={!loading && !error && empty} emptyText={emptyText ?? 'Nothing in these dates.'} />
      </div>
    </div>
  );
}

/** Money cell: blank for zero unless `zero`. */
export function Money({ n, zero }: { n: number; zero?: boolean }) {
  const fmt = useFormat();
  if (!n && !zero) return null;
  return <>{fmt.money(n)}</>;
}
