import { can, hasRight, type Me, type ModuleKey, type UserRole } from '@wfp/shared';
import { useState, type ReactNode } from 'react';
import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './lib/auth';
import { maySeeRules } from './lib/rules';
import { PhoneCodeRequired } from './components/PhoneCode';
import { Shell } from './layouts/Shell';
import { HomePage } from './pages/HomePage';
import { LoginPage } from './pages/LoginPage';
import { NotReadyPage } from './pages/NotReadyPage';
import { ProfilePage } from './pages/ProfilePage';
import { NotificationsPage } from './pages/NotificationsPage';
import { HelpPage } from './pages/HelpPage';
import { DashboardPage } from './pages/home/DashboardPage';
import { EmployeePage } from './pages/employees/EmployeePage';
import { EmployeesPage } from './pages/employees/EmployeesPage';
import { ImportPage } from './pages/employees/ImportPage';
import { TransfersPage } from './pages/employees/TransfersPage';
import { CorrectionsPage } from './pages/attendance/CorrectionsPage';
import { HistoryPage } from './pages/attendance/HistoryPage';
import { OvertimePage } from './pages/attendance/OvertimePage';
import { PendingPage } from './pages/attendance/PendingPage';
import { RegisterPage } from './pages/attendance/RegisterPage';
import { LeavePage } from './pages/leave/LeavePage';
import { MedicalPage } from './pages/medical/MedicalPage';
import { AdvancesPage } from './pages/payroll/AdvancesPage';
import { PayrollListPage } from './pages/payroll/PayrollListPage';
import { PayrollRunPage } from './pages/payroll/PayrollRunPage';
import { PayrollApprovalPage } from './pages/payroll/PayrollApprovalPage';
import { PayrollPrintPage } from './pages/payroll/PayrollPrintPage';
import { PayrollComparePage } from './pages/payroll/PayrollComparePage';
import { PayrollHistoryPage } from './pages/payroll/PayrollHistoryPage';
import { DailyCostPage } from './pages/reports/DailyCostPage';
import { SiteComparisonPage } from './pages/reports/SiteComparisonPage';
import { AttendanceLinesPage } from './pages/reports/AttendanceLinesPage';
import { MonthlyExpensesPage } from './pages/reports/MonthlyExpensesPage';
import { PayLinesPage } from './pages/reports/PayLinesPage';
import { ReportsPage } from './pages/reports/ReportsPage';
import { ProjectsPage } from './pages/projects/ProjectsPage';
import { HolidaysPage } from './pages/calendar/HolidaysPage';
import { StatusesPage } from './pages/calendar/StatusesPage';
import { RulePage } from './pages/rules/RulePage';
import { RulesPage } from './pages/rules/RulesPage';
import { WhichRulePage } from './pages/rules/WhichRulePage';
import { CompanyPage } from './pages/company/CompanyPage';
import { UsersPage } from './pages/company/UsersPage';
import { ListsPage } from './pages/company/ListsPage';
import { AuditLogPage } from './pages/company/AuditLogPage';
import { NumberFormatsPage } from './pages/company/NumberFormatsPage';
import { BackupsPage } from './pages/company/BackupsPage';
import { SettingsHome } from './pages/company/SettingsHome';
import { CompaniesPage } from './pages/platform/CompaniesPage';
import { PlatformSettingsPage } from './pages/platform/PlatformSettingsPage';
import { PlatformBackupsPage } from './pages/platform/PlatformBackupsPage';
import { ThemesPage } from './pages/platform/ThemesPage';

/** Shows the page only to these roles; others go home. */
function Only({ roles, children }: { roles: UserRole[]; children: ReactNode }) {
  const { me } = useAuth();
  return me && roles.includes(me.role) ? <>{children}</> : <Navigate to="/" replace />;
}

/** Shows a module's page only to people with a right in it; others go home. */
function Allowed({ module, children }: { module: ModuleKey; children: ReactNode }) {
  const { me } = useAuth();
  return me && can(me, module) ? <>{children}</> : <Navigate to="/" replace />;
}

/** The HR and payroll rules: for whoever may change them or see the payroll. */
function Rules({ children }: { children: ReactNode }) {
  const { me } = useAuth();
  return me && maySeeRules(me) ? <>{children}</> : <Navigate to="/" replace />;
}

/** Somebody who enters attendance and has no work in the office: the register is their first page. */
const isTimekeeper = (me: Me) => me.role === 'user' && can(me, 'attendance', 'edit') && !can(me, 'projects') && !can(me, 'payroll') && !hasRight(me, 'attendance.approve');

// Each phase adds its pages here.
export function App() {
  const { me, signedIn, loading, refresh } = useAuth();
  const [codesShown, setCodesShown] = useState(false); // the code is on, but its recovery codes are still on the screen
  if (loading) return <p className="muted pad">Loading…</p>;
  if (!signedIn) return <LoginPage />;
  if (codesShown || (me?.phoneCode?.required && !me.phoneCode.on)) {
    return <PhoneCodeRequired onCodes={() => setCodesShown(true)} onDone={() => void refresh().then(() => setCodesShown(false))} />;
  }
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={me && isTimekeeper(me) ? <RegisterPage /> : <HomePage />} />
        <Route path="profile" element={<ProfilePage />} />
        <Route path="notifications" element={me?.company && me.role !== 'platform_owner' ? <NotificationsPage /> : <Navigate to="/" replace />} />
        <Route path="help" element={<HelpPage />} />
        <Route path="dashboard" element={<DashboardPage />} />
        <Route path="platform/companies" element={<Only roles={['platform_owner']}><CompaniesPage /></Only>} />
        <Route path="platform/settings" element={<Only roles={['platform_owner']}><PlatformSettingsPage /></Only>} />
        <Route path="platform/themes" element={<Only roles={['platform_owner']}><ThemesPage /></Only>} />
        <Route path="company" element={<Only roles={['company_owner']}><CompanyPage /></Only>} />
        <Route path="projects" element={<Allowed module="projects"><ProjectsPage /></Allowed>} />
        <Route path="employees/labor" element={<Allowed module="employees"><EmployeesPage key="labor" category="labor" /></Allowed>} />
        <Route path="employees/staff" element={<Allowed module="employees"><EmployeesPage key="staff" category="staff" /></Allowed>} />
        <Route path="employees/transfers" element={<Allowed module="employees"><TransfersPage /></Allowed>} />
        <Route path="employees/import/:category" element={<Allowed module="employees"><ImportPage /></Allowed>} />
        <Route path="employees/person/:id" element={<Allowed module="employees"><EmployeePage /></Allowed>} />
        <Route path="attendance/daily" element={<Allowed module="attendance"><RegisterPage /></Allowed>} />
        <Route path="attendance/history" element={<Allowed module="attendance"><HistoryPage /></Allowed>} />
        <Route path="attendance/pending" element={<Allowed module="attendance"><PendingPage /></Allowed>} />
        <Route path="attendance/corrections" element={<Allowed module="attendance"><CorrectionsPage /></Allowed>} />
        <Route path="attendance/overtime" element={me && hasRight(me, 'attendance.approve') ? <OvertimePage /> : <Navigate to="/" replace />} />
        <Route path="leave" element={<Allowed module="leave"><LeavePage /></Allowed>} />
        <Route path="medical-leave" element={<Allowed module="medical"><MedicalPage /></Allowed>} />
        <Route path="payroll/advances" element={<Allowed module="payroll"><AdvancesPage /></Allowed>} />
        <Route path="payroll/labor" element={<Allowed module="payroll"><PayrollListPage key="labor" /></Allowed>} />
        <Route path="payroll/labor/:id" element={<Allowed module="payroll"><PayrollRunPage /></Allowed>} />
        <Route path="payroll/approval" element={<Allowed module="payroll"><PayrollApprovalPage /></Allowed>} />
        <Route path="payroll/labor/:id/print/:kind" element={<Allowed module="payroll"><PayrollPrintPage /></Allowed>} />
        <Route path="payroll/labor/:id/compare" element={<Allowed module="payroll"><PayrollComparePage /></Allowed>} />
        <Route path="payroll/history" element={<Allowed module="payroll"><PayrollHistoryPage /></Allowed>} />
        <Route path="reports/daily-cost" element={<Allowed module="reports"><DailyCostPage /></Allowed>} />
        <Route path="reports/site-comparison" element={<Allowed module="reports"><SiteComparisonPage /></Allowed>} />
        <Route path="reports" element={<Allowed module="reports"><ReportsPage /></Allowed>} />
        <Route path="reports/absent" element={<Allowed module="reports"><AttendanceLinesPage key="absent" kind="absent" /></Allowed>} />
        <Route path="reports/overtime" element={<Allowed module="reports"><AttendanceLinesPage key="overtime" kind="overtime" /></Allowed>} />
        <Route path="reports/overtime-pay" element={<Allowed module="reports"><PayLinesPage key="overtime" kind="overtime" /></Allowed>} />
        <Route path="reports/deductions" element={<Allowed module="reports"><PayLinesPage key="deductions" kind="deductions" /></Allowed>} />
        <Route path="reports/advance-recoveries" element={<Allowed module="reports"><PayLinesPage key="advances" kind="advances" /></Allowed>} />
        <Route path="reports/monthly-expenses" element={<Allowed module="reports"><MonthlyExpensesPage /></Allowed>} />
        <Route path="payroll/staff" element={<Allowed module="payroll"><PayrollListPage key="staff" /></Allowed>} />
        <Route path="payroll/staff/:id" element={<Allowed module="payroll"><PayrollRunPage key="staff" /></Allowed>} />
        <Route path="payroll/staff/:id/print/:kind" element={<Allowed module="payroll"><PayrollPrintPage key="staff" /></Allowed>} />
        <Route path="payroll/staff/:id/compare" element={<Allowed module="payroll"><PayrollComparePage key="staff" /></Allowed>} />
        <Route path="rules" element={<Rules><RulesPage /></Rules>} />
        <Route path="rules/:key" element={<Rules><RulePage /></Rules>} />
        <Route path="which-rule" element={<Rules><WhichRulePage /></Rules>} />
        <Route path="holidays" element={<Rules><HolidaysPage /></Rules>} />
        <Route path="attendance-statuses" element={<Rules><StatusesPage /></Rules>} />
        <Route path="sites" element={<Navigate to="/projects" replace />} />
        <Route path="users" element={<Only roles={['company_owner']}><UsersPage /></Only>} />
        <Route path="lists" element={<Only roles={['company_owner']}><ListsPage /></Only>} />
        <Route path="settings" element={<Only roles={['company_owner']}><SettingsHome /></Only>} />
        <Route path="backups" element={<Only roles={['company_owner']}><BackupsPage /></Only>} />
        <Route path="number-formats" element={<Only roles={['company_owner']}><NumberFormatsPage /></Only>} />
        <Route path="audit" element={<Only roles={['company_owner']}><AuditLogPage key="company" /></Only>} />
        <Route path="platform/backups" element={<Only roles={['platform_owner']}><PlatformBackupsPage /></Only>} />
        <Route path="platform/audit" element={<Only roles={['platform_owner']}><AuditLogPage key="platform" platform /></Only>} />
        <Route path="*" element={<NotReadyPage />} />
      </Route>
    </Routes>
  );
}
