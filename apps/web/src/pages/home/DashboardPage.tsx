import { Navigate } from 'react-router-dom';
import { useAuth } from '@/lib/auth';
import { dashboardOf } from '@/lib/nav';
import { HrDashboard } from './HrDashboard';
import { ManagementDashboard } from './ManagementDashboard';

/**
 * The dashboard on its own page (business rule dashboardPlace = page): HR's or management's, as on Home otherwise.
 * Where the company keeps dashboards on Home, or for someone without one, it goes to Home.
 */
export function DashboardPage() {
  const { me } = useAuth();
  if (!me) return null;
  const kind = dashboardOf(me);
  if (!kind || me.settings.dashboardPlace !== 'page') return <Navigate to="/" replace />;
  return (
    <div className="home">
      <header className="home-head"><h1>Dashboard</h1><p className="subtitle">{me.company?.name}</p></header>
      {kind === 'hr' ? <HrDashboard /> : <ManagementDashboard />}
    </div>
  );
}
