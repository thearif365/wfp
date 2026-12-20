import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { CorrectionRow, Sheet, SheetPerson } from '@wfp/shared';
import { useState } from 'react';
import { Field, FormDialog } from '@/components/ui';
import { ApiError, post } from '@/lib/api';
import { CORRECTIONS } from '@/lib/attendance';
import { useFormat } from '@/lib/format';
import { changed, lineProblem, markOf, toSend, type Language, type Mark, type Words } from '@/lib/register';
import { toast } from '@/lib/toast';
import { MarkButtons, WorkBoxes } from './Mark';

type Status = Sheet['statuses'][number];

/** What one person's line on a locked sheet should have been. It goes to HR, or counts at once where the rules and rights allow. */
export function CorrectionForm({ sheet, p, w, lang, main, others, name, onClose }: {
  sheet: Sheet; p: SheetPerson; w: Words; lang: Language; main: Status[]; others: Status[]; name: (s: Status) => string; onClose: () => void;
}) {
  const fmt = useFormat();
  const qc = useQueryClient();
  const [mark, setMark] = useState<Mark>(markOf(p));
  const [reason, setReason] = useState('');
  const [wrong, setWrong] = useState('');
  const set = (m: Mark) => { setWrong(''); setMark(m); };
  const send = useMutation({
    mutationFn: () => post<CorrectionRow>(CORRECTIONS, { siteId: sheet.site.id, date: sheet.date, category: sheet.category, reason, ...toSend([p], { [p.id]: mark })[0] }),
    onSuccess: (r) => { toast(r.status === 'pending' ? w.correctSent : w.correctDone); void qc.invalidateQueries({ queryKey: ['attendance'] }); onClose(); },
  });
  const submit = () => {
    const bad = lineProblem(mark, p, sheet.statuses);
    if (!mark.statusId) return setWrong(w.correctPick);
    if (bad) return setWrong(w.problem[bad](p.limits));
    if (!changed({ ...sheet, people: [p] }, { [p.id]: mark }).length) return setWrong(w.correctSame);
    if (!reason.trim()) return setWrong(w.correctWhy);
    setWrong('');
    send.mutate();
  };
  const was = sheet.statuses.find((s) => s.id === p.entry?.statusId);
  const shown = [was ? name(was) : w.correctNone, !!p.entry?.hours && `${w.hours}: ${p.entry.hours}`, !!p.entry?.overtime && `${w.overtime}: ${p.entry.overtime}`, p.entry?.remarks].filter(Boolean).join(', ');
  return (
    <div dir={lang === 'ur' ? 'rtl' : undefined} lang={lang}>
      <FormDialog open onClose={onClose} title={w.correctTitle} subtitle={<><bdi>{p.name}</bdi>, {fmt.date(sheet.date)}</>} submitLabel={sheet.correct === 'ask' ? w.correctSend : w.correctNow} cancelLabel={w.cancel} busy={send.isPending}
        error={wrong ? new Error(wrong) : send.error && !(send.error instanceof ApiError) ? new Error(w.noSignal) : send.error} onSubmit={submit}>
        <div className="correct-form">
          <p><span className="muted">{w.correctWas}:</span> {shown}</p>
          <MarkButtons p={p} mark={mark} main={main} others={others} w={w} name={name} onChange={set} keep />
          <WorkBoxes p={p} mark={mark} statuses={sheet.statuses} w={w} onChange={set} />
          <Field label={w.note}><input dir="auto" value={mark.remarks} maxLength={200} onChange={(e) => set({ ...mark, remarks: e.target.value })} /></Field>
          <Field label={w.correctReason} needed><input dir="auto" value={reason} maxLength={250} onChange={(e) => { setWrong(''); setReason(e.target.value); }} /></Field>
          {sheet.correct === 'ask' && <p className="muted">{w.correctAsk}</p>}
        </div>
      </FormDialog>
    </div>
  );
}
