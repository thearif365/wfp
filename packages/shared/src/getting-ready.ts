/**
 * "Getting ready": what a new company still needs before go-live, shown to the Super Administrator on Home.
 * Each line ticks itself from the company's own records (apps/backend/src/modules/company/getting-ready.service.ts);
 * nothing is ticked by hand. Hidden with the company setting showGettingReady.
 */
export const GETTING_READY = [
  { key: 'profile', label: 'Company profile', help: 'Address and phone, shown on printed registers and slips.', to: '/company' },
  { key: 'projects', label: 'Projects', help: 'At least one project.', to: '/projects' },
  { key: 'sites', label: 'Sites', help: 'At least one site where people work, besides the Head Office.', to: '/projects' },
  { key: 'timekeepers', label: 'Timekeepers', help: 'Every open site has a timekeeper.', to: '/projects' },
  { key: 'users', label: 'Users', help: 'Sign-ins for HR, timekeepers and management.', to: '/users' },
  { key: 'employees', label: 'Employees', help: 'Add people one by one, or bring the list in from Excel.', to: '/employees/labor' },
  { key: 'holidays', label: 'Public holidays', help: 'This year\'s public holidays.', to: '/holidays' },
  { key: 'backup', label: 'First backup', help: 'Press Back up now, then download the copy and keep it on another computer.', to: '/backups' },
] as const;

export type GettingReadyKey = (typeof GETTING_READY)[number]['key'];

export interface GettingReady {
  /** False once the Super Administrator hid it (company setting showGettingReady). */
  show: boolean;
  items: { key: GettingReadyKey; label: string; help: string; to: string; done: boolean }[];
}
