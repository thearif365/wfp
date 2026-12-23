# Phase plan

Built from [BRIEF.md](BRIEF.md). "Test 1" to "Test 10" are the acceptance tests in section 23 of
[REQUIREMENTS.md](REQUIREMENTS.md).

Each phase is built in small slices. A phase is finished when its tests pass, the manual and demo company are
updated, and the owner has tried it and said "commit".

| # | Phase | Usable result | Acceptance tests |
|---|---|---|---|
| 1 (done) | Foundation, projects and sites | Sign in, companies, users, sites; each user sees only their own | |
| 2 (done) | Employees | Full employee records with dated pay | |
| 3 (done) | Rules engine | HR sets every policy on screen | |
| 4 (done) | Attendance | Sites submit, HR corrects | 1, 2, 3 |
| 5 (done) | Offline and Urdu | Attendance without internet, timekeeper screens in Urdu | |
| 6 (done) | Leave and medical leave | Requests, balances, approvals | |
| 7 (done) | Labor payroll | First complete payroll | 6, 7, 9 |
| 8 (done) | Staff payroll | Monthly salaries and payslips | 4, 5, 8 |
| 9 (done) | Dashboards, daily cost and reports | Head Office sees the day; every report | 10 |
| 10 (built) | Hardening and go-live | Checked, installed and in use at Head Office | All, run together |

## 1. Foundation, projects and sites

- Design first, in `docs/ARCHITECTURE.md`: tables and how they connect, rules engine, pay formulas, rights, menu.
- Project set up from the starter files, with current versions of the main libraries.
- Company data separation enforced in the database, and tested.
- Sign-in, lockout, optional phone code, users, role templates, individual rights.
- Platform owner kept independent: own screens, rights and log, closed to every company user. Tested from the start.
- Company profile and branding with the Tameer and Izhar logos, editable lists, document numbers, company audit log,
  company backup and restore.
- Projects with many sites, Head Office as its own location, departments.
- Project manager, supervisor and timekeepers for each site; switch sites on and off.
- Users limited to their sites, enforced by the server and not only hidden on screen.
- Print, PDF and Excel buttons on lists, used by every later list.

## 2. Employees

- Labor and staff profiles, photo, documents, bank details, automatic employee numbers.
- CNIC checked for format and duplicates.
- Wage and salary revisions with start dates. Wages are hidden from anyone without the right to see them.
- Site assignments and transfers with start date, reason and approval.
- Excel import with a check screen before anything is saved.
- Search, filters, and a history tab on each profile.

## 3. Rules engine

- One engine that answers "what is the rule for this person, on this date?", in the order set in the brief.
- Settings pages for attendance, labor pay, staff pay, leave, medical leave, overtime and general payroll.
- Start date, optional end date, reason, optional approval, old and new value for every change.
- Attendance statuses, weekly holidays, and a public holiday calendar.
- Contradictory values refused with a plain explanation.
- A "which rule applies?" screen: pick an employee and date, see each rule and where it came from.
- The business rule for approving your own work, set separately for each kind of approval.

## 4. Attendance

- Daily register for labor, and a separate one for staff. Phone first.
- Mark all present or absent, hours, overtime, remarks, draft, submit.
- Locking, correction requests, HR approval, full before-and-after history.
- Overtime approval. Late and missing submissions.
- The right people for the date, following transfers. One entry per person per day.
- In-app notifications start here, built so other channels can be added.

## 5. Offline attendance and Urdu

- The app installs on a phone and opens without internet, with the site's employee list ready.
- Entries wait on the phone, send themselves once, and show clearly what has and has not been sent.
- Clashes with HR changes become correction requests.
- Employee details kept on the phone are limited to what the register needs, and removed at sign-out once everything is sent.
- Timekeeper screens in Urdu, right to left, with a language switch. Wording checked by an Urdu reader at Tameer.

## 6. Leave and medical leave

- Leave types, requests, approval, balances, carry-forward or expiry.
- Medical leave: timekeeper notifies, HR reviews and decides, with documents and comments.
- Approved leave updates attendance according to the rules.
- Leave and medical registers for each employee.

## 7. Labor payroll

- Pay periods made from the chosen schedule: twice monthly, weekly or other.
- Calculation with a line-by-line breakdown for each worker.
- Advances and their recovery, allowances, deductions, adjustments.
- Steps: draft, calculated, under review, pending approval, approved, finalized, paid, reversed.
- Finalized payroll keeps its own copy of attendance, wages and rules. Nobody can be paid twice for the same days.
- Later corrections become adjustments in the next payroll.
- Wage register, wage slips, payment register.

## 8. Staff payroll

- Monthly salary with leave, medical leave, absence, overtime, part months and chosen divisor.
- The same approval, locking, reversal, advances and payslips as labor.
- Excel summary by site and project for the accountant.

## 9. Dashboards, daily cost and reports

- Daily cost by site and project from attendance, labelled as an estimate.
- Payroll totals from finalized payroll only, never added to estimates.
- HR dashboard with the site table; click a site to see its day.
- Read-only management dashboard with site and project comparison.
- All attendance, payroll and management reports in section 15.
- The same filters on every report: dates, project, site, category, employee.
- Print layouts with the company's name and logo.

## 10. Hardening and go-live

- Numbered list of gaps, closed one at a time.
- Security check of every page and right, uploads, and site separation.
- Speed with realistic volume: 12 sites, 2,000 employees and a year of attendance.
- Full backup and restore rehearsal.
- All ten acceptance tests run from start to finish in a real browser, at phone and computer size.
- Windows server kit: set up, update, uninstall, secure internet link, daily backup with a copy kept elsewhere.
- Empty live company, separate from the demo company.
- Finished manual, and short guides for timekeepers (English and Urdu) and HR.
- Trial at one or two sites, then the rest.
- One labor period and one staff month run beside Tameer's present method. Every difference is explained before the
  new system is used to pay people.

Built: gaps 1 to 10 (project filter, comparison with the old sheet, security check, speed test, backup and restore rehearsal,
acceptance tests in a browser, server kit, desktop version, live company apart from the demo, manual and guides). Version 1.0.0.
The trial at one or two sites and the run beside the present method are Tameer's part: parts 5 and 6 of the go-live checklist (Help).

## Needed from Tameer

| Before phase | Needed |
|---|---|
| 2 | Employee list in Excel, job titles, departments, sites |
| 3 | HR's confirmation of the starting values in the brief |
| 7 | A recent wage register and slip, to match the layout and check the figures |
| 8 | A recent salary sheet and payslip |
| 10 | The server, internet line, web address, UPS and a place for outside backups |

Real employee and pay records stay out of the code repository. Tests and the demo company use made-up people.
