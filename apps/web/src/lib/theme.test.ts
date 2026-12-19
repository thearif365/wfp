import { DEFAULT_THEMES } from '@wfp/shared';
import { describe, expect, it } from 'vitest';
import { applyRememberedTheme, applyTheme, rememberTheme } from './theme';

describe('themes', () => {
  it('puts the theme colours on the page', () => {
    const dark = DEFAULT_THEMES.find((t) => t.key === 'dark')!;
    applyTheme(dark);
    expect(document.documentElement.style.getPropertyValue('--bg')).toBe(dark.tokens.bg);
    expect(document.documentElement.dataset.theme).toBe('dark');
    expect(document.documentElement.style.colorScheme).toBe('dark');
    applyTheme(DEFAULT_THEMES.find((t) => t.key === 'light')!);
    expect(document.documentElement.style.colorScheme).toBe('light');
  });

  it('sets the menu colour only when the theme has one', () => {
    const root = document.documentElement.style;
    applyTheme(DEFAULT_THEMES.find((t) => t.key === 'midnight')!);
    expect(root.getPropertyValue('--nav')).toBe('#0a101c');
    expect(root.getPropertyValue('--navText')).toBe('#f3f5f2');
    applyTheme({ key: 'x', name: 'X', tokens: { ...DEFAULT_THEMES[0]!.tokens, nav: '#f0f0f0' } });
    expect(root.getPropertyValue('--navText')).toBe('#0d0d0d');
    applyTheme(DEFAULT_THEMES.find((t) => t.key === 'light')!);
    expect(root.getPropertyValue('--nav')).toBe('');
  });

  it('re-applies the remembered theme', () => {
    rememberTheme('brick');
    applyRememberedTheme();
    expect(document.documentElement.dataset.theme).toBe('brick');
  });
});

/** WCAG contrast ratio of two #rrggbb colours. */
const contrast = (a: string, b: string) => {
  const lum = (hex: string) => {
    const n = parseInt(hex.slice(1), 16);
    const [r, g, bl] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => { const x = c / 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m);
  return (x! + 0.05) / (y! + 0.05);
};

/** CSS color-mix(in srgb, a p, b). */
const mix = (a: string, b: string, p: number) => {
  const ch = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [ch(a), ch(b)];
  return '#' + x.map((v, i) => Math.round(v * p + y[i]! * (1 - p)).toString(16).padStart(2, '0')).join('');
};

describe('every starter theme is readable', () => {
  it('has unique keys and all eight colours', () => {
    expect(new Set(DEFAULT_THEMES.map((t) => t.key)).size).toBe(DEFAULT_THEMES.length);
    expect(DEFAULT_THEMES.length).toBe(11);
    for (const t of DEFAULT_THEMES) for (const v of Object.values(t.tokens)) expect(v, `${t.key}`).toMatch(/^#[0-9a-f]{6}$/);
  });

  for (const t of DEFAULT_THEMES) {
    it(`${t.name}: text, faint text and button text stand out`, () => {
      expect(contrast(t.tokens.text, t.tokens.bg), 'text on page').toBeGreaterThanOrEqual(7);
      expect(contrast(t.tokens.text, t.tokens.surface), 'text on panels').toBeGreaterThanOrEqual(7);
      expect(contrast(t.tokens.muted, t.tokens.bg), 'faint text').toBeGreaterThanOrEqual(4.5);
      expect(contrast(t.tokens.accentText, t.tokens.accent), 'button text').toBeGreaterThanOrEqual(3);
      // Modern menu: its own colour, or 30% accent on #0c0f0d (styles.css); menu text #f3f5f2, faint menu text 66% of it.
      const menu = t.tokens.nav ?? mix(t.tokens.accent, '#0c0f0d', 0.3);
      expect(contrast('#f3f5f2', menu), 'menu text').toBeGreaterThanOrEqual(7);
      expect(contrast(mix('#f3f5f2', menu, 0.66), menu), 'faint menu text').toBeGreaterThanOrEqual(4.5);
      // Dashboard charts: 70% accent on the text colour (styles.css --chart) must stand out on the page (3:1 for marks).
      expect(contrast(mix(t.tokens.accent, t.tokens.text, 0.7), t.tokens.bg), 'chart colour').toBeGreaterThanOrEqual(3);
    });
  }
});
