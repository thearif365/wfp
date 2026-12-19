import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { needsApproval, TRANSFER_MAX_PEOPLE, type EmployeeCategory } from '@wfp/shared';
import { useEffect, useState } from 'react';
import { Field, FormDialog, FormGrid, Toggle } from '@/components/ui';
import { get, post } from '@/lib/api';
import { EMPLOYEES, TRANSFERS, useEmployeeSites, useTransferRules, type EmployeePage } from '@/lib/employees';
import { useFormat } from '@/lib/format';
import { filterSite, useWorkSite } from '@/lib/workSite';

interface Mover { id: string; name: string; number: string; category: EmployeeCategory }

/** Move one person (from their page) or a whole crew (from the Site Transfers list) to another site from a date. */
export function TransferForm({ open, person, onClose }: { open: boolean; person?: Mover & { siteId: string }; onClose: () => void }) {
  const qc = useQueryClient();
  const fmt = useFormat();
  const rules = useTransferRules(open).data;
  const sites = useEmployeeSites();
  const [work] = useWorkSite();
  const all = sites.data ?? [];
  const leaveFrom = all.filter((s) => s.mayMove);
  const empty = () => ({ from: person?.siteId ?? (filterSite(leaveFrom, work) || (leaveFrom.length === 1 ? leaveFrom[0]!.id : '')), to: '', startDate: fmt.today(), reason: '', approve: true });
  const [f, setF] = useState(empty);
  const [chosen, setChosen] = useState<Mover[]>([]);
  const [find, setFind] = useState('');
  const set = (p: Partial<typeof f>) => setF((x) => ({ ...x, ...p }));
  useEffect(() => { if (open) { setF(empty()); setChosen(person ? [person] : []); setFind(''); save.reset(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const people = useQuery({
    queryKey: ['employees', 'movers', f.from, find.trim()], enabled: open && !person && !!f.from, placeholderData: keepPreviousData,
    queryFn: () => get<EmployeePage>(`${EMPLOYEES}?${new URLSearchParams({ siteId: f.from, q: find.trim(), pageSize: '500' })}`),
  });
  const here = (people.data?.rows ?? []).filter((e) => e.site.id === f.from && !e.leavingDate);

  const from = all.find((s) => s.id === f.from), to = all.find((s) => s.id === f.to);
  // Labor and staff can have different rules, and a crew may hold both: each person follows their own.
  const asking = !from || !to || !rules ? null : [...new Set(chosen.map((e) => e.category))].filter((c) => needsApproval(rules[c].approval, { projectId: from.project?.id ?? null }, { projectId: to.project?.id ?? null }));
  const asks = !asking || !chosen.length || asking.length > 0;
  const mayApprove = asks && !!from?.mayApprove && !!to?.mayApprove && !!asking && asking.every((c) => rules![c].own);
  const approve = mayApprove && f.approve;

  const save = useMutation({
    mutationFn: async () => {
      if (!chosen.length) throw new Error('Pick who moves.');
      if (!f.to) throw new Error('Pick the new site.');
      if (!f.reason.trim()) throw new Error('Enter the reason.');
      return post(TRANSFERS, { employeeIds: chosen.map((e) => e.id), toSiteId: f.to, startDate: f.startDate, reason: f.reason, approve });
    },
    onSuccess: () => { onClose(); void qc.invalidateQueries({ queryKey: ['employees'] }); },
  });
  const flip = (e: Mover) => setChosen((x) => (x.some((y) => y.id === e.id) ? x.filter((y) => y.id !== e.id) : [...x, e]));
  const everyone = here.length > 0 && here.every((e) => chosen.some((x) => x.id === e.id));

  return (
    <FormDialog open={open} onClose={onClose} onSubmit={() => save.mutate()} busy={save.isPending} error={save.error ?? people.error} size={person ? 'md' : 'lg'}
      title={person ? `Move ${person.name}` : 'New transfer'} subtitle="Days before the first day at the new site stay with the old site."
      submitLabel={asks && !approve ? 'Send for approval' : 'Move'} doneText={asks && !approve ? 'Sent for approval.' : 'Saved.'}>
      {!person && (
        <FormGrid cols={2}>
          <Field label="From site" needed>
            <select value={f.from} onChange={(e) => { set({ from: e.target.value, to: e.target.value === f.to ? '' : f.to }); setChosen([]); }}>
              <option value="">Pick a site</option>{leaveFrom.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </Field>
          <Field label="Find a person"><input value={find} placeholder="Name or number" disabled={!f.from} onChange={(e) => setFind(e.target.value)} /></Field>
        </FormGrid>
      )}
      {!person && f.from && (
        <fieldset className="pick-people">
          <legend>Who moves{chosen.length > 0 && `: ${chosen.length} picked`}</legend>
          {here.length > 1 && (
            <label className="all"><input type="checkbox" checked={everyone} onChange={() => setChosen(everyone
              ? chosen.filter((x) => !here.some((e) => e.id === x.id)) : [...chosen, ...here.filter((e) => !chosen.some((x) => x.id === e.id))].slice(0, TRANSFER_MAX_PEOPLE))} />Everyone in this list</label>
          )}
          {here.map((e) => (
            <label key={e.id}><input type="checkbox" checked={chosen.some((x) => x.id === e.id)} onChange={() => flip(e)} /><span>{e.name} <span className="muted">{e.number} · {e.designation.name}</span></span></label>
          ))}
          {people.data && !here.length && <p className="muted">{find ? 'Nobody matches.' : 'Nobody works at this site now.'}</p>}
        </fieldset>
      )}
      <FormGrid cols={2}>
        <Field label="New site" needed>
          <select value={f.to} onChange={(e) => set({ to: e.target.value })}>
            <option value="">Pick a site</option>{all.filter((s) => s.mayAdd && s.id !== f.from).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </Field>
        <Field label="First day at the new site" needed><input type="date" value={f.startDate} onChange={(e) => set({ startDate: e.target.value })} /></Field>
        <Field label="Reason" span="full" needed><input value={f.reason} maxLength={250} onChange={(e) => set({ reason: e.target.value })} /></Field>
      </FormGrid>
      {mayApprove && <Toggle checked={f.approve} onChange={(v) => set({ approve: v })} text="Approve it now" />}
      {to && !asks && <p className="muted small">No approval is needed for this move.</p>}
    </FormDialog>
  );
}
