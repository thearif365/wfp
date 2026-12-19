import { useEffect, useRef, useSyncExternalStore, type ReactNode } from 'react';
import { toast } from './toast';

/**
 * The program's own "Are you sure?" box (instead of the browser's plain pop-up). `askConfirm` returns true when
 * the person agrees. While it is open, keys reach only this box: Esc cancels, Enter presses the focused button
 * (Cancel for deletes, so a stray Enter never deletes).
 */
export interface ConfirmRequest { title?: string; text: ReactNode; ok?: string; cancel?: string; danger?: boolean }
interface Open extends ConfirmRequest { resolve: (ok: boolean) => void }

let current: Open | null = null;
const listeners = new Set<() => void>();
const emit = () => { for (const l of listeners) l(); };
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

export function askConfirm(req: ConfirmRequest): Promise<boolean> {
  current?.resolve(false);
  return new Promise((resolve) => { current = { ...req, resolve }; emit(); });
}
const answer = (ok: boolean) => { const c = current; current = null; emit(); c?.resolve(ok); };

/**
 * Asks before deleting, runs `run` when agreed, then says "Deleted." (the screen shows any error itself).
 * Use: onClick={() => confirmDelete('Delete this site?', () => remove.mutateAsync(id))}
 */
export async function confirmDelete(text: ReactNode, run: () => Promise<unknown>, done = 'Deleted.') {
  if (!(await askConfirm({ text, ok: 'Delete', danger: true }))) return false;
  try { await run(); toast(done); return true; } catch { return false; }
}

/** Put once in the page frame. */
export function ConfirmHost() {
  const c = useSyncExternalStore(subscribe, () => current, () => current);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!c) return;
    const before = document.activeElement as HTMLElement | null;
    box.current?.querySelector<HTMLButtonElement>(c.danger ? '[data-cancel]' : '[data-ok]')?.focus();
    // Capture phase on window: runs before every other key listener, and stops them (no Ctrl+S or Esc behind the box).
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.preventDefault(); answer(false); }
      else if ((e.ctrlKey || e.metaKey || e.altKey) && e.key !== 'Tab') e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', onKey, true);
    return () => { window.removeEventListener('keydown', onKey, true); before?.focus?.(); };
  }, [c]);
  if (!c) return null;
  return (
    <div className="overlay confirm-overlay" onMouseDown={(e) => e.target === e.currentTarget && answer(false)}>
      <div className="dialog confirm" role="alertdialog" aria-modal="true" aria-label={c.title ?? 'Please confirm'} ref={box}>
        <div className="dialog-body confirm-body">
          {c.title && <h2>{c.title}</h2>}
          <div>{c.text}</div>
        </div>
        <footer className="dialog-foot">
          <span className="kbd-hint">Esc to cancel</span>
          <button type="button" className="btn" data-cancel onClick={() => answer(false)}>{c.cancel ?? 'Cancel'}</button>
          <button type="button" className={`btn ${c.danger ? 'danger-solid' : 'primary'}`} data-ok onClick={() => answer(true)}>{c.ok ?? 'OK'}</button>
        </footer>
      </div>
    </div>
  );
}
