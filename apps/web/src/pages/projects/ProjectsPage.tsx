import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { can, SITE_PERSON_LABELS, SITE_PERSON_ROLES, type SitePersonRole } from '@wfp/shared';
import { Fragment, useState } from 'react';
import { Icon } from '@/components/Icon';
import { CodeInput } from '@/components/CodeInput';
import { nextCode, projectCode } from '@/lib/codes';
import { ExportButtons, PrintHead } from '@/components/PrintPage';
import { Badge, Field, FormDialog, FormGrid, FormSection, ListHeader, TableState, Toggle, useAddParam } from '@/components/ui';
import { del, get, post, put } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { confirmDelete } from '@/lib/confirm';
import { useFormat } from '@/lib/format';
import { useList } from '@/lib/lists';
import { toast } from '@/lib/toast';
import { useOpenParam } from '@/lib/useOpenParam';

interface Project {
  id: string; code: string; name: string; status: { id: string; name: string }; startDate: string | null; endDate: string | null;
  description: string | null; siteCount: number; mayChange: boolean; mayAddSite: boolean; mayDelete: boolean;
}
interface Person {
  id: string; role: SitePersonRole; userId: string | null; name: string; phone: string | null; fromDate: string; toDate: string | null;
  needsRights: boolean; switchedOff: boolean;
}
interface Site {
  id: string; code: string; name: string; kind: 'head_office' | 'site'; projectId: string | null; address: string | null; phone: string | null;
  startDate: string | null; endDate: string | null; description: string | null; isActive: boolean; people: Person[]; mayChange: boolean; mayDelete: boolean;
}
interface ProjectForm { id?: string; code: string; name: string; statusId: string; startDate: string; endDate: string; description: string }
interface PersonForm { key: string; id?: string; role: SitePersonRole; userId: string; name: string; phone: string; fromDate: string }
interface SiteForm {
  id?: string; kind: Site['kind']; code: string; name: string; projectId: string; address: string; phone: string;
  startDate: string; endDate: string; description: string; isActive: boolean; people: PersonForm[];
}

const projectForm = (p: Project): ProjectForm => ({
  id: p.id, code: p.code, name: p.name, statusId: p.status.id, startDate: p.startDate ?? '', endDate: p.endDate ?? '', description: p.description ?? '',
});
const current = (s: Site) => s.people.filter((p) => !p.toDate);
const siteForm = (s: Site): SiteForm => ({
  id: s.id, kind: s.kind, code: s.code, name: s.name, projectId: s.projectId ?? '', address: s.address ?? '', phone: s.phone ?? '',
  startDate: s.startDate ?? '', endDate: s.endDate ?? '', description: s.description ?? '', isActive: s.isActive,
  people: current(s).map((p) => ({ key: p.id, id: p.id, role: p.role, userId: p.userId ?? '', name: p.name, phone: p.phone ?? '', fromDate: p.fromDate })),
});
const has = (q: string, ...values: (string | null)[]) => values.some((v) => v?.toLowerCase().includes(q));

/** Projects with their sites, the Head Office, and who runs each place. Shows only the sites the person may see. */
export function ProjectsPage() {
  const qc = useQueryClient();
  const { me, refresh } = useAuth();
  const fmt = useFormat();
  const [filter, setFilter] = useState('');
  const [project, setProject] = useState<ProjectForm | null>(null);
  const [site, setSite] = useState<SiteForm | null>(null);

  const projects = useQuery({ queryKey: ['projects'], queryFn: () => get<Project[]>('/api/v1/projects') });
  const sites = useQuery({ queryKey: ['sites', ''], queryFn: () => get<Site[]>('/api/v1/sites?q=') });
  const statuses = useList('project_status');
  const mayAdd = !!me && can(me, 'projects', 'edit');
  const mayPick = mayAdd || (!!me && can(me, 'projects', 'change'));
  const people = useQuery({ queryKey: ['site-people-options'], queryFn: () => get<{ id: string; name: string }[]>('/api/v1/sites/people-options'), enabled: mayPick });

  const openProject = projects.data?.find((p) => p.id === project?.id);
  const openSite = sites.data?.find((s) => s.id === site?.id);
  const editProject = (p: Project) => setProject(projectForm(p));
  const editSite = (s: Site) => setSite(siteForm(s));
  useOpenParam(projects.data, editProject);
  useOpenParam(sites.data, editSite, 'site');

  const firstStatus = statuses.data?.find((s) => s.isActive && s.code === 'ACTIVE') ?? statuses.data?.find((s) => s.isActive);
  const addProject = () => setProject({ code: '', name: '', statusId: firstStatus?.id ?? '', startDate: '', endDate: '', description: '' });
  const addSite = (projectId = projects.data?.length === 1 ? projects.data[0]!.id : '') =>
    setSite({ kind: 'site', code: '', name: '', projectId, address: '', phone: '', startDate: '', endDate: '', description: '', isActive: true, people: [] });
  useAddParam(mayAdd ? () => addSite() : undefined, 'site');

  const reload = () => { void qc.invalidateQueries({ queryKey: ['projects'] }); void qc.invalidateQueries({ queryKey: ['sites'] }); refresh(); };
  const closeProject = () => { setProject(null); saveProject.reset(); removeProject.reset(); };
  const closeSite = () => { setSite(null); saveSite.reset(); removeSite.reset(); giveRights.reset(); };
  const saveProject = useMutation({ mutationFn: (f: ProjectForm) => (f.id ? put(`/api/v1/projects/${f.id}`, f) : post('/api/v1/projects', f)), onSuccess: () => { closeProject(); reload(); } });
  const removeProject = useMutation({ mutationFn: (id: string) => del(`/api/v1/projects/${id}`), onSuccess: () => { closeProject(); reload(); } });
  const saveSite = useMutation({
    mutationFn: (f: SiteForm) => { const body = { ...f, people: f.people.map(({ key: _key, ...p }) => p) }; return f.id ? put(`/api/v1/sites/${f.id}`, body) : post('/api/v1/sites', body); },
    onSuccess: () => { closeSite(); reload(); },
  });
  const removeSite = useMutation({ mutationFn: (id: string) => del(`/api/v1/sites/${id}`), onSuccess: () => { closeSite(); reload(); } });
  const giveRights = useMutation({
    mutationFn: (p: { siteId: string; personId: string }) => post(`/api/v1/sites/${p.siteId}/people/${p.personId}/rights`, {}),
    onSuccess: () => { toast('Timekeeper rights given.'); reload(); },
  });

  const setPerson = (key: string, change: Partial<PersonForm>) => setSite((f) => f && { ...f, people: f.people.map((p) => (p.key === key ? { ...p, ...change } : p)) });

  // A project stays in the list when it matches, or when one of its sites does.
  const q = filter.trim().toLowerCase();
  const siteFits = (s: Site) => !q || has(q, s.code, s.name, s.address, ...current(s).map((p) => p.name));
  const projectFits = (p: Project) => !q || has(q, p.code, p.name, p.status.name);
  const head = sites.data?.find((s) => s.kind === 'head_office');
  const groups = (projects.data ?? [])
    .map((p) => ({ p, sites: (sites.data ?? []).filter((s) => s.projectId === p.id && (projectFits(p) || siteFits(s))) }))
    .filter((g) => projectFits(g.p) || g.sites.length);
  const showHead = !!head && siteFits(head);
  const dates = (a: string | null, b: string | null) => (a || b ? `${a ? fmt.date(a) : '…'} to ${b ? fmt.date(b) : '…'}` : '');

  const namesOf = (s: Site, role: SitePersonRole) => current(s).filter((p) => p.role === role);
  const siteLine = (s: Site) => (
    <tr key={s.id} className="clickable" onClick={() => editSite(s)}>
      <td className={`card-title${s.kind === 'site' ? ' indent-1' : ''}`}><div className="cell-main">{s.name}</div><div className="cell-sub code">{s.code}</div></td>
      <td data-label="Location" className={s.address ? undefined : 'card-hide'}>{s.address ?? <span className="muted">-</span>}</td>
      {SITE_PERSON_ROLES.map((role) => (
        <td key={role} data-label={SITE_PERSON_LABELS[role]} className={namesOf(s, role).length ? undefined : 'card-hide'}>
          {namesOf(s, role).map((p) => <div key={p.id}>{p.name}{p.switchedOff ? ' (switched off)' : ''}</div>)}
          {namesOf(s, role).some((p) => p.needsRights) && <Badge tone="warn">Needs rights</Badge>}
          {!namesOf(s, role).length && <span className="muted">-</span>}
        </td>
      ))}
      <td data-label="Status">{s.isActive ? <Badge tone="ok">Active</Badge> : <Badge>Switched off</Badge>}</td>
    </tr>
  );

  const readOnlySite = !!site?.id && !openSite?.mayChange;
  const readOnlyProject = !!project?.id && !openProject?.mayChange;
  const past = openSite?.people.filter((p) => p.toDate) ?? [];
  const waiting = openSite ? current(openSite).filter((p) => p.needsRights && site?.people.some((x) => x.id === p.id)) : [];

  const count = (n: number, one: string, many: string) => `${n.toLocaleString('en')} ${n === 1 ? one : many}`;

  // Excel: one line per site (and per project without sites), everything in its own column.
  const excel = () => {
    const about = (p?: Project) => (p ? [p.code, p.name, p.status.name, fmt.date(p.startDate), fmt.date(p.endDate)] : ['', '', '', '', '']);
    const line = (s: Site, p?: Project) => [...about(p), s.code, s.name, s.address ?? '', s.phone ?? '',
      ...SITE_PERSON_ROLES.map((r) => namesOf(s, r).map((x) => x.name).join(', ')), fmt.date(s.startDate), fmt.date(s.endDate), s.isActive ? 'Active' : 'Switched off'];
    return [['Project code', 'Project', 'Project status', 'Project start', 'Project end', 'Site code', 'Site', 'Location', 'Phone', ...SITE_PERSON_ROLES.map((r) => SITE_PERSON_LABELS[r]), 'Site start', 'Site end', 'Site status'],
      ...(showHead ? [line(head)] : []),
      ...groups.flatMap(({ p, sites: own }) => (own.length ? own.map((s) => line(s, p)) : [about(p)]))];
  };

  return (
    <div className="report-page">
      <ListHeader title="Projects and Sites" subtitle="Construction projects, their sites and the Head Office." search={filter} onSearch={setFilter}
        onAdd={mayAdd ? addProject : undefined} addLabel="Add project"
        tools={<>
          <ExportButtons disabled={!showHead && !groups.length} rows={excel} />
          {mayAdd && <button type="button" className="btn" onClick={() => addSite()} disabled={!projects.data?.length} title={projects.data?.length ? undefined : 'Add a project first'}><Icon name="Plus" size={16} />Add site</button>}
        </>}
        filters={<span className="list-count">{projects.data && sites.data && `${count(groups.length, 'project', 'projects')}, ${count(groups.reduce((n, g) => n + g.sites.length, 0), 'site', 'sites')}`}</span>} />
      <PrintHead title="Projects and Sites" details={[q && `Filter: ${filter.trim()}`]} />
      <div className="table-wrap table-scroll">
        <table className="grid site-list">
          <thead><tr><th>Site</th><th>Location</th>{SITE_PERSON_ROLES.map((r) => <th key={r}>{SITE_PERSON_LABELS[r]}</th>)}<th>Status</th></tr></thead>
          <tbody>
            {showHead && siteLine(head)}
            {groups.map(({ p, sites: own }) => (
              <Fragment key={p.id}>
                <tr className="group-row clickable" onClick={() => editProject(p)}>
                  <td colSpan={5} className="card-title">
                    <span className="project-line"><Icon name="HardHat" size={16} />{p.name} <span className="cell-sub code">{p.code}</span> <span className="cell-sub">{dates(p.startDate, p.endDate)}</span></span>
                  </td>
                  <td><Badge>{p.status.name}</Badge></td>
                </tr>
                {own.map(siteLine)}
                {!p.siteCount && (
                  <tr><td colSpan={6} className="card-title indent-1 muted">No sites yet. {mayAdd && p.mayAddSite && <button type="button" className="link-btn no-print" onClick={() => addSite(p.id)}>Add the first site</button>}</td></tr>
                )}
              </Fragment>
            ))}
          </tbody>
        </table>
        <TableState loading={projects.isLoading || sites.isLoading} error={projects.error ?? sites.error}
          empty={!!projects.data && !!sites.data && !groups.length && (!showHead || !q)}
          emptyText={q ? 'Nothing matches.' : 'No projects yet. Add a project, then its sites.'} />
      </div>

      <FormDialog title={project?.id ? project.name || 'Edit project' : 'Add project'} open={!!project} onClose={closeProject}
        onSubmit={() => project && !readOnlyProject && saveProject.mutate(project)} readOnly={readOnlyProject} busy={saveProject.isPending} error={saveProject.error ?? removeProject.error}
        extraButtons={openProject?.mayDelete && <button type="button" className="btn danger" onClick={() => void confirmDelete('Delete this project?', () => removeProject.mutateAsync(openProject.id))}>Delete</button>}>
        {project && (
          <fieldset className="plain" disabled={readOnlyProject}>
            <FormGrid cols={2}>
              <Field label="Project name" needed><input value={project.name} onChange={(e) => setProject({ ...project, name: e.target.value })} /></Field>
              <Field label="Project code" needed hint="Short, e.g. CANAL">
                <CodeInput maxLength={20} value={project.code} onChange={(v) => setProject({ ...project, code: v.toUpperCase() })}
                  suggestion={project.id ? undefined : projectCode(project.name, projects.data?.map((p) => p.code) ?? [])} />
              </Field>
              <Field label="Start date"><input type="date" value={project.startDate} onChange={(e) => setProject({ ...project, startDate: e.target.value })} /></Field>
              <Field label="End date"><input type="date" value={project.endDate} onChange={(e) => setProject({ ...project, endDate: e.target.value })} /></Field>
              <Field label="Status" needed hint="The choices are under Lists">
                <select value={project.statusId} onChange={(e) => setProject({ ...project, statusId: e.target.value })}>
                  <option value="">Pick a status…</option>
                  {statuses.data?.filter((s) => s.isActive || s.id === project.statusId).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </Field>
              <Field label="Description" span="full"><textarea rows={3} value={project.description} onChange={(e) => setProject({ ...project, description: e.target.value })} /></Field>
            </FormGrid>
          </fieldset>
        )}
      </FormDialog>

      <FormDialog size="lg" parts title={site?.id ? site.name || 'Edit site' : 'Add site'} open={!!site} onClose={closeSite}
        onSubmit={() => site && !readOnlySite && saveSite.mutate(site)} readOnly={readOnlySite} busy={saveSite.isPending} error={saveSite.error ?? removeSite.error ?? giveRights.error}
        extraButtons={openSite?.mayDelete && <button type="button" className="btn danger" onClick={() => void confirmDelete('Delete this site?', () => removeSite.mutateAsync(openSite.id))}>Delete</button>}>
        {site && (
          <fieldset className="plain" disabled={readOnlySite}>
            <FormSection title={site.kind === 'head_office' ? 'Head Office' : 'Site'}>
              <FormGrid cols={3}>
                <Field label="Code" needed hint="Used in document numbers, e.g. S01">
                  <CodeInput maxLength={10} value={site.code} onChange={(v) => setSite({ ...site, code: v.toUpperCase() })}
                    suggestion={site.id ? undefined : nextCode(sites.data?.map((s) => s.code) ?? [], 'S01')} />
                </Field>
                <Field label="Name" span={2} needed><input value={site.name} onChange={(e) => setSite({ ...site, name: e.target.value })} /></Field>
                {site.kind === 'site' && (
                  <Field label="Project" needed>
                    <select value={site.projectId} onChange={(e) => setSite({ ...site, projectId: e.target.value })}>
                      <option value="">Pick a project…</option>
                      {projects.data?.filter((p) => p.mayAddSite || p.id === openSite?.projectId).map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                    </select>
                  </Field>
                )}
                <Field label="Location" span={2}><input value={site.address} onChange={(e) => setSite({ ...site, address: e.target.value })} /></Field>
                <Field label="Phone"><input value={site.phone} onChange={(e) => setSite({ ...site, phone: e.target.value })} /></Field>
              </FormGrid>
            </FormSection>
            {site.kind === 'site' && (
              <FormSection title="Dates and status">
                <FormGrid cols={3}>
                  <Field label="Start date"><input type="date" value={site.startDate} onChange={(e) => setSite({ ...site, startDate: e.target.value })} /></Field>
                  <Field label="End date"><input type="date" value={site.endDate} onChange={(e) => setSite({ ...site, endDate: e.target.value })} /></Field>
                  <Field label="Status"><Toggle checked={site.isActive} disabled={readOnlySite} onChange={(v) => setSite({ ...site, isActive: v })} text={site.isActive ? 'Active' : 'Switched off'} /></Field>
                </FormGrid>
              </FormSection>
            )}
            <FormSection title="Notes">
              <Field label="Description"><textarea rows={2} value={site.description} onChange={(e) => setSite({ ...site, description: e.target.value })} /></Field>
            </FormSection>

            <FormSection title="Who runs it" description="Managers and supervisors can be typed in. A timekeeper needs a sign-in. When someone is replaced, the old name stays in the history below.">
              <div className="site-people">
              {site.people.length > 0 && <div className="person-row person-heads" aria-hidden="true"><span>Role</span><span>Person</span><span>Name</span><span>Phone</span><span>From</span><span /></div>}
              {site.people.map((p) => (
                <div className="person-row" key={p.key}>
                  <select aria-label="Role" value={p.role} onChange={(e) => setPerson(p.key, { role: e.target.value as SitePersonRole })}>
                    {SITE_PERSON_ROLES.map((r) => <option key={r} value={r}>{SITE_PERSON_LABELS[r]}</option>)}
                  </select>
                  <select aria-label="Person" value={p.userId} onChange={(e) => setPerson(p.key, { userId: e.target.value, name: '' })}>
                    <option value="">{p.role === 'timekeeper' ? 'Pick a user…' : 'Type a name'}</option>
                    {p.userId && !people.data?.some((u) => u.id === p.userId) && <option value={p.userId}>{p.name}</option>}
                    {people.data?.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
                  </select>
                  {p.userId || p.role === 'timekeeper' ? <span className="person-blank" /> : <input aria-label="Name" placeholder="Name" value={p.name} onChange={(e) => setPerson(p.key, { name: e.target.value })} />}
                  <input aria-label="Phone" placeholder="Phone" value={p.phone} onChange={(e) => setPerson(p.key, { phone: e.target.value })} />
                  <input aria-label="From date" type="date" value={p.fromDate} onChange={(e) => setPerson(p.key, { fromDate: e.target.value })} />
                  <button type="button" className="icon-btn" aria-label={`Remove ${p.name || 'this person'}`} onClick={() => setSite({ ...site, people: site.people.filter((x) => x.key !== p.key) })}><Icon name="X" size={16} /></button>
                </div>
              ))}
              {!site.people.length && <p className="muted small">Nobody named yet.</p>}
              {!readOnlySite && (
                <button type="button" className="btn" onClick={() => setSite({ ...site, people: [...site.people, {
                  key: crypto.randomUUID?.() ?? String(Math.random()), role: SITE_PERSON_ROLES.find((r) => !site.people.some((p) => p.role === r)) ?? 'timekeeper', userId: '', name: '', phone: '', fromDate: fmt.today(),
                }] })}><Icon name="Plus" size={16} />Add person</button>
              )}
              {waiting.map((p) => (
                <div className="alert warn" key={p.id}>
                  <span>{p.name} cannot enter attendance at this site yet. {me?.role !== 'company_owner' && 'Ask your Super Administrator to give them the rights.'}</span>
                  {me?.role === 'company_owner' && <button type="button" className="btn" disabled={giveRights.isPending} onClick={() => giveRights.mutate({ siteId: openSite!.id, personId: p.id })}>Give timekeeper rights</button>}
                </div>
              ))}
              {past.length > 0 && (
                <details>
                  <summary className="muted small">Earlier people ({past.length})</summary>
                  <ul className="past-people">{past.map((p) => <li key={p.id}>{p.name}, {SITE_PERSON_LABELS[p.role]}, {dates(p.fromDate, p.toDate)}</li>)}</ul>
                </details>
              )}
              </div>
            </FormSection>
          </fieldset>
        )}
      </FormDialog>
    </div>
  );
}
