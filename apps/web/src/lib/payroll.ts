import type { AdvanceState } from '@wfp/shared';

export const ADVANCES = '/api/v1/advances';
export const PAY_ADJUSTMENTS = '/api/v1/pay-adjustments';
export const payItemsOf = (employeeId: string) => `/api/v1/employees/${employeeId}/pay-items`;

export const ADVANCE_WORDS: Record<AdvanceState, { text: string; tone: 'ok' | 'warn' | 'neutral' }> = {
  open: { text: 'Being recovered', tone: 'warn' }, recovered: { text: 'Paid back', tone: 'ok' }, cancelled: { text: 'Cancelled', tone: 'neutral' },
};

export const PAYROLL_RUNS = '/api/v1/payroll/runs';
export const PAYROLL_PERIOD = '/api/v1/payroll/period';
export interface PayPeriodInfo { from: string; to: string; previous: { from: string; to: string }; today: string }
export const PAYROLL_SUMMARY = '/api/v1/payroll/summary';
