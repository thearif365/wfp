import { useWorkSite } from '@/lib/workSite';
import { Field } from './ui';

/**
 * The Site box of a form. Hidden when the site is the working site picked in the top bar (the entry
 * simply goes there); shown with "All sites", or when an entry belongs to another site.
 */
export function SiteField({ value, onChange, sites, disabled, label = 'Site', needed }: {
  value: string; onChange: (id: string) => void; sites: { id: string; name: string }[]; disabled?: boolean; label?: string; needed?: boolean;
}) {
  const [work] = useWorkSite();
  if (work && value === work && sites.some((b) => b.id === work)) return null;
  return (
    <Field label={label} needed={needed}>
      <select value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
        {sites.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
      </select>
    </Field>
  );
}
