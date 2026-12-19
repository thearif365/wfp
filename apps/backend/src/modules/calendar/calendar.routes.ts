import { Router } from 'express';
import { z } from 'zod';
import { HOLIDAY_PAY, STATUS_FOR, STATUS_MEANINGS } from '@wfp/shared';
import { requireAuth, requireRole } from '../../middleware/auth';
import { h, inCtx } from '../../utils/http';
import * as holidays from './holidays.service';
import * as statuses from './statuses.service';

/** Attendance statuses and public holidays. See: attendance, payroll or rules rights. Change: "Change HR rules". */
export const calendarRouter = Router();
calendarRouter.use(['/attendance-statuses', '/holidays'], requireAuth, requireRole('company_owner', 'user'));

const values = <T extends string>(list: readonly { value: T }[]) => z.enum(list.map((x) => x.value) as [T, ...T[]]);
const uuid = z.string().uuid();
const urdu = z.string().trim().max(60).nullish();

const status = z.object({
  code: z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,4}$/, 'The mark is 1 to 4 letters or digits'), name: z.string().trim().min(1, 'Enter the name').max(60), nameUr: urdu,
  meaning: values(STATUS_MEANINGS), category: values(STATUS_FOR).default('both'), isActive: z.boolean().default(true), sort: z.number().int().min(0).max(9999).optional(),
});
calendarRouter.get('/attendance-statuses', h(async (req, res) => { res.json({ data: await inCtx(req, (tx) => statuses.listStatuses(tx, req.ctx!)) }); }));
calendarRouter.post('/attendance-statuses', h(async (req, res) => {
  const body = status.parse(req.body);
  res.status(201).json({ data: await inCtx(req, (tx) => statuses.addStatus(tx, req.ctx!, body)) });
}));
calendarRouter.put('/attendance-statuses/:id', h(async (req, res) => {
  const id = uuid.parse(req.params.id), body = status.parse(req.body);
  res.json({ data: await inCtx(req, (tx) => statuses.changeStatus(tx, req.ctx!, id, body)) });
}));
calendarRouter.delete('/attendance-statuses/:id', h(async (req, res) => {
  const id = uuid.parse(req.params.id);
  await inCtx(req, (tx) => statuses.removeStatus(tx, req.ctx!, id));
  res.json({ data: { id } });
}));

const holiday = z.object({
  name: z.string().trim().min(1, 'Enter the name').max(60), nameUr: urdu, from: z.string(), to: z.string(), scope: z.enum(['company', 'project', 'site']), scopeId: uuid.nullish(),
  labor: values(HOLIDAY_PAY).default('rule'), staff: values(HOLIDAY_PAY).default('rule'), expected: z.boolean().default(false),
});
calendarRouter.get('/holidays', h(async (req, res) => { res.json({ data: await inCtx(req, (tx) => holidays.listHolidays(tx, req.ctx!)) }); }));
calendarRouter.post('/holidays', h(async (req, res) => {
  const { holidays: list } = z.object({ holidays: z.array(holiday).min(1, 'Pick at least one').max(60) }).parse(req.body);
  res.status(201).json({ data: await inCtx(req, (tx) => holidays.addHolidays(tx, req.ctx!, list)) });
}));
calendarRouter.put('/holidays/:id', h(async (req, res) => {
  const id = uuid.parse(req.params.id), body = holiday.parse(req.body);
  res.json({ data: await inCtx(req, (tx) => holidays.changeHoliday(tx, req.ctx!, id, body)) });
}));
calendarRouter.delete('/holidays/:id', h(async (req, res) => {
  const id = uuid.parse(req.params.id);
  await inCtx(req, (tx) => holidays.removeHoliday(tx, req.ctx!, id));
  res.json({ data: { id } });
}));
