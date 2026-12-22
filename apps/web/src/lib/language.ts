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
const listeners = new Set<() => void>();

/** The language last picked on this device. */
export const deviceLanguage = (): Language => current;
export function setDeviceLanguage(l: Language) {
  current = l;
  try { localStorage.setItem(KEY, l); } catch { /* private mode: for this visit only */ }
  for (const f of listeners) f();
}
/** The language of this device, and the way to change it everywhere at once. */
export function useLanguage(): [Language, (l: Language) => void] {
  const lang = useSyncExternalStore((f) => { listeners.add(f); return () => listeners.delete(f); }, () => current, () => current);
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
