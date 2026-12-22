/**
 * Dynamic lists. Every company keeps its own entries in the `list_items` table, so the Super Administrator can
 * add, rename or remove them on screen. Only the KINDS of list are defined here; the entries are data.
 * `defaults` are copied into a new company once (by the seed / company creation) and can then be changed.
 */
/** An extra value an entry can carry; 'select' = one of `options`. `help` is shown under the control on the Lists page. */
export interface ListExtraField {
  key: string;
  label: string;
  type: 'number' | 'text' | 'select';
  options?: { value: string; label: string }[];
  help?: string;
}

export interface ListKind {
  key: string;
  name: string;
  /** Extra fields an entry of this list can carry in list_items.extra (shown on the list screen). */
  extraFields?: ListExtraField[];
  defaults: { code: string; name: string; extra?: Record<string, string | number> }[];
}

const forCategory: ListExtraField = {
  key: 'category', label: 'Used for', type: 'select',
  options: [{ value: 'both', label: 'Labor and staff' }, { value: 'labor', label: 'Labor' }, { value: 'staff', label: 'Staff' }],
};

export const LIST_KINDS: ListKind[] = [
  {
    key: 'designation', name: 'Designations', extraFields: [forCategory],
    defaults: [
      { code: 'MASON', name: 'Mason', extra: { category: 'labor' } },
      { code: 'CARPENTER', name: 'Carpenter', extra: { category: 'labor' } },
      { code: 'STEEL_FIXER', name: 'Steel Fixer', extra: { category: 'labor' } },
      { code: 'ELECTRICIAN', name: 'Electrician', extra: { category: 'labor' } },
      { code: 'PLUMBER', name: 'Plumber', extra: { category: 'labor' } },
      { code: 'OPERATOR', name: 'Machine Operator', extra: { category: 'labor' } },
      { code: 'HELPER', name: 'Helper', extra: { category: 'labor' } },
      { code: 'ENGINEER', name: 'Site Engineer', extra: { category: 'staff' } },
      { code: 'SUPERVISOR', name: 'Site Supervisor', extra: { category: 'staff' } },
      { code: 'TIMEKEEPER', name: 'Timekeeper', extra: { category: 'staff' } },
      { code: 'ACCOUNTANT', name: 'Accountant', extra: { category: 'staff' } },
      { code: 'DRIVER', name: 'Driver', extra: { category: 'both' } },
      { code: 'GUARD', name: 'Security Guard', extra: { category: 'both' } },
    ],
  },
  {
    key: 'department', name: 'Departments',
    defaults: [
      { code: 'SITE', name: 'Site Operations' }, { code: 'ENG', name: 'Engineering' }, { code: 'HR', name: 'Human Resources' },
      { code: 'ACC', name: 'Accounts' }, { code: 'PROC', name: 'Procurement' }, { code: 'ADMIN', name: 'Administration' },
    ],
  },
  {
    key: 'document_type', name: 'Employee document types',
    defaults: [
      { code: 'CNIC', name: 'CNIC copy' }, { code: 'APPOINTMENT', name: 'Appointment letter' }, { code: 'CERTIFICATE', name: 'Education or trade certificate' },
      { code: 'MEDICAL', name: 'Medical certificate' }, { code: 'OTHER', name: 'Other' },
    ],
  },
  {
    key: 'pay_item', name: 'Allowances and deductions',
    extraFields: [
      { key: 'kind', label: 'Kind', type: 'select', options: [{ value: 'allowance', label: 'Allowance (paid)' }, { value: 'deduction', label: 'Deduction (taken)' }], help: 'An allowance adds to the pay, a deduction takes from it.' },
      forCategory,
    ],
    defaults: [
      { code: 'FOOD', name: 'Food allowance', extra: { kind: 'allowance', category: 'both' } },
      { code: 'TRAVEL', name: 'Travel allowance', extra: { kind: 'allowance', category: 'both' } },
      { code: 'HOUSING', name: 'Accommodation allowance', extra: { kind: 'allowance', category: 'staff' } },
      { code: 'MOBILE', name: 'Mobile allowance', extra: { kind: 'allowance', category: 'staff' } },
      { code: 'MESS', name: 'Mess charges', extra: { kind: 'deduction', category: 'both' } },
      { code: 'CAMP', name: 'Camp accommodation charges', extra: { kind: 'deduction', category: 'labor' } },
      { code: 'TOOLS', name: 'Tools and safety gear', extra: { kind: 'deduction', category: 'both' } },
    ],
  },
  {
    key: 'payment_method', name: 'Payment methods',
    defaults: [{ code: 'CASH', name: 'Cash' }, { code: 'BANK', name: 'Bank transfer' }, { code: 'CHEQUE', name: 'Cheque' }, { code: 'WALLET', name: 'Mobile wallet' }],
  },
  {
    key: 'project_status', name: 'Project statuses',
    defaults: [{ code: 'PLANNED', name: 'Planned' }, { code: 'ACTIVE', name: 'Active' }, { code: 'ON_HOLD', name: 'On hold' }, { code: 'COMPLETED', name: 'Completed' }],
  },
];

export const LIST_KIND_KEYS = LIST_KINDS.map((l) => l.key);
export const findListKind = (key: string) => LIST_KINDS.find((l) => l.key === key);
