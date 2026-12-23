import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { NotificationRow } from '@wfp/shared';
import { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Badge, ListHeader, Pager, Segmented, TableState } from '@/components/ui';
import { get } from '@/lib/api';
import { NOTIFICATIONS, useMarkRead, useMayOptOut, useNotificationWords, useWhen, type NotificationPage } from '@/lib/notifications';
import { Speaks, useLanguage, useUrduAllowed, type Language } from '@/lib/language';
import { NOTE_WORDS, UI_WORDS } from '@/lib/words';
import { useWholeList } from '@/lib/wholeList';

type Show = 'all' | 'unread';

/** Everything the bell has shown: unread first to the eye, read ones kept until the company's keeping time is over. */
export function NotificationsPage() {
  const navigate = useNavigate();
  const mayChoose = useMayOptOut();
  const [show, setShow] = useState<Show>('all');
  const [typed, setTyped] = useState('');
  const [page, setPage] = useState(1);
  const [lang, setLang] = useLanguage(), t = NOTE_WORDS[lang], ui = UI_WORDS[lang];
  const urdu = useUrduAllowed();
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
    <Speaks lang={lang} className="report-page">
      <ListHeader title={t.title} subtitle={d ? (d.unread ? t.unread(d.unread) : t.allRead) : undefined} search={typed} onSearch={setTyped}
        tools={<>
          {!!d?.unread && <button type="button" className="btn" onClick={() => mark.mutate({ all: true })} disabled={mark.isPending}>{t.markAllRead}</button>}
          <ExportButtons disabled={!rows.length} rows={excel} prepare={loadAll} />
        </>}
        filters={<>
          <Segmented<Show> label={t.show} value={show} onChange={setShow} options={[{ value: 'all', label: t.all }, { value: 'unread', label: t.unreadOnly }]} />
          {urdu && <Segmented<Language> label="Language / زبان" value={lang} onChange={setLang} options={[{ value: 'en', label: 'English' }, { value: 'ur', label: 'اردو' }]} />}
          {mayChoose && <Link className="btn small" to="/profile#notifications">{t.choose}</Link>}
        </>} />
      <PrintHead title={t.title} details={[show === 'unread' ? t.printUnread : t.printAll, q && ui.filtered(typed.trim()), !complete && ui.pageOf(page, pages)]} />
      <div className="table-wrap table-scroll">
        <table className="grid phone-cards notice-table">
          <thead><tr><th>{t.notification}</th><th>{t.when}</th><th>{t.state}</th><th className="no-print" aria-label="Actions" /></tr></thead>
          <tbody>{rows.map((n) => {
            const w = words(n);
            return (
              <tr key={n.id} className={n.readAt ? undefined : 'unread'}>
                <td className="card-title"><div className="cell-main">{w.title}</div><div className="notice-body">{w.body}</div></td>
                <td data-label={t.when} className="nowrap">{when(n.createdAt)}</td>
                <td data-label={t.state}>{n.readAt ? <span className="muted">{t.read}</span> : <Badge tone="warn">{t.unreadBadge}</Badge>}</td>
                <td className="no-print nowrap row-acts">
                  {n.link && <button type="button" className="btn small" onClick={() => open(n)}>{t.open}</button>}
                  <button type="button" className="btn small" onClick={() => mark.mutate({ ids: [n.id], read: !n.readAt })}>{n.readAt ? t.markUnread : t.markRead}</button>
                </td>
              </tr>
            );
          })}</tbody>
        </table>
        <TableState loading={data.isLoading} error={data.error ?? mark.error} empty={!!d && !rows.length}
          emptyText={q ? t.nothingMatches : show === 'unread' ? t.nothingUnread : t.none} />
      </div>
      {d && d.total > 0 && <Pager total={q && complete ? rows.length : d.total} one={t.one} many={t.many} page={page} pages={complete ? 1 : pages} onPage={setPage} />}
    </Speaks>
  );
}
