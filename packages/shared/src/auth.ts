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
