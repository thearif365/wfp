# Brief: multi-site workforce, attendance and payroll

First customer: Tameer Construction (Pvt.) Ltd, part of Izhar Group of Companies.
The full original requirements are in [REQUIREMENTS.md](REQUIREMENTS.md). Where the two differ, this brief wins.

## The product

A web system for a construction company with one Head Office and any number of remote sites. Timekeepers mark daily
attendance on a phone. Head Office HR sees every site, handles leave and corrections, and runs payroll for daily-wage
labor and monthly staff. Management sees manpower and cost per site and project.

Every business rule is a setting with a start date. Changing one never alters a finalized payroll.

## Who uses it

| User | Does | Sees |
|---|---|---|
| Platform owner | Independent, above every company. Adds companies, gives support | Everything: all companies and all logs |
| Super Administrator | Users, rights, projects, sites, settings | Whole company |
| HR Manager / Officer | Employees, leave, corrections, payroll, HR rules | All sites, unless limited |
| Timekeeper | Attendance, medical leave notices, correction requests | Assigned sites only |
| Management / Owner | Reads dashboards and reports | Whole company, read only |

These roles are starting templates. Every right can be changed for each user.

### Platform owner is independent

- The platform owner's account, rights, screens and log can be seen, added to or changed only by the platform owner.
- No company user, including the Super Administrator, can see that log or give anyone a platform right.
- The platform owner can see every log: their own and every company's.
- What the platform owner does inside a company is written to the platform log only. Nothing goes unrecorded.
- A record that must name its author, such as a wage change or payroll approval, shows "Platform support", without a
  name or details. This keeps the company's pay history complete.
- The server and the database enforce this, not only the screens.

## Decided

| Subject | Decision |
|---|---|
| Companies | Tameer first. Each company's data is kept apart from day one so others can be added |
| Hosting | Windows server at Head Office, with a secure internet link for the sites |
| Weak internet | Attendance works offline on the phone and sends itself later. Everything else needs internet |
| Languages | English everywhere. Timekeeper screens also in Urdu, right to left |
| Sign-in | Username and password, at least 8 characters, 15-minute lock after 5 wrong tries, optional phone code |
| Accounting | Payroll only, with an Excel summary by site for the accountant. No ledger |
| Licence | None |
| Logos | Tameer and Izhar Group logos taken from the business card, in `assets/branding` |

## Must have

1. Projects, sites, and employees with documents, photo, Excel import and full history.
2. Dated wages, salaries and site assignments, so past dates always use the values of that day.
3. A rules engine, with history, reason and checks against contradictory values.
4. Daily attendance: bulk marking, overtime, draft, submit, lock, correction by HR.
5. Staff leave with balances, and a separate medical leave process.
6. Labor and staff payroll with a line-by-line breakdown, approval, locking, controlled reversal, payslips and registers.
7. Advances, allowances, deductions and adjustments.
8. Daily cost estimates, always labelled as estimates and never added to payroll totals.
9. HR dashboard, management dashboard, and reports with print, PDF and Excel.
10. In-app notifications, built so WhatsApp, SMS and email can be added.
11. Company audit log, separate platform log, and backups with a tested restore.

The ten acceptance tests in section 23 of the requirements become automated tests.

## How rules are chosen

Most specific first: **Employee → Site → Project → Category (labor or staff) → Company**.
A project or site rule can apply to everyone there, or only to labor or only to staff.

- **Day rules** (overtime rate, weekly holiday, working hours) use the rule in force on each attendance date.
- **Period rules** (paid leave allowance, salary divisor, pay frequency) use the rule in force on the first day of the pay period.
  A change made mid-month therefore starts with the next period.

## How pay is worked out

**Labor:** payable days × daily wage + approved overtime + allowances − deductions ± adjustments.
Check: 13 × 1,500 = 19,500; overtime 10 × (1,500 ÷ 8 × 1.5) = 2,812.50; gross **PKR 22,312.50**.

**Staff:** salary + allowances + overtime − absence − advances − other deductions.
Check: 60,000 salary, 6 days of leave, 4 of them paid; 2 × (60,000 ÷ 30) = 4,000 deducted; net **PKR 56,000**.

## Starting values where the requirements are silent

All of these can be changed in Settings. Tameer's HR should confirm them before the first real payroll.

| Question | Starting value |
|---|---|
| Weekly holiday | Sunday. Unpaid for labor, paid for staff |
| Half day | Half a day's pay |
| Attendance after submission | Locks at once; HR approves every correction |
| Offline attendance arriving after HR has closed that day | Becomes a correction request; nothing is overwritten |
| Correction after payroll is finalized | Difference goes to the next payroll as an adjustment |
| Worker moved between sites during a period | Paid once; cost is split by the site worked each day |
| Staff joining or leaving mid-month | Paid for the days employed |
| Overtime | Labor yes, staff no. Needs HR approval |
| Unused paid leave | Expires at month end |
| Medical leave, staff | Paid up to 8 days a year, certificate after 2 days, separate from ordinary leave |
| Medical leave, labor | Recorded separately, unpaid |
| Approving your own work | Allowed for HR. A business rule, set separately for payroll, corrections, leave, medical leave, overtime and transfers: allowed, or must be a different person. The log always shows when both were the same person |
| Wage shown to the timekeeper | No. **See wages** can be switched on for each person under Users |
| Final pay rounding | Nearest rupee |

## Out of scope for now

- Accounting ledger, and bank file transfers.
- Automatic income tax, EOBI and social security calculation. They can be entered as deductions, but the system will
  not work out the rates.
- Fingerprint or face attendance machines, and GPS checks.
- Sign-in for workers and staff to see their own payslips.
- Sending WhatsApp, SMS or email.

## Known risk

With the server at Head Office, a power or internet failure there stops all sites except offline attendance. A UPS, a
backup internet line and a daily backup copy kept outside the office are strongly advised.
