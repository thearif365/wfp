import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { MODULE_KEYS, permissionsFor, rolePermissions } from '@wfp/shared';
import { createApp } from '../src/app';
import { provisionCompany } from '../src/services/company-setup';
import { admin, dropCompany, makeCompany, makeUser, signIn } from './helpers';
import { apiRoutes, key, PUBLIC } from './routes';

/**
 * Site limits, on every API route. The person tested has EVERY right in site "Mine" and none in site "Hidden".
 * EVERY ROUTE MUST BE IN ONE OF THE THREE LISTS BELOW. A new route fails the first test until it is:
 *   OWNER    only the Super Administrator: the person tested is refused;
 *   NO_SITE  holds nothing that belongs to a site (say why);
 *   SITE     belongs to sites: give the request aimed at "Hidden" and the answer it must get.
 * Besides, no answer of any GET route may contain anything from "Hidden".
 */
const app = createApp();
const PW = 'Sl#12345';
const MARK = 'ZZHIDDEN';
const w = { mine: '', hidden: '', mineProject: '', hiddenProject: '', person: '', status: '', mason: '', worker: '', moved: '', pay: '', doc: '', docType: '', transfer: '', own: '', rule: '', personRule: '', ask: '', personAsk: '', holiday: '', sheet: '', correction: '', overtime: '', present: '', notice: '', paidLeave: '', leave: '', medical: '', food: '', payItem: '', advance: '', repaid: '', payAdj: '', run: '', runItem: '' };

const OWNER = [
  'get /company', 'put /company', 'get /users', 'post /users', 'put /users/:id', 'post /users/:id/phone-code/off', 'put /users/:id/pin', 'delete /users/:id/pin', 'delete /users/:id',
  'post /lists/:kind', 'put /lists/:kind/:id', 'delete /lists/:kind/:id',
  'get /number-formats', 'put /number-formats/:code', 'get /audit',
  'get /backups', 'post /backups', 'get /backups/restore-status', 'get /backups/:name/download', 'post /backups/:name/restore', 'post /backups/restore', 'delete /backups/:name',
  'post /sites/:id/people/:personId/rights',
  'get /getting-ready', 'put /getting-ready',
];
const NO_SITE: Record<string, string> = {
  'post /auth/logout': 'own account', 'get /auth/me': 'own account (its sites are checked below)', 'put /auth/me/theme': 'own account',
  'put /auth/me/screen-size': 'own account', 'put /auth/me/favorites': 'own account', 'put /auth/me/create-menu': 'own account', 'put /auth/me/password': 'own account',
  'post /auth/me/phone-code/start': 'own account', 'post /auth/me/phone-code/confirm': 'own account', 'post /auth/me/phone-code/off': 'own account', 'post /auth/me/phone-code/recovery': 'own account',
  'get /lists/:kind': 'company lists, the same for every site',
  'post /projects': 'a new project has no sites yet',
  'get /transfers/rules': 'two rules that are the same for the whole company',
  'get /employees/next-number': 'one number series for the whole company',
  'post /attendance-statuses': 'the same for every site; needs the right at all of them (calendar.test.ts)', 'put /attendance-statuses/:id': 'as above', 'delete /attendance-statuses/:id': 'as above',
  'get /attendance-statuses': 'the same for every site',
  'get /sites/people-options': 'names of the company\'s users, to choose from',
  'get /payroll/period': 'the pay schedule is one rule for the whole company',
  'get /notifications/preferences': 'own account', 'put /notifications/preferences': 'own account',
};
interface Probe { path: () => string; body?: () => object | Buffer; status: number }
const project = () => ({ code: 'P9', name: 'Taken over', statusId: w.status });
const site = (projectId: string) => ({ code: 'S9', name: 'Taken over', projectId, people: [] });
const hours = (at: object) => ({ key: 'hours.standard', value: { hours: 9 }, from: '2027-06-01', reason: 'x', ...at });
const off = (at: object) => ({ name: 'x', from: '2027-06-01', to: '2027-06-01', ...at });
const worker = (siteId?: string, cnic = '3520255555551') => ({ category: 'labor', name: 'Taken over', designationId: w.mason, joiningDate: '2026-01-01', cnic, siteId });
const SITE: Record<string, Probe[]> = {
  'get /search': [{ path: () => `/search?q=${MARK}`, status: 200 }, { path: () => '/search?q=zz', status: 200 }],
  'get /projects': [{ path: () => '/projects', status: 200 }, { path: () => `/projects?q=${MARK}`, status: 200 }],
  'put /projects/:id': [{ path: () => `/projects/${w.hiddenProject}`, body: project, status: 404 }],
  'delete /projects/:id': [{ path: () => `/projects/${w.hiddenProject}`, status: 404 }],
  'get /sites': [{ path: () => '/sites', status: 200 }, { path: () => `/sites?q=${MARK}`, status: 200 }],
  'post /sites': [{ path: () => '/sites', body: () => site(w.hiddenProject), status: 400 }],
  'put /sites/:id': [
    { path: () => `/sites/${w.hidden}`, body: () => site(w.mineProject), status: 404 },
    { path: () => `/sites/${w.mine}`, body: () => site(w.hiddenProject), status: 400 }, // moving their own site into a project they cannot see
  ],
  'delete /sites/:id': [{ path: () => `/sites/${w.hidden}`, status: 404 }],
  'get /employees': [
    { path: () => '/employees?status=all', status: 200 }, { path: () => `/employees?q=${MARK}&status=all`, status: 200 },
    { path: () => `/employees?siteId=${w.hidden}`, status: 200 }, { path: () => `/employees?projectId=${w.hiddenProject}`, status: 200 },
  ],
  'get /employees/sites': [{ path: () => '/employees/sites', status: 200 }],
  'post /employees': [
    { path: () => '/employees', body: () => worker(w.hidden), status: 400 },
    { path: () => '/employees', body: () => worker(w.mine, '3520244444441'), status: 409 }, // the CNIC of someone at the hidden site: refused without a name
  ],
  // Checking a sheet answers 200 with the problems; nobody may be added, and no name given away.
  'post /employees/import': [true, false].map((save) => ({
    path: () => '/employees/import', status: 200, body: () => ({ category: 'labor', save, siteId: w.hidden, rows: [
      { row: 2, name: 'Taken over', designation: 'MASON', site: 'ZZB', joiningDate: '2026-01-01', cnic: '3520255555551' },
      { row: 3, name: 'Taken over', designation: 'MASON', joiningDate: '2026-01-01', cnic: '3520255555561' },
      { row: 4, name: `${MARK} worker`, designation: 'MASON', site: 'MINE', joiningDate: '2026-01-01', cnic: '3520244444441' },
    ] }),
  })),
  // "moved" works at their own site now and was at the hidden one before: the profile must not name it.
  'get /employees/:id': [{ path: () => `/employees/${w.worker}`, status: 404 }, { path: () => `/employees/${w.moved}`, status: 200 }],
  'put /employees/:id': [{ path: () => `/employees/${w.worker}`, body: () => worker(), status: 404 }],
  'delete /employees/:id': [{ path: () => `/employees/${w.worker}`, status: 404 }],
  'post /employees/:id/pay': [{ path: () => `/employees/${w.worker}/pay`, body: () => ({ fromDate: '2026-06-01', amount: 1, reason: 'x' }), status: 404 }],
  'delete /employees/:id/pay/:payId': [{ path: () => `/employees/${w.worker}/pay/${w.pay}`, status: 404 }],
  'post /employees/:id/leave': [{ path: () => `/employees/${w.worker}/leave`, body: () => ({ lastDay: '2026-06-01' }), status: 404 }],
  'post /employees/:id/come-back': [
    { path: () => `/employees/${w.worker}/come-back`, body: () => ({ fromDate: '2026-06-01', siteId: w.mine }), status: 404 },
    { path: () => `/employees/${w.moved}/come-back`, body: () => ({ fromDate: '2026-12-01', siteId: w.hidden }), status: 400 },
  ],
  // Asking, deciding and cancelling. "transfer" moves the hidden worker inside hidden ground; "own" is the moved worker's earlier transfer in.
  'get /employees/:id/history': [{ path: () => `/employees/${w.worker}/history`, status: 404 }, { path: () => `/employees/${w.moved}/history`, status: 200 }],
  'get /transfers': [
    { path: () => '/transfers', status: 200 }, { path: () => `/transfers?q=${MARK}`, status: 200 }, { path: () => `/transfers?siteId=${w.hidden}`, status: 200 }, { path: () => '/transfers?q=TR-', status: 200 },
  ],
  'post /transfers': [
    { path: () => '/transfers', body: () => ({ employeeIds: [w.worker], toSiteId: w.mine, startDate: '2027-06-01', reason: 'x' }), status: 404 },
    { path: () => '/transfers', body: () => ({ employeeIds: [w.person], toSiteId: w.hidden, startDate: '2027-06-01', reason: 'x' }), status: 400 },
  ],
  'post /transfers/decide': [
    { path: () => '/transfers/decide', body: () => ({ ids: [w.transfer], approve: true }), status: 404 },
    { path: () => '/transfers/decide', body: () => ({ ids: [w.transfer], approve: false }), status: 404 },
  ],
  'post /transfers/:id/cancel': [{ path: () => `/transfers/${w.transfer}/cancel`, status: 404 }, { path: () => `/transfers/${w.own}/cancel`, status: 403 }],
  'get /employees/:id/photo': [{ path: () => `/employees/${w.worker}/photo`, status: 404 }],
  'put /employees/:id/photo': [{ path: () => `/employees/${w.worker}/photo`, body: () => Buffer.from('x'), status: 404 }],
  'delete /employees/:id/photo': [{ path: () => `/employees/${w.worker}/photo`, status: 404 }],
  'post /employees/:id/documents': [{ path: () => `/employees/${w.worker}/documents?typeId=${w.docType}`, body: () => Buffer.from('x'), status: 404 }],
  'get /employees/:id/documents/:docId/file': [
    { path: () => `/employees/${w.worker}/documents/${w.doc}/file`, status: 404 },
    { path: () => `/employees/${w.moved}/documents/${w.doc}/file`, status: 404 }, // their own worker's address with someone else's document
  ],
  'put /employees/:id/documents/:docId': [{ path: () => `/employees/${w.moved}/documents/${w.doc}`, body: () => ({ typeId: w.docType }), status: 404 }],
  'delete /employees/:id/documents/:docId': [{ path: () => `/employees/${w.moved}/documents/${w.doc}`, status: 404 }],
};

Object.assign(SITE, {
  'get /rules': [{ path: () => '/rules', status: 200 }],
  'post /rules': [
    { path: () => '/rules', body: () => hours({ scope: 'site', scopeId: w.hidden }), status: 400 }, { path: () => '/rules', body: () => hours({ scope: 'project', scopeId: w.hiddenProject }), status: 400 },
    { path: () => '/rules', body: () => hours({ scope: 'employee', scopeId: w.worker }), status: 400 },
    { path: () => '/rules', body: () => hours({ scope: 'company' }), status: 403 }, // it would count at the hidden site too
  ],
  'post /rules/:id/end': [0, 1].map((i) => ({ path: () => `/rules/${i ? w.personRule : w.rule}/end`, body: () => ({ lastDay: '2027-02-01', reason: 'x' }), status: 404 })),
  'post /rules/requests/:id/decide': [true, false].flatMap((approve) => [0, 1].map((i) => ({ path: () => `/rules/requests/${i ? w.personAsk : w.ask}/decide`, body: () => ({ approve }), status: 404 }))),
  'post /rules/requests/:id/cancel': [{ path: () => `/rules/requests/${w.ask}/cancel`, status: 404 }],
  // "moved" was at the hidden site in January: the day says "Another site" and no value.
  'get /rules/person/:id': [{ path: () => `/rules/person/${w.worker}?date=2026-06-01`, status: 404 }, { path: () => `/rules/person/${w.moved}?date=2026-01-15`, status: 200 }, { path: () => `/rules/person/${w.moved}?date=2026-03-02`, status: 200 }],
  'delete /rules/:id': [{ path: () => `/rules/${w.rule}`, status: 404 }, { path: () => `/rules/${w.personRule}`, status: 404 }],
  // A notice of the person tested about the hidden site (seeing it went later): not shown, and not marked read.
  'get /notifications': [{ path: () => '/notifications', status: 200 }, { path: () => '/notifications?unread=1', status: 200 }],
  'post /notifications/read': [{ path: () => '/notifications/read', body: () => ({ ids: [w.notice] }), status: 200 }, { path: () => '/notifications/read', body: () => ({ all: true }), status: 200 }],
  'get /attendance/sites': [{ path: () => '/attendance/sites', status: 200 }, { path: () => '/attendance/sites?all=1', status: 200 }],
  'get /attendance/days': ['', `?q=${MARK}`, '?state=waiting'].map((q) => ({ path: () => `/attendance/days${q}`, status: 200 })).concat([{ path: () => `/attendance/days?siteId=${w.hidden}`, status: 200 }, { path: () => `/attendance/days?projectId=${w.hiddenProject}`, status: 200 }]),
  // "moved" was at the hidden site in January, at their own in March.
  'get /attendance/month': [() => 'month=2026-06', () => `month=2026-06&siteId=${w.hidden}`, () => `month=2026-06&projectId=${w.hiddenProject}`, () => `month=2026-06&employeeId=${w.worker}`, () => `month=2026-01&employeeId=${w.moved}`, () => `month=2026-03&employeeId=${w.moved}`].map((q) => ({ path: () => `/attendance/month?${q()}`, status: 200 })),
  'get /attendance/pending': [() => '', () => '?from=2026-05-20&to=2026-06-10', () => `?from=2026-05-20&to=2026-06-10&siteId=${w.hidden}`, () => `?q=${MARK}`].map((q) => ({ path: () => `/attendance/pending${q()}`, status: 200 })),
  // "moved" was at the hidden site in January: my sheet of that day must not say where they were.
  'get /attendance/register': [
    { path: () => `/attendance/register?siteId=${w.hidden}&date=2026-06-01&category=labor`, status: 404 },
    { path: () => `/attendance/register?siteId=${w.mine}&date=2026-01-15&category=labor`, status: 200 }, { path: () => `/attendance/register?siteId=${w.mine}&date=2026-03-02&category=labor`, status: 200 },
  ],
  'put /attendance/register': [0, 1].map((i) => ({ // the hidden sheet, and the hidden worker on my own sheet
    path: () => '/attendance/register', status: i ? 400 : 404,
    body: () => ({ siteId: i ? w.mine : w.hidden, date: '2026-06-02', category: 'labor', version: 0, entries: [{ employeeId: w.worker, statusId: w.present }] }),
  })),
  // What a phone keeps for working without internet, and the marks it sends: the hidden site, and the hidden worker on my own sheet.
  'get /attendance/offline': [{ path: () => '/attendance/offline', status: 200 }],
  'post /attendance/offline': [0, 1].map((i) => ({
    path: () => '/attendance/offline', status: i ? 201 : 404,
    body: () => ({ id: randomUUID(), madeAt: new Date().toISOString(), siteId: i ? w.mine : w.hidden, date: '2026-06-02', category: 'labor', entries: [{ employeeId: w.worker, statusId: w.present, was: null }] }),
  })),
  'post /attendance/register/:id/approve': [{ path: () => `/attendance/register/${w.sheet}/approve`, body: () => ({ version: 1 }), status: 404 }],
  'post /attendance/register/:id/reopen': [{ path: () => `/attendance/register/${w.sheet}/reopen`, body: () => ({ reason: 'x' }), status: 404 }],
  'get /attendance/corrections': ['', '?status=all', `?q=${MARK}`].map((q) => ({ path: () => `/attendance/corrections${q}`, status: 200 })).concat([{ path: () => `/attendance/corrections?siteId=${w.hidden}`, status: 200 }]),
  'post /attendance/corrections': [0, 1].map((i) => ({ // a hidden sheet, and the hidden worker on my own sheet, which is locked
    path: () => '/attendance/corrections', status: i ? 400 : 404,
    body: () => ({ siteId: i ? w.mine : w.hidden, date: i ? '2026-03-02' : '2026-06-01', category: 'labor', employeeId: w.worker, statusId: w.present, reason: 'x' }),
  })),
  'post /attendance/corrections/decide': [true, false].map((approve) => ({ path: () => '/attendance/corrections/decide', body: () => ({ ids: [w.correction], approve }), status: 404 })),
  'post /attendance/corrections/:id/cancel': [{ path: () => `/attendance/corrections/${w.correction}/cancel`, status: 404 }],
  'get /attendance/overtime': ['', `?q=${MARK}`].map((q) => ({ path: () => `/attendance/overtime${q}`, status: 200 })).concat([{ path: () => `/attendance/overtime?siteId=${w.hidden}`, status: 200 }]),
  'post /attendance/overtime/decide': [true, false].map((approve) => ({ path: () => '/attendance/overtime/decide', body: () => ({ items: [{ id: w.overtime, overtime: 2 }], approve }), status: 404 })),
  'get /leave': ['', '?status=all', `?q=${MARK}`].map((q) => ({ path: () => `/leave${q}`, status: 200 }))
    .concat([{ path: () => `/leave?siteId=${w.hidden}`, status: 200 }, { path: () => `/leave?employeeId=${w.worker}`, status: 200 }]),
  'get /leave/register': [() => '', () => `&q=${MARK}`, () => `&siteId=${w.hidden}`, () => `&projectId=${w.hiddenProject}`, () => `&employeeId=${w.worker}`, () => '&category=labor'].map((q) => ({ path: () => `/leave/register?from=2026-06-01&to=2026-06-30${q()}`, status: 200 })),
  'post /leave/preview': [{ path: () => '/leave/preview', body: () => ({ employeeId: w.worker, statusId: w.paidLeave, from: '2026-06-02', to: '2026-06-02' }), status: 404 }],
  'post /leave': [{ path: () => '/leave', body: () => ({ employeeId: w.worker, statusId: w.paidLeave, from: '2026-06-02', to: '2026-06-02', reason: 'x' }), status: 404 }],
  'post /leave/decide': [true, false].map((approve) => ({ path: () => '/leave/decide', body: () => ({ ids: [w.leave], approve }), status: 404 })),
  'post /leave/:id/cancel': [{ path: () => `/leave/${w.leave}/cancel`, status: 404 }],
  'get /leave/balances': [() => '', () => `&q=${MARK}`, () => `&siteId=${w.hidden}`].map((q) => ({ path: () => `/leave/balances?month=2026-06${q()}`, status: 200 })),
  // "moved" works at their own site now: their balance can be seen, without anything from the hidden site.
  'get /leave/balances/:employeeId': [{ path: () => `/leave/balances/${w.worker}?month=2026-06`, status: 404 }, { path: () => `/leave/balances/${w.moved}?month=2026-02`, status: 200 }],
  'get /medical-leave': ['', '?status=all', `?q=${MARK}`, '?mine=true'].map((q) => ({ path: () => `/medical-leave${q}`, status: 200 }))
    .concat([{ path: () => `/medical-leave?siteId=${w.hidden}`, status: 200 }, { path: () => `/medical-leave?employeeId=${w.worker}`, status: 200 }]),
  'get /medical-leave/register': [() => '', () => `&q=${MARK}`, () => `&siteId=${w.hidden}`, () => `&projectId=${w.hiddenProject}`, () => `&employeeId=${w.worker}`, () => '&category=labor'].map((q) => ({ path: () => `/medical-leave/register?from=2026-06-01&to=2026-06-30${q()}`, status: 200 })),
  'post /medical-leave/preview': [{ path: () => '/medical-leave/preview', body: () => ({ employeeId: w.worker, from: '2026-06-04', to: '2026-06-04' }), status: 404 }],
  'post /medical-leave': [{ path: () => '/medical-leave', body: () => ({ employeeId: w.worker, from: '2026-06-04', to: '2026-06-04', note: 'x' }), status: 404 }],
  'post /medical-leave/decide': [true, false].map((approve) => ({ path: () => '/medical-leave/decide', body: () => ({ ids: [w.medical], approve }), status: 404 })),
  'post /medical-leave/:id/comment': [{ path: () => `/medical-leave/${w.medical}/comment`, body: () => ({ comment: 'x' }), status: 404 }],
  'post /medical-leave/:id/cancel': [{ path: () => `/medical-leave/${w.medical}/cancel`, status: 404 }],
  'put /medical-leave/:id/certificate': [{ path: () => `/medical-leave/${w.medical}/certificate`, body: () => Buffer.from('x'), status: 404 }],
  'get /medical-leave/:id/certificate': [{ path: () => `/medical-leave/${w.medical}/certificate`, status: 404 }],
  'get /employees/:id/pay-items': [{ path: () => `/employees/${w.worker}/pay-items`, status: 404 }],
  'post /employees/:id/pay-items': [{ path: () => `/employees/${w.worker}/pay-items`, body: () => ({ itemId: w.food, basis: 'day', amount: 1, from: '2026-06-01' }), status: 404 }],
  'post /employees/:id/pay-items/:rowId/end': [{ path: () => `/employees/${w.worker}/pay-items/${w.payItem}/end`, body: () => ({ lastDay: '2026-06-30' }), status: 404 }],
  'delete /employees/:id/pay-items/:rowId': [{ path: () => `/employees/${w.worker}/pay-items/${w.payItem}`, status: 404 }],
  'get /advances': ['', '?state=all', `?q=${MARK}`].map((q) => ({ path: () => `/advances${q}`, status: 200 }))
    .concat([{ path: () => `/advances?siteId=${w.hidden}`, status: 200 }, { path: () => `/advances?employeeId=${w.worker}`, status: 200 }]),
  'post /advances': [{ path: () => '/advances', body: () => ({ employeeId: w.worker, givenOn: '2026-06-01', amount: 100, how: 'all', reason: 'x' }), status: 404 }],
  'post /advances/:id/repay': [{ path: () => `/advances/${w.advance}/repay`, body: () => ({ date: '2026-06-02', amount: 1 }), status: 404 }],
  'delete /advances/:id/repayments/:recoveryId': [{ path: () => `/advances/${w.advance}/repayments/${w.repaid}`, status: 404 }],
  'post /advances/:id/cancel': [{ path: () => `/advances/${w.advance}/cancel`, body: () => ({ reason: 'x' }), status: 404 }],
  'get /pay-adjustments': ['', '?open=true'].map((q) => ({ path: () => `/pay-adjustments${q}`, status: 200 }))
    .concat([{ path: () => `/pay-adjustments?siteId=${w.hidden}`, status: 200 }, { path: () => `/pay-adjustments?employeeId=${w.worker}`, status: 200 }]),
  'post /pay-adjustments': [{ path: () => '/pay-adjustments', body: () => ({ employeeId: w.worker, kind: 'earning', amount: 1, forDate: '2026-06-01', reason: 'x' }), status: 404 }],
  'delete /pay-adjustments/:id': [{ path: () => `/pay-adjustments/${w.payAdj}`, status: 404 }],
  'get /payroll/runs': [() => '?category=labor', () => '?category=labor&status=all', () => '?category=labor&status=done&from=2026-01-01&to=2026-12-31', () => `?category=labor&siteId=${w.hidden}`, () => `?category=labor&projectId=${w.hiddenProject}`, () => `?category=labor&q=${MARK}`, () => `?category=labor&q=LP-`].map((q) => ({ path: () => `/payroll/runs${q()}`, status: 200 })),
  'post /payroll/runs': [{ path: () => '/payroll/runs', body: () => ({ category: 'labor', date: '2026-06-10', scope: 'site', siteId: w.hidden }), status: 404 },
    { path: () => '/payroll/runs', body: () => ({ category: 'labor', date: '2026-06-10', scope: 'project', projectId: w.hiddenProject }), status: 403 },
    { path: () => '/payroll/runs', body: () => ({ category: 'labor', date: '2026-06-10', scope: 'company' }), status: 403 }],
  'get /payroll/runs/:id': [{ path: () => `/payroll/runs/${w.run}`, status: 404 }],
  'post /payroll/runs/:id/calculate': [{ path: () => `/payroll/runs/${w.run}/calculate`, status: 404 }],
  'get /payroll/runs/:id/items/:itemId': [{ path: () => `/payroll/runs/${w.run}/items/${w.runItem}`, status: 404 }],
  'delete /payroll/runs/:id': [{ path: () => `/payroll/runs/${w.run}`, status: 404 }],
  'post /payroll/runs/:id/submit': [{ path: () => `/payroll/runs/${w.run}/submit`, status: 404 }],
  'post /payroll/runs/:id/send-back': [{ path: () => `/payroll/runs/${w.run}/send-back`, body: () => ({ note: 'Check the overtime' }), status: 404 }],
  'post /payroll/runs/:id/approve': [{ path: () => `/payroll/runs/${w.run}/approve`, status: 404 }],
  'post /payroll/runs/:id/unapprove': [{ path: () => `/payroll/runs/${w.run}/unapprove`, body: () => ({ note: 'A late correction' }), status: 404 }],
  'post /payroll/runs/:id/finalize': [{ path: () => `/payroll/runs/${w.run}/finalize`, status: 404 }],
  'post /payroll/runs/:id/paid': [{ path: () => `/payroll/runs/${w.run}/paid`, body: () => ({ all: true, date: '2026-06-16' }), status: 404 },
    { path: () => `/payroll/runs/${w.run}/paid`, body: () => ({ itemIds: [w.runItem], date: '2026-06-16' }), status: 404 }],
  'post /payroll/runs/:id/unpaid': [{ path: () => `/payroll/runs/${w.run}/unpaid`, body: () => ({ itemIds: [w.runItem] }), status: 404 }],
  'post /payroll/runs/:id/reverse': [{ path: () => `/payroll/runs/${w.run}/reverse`, body: () => ({ reason: 'Wrong wages' }), status: 404 }],
  'get /payroll/runs/:id/print': [{ path: () => `/payroll/runs/${w.run}/print`, status: 404 }],
  'get /payroll/summary': ['?category=labor&from=2026-01-01&to=2026-12-31'].map((q) => ({ path: () => `/payroll/summary${q}`, status: 200 })),
  'get /reports/dashboard': [{ path: () => '/reports/dashboard?date=2026-06-01', status: 200 }],
  'get /reports/attendance-lines/:kind': ['absent', 'overtime'].flatMap((k) => [{ path: () => `/reports/attendance-lines/${k}?from=2026-05-15&to=2026-06-15`, status: 200 },
    { path: () => `/reports/attendance-lines/${k}?from=2026-05-15&to=2026-06-15&siteId=${w.hidden}`, status: 404 }, { path: () => `/reports/attendance-lines/${k}?from=2026-05-15&to=2026-06-15&projectId=${w.hiddenProject}`, status: 404 },
    { path: () => `/reports/attendance-lines/${k}?from=2026-05-15&to=2026-06-15&employeeId=${w.worker}`, status: 200 }]),
  'get /reports/payroll-lines/:kind': ['overtime', 'deductions', 'advances'].flatMap((k) => [{ path: () => `/reports/payroll-lines/${k}?from=2026-01-01&to=2026-12-31`, status: 200 },
    { path: () => `/reports/payroll-lines/${k}?from=2026-01-01&to=2026-12-31&siteId=${w.hidden}`, status: 404 }]),
  'get /reports/site-comparison': [{ path: () => '/reports/site-comparison?from=2026-05&to=2026-06', status: 200 },
    { path: () => `/reports/site-comparison?from=2026-05&to=2026-06&siteId=${w.hidden}`, status: 404 }, { path: () => `/reports/site-comparison?from=2026-05&to=2026-06&projectId=${w.hiddenProject}`, status: 404 }],
  'get /reports/daily-cost': [{ path: () => '/reports/daily-cost?from=2026-05-15&to=2026-06-15', status: 200 },
    { path: () => `/reports/daily-cost?from=2026-05-15&to=2026-06-15&siteId=${w.hidden}`, status: 404 }, { path: () => `/reports/daily-cost?from=2026-05-15&to=2026-06-15&projectId=${w.hiddenProject}`, status: 404 }],
  'post /leave/adjustments': [{ path: () => '/leave/adjustments', body: () => ({ employeeId: w.worker, month: '2026-06', kind: 'change', days: 1, reason: 'x' }), status: 404 }],
  'get /holidays': [{ path: () => '/holidays', status: 200 }],
  'post /holidays': [['site', 400], ['project', 400], ['company', 403]].map(([scope, status]) => ({
    path: () => '/holidays', body: () => ({ holidays: [off({ scope, scopeId: scope === 'site' ? w.hidden : scope === 'project' ? w.hiddenProject : null })] }), status: status as number,
  })),
  'put /holidays/:id': [{ path: () => `/holidays/${w.holiday}`, body: () => off({ scope: 'site', scopeId: w.mine }), status: 404 }],
  'delete /holidays/:id': [{ path: () => `/holidays/${w.holiday}`, status: 404 }],
} satisfies Record<string, Probe[]>);

const routes = apiRoutes(app).filter((r) => !PUBLIC.has(key(r)) && !r.path.startsWith('/api/v1/platform'));
const short = (r: { method: string; path: string }) => `${r.method} ${r.path.replace('/api/v1', '')}`;
const ID = '00000000-0000-4000-8000-000000000001';
const fill = (p: string) => p.replace(':kind', 'project_status').replace(':name', 'x').replace(/:[A-Za-z]+/g, ID);
const send = (auth: string, method: string, path: string, body?: object | Buffer) => {
  const r = (request(app) as unknown as Record<string, (p: string) => request.Test>)[method](`/api/v1${path}`).set('Authorization', auth);
  if (Buffer.isBuffer(body)) return r.set('Content-Type', 'application/octet-stream').send(body);
  return method === 'get' || method === 'delete' ? r : r.send(body ?? {});
};

let one = '', both = '', none = '', adder = '';
let tenantId = '', oneId = '';
const hiddenNow = async () => ({
  site: await admin.site.findUnique({ where: { id: w.hidden } }), project: await admin.project.findUnique({ where: { id: w.hiddenProject } }),
  people: await admin.sitePerson.findMany({ where: { siteId: w.hidden } }), rights: await admin.userSite.findMany({ where: { siteId: w.hidden } }),
  worker: await admin.employee.findUnique({ where: { id: w.worker }, include: { pay: true, assignments: true, files: true, transfers: true } }), work: await admin.assignment.count({ where: { siteId: w.hidden } }),
  rules: await admin.rule.findMany({ where: { tenantId }, orderBy: { id: 'asc' } }), holidays: await admin.publicHoliday.findMany({ where: { tenantId } }),
  sheets: await admin.attendanceDay.findMany({ where: { tenantId }, include: { entries: true }, orderBy: { id: 'asc' } }), corrections: await admin.attendanceCorrection.findMany({ where: { tenantId } }),
  asks: await admin.ruleRequest.findMany({ where: { tenantId }, orderBy: { id: 'asc' } }),
  leaves: await admin.leaveRequest.findMany({ where: { tenantId }, orderBy: { id: 'asc' } }), adjustments: await admin.leaveAdjustment.findMany({ where: { tenantId } }),
  medicals: await admin.medicalLeave.findMany({ where: { tenantId }, orderBy: { id: 'asc' } }),
  payItems: await admin.payComponent.findMany({ where: { tenantId } }), advances: await admin.advance.findMany({ where: { tenantId }, include: { recoveries: true } }),
  payAdjustments: await admin.payrollAdjustment.findMany({ where: { tenantId } }),
  runs: await admin.payrollRun.findMany({ where: { tenantId }, include: { items: { include: { lines: true, days: true } }, snapshot: true } }),
});

beforeAll(async () => {
  const { company } = await makeCompany('T_LIM', MODULE_KEYS);
  tenantId = company.id;
  await admin.$transaction((tx) => provisionCompany(tx, tenantId));
  w.status = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'project_status', code: 'ACTIVE' } })).id;
  const make = async (code: string, name: string) => {
    const p = await admin.project.create({ data: { tenantId, code: `P${code}`, name: `${name} project`, description: name, statusId: w.status } });
    const s = await admin.site.create({ data: { tenantId, projectId: p.id, code, name: `${name} site`, address: `${name} road`, phone: name, description: name } });
    await admin.sitePerson.create({ data: { tenantId, siteId: s.id, role: 'manager', name: `${name} manager`, fromDate: new Date('2026-01-01') } });
    return [s.id, p.id];
  };
  [w.mine, w.mineProject] = await make('MINE', 'Mine');
  [w.hidden, w.hiddenProject] = await make('ZZB', MARK);
  w.mason = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'designation', code: 'MASON' } })).id;
  const employee = async (number: string, name: string, cnic: string, sites: [string, string, string?][], left?: string) => {
    const from = new Date(sites[0]![1]);
    const e = await admin.employee.create({ data: { tenantId, number, category: 'labor', name, cnic, designationId: w.mason, joiningDate: from, leavingDate: left ? new Date(left) : null } });
    for (const [siteId, a, b] of sites) await admin.assignment.create({ data: { tenantId, employeeId: e.id, siteId, fromDate: new Date(a), toDate: b ? new Date(b) : null } });
    w.pay = (await admin.employeePay.create({ data: { tenantId, employeeId: e.id, fromDate: from, amount: 1000, setBy: 'Test' } })).id;
    return e.id;
  };
  w.moved = await employee('L-1', 'Moved worker', '3520266666661', [[w.hidden, '2026-01-01', '2026-02-28'], [w.mine, '2026-03-01', '2026-04-30']], '2026-04-30');
  w.worker = await employee('L-2', `${MARK} worker`, '3520244444441', [[w.hidden, '2026-01-01']]);
  w.person = await employee('L-3', 'Mine worker', '3520277777771', [[w.mine, '2026-01-01']]);
  const by = { tenantId, reason: MARK, requestedBy: MARK, requestedById: ID };
  // From the hidden site to mine, still waiting: mine must not learn of it yet. And one that was approved: mine sees it, without the hidden name.
  w.transfer = (await admin.transfer.create({ data: { ...by, number: 'TR-ZZB-26-00002', employeeId: w.worker, fromSiteId: w.hidden, toSiteId: w.mine, startDate: new Date('2027-01-01'), status: 'pending' } })).id;
  w.own = (await admin.transfer.create({ data: {
    ...by, reason: 'Needed here', requestedBy: 'Test', number: 'TR-ZZB-26-00001', employeeId: w.moved, fromSiteId: w.hidden, toSiteId: w.mine, startDate: new Date('2026-03-01'), status: 'approved',
  } })).id;
  await admin.auditLog.create({ data: { tenantId, action: 'approve', entity: 'transfer', recordId: w.moved, siteId: w.hidden, after: { transfer: 'TR-ZZB-26-00001', fromSite: `${MARK} site`, fromSiteId: w.hidden, toSiteId: w.mine, startDate: '2026-03-01' } } });
  w.docType = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'document_type', code: 'CNIC' } })).id;
  const file = { tenantId, employeeId: w.worker, name: MARK, mime: 'image/png', size: 1, sha256: 'a'.repeat(64), addedBy: 'Test' };
  await admin.employeeFile.create({ data: { ...file, kind: 'photo' } });
  w.doc = (await admin.employeeFile.create({ data: { ...file, kind: 'document', typeId: w.docType } })).id;
  const ruled = { tenantId, key: 'hours.standard', value: { hours: 7 }, before: { hours: 8 }, fromDate: new Date('2027-01-01'), status: 'active', reason: MARK, createdBy: MARK, createdById: ID };
  w.rule = (await admin.rule.create({ data: { ...ruled, siteId: w.hidden } })).id;
  w.personRule = (await admin.rule.create({ data: { ...ruled, employeeId: w.worker } })).id;
  const asked = { tenantId, action: 'set', key: 'hours.standard', value: { hours: 7 }, fromDate: new Date('2027-01-01'), reason: MARK, askedBy: MARK, askedById: ID };
  w.ask = (await admin.ruleRequest.create({ data: { ...asked, siteId: w.hidden } })).id;
  w.personAsk = (await admin.ruleRequest.create({ data: { ...asked, employeeId: w.worker } })).id;
  w.holiday = (await admin.publicHoliday.create({ data: { tenantId, name: MARK, siteId: w.hidden, fromDate: new Date('2027-06-01'), toDate: new Date('2027-06-01') } })).id;
  w.present = (await admin.attendanceStatus.findFirstOrThrow({ where: { tenantId, code: 'P' } })).id;
  w.sheet = (await admin.attendanceDay.create({ data: {
    tenantId, siteId: w.hidden, date: new Date('2026-06-01'), category: 'labor', status: 'submitted', submittedBy: MARK, submittedById: ID, submittedAt: new Date(), approval: 'waiting',
  } })).id;
  w.overtime = (await admin.attendanceEntry.create({ data: { tenantId, dayId: w.sheet, date: new Date('2026-06-01'), employeeId: w.worker, statusId: w.present, hours: 8, overtime: 2, overtimeStatus: 'pending', remarks: MARK } })).id;
  w.correction = (await admin.attendanceCorrection.create({ data: {
    tenantId, siteId: w.hidden, employeeId: w.worker, date: new Date('2026-06-01'), category: 'labor', newStatusId: w.present, newHours: 4, reason: MARK, status: 'pending', requestedBy: MARK, requestedById: ID,
  } })).id;
  w.paidLeave = (await admin.attendanceStatus.findFirstOrThrow({ where: { tenantId, code: 'PL' } })).id;
  w.leave = (await admin.leaveRequest.create({ data: {
    tenantId, employeeId: w.worker, siteId: w.hidden, category: 'labor', statusId: w.paidLeave, fromDate: new Date('2026-06-03'), toDate: new Date('2026-06-03'), days: 1, reason: MARK, status: 'pending', requestedBy: MARK, requestedById: ID,
  } })).id;
  await admin.leaveAdjustment.create({ data: { tenantId, employeeId: w.worker, month: new Date('2026-06-01'), kind: 'change', days: 1, reason: MARK, madeBy: MARK, madeById: ID } });
  const certificate = await admin.employeeFile.create({ data: { ...file, kind: 'certificate', name: MARK } });
  w.medical = (await admin.medicalLeave.create({ data: {
    tenantId, employeeId: w.worker, siteId: w.hidden, category: 'labor', fromDate: new Date('2026-06-05'), toDate: new Date('2026-06-05'), days: 1, note: MARK, status: 'pending', reportedBy: MARK, reportedById: ID, certificateId: certificate.id,
  } })).id;
  w.food = (await admin.listItem.findFirstOrThrow({ where: { tenantId, kind: 'pay_item', code: 'FOOD' } })).id;
  w.payItem = (await admin.payComponent.create({ data: { tenantId, employeeId: w.worker, itemId: w.food, basis: 'day', amount: 150, fromDate: new Date('2026-06-01'), note: MARK, setBy: MARK, setById: ID } })).id;
  w.advance = (await admin.advance.create({ data: {
    tenantId, number: `AD-${MARK}`, employeeId: w.worker, siteId: w.hidden, givenOn: new Date('2026-06-01'), amount: 5000, how: 'all', startsOn: new Date('2026-06-01'), reason: MARK, givenBy: MARK, givenById: ID,
  } })).id;
  w.repaid = (await admin.advanceRecovery.create({ data: { tenantId, advanceId: w.advance, date: new Date('2026-06-02'), amount: 100, kind: 'cash', note: MARK, madeBy: MARK, madeById: ID } })).id;
  w.payAdj = (await admin.payrollAdjustment.create({ data: { tenantId, employeeId: w.worker, kind: 'earning', amount: 10, forDate: new Date('2026-06-01'), reason: MARK, madeBy: MARK, madeById: ID } })).id;
  const period = { periodFrom: new Date('2026-06-01'), periodTo: new Date('2026-06-15') };
  w.run = (await admin.payrollRun.create({ data: {
    tenantId, number: `LP-${MARK}`, category: 'labor', ...period, scope: 'site', siteId: w.hidden, people: 1, net: 100, problems: [{ kind: 'missing', name: MARK, text: MARK }],
    calculatedAt: new Date(), calculatedBy: MARK, calculatedById: ID, createdBy: MARK, createdById: ID,
  } })).id;
  w.runItem = (await admin.payrollItem.create({ data: {
    tenantId, runId: w.run, employeeId: w.worker, siteId: w.hidden, ...period, employeeNumber: MARK, employeeName: MARK, designation: MARK, siteName: MARK, net: 100,
  } })).id;
  // A finalized payroll at the hidden site, for the summary by site.
  const done = { periodFrom: new Date('2026-05-16'), periodTo: new Date('2026-05-31') };
  const doneRun = (await admin.payrollRun.create({ data: {
    tenantId, number: `LP-${MARK}-F`, category: 'labor', ...done, scope: 'site', siteId: w.hidden, status: 'finalized', people: 1, gross: 100, net: 100,
    calculatedAt: new Date(), calculatedBy: MARK, calculatedById: ID, createdBy: MARK, createdById: ID,
  } })).id;
  const doneItem = (await admin.payrollItem.create({ data: {
    tenantId, runId: doneRun, employeeId: w.worker, siteId: w.hidden, ...done, employeeNumber: MARK, employeeName: MARK, designation: MARK, siteName: MARK, gross: 100, net: 100, slipNumber: `WS-${MARK}`,
  } })).id;
  await admin.payrollItemDay.create({ data: { tenantId, itemId: doneItem, date: new Date('2026-05-18'), siteId: w.hidden, dayKind: 'work', state: 'submitted', part: 1, pay: 100 } });
  await admin.payrollLine.create({ data: { tenantId, itemId: w.runItem, sort: 0, kind: 'earning', code: 'days', label: MARK, amount: 100 } });
  await admin.payrollItemDay.create({ data: { tenantId, itemId: w.runItem, date: new Date('2026-06-01'), siteId: w.hidden, dayKind: 'work', state: 'submitted', note: MARK } });
  await admin.payrollSnapshot.create({ data: { tenantId, runId: w.run, rules: [{ key: MARK }], holidays: [], statuses: [] } });
  await admin.attendanceDay.create({ data: { tenantId, siteId: w.mine, date: new Date('2026-03-02'), category: 'labor', status: 'submitted', submittedBy: 'Test', submittedById: ID, submittedAt: new Date(), lockedAt: new Date('2026-03-02T12:00:00Z') } });
  const every = permissionsFor(MODULE_KEYS) as string[];
  const user = async (id: string, access: [string, string[]][]) => {
    const u = await makeUser(id, PW, 'user', tenantId);
    for (const [siteId, permissions] of access) await admin.userSite.create({ data: { tenantId, userId: u.id, siteId, permissions } });
    return u.id;
  };
  oneId = await user('t_lim_one', [[w.mine, every]]);
  w.notice = (await admin.notification.create({ data: { tenantId, userId: oneId, kind: 'correction.asked', siteId: w.hidden, data: { site: MARK, employee: MARK, by: MARK }, link: `/attendance/corrections?q=${MARK}` } })).id;
  await user('t_lim_both', [[w.mine, every], [w.hidden, rolePermissions('management', MODULE_KEYS)]]);
  await user('t_lim_none', []);
  // May look and add at the hidden site, but not change or delete what is there.
  await user('t_lim_adder', [[w.mine, every], [w.hidden, every.filter((k) => k.endsWith(".view") || k.endsWith(".edit"))]]);
  adder = await signIn(app, 't_lim_adder', PW);
  [one, both, none] = await Promise.all(['one', 'both', 'none'].map((u) => signIn(app, `t_lim_${u}`, PW)));
});
afterAll(async () => { await dropCompany('T_LIM'); await admin.$disconnect(); });

describe('site limits on every route', () => {
  it('every route says how it treats sites', () => {
    const known = [...OWNER, ...Object.keys(NO_SITE), ...Object.keys(SITE)];
    expect(routes.map(short).filter((r) => !known.includes(r)), 'new routes: add them to a list at the top of this file').toEqual([]);
    expect(known.filter((k) => !routes.map(short).includes(k)), 'routes that no longer exist').toEqual([]);
    expect(new Set(known).size).toBe(known.length);
  });

  it('every right in one site does not open what is only for the Super Administrator', async () => {
    const open: string[] = [];
    for (const r of routes.filter((x) => OWNER.includes(short(x)))) {
      const res = await send(one, r.method, fill(r.path.replace('/api/v1', '')));
      if (res.status !== 403) open.push(`${short(r)} → ${res.status}`);
    }
    expect(open).toEqual([]);
  });

  it('nothing in another site can be changed, and nothing changed', async () => {
    const before = await hiddenNow();
    const wrong: string[] = [];
    for (const [name, probes] of Object.entries(SITE)) for (const p of probes) {
      const res = await send(one, name.split(' ')[0]!, p.path(), p.body?.());
      if (res.status !== p.status) wrong.push(`${name} ${p.path()} → ${res.status}, expected ${p.status}`);
    }
    expect(wrong).toEqual([]);
    expect(await hiddenNow()).toEqual(before);
    expect((await admin.site.findUniqueOrThrow({ where: { id: w.mine } })).projectId).toBe(w.mineProject);
  });

  it("seeing a site is not changing it: every change aimed at it is refused to someone who may only look", async () => {
    // t_lim_both may only look at the hidden site (Management: view, and see wages). Every change aimed at it must fail. Not changes:
    const notChanges: Record<string, string> = {
      "post /employees/import": "checks the rows and refuses each one it may not add (answers 200 with the problems)",
      "post /leave/preview": "works out the days, saves nothing", "post /medical-leave/preview": "works out the days, saves nothing",
      "post /notifications/read": "their own notifications", "post /attendance/offline": "the probe that succeeds is aimed at their own site",
    };
    const before = await hiddenNow();
    const done: string[] = [];
    for (const [name, probes] of Object.entries(SITE)) {
      const method = name.split(" ")[0]!;
      if (method === "get" || notChanges[name]) continue;
      for (const p of probes) {
        const res = await send(both, method, p.path(), p.body?.());
        if (res.status < 300) done.push(`${name} ${p.path()} → ${res.status}`);
      }
    }
    expect(done).toEqual([]);
    expect(await hiddenNow()).toEqual(before);
  });

  it("adding is not changing: changes and deletes at a site where one may only look and add are refused", async () => {
    // Not changes of what is there: moving their own site (into a project where they may add), and the sheet of a new day (adding).
    const adds: Record<string, string> = { "put /attendance/register": "a day with no sheet yet: entering it is adding" };
    const before = await hiddenNow();
    const done: string[] = [];
    for (const [name, probes] of Object.entries(SITE)) {
      const method = name.split(" ")[0]!;
      if ((method !== "put" && method !== "delete") || adds[name]) continue;
      for (const p of probes.filter((x) => !x.path().includes(w.mine))) {
        const res = await send(adder, method, p.path(), p.body?.());
        if (res.status < 300) done.push(`${name} ${p.path()} → ${res.status}`);
      }
    }
    expect(done).toEqual([]);
    expect(await hiddenNow()).toEqual(before);
  });

  it('no answer contains anything from another site', async () => {
    const asks = [
      ...routes.filter((r) => r.method === 'get' && !OWNER.includes(short(r))).map((r) => ['get', fill(r.path.replace('/api/v1', '')), undefined] as const),
      ...Object.entries(SITE).flatMap(([n, ps]) => ps.map((p) => [n.split(' ')[0]!, p.path(), p.body?.()] as const)),
    ];
    const leaks: string[] = [];
    for (const [method, path, body] of asks) {
      const text = JSON.stringify((await send(one, method, path, body)).body);
      for (const secret of [MARK, 'ZZB', w.hidden, w.hiddenProject, w.worker]) if (text.includes(secret)) leaks.push(`${method} ${path} shows ${secret}`);
    }
    expect(leaks).toEqual([]);
    // The same search finds it for someone who may see it: the check above is not passing by accident.
    expect(JSON.stringify((await send(both, 'get', `/search?q=${MARK}`)).body)).toContain(w.hidden);
    expect((await send(one, 'get', '/auth/me')).body.data.sites.map((s: { id: string }) => s.id)).toEqual([w.mine]);
    const before = (await send(one, 'get', `/employees/${w.moved}`)).body.data.sites;
    expect(before.map((s: { site: string }) => s.site)).toEqual(['Mine site', 'Another site']);
    expect((await send(one, 'get', '/transfers')).body.data.rows).toMatchObject([{ id: w.own, from: 'Another site', to: 'Mine site', number: null }]);
    expect((await send(one, 'get', `/employees/${w.moved}/history`)).body.data[0].changes[0]).toMatchObject({ from: 'Another site', to: 'Mine site' });
    expect((await send(both, 'get', `/employees/${w.worker}`)).body.data.name).toBe(`${MARK} worker`);
  });

  it('rights are per site: seeing a site does not mean changing it', async () => {
    expect((await send(both, 'get', '/sites')).body.data.map((s: { id: string; mayChange: boolean }) => [s.id, s.mayChange])).toEqual([[w.mine, true], [w.hidden, false]]);
    const before = await hiddenNow();
    expect((await send(both, 'put', `/sites/${w.hidden}`, site(w.hiddenProject))).status).toBe(403);
    expect((await send(both, 'delete', `/sites/${w.hidden}`)).status).toBe(403);
    expect((await send(both, 'put', `/projects/${w.hiddenProject}`, project())).status).toBe(403);
    expect((await send(both, 'put', `/employees/${w.worker}`, worker())).status).toBe(403);
    expect((await send(both, 'post', `/employees/${w.worker}/pay`, { fromDate: '2026-06-01', amount: 1, reason: 'x' })).status).toBe(403);
    expect(await hiddenNow()).toEqual(before);
  });

  it('a person without sites gets nothing', async () => {
    expect((await send(none, 'get', '/auth/me')).body.data.sites).toEqual([]);
    for (const p of ['/sites', '/projects', '/sites/people-options', '/employees', '/employees/sites', '/employees/next-number', '/transfers', '/rules', '/holidays', '/attendance-statuses', '/attendance/sites', '/attendance/days', '/attendance/month?month=2026-06', '/attendance/pending', '/attendance/corrections', '/attendance/overtime', '/leave', '/leave/balances?month=2026-06', '/leave/register?from=2026-06-01&to=2026-06-30', '/medical-leave', '/medical-leave/register?from=2026-06-01&to=2026-06-30', '/advances', '/pay-adjustments', '/payroll/runs?category=labor']) expect((await send(none, 'get', p)).status).toBe(403);
    expect((await send(none, 'get', '/search?q=m')).body.data).toEqual([]);
  });

  it('a switched-off site leaves the daily lists; only Projects and Sites keeps it, to switch it on again', async () => {
    await admin.site.update({ where: { id: w.mine }, data: { isActive: false } });
    try {
      expect((await send(one, 'get', '/auth/me')).body.data.sites).toEqual([]);
      expect((await send(one, 'get', '/sites')).body.data.map((s: { id: string }) => s.id)).toEqual([w.mine]);
      expect((await send(one, 'put', `/sites/${w.mine}`, { ...site(w.mineProject), isActive: true })).status).toBe(200);
      expect((await send(one, 'get', '/auth/me')).body.data.sites.map((s: { id: string }) => s.id)).toEqual([w.mine]);
    } finally {
      await admin.site.update({ where: { id: w.mine }, data: { isActive: true } });
    }
  });

  it('taking a site away works at once, without signing in again', async () => {
    expect((await send(one, 'get', '/sites')).status).toBe(200);
    await admin.userSite.deleteMany({ where: { userId: oneId } });
    expect((await send(one, 'get', '/sites')).status).toBe(403);
    expect((await send(one, 'put', `/sites/${w.mine}`, site(w.mineProject))).status).toBe(403);
  });
});
