import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { can, hasRight, SITE_PERSON_LABELS, SITE_PERSON_ROLES, type GettingReady, type SitePersonRole } from '@wfp/shared';
import { Link } from 'react-router-dom';
import { Icon } from '@/components/Icon';
import { ErrorText } from '@/components/ui';
import { get, put } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { PENDING, type PendingPage } from '@/lib/attendance';
import { TRANSFERS, type TransferPage } from '@/lib/employees';
import { toDecide, useRules } from '@/lib/rules';
import { buildNav, dashboardOf, navIn, splitByReady } from '@/lib/nav';
import { Speaks, useLanguage } from '@/lib/language';
import { HOME_WORDS, type HomeWords } from '@/lib/words';
import { HrDashboard } from './home/HrDashboard';
import { ManagementDashboard } from './home/ManagementDashboard';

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
 * Pages of later phases are folded away. HR sees its dashboard (pages/home/HrDashboard.tsx) in place of the site boards.
 */
export function HomePage() {
  const { me } = useAuth();
  const [lang] = useLanguage(), w = HOME_WORDS[lang];
  if (!me) return null;
  const { ready, later } = splitByReady(navIn(lang, buildNav(me)).groups);
  const maySee = me.role !== 'platform_owner' && can(me, 'projects');
  // HR (Reports "View" and approves attendance) gets the dashboard in place of the site boards; it has a row per site.
  // Management (Reports "View", no attendance approval): the same day read only, and payroll by site over the last months.
  // With the business rule dashboardPlace = page they are on their own Dashboard page instead, and Home keeps the site boards.
  const onHome = me.settings.dashboardPlace !== 'page';
  const hr = onHome && dashboardOf(me) === 'hr';
  const boss = onHome && dashboardOf(me) === 'boss';

  return (
    <Speaks lang={me.role === 'platform_owner' ? 'en' : lang} className="home">
      <header className="home-head">
        <h1>{w.hello(me.user.name.split(' ')[0]!)}</h1>
        <p className="subtitle">{me.role === 'platform_owner' ? 'You run the platform.' : me.role === 'user' && !me.sites.length ? w.noSites : me.company?.name}</p>
      </header>

      {me.role === 'company_owner' && <Speaks lang="en"><GettingReadyList /></Speaks>}
      {me.role !== 'platform_owner' && hasRight(me, 'transfer.approve') && <WaitingTransfers w={w} />}
      {me.role !== 'platform_owner' && hasRight(me, 'rules.approve') && <WaitingRules w={w} />}
      {me.role !== 'platform_owner' && hasRight(me, 'attendance.approve') && <MissingSheets w={w} />}
      {hr && <Speaks lang="en"><HrDashboard /></Speaks>}
      {boss && <Speaks lang="en"><ManagementDashboard /></Speaks>}
      {maySee && !boss && <SiteBoards onlyNeeds={hr} />}
      {me.role === 'user' && !maySee && me.sites.length > 0 && (
        <section>
          <h2>{me.sites.length === 1 ? w.yourSite : w.yourSites}</h2>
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
          <summary>{w.later}</summary>
          <ul>{later.flatMap((g) => g.items).map((i) => <li key={i.to}><Icon name={i.icon} size={16} /><span>{i.label}</span><span className="muted small">{w.phase(i.note!.slice(1))}</span></li>)}</ul>
        </details>
      )}
    </Speaks>
  );
}

/** Transfers this person can say yes or no to. Nothing shows when none wait. */
function WaitingTransfers({ w }: { w: HomeWords }) {
  const data = useQuery({ queryKey: ['employees', 'transfers', 'waiting'], queryFn: () => get<TransferPage>(`${TRANSFERS}?status=pending&pageSize=500`) });
  const n = data.data?.rows.filter((t) => t.mayDecide && !t.needsOther).length ?? 0;
  if (!n) return null;
  return <Link to="/employees/transfers?status=pending" className="alert warn home-note"><Icon name="ArrowRightLeft" size={16} /><span>{w.transfers(n)}</span><Icon name="ChevronRight" size={16} className="flip-rtl" /></Link>;
}

/** Days whose attendance did not come in time, at the sites this person looks after. */
function MissingSheets({ w }: { w: HomeWords }) {
  const n = useQuery({ queryKey: ['attendance', 'pending', 'home'], queryFn: () => get<PendingPage>(`${PENDING}?due=overdue&pageSize=1`) }).data?.total ?? 0;
  if (!n) return null;
  return <Link to="/attendance/pending?due=overdue" className="alert warn home-note"><Icon name="Clock" size={16} /><span>{w.overdue(n)}</span><Icon name="ChevronRight" size={16} className="flip-rtl" /></Link>;
}

/** Rule changes this person can say yes or no to. */
/**
 * What a new company still needs before go-live (Super Administrator). Each line ticks itself from the records;
 * Hide switches the company setting showGettingReady off (it can be switched on again on the Company page).
 */
export function GettingReadyList() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['getting-ready'], queryFn: () => get<GettingReady>('/api/v1/getting-ready') });
  const hide = useMutation({
    mutationFn: () => put<GettingReady>('/api/v1/getting-ready', { show: false }),
    onSuccess: (d) => { qc.setQueryData(['getting-ready'], d); void qc.invalidateQueries({ queryKey: ['company'] }); },
  });
  if (q.error) return <ErrorText error={q.error} />;
  if (!q.data?.show) return null;
  const done = q.data.items.filter((i) => i.done).length, all = q.data.items.length;
  return (
    <section className="panel getting-ready" aria-labelledby="gr-title">
      <div className="section-row gr-head">
        <h2 id="gr-title" className="m0">{done === all ? 'Ready to go' : 'Getting ready'}</h2>
        <span className="muted small"><progress value={done} max={all} aria-label={`${done} of ${all} done`} /> {done} of {all} done</span>
      </div>
      <p className="muted">{done === all
        ? 'Everything is in place. Hide this list when you no longer need it.'
        : 'What the company still needs before people start using it. Each line ticks itself once it is done.'}</p>
      <ol>
        {q.data.items.map((i) => (
          <li key={i.key} className={i.done ? 'done' : undefined}>
            <Icon name={i.done ? 'CircleCheck' : 'Circle'} size={18} />
            <span className="gr-text"><Link to={i.to} className="gr-label">{i.label}</Link><span className="muted small">{i.help}</span></span>
          </li>
        ))}
      </ol>
      <div className="actions">
        <button type="button" className="btn" onClick={() => hide.mutate()} disabled={hide.isPending}>Hide this list</button>
        <Link className="btn ghost" to="/help?guide=golive">Go-live checklist</Link>
        {hide.error && <ErrorText error={hide.error} />}
      </div>
    </section>
  );
}

function WaitingRules({ w }: { w: HomeWords }) {
  const n = toDecide(useRules().data).length;
  if (!n) return null;
  return <Link to="/rules" className="alert warn home-note"><Icon name="Scale" size={16} /><span>{w.rules(n)}</span><Icon name="ChevronRight" size={16} className="flip-rtl" /></Link>;
}

const rank = (x: { s: BoardSite; needs: string | null }) => (x.needs ? 0 : x.s.kind === 'site' ? 1 : 2);

/** The site boards; with onlyNeeds (HR, who has the dashboard) only the sites that still need setting up, nothing when none do. */
function SiteBoards({ onlyNeeds = false }: { onlyNeeds?: boolean }) {
  const projects = useQuery({ queryKey: ['projects'], queryFn: () => get<Project[]>('/api/v1/projects') });
  const sites = useQuery({ queryKey: ['sites', ''], queryFn: () => get<BoardSite[]>('/api/v1/sites?q=') });
  if (projects.error || sites.error) return <ErrorText error={projects.error ?? sites.error} />;
  if (!projects.data || !sites.data) return onlyNeeds ? null : <p className="muted">Loading…</p>;
  // Sites that need something come first, the Head Office last.
  const list = sites.data.filter((s) => s.isActive).map((s) => ({ s, needs: siteNeeds(s) })).filter((x) => !onlyNeeds || x.needs).sort((a, b) => rank(a) - rank(b));
  if (onlyNeeds && !list.length) return null;
  const waiting = list.filter((x) => x.needs).length;
  return (
    <section>
      <div className="home-row">
        <h2>{onlyNeeds ? 'Sites to set up' : 'Sites'}</h2>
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
