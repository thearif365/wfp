import type { NotificationRow } from '@wfp/shared';
import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useHasBell, useMarkRead, useNotifications, useNotificationWords, useWhen } from '@/lib/notifications';
import { Icon } from './Icon';

/** Top bar: the bell with the number unread, and the latest few. Opening one marks it read. */
export function NotificationBell() {
  const has = useHasBell();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const location = useLocation();
  const navigate = useNavigate();
  const list = useNotifications('pageSize=8', has);
  const mark = useMarkRead();
  const { lang, words } = useNotificationWords();
  const when = useWhen();
  useEffect(() => setOpen(false), [location.pathname, location.search]);
  useEffect(() => {
    const away = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    window.addEventListener('mousedown', away); window.addEventListener('keydown', esc);
    return () => { window.removeEventListener('mousedown', away); window.removeEventListener('keydown', esc); };
  }, []);
  if (!has) return null;
  const d = list.data, unread = d?.unread ?? 0;
  const go = (n: NotificationRow) => {
    if (!n.readAt) mark.mutate({ ids: [n.id] });
    setOpen(false);
    if (n.link) navigate(n.link);
  };
  return (
    <div className="bell" ref={box}>
      <button type="button" className={`icon-btn bell-button${open ? ' active' : ''}`} onClick={() => setOpen((o) => !o)} aria-expanded={open}
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'} title="Notifications">
        <Icon name="Bell" />
        {unread > 0 && <span className="bell-count" aria-hidden>{unread > 99 ? '99+' : unread}</span>}
      </button>
      {open && (
        <div className="popover down bell-panel" role="dialog" aria-label="Notifications">
          <div className="popover-head">
            <strong className="small">Notifications</strong>
            {unread > 0 && <button type="button" className="link-btn small" onClick={() => mark.mutate({ all: true })}>Mark all read</button>}
          </div>
          {!d ? <p className="table-note loading">Loading…</p> : !d.rows.length ? <p className="bell-empty">Nothing new. You will see here what needs your attention.</p> : (
            <ul className="bell-list" dir={lang === 'ur' ? 'rtl' : undefined} lang={lang}>
              {d.rows.map((n) => {
                const w = words(n);
                return (
                  <li key={n.id}>
                    <button type="button" className={`bell-item${n.readAt ? '' : ' unread'}`} onClick={() => go(n)}>
                      <span className="bell-title">{w.title}</span>
                      <span className="bell-body">{w.body}</span>
                      <span className="bell-when">{when(n.createdAt)}</span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          <Link className="bell-all" to="/notifications">See all notifications</Link>
        </div>
      )}
    </div>
  );
}
