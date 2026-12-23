import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { Badge, ErrorText, Field, FormDialog, FormGrid, OkText, PageHeader, TableState } from '@/components/ui';
import { del, downloadFile, get, post, uploadFile } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { confirmDelete } from '@/lib/confirm';

export interface BackupInfo { name: string; kind: 'manual' | 'auto' | 'safety'; createdAt: string; size: number }
interface RestoreResult { rows: number; usersRestored: number; usersSwitchedOff: number; usersSkipped: string[]; safetyCopy: string | null; filesMissing: number }
/** A restore runs in the background on the server; the page asks how it is going every two seconds. */
interface RestoreJob { status: 'running' | 'done' | 'failed'; startedAt: string; finishedAt: string | null; result: RestoreResult | null; error: string | null }

const restoredText = (r: RestoreResult) => {
  const skipped = r.usersSkipped.length ? ` These User IDs are now used by someone else and were not brought back: ${r.usersSkipped.join(', ')}.` : '';
  return `Restored: ${r.rows} records. ${r.usersRestored} users brought back, ${r.usersSwitchedOff} added later switched off. Everyone else must sign in again. A safety copy of the data before the restore is in the list.${skipped}${r.filesMissing ? ` ${r.filesMissing} photos or documents were not found, neither here nor in the backup folder.` : ''}`;
};

const KIND: Record<BackupInfo['kind'], { label: string; tone: 'ok' | 'neutral' | 'warn' }> = {
  manual: { label: 'Made by hand', tone: 'neutral' },
  auto: { label: 'Daily', tone: 'ok' },
  safety: { label: 'Before a restore', tone: 'warn' },
};

export const fileSize = (n: number) => (n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`);
export const whenText = (iso: string, timeZone?: string) => {
  try { return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(new Date(iso)); }
  catch { return new Date(iso).toLocaleString(); }
};

/**
 * The backups of one company: list, back up now, download, restore (from a stored backup or a file), delete.
 * Used by the Super Administrator (Setup → Backups) and by the platform owner for any company (Platform → Backups).
 */
export function CompanyBackups({ base, companyCode, canDeleteAuto = false }: { base: string; companyCode: string; canDeleteAuto?: boolean }) {
  const qc = useQueryClient();
  const { me } = useAuth();
  const tz = String(me?.settings.timezone ?? '') || undefined;
  const key = ['backups', base];
  const list = useQuery({ queryKey: key, queryFn: () => get<BackupInfo[]>(base) });
  const [done, setDone] = useState('');
  const [restore, setRestore] = useState<{ backup?: BackupInfo; file?: File | null } | null>(null);
  const [typed, setTyped] = useState('');
  const [dlError, setDlError] = useState<unknown>(null);
  const [watching, setWatching] = useState(false);
  const [failed, setFailed] = useState('');
  const status = useQuery({
    queryKey: ['restore-status', base], queryFn: () => get<RestoreJob | null>(`${base}/restore-status`),
    refetchInterval: (q) => (q.state.data?.status === 'running' ? 2000 : false),
  });
  const job = status.data ?? null;
  const busy = job?.status === 'running';
  const refresh = () => { qc.invalidateQueries({ queryKey: key }); qc.invalidateQueries({ queryKey: ['platform-backups'] }); };

  const make = useMutation({
    mutationFn: () => post<{ name: string; rows: number }>(base, {}),
    onSuccess: (r) => { setDone(`Backup made: ${r.rows} records saved.`); refresh(); },
  });
  const remove = useMutation({ mutationFn: (b: BackupInfo) => del(`${base}/${encodeURIComponent(b.name)}`), onSuccess: refresh });
  const run = useMutation({
    mutationFn: () => (restore?.file
      ? uploadFile<RestoreJob>(`${base}/restore`, restore.file)
      : post<RestoreJob>(`${base}/${encodeURIComponent(restore!.backup!.name)}/restore`, {})),
    onSuccess: (j) => {
      setRestore(null); setTyped(''); setWatching(true);
      qc.setQueryData(['restore-status', base], j);
    },
  });
  // Someone may have started a restore earlier (another tab, before a reload): follow it too.
  useEffect(() => { if (busy) setWatching(true); }, [busy]);
  useEffect(() => {
    if (!watching || !job || job.status === 'running') return;
    setWatching(false);
    if (job.status === 'failed') setFailed(job.error ?? 'The restore did not finish.');
    if (job.status === 'done' && job.result) {
      setDone(restoredText(job.result));
      qc.invalidateQueries({ predicate: (q) => q.queryKey[0] !== 'me' && q.queryKey[0] !== 'restore-status' });
    }
    refresh();
  }, [watching, job]); // eslint-disable-line react-hooks/exhaustive-deps
  const close = () => { setRestore(null); setTyped(''); run.reset(); };
  const download = (b: BackupInfo) => { setDlError(null); downloadFile(`${base}/${encodeURIComponent(b.name)}/download`, b.name).catch(setDlError); };
  const rows = list.data ?? [];

  return (
    <div>
      <div className="list-bar">
        <button type="button" className="btn primary" disabled={make.isPending} onClick={() => { setDone(''); make.mutate(); }}>{make.isPending ? 'Backing up…' : 'Back up now'}</button>
        <button type="button" className="btn" disabled={busy} onClick={() => { setDone(''); setFailed(''); setRestore({ file: null }); }}>Restore from a file…</button>
      </div>
      <ErrorText error={make.error ?? remove.error ?? dlError} />
      {busy && (
        <div className="alert warn" role="status"><div><strong>Restoring…</strong>
          <p>Started {whenText(job!.startedAt, tz)}. A large company takes a few minutes. You can leave this page: the restore goes on. Ask everyone to stop working until it ends.</p></div></div>
      )}
      {failed && <div className="alert danger" role="alert"><div><strong>The restore did not finish</strong><p>{failed}</p></div></div>}
      {done && <OkText>{done}</OkText>}
      <div className="table-wrap">
        <table className="grid phone-cards">
          <thead><tr><th>Made</th><th>Kind</th><th className="num">Size</th><th /></tr></thead>
          <tbody>
            {rows.map((b) => (
              <tr key={b.name}>
                <td className="card-title"><div className="cell-main">{whenText(b.createdAt, tz)}</div><div className="cell-sub code">{b.name}</div></td>
                <td data-label="Kind"><Badge tone={KIND[b.kind].tone}>{KIND[b.kind].label}</Badge></td>
                <td className="num" data-label="Size">{fileSize(b.size)}</td>
                <td className="num nowrap row-buttons">
                  <button type="button" className="btn small ghost" onClick={() => download(b)}>Download</button>
                  <button type="button" className="btn small ghost" disabled={busy} onClick={() => { setDone(''); setFailed(''); setRestore({ backup: b }); }}>Restore</button>
                  {(b.kind !== 'auto' || canDeleteAuto) && (
                    <button type="button" className="btn small ghost danger" disabled={remove.isPending}
                      onClick={() => void confirmDelete(`Delete the backup made ${whenText(b.createdAt, tz)}? This cannot be undone.`, () => remove.mutateAsync(b))}>Delete</button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <TableState loading={list.isLoading} error={list.error} empty={!list.isLoading && !rows.length} emptyText="No backups yet. Press Back up now to make the first one." />
      </div>

      <FormDialog title="Restore company data" open={!!restore} onClose={close} size="md" submitLabel={run.isPending ? 'Restoring…' : 'Replace all data'}
        onSubmit={() => {
          if (typed.trim().toUpperCase() !== companyCode.toUpperCase()) return;
          if (restore?.file === null) return;
          run.mutate();
        }} busy={run.isPending} error={run.error}>
        {restore && (
          <>
            <div className="alert warn restore-note">
              <div><strong>What happens</strong>
                <p>All of this company's data today is replaced by the backup{restore.backup ? ` made ${whenText(restore.backup.createdAt, tz)}` : ''}.
                A safety copy of today's data is made first, so you can go back. The audit log is kept. You stay signed in;
                everyone else must sign in again. Users added after the backup are switched off.</p></div>
            </div>
              <FormGrid cols={2}>
                {!restore.backup && (
                  <Field label="Backup file" needed span="full" hint="A .json.gz file made by Back up now or Download">
                    <input type="file" accept=".gz,.json,application/gzip,application/json" onChange={(e) => setRestore({ file: e.target.files?.[0] ?? null })} />
                  </Field>
                )}
                <Field label={`Type ${companyCode} to confirm`} needed span="full" error={typed && typed.trim().toUpperCase() !== companyCode.toUpperCase() ? 'That is not the company code.' : undefined} hint="The company code, so nobody restores by mistake">
                  <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
                </Field>
              </FormGrid>
          </>
        )}
      </FormDialog>
    </div>
  );
}

/** Setup → Backups (Super Administrator). */
export function BackupsPage() {
  const { me } = useAuth();
  return (
    <div>
      <PageHeader title="Backups" subtitle="Copies of all this company's data. Download one now and then and keep it off this computer." />
      {me?.company && <CompanyBackups base="/api/v1/backups" companyCode={me.company.code} />}
    </div>
  );
}
