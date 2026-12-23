import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { addDays, atWork, isIsoDate, type EmployeeCategory, type Sheet, type SheetPerson, type StatusMeaning } from '@wfp/shared';
import { useState, type ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Icon } from '@/components/Icon';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Badge, ErrorText, Field, FormDialog, PageHeader, Segmented, TableState } from '@/components/ui';
import { ApiError, get, getToken, post, put } from '@/lib/api';
import { PENDING, type PendingPage } from '@/lib/attendance';
import { useAuth } from '@/lib/auth';
import { askConfirm } from '@/lib/confirm';
import { useFormat } from '@/lib/format';
import { Speaks, useUrduAllowed } from '@/lib/language';
import { keepMarks, mayEnterOffline, noConnection, offlineMode, packOf, refreshKept, sendWaiting, useOutbox, waitingFor, withWaiting } from '@/lib/offline';
import {
  changed, keepUnsaved, lineProblem, marksOf, readUnsaved, REGISTER, sheetKey, toSend, totals, useLanguage, useRegisterSites, useSheet, useUnsaved, withStatus, WORDS,
  type Language, type Mark, type Marks, type ShownSheet, type Words,
} from '@/lib/register';
import { toast } from '@/lib/toast';
import { useUrlSite } from '@/lib/workSite';
import { CorrectionForm } from './CorrectionForm';
import { MarkButtons, WorkBoxes } from './Mark';
import { PhoneNotes } from './PhoneNotes';

/**
 * Attendance & Leave → Daily Attendance: everybody at one site on one day, marked with big buttons. Phone first, English or Urdu
 * (right to left). It is also the first page of a timekeeper. The address keeps site, date and category.
 */
export function RegisterPage() {
  const fmt = useFormat();
  const { me } = useAuth();
  const [lang, setLang] = useLanguage();
  const urdu = useUrduAllowed();
  const w = WORDS[lang];
  const [params, setParams] = useSearchParams();
  const user = me!.user.id;
  const sites = useRegisterSites(false, user);
  const list = sites.data?.sites ?? [];
  const { siteId, fixed } = useUrlSite(list);
  const today = sites.data?.today ?? fmt.today();
  const asked = params.get('date') ?? '', date = isIsoDate(asked) ? asked : today;
  const category: EmployeeCategory = params.get('category') === 'staff' ? 'staff' : 'labor';
  const go = (p: { site?: string; date?: string; category?: EmployeeCategory }) => setParams((x) => { const n = new URLSearchParams(x); for (const [k, v] of Object.entries(p)) n.set(k, v); return n; }, { replace: true });
  const sheet = useSheet(siteId, date, category, user);
  useOutbox(user);
  const elsewhere = useUnsaved(user).filter((u) => u.siteId !== siteId || u.date !== date || u.category !== category);
  const site = list.find((s) => s.id === siteId), s = sheet.data;

  return (
    <Speaks lang={lang} className="report-page register-page">
      <PageHeader wideTitle title={w.title} subtitle={site && <bdi>{[site.name, site.project?.name].filter(Boolean).join(', ')}</bdi>} badge={s && <States s={s} w={w} here={waitingFor(user, { siteId: s.site.id, date: s.date, category: s.category }).some((x) => x.submit)} />}
        actions={<>
          {s && <ExportButtons name={`Attendance ${s.site.code} ${s.date} ${s.category}`} disabled={!s.people.some((p) => p.entry)} rows={() => excel(s, fmt.date(s.date))} />}
          {urdu && <Segmented<Language> label="Language" value={lang} onChange={setLang} options={[{ value: 'en', label: 'English' }, { value: 'ur', label: 'اردو' }]} />}
        </>} />
      <div className="register-pick no-print">
        <Segmented<EmployeeCategory> label={`${w.labor}, ${w.staff}`} value={category} onChange={(c) => go({ category: c })} options={[{ value: 'labor', label: w.labor }, { value: 'staff', label: w.staff }]} />
        {!fixed && list.length > 1 && <select aria-label={w.site} value={siteId} onChange={(e) => go({ site: e.target.value })}>{list.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select>}
        <span className="register-date">
          <button type="button" className="icon-btn" aria-label={w.before} title={w.before} onClick={() => go({ date: addDays(date, -1) })}><Icon name={lang === 'ur' ? 'ChevronRight' : 'ChevronLeft'} /></button>
          <input type="date" aria-label={w.date} value={date} max={today} onChange={(e) => e.target.value && go({ date: e.target.value })} />
          <button type="button" className="icon-btn" aria-label={w.after} title={w.after} disabled={date >= today} onClick={() => go({ date: addDays(date, 1) })}><Icon name={lang === 'ur' ? 'ChevronLeft' : 'ChevronRight'} /></button>
        </span>
        <strong className="register-day">{w.days[new Date(`${date}T00:00:00Z`).getUTCDay()]}</strong>
        {date !== today && <button type="button" className="btn small" onClick={() => go({ date: today })}>{w.today}</button>}
      </div>
      {elsewhere.length > 0 && <div className="alert warn register-unsaved no-print"><span>{w.alsoUnsaved}</span>{elsewhere.map((u) => (
        <button key={`${u.siteId}${u.date}${u.category}`} type="button" className="btn small" onClick={() => go({ site: u.siteId, date: u.date, category: u.category as EmployeeCategory })}>
          {[list.length > 1 && list.find((x) => x.id === u.siteId)?.name, fmt.date(u.date), w[u.category as EmployeeCategory]].filter(Boolean).join(', ')}
        </button>))}</div>}
      <PhoneNotes user={user} w={w} kept={s ? s.kept : sites.data?.kept} />
      {site?.mayEnter && !sites.data?.kept && <StillToSend siteId={siteId} date={date} category={category} w={w} onPick={(d, c) => go({ date: d, category: c })} />}
      {(sites.error || sheet.error) ? <Failed error={sites.error ?? sheet.error} w={w} notKept /> : !s ? <p className="table-note loading">{w.loading}</p>
        : s.kept && !mayEnterOffline(packOf(user), getToken()) ? <p className="alert warn" role="alert">{w.signInFirst}</p>
        : <Register key={`${s.site.id}${s.date}${s.category}`} sheet={s} user={user} userName={me!.user.name} w={w} lang={lang} />}
    </Speaks>
  );
}

/** Days of this site that are past their time and not submitted, the oldest first. */
function StillToSend({ siteId, date, category, w, onPick }: { siteId: string; date: string; category: EmployeeCategory; w: Words; onPick: (date: string, category: EmployeeCategory) => void }) {
  const fmt = useFormat();
  const data = useQuery({ queryKey: ['attendance', 'pending', 'register', siteId], queryFn: () => get<PendingPage>(`${PENDING}?due=overdue&siteId=${siteId}&pageSize=500`) }).data;
  const list = (data?.rows ?? []).filter((r) => r.state !== 'people' && (r.date !== date || r.category !== category)).reverse();
  if (!list.length) return null;
  return <div className="alert warn register-unsaved no-print"><span>{w.stillToSend}</span>
    {list.slice(0, 3).map((r) => <button key={r.id} type="button" className="btn small" onClick={() => onPick(r.date, r.category)}><bdi>{fmt.date(r.date)}</bdi>, {w[r.category]}</button>)}
    {list.length > 3 && <Link className="btn small" to={`/attendance/pending?due=overdue&site=${siteId}`}>{w.allOfThem}</Link>}</div>;
}

/** What went wrong, in the language of the page where a timekeeper can meet it: no signal, or somebody else on the same sheet. */
function Failed({ error, w, typed, notKept }: { error: unknown; w: Words; typed?: boolean; notKept?: boolean }) {
  const own = noConnection(error) ? (notKept ? w.notKept : typed ? w.noSignalKept : w.noSignal) : error instanceof ApiError && error.code === 'changed' ? w.stale : '';
  return own ? <div className="alert danger" role="alert">{own}</div> : <div lang="en" dir="ltr"><ErrorText error={error} /></div>;
}

function States({ s, w, here }: { s: Sheet; w: Words; here?: boolean }) {
  return <span className="register-states">
    {here && s.state !== 'submitted' && s.state !== 'frozen' ? <Badge tone="warn">{w.submittedHere}</Badge> : <Badge tone={s.state === 'frozen' ? 'ok' : s.state === 'submitted' ? 'neutral' : 'warn'}>{w.state[s.state]}</Badge>}
    {s.late && <Badge tone="warn">{w.late}</Badge>}
    {s.approval === 'waiting' && <Badge tone="warn">{w.waiting}</Badge>}
  </span>;
}

/** The first status of a meaning stands for it on the big buttons; every other one is under "Other". */
const MAIN: StatusMeaning[] = ['present', 'half', 'absent'];

function Register({ sheet: server, user, userName, w, lang }: { sheet: ShownSheet; user: string; userName: string; w: Words; lang: Language }) {
  const fmt = useFormat();
  const qc = useQueryClient();
  useOutbox(user); // shown again when marks wait or are sent
  // What waits on this phone is shown on the sheet. While anything waits, or the sheet is the copy kept on the phone, new marks wait too,
  // so they reach the server in the order they were made.
  const { sheet, waiting, submitted } = withWaiting(user, server);
  const viaPhone = !!server.kept || waiting.size > 0;
  const here = { user, siteId: sheet.site.id, date: sheet.date, category: sheet.category };
  const kept = readUnsaved(here);
  const [typed, setTyped] = useState<{ marks: Marks; version: number } | null>(kept ? { marks: kept.marks, version: kept.version } : null);
  const [find, setFind] = useState('');
  const [only, setOnly] = useState<'all' | 'missing'>('all');
  const [checked, setChecked] = useState(false);
  const [reason, setReason] = useState<string | null>(null);
  const [correcting, setCorrecting] = useState<string | null>(null);
  const wrong = sheet.people.find((p) => p.id === correcting);
  // What stopped the last press; it goes away by itself once it is put right.
  const [stopped, setStopped] = useState<'wrong' | 'missing' | null>(null);

  const open = !sheet.closed;
  // Somebody who joined the sheet since the marks were typed starts with what is saved for them.
  const marks: Marks = { ...marksOf(sheet), ...(open ? typed?.marks : undefined) };
  const edited = open ? changed(sheet, marks) : [];
  const name = (s: Sheet['statuses'][number]) => (lang === 'ur' && s.nameUr) || s.name;
  const write = (next: Marks) => {
    const version = typed?.version ?? sheet.version;
    setTyped({ marks: next, version });
    if (sheet.people.every((p) => next[p.id]?.statusId)) setOnly('all'); // nobody left to mark: back to everyone, for hours and notes
    if (changed(sheet, { ...marksOf(sheet), ...next }).length) keepUnsaved({ ...here, version, marks: next }); else keepUnsaved(here);
  };
  const forget = () => { setTyped(null); keepUnsaved(here); setChecked(false); setStopped(null); };
  const took = (s: Sheet) => { qc.setQueryData(sheetKey(here.siteId, here.date, here.category), s); void refreshKept(user, s); for (const k of ['pending', 'days', 'month']) void qc.invalidateQueries({ queryKey: ['attendance', k] }); forget(); setOnly('all'); };

  const onPhone = async (submit: boolean) => {
    await keepMarks(user, server, toSend(edited, marks), submit, userName);
    if (navigator.onLine && !server.kept) void sendWaiting(user);
    return null;
  };
  const save = useMutation({
    mutationFn: async (submit: boolean): Promise<Sheet | null> => {
      if (viaPhone) return onPhone(submit);
      try {
        return await put<Sheet>(REGISTER, { siteId: here.siteId, date: here.date, category: here.category, version: typed?.version ?? sheet.version, submit, entries: toSend(edited, marks) });
      } catch (e) { if (noConnection(e) && offlineMode() === 'full') return onPhone(submit); throw e; }
    },
    onSuccess: (s, submit) => {
      if (!s) { forget(); setOnly('all'); toast(submit ? w.submittedOnPhone : w.keptOnPhone); return; }
      took(s); toast(submit && sheet.state !== 'submitted' ? w.submitted : w.saved);
    },
  });
  const approve = useMutation({ mutationFn: () => post<Sheet>(`${REGISTER}/${sheet.id}/approve`, { version: sheet.version }), onSuccess: (s) => { took(s); toast('Approved.'); } });
  const reopen = useMutation({ mutationFn: (why: string) => post<Sheet>(`${REGISTER}/${sheet.id}/reopen`, { reason: why }), onSuccess: (s) => { took(s); setReason(null); } });
  const reload = () => { save.reset(); approve.reset(); forget(); void qc.invalidateQueries({ queryKey: sheetKey(here.siteId, here.date, here.category) }); };
  const busy = save.isPending || approve.isPending || reopen.isPending;

  const sum = totals(sheet, marks);
  const main = MAIN.flatMap((m) => sheet.statuses.find((s) => s.meaning === m) ?? []).filter((s) => s.meaning !== 'half' || sheet.people.some((p) => p.limits.half));
  const others = sheet.statuses.filter((s) => !main.includes(s));
  const problems = new Map(sheet.people.flatMap((p) => { const x = lineProblem(marks[p.id]!, p, sheet.statuses); return x ? [[p.id, w.problem[x](p.limits)] as const] : []; }));

  const off = new Set(sheet.people.map((p) => (p.day.kind === 'work' ? '' : p.day.kind === 'weekly' ? w.weekly : p.day.holiday ?? '')));
  const everyoneOff = off.size === 1 ? [...off][0] : '';
  const bulk = [...main.filter((s) => s.meaning !== 'half'), ...(everyoneOff ? sheet.statuses.filter((s) => s.meaning === 'holiday').slice(0, 1) : [])];
  const markAll = async (s: Sheet['statuses'][number]) => {
    const all = !sum.missing;
    if (all && !(await askConfirm({ text: <Say lang={lang}>{w.setAll(name(s))}</Say>, ok: w.yes, cancel: w.cancel }))) return;
    write(Object.fromEntries(sheet.people.map((p) => { const m = marks[p.id]!; return [p.id, (all || !m.statusId) && !p.leave?.fixed ? withStatus(m, s, p.limits) : m]; })));
  };

  const note = stopped === 'wrong' && problems.size ? w.wrong : stopped === 'missing' && sum.missing ? w.unmarked(sum.missing) : '';
  const saveDraft = () => { setStopped(null); if (problems.size) { setChecked(true); setStopped('wrong'); return; } save.mutate(sheet.state === 'submitted'); };
  const submit = async () => {
    setStopped(null);
    if (problems.size) { setChecked(true); setStopped('wrong'); return; }
    if (sum.missing) { setOnly('missing'); setFind(''); setStopped('missing'); return; }
    const then = sheet.lockRule.when === 'hours' ? w.thenHours(Number(sheet.lockRule.hours)) : sheet.lockRule.when === 'approval' ? w.thenApproval : w.thenLocked;
    const text = <Say lang={lang}>{w.askSubmit(sheet.people.length, fmt.date(sheet.date))}<br />{sum.by.map((b) => `${name(b.status)}: ${b.count}`).join(', ')}{sum.overtime > 0 && `, ${w.overtimeSum(sum.overtime)}`}<br />{then}</Say>;
    if (await askConfirm({ text, ok: w.submit, cancel: w.cancel })) save.mutate(true);
  };

  const q = find.trim().toLowerCase();
  const shown = sheet.people.filter((p) => (only === 'all' || !open || !marks[p.id]!.statusId) && (!q || `${p.name} ${p.number} ${p.designation}`.toLowerCase().includes(q)));
  const moment = (local: string) => `${fmt.date(local.slice(0, 10))} ${local.slice(11)}`;
  const info = about(sheet, w, moment, fmt.dateTime);
  const failed = save.error ?? approve.error, stale = failed instanceof ApiError && failed.code === 'changed';

  return (
    <>
      <PrintHead title={`Attendance, ${sheet.category === 'labor' ? 'labor' : 'staff'}`} details={[[sheet.site.name, sheet.site.project].filter(Boolean).join(', '), `${WORDS.en.days[new Date(`${sheet.date}T00:00:00Z`).getUTCDay()]} ${fmt.date(sheet.date)}`,
        WORDS.en.state[sheet.state] + (sheet.late ? ', late' : ''), sheet.submittedBy && sheet.submittedAt && WORDS.en.by(sheet.submittedBy, fmt.dateTime(sheet.submittedAt)), sheet.approvedBy && WORDS.en.approved(sheet.approvedBy), edited.length > 0 && 'With marks that are not saved yet']} />
      {info && <p className={`register-info no-print${info.warn ? ' alert warn' : ''}`}>{info.text}</p>}
      {open && everyoneOff && <p className="register-info no-print alert warn">{w.everyoneOff(everyoneOff)}</p>}
      {sheet.mayApprove && <div className="alert warn no-print"><span>{sheet.needsOther ? 'You submitted this sheet yourself, so someone else must approve it.' : 'This sheet waits for your approval.'}</span>
        {!sheet.needsOther && <button type="button" className="btn primary small" disabled={busy || edited.length > 0} onClick={() => approve.mutate()}>Approve</button>}</div>}
      {sheet.people.length > 0 && <div className="register-tools no-print">
        {open && <span className="register-all">{bulk.map((s) => <button key={s.id} type="button" className="btn" disabled={busy} onClick={() => void markAll(s)}>{(sum.missing && sum.missing < sheet.people.length ? w.rest : w.all)(name(s))}</button>)}</span>}
        <span className="filter"><Icon name="Search" size={16} /><input placeholder={w.find} aria-label={w.find} value={find} onChange={(e) => setFind(e.target.value)} /></span>
        {open && <Segmented label={w.onlyMissing} value={only} onChange={setOnly} options={[{ value: 'all', label: w.everyone }, { value: 'missing', label: w.onlyMissing }]} />}
        {sheet.mayReopen && <button type="button" className="btn" disabled={busy} onClick={() => { reopen.reset(); setReason(''); }}><Icon name="LockOpen" size={16} />Open again</button>}
      </div>}

      {sheet.people.length > 0 && <ul className="register no-print">
        {shown.map((p) => <Line key={p.id} p={p} mark={marks[p.id]!} sheet={sheet} open={open && !p.leave?.fixed} main={main} others={others} w={w} name={name} showDay={!everyoneOff} waits={waiting.has(p.id)} problem={checked || marks[p.id]!.hours || marks[p.id]!.overtime ? problems.get(p.id) : undefined}
          onCorrect={sheet.correct === 'no' || p.correction === 'pending' || p.leave?.fixed ? undefined : () => setCorrecting(p.id)} onChange={(m) => write({ ...marks, [p.id]: m })} />)}
      </ul>}
      <div className="no-print"><TableState empty={sheet.people.length > 0 && !shown.length} emptyText={only === 'missing' && !q ? w.missing(0) : w.nobodyFound} /></div>
      <Paper sheet={sheet} marks={marks} />

      {failed ? <div className="no-print"><Failed error={failed} w={w} typed />{stale && <button type="button" className="btn" onClick={reload}>{w.reload}</button>}</div> : null}
      {sheet.people.length > 0 && <div className="form-actions sticky register-foot no-print">
        <div className="register-sum">
          {note ? <strong className="register-note" role="alert">{note}</strong> : <>
            {sum.by.map((b) => <span key={b.status.id}><strong>{b.count}</strong> {name(b.status)}</span>)}
            {sum.overtime > 0 && <span>{w.overtimeSum(sum.overtime)}</span>}
            {sum.missing > 0 && <span className="register-missing">{w.missing(sum.missing)}</span>}
          </>}
        </div>
        {open && edited.length > 0 && <button type="button" className="btn ghost" disabled={busy} onClick={forget}>{w.discard}</button>}
        {open && (sheet.state === 'submitted' || submitted
          ? <button type="button" className="btn primary" disabled={busy || !edited.length} onClick={() => void submit()}>{busy ? w.saving : w.saveChanges}</button>
          : <><button type="button" className="btn" disabled={busy || !edited.length} onClick={saveDraft}>{w.save}</button>
            <button type="button" className="btn primary" disabled={busy} onClick={() => void submit()}>{busy ? w.saving : w.submit}</button></>)}
      </div>}

      {wrong && <CorrectionForm key={wrong.id} sheet={sheet} p={wrong} w={w} lang={lang} main={main} others={others} name={name} onClose={() => setCorrecting(null)} />}
      <FormDialog open={reason !== null} onClose={() => setReason(null)} title="Open this sheet again" subtitle={`${sheet.site.name}, ${fmt.date(sheet.date)}. It becomes a draft, which the timekeeper can change and must submit again.`} submitLabel="Open again" doneText="The sheet is open again."
        busy={reopen.isPending} error={reopen.error} onSubmit={() => reason !== null && reopen.mutate(reason)}>
        <Field label="Reason" needed><input value={reason ?? ''} maxLength={250} onChange={(e) => setReason(e.target.value)} /></Field>
      </FormDialog>
    </>
  );
}

const Say = ({ lang, children }: { lang: Language; children: ReactNode }) => <span dir={lang === 'ur' ? 'rtl' : undefined} lang={lang} style={{ display: 'block' }}>{children}</span>;

/** One sentence on where the sheet stands and until when it can be entered. */
function about(s: Sheet, w: Words, local: (t: string) => string, moment: (iso: string) => string): { text: string; warn?: boolean } | null {
  const by = s.submittedBy && s.submittedAt ? w.by(s.submittedBy, moment(s.submittedAt)) : '';
  if (s.state === 'frozen') return { text: [by, s.approvedBy && w.approved(s.approvedBy), s.correct !== 'no' && !s.mayReopen && w.askHr].filter(Boolean).join(' ') };
  if (s.state === 'submitted') return { text: [by, !s.closed && (s.lockedAt ? w.locksAt(moment(s.lockedAt)) : w.openUntilApproved)].filter(Boolean).join(' ') };
  if (s.closed) return { text: w.closed[s.closed], warn: s.closed === 'late' };
  if (s.reopened) return { text: w.reopened, warn: true };
  return s.pastDeadline ? { text: w.lateNow[s.lateRule], warn: true } : { text: w.until(local(s.deadline)) };
}

type Status = Sheet['statuses'][number];
function Line({ p, mark, sheet, open, main, others, w, name, showDay, waits, problem, onCorrect, onChange }: {
  p: SheetPerson; mark: Mark; sheet: Sheet; open: boolean; main: Status[]; others: Status[]; w: Words; name: (s: Status) => string; showDay: boolean; waits?: boolean; problem?: string; onCorrect?: () => void; onChange: (m: Mark) => void;
}) {
  const fmt = useFormat();
  const [noting, setNoting] = useState(false);
  const status = sheet.statuses.find((s) => s.id === mark.statusId);
  const works = !!status && atWork(status.meaning);
  const day = showDay && p.day.kind !== 'work' ? (p.day.kind === 'weekly' ? w.weekly : p.day.holiday) : '';
  return (
    <li className={`register-line${open ? '' : ' closed'}${status ? ` is-${status.meaning}` : open ? ' unmarked' : ''}${problem ? ' wrong' : ''}`} aria-label={p.name}>
      <div className="register-who">
        <bdi className="cell-main">{p.name}</bdi>
        <span className="cell-sub"><bdi>{p.number}</bdi> · <bdi>{p.designation}</bdi>{p.wage != null && <> · <bdi title={w.wage}>{fmt.symbol} {fmt.money(p.wage)}</bdi></>}</span>
        {day && <Badge tone="warn">{day}</Badge>}
        {waits && <Badge tone="warn">{w.notSent}</Badge>}
        {p.leave && <Badge tone="neutral">{p.leave.medical ? (p.leave.fixed && !sheet.closed ? w.onMedicalFixed : w.onMedical) : p.leave.fixed && !sheet.closed ? w.onLeaveFixed : w.onLeave}</Badge>}
        {p.correction && (!open || p.correction === 'pending') && <Badge tone={p.correction === 'pending' ? 'warn' : 'neutral'}>{p.correction === 'pending' ? w.correctWaits : w.corrected}</Badge>}
      </div>
      {open ? <>
        <MarkButtons p={p} mark={mark} main={main} others={others} w={w} name={name} onChange={onChange} />
        <WorkBoxes p={p} mark={mark} statuses={sheet.statuses} w={w} onChange={onChange} />
        {noting || mark.remarks
          ? <input className="register-note-box" aria-label={w.note} placeholder={w.note} dir="auto" maxLength={200} autoFocus={noting && !mark.remarks} value={mark.remarks} onBlur={() => setNoting(false)} onChange={(e) => { setNoting(true); onChange({ ...mark, remarks: e.target.value }); }} />
          : <button type="button" className="icon-btn register-note-btn" aria-label={`${w.addNote}: ${p.name}`} title={w.addNote} disabled={!status} onClick={() => setNoting(true)}><Icon name="Pencil" size={16} /></button>}
        {problem && <p className="field-error register-problem">{problem}</p>}
      </> : <>
        <div className="register-marks">{status ? <span className={`mark-chip ${status.meaning}`}>{name(status)}</span> : <span className="muted">-</span>}</div>
        <div className="register-work">
          {works && <span>{w.hours}: {mark.hours}</span>}
          {p.entry && p.entry.overtime > 0 && <span>{w.overtime}: {mark.overtime}{w.ot[p.entry.overtimeStatus] && <> <span className="cell-sub">{w.ot[p.entry.overtimeStatus]}{p.entry.overtimeNote && <>: <bdi>{p.entry.overtimeNote}</bdi></>}</span></>}</span>}
        </div>
        <span className="register-said" dir="auto">{mark.remarks}</span>
        {onCorrect && <button type="button" className="btn small register-correct" aria-label={`${w.correct}: ${p.name}`} onClick={onCorrect}><Icon name="ClipboardPen" size={15} />{w.correct}</button>}
      </>}
    </li>
  );
}

/** The register as a plain table, in English: only for paper, PDF and email. */
function Paper({ sheet, marks }: { sheet: Sheet; marks: Marks }) {
  const fmt = useFormat();
  const sum = totals(sheet, marks);
  return (
    <div className="print-only">
      <table className="grid">
        <thead><tr><th>No.</th><th>Number</th><th>Name</th><th>Work</th>{sheet.showWage && <th className="num">Daily wage</th>}<th>Status</th><th className="num">Hours</th><th className="num">Overtime</th><th>Note</th></tr></thead>
        <tbody>{sheet.people.map((p, i) => {
          const m = marks[p.id]!;
          return <tr key={p.id}><td>{i + 1}</td><td>{p.number}</td><td>{p.name}</td><td>{p.designation}</td>{sheet.showWage && <td className="num">{p.wage == null ? '' : fmt.money(p.wage)}</td>}
            <td>{sheet.statuses.find((s) => s.id === m.statusId)?.name ?? ''}</td><td className="num">{m.hours}</td><td className="num">{m.overtime}</td><td>{m.remarks}</td></tr>;
        })}</tbody>
      </table>
      <p>{[...sum.by.map((b) => `${b.status.name}: ${b.count}`), sum.overtime > 0 && `Overtime: ${sum.overtime} hours`, sum.missing > 0 && `Not marked: ${sum.missing}`].filter(Boolean).join(' · ')}</p>
    </div>
  );
}

const excel = (s: Sheet, date: string) => [
  ['Site', 'Date', 'Number', 'Name', 'Work', ...(s.showWage ? ['Daily wage'] : []), 'Mark', 'Status', 'Hours', 'Overtime', 'Overtime approval', 'Note'],
  ...s.people.map((p) => {
    const st = s.statuses.find((x) => x.id === p.entry?.statusId);
    return [s.site.name, date, p.number, p.name, p.designation, ...(s.showWage ? [p.wage ?? ''] : []), st?.code ?? '', st?.name ?? '', p.entry?.hours ?? '', p.entry?.overtime ?? '', p.entry ? WORDS.en.ot[p.entry.overtimeStatus] : '', p.entry?.remarks ?? ''];
  }),
];
