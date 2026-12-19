import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { addDays, can, cleanRule, payPeriod, ruleFor, WEEKDAYS, type EmployeeCategory, type RuleDef, type RuleField, type RuleScope, type RuleValue } from '@wfp/shared';
import { useState, type ReactNode } from 'react';
import { ChoiceGrid, Field, FormDialog, FormGrid, FormSection, Segmented, Toggle } from '@/components/ui';
import { get, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { EMPLOYEES, type EmployeePage, type EmployeeRow } from '@/lib/employees';
import { useFormat } from '@/lib/format';
import { askedFields, atSite, firstDay, inForce, RULES_URL, SCOPE_WORDS, stayAsTheyAre, toDraft, type Draft, type RuleBook } from '@/lib/rules';

/** A new value for a rule: for whom, from which day, and why. The old value ends the day before and stays in the history. */
export function RuleForm({ book: b, def: d, onClose }: { book: RuleBook; def: RuleDef; onClose: () => void }) {
  const { me } = useAuth();
  const fmt = useFormat();
  const qc = useQueryClient();
  const may = (s: RuleScope) => d.scopes.includes(s) && (s === 'company' ? b.mayChangeCompany : s === 'project' ? b.projects.some((p) => p.mayChange)
    : b.sites.some((p) => p.mayChange) && (s === 'site' || (!!me && can(me, 'employees'))));
  const scopes = (['company', 'project', 'site', 'employee'] as const).filter(may);
  const [scope, setScope] = useState<RuleScope>(scopes[0] ?? 'company');
  const [scopeId, setScopeId] = useState('');
  const [person, setPerson] = useState<EmployeeRow | null>(null);
  const [category, setCategory] = useState<EmployeeCategory | ''>('');
  const [from, setFrom] = useState(() => firstDay(b, d));
  const [temporary, setTemporary] = useState(false);
  const [to, setTo] = useState('');
  const [reason, setReason] = useState('');
  const [typed, setTyped] = useState<Draft | null>(null); // null: still the value that counts now
  const [missing, setMissing] = useState('');

  const place = scope === 'site' ? atSite(b, scopeId) : scope === 'employee' ? atSite(b, person?.site.id ?? '') : scope === 'project' ? { projectId: scopeId } : {};
  const who = (c: EmployeeCategory) => ({ ...place, category: c, employeeId: person?.id });
  const only = d.category ?? person?.category ?? (category || undefined);
  const valueOf = (c: EmployeeCategory) => ruleFor(inForce(b.rows), d.key, who(c), from || b.today).value;
  const now = valueOf(only ?? 'labor');
  const says = only ? d.say(now) : d.say(now) === d.say(valueOf('staff')) ? d.say(now) : `Labor: ${d.say(now)}. Staff: ${d.say(valueOf('staff'))}`;
  const draft = typed ?? toDraft(d, now);
  const cleaned = cleanRule(d, draft);
  const places = (scope === 'project' ? b.projects : b.sites).filter((p) => p.mayChange);
  const stays = stayAsTheyAre(b, d.key, scope, scopeId, person ? '' : category, from);

  const save = useMutation({
    mutationFn: () => post(RULES_URL, { key: d.key, scope, scopeId: scope === 'company' ? null : scopeId, category: d.category || person ? null : category || null, value: draft, from, to: temporary ? to : null, reason }),
    onSuccess: () => { void qc.invalidateQueries({ queryKey: ['rules'] }); onClose(); },
  });
  const submit = () => {
    const problem = scope !== 'company' && !scopeId ? `Pick a ${scope === 'employee' ? 'person' : scope}.` : cleaned.error ?? (!from ? 'Pick the first day.' : temporary && !to ? 'Pick the last day.' : !reason.trim() ? 'Enter the reason.' : '');
    setMissing(problem);
    if (!problem) save.mutate();
  };
  const pickScope = (s: RuleScope) => { setScope(s); setScopeId(''); setPerson(null); setCategory(''); setTyped(null); };

  return (
    <FormDialog open size="lg" title="Change the rule" subtitle={d.question} onClose={onClose} onSubmit={submit} busy={save.isPending} error={missing ? new Error(missing) : save.error}>
      {(scopes.length > 1 || !d.category) && (
        <FormSection title="For whom">
          <FormGrid>
            {scopes.length > 1 && <Field label="Counts for"><select value={scope} onChange={(e) => pickScope(e.target.value as RuleScope)}>{scopes.map((s) => <option key={s} value={s}>{SCOPE_WORDS[s]}</option>)}</select></Field>}
            {(scope === 'project' || scope === 'site') && <Field label={scope === 'project' ? 'Project' : 'Site'}>
              <select value={scopeId} onChange={(e) => { setScopeId(e.target.value); setTyped(null); }}><option value="">Pick one</option>{places.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>}
            {scope === 'employee' && <PersonPicker category={d.category} person={person} onPick={(e) => { setPerson(e); setScopeId(e?.id ?? ''); setTyped(null); }} allowed={places.map((p) => p.id)} />}
            {scope !== 'employee' && !d.category && <Field label="Labor or staff">
              <select value={category} onChange={(e) => { setCategory(e.target.value as EmployeeCategory | ''); setTyped(null); }}><option value="">Everybody</option><option value="labor">Labor only</option><option value="staff">Staff only</option></select></Field>}
          </FormGrid>
        </FormSection>
      )}
      <FormSection title="New value" description={`Without this change: ${says}`}>
        <FormGrid>{askedFields(d, draft).map((f) => <RuleBox key={f.key} field={f} value={draft[f.key]!} onChange={(v) => setTyped({ ...draft, [f.key]: v })} />)}</FormGrid>
        {d.key.endsWith('.schedule') && cleaned.value && from && <p className="muted small">Pay periods: {periods(cleaned.value, from).map((p) => `${fmt.date(p.from)} to ${fmt.date(p.to)}`).join(' · ')}</p>}
      </FormSection>
      <FormSection title="From when" description={d.timing === 'period' ? 'This rule is read once for each pay period: a change counts from the first pay period that starts on or after the first day.' : 'It counts for each day of attendance from the first day on. Earlier days keep the old value.'}>
        <FormGrid>
          <Field label="First day"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
          {!d.noEnd && <Box label="For a time only"><Toggle checked={temporary} onChange={setTemporary} text={temporary ? 'Yes, then the old value comes back' : 'No, until it is changed again'} /></Box>}
          {temporary && <Field label="Last day"><input type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} /></Field>}
          <Field label="Reason" span="full"><input value={reason} maxLength={250} onChange={(e) => setReason(e.target.value)} /></Field>
        </FormGrid>
      </FormSection>
      {stays.length > 0 && <p className="rule-stays muted small">These keep their own value: {[...new Set(stays.map((r) => r.place + (r.category && !d.category ? ` (${r.category})` : '')))].slice(0, 8).join(', ')}. Change or end those separately.</p>}
    </FormDialog>
  );
}

/** The first pay periods that follow from a schedule, so nobody has to work them out. */
function periods(schedule: RuleValue, from: string) {
  const list = [payPeriod(schedule, from)];
  while (list.length < 3) list.push(payPeriod(schedule, addDays(list.at(-1)!.to, 1)));
  return list;
}

/** A name over something that is not one box (buttons): a real label would press the first button. */
const Box = ({ label, full, children }: { label: string; full?: boolean; children: ReactNode }) => (
  <div className="field" role="group" aria-label={label} style={full ? { gridColumn: '1 / -1' } : undefined}><span className="field-label">{label}</span>{children}</div>
);

function RuleBox({ field: f, value, onChange }: { field: RuleField; value: Draft[string]; onChange: (v: Draft[string]) => void }) {
  if (f.type === 'yesno') return <Box label={f.label}><Segmented label={f.label} value={value ? 'yes' : 'no'} onChange={(v) => onChange(v === 'yes')} options={[{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }]} /></Box>;
  if (f.type === 'days') return <Box label={f.label} full><ChoiceGrid cols={4} options={WEEKDAYS.map((label, i) => ({ value: String(i), label }))} selected={(value as number[]).map(String)} onChange={(v) => onChange(v.map(Number).sort())} /></Box>;
  if (f.type === 'choice') return <Field label={f.label}><select value={String(value)} onChange={(e) => onChange(e.target.value)}>{f.options!.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}</select></Field>;
  const input = { value: String(value), onChange: (e: { target: { value: string } }) => onChange(e.target.value) };
  if (f.type === 'time' || f.type === 'date') return <Field label={f.label}><input type={f.type} {...input} /></Field>;
  return <Field label={f.label} hint={f.type === 'monthDays' ? 'Like 1, 11, 21' : f.unit === f.label.toLowerCase() ? undefined : f.unit}><input inputMode={f.type === 'number' ? 'decimal' : undefined} {...input} /></Field>;
}

function PersonPicker({ category, person, onPick, allowed }: { category?: EmployeeCategory; person: EmployeeRow | null; onPick: (e: EmployeeRow | null) => void; allowed: string[] }) {
  const [find, setFind] = useState('');
  const q = find.trim();
  const list = useQuery({
    queryKey: ['employees', 'pick', category ?? '', q], enabled: q.length > 1 && !person, placeholderData: keepPreviousData,
    queryFn: () => get<EmployeePage>(`${EMPLOYEES}?${new URLSearchParams({ category: category ?? '', q, pageSize: '20' })}`),
  });
  if (person) {
    return <Box label="Person"><div className="picked-person"><span>{person.name} <span className="muted">{person.number}, {person.site.name}</span></span>
      <button type="button" className="link" onClick={() => { setFind(''); onPick(null); }}>Pick someone else</button></div></Box>;
  }
  const rows = (list.data?.rows ?? []).filter((e) => allowed.includes(e.site.id));
  return (
    <div className="field">
      <Field label="Person"><input value={find} onChange={(e) => setFind(e.target.value)} placeholder="Name or number" /></Field>
      {q.length > 1 && (
        <div className="person-hits">
          {rows.slice(0, 8).map((e) => <button key={e.id} type="button" onClick={() => onPick(e)}><span>{e.name}</span><span className="cell-sub">{e.number} · {e.designation.name} · {e.site.name}</span></button>)}
          {!rows.length && !list.isFetching && <p className="muted small">Nobody found.</p>}
        </div>
      )}
    </div>
  );
}
