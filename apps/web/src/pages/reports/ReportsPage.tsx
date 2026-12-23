import { can, REPORTS, type ReportDef } from '@wfp/shared';
import { useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Icon } from '@/components/Icon';
import { ListHeader } from '@/components/ui';
import { useAuth } from '@/lib/auth';

const AREAS: ReportDef['area'][] = ['Attendance', 'Payroll', 'Management'];

/** The reports a person may open: their own pages need Reports "View" (and Payroll "View" for payroll sums), registers their module's. */
export function reportsFor(me: Parameters<typeof can>[0]): ReportDef[] {
  const payrollSums = ['overtime-pay', 'deductions', 'advance-recoveries', 'monthly-expenses', 'site-comparison', 'project-labor'];
  return REPORTS.filter((r) => can(me, r.module) && (!payrollSums.includes(r.key) || can(me, 'payroll')));
}

/**
 * Reports: every report in one place, by area. Reports with their own page share the filters (dates, project, site, labor or staff,
 * one person) and Print, PDF, Excel and Email; registers kept with their work are marked and open there.
 */
export function ReportsPage() {
  const { me } = useAuth();
  const { search } = useLocation();
  const [typed, setTyped] = useState('');
  if (!me) return null;
  // The dates and site chosen on one report go with you to the next.
  const keep = new URLSearchParams([...new URLSearchParams(search)].filter(([k]) => ['from', 'to', 'site'].includes(k))).toString();
  const words = typed.trim().toLowerCase();
  const list = reportsFor(me).filter((r) => !words || `${r.label} ${r.about} ${r.keywords}`.toLowerCase().includes(words));
  const href = (r: ReportDef) => (r.page || !keep ? r.path : `${r.path}${r.path.includes('?') ? '&' : '?'}${keep}`);
  return (
    <div className="reports-home">
      <ListHeader title="Reports" subtitle="Every report in one place. Each one prints and goes to PDF and Excel." search={typed} onSearch={setTyped} />
      {AREAS.map((area) => {
        const mine = list.filter((r) => r.area === area);
        if (!mine.length) return null;
        return (
          <section key={area} aria-label={area}>
            <h2>{area}</h2>
            <div className="report-cards">
              {mine.map((r) => (
                <Link key={r.key} to={href(r)} className="report-card">
                  <Icon name={r.icon} />
                  <span className="report-card-text"><strong>{r.label}</strong><span className="muted small">{r.about}</span></span>
                  {r.page && <span className="report-card-where muted small">On its own page</span>}
                </Link>
              ))}
            </div>
          </section>
        );
      })}
      {!list.length && <p className="muted">No report matches.</p>}
    </div>
  );
}
