import type { EmployeeCategory } from '@wfp/shared';
import { useLocation } from 'react-router-dom';

/** What the payroll pages call things for labor (paid by the day) and for staff (paid by the month). */
export const PAY = {
  labor: {
    title: 'Labor Payroll', path: '/payroll/labor', one: 'worker', many: 'workers', period: 'pay period', wage: 'Wage', basic: 'Basic',
    register: 'Wage register', slips: 'Wage slips', slip: 'Wage slip', icon: 'Wallet',
    subtitle: 'Wages for a pay period, worked out from the attendance, the wages and the payroll rules of each day.',
    help: 'Each worker is paid in the payroll of the site they are at on their last day of the period; each day still counts for the site worked. A day with no attendance holds the payroll up until it is entered.',
    empty: 'Nobody is paid in this payroll. Check that the workers have a wage and attendance for the period.',
  },
  staff: {
    title: 'Staff Payroll', path: '/payroll/staff', one: 'staff member', many: 'staff', period: 'salary month', wage: 'Day rate', basic: 'Salary',
    register: 'Salary register', slips: 'Payslips', slip: 'Payslip', icon: 'Banknote',
    subtitle: 'Monthly salaries: the salary of the month, less the days that are not paid, with allowances, overtime and advances.',
    help: 'Each staff member is paid in the payroll of the place they are at on their last day of the month. Days not paid are taken at salary ÷ the divisor of the payroll rules.',
    empty: 'Nobody is paid in this payroll. Check that the staff have a salary and attendance for the month.',
  },
} as const satisfies Record<EmployeeCategory, Record<string, string>>;

/** Labor or staff, from the page's address (/payroll/labor/… or /payroll/staff/…). */
export function useCategory(): EmployeeCategory {
  return useLocation().pathname.startsWith('/payroll/staff') ? 'staff' : 'labor';
}
export const runPath = (category: string, id: string) => `${PAY[category === 'staff' ? 'staff' : 'labor'].path}/${id}`;
export const people = (category: EmployeeCategory, n: number) => `${n} ${n === 1 ? PAY[category].one : PAY[category].many}`;
