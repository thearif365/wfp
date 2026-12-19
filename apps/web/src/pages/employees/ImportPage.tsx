import { useMutation, useQueryClient } from '@tanstack/react-query';
import { CATEGORY_LABELS, IMPORT_KEYS, IMPORT_MAX_ROWS, importLabel, PROBLEM_HEADING, readDate, readPeopleSheet, type EmployeeCategory, type ImportRow } from '@wfp/shared';
import { useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { Icon } from '@/components/Icon';
import { Badge, ErrorText, Field, FormSection, OkText, PageHeader, Segmented } from '@/components/ui';
import { post } from '@/lib/api';
import { askConfirm } from '@/lib/confirm';
import { EMPLOYEES, useEmployeeSites } from '@/lib/employees';
import { useAuth } from '@/lib/auth';
import { useFormat } from '@/lib/format';
import { useList, type ListEntry } from '@/lib/lists';
import { saveBlob } from '@/lib/share';
import { filterSite, useWorkSite } from '@/lib/workSite';
import { makeXlsx, type XlsxCell } from '@/lib/xlsx';
import { readXlsx } from '@/lib/xlsx-read';

interface Checked { row: number; problems: string[]; warnings: string[]; number: string | null }
interface Answer { saved: number; rows: Checked[] }
interface Sheet { file: string; rows: ImportRow[]; unused: string[] }

/** Labor or Staff → From Excel: pick a filled sheet, see what is wrong with it, then add everybody who is right. Nothing is saved before that. */
export function ImportPage() {
  const category = useParams().category as EmployeeCategory;
  return category === 'labor' || category === 'staff' ? <Import key={category} category={category} /> : <Navigate to="/" replace />;
}

function Import({ category }: { category: EmployeeCategory }) {
  const qc = useQueryClient();
  const fmt = useFormat();
  const { me } = useAuth();
  const [work] = useWorkSite();
  const sites = useEmployeeSites();
  const designations = useList('designation'), departments = useList('department'), methods = useList('payment_method');
  const addTo = (sites.data ?? []).filter((s) => s.mayAdd);
  const [sheet, setSheet] = useState<Sheet | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const siteId = picked ?? filterSite(addTo, work);
  const [show, setShow] = useState<'all' | 'bad' | 'good'>('all');

  const format = String(me?.settings.dateFormat ?? 'DD/MM/YYYY');
  const send = (rows: ImportRow[], site: string, save: boolean) => post<Answer>(`${EMPLOYEES}/import`, { category, siteId: site || null, rows, save });
  const check = useMutation({ mutationFn: ({ rows, site }: { rows: ImportRow[]; site: string }) => send(rows, site, false), onSuccess: (a) => setShow(a.rows.some((r) => r.problems.length) ? 'bad' : 'all') });
  const read = useMutation({
    mutationFn: async (file: File) => {
      const x = await readXlsx(file);
      return { file: file.name, ...readPeopleSheet(x.cells, category, x.from1904) };
    },
    onMutate: () => { setSheet(null); check.reset(); save.reset(); },
    onSuccess: (s) => { setSheet(s); check.mutate({ rows: s.rows, site: siteId }); },
  });
  const save = useMutation({
    mutationFn: (rows: ImportRow[]) => send(rows, siteId, true),
    onSuccess: (a) => {
      if (a.saved) void qc.invalidateQueries({ queryKey: ['employees'] });
      else if (sheet) check.mutate({ rows: sheet.rows, site: siteId }); // something changed since the check
    },
  });

  const answer = new Map(check.data?.rows.map((r) => [r.row, r]));
  const bad = sheet?.rows.filter((r) => answer.get(r.row)?.problems.length) ?? [];
  const good = sheet && check.data ? sheet.rows.filter((r) => !answer.get(r.row)?.problems.length) : [];
  const shown = !sheet || !check.data ? [] : show === 'bad' ? bad : show === 'good' ? good : sheet.rows;
  const working = read.isPending || check.isPending || save.isPending;
  const word = (n: number) => `${n} ${n === 1 ? 'person' : 'people'}`;

  const heads = IMPORT_KEYS.map((k) => importLabel(k, category));
  const textColumns = IMPORT_KEYS.flatMap((k, i) => (k === 'pay' ? [] : [i])); // so Excel keeps a CNIC, a first 0 and a date as typed
  const names = (l: ListEntry[] | undefined, mine = false) => (l ?? []).filter((x) => x.isActive && (!mine || !x.extra.category || x.extra.category === 'both' || x.extra.category === category)).map((x) => x.name);
  const emptySheet = () => {
    const lists: [string, string[]][] = [['Designation', names(designations.data, true)], ['Department', names(departments.data)], ['Site', addTo.map((s) => s.name)], ['Paid by', names(methods.data)]];
    const longest = Math.max(...lists.map(([, l]) => l.length));
    const choices: XlsxCell[][] = [
      ['Fill in the first sheet, one person in each row. Full name, Designation, Site and Joining date are needed; CNIC as your company asks.'],
      [`Joining date like ${format}. Leave Employee number empty to get the next one.`], ['Choices for the columns below; type them as they are written here:'], [],
      lists.map(([h]) => h), ...Array.from({ length: longest }, (_, i) => lists.map(([, l]) => l[i])),
    ];
    saveBlob(makeXlsx({ name: CATEGORY_LABELS[category], rows: [heads], bold: [0], textColumns, widths: heads.map((h) => Math.max(16, h.length + 4)) }, { name: 'Choices', rows: choices, bold: [4], widths: [26, 26, 26, 26] }), `${CATEGORY_LABELS[category]} to add.xlsx`);
  };
  const badSheet = () => saveBlob(makeXlsx({
    name: CATEGORY_LABELS[category], bold: [0], textColumns, rows: [[...heads, PROBLEM_HEADING], ...bad.map((r) => [...IMPORT_KEYS.map((k) => r[k]), answer.get(r.row)!.problems.join(' ')])],
  }), `${CATEGORY_LABELS[category]} to correct.xlsx`);
  const add = async () => {
    const text = `Add ${word(good.length)}?${bad.length ? ` The ${bad.length === 1 ? 'one row' : `${bad.length} rows`} with a problem will be left out.` : ''}`;
    if (await askConfirm({ text, ok: 'Add' })) save.mutate(good);
  };

  const done = save.data?.saved ? save.data : null;
  return (
    <div className="import-page">
      <Link to={`/employees/${category}`} className="back-link"><Icon name="ArrowLeft" size={16} />{CATEGORY_LABELS[category]}</Link>
      <PageHeader title={category === 'labor' ? 'Add workers from Excel' : 'Add staff from Excel'} subtitle="Nothing is saved until you have seen the check and agreed." />
      {sites.data && !addTo.length ? <p className="muted">You cannot add people at any site. Ask your administrator.</p> : done ? (
        <>
          <OkText>{word(done.saved)} added, {done.rows[0]!.number}{done.saved > 1 && ` to ${done.rows.at(-1)!.number}`}.</OkText>
          <p className="import-actions"><Link className="btn primary" to={`/employees/${category}`}>See the list</Link>
            {bad.length > 0 && <button type="button" className="btn" onClick={badSheet}><Icon name="FileDown" size={16} />Save the {bad.length === 1 ? 'row' : `${bad.length} rows`} left out</button>}
            <button type="button" className="btn" onClick={() => { setSheet(null); check.reset(); save.reset(); read.reset(); }}>Add another file</button></p>
        </>
      ) : (
        <>
          <FormSection title="1. Fill in the sheet" description={`One row for each person, ${IMPORT_MAX_ROWS.toLocaleString('en')} at most. The second sheet lists your designations and sites.`}>
            <button type="button" className="btn" disabled={!sites.data || !designations.data} onClick={emptySheet}><Icon name="FileDown" size={16} />Get the empty sheet</button>
          </FormSection>
          <FormSection title="2. Pick the file" description="Your own sheet works too when its headings are like ours.">
            <div className="file-drop">
              <label className={`btn${sheet ? '' : ' primary'}`}><Icon name="Paperclip" size={16} />{sheet ? 'Pick another file' : 'Pick the Excel file'}
                <input type="file" hidden aria-label="Pick the Excel file" disabled={working} accept=".xlsx" onChange={(e) => { const f = e.target.files?.[0]; if (f) read.mutate(f); e.target.value = ''; }} />
              </label>
              {sheet && <span>{sheet.file}</span>}
            </div>
            {addTo.length > 1 && (
              <div className="import-site"><Field label="Site for rows without one">
                <select value={siteId} disabled={working} onChange={(e) => { setPicked(e.target.value); if (sheet) check.mutate({ rows: sheet.rows, site: e.target.value }); }}>
                  <option value="">None: the sheet says it</option>{addTo.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </Field></div>
            )}
          </FormSection>
          <ErrorText error={read.error ?? check.error ?? save.error ?? sites.error} />
          {(read.isPending || check.isPending) && <p className="muted" role="status">Checking…</p>}
          {sheet && check.data && !check.isPending && (
            <FormSection title="3. Check and add">
              {sheet.unused.length > 0 && <p className="muted small">Columns not used: {sheet.unused.join(', ')}.</p>}
              <div className="import-actions">
                <Segmented label="Show" value={show} onChange={setShow} options={[{ value: 'all', label: `All ${sheet.rows.length}` }, { value: 'bad', label: `With a problem ${bad.length}` }, { value: 'good', label: `Ready ${good.length}` }]} />
                {bad.length > 0 && <button type="button" className="btn" onClick={badSheet}><Icon name="FileDown" size={16} />Save the rows with a problem</button>}
                {good.length > 0 && <button type="button" className="btn primary" disabled={working} onClick={() => void add()}>{save.isPending ? 'Adding…' : `Add ${word(good.length)}`}</button>}
              </div>
              <div className="table-wrap table-scroll">
                <table className="grid phone-cards phone-list">
                  <thead><tr><th>Row</th><th>Name</th><th>CNIC</th><th>Designation</th><th>Site</th><th>Joining date</th><th className="num">{importLabel('pay', category)}</th><th>Result</th></tr></thead>
                  <tbody>{shown.map((r) => {
                    const a = answer.get(r.row)!;
                    const day = r.joiningDate && readDate(r.joiningDate, format);
                    const none = <span className="muted">-</span>;
                    return (
                      <tr key={r.row}>
                        <td data-label="Row">{r.row}</td>
                        <td className="card-title"><div className="cell-main">{r.name ?? '?'}</div>{r.fatherName && <div className="cell-sub">{r.fatherName}</div>}</td>
                        <td data-label="CNIC" className="nowrap">{r.cnic ?? none}</td><td data-label="Designation">{r.designation ?? none}</td>
                        <td data-label="Site">{r.site ?? addTo.find((s) => s.id === siteId)?.name ?? none}</td>
                        <td data-label="Joining date" className="nowrap">{day ? fmt.date(day) : r.joiningDate ?? none}</td><td data-label={importLabel('pay', category)} className="num">{r.pay ?? none}</td>
                        <td data-label="Result">
                          <Badge tone={a.problems.length ? 'danger' : a.warnings.length ? 'warn' : 'ok'}>{a.problems.length ? 'Problem' : a.warnings.length ? 'Look' : 'Ready'}</Badge>
                          {[...a.problems, ...a.warnings].map((p) => <div key={p} className="cell-note">{p}</div>)}
                        </td>
                      </tr>
                    );
                  })}</tbody>
                </table>
                {!shown.length && <p className="table-note">{show === 'bad' ? 'No problems.' : 'Nobody is ready yet. Correct the sheet and pick it again.'}</p>}
              </div>
            </FormSection>
          )}
        </>
      )}
    </div>
  );
}
