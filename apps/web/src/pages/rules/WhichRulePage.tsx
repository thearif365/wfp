import { useQuery } from '@tanstack/react-query';
import { RULE_SECTIONS, ruleDef, type DayKind, type EmployeeCategory, type RuleDef } from '@wfp/shared';
import { Fragment, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Icon } from '@/components/Icon';
import { PersonPicker } from '@/components/PersonPicker';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Field, PageHeader, TableState } from '@/components/ui';
import { get } from '@/lib/api';
import { weekday } from '@/lib/calendar';
import { useFormat } from '@/lib/format';
import { RULES_URL, type PersonRules, type RuleSource } from '@/lib/rules';

const NAMES: Record<EmployeeCategory, string> = { labor: 'labor', staff: 'staff' };

/** Setup → Which Rule Applies?: pick a person and a day, and see every rule as it counts for them and where it comes from. */
export function WhichRulePage() {
  const fmt = useFormat();
  const [params, setParams] = useSearchParams();
  const id = params.get('person') ?? '', date = params.get('date') || fmt.today();
  const [find, setFind] = useState('');
  const [show, setShow] = useState<'all' | 'own'>('all');
  const go = (p: { person?: string; date?: string }) => setParams((x) => { const n = new URLSearchParams(x); for (const [k, v] of Object.entries(p)) if (v) n.set(k, v); else n.delete(k); return n; }, { replace: true });
  const data = useQuery({ queryKey: ['rules', 'person', id, date], enabled: !!id, queryFn: () => get<PersonRules>(`${RULES_URL}/person/${id}?date=${date}`), placeholderData: (old) => (old?.person.id === id ? old : undefined) });
  const b = id ? data.data : undefined;

  const q = find.trim().toLowerCase();
  const lines = (b?.rules ?? []).flatMap((r) => { const d = ruleDef(r.key); return d ? [{ d, r, ...words(d, r) }] : []; })
    .filter(({ d, r, value, source }) => (show === 'all' || (r.from && r.from.scope !== 'company') || r.hidden) && (!q || `${d.question} ${d.section} ${value} ${source}`.toLowerCase().includes(q)));
  const readOn = (d: RuleDef, on: string) => (d.timing === 'period' ? `Read on ${fmt.date(on)}, for the whole pay period` : '');
  const since = (s: RuleSource) => [`from ${fmt.date(s.from)}${s.to ? ` to ${fmt.date(s.to)}` : ''}`, s.reason, s.by && `set by ${s.by}`, s.decidedBy && s.decidedBy !== s.by && `approved by ${s.decidedBy}`].filter(Boolean).join(' · ');
  const where = b && [b.site, b.project].filter(Boolean).join(', ');
  const day = b?.day ? `${weekday(date)}, ${dayWords(b.day)}` : weekday(date);

  const excel = () => [
    ['Person', 'Number', 'Day', 'Site', 'Section', 'Rule', 'Value', 'Comes from', 'First day', 'Last day', 'Reason', 'Set by', 'Approved by', 'Read on', 'Stands above'],
    ...lines.map(({ d, r, value, source }) => [b!.person.name, b!.person.number, fmt.date(date), where ?? '', d.section, d.question, value, source, r.from ? fmt.date(r.from.from) : '', r.from?.to ? fmt.date(r.from.to) : '',
      r.from?.reason ?? '', r.from?.by ?? '', r.from?.decidedBy ?? '', fmt.date(r.on), above(d, r)]),
  ];

  return (
    <div className="report-page">
      <PageHeader wideTitle title="Which Rule Applies?" subtitle="Pick a person and a day to see every rule as it counts for them, and where it comes from."
        actions={<ExportButtons name={b ? `Rules for ${b.person.name}` : 'Rules'} disabled={!lines.length} rows={excel} />} />
      <PrintHead title="Which rule applies?" details={[b && `${b.person.name} (${b.person.number})`, `${weekday(date)} ${fmt.date(date)}`, where, show === 'own' && 'only other than the whole company', q && `Filter: ${find.trim()}`]} />
      <div className="which-who panel no-print">
        <PersonPicker person={b ? { ...b.person, site: { name: b.person.site } } : null} onPick={(e) => go({ person: e?.id ?? '' })} />
        <Field label="Day"><input type="date" value={date} onChange={(e) => e.target.value && go({ date: e.target.value })} /></Field>
      </div>
      {b?.working && <div className="rule-now">
        <div><span className="cell-sub">Site on that day</span><strong>{b.site}</strong>{b.project && <span className="cell-sub">{b.project}</span>}</div>
        <div><span className="cell-sub">{fmt.date(date)}</span><strong>{day}</strong></div>
      </div>}
      {b && !b.working && <p className="alert warn">{b.person.name} was not working on {fmt.date(date)}. {date < b.person.firstDay ? `Their first day is ${fmt.date(b.person.firstDay)}.`
        : b.person.lastDay && date > b.person.lastDay ? `Their last day was ${fmt.date(b.person.lastDay)}.` : 'They were away between two times of work.'}</p>}
      {!!b?.rules.length && <div className="list-bar no-print">
        <span className="filter"><Icon name="Search" size={16} /><input placeholder="Filter this list" value={find} onChange={(e) => setFind(e.target.value)} /></span>
        <select aria-label="Show" value={show} onChange={(e) => setShow(e.target.value as 'all' | 'own')}><option value="all">All rules</option><option value="own">Only what differs from the company</option></select>
        <span className="list-count">{lines.length} {lines.length === 1 ? 'rule' : 'rules'}</span>
      </div>}
      {(!id || data.isLoading || data.error || b?.working) && <div className="table-wrap table-scroll">
        {lines.length > 0 && <table className="grid phone-cards rules which">
          <thead><tr><th>Rule</th><th>Value</th><th>Comes from</th></tr></thead>
          <tbody>
            {RULE_SECTIONS.map((s) => {
              const inside = lines.filter((l) => l.d.section === s);
              return inside.length > 0 && (
                <Fragment key={s}>
                  <tr className="group-row"><td colSpan={3} className="card-title">{s}</td></tr>
                  {inside.map(({ d, r, value, source }) => (
                    <tr key={d.key}>
                      <td className="card-title"><Link className="cell-main" to={`/rules/${d.key}`}>{d.question}</Link></td>
                      <td data-label="Value">{r.hidden ? <span className="muted">{value}</span> : <strong>{value}</strong>}</td>
                      <td data-label="Comes from">{source}
                        {r.from && <div className="cell-sub">{since(r.from)}</div>}
                        {readOn(d, r.on) && <div className="cell-sub">{readOn(d, r.on)}</div>}
                        {r.above.length > 0 && <div className="cell-sub">Stands above: {above(d, r)}</div>}
                      </td>
                    </tr>
                  ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>}
        <TableState loading={!!id && data.isLoading} error={data.error} empty={!lines.length && !data.isLoading} emptyText={!id ? 'Pick a person first.' : 'No rules match.'} />
      </div>}
    </div>
  );
}

type Line = PersonRules['rules'][number];
const placeWords = (d: RuleDef, s: { place: string; category: EmployeeCategory | null }) => s.place + (s.category && !d.category ? `, ${NAMES[s.category]} only` : '');
function words(d: RuleDef, r: Line) {
  if (r.hidden) return { value: 'Not shown', source: 'Another site, which you may not see' };
  return { value: d.say(r.value!), source: r.from ? placeWords(d, r.from) : 'Starting value' };
}
const above = (d: RuleDef, r: Line) => r.above.map((x) => `${placeWords(d, x)}: ${d.say(x.value)}`).join('; ');
function dayWords(k: DayKind) {
  if (k.kind === 'work') return 'a working day';
  return `${k.kind === 'weekly' ? 'the weekly holiday' : k.holiday} (${k.paid === 'around' ? 'paid if present before and after' : k.paid ? 'paid' : 'not paid'})`;
}
