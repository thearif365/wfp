import { useQuery } from '@tanstack/react-query';
import { can, monthStart, reportDef, toCsv, type ReportKey } from '@wfp/shared';
import { useSearchParams } from 'react-router-dom';
import { useFormat } from './format';
import { get } from './api';
import { useAuth } from './auth';
import { useUrlSite } from './workSite';

/**
 * Report filters live in the address (?from, to, date, plus extras) so a report can be bookmarked or linked;
 * the site follows the working site at the top (or ?site, or all sites with reports.view).
 */
export function useReportFilters() {
  const fmt = useFormat();
  const { me } = useAuth();
  const [params, setParams] = useSearchParams();
  const today = fmt.today();
  const sites = me?.sites.filter((b) => can(me, 'reports', 'view', b.id)) ?? [];
  const { siteId, fixed } = useUrlSite(sites, 'all');
  const set = (patch: Record<string, string | null>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v ? p.set(k, v) : p.delete(k));
    setParams(p, { replace: true });
  };
  return {
    from: params.get('from') ?? monthStart(today), to: params.get('to') ?? today, date: params.get('date') ?? today,
    siteId, siteFixed: fixed, sites, param: (k: string) => params.get(k), set,
    siteName: sites.find((b) => b.id === siteId)?.name ?? 'All sites',
  };
}

/** Runs a report: GET /api/v1/reports/<key>?<query>. */
export function useReport<T>(key: string, query: Record<string, string | undefined | null>, enabled = true) {
  const qs = new URLSearchParams(Object.entries(query).filter(([, v]) => v !== undefined && v !== null && v !== '') as [string, string][]);
  return useQuery({ queryKey: ['report', key, qs.toString()], queryFn: () => get<T>(`/api/v1/reports/${key}?${qs}`), enabled });
}

/** Saves rows as a CSV file (cells escaped against spreadsheet formulas). A byte-order mark lets Excel read Urdu names. */
export function downloadCsv(name: string, rows: unknown[][]) {
  const blob = new Blob(['﻿', toCsv(rows)], { type: 'text/csv;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${name}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const reportTitle = (key: ReportKey) => reportDef(key)?.label ?? key;
/** Money for CSV: plain number with 2 decimals (no thousands separators). */
export const csvMoney = (n: number) => (Math.round(n * 100) / 100).toFixed(2);
