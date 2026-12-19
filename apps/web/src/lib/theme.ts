import { DEFAULT_THEME_KEY, DEFAULT_THEMES, THEME_TOKEN_KEYS, type ThemeTokens } from '@wfp/shared';

export interface ThemeRow { key: string; name: string; tokens: ThemeTokens }

const STORAGE_KEY = 'wfp.theme';

/** Puts a theme's colours on :root as CSS variables (--bg, --surface, --text, ...). */
export function applyTheme(t: ThemeRow) {
  const root = document.documentElement;
  for (const k of THEME_TOKEN_KEYS) root.style.setProperty(`--${k}`, t.tokens[k]!);
  // Optional menu colour (Modern view): when the theme has none, styles.css makes one from the accent.
  const nav = t.tokens.nav;
  if (nav && /^#[0-9a-f]{6}$/i.test(nav)) { root.style.setProperty('--nav', nav); root.style.setProperty('--navText', textOn(nav) === '#ffffff' ? '#f3f5f2' : '#0d0d0d'); }
  else { root.style.removeProperty('--nav'); root.style.removeProperty('--navText'); }
  root.dataset.theme = t.key;
  // The browser's own parts (calendar button, scroll bars, open lists) follow a dark theme.
  root.style.colorScheme = textOn(t.tokens.surface) === '#ffffff' ? 'dark' : 'light';
  lastTheme = t;
  if (brandAccent && brandAccent.theme === t.key) {
    root.style.setProperty('--accent', brandAccent.color);
    root.style.setProperty('--accentText', textOn(brandAccent.color));
  }
}

let lastTheme: ThemeRow | null = null;
let brandAccent: { theme: string; color: string } | null = null;

/** Black or white, whichever reads better on the colour (#rrggbb). */
export const textOn = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255];
  return 0.299 * r + 0.587 * g + 0.114 * b > 160 ? '#0d0d0d' : '#ffffff';
};

/** The platform's brand colour replaces the accent of the default theme (Platform settings → Branding). */
export function setBrandAccent(a: { theme: string; color: string } | null) {
  brandAccent = a;
  if (lastTheme) applyTheme(lastTheme);
}

/**
 * Remembers the theme on this device so the page does not flash before sign-in.
 * From Phase 2 the user's choice is saved on their profile and applied on login.
 */
// window.localStorage (not the bare global): newer Node versions define their own `localStorage` that hides jsdom's in tests.
const store = (): Storage | undefined => { try { return window.localStorage ?? undefined; } catch { return undefined; } };
export const rememberTheme = (key: string) => store()?.setItem(STORAGE_KEY, key);
export const rememberedTheme = () => store()?.getItem(STORAGE_KEY) ?? DEFAULT_THEME_KEY;

// Apply the remembered theme immediately (from the built-in copy) before the API answers.
export function applyRememberedTheme() {
  const t = DEFAULT_THEMES.find((x) => x.key === rememberedTheme()) ?? DEFAULT_THEMES[0];
  applyTheme(t);
}
