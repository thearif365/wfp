import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { can, CATEGORY_LABELS, formatCnic, PAY_LABELS } from '@wfp/shared';
import { useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Icon } from '@/components/Icon';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Badge, ErrorText, Field, FormDialog, FormGrid, Initials, PageHeader, Segmented } from '@/components/ui';
import { api, del, get, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { confirmDelete } from '@/lib/confirm';
import { EMPLOYEES, STATUS_WORDS, useEmployeeSites, type Employee } from '@/lib/employees';
import { useFormat } from '@/lib/format';
import { maySeeRules } from '@/lib/rules';
import { PersonMonth } from '../attendance/PersonMonth';
import { Documents } from './Documents';
import { EmployeeForm } from './EmployeeForm';
import { History } from './History';
import { PayItems } from './PayItems';
import { PersonAdvances } from './PersonAdvances';
import { PersonLeave } from './PersonLeave';
import { Photo, PhotoButtons } from './Photo';
import { TransferForm } from './TransferForm';

type Box = { kind: 'pay'; fromDate: string; amount: string; reason: string } | { kind: 'leave'; lastDay: string; reason: string } | { kind: 'back'; fromDate: string; siteId: string };

/** One worker or staff member: details, wages over time, the sites they worked at, and the history of the record. */
export function EmployeePage() {
  const { id = '' } = useParams();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const fmt = useFormat();
  const { me } = useAuth();
  const sites = useEmployeeSites();
  const data = useQuery({ queryKey: ['employees', 'one', id], queryFn: () => get<Employee>(`${EMPLOYEES}/${id}`) });
  const [params, setParams] = useSearchParams();
  const asked = params.get('tab'), seesAttendance = !!me && can(me, 'attendance'), seesLeave = !!me && (can(me, 'leave') || can(me, 'medical'));
  const tab = asked === 'history' || (asked === 'attendance' && seesAttendance) || (asked === 'leave' && seesLeave) ? asked : 'profile';
  const setTab = (t: string) => setParams(t === 'profile' ? {} : { tab: t }, { replace: true });
  const [editing, setEditing] = useState(false);
  const [moving, setMoving] = useState(false);
  const [box, setBox] = useState<Box | null>(null);

  const close = () => { setBox(null); save.reset(); };
  const reload = () => qc.invalidateQueries({ queryKey: ['employees'] });
  const save = useMutation({
    mutationFn: ({ kind, ...body }: Box) => post(`${EMPLOYEES}/${id}/${{ pay: 'pay', leave: 'leave', back: 'come-back' }[kind]}`, body),
    onSuccess: () => { close(); void reload(); },
  });
  const removePay = useMutation({ mutationFn: (payId: string) => api(`${EMPLOYEES}/${id}/pay/${payId}`, { method: 'DELETE' }), onSuccess: () => void reload() });
  const remove = useMutation({
    mutationFn: () => del(`${EMPLOYEES}/${id}`),
    onSuccess: () => { navigate(`/employees/${e?.category ?? 'labor'}`, { replace: true }); void qc.invalidateQueries({ queryKey: ['employees', 'list'] }); },
  });

  const e = data.data;
  if (!e) return data.error ? <ErrorText error={data.error} /> : <p className="muted">Loading…</p>;
  const label = PAY_LABELS[e.category];
  const list = `/employees/${e.category}`;
  const money = (n: number) => `${fmt.symbol} ${fmt.money(n)}`.trim();
  const status = STATUS_WORDS[e.status];
  const openTo = (sites.data ?? []).filter((s) => s.isActive && (s.mayAdd || s.id === e.site.id));
  const mayMove = e.mayChange && !e.leavingDate && !e.moving && !!sites.data?.some((s) => s.mayAdd && s.id !== e.site.id);
  const facts = (rows: [string, ReactNode][]) => (
    <div className="table-wrap facts"><table className="grid"><tbody>{rows.map(([k, v]) => <tr key={k}><th scope="row">{k}</th><td>{v || <span className="muted">-</span>}</td></tr>)}</tbody></table></div>
  );

  return (
    <div className="report-page person">
      <Link to={list} className="back-link no-print"><Icon name="ArrowLeft" size={16} />{CATEGORY_LABELS[e.category]}</Link>
      <div className="person-head">
        {e.photo ? <Photo id={e.id} photo={e.photo} name={e.name} /> : <Initials name={e.name} big />}
        <PageHeader title={e.name} wideTitle badge={<Badge tone={status.tone}>{status.text}</Badge>} subtitle={<><span className="code">{e.number}</span> · {e.designation.name} · {e.site.name}</>} actions={
        <>
          {mayMove && <button type="button" className="btn" onClick={() => setMoving(true)}><Icon name="ArrowRightLeft" size={16} />Move</button>}
          {e.mayChange && !e.leavingDate && <button type="button" className="btn" onClick={() => setBox({ kind: 'leave', lastDay: fmt.today(), reason: '' })}>Left work</button>}
          {e.mayChange && e.leavingDate && <button type="button" className="btn" onClick={() => setBox({ kind: 'back', fromDate: fmt.today(), siteId: openTo.find((s) => s.id === e.site.id)?.id ?? openTo[0]?.id ?? '' })}>Came back</button>}
          {e.mayChange && <button type="button" className="btn primary" onClick={() => setEditing(true)}><Icon name="Pencil" size={16} />Edit</button>}
        </>
        } />
      </div>
      <PrintHead title={`${e.name} (${e.number})`} details={[CATEGORY_LABELS[e.category], e.site.name, status.text]} />
      <ErrorText error={removePay.error ?? remove.error} />
      {e.moving && (
        <p className={`alert moving ${e.moving.status === 'pending' ? 'warn' : 'ok'}`}>
          <Icon name="ArrowRightLeft" size={16} />
          <span>{e.moving.status === 'pending' ? 'A move waits for approval' : 'Moves'}: {e.moving.to}, from {fmt.date(e.moving.startDate)}. <Link className="no-print" to={`/employees/transfers?q=${encodeURIComponent(e.number)}`}>See the transfer</Link></span>
        </p>
      )}
      <div className="tab-row no-print">
        <div className="person-tabs"><Segmented<string> label="Show" value={tab} onChange={setTab} options={[{ value: 'profile', label: 'Profile' }, ...(seesAttendance ? [{ value: 'attendance', label: 'Attendance' }] : []), ...(seesLeave ? [{ value: 'leave', label: 'Leave' }] : []), { value: 'history', label: 'History' }]} /></div>
        <div className="tools">
          {me && maySeeRules(me) && <Link className="btn ghost" to={`/which-rule?person=${e.id}`}><Icon name="Scale" size={16} />Rules</Link>}
          <ExportButtons name={`${e.number} ${e.name}`} />
        </div>
      </div>

      {tab === 'history' ? <History id={e.id} /> : tab === 'attendance' ? <PersonMonth id={e.id} lastDay={e.leavingDate} /> : tab === 'leave' ? <PersonLeave id={e.id} joined={e.joiningDate} /> : <>
      <div className="person-grid">
        <div className="column">
          <section className="panel">
          <div className="section-row"><h2>Details</h2>{e.mayChange && <PhotoButtons employee={e} />}</div>
          {facts([
            ["Father's name", e.fatherName], ['CNIC', formatCnic(e.cnic)], ['Mobile', e.phone], ['Address', e.address], ['Designation', e.designation.name], ['Department', e.department?.name],
            ['Joined', fmt.date(e.joiningDate)], ...(e.leavingDate ? [['Last day', fmt.date(e.leavingDate)], ['Reason for leaving', e.leavingReason]] as [string, ReactNode][] : []), ...(e.notes ? [['Notes', e.notes]] as [string, ReactNode][] : []),
          ])}
          </section>
          {e.documents && <Documents employee={e} documents={e.documents} />}
        </div>
        <div className="column">
          {e.seesPay && (
            <section className="panel">
              <div className="section-row">
                <h2>{label}</h2>
                {e.maySetPay && e.status !== 'left' && (
                  <button type="button" className="btn small no-print" onClick={() => setBox({ kind: 'pay', fromDate: e.payHistory?.length ? fmt.today() : e.joiningDate, amount: '', reason: '' })}>{e.payHistory?.length ? 'Change wage' : 'Set wage'}</button>
                )}
              </div>
              {e.payHistory?.length ? (
                <div className="table-wrap"><table className="grid">
                  <thead><tr><th>From</th><th className="num">Amount</th><th>Reason</th><th>Set by</th>{e.maySetPay && <th className="no-print" aria-label="Remove" />}</tr></thead>
                  <tbody>{e.payHistory.map((p) => (
                    <tr key={p.id} className={p.fromDate === e.pay?.fromDate ? 'now' : 'muted'}>
                      <td className="nowrap">{fmt.date(p.fromDate)}{p.fromDate > fmt.today() && <div className="cell-sub">Not yet in force</div>}</td>
                      <td className="num nowrap">{money(p.amount)}</td><td>{p.reason}</td><td>{p.setBy}</td>
                      {e.maySetPay && <td className="no-print"><button type="button" className="icon-btn" aria-label={`Remove the wage from ${fmt.date(p.fromDate)}`} onClick={() => void confirmDelete('Remove this wage? Do this only when it was entered by mistake.', () => removePay.mutateAsync(p.id))}><Icon name="Trash2" size={16} /></button></td>}
                    </tr>
                  ))}</tbody>
                </table></div>
              ) : <p className="muted">No {label.toLowerCase()} yet.{e.maySetPay ? '' : ' HR fills it in.'}</p>}
              {facts([['Paid by', e.paymentMethod?.name], ['Bank or wallet', e.bankName], ['Account title', e.accountTitle], ['Account number', e.accountNumber]])}
            </section>
          )}
          {e.seesPay && <PayItems employee={e} />}
          {me && can(me, 'payroll', 'view', e.site.id) && <PersonAdvances employee={e} />}
          <section className="panel">
            <h2>Sites</h2>
            <div className="table-wrap"><table className="grid">
              <thead><tr><th>Site</th><th>From</th><th>To</th></tr></thead>
              <tbody>{e.sites.map((s) => <tr key={s.id}><td>{s.site}</td><td className="nowrap">{fmt.date(s.fromDate)}</td><td className="nowrap">{s.toDate ? fmt.date(s.toDate) : <span className="muted">Still there</span>}</td></tr>)}</tbody>
            </table></div>
          </section>
        </div>
      </div>
      {e.mayDelete && <p className="no-print"><button type="button" className="link danger" onClick={() => void confirmDelete(`Delete the record of ${e.name}? Do this only when it was added by mistake. For someone who stopped working, choose Left work.`, () => remove.mutateAsync())}>Delete this record</button></p>}
      </>}

      <TransferForm open={moving} person={{ id: e.id, name: e.name, number: e.number, category: e.category, siteId: e.site.id }} onClose={() => setMoving(false)} />
      <EmployeeForm open={editing} category={e.category} employee={e} onClose={() => setEditing(false)} />
      <FormDialog open={!!box} onClose={close} onSubmit={() => box && save.mutate(box)} busy={save.isPending} error={save.error}
        title={box?.kind === 'pay' ? `${e.payHistory?.length ? 'Change' : 'Set'} ${label.toLowerCase()}` : box?.kind === 'leave' ? 'Left work' : 'Came back'}
        subtitle={box?.kind === 'pay' ? (e.pay ? `Now ${money(e.pay.amount)}. Days before the start keep the old amount.` : undefined)
          : box?.kind === 'leave' ? 'Their record and history stay. They leave the attendance list after the last day.' : 'The days they were away stay empty and unpaid.'}>
        {box && (
          <FormGrid cols={2}>
            {box.kind === 'pay' && <>
              <Field label={`New ${label.toLowerCase()} (${fmt.symbol})`} needed><input className="num-input" inputMode="decimal" value={box.amount} onChange={(x) => setBox({ ...box, amount: x.target.value })} /></Field>
              <Field label="Starts on" needed><input type="date" value={box.fromDate} onChange={(x) => setBox({ ...box, fromDate: x.target.value })} /></Field>
              <Field label="Reason" span="full" needed={!!e.payHistory?.length}><input value={box.reason} onChange={(x) => setBox({ ...box, reason: x.target.value })} /></Field>
            </>}
            {box.kind === 'leave' && <>
              <Field label="Last day of work" needed><input type="date" value={box.lastDay} onChange={(x) => setBox({ ...box, lastDay: x.target.value })} /></Field>
              <Field label="Reason"><input value={box.reason} onChange={(x) => setBox({ ...box, reason: x.target.value })} /></Field>
            </>}
            {box.kind === 'back' && <>
              <Field label="First day back" needed><input type="date" value={box.fromDate} onChange={(x) => setBox({ ...box, fromDate: x.target.value })} /></Field>
              <Field label="Site" needed><select value={box.siteId} onChange={(x) => setBox({ ...box, siteId: x.target.value })}>{!openTo.length && <option value="">No open site</option>}{openTo.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}</select></Field>
            </>}
          </FormGrid>
        )}
      </FormDialog>
    </div>
  );
}
