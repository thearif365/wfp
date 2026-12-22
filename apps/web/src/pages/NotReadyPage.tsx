import { MODULES, type ModulePage } from '@wfp/shared';
import { Link, useLocation } from 'react-router-dom';
import { Icon } from '@/components/Icon';

/** Placeholder for modules that later phases build. */
export function NotReadyPage() {
  const path = useLocation().pathname;
  const m = MODULES.find((x) => x.pages.some((p) => path === p.path || path.startsWith(`${p.path}/`)));
  const page = m?.pages.find((p) => path === p.path || path.startsWith(`${p.path}/`)) as ModulePage | undefined;
  return (
    <div className="hello not-ready">
      {m && <span className="gsearch-icon" style={{ width: 52, height: 52, marginBottom: 16 }}><Icon name={page?.icon ?? m.icon} size={22} /></span>}
      <h1>{page?.label ?? 'Page not found'}</h1>
      <p className="subtitle">{m ? `This screen arrives in Phase ${page?.phase ?? m.phase}.` : 'This page does not exist.'}</p>
      <p><Link to="/" className="btn" style={{ marginTop: 12 }}>Back to Home</Link></p>
    </div>
  );
}
