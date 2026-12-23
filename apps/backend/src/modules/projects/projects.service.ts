import { addDays, can, isIsoDate, rolePermissions, todayIn, type AccessInfo, type ModuleKey, type PermissionAction, type SitePersonRole } from '@wfp/shared';
import type { Project, Site, SitePerson } from '@prisma/client';
import type { Tx } from '../../db/prisma';
import type { AuthCtx } from '../../middleware/auth';
import { assertCan, loadAccess } from '../../services/access';
import { audit } from '../../services/audit';
import { getSettings } from '../../services/settings';
import { AppError, badRequest, forbidden, inUse, notFound } from '../../utils/errors';

/**
 * Projects, their sites, and who runs each site. Rights are the "projects" module, per site:
 *  - a site is seen with any projects right in it, also when the site is switched off;
 *  - a project is seen when one of its sites is; an empty project by anyone who may add;
 *  - changing a project needs "change" in every one of its sites.
 */
const MOD: ModuleKey = 'projects';
const iso = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : null);
const toDate = (s?: string | null) => (s ? new Date(`${s}T00:00:00Z`) : null);

function checkDates(start?: string | null, end?: string | null) {
  for (const d of [start, end]) if (d && !isIsoDate(d)) throw badRequest('Pick a valid date.');
  if (start && end && end < start) throw badRequest('The end date is before the start date.');
}

const accessOf = (tx: Tx, ctx: AuthCtx) => loadAccess(tx, ctx, { switchedOff: true });
const may = (a: AccessInfo, action: PermissionAction, siteId?: string) => can(a, MOD, action, siteId);

/** What this person may see, and their rights, read once per request. */
async function visible(tx: Tx, ctx: AuthCtx) {
  const access = await accessOf(tx, ctx);
  assertCan(access, MOD, 'view');
  const all = await tx.site.findMany({ orderBy: [{ kind: 'asc' }, { code: 'asc' }] }); // head_office sorts before site
  const sites = all.filter((s) => may(access, 'view', s.id));
  const seen = new Set(sites.map((s) => s.projectId));
  const used = new Set(all.map((s) => s.projectId));
  const projects = (await tx.project.findMany({ include: { status: true }, orderBy: { code: 'asc' } }))
    .filter((p) => seen.has(p.id) || (!used.has(p.id) && may(access, 'edit')));
  /** May they do this to the project as a whole? */
  const mayProject = (action: PermissionAction, projectId: string) => {
    const own = all.filter((s) => s.projectId === projectId);
    return own.length ? own.every((s) => may(access, action, s.id)) : may(access, action);
  };
  return { access, sites, projects, used, mayProject };
}

const matches = (q: string | undefined, ...values: (string | null)[]) => !q || values.some((v) => v?.toLowerCase().includes(q.toLowerCase()));

// ---- Projects ----

export interface ProjectInput { code: string; name: string; statusId: string; startDate?: string | null; endDate?: string | null; description?: string | null }

const projectRow = (p: Project & { status: { id: string; name: string } }) => ({
  id: p.id, code: p.code, name: p.name, status: { id: p.status.id, name: p.status.name },
  startDate: iso(p.startDate), endDate: iso(p.endDate), description: p.description,
});

export async function listProjects(tx: Tx, ctx: AuthCtx, q?: string) {
  const v = await visible(tx, ctx);
  return v.projects.filter((p) => matches(q, p.code, p.name)).map((p) => ({
    ...projectRow(p),
    siteCount: v.sites.filter((s) => s.projectId === p.id).length,
    mayChange: v.mayProject('change', p.id),
    /** May add a site to it, or move one into it. */ mayAddSite: v.mayProject('edit', p.id),
    mayDelete: !v.used.has(p.id) && v.mayProject('delete', p.id),
  }));
}

async function checkStatus(tx: Tx, statusId: string, current?: string) {
  const s = await tx.listItem.findUnique({ where: { id: statusId } });
  if (!s || s.kind !== 'project_status' || (!s.isActive && s.id !== current)) throw badRequest('Pick a status from the list.');
}

async function checkProjectCode(tx: Tx, code: string, exceptId?: string) {
  if (await tx.project.findFirst({ where: { code, id: { not: exceptId } } })) throw badRequest(`Project code ${code} is already used.`);
}

const projectData = (i: ProjectInput) => ({
  code: i.code, name: i.name, statusId: i.statusId, startDate: toDate(i.startDate), endDate: toDate(i.endDate), description: i.description ?? null,
});

export async function createProject(tx: Tx, ctx: AuthCtx, input: ProjectInput) {
  assertCan(await accessOf(tx, ctx), MOD, 'edit');
  checkDates(input.startDate, input.endDate);
  await checkStatus(tx, input.statusId);
  await checkProjectCode(tx, input.code);
  const row = projectRow(await tx.project.create({ data: { ...projectData(input), tenantId: ctx.tenantId! }, include: { status: true } }));
  await audit(tx, ctx, { action: 'create', entity: 'project', recordId: row.id, after: row });
  return row;
}

async function projectFor(tx: Tx, ctx: AuthCtx, id: string, action: PermissionAction) {
  const v = await visible(tx, ctx);
  assertCan(v.access, MOD, action);
  const p = v.projects.find((x) => x.id === id);
  if (!p) throw notFound('Project');
  if (!v.mayProject(action, id)) throw forbidden('This project has sites you may not change. Ask your administrator.');
  return { p, v };
}

export async function updateProject(tx: Tx, ctx: AuthCtx, id: string, input: ProjectInput) {
  const { p } = await projectFor(tx, ctx, id, 'change');
  checkDates(input.startDate, input.endDate);
  await checkStatus(tx, input.statusId, p.statusId);
  await checkProjectCode(tx, input.code, id);
  const row = projectRow(await tx.project.update({ where: { id }, data: projectData(input), include: { status: true } }));
  await audit(tx, ctx, { action: 'update', entity: 'project', recordId: id, before: projectRow(p), after: row });
  return row;
}

export async function deleteProject(tx: Tx, ctx: AuthCtx, id: string) {
  const { p, v } = await projectFor(tx, ctx, id, 'delete');
  if (v.used.has(id)) throw inUse('This project has sites, so it cannot be deleted. Change its status instead.');
  if (await tx.rule.count({ where: { projectId: id } }) + await tx.ruleRequest.count({ where: { projectId: id } })) throw inUse('This project has HR rules of its own, so it cannot be deleted. Change its status instead.');
  if (await tx.publicHoliday.count({ where: { projectId: id } })) throw inUse('This project has public holidays of its own, so it cannot be deleted. Change its status instead.');
  await tx.project.delete({ where: { id } });
  await audit(tx, ctx, { action: 'delete', entity: 'project', recordId: id, before: projectRow(p) });
}

// ---- Sites ----

export interface PersonInput { id?: string; role: SitePersonRole; userId?: string | null; name?: string | null; phone?: string | null; fromDate?: string | null }
export interface SiteInput {
  code: string; name: string; projectId?: string | null; address?: string | null; phone?: string | null;
  startDate?: string | null; endDate?: string | null; description?: string | null; isActive?: boolean;
  /** Who runs the site now. Left out = unchanged. Someone missing from the list has ended. */
  people?: PersonInput[];
}

type PersonRow = SitePerson & { user: { name: string } | null };
const personRow = (p: PersonRow) => ({
  id: p.id, role: p.role as SitePersonRole, userId: p.userId, name: p.user?.name ?? p.name, phone: p.phone, fromDate: iso(p.fromDate)!, toDate: iso(p.toDate),
});
const siteRow = (s: Site) => ({
  id: s.id, code: s.code, name: s.name, kind: s.kind as 'head_office' | 'site', projectId: s.projectId, address: s.address, phone: s.phone,
  startDate: iso(s.startDate), endDate: iso(s.endDate), description: s.description, isActive: s.isActive,
});

export async function listSites(tx: Tx, ctx: AuthCtx, q?: string) {
  const v = await visible(tx, ctx);
  const ids = v.sites.map((s) => s.id);
  const people = await tx.sitePerson.findMany({
    where: { siteId: { in: ids } }, include: { user: { select: { name: true, role: true, isActive: true } } }, orderBy: [{ fromDate: 'asc' }, { createdAt: 'asc' }],
  });
  const rights = await tx.userSite.findMany({ where: { siteId: { in: ids }, permissions: { has: 'attendance.edit' } }, select: { siteId: true, userId: true } });
  const entersAttendance = new Set(rights.map((r) => `${r.siteId} ${r.userId}`));
  return v.sites.filter((s) => matches(q, s.code, s.name, s.address)).map((s) => ({
    ...siteRow(s),
    people: people.filter((p) => p.siteId === s.id).map((p) => ({
      ...personRow(p),
      /** A timekeeper who cannot enter attendance here yet: the screen offers to fix it. */
      needsRights: p.role === 'timekeeper' && !p.toDate && p.user?.role === 'user' && !entersAttendance.has(`${s.id} ${p.userId}`),
      switchedOff: p.user ? !p.user.isActive : false,
    })),
    mayChange: may(v.access, 'change', s.id),
    mayDelete: s.kind === 'site' && may(v.access, 'delete', s.id),
  }));
}

/** People with a sign-in, for choosing who runs a site: names only. */
export async function peopleOptions(tx: Tx, ctx: AuthCtx) {
  const access = await accessOf(tx, ctx);
  if (!may(access, 'edit')) assertCan(access, MOD, 'change');
  // membership-scope: this company's users only.
  return tx.user.findMany({ where: { tenantId: ctx.tenantId!, isActive: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } });
}

/** Checks the code, dates and project; returns the project the site belongs to (null for the Head Office). */
async function checkSite(tx: Tx, ctx: AuthCtx, input: SiteInput, existing?: Site) {
  checkDates(input.startDate, input.endDate);
  if (await tx.site.findFirst({ where: { code: input.code, id: { not: existing?.id } } })) throw badRequest(`Site code ${input.code} is already used.`);
  if (existing?.kind === 'head_office') return null;
  if (!input.projectId) throw badRequest('Pick the project this site belongs to.');
  if (input.projectId !== existing?.projectId) {
    const v = await visible(tx, ctx);
    if (!v.projects.some((p) => p.id === input.projectId)) throw badRequest('Pick a project from the list.');
    // A site added to a project, or moved into one, changes that project: it needs the right to change every site of it.
    if (!v.mayProject('edit', input.projectId)) throw forbidden('You may only look at that project. Pick a project you may change.');
  }
  return input.projectId;
}

const siteData = (i: SiteInput) => ({
  code: i.code, name: i.name, address: i.address ?? null, phone: i.phone ?? null,
  startDate: toDate(i.startDate), endDate: toDate(i.endDate), description: i.description ?? null,
});

/** Saves who runs the site now. Nobody is overwritten: a person who leaves gets an end date, so the history stays. */
async function savePeople(tx: Tx, ctx: AuthCtx, siteId: string, people: PersonInput[]) {
  const today = todayIn(String((await getSettings(tx, ctx.tenantId!)).timezone));
  const current = await tx.sitePerson.findMany({ where: { siteId, toDate: null } });
  const kept = new Set<string>();
  const seen = new Set<string>();
  for (const p of people) {
    const old = p.id ? current.find((c) => c.id === p.id) : undefined;
    if (p.id && !old) throw badRequest('The people of this site were changed by someone else. Close and open it again.');
    if (p.role === 'timekeeper' && !p.userId) throw badRequest('A timekeeper needs a sign-in. Pick a user.');
    const user = p.userId ? await tx.user.findFirst({ where: { id: p.userId, tenantId: ctx.tenantId! } }) : null;
    if (p.userId && (!user || (!user.isActive && old?.userId !== user.id))) throw badRequest('Pick a person from the list of users.');
    const name = user?.name ?? p.name?.trim();
    if (!name) throw badRequest('Pick or type a name for each person.');
    const same = `${p.role} ${user?.id ?? name.toLowerCase()}`;
    if (seen.has(same)) throw badRequest(`${name} is in the list twice.`);
    seen.add(same);
    if (p.fromDate && !isIsoDate(p.fromDate)) throw badRequest('Pick a valid date.');
    const data = { role: p.role, userId: user?.id ?? null, name, phone: p.phone ?? null };
    if (old && old.role === p.role && old.userId === data.userId) {
      kept.add(old.id);
      await tx.sitePerson.update({ where: { id: old.id }, data: { ...data, fromDate: toDate(p.fromDate) ?? old.fromDate } });
      continue;
    }
    // Another role or another user: the old row ends below, and this one starts today unless a new date was given.
    const from = old && p.fromDate === iso(old.fromDate) ? today : p.fromDate || today;
    await tx.sitePerson.create({ data: { ...data, tenantId: ctx.tenantId!, siteId, fromDate: toDate(from)! } });
  }
  for (const c of current.filter((x) => !kept.has(x.id))) {
    // Added today (or for later) and taken out again: it never counted.
    if (iso(c.fromDate)! >= today) await tx.sitePerson.delete({ where: { id: c.id } });
    else await tx.sitePerson.update({ where: { id: c.id }, data: { toDate: toDate(addDays(today, -1)) } });
  }
}

const currentPeople = async (tx: Tx, siteId: string) =>
  (await tx.sitePerson.findMany({ where: { siteId, toDate: null }, include: { user: { select: { name: true } } }, orderBy: [{ role: 'asc' }, { name: 'asc' }] })).map(personRow);

/**
 * Rights in a site that was just added: for users marked "also in new sites", and for the person adding it.
 * They get only the rights they already have in EVERY one of their sites, so nobody gains a right they did not have.
 */
async function giveNewSite(tx: Tx, ctx: AuthCtx, siteId: string) {
  const users = await tx.user.findMany({
    where: { tenantId: ctx.tenantId!, role: 'user', OR: [{ newSites: true }, { id: ctx.userId }] }, include: { siteAccess: true },
  });
  const given: { user: string; permissions: string[] }[] = [];
  for (const u of users) {
    const [first, ...rest] = u.siteAccess;
    const permissions = (first?.permissions ?? []).filter((p) => rest.every((r) => r.permissions.includes(p)));
    if (!permissions.length) continue;
    await tx.userSite.create({ data: { tenantId: ctx.tenantId!, userId: u.id, siteId, permissions } });
    given.push({ user: u.loginId, permissions });
  }
  return given;
}

export async function createSite(tx: Tx, ctx: AuthCtx, input: SiteInput) {
  assertCan(await accessOf(tx, ctx), MOD, 'edit');
  const max = Number((await getSettings(tx, ctx.tenantId!)).maxSites) || 0;
  if (max && (await tx.site.count()) >= max) throw new AppError(403, 'limit', `Your plan allows ${max} site${max === 1 ? '' : 's'}. Ask the platform owner to raise the limit.`);
  const projectId = await checkSite(tx, ctx, input);
  const site = await tx.site.create({ data: { ...siteData(input), tenantId: ctx.tenantId!, kind: 'site', projectId, isActive: input.isActive ?? true } });
  await savePeople(tx, ctx, site.id, input.people ?? []);
  const rightsGiven = await giveNewSite(tx, ctx, site.id);
  const after = { ...siteRow(site), people: await currentPeople(tx, site.id) };
  await audit(tx, ctx, { action: 'create', entity: 'site', recordId: site.id, siteId: site.id, after: { ...after, rightsGiven } });
  return after;
}

async function siteFor(tx: Tx, ctx: AuthCtx, id: string, action: PermissionAction) {
  const access = await accessOf(tx, ctx);
  assertCan(access, MOD, action);
  const site = await tx.site.findUnique({ where: { id } });
  // A site they cannot see is "not found", so its existence is not given away.
  if (!site || !may(access, 'view', id)) throw notFound('Site');
  assertCan(access, MOD, action, id);
  return site;
}

/** A site with people working at it stays on: switched off, they would drop out of attendance. */
async function nobodyWorksAt(tx: Tx, ctx: AuthCtx, siteId: string) {
  const today = toDate(todayIn(String((await getSettings(tx, ctx.tenantId!)).timezone)))!;
  const n = await tx.assignment.count({ where: { siteId, OR: [{ toDate: null }, { toDate: { gte: today } }] } });
  if (n) throw inUse(`${n === 1 ? '1 person still works' : `${n} people still work`} at this site. Move them, or record their last day, then switch it off.`);
}

export async function updateSite(tx: Tx, ctx: AuthCtx, id: string, input: SiteInput) {
  const site = await siteFor(tx, ctx, id, 'change');
  if (site.kind === 'head_office' && input.isActive === false) throw badRequest('The Head Office cannot be switched off.');
  if (input.isActive === false && site.isActive) await nobodyWorksAt(tx, ctx, id);
  const projectId = await checkSite(tx, ctx, input, site);
  const before = { ...siteRow(site), people: await currentPeople(tx, id) };
  const saved = await tx.site.update({ where: { id }, data: { ...siteData(input), projectId, isActive: input.isActive ?? site.isActive } });
  if (input.people) await savePeople(tx, ctx, id, input.people);
  const after = { ...siteRow(saved), people: await currentPeople(tx, id) };
  await audit(tx, ctx, { action: 'update', entity: 'site', recordId: id, siteId: id, before, after });
  return after;
}

/** Why a site cannot be deleted (empty = it can). Attendance needs no check of its own: who is marked there works or worked there. */
export async function siteUsage(tx: Tx, id: string): Promise<string[]> {
  const reasons: string[] = [];
  if (await tx.assignment.count({ where: { siteId: id } })) return ['people work or worked there'];
  if (await tx.transfer.count({ where: { OR: [{ fromSiteId: id }, { toSiteId: id }] } })) return ['there are site transfers to or from it'];
  if (await tx.rule.count({ where: { siteId: id } }) + await tx.ruleRequest.count({ where: { siteId: id } })) return ['it has HR rules of its own'];
  if (await tx.publicHoliday.count({ where: { siteId: id } })) return ['it has public holidays of its own'];
  if (await tx.auditLog.count({ where: { siteId: id, entity: { not: 'site' } } })) reasons.push('entries were made in it');
  if (await tx.sitePerson.count({ where: { siteId: id, toDate: { not: null } } })) reasons.push('it has a history of people who ran it');
  return reasons;
}

export async function deleteSite(tx: Tx, ctx: AuthCtx, id: string) {
  const site = await siteFor(tx, ctx, id, 'delete');
  if (site.kind === 'head_office') throw inUse('The Head Office cannot be deleted.');
  const reasons = await siteUsage(tx, id);
  if (reasons.length) throw inUse(`This site cannot be deleted because ${reasons.join(' and ')}. Switch it off instead.`);
  const before = { ...siteRow(site), people: await currentPeople(tx, id) };
  await tx.site.delete({ where: { id } });
  await audit(tx, ctx, { action: 'delete', entity: 'site', recordId: id, before });
}

/** Super Administrator: gives a site's timekeeper the ready-made Timekeeper rights there, keeping what they already have. */
export async function giveTimekeeperRights(tx: Tx, ctx: AuthCtx, siteId: string, personId: string) {
  const p = await tx.sitePerson.findFirst({ where: { id: personId, siteId, role: 'timekeeper', toDate: null }, include: { user: true } });
  if (!p?.user) throw notFound('Timekeeper');
  if (p.user.role !== 'user') return; // a Super Administrator has every right already
  const { enabledModules } = await accessOf(tx, ctx);
  const key = { userId_siteId: { userId: p.user.id, siteId } };
  const have = (await tx.userSite.findUnique({ where: key }))?.permissions ?? [];
  const permissions = [...new Set([...have, ...rolePermissions('timekeeper', enabledModules)])];
  await tx.userSite.upsert({ where: key, create: { tenantId: ctx.tenantId!, userId: p.user.id, siteId, permissions }, update: { permissions } });
  await audit(tx, ctx, { action: 'update', entity: 'user', recordId: p.user.id, before: { siteId, permissions: have }, after: { siteId, permissions } });
}
