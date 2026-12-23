/** Login rules (used by the API and by the screens). */

/** The shortest password ever allowed. A company can ask for more (setting passwordMinLength), never for less. */
export const PASSWORD_MIN = 8;
export const PASSWORD_MAX = 100;

/** User IDs: 3-30 letters, digits, dot, dash or underscore. Stored lower-case, unique across the platform. */
export const LOGIN_ID_PATTERN = /^[a-z0-9._-]{3,30}$/;

export const normalizeLoginId = (s: string) => s.trim().toLowerCase();

/** The length a company asks for, from its settings. */
export const passwordMin = (setting?: unknown) => Math.min(PASSWORD_MAX, Math.max(PASSWORD_MIN, Math.floor(Number(setting)) || PASSWORD_MIN));

/** Company setting phoneCode: choose (each person decides) | owners (Super Administrators must) | everyone. */
export const phoneCodeRequired = (role: string, rule: unknown) => role !== 'platform_owner' && (rule === 'everyone' || (rule === 'owners' && role === 'company_owner'));

/** Returns a plain-English problem, or null when the password is acceptable. `min` = the setting passwordMinLength. */
export function passwordProblem(pw: string, min: unknown = PASSWORD_MIN): string | null {
  const n = passwordMin(min);
  if (pw.length < n) return `Password must be at least ${n} characters.`;
  if (pw.length > PASSWORD_MAX) return `Password must be at most ${PASSWORD_MAX} characters.`;
  if (!pw.trim()) return 'Password cannot be only spaces.';
  return null;
}

/** PIN sign-in (company rule keeperSignIn = "pin"): a mobile number and a PIN of exactly this many digits. */
export const PIN_LENGTH = 6;

/**
 * A mobile number as stored and looked up: digits only, a Pakistani +92 / 0092 start written as 0 (+92 300 1234567 = 03001234567).
 * Returns null when it is not 10 to 15 digits.
 */
export function normalizeMobile(s: string): string | null {
  let d = s.replace(/[\s\-().]/g, '');
  if (d.startsWith('+')) d = d.slice(1);
  else if (d.startsWith('00')) d = d.slice(2);
  else if (!/^\d+$/.test(d)) return null;
  if (!/^\d+$/.test(d)) return null;
  if (d.startsWith('92') && d.length === 12) d = `0${d.slice(2)}`;
  return d.length >= 10 && d.length <= 15 ? d : null;
}

/** Returns a plain-English problem, or null when the PIN is acceptable: exactly 6 digits, not one digit repeated, not a run like 123456. */
export function pinProblem(pin: string): string | null {
  if (!new RegExp(`^\\d{${PIN_LENGTH}}$`).test(pin)) return `The PIN must be exactly ${PIN_LENGTH} digits.`;
  if (/^(\d)\1+$/.test(pin)) return 'Pick a PIN that is not the same digit again and again.';
  const steps = [...pin].slice(1).map((c, i) => Number(c) - Number(pin[i]));
  if (steps.every((s) => s === 1) || steps.every((s) => s === -1)) return 'Pick a PIN that is not a run like 123456.';
  return null;
}
