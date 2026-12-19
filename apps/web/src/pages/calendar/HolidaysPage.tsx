import { useMutation, useQueryClient } from '@tanstack/react-query';
import { HOLIDAY_PAY, type HolidayPay } from '@wfp/shared';
import { useState } from 'react';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Badge, Field, FormDialog, FormGrid, FormSection, ListHeader, TableState, Toggle } from '@/components/ui';
import { del, post, put } from '@/lib/api';
import { daysLong, HOLIDAYS, useHolidays, weekday, type HolidayRow } from '@/lib/calendar';
import { confirmDelete } from '@/lib/confirm';
import { useFormat } from '@/lib/format';
import { useOpenParam } from '@/lib/useOpenParam';
import { filterSite, useWorkSite } from '@/lib/workSite';
import { YearForm } from './YearForm';

interface Form { id?: string; name: string; nameUr: string; from: string; to: string; scope: HolidayRow['scope']; scopeId: string; labor: HolidayPay; staff: HolidayPay; expected: boolean; readOnly?: boolean }
const PLACES = { company: 'The whole company', project: 'One project', site: 'One site' } as const;
const payWords = (p: HolidayPay) => (p === 'rule' ? 'By the pay rules' : HOLIDAY_PAY.find((x) => x.value === p)!.label);

/** Setup → Public Holidays: the days off of a year, for the company or for a project or site of its own. */
export function HolidaysPage() {
  const qc = useQueryClient();
  const fmt = useFormat();
  const data = useHolidays();
  const [work] = useWorkSite();
  const thisYear = Number(fmt.today().slice(0, 4));
  const [year, setYear] = useState(thisYear);
  const [find, setFind] = useState('');
  const [form, setForm] = useState<Form | null>(null);
  const [filling, setFilling] = useState(false);
  const b = data.data;
  const scoped = b?.sites.find((s) => s.id === filterSite(b.sites, work));
  const scopes = b ? ([b.mayChangeCompany && 'company', b.projects.some((p) => p.mayChange) && 'project', b.sites.some((p) => p.mayChange) && 'site'] as const).filter((x): x is Form['scope'] => !!x) : [];

  const close = () => { setForm(null); save.reset(); };
  const done = () => { close(); void qc.invalidateQueries({ queryKey: ['holidays'] }); };
  const save = useMutation({
    mutationFn: ({ id, readOnly: _r, ...f }: Form) => {
      const body = { ...f, scopeId: f.scope === 'company' ? null : f.scopeId || null, to: f.to || f.from };
      return id ? put(`${HOLIDAYS}/${id}`, body) : post(HOLIDAYS, { holidays: [body] });
    },
    onSuccess: (_r, f) => { setYear(Number(f.from.slice(0, 4))); done(); },
  });
  const remove = useMutation({ mutationFn: (id: string) => del(`${HOLIDAYS}/${id}`), onSuccess: done });
  const openRow = (h: HolidayRow) => setForm({ id: h.id, name: h.name, nameUr: h.nameUr ?? '', from: h.from, to: h.to, scope: h.scope, scopeId: h.siteId ?? h.projectId ?? '', labor: h.labor, staff: h.staff, expected: h.expected, readOnly: !h.mayChange });
  useOpenParam(b?.rows, (h) => { setYear(Number(h.from.slice(0, 4))); openRow(h); });

  const years = [...new Set([thisYear, thisYear + 1, year, ...(b?.rows ?? []).map((h) => Number(h.from.slice(0, 4)))])].sort();
  const q = find.trim().toLowerCase();
  const inYear = (b?.rows ?? []).filter((h) => h.from.startsWith(String(year)) || h.to.startsWith(String(year)));
  const rows = inYear.filter((h) => (!scoped || h.scope === 'company' || h.siteId === scoped.id || (h.scope === 'project' && h.projectId === scoped.projectId)) && (!q || `${h.name} ${h.nameUr ?? ''} ${h.place}`.toLowerCase().includes(q)));
  const set = (p: Partial<Form>) => form && setForm({ ...form, ...p });
  const excel = () => [
    ['Holiday', 'Name in Urdu', 'First day', 'Last day', 'Days', 'Weekday', 'For', 'Labor', 'Staff', 'Date'],
    ...rows.map((h) => [h.name, h.nameUr ?? '', fmt.date(h.from), fmt.date(h.to), daysLong(h), weekday(h.from), h.place, payWords(h.labor), payWords(h.staff), h.expected ? 'Expected' : 'Fixed']),
  ];

  return (
    <div className="report-page">
      <ListHeader title="Public Holidays" subtitle="Days off for everybody. A project or site can have its own, or work on a company holiday." search={find} onSearch={setFind} addLabel="Add holiday"
        onAdd={scopes.length ? () => setForm({ name: '', nameUr: '', from: '', to: '', scope: scopes[0]!, scopeId: '', labor: 'rule', staff: 'rule', expected: false }) : undefined}
        tools={<><ExportButtons disabled={!rows.length} rows={excel} />{b?.mayChangeCompany && <button type="button" className="btn" onClick={() => setFilling(true)}>Fill a year</button>}</>}
        filters={<>
          <select aria-label="Year" value={year} onChange={(e) => setYear(Number(e.target.value))}>{years.map((y) => <option key={y}>{y}</option>)}</select>
          {b && <span className="list-count">{rows.length} {rows.length === 1 ? 'holiday' : 'holidays'}</span>}
        </>} />
      <PrintHead title={`Public Holidays ${year}`} details={[scoped?.name, q && `Filter: ${find.trim()}`]} />
      <div className="table-wrap table-scroll">
        <table className="grid phone-cards">
          <thead><tr><th>Holiday</th><th>Date</th><th>For</th><th>Labor</th><th>Staff</th></tr></thead>
          <tbody>{rows.map((h) => (
            <tr key={h.id} className="clickable" onClick={() => openRow(h)}>
              <td className="card-title"><span className="cell-main">{h.name}</span> {h.expected && <Badge tone="warn">Expected date</Badge>}{h.nameUr && <div className="cell-sub"><bdi lang="ur">{h.nameUr}</bdi></div>}</td>
              <td data-label="Date">{fmt.date(h.from)}{h.to !== h.from && ` to ${fmt.date(h.to)}`}<div className="cell-sub">{weekday(h.from)}{h.to !== h.from && ` to ${weekday(h.to)}, ${daysLong(h)} days`}</div></td>
              <td data-label="For">{h.place}</td><td data-label="Labor">{payWords(h.labor)}</td><td data-label="Staff">{payWords(h.staff)}</td>
            </tr>
          ))}</tbody>
        </table>
        <TableState loading={data.isLoading} error={data.error} empty={!!b && !rows.length} emptyText={q || (scoped && inYear.length) ? 'No holidays match.' : `No public holidays in ${year} yet.`} emptyAdd={!q && scopes.length ? 'Add holiday' : undefined} />
      </div>

      <FormDialog size="lg" parts open={!!form} onClose={close} title={form?.id ? form.name || 'Holiday' : 'Add holiday'} readOnly={form?.readOnly} busy={save.isPending} error={save.error ?? remove.error} onSubmit={() => form && save.mutate(form)}
        extraButtons={form?.id && !form.readOnly && <button type="button" className="btn danger" onClick={() => void confirmDelete(`Delete "${form.name}"?`, () => remove.mutateAsync(form.id!))}>Delete</button>}>
        {form && <fieldset className="plain" disabled={form.readOnly}>
          <FormSection title="Holiday"><FormGrid>
            <Field label="Name" needed><input value={form.name} maxLength={60} onChange={(e) => set({ name: e.target.value })} /></Field>
            <Field label="Name in Urdu" hint="For the timekeeper screens"><input dir="rtl" lang="ur" value={form.nameUr} maxLength={60} onChange={(e) => set({ nameUr: e.target.value })} /></Field>
            <Field label="First day" needed><input type="date" value={form.from} onChange={(e) => set({ from: e.target.value, ...(!form.to || form.to < e.target.value ? { to: e.target.value } : {}) })} /></Field>
            <Field label="Last day"><input type="date" value={form.to} min={form.from} onChange={(e) => set({ to: e.target.value })} /></Field>
          </FormGrid></FormSection>
          <FormSection title="Where"><FormGrid>
            <Field label="Counts for"><select value={form.scope} onChange={(e) => set({ scope: e.target.value as Form['scope'], scopeId: '' })}>
              {(Object.keys(PLACES) as Form['scope'][]).filter((s) => scopes.includes(s) || s === form.scope).map((s) => <option key={s} value={s}>{PLACES[s]}</option>)}</select></Field>
            {form.scope !== 'company' && <Field label={form.scope === 'project' ? 'Project' : 'Site'} needed><select value={form.scopeId} onChange={(e) => set({ scopeId: e.target.value })}><option value="">Pick one</option>
              {(form.scope === 'project' ? b!.projects : b!.sites).filter((p) => p.mayChange || p.id === form.scopeId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></Field>}
          </FormGrid></FormSection>
          <FormSection title="Pay" description="Normally the pay rules decide. Pick something else only where this holiday is different.">
            <FormGrid>
              {(['labor', 'staff'] as const).map((c) => <Field key={c} label={c === 'labor' ? 'Labor' : 'Staff'}><select value={form[c]} onChange={(e) => set({ [c]: e.target.value as HolidayPay })}>{HOLIDAY_PAY.map((p) => <option key={p.value} value={p.value}>{p.label}</option>)}</select></Field>)}
              <div className="field" style={{ gridColumn: '1 / -1' }}><Toggle checked={form.expected} disabled={form.readOnly} onChange={(v) => set({ expected: v })} text="The date is only expected: it follows the moon" /></div>
            </FormGrid>
          </FormSection>
        </fieldset>}
      </FormDialog>
      {filling && b && <YearForm book={b} year={year} onClose={(to) => { setFilling(false); if (to) setYear(to); }} />}
    </div>
  );
}
