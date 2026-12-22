import { can, type SiteComparison } from '@wfp/shared';
import { Link } from 'react-router-dom';
import { ComparisonTable, monthsBack } from '@/components/ComparisonTable';
import { ErrorText } from '@/components/ui';
import { useAuth } from '@/lib/auth';
import { useFormat } from '@/lib/format';
import { useReport } from '@/lib/reports';

import { HrDashboard } from './HrDashboard';

/**
 * Home for Management: read only. Today at the sites (as HR sees it, without what waits for a decision), then what finalized payroll
 * cost at each site over the last six months (Reports → Site Comparison).
 */
export function ManagementDashboard() {
  const { me } = useAuth();
  return <>
    <HrDashboard readOnly />
    {me && can(me, 'payroll') && <LastMonths />}
  </>;
}

function LastMonths() {
  const fmt = useFormat();
  const today = fmt.today(), from = monthsBack(today, 5);
  const q = useReport<SiteComparison>('site-comparison', { from: from.slice(0, 7), to: today.slice(0, 7) });
  return (
    <section className="hr-board" aria-label="Payroll by site">
      <div className="panel">
        <h2>Payroll by site, last six months</h2>
        {q.error ? <p><ErrorText error={q.error} /></p> : !q.data ? <p className="muted">Loading…</p> : !q.data.rows.length ? <p className="muted">No finalized payroll in these months yet.</p> : (
          <div className="table-wrap table-scroll"><ComparisonTable data={q.data} figure="cost" /></div>
        )}
        <p className="muted small">From finalized payroll, by the month each pay period ends. <Link to={`/reports/site-comparison?from=${from}&to=${today}`}>Site Comparison</Link> has the details, by project, Print and Excel.</p>
      </div>
    </section>
  );
}
