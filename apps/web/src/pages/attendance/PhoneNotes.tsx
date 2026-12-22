import type { SheetClosed } from '@wfp/shared';
import { useState } from 'react';
import { useFormat } from '@/lib/format';
import { markSeen, sendWaiting, useOutbox, waitingPeople, type Waiting } from '@/lib/offline';
import type { Words } from '@/lib/register';

/**
 * On the register: what this phone still has to send, and what came of what it sent (lines that went to HR, lines that were not entered,
 * sheets the server refused). Each answer stays until the person presses OK.
 */
export function PhoneNotes({ user, w, kept }: { user: string; w: Words; kept?: string }) {
  const fmt = useFormat();
  const list = useOutbox(user);
  const [busy, setBusy] = useState(false);
  const waiting = list.filter((x) => x.state === 'waiting' || x.state === 'sending');
  const answers = list.filter((x) => !x.seen && (x.state === 'problem' || x.state === 'sent'));
  const what = (x: Waiting) => `${x.siteName}, ${fmt.date(x.date)}, ${w[x.category]}`;
  const send = async () => { setBusy(true); try { await sendWaiting(user); } finally { setBusy(false); } };
  const others = waitingPeople(user).map((p) => p.name).filter(Boolean);
  if (!kept && !waiting.length && !answers.length && !others.length) return null;
  return (
    <div className="phone-notes no-print">
      {kept && <p className="alert warn" role="status">{w.keptCopy(fmt.dateTime(kept))}</p>}
      {waiting.length > 0 && <div className="alert warn phone-waiting"><span>{w.waitingSheets(waiting.length)}</span>
        <button type="button" className="btn small" disabled={busy || !!kept} onClick={() => void send()}>{busy ? w.sendingNow : w.sendNow}</button></div>}
      {others.length > 0 && <p className="alert warn" role="status">{w.othersWait(others.join(', '))}</p>}
      {answers.map((x) => <Answer key={x.id} x={x} what={what(x)} w={w} />)}
    </div>
  );
}

function Answer({ x, what, w }: { x: Waiting; what: string; w: Words }) {
  const r = x.result;
  const lines = x.state === 'problem'
    ? [w.problemNote(what), (x.problem?.code === 'sheet_closed' && x.problem.reason && w.closed[x.problem.reason as SheetClosed]) || x.problem?.message || '']
    : [w.sentNote(what),
      r?.corrections.length ? w.toHr(r.corrections.map((c) => c.name).join(', ')) : '',
      ...(r?.dropped ?? []).map((d) => w.dropped(d.name, d.why === 'wrong' && d.message ? d.message : w.droppedWhy[d.why])),
      r?.notSubmitted ? w.notSubmittedNote(r.notSubmitted) : '', r?.late ? w.lateNote : ''];
  return (
    <div className={`alert ${x.state === 'problem' ? 'danger' : 'warn'} phone-answer`} role="status">
      <span>{lines.filter(Boolean).map((l, i) => <span key={i} className="phone-answer-line"><bdi>{l}</bdi></span>)}</span>
      <button type="button" className="btn small" onClick={() => void markSeen(x.id)}>{w.ok}</button>
    </div>
  );
}
