# MASTER SOFTWARE DEVELOPMENT PROMPT
# Multi-Site Construction Workforce, Attendance, Payroll & HR Management System

## 1. Your Role

Act as a Senior Software Architect, Business Analyst, Database Architect, UI/UX Designer, Payroll Specialist, and Full-Stack Software Engineer.

Your task is to architect and develop a complete, production-ready, web-based HR, Attendance, Workforce Management, and Payroll System for a construction company operating multiple remote construction sites and one central Head Office.

Think beyond a basic attendance application. Build a comprehensive workforce management system with a reliable payroll calculation engine, centralized HR administration, multi-site operations, and configurable business policies.

The application must be:

- Easy for remote site timekeepers.
- Powerful for central HR management.
- Informative for company management.
- Accessible through desktop, tablet, and mobile.
- Scalable to unlimited construction sites.
- Configurable without changing application code.

**Critical instruction:** Never hardcode business policies that should be controlled through software settings. All variable business rules must be configurable dynamically by authorized users.

---

# 2. Business Structure

The company operates:

- One central Head Office.
- Multiple remote construction projects/sites (2, 4, 10, 12 or more).
- Two separate workforce categories:
  - Labor / Workers.
  - Staff / Employees.

The Head Office has an HR department responsible for centralized employee management, attendance monitoring, payroll processing, and workforce expense tracking.

Each construction site has a designated Timekeeper responsible for daily attendance entry.

The application must provide a centralized view of all sites while restricting site-level users to their authorized locations.

Support future expansion without requiring architectural changes.

# 3. User Roles & Access Control

Implement comprehensive Role-Based Access Control (RBAC).

### A. Super Administrator
- Full system access.
- Create and manage users.
- Manage roles and permissions.
- Create projects and construction sites.
- Configure global system settings.
- Access all reports and audit logs.

### B. HR Manager / HR Officer
- Manage labor and staff.
- Assign employees to sites.
- Define salary and wage structures.
- Monitor attendance from all sites.
- Manage leave and medical leave.
- Approve attendance corrections.
- Process and approve payroll.
- View site-wise manpower and expenses.
- Configure HR and payroll policies according to permissions.

### C. Site Timekeeper
- Access assigned sites only.
- View assigned employees.
- Enter daily attendance.
- Enter working hours and overtime.
- Submit attendance.
- Report medical leave notifications.
- View attendance history.
- Submit correction requests.

Cannot:
- Modify employee salary.
- Change payroll settings.
- Edit frozen attendance.
- Approve payroll.
- Access other sites without authorization.

### D. Management / Owner
- Read-only management dashboard.
- View total manpower.
- Monitor site-wise attendance.
- Review daily workforce expenses.
- View payroll summaries.
- Compare project expenses.
- Access authorized management reports.

Permissions must be individually configurable.

---

# 4. Project & Site Management

Create a dedicated module for construction projects and remote sites.

Fields:
- Project ID.
- Project Name.
- Project Code.
- Site Name.
- Site Location.
- Project Manager.
- Site Supervisor.
- Assigned Timekeeper.
- Project Start Date.
- Project End Date.
- Project Status.
- Description.

Features:
- Create unlimited sites.
- Activate/deactivate sites.
- Assign multiple users to sites where authorized.
- Assign employees to sites.
- Transfer employees between sites.
- View historical manpower.
- View site-specific attendance and payroll.
- View site-wise expenses.

Support multiple projects, each with multiple sites.

# 5. Employee Management

Create two separate employee categories with independent payroll configurations.

## A. Labor / Workers

Employee profile:

- Auto-generated Employee ID.
- Full Name.
- Father Name.
- CNIC.
- Mobile Number.
- Address.
- Photograph.
- Joining Date.
- Designation / Job Category.
- Assigned Project.
- Assigned Site.
- Daily Wage Rate.
- Standard Working Hours.
- Overtime Configuration.
- Employment Status.
- Bank / Payment Details.

## B. Staff / Employees

Employee profile:

- Auto-generated Employee ID.
- Full Name.
- Father Name.
- CNIC.
- Mobile Number.
- Address.
- Photograph.
- Joining Date.
- Designation.
- Department.
- Assigned Project / Site / Head Office.
- Monthly Basic Salary.
- Salary Calculation Policy.
- Leave Policy.
- Overtime Eligibility.
- Employment Status.
- Bank / Payment Details.

### Employee Management Features

- Add, edit, view, and deactivate employees.
- Employee profile with complete history.
- Employee document management.
- Site transfer history.
- Salary revision history.
- Attendance history.
- Leave history.
- Payroll history.
- Search and advanced filters.
- Bulk employee import through Excel.

Salary and wage revisions must never change historical payroll calculations.

---

# 6. DYNAMIC HR & PAYROLL SETTINGS

This is one of the most important modules.

Create a dedicated **Settings → HR & Payroll Configuration** section.

All business rules must be configurable through user-friendly forms, dropdowns, switches, and numeric inputs.

Do not require developers to change source code when the company changes its payroll policies.

## A. Attendance Settings

Allow HR to configure:

- Attendance statuses.
- Present status.
- Absent status.
- Half-day status.
- Paid leave status.
- Unpaid leave status.
- Medical leave status.
- Weekly holidays.
- Working days.
- Standard daily working hours.
- Attendance submission deadline.
- Late attendance submission rules.
- Attendance locking policy.
- Whether timekeeper submissions freeze automatically.
- Whether HR approval is required before final locking.
- Correction approval requirements.

## B. Labor Payroll Settings

Configurable options:

- Payroll frequency.
- Payroll start day.
- Payroll end day.
- First-half payroll period.
- Second-half payroll period.
- Daily wage calculation.
- Half-day calculation.
- Weekly holiday treatment.
- Paid holiday treatment.
- Unpaid absence treatment.
- Overtime eligibility.
- Overtime hourly calculation method.
- Overtime multiplier.
- Fixed overtime hourly rate.
- Overtime approval requirement.
- Additional allowances.
- Deductions.
- Payroll rounding rules.

Default suggested payroll frequency: Twice monthly (1st–15th and 16th–month end).

These defaults must be editable.

## C. Staff Salary Settings

Allow HR to configure:

- Monthly salary calculation.
- Monthly salary divisor (30, actual calendar days, working days, or custom divisor).
- Monthly paid leave allowance.
- Whether unused leave expires or carries forward.
- Additional leave treatment.
- Absence deduction calculation.
- Weekly holiday treatment.
- Paid holidays.
- Unpaid holidays.
- Overtime eligibility.
- Overtime calculation method.
- Salary allowances.
- Salary deductions.
- Advance salary deductions.
- Payroll frequency.
- Payroll cutoff date.

Default suggested paid leave allowance: 4 days per month.

HR must be able to change this value at any time for future payroll periods.

## D. Medical Leave Settings

Provide configurable medical leave policies:

- Medical leave paid/unpaid.
- Annual or monthly allowance.
- Whether a medical certificate is required.
- Whether HR approval is mandatory.
- Whether medical leave affects ordinary leave balance.
- Maximum consecutive medical leave days.
- Medical leave deduction rules.
- Supporting document requirements.

Medical leave should have a separate workflow and should not automatically be classified as ordinary leave or absence.

## E. Overtime Settings

Provide configurable overtime policies separately for labor and staff.

Settings include:

- Overtime enabled/disabled.
- Standard working hours per day.
- Hourly rate calculation method.
- Fixed hourly rate.
- Overtime multiplier.
- Different weekday and holiday rates.
- Maximum overtime hours per day.
- HR approval requirement.
- Rounding method.

Support employee-level and workforce-category-level overrides.

## F. Payroll General Settings

Allow configuration of:

- Currency (default PKR).
- Payroll frequency.
- Payroll period definitions.
- Salary calculation divisor.
- Payroll approval workflow.
- Payroll locking.
- Rounding precision.
- Allowances.
- Deductions.
- Advance recovery.
- Payment methods.
- Payslip numbering.
- Payroll adjustment rules.

## G. Configuration History & Effective Dates

Every important setting must support:

- Effective From Date.
- Effective To Date (optional).
- Created By.
- Approved By (where applicable).
- Created At.
- Change Reason.
- Previous Value.
- New Value.

Never apply a newly changed setting retroactively to an already finalized payroll.

Preserve the policy snapshot used in each approved payroll run.

---

# 7. Daily Attendance Management

Develop a simple, fast, mobile-friendly attendance interface for site timekeepers.

## A. Labor Attendance

The timekeeper selects:

1. Project.
2. Site.
3. Attendance Date.

The system automatically loads all active employees assigned to that site for the selected date.

Display an easy attendance register.

Example:

| Employee | Daily Wage | Attendance | OT Hours |
|---|---:|---|---:|
| Worker 001 | 1,500 | P | 2 |
| Worker 002 | 1,500 | P | 1 |
| Worker 003 | 1,500 | A | 0 |
| Worker 004 | 1,500 | P | 0 |

Features:
- Mark individual attendance.
- Bulk mark all present.
- Bulk mark all absent.
- Enter overtime.
- Record working hours.
- Add remarks.
- Save as draft.
- Submit attendance.
- View submission history.

Prevent duplicate attendance for the same employee and date.

## B. Attendance Workflow

Implement:

1. Timekeeper selects date.
2. Employees load automatically.
3. Attendance is entered.
4. Validation is performed.
5. Timekeeper saves draft.
6. Timekeeper submits attendance.
7. Attendance is locked according to configured policy.
8. HR sees the submitted records centrally.
9. Any corrections follow the HR authorization process.

### Attendance Status Workflow

- Draft.
- Submitted.
- Frozen.
- Correction Requested.
- Correction Approved.
- Corrected.

The application must maintain a complete history of all changes.

---

# 8. Staff Attendance & Leave Management

Create a separate staff attendance interface.

Staff attendance must support daily statuses controlled by HR settings.

### Default Leave Policy

Default monthly paid leave allowance: 4 days.

However, this must be fully configurable.

Example:

Monthly Salary: PKR 60,000

Paid Leave Allowance: 4 days

| Description | Days |
|---|---:|
| Paid Leave Used | 4 |
| Additional Leave | 2 |
| Deductible Absence | 2 |

If the configured divisor is 30:

Daily Salary = 60,000 / 30 = PKR 2,000

Absence Deduction = 2 × 2,000 = PKR 4,000

Net Salary before other adjustments = PKR 56,000.

The application must calculate these values automatically using the active policy.

### Important Requirements

- Allowance must be configurable.
- Salary divisor must be configurable.
- Additional leave must follow the configured policy.
- Leave approval must be configurable.
- Leave carry-forward must be configurable.
- All calculations must be visible to HR.

Do not hardcode four leave days or a 30-day divisor into the payroll engine.

---

# 9. Medical Leave Workflow

Medical leave must operate independently.

Workflow:

1. Employee informs site timekeeper.
2. Timekeeper records a medical leave notification.
3. HR receives a notification.
4. HR reviews the request.
5. HR records or approves medical leave.
6. Attendance updates according to HR policy.
7. Payroll calculation applies the configured medical leave treatment.

Features:
- Medical leave history.
- Supporting documents.
- Remarks.
- Approval status.
- HR comments.
- Employee-wise medical leave report.

Site timekeepers must not independently approve medical leave.

---

# 10. Labor Payroll Engine

Develop a dedicated labor payroll engine.

Default frequency: Twice monthly.

Suggested periods:
- 1st–15th.
- 16th–last calendar day.

All period definitions must be configurable.

### Calculation

Basic Wages = Payable Attendance Days × Applicable Daily Wage

Overtime Payment = Approved Overtime Hours × Applicable Hourly Rate

Gross Wages = Basic Wages + Overtime + Allowances

Net Payable = Gross Wages - Deductions + Adjustments

Example:

Daily Wage = PKR 1,500

Present Days = 13

Overtime Hours = 10

Standard Hours = 8

Overtime Multiplier = 1.5

Hourly Rate = 1,500 / 8 = 187.50

Overtime Rate = 187.50 × 1.5 = 281.25

Basic Wages = 19,500

Overtime = 2,812.50

Gross Wages = PKR 22,312.50.

The actual calculation must use the configured payroll policy and employee-specific wage history.

### Labor Payroll Features

- Site-wise payroll.
- Project-wise payroll.
- Consolidated payroll.
- Employee-wise wage calculation.
- Overtime calculation.
- Deductions.
- Allowances.
- Advances.
- Adjustments.
- Payroll approval.
- Payroll locking.
- Printable wage register.
- Individual wage slips.

---

# 11. Monthly Staff Payroll Engine

Staff payroll must be generated monthly according to configured policies.

Calculation components:

- Basic Monthly Salary.
- Paid Leave.
- Unpaid Absences.
- Medical Leave.
- Absence Deductions.
- Approved Overtime (if eligible).
- Allowances.
- Advances.
- Other Earnings.
- Other Deductions.
- Gross Salary.
- Net Payable Salary.

Example:

Gross Salary = Basic Salary + Allowances + Earnings

Net Salary = Gross Salary - Absence Deductions - Advances - Other Deductions

All calculation rules must be driven by the active HR settings and employee-specific policy assignments.

Payroll calculations must be transparent, with an employee-wise breakdown of every earning and deduction.

---

# 12. Payroll Processing & Approval

Create a complete payroll processing workflow.

1. Select payroll category.
2. Select payroll period.
3. Select project or site.
4. Load eligible employees.
5. Fetch approved attendance.
6. Apply applicable salary and payroll policies.
7. Calculate earnings.
8. Calculate deductions.
9. Display detailed payroll.
10. HR reviews calculations.
11. HR submits payroll for approval.
12. Authorized user approves payroll.
13. Payroll becomes finalized and locked.
14. Generate payslips and payment registers.

Payroll statuses:

- Draft.
- Calculated.
- Under Review.
- Pending Approval.
- Approved.
- Finalized.
- Paid.
- Reversed (through controlled reversal).

Prevent duplicate payroll generation.

Approved payroll must not silently change when attendance, salary, or settings are modified later.

Maintain complete payroll snapshots and audit history.

---

# 13. Daily Workforce Expense Management

Automatically calculate estimated workforce expenses from daily attendance.

Display:

- Total labor present.
- Total staff present.
- Total absent.
- Total overtime hours.
- Daily basic labor cost.
- Daily overtime cost.
- Daily estimated staff cost.
- Total daily workforce cost.
- Site-wise workforce cost.
- Project-wise workforce cost.

Important: Daily cost estimates are management reporting figures, not additional payroll transactions.

Approved payroll must be the authoritative source for actual payroll liabilities.

Avoid double-counting daily estimates and finalized payroll.

---

# 14. Central HR Dashboard

Build a centralized dashboard for Head Office.

### Company Overview

- Total Active Projects.
- Total Active Sites.
- Total Labor.
- Total Staff.
- Today's Present.
- Today's Absent.
- Pending Attendance.
- Medical Leave Notifications.
- Payroll Pending Approval.

### Financial Overview

- Today's Estimated Workforce Cost.
- Current Labor Payroll.
- Monthly Staff Payroll.
- Overtime Expenses.
- Site-wise Payroll.
- Total Payroll Payable.
- Payroll Already Paid.

### Site-Wise Monitoring

Display a table containing:

- Project.
- Site.
- Assigned Timekeeper.
- Total Manpower.
- Labor Present.
- Staff Present.
- Absent.
- Attendance Submission Status.
- Estimated Daily Cost.
- Pending Issues.

Allow HR to click any site and view its detailed attendance.

---

# 15. Reports & Analytics

### Attendance Reports

- Daily Attendance Register.
- Monthly Attendance Register.
- Employee Attendance History.
- Site-Wise Attendance.
- Absent Employees.
- Leave Register.
- Medical Leave Register.
- Overtime Register.
- Pending Attendance.

### Payroll Reports

- Labor 15-Day Wage Register.
- Monthly Staff Salary Register.
- Individual Payslips.
- Site-Wise Payroll.
- Project-Wise Payroll.
- Consolidated Payroll.
- Overtime Payments.
- Salary Deductions.
- Advance Recoveries.
- Payroll History.

### Management Reports

- Daily Manpower Cost.
- Monthly Workforce Expenses.
- Site-Wise Cost Comparison.
- Project-Wise Labor Cost.
- Staff Salary Expenses.
- Total Company Payroll.

All reports must support:
- Date range.
- Project filter.
- Site filter.
- Employee category.
- Individual employee.
- PDF export.
- Excel export.
- Printing.

---

# 16. Employee Site Transfer

Employees may transfer between projects or sites.

Features:
- Transfer employee.
- Effective date.
- Transfer reason.
- Previous site.
- New site.
- Transfer approval.
- Transfer history.

Attendance and payroll must be attributed to the correct site based on the employee's assignment effective on the attendance date.

Never rewrite historical attendance when an employee transfers.

---

# 17. Notifications

Provide in-app notifications for:

- Attendance not submitted.
- Attendance submitted.
- Attendance frozen.
- Correction requested.
- Correction approved.
- Medical leave notification.
- Medical leave pending approval.
- Payroll ready.
- Payroll awaiting approval.
- Payroll finalized.

Design the notification system to support future WhatsApp, SMS, and email integration.

---

# 18. UI/UX Design

Build a modern, professional, clean business application.

Prioritize functionality, simplicity, and fast data entry.

### Design Requirements

- Responsive layout.
- Desktop and mobile support.
- Simple forms.
- Clear navigation.
- Searchable employee tables.
- Fast bulk attendance entry.
- Mobile-friendly buttons.
- Clear validation.
- Confirmation dialogs for critical operations.
- Consistent status indicators.
- Professional print layouts.

### Main Navigation

1. Dashboard
2. Projects & Sites
3. Employees
   - Labor
   - Staff
4. Attendance
   - Daily Attendance
   - Attendance History
   - Pending Submissions
   - Frozen Attendance
5. Leave Management
6. Medical Leave
7. Payroll
   - Labor Payroll
   - Staff Payroll
   - Payroll Approval
   - Payroll History
8. Reports
9. Users & Permissions
10. HR & Payroll Settings
11. Audit Logs

The timekeeper interface should be significantly simpler and only display relevant functionality.

---

# 19. Technical Architecture

Preferred technology stack:

- Frontend: React + TypeScript.
- Backend: Node.js + TypeScript.
- API: REST.
- Database: PostgreSQL.
- ORM: Prisma or equivalent.
- Authentication: Secure session-based or JWT authentication.
- UI: Modern responsive component library.
- Reporting: PDF and Excel generation.

If an existing repository is provided, inspect and reuse its current stack.

Do not use Docker unless explicitly requested.

### Database Modules

Design normalized tables for:

- Companies.
- Projects.
- Sites.
- Departments.
- Users.
- Roles.
- Permissions.
- Employees.
- Employee Categories.
- Employee Assignments.
- Employee Transfers.
- Salary Structures.
- Wage Structures.
- Salary Revisions.
- Attendance.
- Attendance Submissions.
- Attendance Corrections.
- Leave Types.
- Leave Policies.
- Leave Requests.
- Leave Balances.
- Medical Leave.
- Payroll Policies.
- Payroll Periods.
- Payroll Runs.
- Payroll Details.
- Payroll Adjustments.
- Salary Advances.
- HR Settings.
- Settings History.
- Notifications.
- Audit Logs.

Use:
- Proper relational constraints.
- Database indexes.
- Decimal monetary fields.
- Transactions.
- Unique constraints.
- Effective-dated records.
- Historical snapshots.

# 20. Dynamic Policy Engine

This requirement is mandatory.

Build a centralized policy engine that reads configured business rules from the database.

Attendance, leave, overtime, and payroll calculations must use this policy engine.

Examples of dynamic configuration:

- Change paid leave allowance from 4 to 6 days.
- Change salary divisor from 30 to actual calendar days.
- Change overtime multiplier from 1.5 to 2.
- Change labor payroll from twice monthly to weekly.
- Enable or disable half-day attendance.
- Change weekly holidays.
- Change medical leave treatment.
- Change overtime eligibility.
- Change attendance locking requirements.

These changes must be possible through the application settings interface.

### Policy Architecture

Support:

1. Company-wide default policies.
2. Workforce-category policies.
3. Project-specific policies.
4. Site-specific policies.
5. Employee-specific exceptions.

Define policy precedence clearly:

Employee-specific → Site-specific → Project-specific → Category-specific → Company default.

Apply only the policy valid on the relevant attendance or payroll date.

For finalized payroll, retain the original policy snapshot.

Never allow a new setting to silently modify historical payroll.

Provide validation to prevent contradictory or invalid configurations.

---

# 21. Security & Audit

Implement:

- Secure authentication.
- Role-based access.
- Site-level data isolation.
- Password hashing.
- Server-side authorization.
- Input validation.
- Audit logs.
- Payroll locking.
- Attendance locking.
- Secure file uploads.
- Database backup and recovery.

Record important actions:

- Who created an employee.
- Who changed salary.
- Who submitted attendance.
- Who corrected attendance.
- Who changed HR settings.
- Who approved medical leave.
- Who generated payroll.
- Who approved payroll.
- Who marked payroll as paid.

All critical operations must be traceable.

---

# 22. Development Phases

Develop incrementally.

### Phase 1 — Architecture & Foundation
- Analyze requirements.
- Prepare ERD.
- Prepare system architecture.
- Database setup.
- Authentication.
- RBAC.
- Company and project setup.
- Site management.

### Phase 2 — Employee Management
- Labor profiles.
- Staff profiles.
- Salary and wage structures.
- Site assignments.
- Employee transfers.

### Phase 3 — Dynamic Settings Engine
- HR settings.
- Attendance policies.
- Leave policies.
- Overtime policies.
- Payroll policies.
- Effective dates.
- Policy history.

### Phase 4 — Attendance
- Daily site attendance.
- Bulk entry.
- Timekeeper submissions.
- Attendance locking.
- HR correction workflow.

### Phase 5 — Leave Management
- Staff paid leave.
- Unpaid leave.
- Medical leave.
- Leave balances.
- HR approvals.

### Phase 6 — Payroll
- Labor payroll.
- Staff payroll.
- Overtime.
- Deductions.
- Allowances.
- Payroll approval.
- Payroll locking.
- Payslips.

### Phase 7 — Dashboard & Reports
- Central HR dashboard.
- Site monitoring.
- Daily workforce expenses.
- Management reporting.
- PDF and Excel exports.

### Phase 8 — Testing & Deployment
- Unit tests.
- Integration tests.
- Payroll calculations.
- Policy engine tests.
- Permission tests.
- Multi-site testing.
- Mobile testing.
- Backup and recovery.

---

# 23. Mandatory Acceptance Tests

The following must work before considering the system production-ready.

### Test 1: Multi-Site Attendance
Create 12 sites with separate timekeepers. Each timekeeper must only access their authorized site.

### Test 2: Attendance Locking
Submit daily attendance. Confirm the timekeeper cannot edit the frozen record.

### Test 3: HR Correction
HR authorizes a correction. Original and updated values must remain in the audit history.

### Test 4: Dynamic Leave Policy
Change paid leave allowance from 4 to 6 days through settings. Confirm the payroll engine applies the new policy to its effective period.

### Test 5: Dynamic Salary Divisor
Change salary divisor from 30 to actual calendar days. Confirm absence deductions follow the selected method.

### Test 6: Dynamic Overtime
Change overtime multiplier from 1.5 to 2. Confirm calculations reflect the new policy.

### Test 7: Dynamic Payroll Frequency
Change labor payroll frequency and verify the system generates periods according to the configured schedule.

### Test 8: Medical Leave
Submit a medical leave notification. Confirm HR receives it and payroll treatment follows the selected policy.

### Test 9: Historical Payroll Protection
Finalize payroll, change an employee's salary, and change company settings. Confirm finalized payroll remains unchanged.

### Test 10: Daily Cost
Enter attendance at multiple sites. Confirm daily workforce cost is calculated and consolidated correctly.

---

# 24. Final Instructions to the AI Developer

Before writing code:

1. Analyze the complete business requirements.
2. Identify the core entities and relationships.
3. Design the database schema.
4. Design the dynamic policy engine.
5. Define payroll calculation formulas.
6. Define role-based permissions.
7. Design the application navigation.
8. Prepare a phased implementation plan.

Do not ask the client to manually decide every business rule before development.

Instead, implement sensible default configurations and expose all variable rules in the software's settings.

Where a rule is not specified, create a reasonable default, make it configurable, and document the default behavior.

Do not silently assume a permanent business policy.

Do not hardcode leave days, salary divisors, overtime multipliers, payroll periods, working hours, or weekly holidays.

Build actual working functionality with real database operations, backend validation, and automated tests.

Use realistic seed data for development and testing, with a clear separation between demo and production data.

**Primary objective: Build a reliable, configurable, multi-site construction workforce and payroll management platform that HR can operate centrally while remote timekeepers can manage daily attendance with minimal effort.**
