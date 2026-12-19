import { EMPLOYEE_CATEGORIES } from '@wfp/shared';
import { z } from 'zod';
import { date, num, optUuid, uuid } from '../../utils/schemas';

/** What an employee record may hold. The form and the Excel import share it, so both follow the same rules. */
export const text = (max = 120) => z.string().trim().max(max, `At most ${max} letters`).optional().nullable().transform((v) => v || null);
export const category = z.enum(EMPLOYEE_CATEGORIES, { errorMap: () => ({ message: 'Pick labor or staff' }) });
const details = {
  number: text(20).refine((v) => !v || /^[A-Za-z0-9/_-]+$/.test(v), 'Employee number: letters, digits, - / or _ only').transform((v) => v?.toUpperCase() ?? null),
  name: z.string().trim().min(1, 'Name is required').max(120, 'At most 120 letters'), fatherName: text(), cnic: text(20), address: text(250),
  phone: text(40).refine((v) => !v || /^[\d\s+()/,-]{7,}$/.test(v), 'Mobile: digits only, like 0300-1234567'),
  designationId: uuid('Pick a designation'), departmentId: optUuid, joiningDate: date, notes: text(1000),
  paymentMethodId: optUuid, bankName: text(), accountTitle: text(), accountNumber: text(40),
};
export const changed = z.object(details);
export const added = z.object({ ...details, category, siteId: uuid('Pick a site'), pay: z.literal('').transform(() => null).or(num('Enter the wage as a number')).optional().nullable() });
