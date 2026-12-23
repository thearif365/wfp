import { useQuery } from '@tanstack/react-query';
import { formatMoney, type SearchHit } from '@wfp/shared';
import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { get } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { allNavItems, itemIn } from '@/lib/nav';
import { useLanguage } from '@/lib/language';
import { MENU_UR, SHELL_WORDS } from '@/lib/words';
import { reportsFor } from '@/pages/reports/ReportsPage';
import { Icon } from './Icon';

interface Row { key: string; group: string; icon: string; title: string; subtitle?: string; right?: string; link: string }

/** Waits until typing pauses, so we do not ask the server on every key press. */
function useDebounced<T>(value: T, ms = 220) {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

/**
 * Universal search (QuickBooks-style): one box finds pages and records anywhere in the app:
 * names, codes, User IDs, phone numbers, and from later phases document numbers, references, amounts and dates.
 * Keyboard: Ctrl+K or / to focus, ↑ ↓ to move, Enter to open, Esc to close.
 */
export function GlobalSearch() {
  const { me } = useAuth();
  const navigate = useNavigate();
  const [text, setText] = useState('');
  const [lang] = useLanguage();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const box = useRef<HTMLInputElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const q = useDebounced(text.trim());

  const hits = useQuery({
    queryKey: ['search', q],
    queryFn: () => get<SearchHit[]>(`/api/v1/search?q=${encodeURIComponent(q)}`),
    enabled: q.length >= 2,
    staleTime: 10_000,
  });

  const rows: Row[] = useMemo(() => {
    if (!me || !text.trim()) return [];
    const t = text.trim().toLowerCase();
    // A page is found by its English or its Urdu name, and shown in the language picked.
    // Reports are found too, also those not in the menu.
    const nav = allNavItems(me);
    const reports = reportsFor(me).filter((r) => !nav.some((p) => p.to === r.path)).map((r) => ({ to: r.path, label: r.label, icon: r.icon, keywords: r.keywords }));
    const pages = [...nav, ...reports]
      .filter((p) => `${p.label} ${MENU_UR[p.to] ?? ''} ${p.keywords ?? ''}`.toLowerCase().includes(t))
      .map((p) => itemIn(lang, p))
      .slice(0, 5)
      .map((p) => ({ key: `page:${p.to}`, group: 'Pages', icon: p.icon, title: p.label, link: p.to }));
    const records = (q.length >= 2 ? hits.data ?? [] : []).map((h) => ({
      key: `${h.type}:${h.id}`, group: `${h.typeLabel}s`, icon: h.icon, title: h.title, subtitle: h.subtitle,
      right: h.amount !== undefined ? formatMoney(h.amount) : h.date, link: h.link,
    }));
    return [...pages, ...records];
  }, [me, text, q, hits.data, lang]);

  useEffect(() => setActive(0), [rows.length, text]);

  // Ctrl+K or / (when not typing elsewhere) focuses the box.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // The target can be the window itself (no .closest), so check it is an element first.
      const typing = e.target instanceof Element && e.target.closest('input, textarea, select, [contenteditable]');
      if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') || (e.key === '/' && !typing)) {
        e.preventDefault(); box.current?.focus(); setOpen(true);
      }
    };
    const onClick = (e: MouseEvent) => { if (!wrap.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onClick);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('mousedown', onClick); };
  }, []);

  const go = (r: Row) => { navigate(r.link); setOpen(false); setText(''); box.current?.blur(); };
  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((a) => Math.min(a + 1, rows.length - 1)); }
    if (e.key === 'ArrowUp') { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    if (e.key === 'Enter' && rows[active]) { e.preventDefault(); go(rows[active]); }
    if (e.key === 'Escape') { setOpen(false); box.current?.blur(); }
  };

  let lastGroup = '';
  const showPanel = open && text.trim().length > 0;
  return (
    <div className="gsearch" ref={wrap}>
      <div className={`gsearch-box${showPanel ? ' open' : ''}`}>
        <Icon name="Search" size={17} />
        <input ref={box} value={text} placeholder={SHELL_WORDS[lang].search} aria-label="Search everything"
          onChange={(e) => { setText(e.target.value); setOpen(true); }} onFocus={() => setOpen(true)} onKeyDown={onKeyDown} />
        {text ? <button type="button" className="icon-btn small" onClick={() => setText('')} aria-label="Clear"><Icon name="X" size={15} /></button>
          : <kbd>Ctrl K</kbd>}
      </div>
      {showPanel && (
        <div className="gsearch-panel" role="listbox">
          {rows.map((r, i) => {
            const head = r.group !== lastGroup ? (lastGroup = r.group) : null;
            return (
              <div key={r.key}>
                {head && <div className="gsearch-group">{head}</div>}
                <button type="button" role="option" aria-selected={i === active} className={`gsearch-row${i === active ? ' active' : ''}`}
                  onMouseEnter={() => setActive(i)} onClick={() => go(r)}>
                  <span className="gsearch-icon"><Icon name={r.icon} size={16} /></span>
                  <span className="gsearch-text"><span className="gsearch-title">{r.title}</span>{r.subtitle && <span className="gsearch-sub">{r.subtitle}</span>}</span>
                  {r.right && <span className="gsearch-right">{r.right}</span>}
                </button>
              </div>
            );
          })}
          {rows.length === 0 && <div className="gsearch-empty">{hits.isFetching || q !== text.trim() ? 'Searching…' : `No matches for "${text.trim()}"`}</div>}
          <div className="gsearch-foot"><span>↑ ↓ move</span><span><Icon name="CornerDownLeft" size={12} /> open</span><span>Esc close</span></div>
        </div>
      )}
    </div>
  );
}
