import { Link } from 'react-router-dom';
import { Icon } from '@/components/Icon';
import { useAuth } from '@/lib/auth';
import { buildNav } from '@/lib/nav';

/**
 * A calm welcome (ChatGPT-style), with shortcuts to everything the user can open.
 * The HR and management dashboards come in Phase 9.
 */
export function HomePage() {
  const { me } = useAuth();
  if (!me) return null;
  const { groups } = buildNav(me);
  const first = me.user.name.split(' ')[0];
  const intro = me.role === 'platform_owner' ? 'You run the platform. Where would you like to go?'
    : me.role === 'company_owner' ? `${me.company?.name}. Where would you like to go?`
    : me.sites.length ? `${me.company?.name} · ${me.sites.map((b) => b.name).join(', ')}`
    : 'You have no sites yet. Ask your administrator to give you access.';

  return (
    <div className="narrow hello">
      <h1>Hello, {first}</h1>
      <p className="subtitle">{intro}</p>
      <p className="muted small">Tip: press <kbd>Ctrl K</kbd> to search anything.</p>
      {groups.map((g) => (
        <div key={g.key}>
          <div className="gsearch-group" style={{ paddingLeft: 0, marginTop: 18 }}>{g.label}</div>
          <div className="quick" style={{ marginTop: 6 }}>
            {g.items.map((i) => (
              <Link key={i.to} to={i.to}>
                <Icon name={i.icon} />
                <span className="quick-text"><span>{i.label}</span>{i.note && <span className="muted small">Arrives in Phase {i.note.slice(1)}</span>}</span>
              </Link>
            ))}
          </div>
        </div>
      ))}
    </div>
  );
}
