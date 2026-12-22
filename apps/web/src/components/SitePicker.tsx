import { useAuth } from '@/lib/auth';
import { useWorkSite } from '@/lib/workSite';
import { SHELL_WORDS, type ShellWords } from '@/lib/words';
import { Icon } from './Icon';

/** Top bar, next to the search box: the site every form and list starts on. Hidden with only one site. */
export function SitePicker({ w = SHELL_WORDS.en }: { w?: ShellWords }) {
  const { me } = useAuth();
  const [work, setWork] = useWorkSite();
  const sites = me?.sites ?? [];
  if (sites.length < 2) return null;
  return (
    <label className="site-picker" title={w.workingSiteTip}>
      <Icon name="MapPin" size={16} />
      <select value={work} onChange={(e) => setWork(e.target.value)} aria-label={w.workingSite}>
        <option value="">{w.allSites}</option>
        {sites.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>
    </label>
  );
}
