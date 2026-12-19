import { useQuery } from '@tanstack/react-query';
import type { EmployeeCategory, EmployeeStatus, TransferStatus } from '@wfp/shared';
import { get } from './api';

interface Named { id: string; name: string }
/** One line of the list. Pay and bank details are there only when the person may see wages at that site (`seesPay`). */
export interface EmployeeRow {
  id: string; number: string; category: EmployeeCategory; name: string; fatherName: string | null; cnic: string | null; phone: string | null; address: string | null;
  designation: Named; department: Named | null; joiningDate: string; leavingDate: string | null; leavingReason: string | null; notes: string | null; status: EmployeeStatus;
  site: { id: string; code: string; name: string };
  seesPay: boolean; pay?: { amount: number; fromDate: string } | null;
  paymentMethod?: Named | null; bankName?: string | null; accountTitle?: string | null; accountNumber?: string | null;
}
export interface PayRow { id: string; fromDate: string; amount: number; reason: string | null; setBy: string }
export interface EmployeeDocument { id: string; type: Named; name: string; mime: string; size: number; validUntil: string | null; note: string | null; addedBy: string; addedAt: string }
export interface Employee extends EmployeeRow {
  sites: { id: string; site: string; fromDate: string; toDate: string | null }[];
  /** Id of the photo (a new photo has a new id), or null. `documents` only with the right "See documents". */
  photo: string | null; documents?: EmployeeDocument[];
  /** A transfer that waits for approval, or is approved and still to come. */
  moving: { status: 'pending' | 'approved'; to: string; startDate: string } | null;
  payHistory?: PayRow[]; mayChange: boolean; mayDelete: boolean; maySetPay: boolean;
}
export interface EmployeePage { page: number; pageSize: number; total: number; rows: EmployeeRow[] }
export interface EmployeeSite { id: string; code: string; name: string; isActive: boolean; project: Named | null; mayAdd: boolean; mayMove: boolean; mayApprove: boolean; seesPay: boolean; maySetPay: boolean }

/** One move. `number` is null, and a site "Another site", when the reader may not see it. `own`: asked for and approved by the same person. */
export interface TransferRow {
  id: string; number: string | null; status: TransferStatus; moved: boolean; startDate: string; reason: string;
  employee: { id: string; number: string; name: string; category: EmployeeCategory }; from: string; to: string;
  requestedBy: string; requestedAt: string; decidedBy: string | null; decidedAt: string | null; note: string | null; own: boolean; mayDecide: boolean; needsOther: boolean; mayCancel: boolean;
}
export interface TransferPage { page: number; pageSize: number; total: number; rows: TransferRow[] }

export const EMPLOYEES = '/api/v1/employees';
export const TRANSFERS = '/api/v1/transfers';
/** The two rules on transfers as they count today. */
export type TransferRules = Record<EmployeeCategory, { approval: string; own: boolean }>;
export const useTransferRules = (enabled: boolean) => useQuery({ queryKey: ['employees', 'transfers', 'rules'], queryFn: () => get<TransferRules>(`${TRANSFERS}/rules`), enabled });
/** Sites this person may filter by and add people to. Every employee query starts with 'employees', so one reload refreshes all. */
export const useEmployeeSites = () => useQuery({ queryKey: ['employees', 'sites'], queryFn: () => get<EmployeeSite[]>(`${EMPLOYEES}/sites`) });

export function transferWords(t: Pick<TransferRow, 'status' | 'moved'>): { text: string; tone: 'ok' | 'neutral' | 'warn' } {
  if (t.status === 'pending') return { text: 'Waiting', tone: 'warn' };
  if (t.status === 'approved') return t.moved ? { text: 'Moved', tone: 'ok' } : { text: 'Approved', tone: 'ok' };
  return { text: t.status === 'refused' ? 'Refused' : 'Cancelled', tone: 'neutral' };
}

export const STATUS_WORDS: Record<EmployeeStatus, { text: string; tone: 'ok' | 'neutral' | 'warn' }> = {
  working: { text: 'Working', tone: 'ok' }, upcoming: { text: 'Joins later', tone: 'neutral' }, left: { text: 'Left', tone: 'neutral' },
};
