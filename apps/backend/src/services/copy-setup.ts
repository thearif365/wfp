import { settingDef, todayIn } from '@wfp/shared';
import type { Prisma } from '@prisma/client';
import type { Tx } from '../db/prisma';

/**
 * "Copy setup from a company" when the platform owner adds a company: the way the company works, never its people or pay.
 * Copied: lists, attendance statuses, number formats, company-wide rules in force (today and later), company-wide public holidays
 * from this year on, and the Super Administrator's settings (business rules, employee numbers). Not copied: projects, sites,
 * users, employees, attendance, leave, payroll, files, and anything set for one project, site or person (those do not exist there).
 * Roles are built-in templates, so every company has the same ones already.
 *
 * readSetup runs in the source company's context, writeSetup in the new company's (row-level security keeps them apart).
 */
export async function readSetup(tx: Tx, tenantId: string) {
  const own = await tx.companySetting.findMany({ where: { tenantId } });
  const tz = String(own.find((s) => s.key === 'timezone')?.value ?? (await tx.platformSetting.findUnique({ where: { key: 'timezone' } }))?.value ?? 'Asia/Karachi');
  const today = new Date(`${todayIn(tz)}T00:00:00Z`);
  const yearStart = new Date(Date.UTC(today.getUTCFullYear(), 0, 1));
  const [company, lists, statuses, series, rules, holidays] = await Promise.all([
    tx.company.findUniqueOrThrow({ where: { id: tenantId }, select: { name: true } }),
    tx.listItem.findMany({ where: { tenantId }, orderBy: [{ kind: 'asc' }, { sort: 'asc' }] }),
    tx.attendanceStatus.findMany({ where: { tenantId }, orderBy: { sort: 'asc' } }),
    tx.docSeries.findMany({ where: { tenantId } }),
    tx.rule.findMany({
      where: { tenantId, status: 'active', projectId: null, siteId: null, employeeId: null, OR: [{ toDate: null }, { toDate: { gte: today } }] },
      orderBy: [{ key: 'asc' }, { fromDate: 'asc' }],
    }),
    tx.publicHoliday.findMany({ where: { tenantId, projectId: null, siteId: null, toDate: { gte: yearStart } }, orderBy: { fromDate: 'asc' } }),
  ]);
  // Only the Super Administrator's own settings; currency, time zone and limits come from the Add company form.
  const settings = own.filter((s) => settingDef(s.key)?.scope === 'company' && s.key !== 'showGettingReady');
  return { name: company.name, lists, statuses, series, rules, holidays, settings };
}
export type Setup = Awaited<ReturnType<typeof readSetup>>;

export async function writeSetup(tx: Tx, tenantId: string, s: Setup, by: { id: string; name: string }) {
  const json = (v: Prisma.JsonValue) => v as Prisma.InputJsonValue;
  if (s.lists.length) await tx.listItem.createMany({
    data: s.lists.map((l) => ({ tenantId, kind: l.kind, code: l.code, name: l.name, extra: json(l.extra), sort: l.sort, isActive: l.isActive })),
  });
  if (s.statuses.length) await tx.attendanceStatus.createMany({
    data: s.statuses.map((a) => ({ tenantId, code: a.code, name: a.name, nameUr: a.nameUr, meaning: a.meaning, category: a.category, isActive: a.isActive, sort: a.sort })),
  });
  if (s.series.length) await tx.docSeries.createMany({
    data: s.series.map((d) => ({ tenantId, code: d.code, name: d.name, prefix: d.prefix, format: d.format, padding: d.padding, isActive: d.isActive })),
  });
  if (s.rules.length) await tx.rule.createMany({
    data: s.rules.map((r) => ({
      tenantId, key: r.key, category: r.category, value: json(r.value), before: json(r.before), fromDate: r.fromDate, toDate: r.toDate,
      status: 'active', reason: `Copied from ${s.name}`, createdBy: by.name, createdById: by.id,
    })),
  });
  if (s.holidays.length) await tx.publicHoliday.createMany({
    data: s.holidays.map((h) => ({ tenantId, name: h.name, nameUr: h.nameUr, fromDate: h.fromDate, toDate: h.toDate, labor: h.labor, staff: h.staff, expected: h.expected })),
  });
  for (const x of s.settings) await tx.companySetting.create({ data: { tenantId, key: x.key, value: json(x.value) } });
  return { lists: s.lists.length, statuses: s.statuses.length, numberFormats: s.series.length, rules: s.rules.length, holidays: s.holidays.length, settings: s.settings.length };
}
