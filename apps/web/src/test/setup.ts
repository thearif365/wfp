import '@testing-library/jest-dom/vitest';

// Node 25+ defines its own global `localStorage` (undefined without --localstorage-file), which hides
// jsdom's. Real browsers always have it; tests get a simple in-memory one.
if (!globalThis.localStorage) {
  const data = new Map<string, string>();
  const mem: Storage = {
    get length() { return data.size; },
    clear: () => data.clear(),
    getItem: (k) => data.get(k) ?? null,
    key: (i) => [...data.keys()][i] ?? null,
    removeItem: (k) => { data.delete(k); },
    setItem: (k, v) => { data.set(k, String(v)); },
  };
  Object.defineProperty(globalThis, 'localStorage', { value: mem, configurable: true });
}
