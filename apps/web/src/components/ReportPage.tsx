import { datePresets, reportDef, type ReportKey } from '@wfp/shared';
import type { ReactNode } from 'react';
import { ExportButtons } from './PrintPage';
import { Field, FormGrid, PageHeader, TableState } from './ui';
import { useFormat } from '@/lib/format';
import { useAuth } from '@/lib/auth';
import { useReportFilters } from '@/lib/reports';

/**
 * Frame of every report (Phase 8): title, Print · PDF · Excel · Email (ExportButtons; Excel uses the report's own rows), the filters (dates or one date, site, extras),
 * a heading that shows only on paper (company, report, period, site), then the report itself.
 * Printing hides the menu, the top bar and the filters.
 */
export function ReportPage({ report, mode = 'range', filters, csv, loading, error, empty, emptyText, note, children, actions, printHead = true }: {
  report: ReportKey; mode?: 'range' | 'date'; filters?: ReactNode; csv?: () => unknown[][];
  loading?: boolean; error?: unknown; empty?: boolean; emptyText?: string; note?: ReactNode; children?: ReactNode; actions?: ReactNode;
  /** false: the report prints its own heading (its own layout). */
  printHead?: boolean;
}) {
  const f = useReportFilters();
  const fmt = useFormat();
  const { me } = useAuth();
  const def = reportDef(report)!;
  const period = mode === 'date' ? `On ${fmt.date(f.date)}` : `${fmt.date(f.from)} to ${fmt.date(f.to)}`;
  const ready = !loading && !error && !empty;
  // Quick periods (company today and financial year). One-date reports use each period's last day.
  const presets = datePresets(fmt.today(), Number(me?.settings.fiscalYearStartMonth) || 1).filter((p) => mode === 'range' || ['today', 'yesterday', 'last-month', 'last-year'].includes(p.key));
  const current = presets.find((p) => (mode === 'range' ? p.from === f.from && p.to === f.to : p.to === f.date))?.key ?? '';
  const pick = (key: string) => { const p = presets.find((x) => x.key === key); if (p) f.set(mode === 'range' ? { from: p.from, to: p.to } : { date: p.to }); };
  return (
    <div className="report-page">
      <div className="no-print">
        <PageHeader title={def.label} subtitle={def.about} actions={<>
          {actions}
          <ExportButtons disabled={!ready} rows={csv as (() => (string | number | null)[][]) | undefined} name={`${def.label} - ${period} - ${f.siteName}`} />
        </>} />
        <FormGrid cols={4}>
          <Field label="Period">
            <select value={current} onChange={(e) => pick(e.target.value)} aria-label="Period">
              {!current && <option value="">Your dates</option>}
              {presets.map((p) => <option key={p.key} value={p.key}>{mode === 'date' && p.key === 'last-month' ? 'End of last month' : mode === 'date' && p.key === 'last-year' ? 'End of last financial year' : p.label}</option>)}
            </select>
          </Field>
          {mode === 'range' ? (
            <>
              <Field label="From"><input type="date" value={f.from} onChange={(e) => f.set({ from: e.target.value })} /></Field>
              <Field label="To"><input type="date" value={f.to} onChange={(e) => f.set({ to: e.target.value })} /></Field>
            </>
          ) : (
            <Field label="On date"><input type="date" value={f.date} onChange={(e) => f.set({ date: e.target.value })} /></Field>
          )}
          {!f.siteFixed && f.sites.length > 1 && (
            <Field label="Site">
              <select value={f.siteId} onChange={(e) => f.set({ site: e.target.value || 'all' })}>
                <option value="">All my sites</option>
                {f.sites.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </Field>
          )}
          {filters}
        </FormGrid>
      </div>
      {printHead && (
        <div className="report-print-head print-head">
          <div className="cell-main">{me?.company?.name}</div>
          <div>{def.label} · {period} · {f.siteName}</div>
        </div>
      )}
      {note && <p className="table-note no-print">{note}</p>}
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
