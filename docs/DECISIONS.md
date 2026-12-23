# Questions asked and what they became

Every question the owner was asked while the program was built, the answer, and where it lives now. An answer about **how the business
works** is a rule: every option is built, the answer is only where it starts, and it can be changed at any time on the page named.
An answer about **setup** (how the program is made or supplied) is not a switch.

**Keep this list up to date.** When a question is asked, add it here at once with its answer and its rule key, or "setup".

Where rules are changed:

- **Business rules:** Company profile, Business rules (the Super Administrator).
- **HR and Payroll Rules:** dated rules, for the company or one project, site, category or person.
- **Platform settings:** Platform, Settings, Demo and new companies (the platform owner; for the whole installation).

So far: 35 questions answered, **24 rules** and **11 setup**.

## Brief (19 December 2026)

| Question | Options | Answer | Became |
|---|---|---|---|
| Which companies will use this software? | Tameer, others later · Several companies now · Only one company, ever | Tameer, others later | Setup: every company's data kept apart in the database from day one |
| Where will the system run? | Head Office Windows server · Rented Windows server · Linux cloud server | Head Office Windows server | Setup: the Windows server kit (a desktop version came later, see Phase 10) |
| What happens when a site has weak or no internet? | Attendance works offline · Keep unsent typing only · Always online | Attendance works offline | Rule `offlineMode`, Business rules, Attendance without internet |
| Which languages should the screens be in? | English, Urdu for timekeepers · English only, ready for Urdu · Full English and Urdu | English, Urdu for timekeepers | Rule `urduScreens`, Business rules, Language. "Full English and Urdu" is not offered as a switch (decided below) |
| How should timekeepers and office users sign in? | User ID + password · PIN for timekeepers · Exactly 6 characters | User ID + password | Rule `keeperSignIn`, Business rules, Sign-in. Password length is the setting `passwordMinLength` (8 or more); "exactly 6" is not offered (decided below) |
| Keep accounting books, or stop at payroll? | Payroll only, with export · Full accounting books | Payroll only, with export | Setup: no ledger; payroll exports to Excel |
| How is the software supplied? | No licence lock · Trial, then licence code | No licence lock | Setup |
| Should Tameer see the platform owner's account? | Yes, shown openly · No platform account | Yes, shown openly | Setup: the platform owner is separate, and shows as "Platform support" in company records |

## Phase 4: notifications (20 December 2026)

| Question | Options | Answer | Became |
|---|---|---|---|
| Which submitted sheets should HR hear about? | Only ones needing HR · Every submitted sheet · None | Only ones needing HR | Rule `notifySubmitted`, Business rules, Notifications |
| Who hears about an overdue sheet? | Timekeeper and HR · Only the timekeeper · Only HR | Timekeeper and HR | Rule `notifyOverdue`, Business rules, Notifications (also "nobody") |
| May each person switch off kinds of notifications? | Yes, on their profile · No | Yes, on their profile | Rule `notifyOptOut`, Business rules, Notifications |

## Phase 5: attendance without internet (22 December 2026)

| Question | Options | Answer | Became |
|---|---|---|---|
| Phone marks arrive after HR changed the same person that day: what happens? | Correction request · Latest wins · HR's change wins | Correction request | Rule `offlineClash`, Business rules, Attendance without internet |
| Which days does the phone keep ready? | Days still open · Today only · Last 7 days | Days still open | Rule `offlineDays`, Business rules, Attendance without internet |
| Sign-in ends while offline: may they keep entering? | Yes, send at next sign-in · No, sign in first | Yes, send at next sign-in | Rule `offlineSignIn`, Business rules, Attendance without internet |

## Phase 6: leave and medical leave (22 December 2026)

| Question | Options | Answer | Became |
|---|---|---|---|
| Do holidays inside a leave count as leave days? | Not counted · Counted when leave on both sides · Always counted | Not counted | Rule `leave.holidays`, HR and Payroll Rules, Leave |
| Leave approved for days already marked or locked: what happens? | Leave replaces the mark · Approver corrects first | Leave replaces the mark | Rule `leave.overMarks`, HR and Payroll Rules, Leave |
| May the timekeeper change an approved leave mark? | No, it is fixed · Yes | No, it is fixed | Rule `leave.fixed`, HR and Payroll Rules, Leave |
| Medical leave "days a year": which year? | Calendar year · Financial year · From the joining date | Calendar year | Rule `medical.year`, HR and Payroll Rules, Medical leave |

## Phase 7: labor payroll (22 December 2026)

| Question | Options | Answer | Became |
|---|---|---|---|
| Some sheets in the pay period are still drafts: what does payroll do? | Wait for submission · Count drafts as entered · Leave draft days out | Wait for submission | Rule `payroll.drafts`, HR and Payroll Rules, Payroll |
| Which language is the wage slip in? | English and Urdu together · Pick when printing · English only | English and Urdu together | Rule `wageSlipLanguage`, Business rules, Payroll |
| How is paying the workers recorded? | Per worker, with "All paid" · The whole run at once | Per worker, with "All paid" | Rule `payMarking`, Business rules, Payroll |

## Phase 8: staff payroll (22 December 2026)

| Question | Options | Answer | Became |
|---|---|---|---|
| A working day has nothing entered for a staff member: what does payroll do? | Hold the payroll · Count as present | Hold the payroll | Rule `staff.noSheet`, HR and Payroll Rules, Staff pay |
| Absent before and after a holiday: is the holiday deducted too? | No, holiday stays paid · Yes, deduct it too | No, holiday stays paid | Rule `staff.betweenAbsences`, HR and Payroll Rules, Staff pay |
| Which language is the staff payslip in? | English only · English and Urdu | **English and Urdu** (not the suggested one) | Rule `payslipLanguage`, Business rules, Payroll (also "pick when printing") |

## Phase 9: dashboards and daily cost (22 December 2026)

| Question | Options | Answer | Became |
|---|---|---|---|
| Which days does the daily cost count? | What payroll would pay · Only people present | What payroll would pay | Rule `cost.days`, HR and Payroll Rules, Daily cost |
| Does overtime waiting for approval count in the daily cost? | Approved only · Waiting counts too | Approved only | Rule `cost.overtime`, HR and Payroll Rules, Daily cost |
| Where should the dashboards be? | On Home, by role · A separate Dashboard page | On Home, by role | Rule `dashboardPlace`, Business rules, Home |

## Phase 10: hardening and go-live (23 December 2026)

| Question | Options | Answer | Became |
|---|---|---|---|
| Side-by-side run: how are differences found? | Compare from Excel · By hand | Compare from Excel | Setup: the "Compare with the old sheet" page, used before go-live |
| Add the missing filters to the older registers? | Yes, add them · No, leave them | Yes, add them | Setup: built |
| What should the desktop version do? | Both ways · Window onto the server only · This computer keeps the data only | Both ways | Setup: one installer; the first start offers both |
| Desktop keeping its own data: what happens on the first start? | Platform owner, then company · Company only | Platform owner, then company | Setup |
| How is a demo company told apart from the live one? | Mark and fence · Strip only · Nothing more | Mark and fence | Rule `demoMark`, Platform settings |
| How does a new live company start? | Empty plus checklist · Copy setup from a company · Empty only | Empty plus checklist | Rule `newCompanyStart`, Platform settings; each new company can still be given another way on Add company. The list can be hidden per company with `showGettingReady` |

Not answered: "How should Tameer's live company be made on the new server?" and "May the demo company be on the live server?".
The owner set them aside and asked for the desktop version first; the two demo and new-company questions above took their place.

## Answers as business rules (23 December 2026)

| Question | Options | Answer | Became |
|---|---|---|---|
| Which big options should be built too? | Copy setup to new company · Separate Dashboard page · PIN sign-in for timekeepers | All three | Setup: all three built, as options of `newCompanyStart`, `dashboardPlace` and `keeperSignIn` |
| Two options not offered as a switch (full Urdu on every screen, exactly 6-character passwords)? | Leave both out · Add a longest-password setting | Leave both out | Setup: neither is a choice. Full Urdu would mean every office screen, report and future page in two languages; passwords keep "shortest password" (8 or more) |
