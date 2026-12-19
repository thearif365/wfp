import fs from 'node:fs';
import path from 'node:path';
import type { Prisma } from '@prisma/client';
import { DEFAULT_THEME_KEY, settingDef } from '@wfp/shared';
import type { Tx } from '../db/prisma';
import type { AuthCtx } from '../middleware/auth';
import { badRequest } from '../utils/errors';
import { audit } from './audit';
import { imageProblem } from './image-check';

/**
 * Platform branding: product name, tagline, colour, support contact, footer on printouts (settings registry,
 * section "Branding") and the logo. The logo is a small picture kept as a data URL in platform_settings under
 * "brandLogo", outside the registry, so company settings reads do not carry it around.
 */
export const BRAND_KEYS = ['brandName', 'brandTagline', 'brandColor', 'supportPhone', 'supportEmail', 'supportWebsite', 'printFooter'] as const;
export const LOGO_KEY = 'brandLogo';
export const LOGO_MAX_BYTES = 300 * 1024;

export interface Brand {
  name: string; tagline: string; color: string; defaultTheme: string; supportPhone: string; supportEmail: string; supportWebsite: string; printFooter: string; logo: string | null;
}

type Reader = Pick<Tx, 'platformSetting'>;

/** Public: the sign-in page shows it before anyone signs in. */
export async function readBrand(db: Reader): Promise<Brand> {
  const rows = await db.platformSetting.findMany({ where: { key: { in: [...BRAND_KEYS, LOGO_KEY, 'defaultTheme'] } } });
  const v = (key: string) => {
    const row = rows.find((r) => r.key === key);
    return String(row ? row.value ?? '' : settingDef(key)?.default ?? '');
  };
  const logo = rows.find((r) => r.key === LOGO_KEY)?.value;
  return {
    name: v('brandName') || String(settingDef('brandName')?.default ?? ''), tagline: v('brandTagline'), color: v('brandColor'), defaultTheme: v('defaultTheme') || DEFAULT_THEME_KEY,
    supportPhone: v('supportPhone'), supportEmail: v('supportEmail'), supportWebsite: v('supportWebsite'), printFooter: v('printFooter'),
    logo: typeof logo === 'string' && logo ? logo : null,
  };
}

/** Only PNG, JPEG or WebP pictures (no SVG: it can carry scripts), at most 300 KB. */
export function checkLogo(dataUrl: string) {
  const problem = imageProblem(dataUrl, LOGO_MAX_BYTES);
  if (problem === 'type') throw badRequest('The logo must be a PNG, JPG or WebP picture.');
  if (problem === 'size') throw badRequest('The logo is too big. Pick a picture under 300 KB.');
  return dataUrl;
}

/**
 * The logo new installs start with: apps/backend/assets/brand-logo.(png|jpg|jpeg|webp), if there is one.
 * Same path from src/services and dist/services. Returns a checked data URL, or null.
 */
export function defaultLogo(dir = path.resolve(__dirname, '..', '..', 'assets')): string | null {
  const types: Record<string, string> = { png: 'png', jpg: 'jpeg', jpeg: 'jpeg', webp: 'webp' };
  for (const [ext, type] of Object.entries(types)) {
    const file = path.join(dir, `brand-logo.${ext}`);
    if (fs.existsSync(file)) return checkLogo(`data:image/${type};base64,${fs.readFileSync(file).toString('base64')}`);
  }
  return null;
}

/** Sets (or with null removes) the logo. A removed logo is kept as "none" (empty), so updates never bring the default back. */
export async function saveLogo(tx: Tx, ctx: AuthCtx, logo: string | null) {
  const before = (await tx.platformSetting.findUnique({ where: { key: LOGO_KEY } }))?.value ? 'set' : 'none';
  const value = (logo ? checkLogo(logo) : '') as Prisma.InputJsonValue;
  await tx.platformSetting.upsert({ where: { key: LOGO_KEY }, create: { key: LOGO_KEY, value }, update: { value } });
  await audit(tx, ctx, { action: 'update', entity: 'brand_logo', before: { logo: before }, after: { logo: logo ? 'set' : 'none' } });
  return readBrand(tx);
}
