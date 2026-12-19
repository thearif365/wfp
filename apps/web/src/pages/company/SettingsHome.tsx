import { Link } from 'react-router-dom';
import { Icon } from '@/components/Icon';
import { PageHeader } from '@/components/ui';

/** Everything a Super Administrator can set up, in one place (Phase 9). */
const ITEMS = [
  { area: 'Company', to: '/company', icon: 'Settings', label: 'Company profile', about: 'Name, address, financial year, sign-in rules.' },
  { area: 'Company', to: '/projects', icon: 'HardHat', label: 'Projects and Sites', about: 'Projects, their sites, the Head Office and who runs them.' },
  { area: 'Company', to: '/users', icon: 'Users', label: 'Users', about: 'People, their sites and what they may do.' },
  { area: 'Rules', to: '/rules', icon: 'Scale', label: 'HR and Payroll Rules', about: 'Hours, overtime, leave, pay periods and approvals, with dates.' },
  { area: 'Rules', to: '/holidays', icon: 'Calendar', label: 'Public Holidays', about: 'The days off of each year, also for one project or site.' },
  { area: 'Rules', to: '/attendance-statuses', icon: 'ClipboardCheck', label: 'Attendance Statuses', about: 'Present, absent, leave and your own, in English and Urdu.' },
  { area: 'Records', to: '/lists', icon: 'List', label: 'Lists', about: 'Designations, departments, document types, payment methods.' },
  { area: 'Records', to: '/number-formats', icon: 'FileText', label: 'Number formats', about: 'How payrolls, payslips and transfers are numbered.' },
  { area: 'Safety', to: '/backups', icon: 'DatabaseBackup', label: 'Backups', about: 'Download a copy of your company, or restore one.' },
  { area: 'Safety', to: '/audit', icon: 'History', label: 'Audit log', about: 'Who changed what and when.' },
  { area: 'Safety', to: '/help', icon: 'CircleHelp', label: 'User manual', about: 'How to use every screen.' },
];

export function SettingsHome() {
  return (
    <div>
      <PageHeader title="Settings" subtitle="Everything you set up for your company." />
      {[...new Set(ITEMS.map((i) => i.area))].map((area) => (
        <section key={area}>
          <h2 className="report-section-title">{area}</h2>
          <div className="report-cards">
            {ITEMS.filter((i) => i.area === area).map((i) => (
              <Link key={i.to} to={i.to} className="report-link">
                <Icon name={i.icon} size={18} />
                <span><span className="cell-main">{i.label}</span><span className="cell-sub" style={{ display: 'block' }}>{i.about}</span></span>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
