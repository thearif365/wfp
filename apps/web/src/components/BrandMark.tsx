import { Icon } from './Icon';
import { useBrand } from '@/lib/brand';

/** The platform logo, or the hard hat when no logo is set (Platform settings → Branding). */
export function BrandMark({ size = 18 }: { size?: number }) {
  const b = useBrand();
  if (b.logo) return <img className="brand-mark brand-logo" src={b.logo} alt={b.name} />;
  return <span className="brand-mark"><Icon name="HardHat" size={size} /></span>;
}

/** "Support: phone · email · website", from Branding; nothing when none is set. */
export function SupportLine({ className = 'muted' }: { className?: string }) {
  const b = useBrand();
  const web = b.supportWebsite && (/^https?:\/\//i.test(b.supportWebsite) ? b.supportWebsite : `https://${b.supportWebsite}`);
  if (!b.supportPhone && !b.supportEmail && !b.supportWebsite) return null;
  return (
    <p className={`support-line ${className}`}>
      Support:{' '}
      {[
        b.supportPhone && <a key="p" href={`tel:${b.supportPhone.replace(/\s/g, '')}`}>{b.supportPhone}</a>,
        b.supportEmail && <a key="e" href={`mailto:${b.supportEmail}`}>{b.supportEmail}</a>,
        web && <a key="w" href={web} target="_blank" rel="noreferrer">{b.supportWebsite}</a>,
      ].filter(Boolean).flatMap((el, i) => (i ? [' · ', el] : [el]))}
    </p>
  );
}

/** The platform's footer line on printed pages (fixed to the bottom of each page); hidden on screen. */
export function PrintFooter() {
  const b = useBrand();
  return b.printFooter ? <div className="print-footer">{b.printFooter}</div> : null;
}
