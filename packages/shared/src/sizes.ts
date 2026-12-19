/**
 * Screen sizes each user can pick on My profile (saved on their account, like the theme).
 * Only spacing and text size change; fields, keys and rules stay the same. The web app sets <html data-size>.
 */
export const SCREEN_SIZES = [
  { value: 'normal', label: 'Normal', hint: 'The usual size.' },
  { value: 'compact', label: 'Compact', hint: 'Smaller rows: more on the screen at once. Good for a computer.' },
  { value: 'large', label: 'Large', hint: 'Bigger text and buttons, easy to tap. Good for a tablet, a phone or weak eyesight.' },
] as const;

export type ScreenSize = (typeof SCREEN_SIZES)[number]['value'];
export const SCREEN_SIZE_VALUES = SCREEN_SIZES.map((s) => s.value) as [ScreenSize, ...ScreenSize[]];
export const toScreenSize = (v: unknown): ScreenSize => (SCREEN_SIZE_VALUES as readonly unknown[]).includes(v) ? (v as ScreenSize) : 'normal';
