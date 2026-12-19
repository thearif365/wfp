import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CATEGORY_LABELS, formatCnic, PAY_LABELS, typeCnic, type EmployeeCategory } from '@wfp/shared';
import { useEffect, useState } from 'react';
import { CodeInput } from '@/components/CodeInput';
import { SiteField } from '@/components/SiteField';
import { Field, FormDialog, FormGrid, FormSection } from '@/components/ui';
import { get, post, put } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { EMPLOYEES, useEmployeeSites, type Employee } from '@/lib/employees';
import { useFormat } from '@/lib/format';
import { useList, type ListEntry } from '@/lib/lists';
import { pickSite, useWorkSite } from '@/lib/workSite';

interface Form {
  name: string; fatherName: string; cnic: string; phone: string; address: string; number: string; designationId: string; departmentId: string; siteId: string;
  joiningDate: string; pay: string; paymentMethodId: string; bankName: string; accountTitle: string; accountNumber: string; notes: string;
}
const formOf = (e: Employee): Form => ({
  name: e.name, fatherName: e.fatherName ?? '', cnic: formatCnic(e.cnic), phone: e.phone ?? '', address: e.address ?? '', number: e.number,
  designationId: e.designation.id, departmentId: e.department?.id ?? '', siteId: e.site.id, joiningDate: e.joiningDate, pay: '',
  paymentMethodId: e.paymentMethod?.id ?? '', bankName: e.bankName ?? '', accountTitle: e.accountTitle ?? '', accountNumber: e.accountNumber ?? '', notes: e.notes ?? '',
});

/** Adds a worker or staff member, or changes the details of `employee`. Pay and bank boxes show only to people who may see wages at the site. */
export function EmployeeForm({ open, category, employee, onClose }: { open: boolean; category: EmployeeCategory; employee?: Employee; onClose: () => void }) {
  const qc = useQueryClient();
  const { me } = useAuth();
  const fmt = useFormat();
  const [work] = useWorkSite();
  const sites = useEmployeeSites();
  const designations = useList('designation');
  const departments = useList('department');
  const methods = useList('payment_method');
  const next = useQuery({ queryKey: ['employees', 'next-number', category], queryFn: () => get<{ number: string }>(`${EMPLOYEES}/next-number?category=${category}`), enabled: open && !employee });
  const [form, setForm] = useState<Form | null>(null);

  const addTo = (sites.data ?? []).filter((s) => s.mayAdd);
  useEffect(() => {
    if (!open) { setForm(null); return; }
    setForm(employee ? formOf(employee) : {
      name: '', fatherName: '', cnic: '', phone: '', address: '', number: '', designationId: '', departmentId: '', siteId: pickSite(addTo, work), joiningDate: fmt.today(),
      pay: '', paymentMethodId: '', bankName: '', accountTitle: '', accountNumber: '', notes: '',
    });
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const close = () => { save.reset(); onClose(); };
  const save = useMutation({
    mutationFn: (f: Form) => {
      const { pay, siteId, ...details } = f;
      return employee ? put(`${EMPLOYEES}/${employee.id}`, details) : post(EMPLOYEES, { ...details, category, siteId, ...(site?.maySetPay ? { pay } : {}) });
    },
    onSuccess: () => { close(); void qc.invalidateQueries({ queryKey: ['employees'] }); },
  });

  const site = sites.data?.find((s) => s.id === form?.siteId);
  const seesPay = employee ? employee.seesPay : !!site?.seesPay;
  const set = (p: Partial<Form>) => setForm((f) => f && { ...f, ...p });
  const choices = (list: ListEntry[] | undefined, chosen: string, fits: (l: ListEntry) => boolean = () => true) =>
    list?.filter((l) => (l.isActive && fits(l)) || l.id === chosen).map((l) => <option key={l.id} value={l.id}>{l.name}</option>);
  const forThis = (l: ListEntry) => !l.extra.category || l.extra.category === 'both' || l.extra.category === category;
  const cnicNeeded = me?.settings.cnicRequired === 'everyone' || (me?.settings.cnicRequired === 'staff' && category === 'staff');

  return (
    <FormDialog size="lg" parts title={employee ? `Edit ${employee.name}` : category === 'labor' ? 'Add worker' : 'Add staff member'} open={open && !!form} onClose={close}
      onSubmit={() => form && save.mutate(form)} busy={save.isPending} error={save.error ?? sites.error}>
      {form && (
        <>
          <FormSection title="Person">
            <FormGrid cols={3}>
              <Field label="Full name" needed><input value={form.name} onChange={(e) => set({ name: e.target.value })} /></Field>
              <Field label="Father's name"><input value={form.fatherName} onChange={(e) => set({ fatherName: e.target.value })} /></Field>
              <Field label="CNIC" needed={cnicNeeded} hint={cnicNeeded ? '13 digits, dashes come by themselves' : '13 digits, if they have one'}>
                <input inputMode="numeric" autoComplete="off" placeholder="35202-1234567-1" value={form.cnic} onChange={(e) => set({ cnic: typeCnic(e.target.value) })} />
              </Field>
              <Field label="Mobile"><input type="tel" autoComplete="off" value={form.phone} onChange={(e) => set({ phone: e.target.value })} /></Field>
              <Field label="Address" span={2}><input autoComplete="off" value={form.address} onChange={(e) => set({ address: e.target.value })} /></Field>
            </FormGrid>
          </FormSection>

          <FormSection title="Work">
            <FormGrid cols={3}>
              <Field label="Designation" needed hint="The choices are under Lists">
                <select value={form.designationId} onChange={(e) => set({ designationId: e.target.value })}>
                  <option value="">Pick a designation…</option>{choices(designations.data, form.designationId, forThis)}
                </select>
              </Field>
              <Field label="Department">
                <select value={form.departmentId} onChange={(e) => set({ departmentId: e.target.value })}><option value="">None</option>{choices(departments.data, form.departmentId)}</select>
              </Field>
              {!employee && <SiteField needed value={form.siteId} onChange={(siteId) => set({ siteId })} sites={addTo} />}
              <Field label="Joining date" needed><input type="date" value={form.joiningDate} onChange={(e) => set({ joiningDate: e.target.value })} /></Field>
              <Field label="Employee number" hint={employee ? undefined : 'Leave empty for the next number'}>
                <CodeInput maxLength={20} value={form.number} onChange={(v) => set({ number: v.toUpperCase() })} suggestion={employee ? undefined : next.data?.number} />
              </Field>
            </FormGrid>
          </FormSection>

          {seesPay && (
            <FormSection title="Pay" description={employee ? `Use Change wage on the profile for a new ${PAY_LABELS[category].toLowerCase()}.` : undefined}>
              <FormGrid cols={3}>
                {!employee && site?.maySetPay && (
                  <Field label={`${PAY_LABELS[category]} (${fmt.symbol})`} hint="From the joining date"><input className="num-input" inputMode="decimal" value={form.pay} onChange={(e) => set({ pay: e.target.value })} /></Field>
                )}
                <Field label="Paid by">
                  <select value={form.paymentMethodId} onChange={(e) => set({ paymentMethodId: e.target.value })}><option value="">Not set</option>{choices(methods.data, form.paymentMethodId)}</select>
                </Field>
                <Field label="Bank or wallet"><input autoComplete="off" value={form.bankName} onChange={(e) => set({ bankName: e.target.value })} /></Field>
                <Field label="Account title"><input autoComplete="off" value={form.accountTitle} onChange={(e) => set({ accountTitle: e.target.value })} /></Field>
                <Field label="Account number or IBAN"><input autoComplete="off" value={form.accountNumber} onChange={(e) => set({ accountNumber: e.target.value })} /></Field>
              </FormGrid>
            </FormSection>
          )}
          <FormSection title="Notes">
            <Field label="Notes"><textarea rows={2} aria-label={`Notes about this ${CATEGORY_LABELS[category].toLowerCase()} record`} value={form.notes} onChange={(e) => set({ notes: e.target.value })} /></Field>
          </FormSection>
        </>
      )}
    </FormDialog>
  );
}
