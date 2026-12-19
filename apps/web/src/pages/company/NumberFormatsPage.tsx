import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { formatDocNumber } from '@wfp/shared';
import { useState } from 'react';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Field, FormDialog, FormGrid, FormSection, PageHeader, TableState } from '@/components/ui';
import { get, put } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useWorkSite } from '@/lib/workSite';

interface Row { code: string; name: string; prefix: string; format: string; padding: number; used: number; next: string | null }
interface Data { site: { id: string; code: string; name: string } | null; fiscalYear: number; types: Row[] }

const TOKENS = [
  { token: '{PREFIX}', what: 'the prefix (e.g. CP)' },
  { token: '{SITE}', what: 'the site code (e.g. HO)' },
  { token: '{YY}', what: 'the financial year, two digits (26)' },
  { token: '{YYYY}', what: 'the financial year, four digits (2026)' },
  { token: '{SEQ}', what: 'the running number (00001)' },
];

/**
 * Setup → Number formats (Super Administrator): how each kind of document is numbered. The counter runs per type, site and
 * financial year, so the format keeps all four parts; the owner changes the prefix, the order, the separators
 * and how many digits. Numbers already given never change.
 */
export function NumberFormatsPage() {
  const qc = useQueryClient();
  const { me } = useAuth();
  const [work] = useWorkSite();
  const [siteId, setSiteId] = useState(work || '');
  const data = useQuery({ queryKey: ['number-formats', siteId], queryFn: () => get<Data>(`/api/v1/number-formats${siteId ? `?siteId=${siteId}` : ''}`) });
  const [form, setForm] = useState<Row | null>(null);
  const save = useMutation({
    mutationFn: (r: Row) => put(`/api/v1/number-formats/${r.code}`, { prefix: r.prefix, format: r.format, padding: r.padding }),
    onSuccess: () => { setForm(null); qc.invalidateQueries({ queryKey: ['number-formats'] }); },
  });
  const d = data.data;
  const site = d?.site;
  const preview = form && site ? formatDocNumber(form.format, form.prefix.toUpperCase(), site.code, d!.fiscalYear, form.used + 1, Number(form.padding) || 1) : '';

  return (
    <div className="report-page">
      <PageHeader title="Number formats" subtitle="How each kind of document is numbered. Numbers restart every financial year in every site." actions={<ExportButtons disabled={!d?.types.length} />} />
      <PrintHead title="Number formats" details={[site?.name]} />
      {(me?.sites.length ?? 0) > 1 && (
        <div className="no-print"><FormGrid cols={4}>
          <Field label="Next numbers in">
            <select value={site?.id ?? ''} onChange={(e) => setSiteId(e.target.value)}>
              {me!.sites.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </Field>
        </FormGrid></div>
      )}
      <div className="table-wrap" style={{ marginTop: 16 }}>
        <table className="grid">
          <thead><tr><th>Document</th><th>Prefix</th><th>Format</th><th className="num">Digits</th><th>Next number{site ? ` (${site.name})` : ''}</th></tr></thead>
          <tbody>
            {d?.types.map((t) => (
              <tr key={t.code} className="clickable" onClick={() => setForm(t)}>
                <td className="cell-main">{t.name}</td><td className="code">{t.prefix}</td><td className="code muted">{t.format}</td>
                <td className="num">{t.padding}</td><td className="code">{t.next}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <TableState loading={data.isLoading} error={data.error} empty={!!d && !d.types.length} />
      </div>

      <FormDialog title={form ? `${form.name} numbers` : ''} open={!!form} onClose={() => { setForm(null); save.reset(); }}
        onSubmit={() => form && save.mutate(form)} busy={save.isPending} error={save.error}>
        {form && (
          <>
            <FormSection title="Format">
              <FormGrid cols={3}>
                <Field label="Prefix" hint="Letters or digits, up to 8"><input value={form.prefix} maxLength={8} autoFocus onChange={(e) => setForm({ ...form, prefix: e.target.value.toUpperCase() })} /></Field>
                <Field label="Format" span={2} hint="Keep all four parts; change order and separators"><input value={form.format} onChange={(e) => setForm({ ...form, format: e.target.value })} /></Field>
                <Field label="Digits" hint="Running number width"><input type="number" min={1} max={10} value={form.padding} onChange={(e) => setForm({ ...form, padding: Number(e.target.value) })} /></Field>
                <Field label="Next number" span={2} hint={site ? `In ${site.name}, this financial year. Saved numbers stay as they are.` : undefined}><input readOnly value={preview} /></Field>
              </FormGrid>
            </FormSection>
            <FormSection title="Parts you can use">
              <div className="table-wrap">
                <table className="grid"><tbody>{TOKENS.map((t) => (
                  <tr key={t.token} className="clickable" onClick={() => !form.format.includes(t.token) && setForm({ ...form, format: `${form.format}-${t.token}` })}>
                    <td className="code">{t.token}</td><td className="muted">{t.what}</td>
                  </tr>
                ))}</tbody></table>
              </div>
            </FormSection>
          </>
        )}
      </FormDialog>
    </div>
  );
}
