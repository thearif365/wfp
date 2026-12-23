import { useEffect, useRef, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '@/components/Icon';

/**
 * Short messages at the bottom of the screen after an action ("Payroll LP-12 saved"), with optional buttons
 * (Print, Open, Share). They go away by themselves; hovering keeps them. One place for every screen.
 * On a phone they show at the top, and taps go through them (styles.css), so they never cover a form's buttons.
 */
export interface ToastAction { label: string; to?: string; href?: string; onClick?: () => void }
export interface Toast { id: number; text: string; tone: 'ok' | 'danger'; actions: ToastAction[] }

let items: Toast[] = [];
let nextId = 1;
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export function toast(text: string, opts: { tone?: Toast['tone']; actions?: ToastAction[] } = {}) {
  const t: Toast = { id: nextId++, text, tone: opts.tone ?? 'ok', actions: opts.actions ?? [] };
  items = [...items.slice(-2), t]; // at most three at a time
  emit();
  return t.id;
}
export function dismissToast(id: number) { items = items.filter((t) => t.id !== id); emit(); }
/** For tests. */
export function clearToasts() { items = []; emit(); }

const LIFE_MS = 6000;

function ToastItem({ t }: { t: Toast }) {
  const nav = useNavigate();
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const start = () => { timer.current = setTimeout(() => dismissToast(t.id), t.actions.length ? LIFE_MS * 1.5 : LIFE_MS); };
  const stop = () => clearTimeout(timer.current);
  useEffect(() => { start(); return stop; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const act = (a: ToastAction) => {
    dismissToast(t.id);
    if (a.onClick) a.onClick();
    else if (a.href) window.open(a.href, '_blank', 'noopener');
    else if (a.to) nav(a.to);
  };
  return (
    <div className={`toast ${t.tone}`} role={t.tone === 'danger' ? 'alert' : 'status'} onMouseEnter={stop} onMouseLeave={start}>
      <Icon name={t.tone === 'danger' ? 'CircleAlert' : 'Check'} size={16} />
      <span className="toast-text">{t.text}</span>
      {t.actions.map((a) => <button key={a.label} type="button" className="toast-btn" onClick={() => act(a)}>{a.label}</button>)}
      <button type="button" className="icon-btn toast-x" aria-label="Dismiss" onClick={() => dismissToast(t.id)}><Icon name="X" size={14} /></button>
    </div>
  );
}

/** Put once in the page frame. */
export function Toaster() {
  const list = useSyncExternalStore(subscribe, () => items, () => items);
  if (!list.length) return null;
  return <div className="toasts" aria-live="polite">{list.map((t) => <ToastItem key={t.id} t={t} />)}</div>;
}
