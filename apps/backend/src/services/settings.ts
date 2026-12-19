import { SETTINGS, settingDef, type SettingDef } from '@wfp/shared';
import type { Tx } from '../db/prisma';
import { badRequest } from '../utils/errors';

type Value = string | number | boolean;

/**
 * Reads every setting of a company: its own value, else the platform default, else the registry default.
 * Call inside withContext (row-level security limits company_settings to the current company).
 */
export async function getSettings(tx: Tx, tenantId: string): Promise<Record<string, Value>> {
  const [platform, own] = await Promise.all([
    tx.platformSetting.findMany(),
    tx.companySetting.findMany({ where: { tenantId } }),
  ]);
  const out: Record<string, Value> = {};
  for (const s of SETTINGS) out[s.key] = s.default;
  for (const p of platform) if (settingDef(p.key)) out[p.key] = p.value as Value;
  for (const o of own) if (settingDef(o.key)) out[o.key] = o.value as Value;
  return out;
}

export async function getSetting<T extends Value>(tx: Tx, tenantId: string, key: string): Promise<T> {
  return (await getSettings(tx, tenantId))[key] as T;
}

/** Sign-in rules: shortest password and the lock after wrong tries. The platform owner (no company) gets the registry defaults. */
export async function signInRules(tx: Tx, tenantId?: string | null) {
  const s = tenantId ? await getSettings(tx, tenantId) : {};
  const n = (key: string) => Number(s[key] ?? settingDef(key)!.default);
  return { minLength: n('passwordMinLength'), attempts: n('lockoutAttempts'), minutes: n('lockoutMinutes') };
}

/** Platform defaults and installation settings (registry default where the platform owner has not set one). */
export async function getPlatformSettings(tx: Tx): Promise<Record<string, Value>> {
  const rows = await tx.platformSetting.findMany();
  const out: Record<string, Value> = {};
  const mine = (scope?: string) => scope === 'platform' || scope === 'system';
  for (const s of SETTINGS.filter((x) => mine(x.scope))) out[s.key] = s.default;
  for (const r of rows) if (mine(settingDef(r.key)?.scope)) out[r.key] = r.value as Value;
  return out;
}

/** Checks values against the registry. Keys of another scope are refused (a Super Administrator cannot change currency). */
export function cleanSettings(input: Record<string, unknown> | undefined, scope: SettingDef['scope']): { key: string; value: Value }[] {
  const out: { key: string; value: Value }[] = [];
  for (const [key, raw] of Object.entries(input ?? {})) {
    const def = settingDef(key);
    if (!def) throw badRequest(`Unknown setting "${key}".`);
    if (def.scope !== scope && !(scope === 'platform' && def.scope === 'system')) throw badRequest(`"${def.label}" is set by the ${def.scope === 'platform' ? 'platform owner' : 'Super Administrator'}.`);
    let value: Value;
    if (def.type === 'number') {
      value = Number(raw);
      if (!Number.isFinite(value) || value < 0) throw badRequest(`"${def.label}" must be a number of 0 or more.`);
      if (value < (def.min ?? 0) || value > (def.max ?? Infinity)) throw badRequest(`"${def.label}" must be ${def.min ?? 0}${def.max === undefined ? ' or more' : ` to ${def.max}`}.`);
    } else if (def.type === 'boolean') {
      value = raw === true || raw === 'true';
    } else {
      value = String(raw ?? '').trim();
      if (!value && !def.optional) throw badRequest(`"${def.label}" cannot be empty.`);
      if (value.length > 200) throw badRequest(`"${def.label}" is too long (200 characters at most).`);
      if (def.options && !def.options.some((o) => o.value === value)) throw badRequest(`"${def.label}" must be one of: ${def.options.map((o) => o.label).join(', ')}.`);
    }
    if (key === 'brandColor' && value && !/^#[0-9a-fA-F]{6}$/.test(String(value))) throw badRequest('Brand colour: like #10a37f, or leave it empty.');
    if (key.startsWith('employeePrefix')) {
      value = String(value).toUpperCase();
      if (!/^[A-Z0-9]{0,6}$/.test(value)) throw badRequest(`"${def.label}": up to 6 letters or digits.`);
    }
    if (key === 'employeeNumberDigits' && !Number.isInteger(value)) throw badRequest(`"${def.label}" must be a whole number.`);
    if (key === 'backupTime' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(String(value))) throw badRequest('Backup time: hours and minutes like 02:00.');
    if (key === 'fiscalYearStartMonth' && !(Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 12))
      throw badRequest('The financial year must start in a month from 1 to 12.');
    out.push({ key, value });
  }
  return out;
}

export async function saveCompanySettings(tx: Tx, tenantId: string, entries: { key: string; value: Value }[]) {
  for (const { key, value } of entries) {
    await tx.companySetting.upsert({ where: { tenantId_key: { tenantId, key } }, create: { tenantId, key, value }, update: { value } });
  }
}
