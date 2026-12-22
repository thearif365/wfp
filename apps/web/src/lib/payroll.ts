import type { AdvanceState } from '@wfp/shared';

export const ADVANCES = '/api/v1/advances';
export const PAY_ADJUSTMENTS = '/api/v1/pay-adjustments';
export const payItemsOf = (employeeId: string) => `/api/v1/employees/${employeeId}/pay-items`;

export const ADVANCE_WORDS: Record<AdvanceState, { text: string; tone: 'ok' | 'warn' | 'neutral' }> = {
  open: { text: 'Being recovered', tone: 'warn' }, recovered: { text: 'Paid back', tone: 'ok' }, cancelled: { text: 'Cancelled', tone: 'neutral' },
};
