import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Badge, ErrorText, FormSection, OkText, PageHeader, TableState } from '@/components/ui';
import { del, downloadFile, get, post } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { CompanyBackups, fileSize, whenText, type BackupInfo } from '../company/BackupsPage';
import { confirmDelete } from '@/lib/confirm';

interface Dump { name: string; kind: 'manual' | 'auto'; createdAt: string; size: number }
interface RunResult {
  at: string; companies: number; failed: string[]; database: string | null; databaseError: string | null; removed: number;
  copy?: { dir: string; copied?: number; removed?: number; error?: string };
}
interface Data {
  companies: { id: string; code: string; name: string; status: string; count: number; last: BackupInfo | null }[];
  database: Dump[];
  pgDump: string | null;
  folder: string;
  lastRun: RunResult | null;
  running: boolean;
  schedule: { daily: boolean; time: string; keepDays: number; timezone: string; copyDir: string | null };
}

const runText = (r: RunResult, tz?: string) =>
  `${whenText(r.at, tz)}: ${r.companies} companies saved${r.failed.length ? `, failed: ${r.failed.join(', ')}` : ''}; `
  + `${r.database ? 'whole database copied' : r.databaseError ? `whole database NOT copied (${r.databaseError})` : 'whole database not copied'}`
  + `${r.removed ? `; ${r.removed} old daily copies removed` : ''}`
  + `${!r.copy ? '' : r.copy.error ? `; the outside copy FAILED (${r.copy.error})` : `; outside copy: ${r.copy.copied} new files`}.`;

/**
 * Platform → Backups: the whole database (pg_dump), the daily schedule, and every company's own backups.
 * The whole database is put back by hand (README, "Restore the whole database"); one company is restored here.
 */
export function PlatformBackupsPage() {
  const qc = useQueryClient();
  const { me } = useAuth();
  const tz = String(me?.settings.timezone ?? '') || undefined;
  const data = useQuery({ queryKey: ['platform-backups'], queryFn: () => get<Data>('/api/v1/platform/backups') });
  const refresh = () => qc.invalidateQueries({ queryKey: ['platform-backups'] });
  const [done, setDone] = useState('');
  const [dlError, setDlError] = useState<unknown>(null);
  const [company, setCompany] = useState<Data['companies'][number] | null>(null);

  const runAll = useMutation({ mutationFn: () => post<RunResult>('/api/v1/platform/backups/run', {}), onSuccess: (r) => { setDone(`Done. ${runText(r, tz)}`); refresh(); } });
  const dump = useMutation({ mutationFn: () => post<Dump>('/api/v1/platform/backups/database', {}), onSuccess: (d) => { setDone(`Whole database copied (${fileSize(d.size)}).`); refresh(); } });
  const removeDump = useMutation({ mutationFn: (d: Dump) => del(`/api/v1/platform/backups/database/${encodeURIComponent(d.name)}`), onSuccess: refresh });
  const d = data.data;
  const busy = runAll.isPending || dump.isPending || !!d?.running;

  return (
    <div className="platform-backups">
      <PageHeader title="Backups" subtitle="The whole database and every company's own backup files." />

      <FormSection title="Daily backup" description={d && (
        <>
          {d.schedule.daily ? `Every day at ${d.schedule.time} (${d.schedule.timezone}), while the program is running. Daily copies are kept ${d.schedule.keepDays} days.` : 'Switched off.'}
          {' '}Change this in <Link to="/platform/settings">Platform settings</Link>.
          <br />Files are kept in <span className="code">{d.folder}</span>.
          {d.schedule.copyDir
            ? <> After each daily run they are also copied to <span className="code">{d.schedule.copyDir}</span>.</>
            : <> There is no second folder for an outside copy, so copy this folder to another disk now and then. To add one, run the server setup again with a backup copy folder.</>}
        </>
      )}>
        <div className="list-bar">
          <button type="button" className="btn primary" disabled={busy} onClick={() => { setDone(''); runAll.mutate(); }}>{runAll.isPending || d?.running ? 'Backing up…' : 'Back up everything now'}</button>
          <button type="button" className="btn" disabled={busy || !d?.pgDump} onClick={() => { setDone(''); dump.mutate(); }}>{dump.isPending ? 'Copying…' : 'Copy the whole database only'}</button>
        </div>
        {d && !d.pgDump && <p className="muted">pg_dump was not found, so the whole database cannot be copied. Install the PostgreSQL tools or set PG_DUMP_PATH in the .env file. Company files still work.</p>}
        {d?.lastRun && <p className="muted">Last run {runText(d.lastRun, tz)}</p>}
        <ErrorText error={runAll.error ?? dump.error ?? removeDump.error ?? dlError} />
        {done && <OkText>{done}</OkText>}
      </FormSection>

      <section className="panel">
        <div className="section-row"><div><h2>Whole database</h2><p className="muted small">Every company, user, setting and the audit log in one file. It is put back by hand with pg_restore: see the README.</p></div></div>
        <div className="table-wrap">
          <table className="grid phone-cards">
            <thead><tr><th>Made</th><th>Kind</th><th className="num">Size</th><th /></tr></thead>
            <tbody>
              {d?.database.map((x) => (
                <tr key={x.name}>
                  <td className="card-title"><div className="cell-main">{whenText(x.createdAt, tz)}</div><div className="cell-sub code">{x.name}</div></td>
                  <td data-label="Kind"><Badge tone={x.kind === 'auto' ? 'ok' : 'neutral'}>{x.kind === 'auto' ? 'Daily' : 'Made by hand'}</Badge></td>
                  <td className="num" data-label="Size">{fileSize(x.size)}</td>
                  <td className="num nowrap row-buttons">
                    <button type="button" className="btn small ghost" onClick={() => { setDlError(null); downloadFile(`/api/v1/platform/backups/database/${encodeURIComponent(x.name)}/download`, x.name).catch(setDlError); }}>Download</button>
                    <button type="button" className="btn small ghost danger" onClick={() => void confirmDelete(`Delete the copy made ${whenText(x.createdAt, tz)}?`, () => removeDump.mutateAsync(x))}>Delete</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <TableState loading={data.isLoading} error={data.error} empty={!!d && !d.database.length} emptyText="No copies of the whole database yet." />
        </div>
      </section>

      <section className="panel">
        <div className="section-row"><div><h2>Companies</h2><p className="muted small">Pick a company to see its backups, make one, download it or restore it.</p></div></div>
        <div className="table-wrap">
          <table className="grid">
            <thead><tr><th>Company</th><th className="num">Backups</th><th>Newest</th></tr></thead>
            <tbody>
              {d?.companies.map((c) => (
                <tr key={c.id} className={`clickable${company?.id === c.id ? ' selected' : ''}`} onClick={() => setCompany(c)}>
                  <td><div className="cell-main">{c.name}</div><div className="cell-sub">{c.code}{c.status !== 'active' ? ' · switched off' : ''}</div></td>
                  <td className="num">{c.count}</td>
                  <td>{c.last ? whenText(c.last.createdAt, tz) : <span className="muted">None yet</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <TableState loading={data.isLoading} empty={!!d && !d.companies.length} />
        </div>
      </section>

      {company && (
        <section>
          <h2>Backups of {company.name}</h2>
          <CompanyBackups key={company.id} base={`/api/v1/platform/backups/companies/${company.id}`} companyCode={company.code} canDeleteAuto />
        </section>
      )}
    </div>
  );
}
