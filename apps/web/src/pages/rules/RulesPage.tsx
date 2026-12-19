import { RULE_SECTIONS, RULES, ruleCategories, ruleDef, ruleFor, scopeOf, type EmployeeCategory, type RuleDef } from '@wfp/shared';
import { Fragment, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '@/components/Icon';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { ListHeader, TableState } from '@/components/ui';
import { useFormat } from '@/lib/format';
import { atSite, inForce, nextChange, rowState, useRules, type RuleBook } from '@/lib/rules';
import { filterSite, useWorkSite } from '@/lib/workSite';

const BOTH: EmployeeCategory[] = ['labor', 'staff'];
const NAMES = { labor: 'Labor', staff: 'Staff' };

/** Setup → HR and Payroll Rules: every rule with its value today, for the whole company or one site. */
export function RulesPage() {
  const fmt = useFormat();
  const data = useRules();
  const [work] = useWorkSite();
  const [find, setFind] = useState('');
  const [section, setSection] = useState('');
  const [site, setSite] = useState('');
  const b = data.data;
  const scoped = filterSite(b?.sites ?? [], work);
  const siteId = scoped || site;
  const siteName = b?.sites.find((s) => s.id === siteId)?.name;

  const lines = b ? RULES.map((d) => ({ d, ...lineOf(b, d, siteId) })) : [];
  const q = find.trim().toLowerCase();
  const shown = lines.filter(({ d, cells }) => (!section || d.section === section) && (!q || [d.question, d.section, d.help, ...BOTH.map((c) => cells[c]?.text)].join(' ').toLowerCase().includes(q)));

  const waiting = b?.requests.filter((r) => r.status === 'pending') ?? [];
  const excel = () => [
    ['Section', 'Rule', ...BOTH.flatMap((c) => [NAMES[c], `${NAMES[c]} set for`, `${NAMES[c]} next value`, `${NAMES[c]} changes on`]), 'Places and people with their own value'],
    ...shown.map(({ d, cells, others }) => [d.section, d.question, ...BOTH.flatMap((c) => { const x = cells[c]; return [x?.text ?? '', x?.set ?? '', x?.next?.text ?? '', x?.next ? fmt.date(x.next.from) : '']; }), others]),
  ];

  return (
    <div className="report-page">
      <ListHeader title="HR and Payroll Rules" subtitle={siteName ? `What counts today at ${siteName}. Open a rule to change it.` : 'What counts today in the whole company. Open a rule to change it.'} search={find} onSearch={setFind}
        tools={<ExportButtons disabled={!shown.length} rows={excel} />}
        filters={<>
          <select aria-label="Section" value={section} onChange={(e) => setSection(e.target.value)}>
            <option value="">All sections</option>{RULE_SECTIONS.map((s) => <option key={s}>{s}</option>)}
          </select>
          {!scoped && !!b?.sites.length && (
            <select aria-label="Show the rules for" value={site} onChange={(e) => setSite(e.target.value)}>
              <option value="">Whole company</option>{b.sites.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          )}
          {b && <span className="list-count">{shown.length} {shown.length === 1 ? 'rule' : 'rules'}</span>}
        </>} />
      <PrintHead title="HR and Payroll Rules" details={[siteName ?? 'Whole company', b && `on ${fmt.date(b.today)}`, section, q && `Filter: ${find.trim()}`]} />
      {waiting.length > 0 && (
        <section className="rules-wait no-print" aria-label="Waiting for approval">
          <h2><Icon name="CircleAlert" size={16} />Waiting for approval</h2>
          <ul>{waiting.map((r) => {
            const d = ruleDef(r.key)!;
            return <li key={r.id}><Link to={`/rules/${r.key}`}>{d.question}</Link><span className="muted small">{r.place}{r.category && !d.category ? `, ${r.category} only` : ''}: {r.action === 'set' ? d.say(r.value) : r.action === 'end' ? 'end the rule' : 'remove the planned change'} · asked by {r.by}, {fmt.dayOf(r.at)}</span></li>;
          })}</ul>
        </section>
      )}
      <div className="table-wrap table-scroll">
        <table className="grid phone-cards rules">
          <thead><tr><th>Rule</th><th>Labor</th><th>Staff</th><th>Own values</th></tr></thead>
          <tbody>
            {RULE_SECTIONS.map((s) => {
              const inside = shown.filter((l) => l.d.section === s);
              return inside.length > 0 && (
                <Fragment key={s}>
                  <tr className="group-row"><td colSpan={4} className="card-title">{s}</td></tr>
                  {inside.map(({ d, cells, others }) => (
                    <tr key={d.key}>
                      <td className="card-title"><Link className="cell-main" to={`/rules/${d.key}`}>{d.question}</Link></td>
                      {BOTH.map((c) => {
                        const x = cells[c];
                        return (
                          <td key={c} data-label={NAMES[c]} className={x ? undefined : 'card-hide'}>
                            {x ? <>{x.text}{x.set && <div className="cell-sub">Set for {x.set}</div>}{x.next && <div className="cell-sub">From {fmt.date(x.next.from)}: {x.next.text}</div>}</> : <span className="muted">-</span>}
                          </td>
                        );
                      })}
                      <td data-label="Own values" className={others ? undefined : 'card-hide'}>{others ? `${others} ${others === 1 ? 'place or person' : 'places or people'}` : ''}</td>
                    </tr>
                  ))}
                </Fragment>
              );
            })}
          </tbody>
        </table>
        <TableState loading={data.isLoading} error={data.error} empty={!!b && !shown.length} emptyText="No rules match." />
      </div>
    </div>
  );
}

/** Today's value for labor and for staff, what it becomes next, and how many projects, sites and people have a value of their own. */
function lineOf(b: RuleBook, d: RuleDef, siteId: string) {
  const rows = inForce(b.rows).filter((r) => r.key === d.key);
  const cells: Partial<Record<EmployeeCategory, { text: string; set: string; next: { from: string; text: string } | null }>> = {};
  for (const category of ruleCategories(d)) {
    const who = { ...atSite(b, siteId), category };
    const a = ruleFor(rows, d.key, who, b.today);
    const next = nextChange(rows, d.key, who, b.today);
    const set = a.rule && scopeOf(a.rule) !== 'company' ? b.rows.find((r) => r.id === a.rule!.id)?.place ?? '' : '';
    cells[category] = { text: d.say(a.value), set, next: next && { from: next.from, text: d.say(next.value) } };
  }
  const own = rows.filter((r) => r.scope !== 'company' && rowState(r, b.today).live);
  return { cells, others: new Set(own.map((r) => r.siteId ?? r.projectId ?? r.employeeId)).size };
}
