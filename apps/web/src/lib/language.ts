import { createContext, createElement, useContext, useSyncExternalStore, type ReactNode } from 'react';

/**
 * English or Urdu, picked on this device (the same choice on every screen that has Urdu). Timekeeper screens follow it;
 * office screens stay in English. A screen with Urdu wraps itself in <Speaks>, so the shared parts on it (filter box,
 * pager, export buttons, loading and empty notes) speak its language too.
 */
export type Language = 'en' | 'ur';
const KEY = 'wfp.register.language'; // the name from when only the register had Urdu: a phone keeps its choice
const read = (): Language => { try { return localStorage.getItem(KEY) === 'ur' ? 'ur' : 'en'; } catch { return 'en'; } };
let current: Language = read();
/** Business rule urduScreens: a company may keep every screen in English. The device keeps its pick for another sign-in. */
let urduAllowed = true;
const listeners = new Set<() => void>();
const shown = (): Language => (urduAllowed ? current : 'en');

/** The language of this device's screens: the last pick, or English where the company does not offer Urdu. */
export const deviceLanguage = (): Language => shown();
/** Set from the signed-in company (true when signed out, so the sign-in page offers both). */
export function setUrduAllowed(on: boolean) {
  if (on === urduAllowed) return;
  urduAllowed = on;
  for (const f of listeners) f();
}
/** Does this company offer Urdu screens? Language pickers show only then. */
export const useUrduAllowed = () => useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => urduAllowed, () => urduAllowed);
export function setDeviceLanguage(l: Language) {
  current = l;
  try { localStorage.setItem(KEY, l); } catch { /* private mode: for this visit only */ }
  for (const f of listeners) f();
}
/** The language of this device, and the way to change it everywhere at once. */
export function useLanguage(): [Language, (l: Language) => void] {
  const lang = useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, shown, shown);
  return [lang, setDeviceLanguage];
}

const PageLanguage = createContext<Language>('en');
/** A screen in this language: right to left for Urdu. */
export function Speaks({ lang, className, children }: { lang: Language; className?: string; children: ReactNode }) {
  return createElement(PageLanguage.Provider, { value: lang }, createElement('div', { className, lang, dir: lang === 'ur' ? 'rtl' : undefined }, children));
}
/** The language of the screen this part is on (English outside a <Speaks>). */
export const usePageLanguage = () => useContext(PageLanguage);
/** The words of the screen this part is on. */
export const useWords = <T,>(words: Record<Language, T>) => words[usePageLanguage()];
