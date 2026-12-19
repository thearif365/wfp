/**
 * The company's view: Classic (plain) or Modern (cards and colour). A company setting (`viewStyle`); the platform
 * owner can lock it (`viewLock`). It only sets <html data-view>; styles.css does the rest, so both views have the same
 * fields, keys and rules. Remembered on the device so the page does not flash before the user is known.
 */
import { toScreenSize, type ScreenSize } from '@wfp/shared';

export type ViewStyle = 'classic' | 'modern';

const STORAGE_KEY = 'wfp.view';
const store = (): Storage | undefined => { try { return window.localStorage ?? undefined; } catch { return undefined; } };

export const toView = (v: unknown): ViewStyle => (v === 'classic' ? 'classic' : 'modern');

export function applyView(v: unknown) {
  const view = toView(v);
  document.documentElement.dataset.view = view;
  store()?.setItem(STORAGE_KEY, view);
}

export const rememberedView = (): ViewStyle => toView(store()?.getItem(STORAGE_KEY));
export const applyRememberedView = () => { document.documentElement.dataset.view = rememberedView(); };

/**
 * The user's screen size: Normal, Compact or Large (saved on their account, like the theme). It sets <html data-size>;
 * styles.css changes spacing and text size only. Also remembered on the device for the sign-in page.
 */
const SIZE_KEY = 'wfp.size';
export function applySize(v: unknown) {
  const size = toScreenSize(v);
  document.documentElement.dataset.size = size;
  store()?.setItem(SIZE_KEY, size);
}
export const rememberedSize = (): ScreenSize => toScreenSize(store()?.getItem(SIZE_KEY));
export const applyRememberedSize = () => { document.documentElement.dataset.size = rememberedSize(); };

