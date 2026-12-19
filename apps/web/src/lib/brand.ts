import { useQuery } from '@tanstack/react-query';
import { DEFAULT_THEME_KEY, settingDef } from '@wfp/shared';
import { useEffect } from 'react';
import { get } from './api';
import { setBrandAccent } from './theme';

/** Platform branding, set by the platform owner (Platform settings → Branding). Public: read before sign-in. */
export interface Brand {
  name: string; tagline: string; color: string; defaultTheme: string;
  supportPhone: string; supportEmail: string; supportWebsite: string; printFooter: string; logo: string | null; groupLogo: string | null;
}

const FALLBACK: Brand = {
  name: (import.meta.env.VITE_PRODUCT_NAME as string | undefined) ?? String(settingDef('brandName')?.default ?? ''), tagline: '', color: '', defaultTheme: DEFAULT_THEME_KEY,
  supportPhone: '', supportEmail: '', supportWebsite: '', printFooter: '', logo: null, groupLogo: null,
};
let current: Brand = FALLBACK;

/** The product name. Never hard-code it in UI text; the platform owner can change it. */
export const productName = () => current.name;
/** The brand as last loaded (for code outside React, e.g. the PDF maker). */
export const currentBrand = () => current;

export const BRAND_QUERY = ['brand'];

/** Branding, loaded once and kept; refreshed when the platform owner saves it. */
export function useBrand(): Brand {
  const q = useQuery({ queryKey: BRAND_QUERY, queryFn: () => get<Brand>('/api/v1/brand'), staleTime: 10 * 60_000 });
  if (q.data) current = q.data;
  return q.data ?? current;
}

/** Puts the brand on the page: tab title, tab icon (the logo) and the brand colour in the default theme. */
export function BrandEffects() {
  const b = useBrand();
  useEffect(() => {
    if (!document.title || document.title === FALLBACK.name || document.title === 'Workforce & Payroll') document.title = b.name;
    if (b.logo) {
      let icon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
      if (!icon) { icon = document.createElement('link'); icon.rel = 'icon'; document.head.appendChild(icon); }
      icon.href = b.logo;
    }
    setBrandAccent(b.color ? { theme: b.defaultTheme, color: b.color } : null);
  }, [b]);
  return null;
}
