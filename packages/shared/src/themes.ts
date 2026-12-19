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

export const DEFAULT_THEMES: { key: string; name: string; tokens: ThemeTokens }[] = [
  { key: 'light', name: 'Light', tokens: { bg: '#ffffff', surface: '#f7f7f8', text: '#0d0d0d', muted: '#6e6e80', border: '#e5e5e5', accent: '#0d0d0d', accentText: '#ffffff', danger: '#d92d20' } },
  { key: 'dark', name: 'Dark', tokens: { bg: '#212121', surface: '#171717', text: '#ececec', muted: '#9b9b9b', border: '#3a3a3a', accent: '#ececec', accentText: '#171717', danger: '#f97066', nav: '#171717' } },
  { key: 'soft-grey', name: 'Soft Grey', tokens: { bg: '#f4f4f2', surface: '#e9e9e6', text: '#2b2b2b', muted: '#6b6b66', border: '#d8d8d3', accent: '#4a4a46', accentText: '#ffffff', danger: '#c4320a' } },
  { key: 'blue', name: 'Blue', tokens: { bg: '#ffffff', surface: '#f2f6fc', text: '#10233f', muted: '#5b6b82', border: '#dbe4f0', accent: '#2563eb', accentText: '#ffffff', danger: '#d92d20' } },
  { key: 'green', name: 'Green', tokens: { bg: '#ffffff', surface: '#f1f8f4', text: '#0f2a1d', muted: '#587565', border: '#d6e9de', accent: '#10a37f', accentText: '#ffffff', danger: '#d92d20' } },
  { key: 'sand', name: 'Sand', tokens: { bg: '#fbf8f3', surface: '#f3ede3', text: '#2e261c', muted: '#7d705f', border: '#e6dccd', accent: '#a0612a', accentText: '#ffffff', danger: '#c4320a' } },
  // Warm yellow on cream.
  { key: 'amber', name: 'Amber', tokens: { bg: '#fffdf6', surface: '#fdf3d7', text: '#2d2412', muted: '#7c6b47', border: '#efe1b8', accent: '#e8a20c', accentText: '#2d2412', danger: '#c4320a' } },
  // Calm cream paper with a terracotta accent (a Claude-like look).
  { key: 'terracotta', name: 'Terracotta', tokens: { bg: '#faf9f5', surface: '#f0eee6', text: '#1f1e1d', muted: '#6b6963', border: '#e2ded2', accent: '#c96442', accentText: '#ffffff', danger: '#b42318' } },
  // Deep green on white.
  { key: 'forest', name: 'Forest', tokens: { bg: '#ffffff', surface: '#eef5ef', text: '#14261a', muted: '#5a6f60', border: '#d5e4d8', accent: '#1f6b3a', accentText: '#ffffff', danger: '#c4320a' } },
  // Warm brown and cream.
  { key: 'brown', name: 'Brown', tokens: { bg: '#fdfaf6', surface: '#f3e9df', text: '#2e2016', muted: '#76604f', border: '#e6d6c6', accent: '#8b5a2b', accentText: '#ffffff', danger: '#b42318' } },
  // Golden straw on off-white.
  { key: 'wheat', name: 'Wheat', tokens: { bg: '#fffdf8', surface: '#f7f0de', text: '#2f2a1c', muted: '#756c50', border: '#ebe2c8', accent: '#9a7019', accentText: '#ffffff', danger: '#c4320a' } },
  // Olive green and beige.
  { key: 'olive', name: 'Olive', tokens: { bg: '#fbfbf6', surface: '#efefe3', text: '#24261a', muted: '#676a54', border: '#dcdcc8', accent: '#5f6b2d', accentText: '#ffffff', danger: '#b42318' } },
  // Blue-green on white.
  { key: 'teal', name: 'Teal', tokens: { bg: '#ffffff', surface: '#eef7f7', text: '#0f2828', muted: '#536d6d', border: '#d3e6e6', accent: '#0f766e', accentText: '#ffffff', danger: '#d92d20' } },
  // Grey-blue office look.
  { key: 'slate', name: 'Slate', tokens: { bg: '#ffffff', surface: '#f1f4f7', text: '#1b2430', muted: '#5c6877', border: '#dce2e9', accent: '#475569', accentText: '#ffffff', danger: '#d92d20' } },
  // Dark blue, formal.
  { key: 'navy', name: 'Navy', tokens: { bg: '#ffffff', surface: '#eef1f8', text: '#101a33', muted: '#56607a', border: '#d7ddeb', accent: '#1e3a8a', accentText: '#ffffff', danger: '#d92d20' } },
  // Deep red on cream.
  { key: 'maroon', name: 'Maroon', tokens: { bg: '#fdfbf8', surface: '#f6ecea', text: '#2a1414', muted: '#775959', border: '#ead6d3', accent: '#8b1e2d', accentText: '#ffffff', danger: '#d4380d' } },
  // Soft purple.
  { key: 'violet', name: 'Violet', tokens: { bg: '#ffffff', surface: '#f5f2fb', text: '#1f1633', muted: '#685f7d', border: '#e4ddf2', accent: '#6d4bc4', accentText: '#ffffff', danger: '#d92d20' } },
  // Light blue, bright and airy.
  { key: 'sky', name: 'Sky', tokens: { bg: '#ffffff', surface: '#eef7fd', text: '#0f2235', muted: '#566e86', border: '#d6e8f5', accent: '#0369a1', accentText: '#ffffff', danger: '#d92d20' } },
  // Dark screen with yellow.
  { key: 'dark-amber', name: 'Dark Amber', tokens: { bg: '#1d1a14', surface: '#15130e', text: '#f2ead8', muted: '#a89e86', border: '#3a3426', accent: '#f2b01e', accentText: '#1d1a14', danger: '#f97066', nav: '#15130e' } },
  // Very dark blue, low glare for night work.
  { key: 'midnight', name: 'Midnight', tokens: { bg: '#0f1626', surface: '#0a101c', text: '#e3e8f2', muted: '#8d97ab', border: '#243049', accent: '#7aa2ff', accentText: '#0a101c', danger: '#f97066', nav: '#0a101c' } },
  // Black on white, strong lines: bright sunlight, weak eyesight.
  { key: 'high-contrast', name: 'High Contrast', tokens: { bg: '#ffffff', surface: '#f0f0f0', text: '#000000', muted: '#2e2e2e', border: '#4d4d4d', accent: '#000000', accentText: '#ffffff', danger: '#b00000' } },
  // Off-white with ink-blue, like an account book.
  { key: 'paper', name: 'Paper', tokens: { bg: '#fbf8f1', surface: '#f2ecdf', text: '#2b2a33', muted: '#6a665e', border: '#e0d8c6', accent: '#2f4b7c', accentText: '#ffffff', danger: '#a8321e' } },
];
