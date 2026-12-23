import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ACCESS_LEVEL_LABELS, ACCESS_LEVELS, extraRightsFor, levelKeys, levelOf, moduleKeys, MODULES, PASSWORD_MAX, PIN_LENGTH, passwordMin, ROLE_LABELS, ROLE_TEMPLATES, rolePermissions, type AccessLevel, type ModuleKey } from '@wfp/shared';
import { useState } from 'react';
import { CodeInput } from '@/components/CodeInput';
import { loginIdFor } from '@/lib/codes';
import { Icon } from '@/components/Icon';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Badge, Field, FormDialog, FormGrid, FormSection, Initials, ListHeader, Segmented, TableState, Toggle } from '@/components/ui';
import { del, get, post, put } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { useFormat } from '@/lib/format';
import { useOpenParam } from '@/lib/useOpenParam';
import { askConfirm, confirmDelete } from '@/lib/confirm';
import { toast } from '@/lib/toast';

const YES_NO = [{ value: 'no' as const, label: '–' }, { value: 'yes' as const, label: 'Yes' }];

interface Access { siteId: string; permissions: string[] }
interface UserRow { id: string; loginId: string; name: string; role: 'company_owner' | 'user'; isActive: boolean; newSites: boolean; lastLoginAt: string | null; locked: boolean; phoneCode: boolean; mobile: string | null; pin: boolean; access: Access[] }
interface Site { id: string; code: string; name: string; isActive: boolean }
interface Form { id?: string; loginId: string; name: string; password: string; role: 'company_owner' | 'user'; isActive: boolean; newSites: boolean; access: Access[] }
/** Reports only has View; the others have the whole ladder. */
const levelsOf = (m: ModuleKey) => ACCESS_LEVELS.filter((l) => l === 'none' || levelKeys(m, l).length === ACCESS_LEVELS.indexOf(l))
  .filter((l) => m !== 'reports' || l === 'none' || l === 'view').map((value) => ({ value, label: ACCESS_LEVEL_LABELS[value] }));
const toForm = (u: UserRow): Form => ({ id: u.id, loginId: u.loginId, name: u.name, password: '', role: u.role, isActive: u.isActive, newSites: u.newSites, access: u.access });

/**
 * Super Administrator: who can sign in, and what each user may do in each site: per module – / View / Add / Change / Delete
 * (each includes the ones before), and extra switches (back-dating, seeing wages, approvals).
 * Start from a ready-made role or copy another user; "Same for all sites" applies each change to every site.
 */
export function UsersPage() {
  const qc = useQueryClient();
  const { me } = useAuth();
  const fmt = useFormat();
  const [q, setQ] = useState('');
  const [form, setForm] = useState<Form | null>(null);
  const [allSites, setAllSites] = useState(true);
  const list = useQuery({ queryKey: ['users', q], queryFn: () => get<UserRow[]>(`/api/v1/users?q=${encodeURIComponent(q)}`) });
  const all = useQuery({ queryKey: ['users', ''], queryFn: () => get<UserRow[]>('/api/v1/users?q=') }); // User IDs in use, whatever the filter
  const sites = useQuery({ queryKey: ['sites', ''], queryFn: () => get<Site[]>('/api/v1/sites?q=') });
  const activeSites = sites.data?.filter((b) => b.isActive) ?? [];
  const modules = MODULES.filter((m) => me?.enabledModules.includes(m.key));
  // "Same for all sites" starts on only when every site has the same rights: otherwise one change would reach sites the person does not work in.
  const edit = (u: UserRow) => {
    const keys = activeSites.map((s) => [...(u.access.find((a) => a.siteId === s.id)?.permissions ?? [])].sort().join());
    setAllSites(!!sites.data && new Set(keys).size <= 1);
    setForm(toForm(u));
  };
  useOpenParam(sites.data && list.data, edit);

  const close = () => { setForm(null); save.reset(); remove.reset(); codeOff.reset(); setPinNow.reset(); pinAway.reset(); setPin({ mobile: '', pin: '' }); };
  const done = () => { close(); qc.invalidateQueries({ queryKey: ['users'] }); };
  const save = useMutation({ mutationFn: (f: Form) => (f.id ? put(`/api/v1/users/${f.id}`, f) : post('/api/v1/users', f)), onSuccess: done });
  const remove = useMutation({ mutationFn: (id: string) => del(`/api/v1/users/${id}`), onSuccess: done });

  const codeOff = useMutation({ mutationFn: (id: string) => post(`/api/v1/users/${id}/phone-code/off`, {}), onSuccess: () => { done(); toast('Phone code switched off.'); } });
  const phoneCodeOn = !!form?.id && form.id !== me?.user.id && !!all.data?.find((u) => u.id === form.id)?.phoneCode;
  const askCodeOff = async () => {
    if (await askConfirm({ title: 'Switch off the phone code?', text: `${form!.name} is signed out, and signs in with the password alone until the phone code is set up again. Do this only when you are sure who is asking.`, ok: 'Switch off', danger: true })) codeOff.mutate(form!.id!);
  };

  // PIN sign-in (company rule keeperSignIn = "pin"): a mobile number and a 6-digit PIN, for users only, set apart from Save.
  const pinOn = me?.settings.keeperSignIn === 'pin';
  const saved = all.data?.find((u) => u.id === form?.id);
  const [pin, setPin] = useState({ mobile: '', pin: '' });
  const pinDone = (text: string) => { setPin({ mobile: '', pin: '' }); qc.invalidateQueries({ queryKey: ['users'] }); toast(text); };
  const setPinNow = useMutation({ mutationFn: () => put(`/api/v1/users/${form!.id}/pin`, { mobile: pin.mobile || saved?.mobile || '', pin: pin.pin }), onSuccess: () => pinDone('PIN set. They are signed out and sign in with the new PIN.') });
  const pinAway = useMutation({ mutationFn: () => del(`/api/v1/users/${form!.id}/pin`), onSuccess: () => pinDone('PIN taken away. They sign in with User ID and password.') });
  const askPinAway = async () => {
    if (await askConfirm({ title: 'Take the PIN away?', text: `${form!.name} is signed out and signs in with User ID and password from now on.`, ok: 'Take it away', danger: true })) pinAway.mutate();
  };

  const keysIn = (f: Form, siteId: string) => f.access.find((a) => a.siteId === siteId)?.permissions ?? [];
  /** Changes the keys of one site (or of every site with "Same for all sites"). */
  const change = (siteId: string, fn: (keys: string[]) => string[]) => setForm((f) => {
    if (!f) return f;
    const ids = allSites ? activeSites.map((b) => b.id) : [siteId];
    return { ...f, access: [...f.access.filter((a) => !ids.includes(a.siteId)), ...ids.map((id) => ({ siteId: id, permissions: fn(keysIn(f, id)) }))] };
  });
  const level = (f: Form, siteId: string, mod: ModuleKey) => levelOf(mod, keysIn(f, siteId));
  const setLevel = (siteId: string, mod: ModuleKey, lvl: AccessLevel) =>
    change(siteId, (keys) => [...keys.filter((k) => !(moduleKeys(mod) as string[]).includes(k)), ...levelKeys(mod, lvl)]);
  const has = (f: Form, siteId: string, key: string) => keysIn(f, siteId).includes(key);
  const setKey = (siteId: string, key: string, on: boolean) => change(siteId, (keys) => [...keys.filter((k) => k !== key), ...(on ? [key] : [])]);
  /** Every site gets the same keys (a role, or another user's first site). */
  const fillAll = (keys: string[], newSites: boolean) => setForm((f) => f && { ...f, newSites, access: activeSites.map((b) => ({ siteId: b.id, permissions: [...keys] })) });
  const rights = extraRightsFor(me?.enabledModules ?? []);
  const others = (list.data ?? []).filter((u) => u.role === 'user' && u.id !== form?.id && u.access.length);
  const siteCodes = (u: UserRow) => u.access.map((a) => sites.data?.find((b) => b.id === a.siteId)?.code).filter(Boolean).join(', ');

  const status = (u: UserRow) => (!u.isActive ? 'Switched off' : u.locked ? 'Locked' : 'Active');
  const sitesText = (u: UserRow) => (u.role === 'company_owner' ? 'All' : siteCodes(u) || '-');
  const lastSignIn = (u: UserRow) => (u.lastLoginAt ? fmt.dateTime(u.lastLoginAt) : 'Never');
  const excel = () => [['Name', 'User ID', 'Role', 'Sites', 'Last sign-in', 'Phone code', ...(pinOn ? ['PIN sign-in'] : []), 'Status'],
    ...(list.data ?? []).map((u) => [u.name, u.loginId, ROLE_LABELS[u.role], sitesText(u), lastSignIn(u), u.phoneCode ? 'On' : 'Off', ...(pinOn ? [u.mobile ?? ''] : []), status(u)])];

  return (
    <div className="report-page">
      <ListHeader title="Users" subtitle="Who can sign in, and what they can do in each site." search={q} onSearch={setQ} filters={<span className="list-count">{list.data?.length ?? 0} {list.data?.length === 1 ? 'user' : 'users'}</span>} addLabel="Add user" tools={<ExportButtons disabled={!list.data?.length} rows={excel} />}
        onAdd={() => { setAllSites(true); setForm({ loginId: '', name: '', password: '', role: 'user', isActive: true, newSites: false, access: [] }); }} />
      <PrintHead title="Users" details={[q && `Filter: ${q}`]} />
      <div className="table-wrap">
        <table className="grid phone-cards">
          <thead><tr><th>User</th><th>Role</th><th>Sites</th><th>Last sign-in</th><th>Phone code</th>{pinOn && <th>PIN sign-in</th>}<th>Status</th></tr></thead>
          <tbody>
            {list.data?.map((u) => (
              <tr key={u.id} className="clickable" onClick={() => edit(u)}>
                <td className="who card-title"><Initials name={u.name} /><div className="cell-main">{u.name}</div><div className="cell-sub">{u.loginId}</div></td>
                <td data-label="Role">{ROLE_LABELS[u.role]}</td>
                <td data-label="Sites">{sitesText(u)}</td>
                <td className="muted" data-label="Last sign-in">{lastSignIn(u)}</td>
                <td data-label="Phone code">{u.phoneCode ? 'On' : <span className="muted">Off</span>}</td>
                {pinOn && <td data-label="PIN sign-in">{u.mobile ?? <span className="muted">-</span>}</td>}
                <td data-label="Status"><Badge tone={!u.isActive ? 'neutral' : u.locked ? 'warn' : 'ok'}>{status(u)}</Badge></td>
              </tr>
            ))}
          </tbody>
        </table>
        <TableState loading={list.isLoading} error={list.error} empty={list.data?.length === 0} />
      </div>

      <FormDialog size="lg" parts title={form?.id ? form.name || 'Edit user' : 'Add user'} open={!!form} onClose={close}
        onSubmit={() => form && save.mutate(form)} busy={save.isPending} error={save.error ?? remove.error ?? codeOff.error ?? setPinNow.error ?? pinAway.error}
        extraButtons={form?.id && form.id !== me?.user.id && <button type="button" className="btn danger" onClick={() => void confirmDelete('Delete this user?', () => remove.mutateAsync(form.id!))}>Delete</button>}>
        {form && (
          <>
            <FormSection title="Sign-in">
              <FormGrid cols={3}>
                <Field label="Name" needed><input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} /></Field>
                <Field label="User ID" needed hint="Used to sign in"><CodeInput maxLength={30} value={form.loginId} onChange={(loginId) => setForm({ ...form, loginId })} suggestion={form.id ? undefined : loginIdFor(form.name, all.data?.map((u) => u.loginId) ?? [])} /></Field>
                <Field label={form.id ? 'New password' : 'Password'} needed={!form.id} hint={form.id ? 'Leave empty to keep the current one' : `At least ${passwordMin(me?.settings.passwordMinLength)} characters`}>
                  <input type="password" autoComplete="new-password" maxLength={PASSWORD_MAX} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
                </Field>
                <Field label="Role" span={2}>
                  <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Form['role'] })}>
                    <option value="user">User: only the sites and modules below</option>
                    <option value="company_owner">Super Administrator: everything</option>
                  </select>
                </Field>
                <Field label="Can sign in"><Toggle checked={form.isActive} onChange={(v) => setForm({ ...form, isActive: v })} text={form.isActive ? 'Yes' : 'No (switched off)'} /></Field>
                {phoneCodeOn && (
                  <Field label="Phone code" hint="Only if they lost their phone and recovery codes">
                    <button type="button" className="btn" aria-label="Switch off their phone code" disabled={codeOff.isPending} onClick={() => void askCodeOff()}>Switch off their phone code</button>
                  </Field>
                )}
              </FormGrid>
            </FormSection>

            {pinOn && form.role === 'user' && (
              <FormSection title="PIN sign-in" description="Instead of User ID and password: the mobile number and a 6-digit PIN. Easier on a phone but easier to guess, so give it only to people who enter attendance.">
                {!form.id ? <p className="muted">Save the user first, then open them again to give a PIN.</p> : (
                  <FormGrid cols={3}>
                    <Field label="Mobile number" hint={saved?.pin ? `Now: ${saved.mobile}` : 'Like 0300 1234567'}>
                      <input type="tel" inputMode="tel" placeholder={saved?.mobile ?? '03XX XXXXXXX'} value={pin.mobile} onChange={(e) => setPin({ ...pin, mobile: e.target.value })} />
                    </Field>
                    <Field label={saved?.pin ? 'New PIN' : 'PIN'} hint="6 digits; not one digit again and again, not 123456">
                      <input type="password" inputMode="numeric" autoComplete="new-password" maxLength={PIN_LENGTH} value={pin.pin} onChange={(e) => setPin({ ...pin, pin: e.target.value.replace(/\D/g, '') })} />
                    </Field>
                    <div className="field">{/* not a label: it holds two buttons */}
                      <span className="field-label">Save the PIN</span>
                      <div className="pin-actions">
                        <button type="button" className="btn" disabled={setPinNow.isPending || pin.pin.length !== PIN_LENGTH || (!pin.mobile && !saved?.mobile)} onClick={() => setPinNow.mutate()}>{saved?.pin ? 'Change PIN' : 'Set PIN'}</button>
                        {saved?.pin && <button type="button" className="btn danger" disabled={pinAway.isPending} onClick={() => void askPinAway()}>Take PIN away</button>}
                      </div>
                    </div>
                  </FormGrid>
                )}
              </FormSection>
            )}

            {form.role === 'user' && (
              <FormSection title="Access per site" description="Each step includes the ones before: View sees, Add makes new entries, Change changes saved ones, Delete deletes. – hides the module.">
                <FormGrid cols={3}>
                  <Field label="Start from a role" hint="Fills every site; change any step after">
                    <select value="" onChange={(e) => e.target.value && fillAll(rolePermissions(e.target.value, me?.enabledModules ?? []), e.target.value !== 'timekeeper')}>
                      <option value="">Pick a role…</option>
                      {ROLE_TEMPLATES.map((r) => <option key={r.key} value={r.key} title={r.about}>{r.name}</option>)}
                    </select>
                  </Field>
                  <Field label="Copy from user" hint="Their access in their first site, for every site">
                    <select value="" onChange={(e) => { const u = others.find((x) => x.id === e.target.value); if (u) fillAll(u.access[0]!.permissions, u.newSites); }} disabled={!others.length}>
                      <option value="">{others.length ? 'Pick a user…' : 'No other users yet'}</option>
                      {others.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                    </select>
                  </Field>
                  <Field label="Also in new sites" hint="Sites added later: the rights they have in all their sites">
                    <Toggle checked={form.newSites} onChange={(v) => setForm({ ...form, newSites: v })} text={form.newSites ? 'Yes' : 'No, only the sites below'} />
                  </Field>
                  {activeSites.length > 1 && (
                    <Field label="Same for all sites" hint="A change in one site applies to every site">
                      <Toggle checked={allSites} onChange={setAllSites} text={allSites ? 'Yes' : 'No, each site on its own'} />
                    </Field>
                  )}
                </FormGrid>
                <div className="table-wrap table-scroll wide-part">
                  <table className="grid matrix">
                    <thead><tr><th>Module</th>{activeSites.map((b) => <th key={b.id}>{b.code}</th>)}</tr></thead>
                    <tbody>
                      {modules.map((m) => (
                        <tr key={m.key}>
                          <td><span><Icon name={m.icon} size={16} />{m.name}</span></td>
                          {activeSites.map((b) => (
                            <td key={b.id}>
                              <Segmented label={`${m.name} in ${b.code}`} value={level(form, b.id, m.key)} options={levelsOf(m.key)} onChange={(v) => setLevel(b.id, m.key, v)} />
                            </td>
                          ))}
                        </tr>
                      ))}
                      <tr className="matrix-head"><td colSpan={activeSites.length + 1}>Extra switches</td></tr>
                      {rights.map((r) => (
                        <tr key={r.key}>
                          <td><span title={r.about}><Icon name={r.icon} size={16} />{r.name}</span></td>
                          {activeSites.map((b) => (
                            <td key={b.id}>
                              <Segmented label={`${r.name} in ${b.code}`} value={has(form, b.id, r.key) ? 'yes' : 'no'} options={YES_NO} onChange={(v) => setKey(b.id, r.key, v === 'yes')} />
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="muted small">Approving is always a separate switch: adding or changing something never includes approving it. Point at a switch to read what it does.</p>
              </FormSection>
            )}
          </>
        )}
      </FormDialog>
    </div>
  );
}
