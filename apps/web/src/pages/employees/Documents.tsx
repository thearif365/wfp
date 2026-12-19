import { useMutation, useQueryClient } from '@tanstack/react-query';
import { DOCUMENT_MAX_MB, documentWarning } from '@wfp/shared';
import { useState } from 'react';
import { Icon } from '@/components/Icon';
import { Badge, ErrorText, Field, FormDialog, FormGrid } from '@/components/ui';
import { del, getBlob, put, uploadFile } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { confirmDelete } from '@/lib/confirm';
import { EMPLOYEES, type Employee, type EmployeeDocument } from '@/lib/employees';
import { useFormat } from '@/lib/format';
import { useList } from '@/lib/lists';
import { fileSize, openInTab, prepareDocument } from '@/lib/pictures';

interface Form { id?: string; typeId: string; validUntil: string; note: string; file: File | null }

/** Documents of a person: add, look at, correct, remove. Shown only to people with the right "See documents". */
export function Documents({ employee: e, documents }: { employee: Employee; documents: EmployeeDocument[] }) {
  const qc = useQueryClient();
  const fmt = useFormat();
  const { me } = useAuth();
  const types = useList('document_type');
  const [form, setForm] = useState<Form | null>(null);
  const [openError, setOpenError] = useState<unknown>(null);
  const base = `${EMPLOYEES}/${e.id}/documents`;
  const reload = () => void qc.invalidateQueries({ queryKey: ['employees', 'one', e.id] });

  const save = useMutation({
    mutationFn: async ({ id, file, ...about }: Form) => {
      if (id) return put(`${base}/${id}`, about);
      if (!file) throw new Error('Pick a file.');
      if (!about.typeId) throw new Error('Pick a document type.');
      const { blob, name } = await prepareDocument(file);
      if (blob.size > DOCUMENT_MAX_MB * 1024 * 1024) throw new Error(`The file is too big. Pick one under ${DOCUMENT_MAX_MB} MB.`);
      return uploadFile(`${base}?${new URLSearchParams({ ...about, name })}`, blob);
    },
    onSuccess: () => { close(); reload(); },
  });
  const close = () => { setForm(null); save.reset(); };
  const remove = useMutation({ mutationFn: (id: string) => del(`${base}/${id}`), onSuccess: reload });
  const look = (d: EmployeeDocument) => { setOpenError(null); void openInTab(() => getBlob(`${base}/${d.id}/file`)).catch(setOpenError); };
  const set = (p: Partial<Form>) => setForm((f) => f && { ...f, ...p });
  const warning = (d: EmployeeDocument) => documentWarning(d.validUntil, fmt.today(), Number(me?.settings.documentWarnDays ?? 30));

  return (
    <section className="panel documents">
      <div className="section-row">
        <h2>Documents</h2>
        {e.mayChange && <button type="button" className="btn small no-print" onClick={() => setForm({ typeId: '', validUntil: '', note: '', file: null })}>Add document</button>}
      </div>
      <ErrorText error={openError ?? remove.error} />
      {documents.length ? (
        <div className="table-wrap"><table className="grid">
          <thead><tr><th>Document</th><th>Valid until</th><th className="no-print" aria-label="Buttons" /></tr></thead>
          <tbody>{documents.map((d) => {
            const w = warning(d);
            return (
              <tr key={d.id}>
                <td>
                  <button type="button" className="link cell-main" onClick={() => look(d)}>{d.type.name}</button>
                  {d.note && <div>{d.note}</div>}
                  <div className="cell-sub">{d.mime === 'application/pdf' ? 'PDF' : 'Picture'}, {fileSize(d.size)} · added {fmt.dayOf(d.addedAt)} by {d.addedBy}</div>
                </td>
                <td className="nowrap">{d.validUntil ? fmt.date(d.validUntil) : <span className="muted">-</span>}{w && <div><Badge tone={w === 'expired' ? 'danger' : 'warn'}>{w === 'expired' ? 'Expired' : 'Expires soon'}</Badge></div>}</td>
                <td className="no-print"><div className="row-buttons">
                  {e.mayChange && <>
                    <button type="button" className="icon-btn" aria-label={`Change ${d.type.name}`} onClick={() => setForm({ id: d.id, typeId: d.type.id, validUntil: d.validUntil ?? '', note: d.note ?? '', file: null })}><Icon name="Pencil" size={16} /></button>
                    <button type="button" className="icon-btn" aria-label={`Remove ${d.type.name}`} onClick={() => void confirmDelete(`Remove this document (${d.type.name})? It cannot be brought back here.`, () => remove.mutateAsync(d.id))}><Icon name="Trash2" size={16} /></button>
                  </>}
                </div></td>
              </tr>
            );
          })}</tbody>
        </table></div>
      ) : <p className="muted">No documents yet.</p>}

      <FormDialog open={!!form} onClose={close} title={form?.id ? 'Change document' : 'Add document'} subtitle={form?.id ? undefined : `A PDF or a picture, under ${DOCUMENT_MAX_MB} MB. On a phone you can take the photo now.`}
        onSubmit={() => form && save.mutate(form)} busy={save.isPending} error={save.error}>
        {form && (
          <FormGrid cols={2}>
            {!form.id && (
              <Field label="File" span="full" needed>
                <div className="file-drop">
                  <label className="btn">
                    <Icon name="Paperclip" size={16} />{form.file ? 'Pick another file' : 'Pick a file or take a photo'}
                    <input type="file" hidden aria-label="Pick a document" accept="application/pdf,image/*" onChange={(x) => { const file = x.target.files?.[0]; if (file) set({ file }); x.target.value = ''; }} />
                  </label>
                  {form.file && <span>{form.file.name} ({fileSize(form.file.size)})</span>}
                </div>
              </Field>
            )}
            <Field label="Document type" needed hint="The choices are under Lists">
              <select value={form.typeId} onChange={(x) => set({ typeId: x.target.value })}>
                <option value="">Pick a type…</option>{types.data?.filter((t) => t.isActive || t.id === form.typeId).map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
              </select>
            </Field>
            <Field label="Valid until" hint="Only if it expires, such as a CNIC"><input type="date" value={form.validUntil} onChange={(x) => set({ validUntil: x.target.value })} /></Field>
            <Field label="Note" span="full"><input value={form.note} onChange={(x) => set({ note: x.target.value })} /></Field>
          </FormGrid>
        )}
      </FormDialog>
    </section>
  );
}
