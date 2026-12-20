import { useQuery } from '@tanstack/react-query';
import { can, hasRight, SITE_PERSON_LABELS, SITE_PERSON_ROLES, type SitePersonRole } from '@wfp/shared';
import { Link } from 'react-router-dom';
import { Icon } from '@/components/Icon';
import { ErrorText } from '@/components/ui';
import { get } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { PENDING, type PendingPage } from '@/lib/attendance';
import { TRANSFERS, type TransferPage } from '@/lib/employees';
import { toDecide, useRules } from '@/lib/rules';
import { buildNav, splitByReady } from '@/lib/nav';

interface Project { id: string; name: string }
interface Person { id: string; role: SitePersonRole; name: string; toDate: string | null; needsRights: boolean }
export interface BoardSite { id: string; code: string; name: string; kind: 'head_office' | 'site'; projectId: string | null; address: string | null; isActive: boolean; people: Person[] }

/** What a site still needs before its timekeeper can send attendance; null = nothing. The Head Office needs no timekeeper. */
export function siteNeeds(s: Pick<BoardSite, 'kind' | 'people'>): string | null {
  const keepers = s.people.filter((p) => p.role === 'timekeeper' && !p.toDate);
  if (keepers.some((p) => p.needsRights)) return 'Timekeeper needs rights';
  return s.kind === 'site' && !keepers.length ? 'No timekeeper yet' : null;
}

/**
 * Home: a signboard for every site the person works with (who runs it, what it still needs), then the pages they can open.
 * Pages of later phases are folded away. The HR and management dashboards come in Phase 9.
 */
export function HomePage() {
  const { me } = useAuth();
  if (!me) return null;
  const { ready, later } = splitByReady(buildNav(me).groups);
  const maySee = me.role !== 'platform_owner' && can(me, 'projects');

  return (
    <div className="home">
      <header className="home-head">
        <h1>Hello, {me.user.name.split(' ')[0]}</h1>
        <p className="subtitle">{me.role === 'platform_owner' ? 'You run the platform.' : me.role === 'user' && !me.sites.length ? 'You have no sites yet. Ask your administrator to give you access.' : me.company?.name}</p>
      </header>

      {me.role !== 'platform_owner' && hasRight(me, 'transfer.approve') && <WaitingTransfers />}
      {me.role !== 'platform_owner' && hasRight(me, 'rules.approve') && <WaitingRules />}
      {me.role !== 'platform_owner' && hasRight(me, 'attendance.approve') && <MissingSheets />}
      {maySee && <SiteBoards />}
      {me.role === 'user' && !maySee && me.sites.length > 0 && (
        <section>
          <h2>{me.sites.length === 1 ? 'Your site' : 'Your sites'}</h2>
          <div className="boards">
            {me.sites.map((s) => <div key={s.id} className="board"><div className="board-band"><span>{s.code}</span></div><div className="board-body"><strong className="board-name">{s.name}</strong></div></div>)}
          </div>
        </section>
      )}

      {ready.map((g) => (
        <section key={g.key}>
          <h2>{g.label}</h2>
          <div className="quick">
            {g.items.map((i) => <Link key={i.to} to={i.to}><Icon name={i.icon} /><span>{i.label}</span></Link>)}
          </div>
        </section>
      ))}

      {later.length > 0 && (
        <details className="later-pages">
          <summary>Still being built</summary>
          <ul>{later.flatMap((g) => g.items).map((i) => <li key={i.to}><Icon name={i.icon} size={16} /><span>{i.label}</span><span className="muted small">Phase {i.note!.slice(1)}</span></li>)}</ul>
        </details>
      )}
    </div>
  );
}

/** Transfers this person can say yes or no to. Nothing shows when none wait. */
function WaitingTransfers() {
  const data = useQuery({ queryKey: ['employees', 'transfers', 'waiting'], queryFn: () => get<TransferPage>(`${TRANSFERS}?status=pending&pageSize=500`) });
  const n = data.data?.rows.filter((t) => t.mayDecide && !t.needsOther).length ?? 0;
  if (!n) return null;
  return <Link to="/employees/transfers?status=pending" className="alert warn home-note"><Icon name="ArrowRightLeft" size={16} /><span>{n === 1 ? '1 site transfer waits' : `${n} site transfers wait`} for your approval</span><Icon name="ChevronRight" size={16} /></Link>;
}

/** Days whose attendance did not come in time, at the sites this person looks after. */
function MissingSheets() {
  const n = useQuery({ queryKey: ['attendance', 'pending', 'home'], queryFn: () => get<PendingPage>(`${PENDING}?due=overdue&pageSize=1`) }).data?.total ?? 0;
  if (!n) return null;
  return <Link to="/attendance/pending?due=overdue" className="alert warn home-note"><Icon name="Clock" size={16} /><span>{n === 1 ? '1 attendance sheet is' : `${n} attendance sheets are`} overdue</span><Icon name="ChevronRight" size={16} /></Link>;
}

/** Rule changes this person can say yes or no to. */
function WaitingRules() {
  const n = toDecide(useRules().data).length;
  if (!n) return null;
  return <Link to="/rules" className="alert warn home-note"><Icon name="Scale" size={16} /><span>{n === 1 ? '1 rule change waits' : `${n} rule changes wait`} for your approval</span><Icon name="ChevronRight" size={16} /></Link>;
}

const rank = (x: { s: BoardSite; needs: string | null }) => (x.needs ? 0 : x.s.kind === 'site' ? 1 : 2);

function SiteBoards() {
  const projects = useQuery({ queryKey: ['projects'], queryFn: () => get<Project[]>('/api/v1/projects') });
  const sites = useQuery({ queryKey: ['sites', ''], queryFn: () => get<BoardSite[]>('/api/v1/sites?q=') });
  if (projects.error || sites.error) return <ErrorText error={projects.error ?? sites.error} />;
  if (!projects.data || !sites.data) return <p className="muted">Loading…</p>;
  // Sites that need something come first, the Head Office last.
  const list = sites.data.filter((s) => s.isActive).map((s) => ({ s, needs: siteNeeds(s) })).sort((a, b) => rank(a) - rank(b));
  const waiting = list.filter((x) => x.needs).length;
  return (
    <section>
      <div className="home-row">
        <h2>Sites</h2>
        {waiting > 0 && <span className="signal-note"><Icon name="CircleAlert" size={16} />{waiting === 1 ? '1 site needs' : `${waiting} sites need`} attention</span>}
      </div>
      <div className="boards">
        {list.map(({ s, needs }) => (
          <Link key={s.id} to={`/projects?site=${s.id}`} className={`board${s.kind === 'head_office' ? ' office' : ''}`}>
            <div className="board-band"><span>{s.kind === 'head_office' ? 'Office' : projects.data.find((p) => p.id === s.projectId)?.name ?? 'Project'}</span><span className="board-code">{s.code}</span></div>
            <div className="board-body">
              <strong className="board-name">{s.name}</strong>
              {s.address && <span className="board-place"><Icon name="MapPin" size={14} />{s.address}</span>}
              {s.kind === 'site' && (
                <dl>
                  {SITE_PERSON_ROLES.map((role) => {
                    const names = s.people.filter((p) => p.role === role && !p.toDate).map((p) => p.name);
                    return <div key={role}><dt>{SITE_PERSON_LABELS[role]}</dt><dd className={names.length ? undefined : 'muted'}>{names.join(', ') || 'Not named'}</dd></div>;
                  })}
                </dl>
              )}
            </div>
            {needs && <div className="board-needs"><Icon name="CircleAlert" size={16} />{needs}</div>}
          </Link>
        ))}
      </div>
    </section>
  );
}
