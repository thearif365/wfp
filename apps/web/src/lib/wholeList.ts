import { useRef, useState } from 'react';
import { flushSync } from 'react-dom';

interface Page<T> { rows: T[]; total: number; pageSize: number }

/**
 * A list shown page by page, with every row for print and files (the `prepare` of ExportButtons).
 * `all` is null until `loadAll` ran; the rows then stay on the screen until the filter (`key`) or the data changes.
 */
export function useWholeList<T extends { id: string }>(key: string, data: { data?: Page<T>; dataUpdatedAt: number }, load: (page: number, pageSize: string) => Promise<Page<T>>) {
  const [whole, setWhole] = useState<{ key: string; at: number; rows: T[] } | null>(null);
  const now = useRef({ key, at: data.dataUpdatedAt });
  now.current = { key, at: data.dataUpdatedAt };
  const d = data.data;
  const all = whole && whole.key === key && whole.at === data.dataUpdatedAt ? whole.rows : null;
  const loadAll = async () => {
    if (!d || d.total <= d.pageSize || all) return;
    const found = new Map<string, T>();
    for (let p = 1; p <= Math.ceil(d.total / 500); p++) for (const r of (await load(p, '500')).rows) found.set(r.id, r);
    if (now.current.key !== key) throw new Error('The filter changed while the list was loading. Try again.');
    // The page on the screen may have loaded again meanwhile: take its time now, or the file would hold that one page only.
    flushSync(() => setWhole({ key, at: now.current.at, rows: [...found.values()] }));
  };
  return { all, rows: all ?? d?.rows ?? [], pages: d ? Math.max(1, Math.ceil(d.total / d.pageSize)) : 1, loadAll };
}
