import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { NotificationRow } from '@wfp/shared';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Badge, ListHeader, Pager, Segmented, TableState } from '@/components/ui';
import { get } from '@/lib/api';
import { NOTIFICATIONS, useMarkRead, useNotificationWords, useWhen, type NotificationPage } from '@/lib/notifications';
import { useLanguage, type Language } from '@/lib/register';
import { useWholeList } from '@/lib/wholeList';

type Show = 'all' | 'unread';

/** Everything the bell has shown: unread first to the eye, read ones kept until the company's keeping time is over. */
export function NotificationsPage() {
  const navigate = useNavigate();
  const [show, setShow] = useState<Show>('all');
  const [typed, setTyped] = useState('');
  const [page, setPage] = useState(1);
  const [lang, setLang] = useLanguage();
  const { words } = useNotificationWords();
  const when = useWhen();
  const mark = useMarkRead();
  const key = show === 'unread' ? 'unread=1' : '';
  useEffect(() => setPage(1), [key]);
  const load = (p: number, size = '') => get<NotificationPage>(`${NOTIFICATIONS}?${key}&page=${p}${size && `&pageSize=${size}`}`);
  const data = useQuery({ queryKey: ['notifications', 'page', key, page], queryFn: () => load(page), placeholderData: keepPreviousData, refetchInterval: 60_000 });
  const { all, rows: loaded, pages, loadAll } = useWholeList<NotificationRow>(key, data, load);
  const d = data.data;
  /** Every notification is on the screen: all were loaded, or there is only one page. */
  const complete = !!all || (!!d && d.total <= d.pageSize);
  // The words are made here, not on the server: to filter, every notification is loaded first.
  useEffect(() => { if (typed.trim()) loadAll().catch(() => undefined); }, [typed, d?.total]); // eslint-disable-line react-hooks/exhaustive-deps
  // The filter box looks in the words shown, in the language picked.
  const q = typed.trim().toLowerCase();
  const rows = q ? loaded.filter((n) => { const w = words(n); return `${w.title} ${w.body}`.toLowerCase().includes(q); }) : loaded;
  const open = (n: NotificationRow) => { if (!n.readAt) mark.mutate({ ids: [n.id] }); if (n.link) navigate(n.link); };
  const excel = () => [['When', 'Title', 'Details', 'Read'], ...rows.map((n) => { const w = words(n); return [when(n.createdAt), w.title, w.body, n.readAt ? 'Yes' : 'No']; })];

  return (
    <div className="report-page">
      <ListHeader title="Notifications" subtitle={d ? (d.unread ? `${d.unread} unread` : 'All read') : undefined} search={typed} onSearch={setTyped}
        tools={<>
          {!!d?.unread && <button type="button" className="btn" onClick={() => mark.mutate({ all: true })} disabled={mark.isPending}>Mark all read</button>}
          <ExportButtons disabled={!rows.length} rows={excel} prepare={loadAll} />
        </>}
        filters={<>
          <Segmented<Show> label="Show" value={show} onChange={setShow} options={[{ value: 'all', label: 'All' }, { value: 'unread', label: 'Unread' }]} />
          <Segmented<Language> label="Language" value={lang} onChange={setLang} options={[{ value: 'en', label: 'English' }, { value: 'ur', label: 'اردو' }]} />
          <Link className="btn small" to="/profile#notifications">Choose what you get</Link>
        </>} />
      <PrintHead title="Notifications" details={[show === 'unread' ? 'Unread only' : 'All', q && `Filter: ${typed.trim()}`, !complete && `page ${page} of ${pages}`]} />
      <div className="table-wrap table-scroll">
        <table className="grid phone-cards notice-table" dir={lang === 'ur' ? 'rtl' : undefined} lang={lang}>
          <thead><tr><th>Notification</th><th>When</th><th>State</th><th className="no-print" aria-label="Actions" /></tr></thead>
          <tbody>{rows.map((n) => {
            const w = words(n);
            return (
              <tr key={n.id} className={n.readAt ? undefined : 'unread'}>
                <td className="card-title"><div className="cell-main">{w.title}</div><div className="notice-body">{w.body}</div></td>
                <td data-label="When" className="nowrap">{when(n.createdAt)}</td>
                <td data-label="State">{n.readAt ? <span className="muted">Read</span> : <Badge tone="warn">Unread</Badge>}</td>
                <td className="no-print nowrap row-acts">
                  {n.link && <button type="button" className="btn small" onClick={() => open(n)}>Open</button>}
                  <button type="button" className="btn small" onClick={() => mark.mutate({ ids: [n.id], read: !n.readAt })}>{n.readAt ? 'Mark unread' : 'Mark read'}</button>
                </td>
              </tr>
            );
          })}</tbody>
        </table>
        <TableState loading={data.isLoading} error={data.error ?? mark.error} empty={!!d && !rows.length}
          emptyText={q ? 'Nothing matches.' : show === 'unread' ? 'Nothing unread.' : 'No notifications yet. They come when something needs your attention.'} />
      </div>
      {d && d.total > 0 && <Pager total={q && complete ? rows.length : d.total} one="notification" many="notifications" page={page} pages={complete ? 1 : pages} onPage={setPage} />}
    </div>
  );
}
