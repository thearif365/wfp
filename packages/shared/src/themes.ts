/**
 * Starter themes, copied into the `themes` table by the seed. After that themes are data:
 * the platform owner can add or change them, and each user picks one (saved on their profile).
 * Every theme sets the same CSS variables, which the web app applies to :root.
 */
export interface ThemeTokens {
  bg: string;        // page background
  surface: string;   // sidebar, inputs, table header
  text: string;      // main text
  muted: string;     // secondary text
  border: string;
  accent: string;    // buttons, links, focus ring
  accentText: string;
  danger: string;
  nav?: string;      // menu colour in the Modern view; empty = a deep shade of the accent
}

export const THEME_TOKEN_KEYS: (keyof ThemeTokens)[] = ['bg', 'surface', 'text', 'muted', 'border', 'accent', 'accentText', 'danger'];
/** Colours a theme may leave out. */
export const THEME_OPTIONAL_TOKEN_KEYS: (keyof ThemeTokens)[] = ['nav'];

/** The first theme is the default for new installs. Each one is made for a place or a job on site; keep the list short. */
export const DEFAULT_THEMES: { key: string; name: string; tokens: ThemeTokens }[] = [
  // The standard look: deep indigo ink on concrete grey.
  { key: 'site-office', name: 'Site Office', tokens: { bg: '#ffffff', surface: '#f1f2f5', text: '#17162b', muted: '#5b5d70', border: '#dcdee6', accent: '#2f2a7a', accentText: '#ffffff', danger: '#c4281c', nav: '#1b1847' } },
  // Structural steel: cool blue-grey.
  { key: 'steel', name: 'Steel', tokens: { bg: '#ffffff', surface: '#eff3f6', text: '#13212c', muted: '#536472', border: '#d8e0e6', accent: '#1f5f8b', accentText: '#ffffff', danger: '#c4281c', nav: '#14293a' } },
  // Hi-vis vest on dark asphalt.
  { key: 'safety-orange', name: 'Safety Orange', tokens: { bg: '#ffffff', surface: '#f3f3f1', text: '#1c1e20', muted: '#5f6265', border: '#dddedb', accent: '#c2410c', accentText: '#ffffff', danger: '#a81616', nav: '#212528' } },
  // The green helmet.
  { key: 'safety-green', name: 'Safety Green', tokens: { bg: '#ffffff', surface: '#f0f4f2', text: '#13231c', muted: '#54665d', border: '#d7e1dc', accent: '#15704a', accentText: '#ffffff', danger: '#c4281c', nav: '#10291f' } },
  // Fired brick and mortar.
  { key: 'brick', name: 'Brick', tokens: { bg: '#fdfcfb', surface: '#f3efec', text: '#291a16', muted: '#6d5a54', border: '#e3dad5', accent: '#9c3f2b', accentText: '#ffffff', danger: '#a81616', nav: '#38201a' } },
  // Ink on the pages of an attendance register.
  { key: 'register', name: 'Register', tokens: { bg: '#fdfbf4', surface: '#f3eedf', text: '#22252f', muted: '#65614f', border: '#e0d9c3', accent: '#274690', accentText: '#ffffff', danger: '#a8321e', nav: '#1f2a44' } },
  // Plain black and white.
  { key: 'light', name: 'Light', tokens: { bg: '#ffffff', surface: '#f7f7f8', text: '#0d0d0d', muted: '#6e6e80', border: '#e5e5e5', accent: '#0d0d0d', accentText: '#ffffff', danger: '#d92d20' } },
  // Black on white, strong lines: bright sunlight, weak eyesight.
  { key: 'high-contrast', name: 'High Contrast', tokens: { bg: '#ffffff', surface: '#f0f0f0', text: '#000000', muted: '#2e2e2e', border: '#4d4d4d', accent: '#000000', accentText: '#ffffff', danger: '#b00000' } },
  { key: 'dark', name: 'Dark', tokens: { bg: '#212121', surface: '#171717', text: '#ececec', muted: '#9b9b9b', border: '#3a3a3a', accent: '#ececec', accentText: '#171717', danger: '#f97066', nav: '#171717' } },
  // Very dark blue, low glare for night work.
  { key: 'midnight', name: 'Midnight', tokens: { bg: '#0f1626', surface: '#0a101c', text: '#e3e8f2', muted: '#8d97ab', border: '#243049', accent: '#7aa2ff', accentText: '#0a101c', danger: '#f97066', nav: '#0a101c' } },
  // Dark screen with amber.
  { key: 'dark-amber', name: 'Dark Amber', tokens: { bg: '#1d1a14', surface: '#15130e', text: '#f2ead8', muted: '#a89e86', border: '#3a3426', accent: '#f2b01e', accentText: '#1d1a14', danger: '#f97066', nav: '#15130e' } },
];

/** Used until a person or the platform owner picks another. */
export const DEFAULT_THEME_KEY = DEFAULT_THEMES[0]!.key;
