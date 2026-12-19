import { useAuth } from '@/lib/auth';
import { useWorkSite } from '@/lib/workSite';
import { Icon } from './Icon';

/** Top bar, next to the search box: the site every form and list starts on. Hidden with only one site. */
export function SitePicker() {
  const { me } = useAuth();
  const [work, setWork] = useWorkSite();
  const sites = me?.sites ?? [];
  if (sites.length < 2) return null;
  return (
    <label className="site-picker" title="Forms and lists start on this site">
      <Icon name="MapPin" size={16} />
      <select value={work} onChange={(e) => setWork(e.target.value)} aria-label="Working site">
        <option value="">All sites</option>
        {sites.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>
    </label>
  );
}
