# Architecture

How the system is built and why. For developers; the owner's decisions are in [BRIEF.md](BRIEF.md) and the order of work in
[PHASES.md](PHASES.md). Tables and rules marked P9 are the design for that phase and do not exist yet. A phase may refine
its part, and then updates this file.

1. [Overview](#1-overview) · 2. [Isolation](#2-who-can-see-what) · 3. [Tables](#3-tables) · 4. [Rules engine](#4-rules-engine) ·
5. [Rule catalogue](#5-rule-catalogue) · 6. [Attendance and leave](#6-attendance-and-leave) · 7. [Pay formulas](#7-pay-formulas) ·
8. [Payroll runs](#8-payroll-runs) · 9. [Rights](#9-rights) · 10. [Menu](#10-menu) · 11. [Decisions](#11-decisions-and-reasons)

## 1. Overview

```mermaid
flowchart LR
  phone["Timekeeper's phone<br/>(keeps the open days and waiting marks)"] -->|HTTPS| api
  pc["Head Office browser"] -->|HTTPS| api
  subgraph server["Windows server at Head Office"]
    api["API: Express, zod"] -->|"wfp_app role: row-level security applies"| db[("PostgreSQL")]
    api --> files["File folder: photos, documents"]
    jobs["Daily backup (inside the API)"] --> db
    tools["Migrations and seed"] -->|wfp_migrator role| db
  end
```

- One web app for all roles. The API also serves the built web app, so there is one address and one certificate.
- `packages/shared` holds the registries (modules, rights, settings, lists, rules) and pure calculations used by both sides.
- Pay, leave and rule selection are **pure functions**: facts and rules in, lines out, no database. They are tested without one.
- Photos and documents live in a folder outside the web root. The API checks rights before sending one. Backups
  copy this folder too (section 3, Employees).

## 2. Who can see what

Three walls, from the outside in:

| Wall | Enforced by | Test |
|---|---|---|
| Company | Row-level security on every table with `tenant_id` (`001_rls.sql`), forced, on a role that cannot bypass it | `security.audit`, `rls` |
| Platform owner | `audit_logs.by_platform` rows hidden from companies by RLS; platform routes need the role; users of other companies and platform accounts are invisible | `rls`, `routes-security` |
| Site | The API, through `sitesWith()` and `assertCan(..., siteId)` on every route that touches a site's data | One test per module, plus `site-limits.test.ts`, which walks every route and fails if a new one is not listed |

- `withContext` sets the user, company and platform flag for one transaction, so they cannot leak to the next request.
- **Hidden means not sent.** Without `wages.view` the API leaves pay out of the answer; the screen does not hide it.
- **Platform support as author.** Records store `created_by` / `approved_by`. A company cannot read the platform owner's user row,
  so the name comes back empty and is shown as "Platform support". The detailed log row is visible to the platform owner only.
- Site separation is in the API, not in RLS, because one request often spans sites (transfers, consolidated payroll). Company
  separation, where a mistake would be worst, stays in the database.
- A project filter on a list (registers, attendance history, payroll history) only narrows the sites the reader already sees (`inProject`):
  a project with none of their sites gives an empty list, never another site's rows. The probes in `site-limits.test.ts` build their addresses
  only when they run, so a hidden site or project is really asked for.

### Security check (Phase 10)

What is checked, and where. Each line is a test that fails when a later change breaks it.

| Area | What holds | Test |
|---|---|---|
| Company | RLS forced on every table; the API role cannot bypass it; one company cannot read or write another | `security.audit`, `rls` |
| Signing in | Every route but sign-in and what the sign-in page shows says 401 without a token; tokens are HS256 only, and end with sign-out and a new password | `routes-security`, `auth` |
| Password | At least 8 characters; 5 wrong in a row lock the account for 15 minutes (company settings, never under 8); 20 tries a minute per address | `auth` |
| Platform owner | A Super Administrator cannot use any platform route; the platform owner's log is hidden from companies | `routes-security`, `rls` |
| Site | Every route is listed with a request aimed at a hidden site; nothing changes and nothing of it shows | `site-limits` |
| Level | Looking is not changing: every change aimed at a site one may only see is refused. Adding is not changing: put and delete at a site where one may only add are refused | `site-limits` |
| Project | Adding a site to a project, or moving one into it, needs the right to add at every site of it | `projects` |
| Files | Type read from the content, size limits, sign-in checked before the file is read; sent with `no-store` and a sandbox so nothing in a file runs | `documents`, `medical` |
| Exports | CSV cells starting with = + - @ get an apostrophe; Excel text cells are text, never formulas | `csv` and `xlsx` (web) |
| Logs | The Authorization header and cookies are blanked in the log | setting in `utils/logger.ts` |
| Headers | Helmet with a content security policy; https and HSTS when reached through Caddy or the tunnel | `web-serve` |

Found and closed in this check: someone who could only *see* a project (through one of its sites) could add a site to it. Not checked here:
known weaknesses in the libraries used (`pnpm audit` sends the list of libraries to the npm registry, so it is left for the owner to run).

### Speed check (Phase 10)

`pnpm --filter @wfp/backend perf` (`tests-perf/perf.ts`) fills the test database with a company of 12 sites in 4 projects,
2,000 people (1,700 labor, 300 staff) and a year of attendance (626,000 marks; every 20th person changes site half-way). It then
times the heavy screens and payrolls through the API, as the browser asks for them. A read is asked twice: the first answer also
pays for warming up. Each step has a budget, and the run fails when a step is over it. `--keep` leaves the company there to look
at. `SLOW_QUERY_MS=200` (on the API or the speed test) writes every database query slower than that to the log.

Results on the development PC (first answer, then the second):

| Step | Budget | Time |
|---|---:|---:|
| Timekeeper home; daily register of one site (170 people); saving it | 0.5–2 s | 0.03–0.15 s |
| HR dashboard, 12 sites | 2 s | 2.2 s, then 1.7 s |
| Lists, search, history, pending sheets, leave balances | 1–3 s | under 0.35 s |
| Leave register, a whole year | 4 s | 2.6 s |
| Labor payroll of one site / the whole company (1,700) / staff (300) | 5 / 30 / 15 s | 1.1 / 7.0 / 2.4 s |
| Open the company payroll; calculate it again | 2 / 30 s | 1.9 / 7.6 s |
| Daily cost of a month; site comparison of 12 months | 4 / 6 s | 2.7 / 2.2 s |
| Absent employees and overtime register, a year (20,000 rows each) | 5 s | 2.7–2.8 s |

What the first run found, and what changed:

| Found | Change |
|---|---|
| Reading 60,000 attendance marks with their status, sheet and medical leave through Prisma took 5 s | One SQL read with the joins in the database (`entriesOf`, `payroll/follow-up.ts`), still inside `withContext` |
| Writing a company payroll (1,700 people, 25,500 days) with `createMany` took 6.5 s for the people and ran out of time on the days | `insertRows` (`db/bulk.ts`): the rows go as one JSON parameter, `jsonb_populate_recordset` makes them rows |
| Calculating it again a minute later took 39 s: the planner still thought the payroll tables were empty, so each of the 1,700 cascaded deletes read the whole day table | A payroll of 300 or more people measures its tables again (`ANALYZE`), allowed by `database/policies/005_maintain.sql` (PostgreSQL 17 and later) |
| The dashboard worked out the cost of the day and of the month separately | The day is taken out of the month |
| The pending sheets counted the marks of every sheet of the company, all years, to show a week | The marks are counted for the sheets shown only |
| Overtime waiting for approval was found by reading every mark | An index on the overtime status |
| Opening a payroll read every person's copy of their days, which the page does not show | Left out (`omit: { input: true }`) |
| A whole-company payroll could pass the 15 s a request may take | Making and calculating payroll may take 60 s (`LONG`, `utils/http.ts`) |
| Smaller: the leave balance read for everybody, rules searched by key for every person and day | The balance only for people with paid leave in those months; rules grouped by key; `dayKind` given only its rules (`DAY_KIND_KEYS`) |

### Backup and restore rehearsal (Phase 10)

`pnpm --filter @wfp/backend rehearse` (`tests-ops/rehearse.ts`) does the README's "Restore the whole database" for real, on two
scratch databases it makes and removes (names ending in `_test`) and folders in the temp folder. `--big` adds the speed test's
company; `--keep` leaves everything to look at.

1. **The old server:** a new database, migrations, policies, the demo company; then the daily backup run as the scheduler makes it
   (a file per company, then `pg_dump` of the whole database).
2. **The new computer:** an empty database with the rights `pnpm db:setup` gives, and only the backups folder, as if brought from
   the copy kept elsewhere. Then the README's steps 2 to 4 as written: `pg_restore`, the files folders, `db:deploy`, `db:policies`.
3. **Compared:** every table, row by row (an md5 of each row), and every stored file by its SHA-256. The only rows not in the copy
   are the two the backup run writes after it (when it ran, and its log line).
4. **Used:** the program on the copy: sign-in, nine main screens, every document and certificate sent byte for byte; the API role
   still sees no company without signing in and cannot change the audit log.
5. **One company:** its owner makes a backup on the Backups page; sites and people are renamed, attendance changed, notifications
   deleted and a document file lost; the owner puts the backup back. Every company table is as it was, except what the design
   says: the audit log is only added to, notifications are emptied, users are merged (everybody signs in again) and the company
   keeps its status and modules. The same people keep the same roles, and the lost file comes back.

Results on the development PC:

| | Demo company | With the speed test's company |
|---|---:|---:|
| Rows in the database | 1,948 | 641,630 |
| Daily backup run (every company and the database copy) | 2 s | 22 s |
| Database copy | 386 KB | 31 MB |
| Put back on the new computer (`pg_restore`, then `db:deploy` and policies) | 3 s | 19 s |
| A company backup from the Backups page | 1.6 s | 29 s (639,681 rows) |
| Putting it back (a safety copy first) | 2 s | 112 s |

Found and fixed by the rehearsal: the demo company could not be made in a new database. Someone with no paid leave before, asking
for leave across the end of a month, got an error, because their leave balance started at the last month of the leave
(`monthsOf` now starts no later than its first month; test in `leave.test.ts`).

### Acceptance tests in a browser (Phase 10)

`tests-e2e/acceptance.e2e.ts` runs the ten acceptance tests of REQUIREMENTS section 23 from start to finish in Edge or Chrome, twice:
on a computer (1280 wide) and on a phone (390 wide), each time with its own made-up companies. Whatever a person does goes through the
screens; the database only holds what was there before (the company, its people, earlier months of attendance). The same tests through
the API alone are `tests/acceptance-*.test.ts`.

| Test | Done on the screens |
|---|---|
| 1 | The Super Administrator adds a project, twelve users and twelve sites, each with its timekeeper, and gives the rights from the site. Each timekeeper sees one site and its person, also when another site's address is typed, and submits the day; Attendance History shows them that sheet only. HR sees all twelve. |
| 2, 3 | A submitted day is locked: no marks to press, only Correct. The timekeeper asks for a half day, HR approves it on Corrections, and the audit log shows A before and HD after. |
| 4, 5, 8 | Rules changed on the Rules page; leave asked for on Leave; medical leave reported by the timekeeper and approved by HR (told on Notifications); staff payroll made, opened line by line and finalized. A company-wide divisor from a paid month is refused with the payroll's number, then made for one site. |
| 6, 9, 7 | The overtime multiplier from 1.5 to 2 part-way: 281.25 and 375 an hour. Finalized, then a wage change and two rule changes, each first refused for a paid day: the payroll's page reads exactly as before. The new schedule refused in the middle of a period; the new-payroll window shows the weekly periods. |
| 10 | Three timekeepers enter and submit today; Daily Cost shows each site by labor and staff, each project, and 8,500.00; HR approves the overtime on Overtime Approval; 9,062.50 on Daily Cost and on the dashboard. |

Found by running them on a phone: the message after Save sat at the bottom of the screen for six seconds, over the Save and Cancel of
the next form. On a phone it now shows at the top and taps go through it (`styles.css`, `.toasts`).

### Windows server kit (Phase 10)

`apps/server` makes a zip that turns one Windows computer at the head office into the server (`pnpm server:release`).
It carries everything: Node.js, PostgreSQL (program files only), the built API and web app, the database updates and policies.
Nothing is installed by hand and Docker is not used. The playbook's server kit, adapted.

| Part | What it does |
|---|---|
| `setup.cmd` / `setup.ps1` | Asks the platform owner's User ID and password (8 or more, the program's own rule), how people reach it (office network, Cloudflare Tunnel, or own domain with Caddy) and a second backup folder. Then: settings, database cluster on 127.0.0.1, services, firewall. Safe to run again |
| `update.cmd` | A whole-database backup (also to the second folder), the old program kept as `app.previous`, new files, database updates and starting data, a check that it answers |
| `uninstall.cmd` | Removes the services and firewall rules; data, backups and settings stay |
| `app\manage.js` | The part without admin rights (`src/manage.ts`, bundled): `init`, `db-setup`, `db-update`, `backup`, `wait`, `info`. One JSON line back, never a password |

Each script has `-DryRun`, which shows the steps and changes nothing. Decisions:

- **Services:** `WFPDB` (PostgreSQL as Network Service, from `pg_ctl register`), `WFPAPI` and `WFPCaddy` (WinSW, restart on failure),
  `Cloudflared`. The API reads `config\server.env` through `WFP_ENV_FILE`; `config` is open only to administrators and Windows.
- **Two passwords files:** `server.env` (what the API needs: the `wfp_app` and `wfp_migrator` addresses, `JWT_SECRET`, folders) and
  `database.env` (the PostgreSQL superuser too, used only by setup and update). All are random, made at setup, never shown.
- **Ports:** program 4320; database 54332 on 127.0.0.1 only, so an existing PostgreSQL on the server is left alone.
- **Folders:** photos and documents in `data\files` (`FILES_DIR`), backups in `backups`, both kept by updates, which replace only
  `app`, `runtime` and `tools`. PostgreSQL's program files are replaced only within the same major version.
- **Starting data:** the seed with `SEED_DEMO=false`, so the live server has no demo company. On updates `SEED_PLATFORM_OWNER=false`:
  there is no password to give, and the owner stays as they are.
- **No product name in code:** the services and messages use `product` from the kit's `version.json` (set in `scripts/release.mjs`); the
  program shows the platform branding.
- **The release checks itself:** it stops if a `.env` file, a key or the owner's own files would go in, and if a needed part is missing.

### Restore in the background, and the outside copy (Phase 10)

A large company's restore took 112 s in the rehearsal, longer than Cloudflare Tunnel waits for one answer (about 100 s). So a restore
now answers 202 at once after checking the file (another company's file or a broken one is refused there and then), and goes on in the
API (`modules/backups/restore-jobs.ts`). `GET /backups/restore-status` (and the platform owner's per company) says running, done with
the result, or failed with the reason; the Backups page asks every two seconds and shows **Restoring…**. One restore per company at a
time (409). The state is kept in the API's memory: if the API stops part-way, the restore's single transaction rolls back and the
company is as it was. `?wait=true` keeps the old answer at the end, for scripts and tests.

The daily backups had one weakness: they lived on the server's own disk. `BACKUP_COPY_DIR` (chosen at setup, in the server settings,
not on a web page, so nobody can make the server write to a path from a browser) gets a copy after each daily run
(`modules/backups/outside-copy.ts`): our own files only, new and changed ones, to the same places. Nothing there is deleted except
daily copies older than the days kept, so a wrong or empty backups folder can never empty the copy. Platform → Backups shows the
folder and, after each run, how many files went or why it failed.

### Desktop version (Phase 10)

`apps/desktop` is an Electron app for Windows, one installer with two ways to work, chosen on the first start (and changed later
in **File → Desktop settings**):

- **On the head-office server:** the app opens the server's address. Nothing is kept on the computer.
- **On this computer:** the app runs its own PostgreSQL (`pg_ctl`, started and stopped with the app, 127.0.0.1 port 54333) and the
  same API as a server (`apps/backend/dist/server.js`, run with Electron's own Node.js, port 4330), which also serves the screens.
  Other computers on the network open it in a browser. Closing the window keeps it running in the tray.

Decisions:

- **Same code as the server kit.** Creating the cluster, the two roles, the updates (recorded in `_prisma_migrations`) and the
  policies are `apps/server/src/database.ts`, so a desktop's data has the same shape as a server's and moves to one by backup.
- **First start as on a server:** the platform owner (made by the seed, `SEED_DEMO=false`), then the company and its Super
  Administrator, made through `POST /platform/companies` signed in as that platform owner, every module on. The company starts
  empty. The form's passwords stay in memory only. A `setup-pending` file in the data folder marks a first start that has not
  finished, so the setup screen asks again instead of opening half-made data.
- **Secrets:** random database passwords and sign-in key, kept in `desktop.json` (encrypted with Windows when available) and in
  `keys.json` in the data folder, so a reinstall or another Windows user can open data that is already there.
- **Updates:** after an app update the database updates, policies and starting data run once on the next start
  (`appliedVersion`), with `SEED_PLATFORM_OWNER=false`.
- **Backups:** the API's daily backups go to the chosen folder, and a copy to an optional second folder (`BACKUP_COPY_DIR`).
- **Packing:** `scripts/package.mjs` stages the API like the server kit and takes PostgreSQL's program files from this PC, adds the
  Visual C++ runtime, draws the installer pictures from the branding, makes the NSIS installer and then checks the packed app for
  private files and needed parts. The product name comes from the Branding default, never from code.

### Live company apart from the demo (Phase 10)

`companies.is_demo` marks a company of made-up people (the seed's Demo Construction; the platform owner switches it, never the
company itself, and a restore keeps it as it was). It reaches the screens in `/auth/me`: a strip above every page and a note on
printed pages. A demo's payroll cannot be marked paid (409 on the route; the seed makes the demo's paid examples through the
service directly), so a demo slip can never pass for real pay. A live company is made the usual way (Platform → Companies, the
server kit, or the desktop's first start) and starts empty. **Getting ready** (`GET /getting-ready`, Super Administrator) lists
what it still needs before go-live; every line is worked out from the company's records (`getting-ready.service.ts`, wording in
`packages/shared/src/getting-ready.ts`), none is ticked by hand, so it cannot say done when it is not. The company setting
`showGettingReady` hides it; a demo company never shows it.

Two installation settings (scope `system`, platform owner) turn the answers of that slice into choices. `demoMark`: fence (the
default; `inDemo` refuses paid marks), strip (strip and printout note only) or none (`demoShown` in the web hides both).
`newCompanyStart` is what Add company picks first (`start` on `POST /platform/companies`): checklist, empty (saves
`showGettingReady = false`) or copy (`copyFrom`). The copy (`services/copy-setup.ts`) reads the source in its own context and
writes in the new one, so row-level security keeps the two apart; then `provisionCompany` adds only what the source lacked. Rules
are inserted directly rather than through `changeRules`: the company is new, nothing has used them, and there is nobody to approve yet.

### Manual and guides on Help (Phase 10)

The user manual and three short guides are Markdown files in `docs/`, built into the web app (`?raw` imports) and shown on Help by
the same small reader (`lib/markdown.tsx`, React elements only, no HTML strings). Keeping them as files means one text for the
repository, the screen and the printout, and a guide changes in the same commit as its screens.

- **Who sees which** (`guidesFor` in `HelpPage.tsx`): everyone has the manual and the timekeeper guide; the HR guide is for the office
  (more than a plain user, or approves attendance, or sees payroll); the go-live checklist for the Super Administrator and the platform owner.
  A timekeeper (enters attendance, does not approve it) opens Help on their own guide. `?guide=` opens one; a guide someone may not see opens the manual.
- **Urdu**: the timekeeper guide is a second file (`guide-timekeeper-ur.md`), not machine-made, using the words of the screens. It opens in the
  language picked on the device and is shown right to left. Heading ids keep Urdu letters, so its contents list works.
- **Checklist**: `- [ ]` lines become boxes to tick on screen or on paper. Nothing is saved: progress that the program can see itself is
  **Getting ready** on Home, which links to the checklist.

### Phone code at sign-in

- Standard authenticator-app codes (RFC 6238), made with Node's own crypto (`services/phone-code.ts`). No SMS: no cost, no outside service, works offline.
- The secret is encrypted with a key made from `JWT_SECRET` and tied to the user, so a copied database alone cannot make codes.
  Recovery codes are kept only as hashes. Neither goes into the log, an API answer or a backup.
- Every code works once. Wrong codes count with wrong passwords towards the lock, one at a time per user (row lock).
- Sign-in is one request. With the code missing the API answers `{ phoneCode: true }` and no token, so nothing half signed in exists.
- Company setting `phoneCode`: each person decides, Super Administrators, or everyone. `requireAuth` then refuses every address except
  `/auth/…` until the person has set it up. The platform owner decides for their own account.
- Lost phone: recovery code, then the Super Administrator (Users), then the platform owner (administrator password reset),
  then `pnpm phone-code:off` on the server for the platform owner.

## 3. Tables

Every company table has `tenant_id`, an index that starts with it, and RLS. References between company tables include
`tenant_id` in the foreign key from P2 on, so a row cannot point at another company's record. Money is `Decimal(19,4)`.

### Companies, projects and sites

```mermaid
erDiagram
  companies ||--o{ projects : has
  companies ||--o{ sites : has
  projects |o--o{ sites : contains
  sites ||--o{ site_people : "manager, supervisor, timekeeper"
  users |o--o{ site_people : "may be"
  users ||--o{ user_sites : "rights per site"
  sites ||--o{ user_sites : ""
  companies ||--o{ users : has
  companies ||--o{ list_items : has
  companies ||--o{ company_settings : has
  companies ||--o{ doc_series : has
  companies ||--o{ audit_logs : has
```

| Table | Main fields | Notes |
|---|---|---|
| `projects` (new) | code, name, status (list), start and end date, description | Code unique in the company |
| `sites` (extended) | kind (`head_office` or `site`), project, location, dates, description, active | A site needs a project; Head Office has none. One Head Office per company |
| `site_people` (new) | site, role, user or typed name, phone, from and to date | Managers and supervisors may have no sign-in. A timekeeper must be a user |
| `users` (extended) | `new_sites`; phone code secret (encrypted), recovery codes (hashed) | Rights in sites added later; optional second step at sign-in |

Naming a timekeeper does not silently give rights: the screen shows what is missing and offers to add it.

- The database checks that a company has one Head Office, that every site has a project and that the Head Office has none.
- A new site is given to users marked "also in new sites" and to whoever adds it. They get only the rights they hold in **every**
  one of their sites, so nobody gains a right.
- Changing a project needs the right in all its sites. A site you cannot see answers "not found", not "not allowed".
- The projects module is part of every company and cannot be switched off.

### Employees

```mermaid
erDiagram
  employees ||--o{ employee_pay : "dated pay"
  employees ||--o{ assignments : "dated site"
  employees ||--o{ transfers : "request and approval"
  sites ||--o{ assignments : ""
  employees ||--o{ employee_files : "photo and documents"
```

| Table | Main fields | Notes |
|---|---|---|
| `employees` | number, category (`labor` or `staff`), name, father's name, CNIC, phone, address, designation, department, joining and leaving date, payment method and bank details | Number unique in the company. CNIC unique among people now working |
| `employee_pay` | from date, amount, reason, set by | Daily wage for labor, monthly salary for staff. Separate table so `wages.view` guards it in one place |
| `assignments` | site, from date, to date | No two may overlap for one person (database constraint) |
| `employee_files` | kind (`photo` or `document`), document type, file name, type, size, checksum, valid until, note, added by | One photo per person. The content is on disk, see below |
| `transfers` | number, from and to site, first day, reason, status (`pending`, `approved`, `refused`, `cancelled`), who asked and who decided (name and id), note | Approval closes one assignment and opens the next. One waiting request per person (database index) |

A person who changes between labor and staff leaves one record and starts another; the same CNIC shows it is one person. The pay basis differs, and
one history with two meanings would be easy to misread.

- **Whose record is it?** The site of the latest assignment begun by today (else the first one to come). Rights are checked there, also
  when that site is switched off. Earlier sites a user may not see are shown to them as "Another site".
- **Status is worked out** from the dates (working, starts later, left) and never stored, so it cannot go stale.
- **Pay and bank details** leave the server only for users with `wages.view` at that site. A new amount is a new dated row with a
  reason; a date before today needs `entry.backdate`, except for the first one. A mistaken row can be removed, and the log keeps it.
- **Leaving** ends the assignment. **Coming back** opens a new one, so the gap is never counted as work.
- **Numbers** come from `number_sequences`, one series each for labor and staff, with the prefix and digits from settings. A number
  typed by hand is stepped over.
- A site with people in it, now or later, cannot be switched off.
- **Transfers.** Asking needs `employees.change` at the present site and `employees.edit` at the new one; approving needs `transfer.approve` at
  both. Two rules: `transfer.approval` (always, only to another project, never) and `own.transfer` (allowed, or someone else), each for labor
  and staff apart. The log
  carries `ownRequest` when both were the same person. Everything is checked again on approval, under a lock on the request and the person,
  because days may have passed. A crew is saved whole or not at all. The new site sees a transfer only once it is approved, and sites a
  reader may not see are "Another site", with the number left out because it holds the site code. Cancelling an approved move removes the
  new assignment and opens the old one again, only while nothing came after it. Both, and a
  last day or a corrected joining date, are refused when attendance would be cut off (`keepAttendance`).
- **Excel import.** The browser unpacks the .xlsx itself (no library, size limits against files that unpack to something huge) and sends rows
  of text. `POST /employees/import` adds every row with the same code as the form, each under a savepoint, and rolls everything back when it
  only checks, so the check cannot disagree with the save. Saving is all or nothing; the screen leaves out rows with a problem. Numbers typed
  by hand go in first, so automatic ones step over them. Long numbers that Excel shortened, and cells with an Excel error, are refused.
- **Print and files of a list in pages** go through `useWholeList` (`lib/wholeList.ts`): it fetches every row, and keeps them when the page on the
  screen loads again meanwhile. Without that a file could hold one page only.
- **History** is read from `audit_logs` (entries of a person use the employee id), filtered by the same rights as the profile. A change the
  reader may not see, such as a bank account, leaves no line at all. Later phases add their entries in `history.service.ts`.
- **Photo and documents.** Whoever sees the person sees the photo. Documents need `documents.view`; adding or removing also needs
  `employees.change`. A timekeeper's ready-made role has neither.
- **Content on disk** is `FILES_DIR/<company>/<SHA-256>`. The kind of file is read from its bytes (PDF, JPG, PNG, WebP), never from its
  name, and it is sent so that the browser runs nothing in it. Pictures are made smaller in the browser before sending.
- **Deleting** a document removes the row at once. The daily backup run then removes content no row uses, once it is a day old, so a
  save in progress is never disturbed.
- **Backups:** a company backup file holds the rows. The content is copied beside it, to `BACKUP_DIR/companies/<company>/files`, once per
  file, and shared by all backups of that company. A restore copies back what is missing and reports what it cannot find.
- **An older backup** is brought up to date after a restore (`bringUpToDate` in `backups.service.ts`): new tables get their starting entries,
  and what a migration moved is moved again.

### Rules

| Table | Main fields |
|---|---|
| `rules` | key, project, site or employee (none = the whole company), category (`labor`, `staff` or both), value, value before, from, to, status (`active`, `replaced`, `removed`), reason, note, created by, decided by |
| `rule_requests` | a change that waits: action (`set`, `end`, `remove`), key, place, category, value, from, to, reason, status (`pending`, `approved`, `refused`, `cancelled`), asked by, decided by, note. One waiting per rule and place (database index) |
| `attendance_statuses` | mark, name, Urdu name, meaning (never changes), for labor, staff or both, order, active |
| `public_holidays` | name, Urdu name, first and last day, project or site (none = the whole company), labor and staff each `rule`, `paid`, `unpaid` or `none` (a working day), expected |

### Attendance (P4) and leave (P6)

| Table | Main fields | Notes |
|---|---|---|
| `attendance_days` | site, date, category, status, submitted, approved, locked and reopened, version | One sheet per site, date and category |
| `attendance_entries` | employee, date, site, status, hours, overtime hours, overtime status, remarks, leave, medical leave | **Unique employee + date.** The site is that of the sheet. `leave_id` / `medical_id`: written by approved leave or medical leave |
| `attendance_corrections` | person, date, site, old values, requested values, reason, status, asked by, decided by, from a phone | Never edited after a decision. One waiting request per person and date |
| `offline_sends` | id made on the phone, person, site, date, category, made at (phone), received at, result | The answer a send got, so the same send again gets it again. Not in backups; removed after 30 days |
| `leave_requests` | person, site of the first day, kind (an attendance status), from, to, days, unpaid days, the days written with what they replaced, reason, status, asked by, decided by, note | The kinds of leave are the attendance statuses meaning paid or unpaid leave: no second list |
| `leave_adjustments` | person, month, opening balance or change, days, reason, made by | HR's changes to a balance. Never edited: another one sets it right |
| `medical_leaves` | person, site of the first day, from, to, days, paid days, the days written (paid, uses ordinary leave, what they replaced), note, status, reported by, from the phone, certificate, HR comment, decided by | Own process, apart from leave. The certificate is an `employee_files` row of kind `certificate`, so backups carry it; it is not listed with the documents |
| `notifications` | user, kind, data (site, date, names, copied), link, site, key, made, read at | One row per person. `key` makes it once only (unique per person). No foreign key to the site. Not in backups; a restore empties them |
| `notification_deliveries` | notification, channel, status (`waiting`, `sent`, `failed`), tries, error, sent at | Only for channels other than the app; one per notification and channel |

**Leave (P6).** HR asks for leave for one person (people on the sites do not sign in); `leave.approval` says whether somebody approves it, and
`own.leave` whether that may be whoever asked. Which days count follows `leave.holidays` for each date, at the site of that date. Paid leave comes out of a
balance worked out month by month (`packages/shared/src/leave.ts`): the allowance (`leave.monthly`, read for the first day of the month), what is left over
(`leave.unused`: expires or carries, with a limit), days above it (`leave.extra`: unpaid, taken from next month, refused), the days of paid leave on the
register, and HR's adjustments. It starts at the last opening balance HR set, else at the first month with something to count. Approved leave writes its mark on
the sheet of each day, starting a draft sheet where there is none, locked sheets too: what it replaced is kept on the request and in the log, and comes back
when the leave is cancelled. The register line carries `leave_id`; `leave.fixed` says whether the timekeeper may change it (people with Change in Leave
always may), and a changed line makes the leave shorter by that day; the approvers of the site are told (`leave.shortened`, for leave and medical leave).
The leave register (`GET /leave/register`) counts the leave marks on the register per person and kind for a period of at most a year, at the site of each
day, so it agrees with the register whatever the requests say; the medical leave register (`GET /medical-leave/register`) counts the approved days kept on
each medical leave, with the paid, unpaid and uses-leave marks they were approved with. A person's Leave tab reads the month-by-month balance
(`/leave/balances/:id`) and both lists filtered to the person and year. Raw SQL compares `date` columns with `'YYYY-MM-DD'::date`, never a JavaScript
`Date`: that is a timestamp, and the database's time zone would move the day.

**Medical leave (P6).** The timekeeper reports it from the phone (English or Urdu) with a photo of the certificate, or HR records it. Reporting needs
Add in Medical Leave at the person's site; the people who may approve it there are told (`medical.reported`). HR comments (the reporter is told,
`medical.decided`), approves or refuses; a timekeeper never has `medical.approve`. `medical.approval` says whether somebody must approve (if not, a report
goes on the register at once, and HR is still told), `own.medical` whether that may be whoever reported it. `medical.certificate` says when a certificate is
needed: approval waits for it, and where nobody else has to approve, adding it approves. `medical.longest` refuses longer ones. Days count as for leave
(`leave.holidays`). `medical.pay` with `medical.year` (calendar, financial year from the company setting, or from the joining date) marks which days are
paid, counting the paid days of other approved medical leave in that year or month (`packages/shared/src/medical.ts`); `medical.usesLeave` marks days that
also take ordinary paid leave, which the leave balance counts. The days written keep those marks as they were when approved. Approved, it writes the medical
leave mark like leave does (`medical_id` on the line, `leave.fixed` for the timekeeper, Change in Medical Leave always may change it). Leave and medical leave
never overlap: HR cancels one first.

### Payroll (P7, P8)

```mermaid
erDiagram
  payroll_runs ||--o{ payroll_items : "one per employee"
  payroll_items ||--o{ payroll_lines : "each earning and deduction"
  payroll_items ||--o{ payroll_item_days : "attendance copy"
  payroll_runs ||--|| payroll_snapshots : "rules used"
  advances ||--o{ advance_recoveries : ""
  payroll_items ||--o{ advance_recoveries : ""
  employees ||--o{ pay_components : "dated allowances, deductions"
  employees ||--o{ payroll_adjustments : "one-off amounts"
```

- `payroll_items` has an exclusion constraint on employee and period for every run that is not reversed. The database itself
  refuses to pay anyone twice for the same days, even after the pay schedule changes.
- `payroll_item_days` copies each day's site, project, status, hours, wage and cost. Site and project cost comes from these rows.
- `pay_components` are dated like pay: a new amount for the same item ends the open row the day before; other overlaps are refused.
  The item's kind (allowance or deduction) and who it is for (labor, staff, both) live on the list entry (`pay_item`), so the company
  names its own. Seeing them needs `wages.view`, changing them `wages.change`, the same as the wage.
- An advance keeps its plan (`how`: an amount each payroll, everything, or equal parts) and its recoveries; what is left is worked out,
  never stored. `advanceDue` (what one payroll would take) and `shareAdvances` (the limit of *payroll.advances*, oldest advance first)
  are pure functions in the shared package. Cash repayments are recoveries without a payroll item, so a payroll sees them at once.
- An advance belongs to the site where it was given, but HR at the person's current site sees it too, so a transfer never stops recovery.
- One-off amounts (`payroll_adjustments`, source `hr` or `correction`) are taken by the payroll whose period holds `for_date`. Once a
  payroll item points at one it cannot be removed; an opposite amount corrects it.

## 4. Rules engine

One question: **what is the value of rule K for employee E on date D?**

1. Find the employee's category and site on that date, and the site's project.
2. Take the active rules for K whose dates include D and whose category is empty or matches.
3. The first match in this order wins:

| Order | Scope |
|---|---|
| 1 | Employee |
| 2 | Site, for this category |
| 3 | Site, for everyone |
| 4 | Project, for this category |
| 5 | Project, for everyone |
| 6 | Category |
| 7 | Company |
| 8 | The starting value in the rule registry |

**Which date?** Each rule is marked *day*, *period* or *now* in the registry. `readingDay()` in the shared package gives the date.

- *Day* rules are asked for each attendance date.
- *Period* rules are asked once, for the first day of the pay period, or the first day employed if later. A change made
  mid-month therefore starts with the next period.
- *Now* rules, about approvals, are asked on the day somebody asks or decides.

**Registry.** `RULES` in `packages/shared` lists each rule's key, question, type, limits, options, starting value, day or period,
and the scopes it allows. Settings screens are built from it. The values are in the database.

**Saving a rule**

- The same rule at the same scope may not overlap in time (database constraint). A new value closes the old one the day before.
- With a last day, the change is temporary: the old value comes back the day after, as a row of its own (`resumes_id`).
- A later change that is already planned stays: the new value then ends the day before it.
- A change that has not started can be taken back; the value it would have ended goes on. The row stays with status `removed`.
- Changing needs `rules.change` at every site the rule counts for (a company rule: every site in use). A first day before today
  also needs `entry.backdate`. Reading needs `rules.change` or the payroll, and shows only the places of one's own sites.
- A pay schedule has no last day and starts on the first day of a pay period, so periods never overlap and leave no gap.
- One change at a time per company (a lock), so two people cannot save values that contradict each other.
- A reason is always required.
- From P7: a start date inside a finalized payroll period of anyone it covers is refused, with the first allowed date in the message.
- Active rules are never edited or deleted, only ended and followed by a new one. That is the history.

**Approval of rule changes** (`requests.service.ts`; rule `rules.approval`, No at the start)

- A change that waits is in `rule_requests`, not in `rules`, so no calculation can read it by mistake.
- When asked, the change is tried under a savepoint and taken back: mistakes are refused at once. On approval everything is checked again.
- Approving needs `rules.approve` at every site the rule counts for. The rule `own.rules` decides about one's own request. When it says No
  and nobody else could approve, the asker still may; otherwise a company with one administrator could never change a rule again.
- Ending a rule, removing a planned one and switching approval off wait too. Public holidays and attendance statuses do not.

**Which rule applies?** `GET /rules/person/:id?date=` (`lookup.service.ts`) uses the same functions as the calculations, so the screen cannot
tell another story. It gives each rule's value, where it comes from, the date it was read on and what it stands above. What comes from a
site the reader may not see is hidden.

**Contradictions refused**, at every place with a value of its own and on every later day: a full day plus the most overtime above
24 hours; holiday work counted as overtime while overtime is not paid; extra leave taken from next month where there is no paid
leave; ordinary leave used after the medical leave while that has no number of days. Within one rule: a fixed rate without an amount,
a week without a working day. What was already so before a change does not stop it.

**Statuses and public holidays** are not rules but lists of their own.

- A status has no paid part: its meaning and the rules decide about pay, so there is one place to look. The meaning cannot change after
  it is added, and every meaning keeps at least one active status for labor and for staff.
- One place has at most one public holiday on a date (database constraint). The closest one counts: site, project, company. So a site
  works on a company holiday by having its own entry on that date as "a working day".
- `dayKind()` in `packages/shared/src/holidays.ts` answers for one person and date: a working day, the weekly holiday or a public one,
  and paid or not. Attendance and payroll both ask it.
- "Fill a year" only suggests. Dates that follow the moon come from the Umm al-Qura calendar plus one day and are marked *expected*
  until HR confirms them.
- A status in use cannot be deleted. From P7 a holiday inside a finalized payroll period cannot be changed.

**Snapshot (P7).** Calculating payroll stores every rule value used, where it came from and the rule's id. Approving freezes it.

## 5. Rule catalogue

Starting values come from the brief; HR confirms them before the first real payroll. D = day rule, P = period rule, N = read on the day somebody asks or decides.

### Attendance and hours

| Rule | | Starting value | Other options |
|---|---|---|---|
| Standard hours per day | D | 8 | Any |
| Weekly holidays | D | Sunday | Any days, or none |
| Public holiday on the weekly holiday | D | The weekly holiday counts | The public holiday counts |
| Half day allowed | D | Yes, pays half | No, or another part |
| Days that need a sheet | D | Every day, except when everybody has a holiday | Every day, or no day |
| Submission deadline | D | 12:00 the next day | Any time and day |
| Late submission | D | Allowed and marked late | Refused, or needs HR |
| Locking | D | At submission | After HR approval, or after some hours |
| Correction needs approval | D | Yes | No |
| Wage shown on the register | D | Yes | No (also needs `wages.view`) |

### Overtime (labor and staff set separately)

| Rule | | Labor | Staff | Other options |
|---|---|---|---|---|
| Overtime paid | D | Yes | No | |
| Hourly rate | D | Daily pay ÷ standard hours × multiplier | same | Fixed amount per hour |
| Multiplier, working day | D | 1.5 | 1.5 | Any |
| Multiplier, holiday | D | 1.5 | 1.5 | Any |
| Most hours per day | D | 4 | 4 | Any, or no limit |
| Needs HR approval | D | Yes | Yes | No |
| Rounding of hours | D | None | None | Nearest 15, 30 or 60 minutes, or down |

### Labor pay

| Rule | | Starting value | Other options |
|---|---|---|---|
| Pay schedule | P | 1st to 15th, 16th to month end | Weekly, every two weeks, monthly, own days |
| Weekly holiday | D | Unpaid | Paid, or paid only if present the day before and after |
| Public holiday | D | Paid | Unpaid |
| Work on a holiday | D | Normal day's wage | Wage × a multiplier, or all hours as overtime |

### Staff pay

| Rule | | Starting value | Other options |
|---|---|---|---|
| Pay schedule | P | Calendar month | Own start day |
| Salary divisor | P | 30 | Days in the month, working days, own number |
| Weekly and public holidays | D | Paid | Unpaid |
| Part month | P | Salary × days employed ÷ days in the month | Days employed × salary ÷ divisor |
| A working day with nothing entered | D | Holds the payroll up | Counts as present (for Head Office staff without a daily sheet) |
| A holiday between two absences | D | Stays paid | Deducted too |

### Leave and medical leave

| Rule | | Starting value | Other options |
|---|---|---|---|
| Paid leave per month, staff | P | 4 | Any |
| Paid leave per month, labor | P | 0 | Any |
| Unused paid leave | P | Expires at month end | Carries forward, up to a limit |
| Leave above the allowance | P | Unpaid | Taken from the next month, or refused |
| Medical leave, staff | D | Paid, 8 days a year | Unpaid, part paid, monthly limit |
| Medical leave, labor | D | Unpaid | Paid, with a limit |
| Medical certificate | D | Needed after 2 days | Always, never, other number |
| Leave needs approval | D | Yes | No |
| Holidays inside a leave count as leave | D | No, only working days | Only between days of leave; always |
| Leave approved over days already marked | N | Leave replaces the mark; the log keeps it | Correct those days first |
| Day of leave or medical leave fixed on the register for the timekeeper | D | Yes | No: the leave is then shorter by that day |
| Medical leave needs approval | D | Yes | No |
| Longest medical leave in a row | D | No limit | Any |
| Medical leave uses ordinary leave | D | No | Yes, or once the medical allowance is used up |
| "Days a year" of medical leave: which year | D | Calendar year | Financial year; a year from the joining date |

### Payroll and approvals

| Rule | | Starting value | Other options |
|---|---|---|---|
| Final pay rounding | P | Nearest rupee | None, nearest 5 or 10, always down |
| Most of net pay taken for advances | P | 50% | Any |
| A day still a draft at payroll | D | The payroll waits until it is submitted | Count it as entered; leave it out and pay it later as an adjustment |
| Approval steps | P | Review, then approve | Approve only |
| Site transfers need approval | N | Always | Only to another project, never |
| Changes of these rules need approval | N | No | Yes |
| Approving your own work | N | Allowed | Must be another person. Set separately for payroll, corrections, leave, medical leave, overtime, transfers, rules and attendance sheets |

Pay schedules allow only company or category scope. If sites had different schedules, a transferred worker would have
overlapping periods.

## 6. Attendance and leave

```mermaid
stateDiagram-v2
  [*] --> Draft
  Draft --> Submitted: timekeeper submits
  Submitted --> Frozen: at once, or as the locking rule says
  Frozen --> Draft: HR opens it again
  Frozen --> CorrectionRequested
  CorrectionRequested --> Frozen: refused
  CorrectionRequested --> CorrectionApproved: HR approves
  CorrectionApproved --> Corrected: new values written
```

- **Frozen is not stored.** The sheet (`attendance_days`) is draft or submitted. Submitting works out `locked_at` from the locking rule (now, after
  some hours, or on approval), and the sheet is frozen from that moment. No background job is needed, and a later change of the rule does not
  touch sheets already submitted.
- **Deadline.** The rules of the site and category on that date say until when a day can be entered. After it: marked late, waits for HR, or only
  people with "Approve attendance" can enter it. The right "Back-dating" is not asked here. A sheet waits for approval when it is late under
  the rule "needs HR" or when approval is what locks it. Whoever may approve it has done so by submitting, unless the rule `own.sheets` says no.
- **Two people on one sheet.** Each save sends the version it started from; an older one gets 409 `changed`. A save only touches the people it
  names, so sending the same marks twice does no harm.
- **Open again** (HR, with a reason) makes a submitted sheet a draft. The deadline no longer counts for it, and an earlier "late" stays.
- **Overtime** is kept as typed and is waiting, approved or refused. A decision counts only for the hours it was given for. The rounding rule is
  used when it is paid (`countedOvertime`).
- **The log** keeps every mark when a sheet is submitted, each change after that, and each reopening. Saving a draft is not logged.
- **The screen** (`/attendance/daily`, also the first page of a timekeeper at `/`) keeps unsaved marks in memory while somebody looks at another day.
  Without a connection they wait on the phone instead: see **Without internet** below.
- **A correction** belongs to a person, a date and a site, not to the sheet's row, so it outlives a sheet that is opened again. It keeps its own copy of
  the old and the new values. Asking needs "Add" at the site, deciding "Approve attendance". Whoever may approve it has done so by asking, unless
  `own.corrections` says no; `attendance.correctionApproval` = No makes every correction count at once. On approval the line must still show the old values
  (409 `changed`) and the new ones must still fit the rules. Opening the sheet again closes what waits.
- **Deciding on overtime** (`overtime.service.ts`) works on entries of submitted sheets and sends the hours the person saw; other hours get 409 `changed`. A decision
  can be turned round until payroll uses it (P7). Approving a correction with new overtime approves that overtime too. "Entered by" for the rule
  `own.overtime` is whoever submitted the sheet, or whoever asked for the correction that set the hours.
- **Looking back** (`history.service.ts`) only reads. "Days" counts the sheets, "Month" gives one value per person and day, also for one person's page. Sites
  that are switched off stay in it. A day at a site the reader may not see is left out, the same as a day not worked.
- **A missing sheet is not stored.** Pending Submissions works it out from the assignments, the calendar and the rules of each date, for at most 93 days.
  Counting starts on the day of the company's first sheet, so the time before the program is not missing; a site that starts later gets the rule
  `attendance.expected` = none. A sheet that was begun, waits for approval, or has somebody without a mark is listed whatever that rule says.
- **Notifications** (`services/notify.ts`, `modules/attendance/notices.ts`). Made inside the change that causes them, so a refused change makes none.
  Who gets one is worked out with the same `can()` and `hasRight()` as the API (`everyonesAccess`), so nobody is told about a site they cannot open.
  Whoever did it, and whoever switched that kind off, are left out. The words are not stored: `notificationText` (shared) makes them from `data` in
  English or Urdu, the same for every channel. Overdue days come from a check every five minutes in the API (`startNotificationScheduler`, one
  transaction per company, inside its row-level security), using the same function as Pending Submissions, for the last 7 days; the key
  `attendance.overdue <site> <date> <category>` makes it once per person, and submitting the sheet marks it read for everybody. The same round removes
  notifications older than the company's `notifyKeepDays` and sends waiting deliveries.
- **Other channels** (WhatsApp, SMS, email) are added with `addChannel({ key, wants, send })`: `wants` picks people and kinds, each notification it wants
  gets a delivery row in the same transaction, and the round sends it, at most 5 tries. Nothing in the attendance code changes for a new channel.
- The correction steps belong to one person's entry, so
  correcting one worker does not reopen the whole site.
- People on a sheet are those **assigned to that site on that date**, not those assigned today.
- **Without internet** (`modules/attendance/offline.service.ts`, `web/src/lib/offline.ts`, `web/sw/sw.js`):
  - The built app has a service worker that keeps every file of the build (listed at build time by a plugin in `vite.config.ts`), so it opens
    without a connection. It never keeps API answers. Browsers allow a service worker only over https (or on the same computer).
  - The app keeps, in IndexedDB and per person, `GET /attendance/offline`: the sheets of the open days (company setting `offlineDays`) at the sites
    where the person may enter attendance, without wages; and their own details, so it opens signed in. It is refreshed every 15 minutes and
    whenever the server sends a sheet. Sign-out removes all of it except marks that wait, and so does a 401 from the server (the person was
    signed out elsewhere). Before signing out the app tries to send; if marks still wait it asks first. Waiting items carry the person's name,
    so the sign-in page can say whose marks wait; only that person can send them, since the server checks the sender.
  - `offlineSignIn`: with "yes" an ended sign-in does not stop entering on the kept copy; with "no" the register asks to sign in first. The pack
    carries the rule (`afterSignIn`) so the phone knows it without a connection.
  - Marks made without a connection, or while marks of that sheet still wait, go into an outbox: one item per sheet with its own id (made on the
    phone with `getRandomValues`; `randomUUID` needs https). Each line carries what the phone had for it (`was`). An item that was sent once is
    never changed; later marks make a new item whose `was` is what the earlier one wanted, so the phone never clashes with itself.
  - They are sent oldest first, at once, every minute and when the connection comes back; a 401 or no answer leaves them waiting, any other refusal
    is shown with its reason. The register shows waiting lines as **Not sent yet** and the answers until the person presses OK.
  - On arrival (`POST /attendance/offline`) everything is checked again: rights, site, the people of that date, the rules. The same id again returns
    the stored answer, so nothing is entered twice. A line still as the phone had it is entered; a line someone else changed meanwhile follows
    `offlineClash` (a correction request `from_phone`, which HR may decide while the sheet is still open; the phone's marks; or the other change);
    on a sheet locked by then every changed line becomes a correction request. Submitting needs everybody marked, also people the phone did not
    have; otherwise it is kept as a draft and the phone is told how many are missing. Clashes and dropped lines are written to the log.
  - The answer names lines by their place in the send, never by an id the person cannot see.
- Each status has a fixed *meaning* (present, half, absent, paid leave, unpaid leave, medical, holiday). HR can rename or add
  statuses, but each maps to one meaning, so payroll never depends on a name.
- Approved leave writes the entry for that day. Medical leave never turns into ordinary leave or absence unless its rule says so.

## 7. Pay formulas

All sums use exact decimals. Each line is rounded to 2 places, half up; only the final net uses the rounding rule, and the
difference is shown as its own line.

### Labor

```text
day pay      = daily wage on that date × paid part of that day
hourly rate  = daily wage ÷ standard hours × multiplier       (or the fixed rate)
overtime     = approved hours × hourly rate
gross        = day pay + overtime + allowances
net          = gross − deductions − advance recovery ± adjustments
```

Example: 13 × 1,500 = 19,500.00; overtime 10 × (1,500 ÷ 8 × 1.5 = 281.25) = 2,812.50; gross **22,312.50**.
With the starting rule (nearest rupee) the worker is paid 22,313, shown with a rounding line of 0.50.

### Staff

```text
earned salary     = salary, or the part-month amount
daily rate        = salary ÷ divisor
unpaid days       = absences + unpaid leave + leave above the allowance + unpaid medical days
absence deduction = unpaid days × daily rate, never more than the earned salary
gross             = earned salary + allowances + overtime + other earnings
net               = gross − absence deduction − deductions − advance recovery ± adjustments
```

Example: 60,000 ÷ 30 = 2,000; 6 leave days, 4 paid, 2 × 2,000 = 4,000; net **56,000.00**.

**Cases that are easy to get wrong**

| Case | Rule |
|---|---|
| Divisor 30 in a 31-day month, absent throughout | Deduction stops at the earned salary; pay is never negative |
| Divisor 30 in February, absent throughout | 28 × rate would leave two days' pay. With no paid attendance or leave in the period, the whole salary is deducted |
| Salary revised mid-month | Earned salary is split by calendar days; each unpaid day uses the rate of its own date |
| Wage revised mid-period | Each day uses that date's wage |
| Deductions exceed pay | Net stops at zero; advance recovery is reduced first and the rest stays owing |
| Worked on an unpaid weekly holiday | Paid by the "work on a holiday" rule |
| Attendance missing for a working day | The run shows it as a problem that holds it up; it cannot be submitted until the day is entered and the run calculated again |

## 8. Payroll runs

```mermaid
stateDiagram-v2
  [*] --> Calculated
  Calculated --> Calculated: calculate again
  Calculated --> Pending: submit (payroll.steps = review)
  Pending --> Review: sent back, with a note
  Review --> Pending: submit again
  Pending --> Calculated: calculate again
  Pending --> Approved: approve
  Calculated --> Approved: approve (payroll.steps = approve)
  Approved --> Pending: approval taken back
  Approved --> Finalized
  Finalized --> Paid: every worker marked paid
  Paid --> Finalized: a paid mark taken off
  Finalized --> Reversed: reason
  Paid --> Reversed: reason, and the right to pay
```

- A run is for one category and period, and for a site, a project or the whole company.
- **A worker who moved** is paid once, in the run of the site they were at on their last day in the period. The cost of each day
  still goes to the site worked.
- Tables: `payroll_runs` (scope, status, totals, problems), `payroll_items` (one per person, with copies of number, name, designation and site),
  `payroll_lines` (each sum: kind earning, deduction, advance or rounding, with quantity and rate), `payroll_item_days` (each day: site, day kind,
  mark, hours, wage, paid part, pay) and `payroll_snapshots` (the rules, holidays and statuses used). A run is "Calculated" from the start;
  there is no separate draft row.
- **Nobody paid twice** is held by the database: an exclusion constraint on `payroll_items` refuses two active items of one person whose periods
  overlap. The service also leaves such a person out with an "elsewhere" problem, so the run can still be made.
- **The sum is one pure function**, `laborPay` in `packages/shared/src/payroll-calc.ts`: days, rules of each day, components, adjustments and
  advances in; lines, days and problems out. Money in integer cents; quantity × rate in millionths, rounded half up. Tested without a database,
  including the 22,312.50 example and a multiplier changed part-way (acceptance test 6). `tests/acceptance-payroll.test.ts` runs acceptance
  tests 6, 7 and 9 through the API as HR does them: a rule changed part-way, a switch from twice a month to weekly, and a finalized
  payroll that stays the same, prints included, after a raise and new rules (which are refused for days it paid).
- Problems that hold a run up: a working day with nothing entered, a draft day under *payroll.drafts = wait*, no wage. The others are warnings.
- **Staff (P8)** use the same runs, steps, locks and prints; the sum is `staffPay` in the same file. The run is for the salary month
  (*staff.schedule*). The salary is paid for the month, less each day not paid at salary ÷ divisor (*staff.divisor*: 30, the days of
  the month, its working days, or a number): absence, unpaid leave, the unpaid part of a half day or of medical leave, unpaid holidays
  (*staff.holidays*), a holiday between two absences (*staff.betweenAbsences*), and paid leave above the balance of its month. Someone
  who joins or leaves gets salary × days employed ÷ days in the month, or days employed × salary ÷ divisor (*staff.partMonth*). A salary
  changed inside the month pays each salary for its own days. Numbers: SP for the payroll, PS for payslips.
  `tests/acceptance-staff.test.ts` runs acceptance tests 4, 5 and 8 the same way: paid leave from 4 to 6 days a month (leave is split into
  paid and unpaid days when it is approved, so a rule change counts for leave entered after it), the divisor from 30 to the days of the
  month for one site (a company-wide change is refused once a finalized payroll paid those days), and medical leave reported by a
  timekeeper, approved by HR, paid while *medical.pay* says so and taken off once it says not.
- **The summary for the accountant** (`GET /payroll/summary`, Payroll History → By site) sums finalized and paid runs whose period ends in
  the dates, per site and category (labor, staff, or both without a category). Days are counted at the site worked; the rest of a person's
  pay (allowances, deductions, advances, rounding, and for staff the salary not covered by its days) at the paying site, so every row set adds
  up to the runs' totals. The Excel file is made in the browser: a line per site and payroll, each project's total, the totals.
- **Paid leave above the balance** (labor and staff): the leave balance of Phase 6 is read for each month of the period; when more paid
  leave is on the register than the month allows and *leave.extra* does not borrow from next month, the last such days are not paid.
- **Numbers** come from the sequence service per place and financial year: the site code (LP-S01-…), the project code for a project run,
  ALL for the whole company. The counter keys on the place's id, so two places never share a counter.
- Calculation writes nothing outside the run: advance recoveries and the link from a one-off amount to the item that took it are written at
  finalize. Until then a run can be calculated again or deleted freely.
- Visibility: a run is seen by whoever may view payroll at every site of its scope, and changed by whoever may change payroll at all of them.
- **Steps** (`modules/payroll/steps.service.ts`), each appended to `payroll_runs.steps` (step, by, at, note) and audited:
  submit (calculated or review → pending, only under *payroll.steps = review*), send back with a note (pending → review), approve (pending, or any
  open status under *payroll.steps = approve*; *own.payroll* may forbid whoever prepared it), undo approval with a note (approved → pending or
  calculated), finalize, mark paid per item or all (finalized → paid once all are), take a paid mark off, reverse with a reason.
  Calculating again (any open status) puts the run back to *calculated*.
- **The lock is in the database** (`database/policies/004_payroll_guard.sql`). Once a run is approved, finalized, paid or reversed, triggers refuse
  any change to its lines, days and snapshot, new or deleted items, and any item column except the paid marks and `active`; on the run only the
  step columns may move, and a reversed run never changes. Messages start with `payroll_frozen:`. Restoring a backup and deleting a whole company
  set `app.payroll_unlock` for their transaction (`unlockPayroll`), and the migrator role is always allowed.
- **Out of date**: calculation keeps each item's input to `laborPay` (`payroll_items.input`) and a sha256 of all inputs (`payroll_runs.input_hash`).
  Reading the run gathers the inputs again without writing and compares the hash. Submit, approve and finalize refuse an out-of-date run.
- **Finalize** writes the advance recoveries (dated the period's last day, linked to the item) and links the one-off amounts the items used; a
  mismatch in their count refuses it (something changed since calculation).
- **Corrections after finalize** (`follow-up.ts`): whenever an entry of a person in a finalized run may have changed (correction, overtime decision,
  leave, medical leave) and before every calculation, each such item's stored input is run again with today's entries. The difference less
  corrections already used becomes one waiting one-off amount, source `correction`, `corrects_item_id` set, dated the day after the period, so the
  next run takes it. It is recalculated, never added twice, and cannot be removed by hand.
- **Refused once a day is paid** (`locks.ts`, a day of an approved, finalized or paid run): a wage from that day, an allowance starting or ending
  inside it, a rule (except timing *now*) starting on it in the same scope and category, a public holiday on it, reopening its register sheet.
- **Reversal** keeps the run as it was, deletes its recoveries, unlinks its one-off amounts, removes its waiting corrections, marks its items
  inactive (so the period is free), and adds `reversal` deductions: each worker's net if paid, and the reverse of corrections it had settled.
- Foreign keys from recoveries and adjustments to items are plain NO ACTION (checked at the end of the statement), so deleting a whole
  company cascades without a RESTRICT error.
- **Wage slip numbers** (series WS, per site of the worker and financial year of the period's last day) are given at finalize, in employee number
  order, into `payroll_items.slip_number`, unique per company. The lock lets that column be filled once and never changed.
- **Prints** are made in the browser from `GET /payroll/runs/:id/print` (every person with the lines, father's name, CNIC, slip number; bank and
  account only where the reader has *See wages* at the worker's site): the wage register and the payment register on landscape pages, the slips two to
  an A4 page with English and Urdu side by side (`lib/slip-words.ts`, listed in `docs/urdu-words.md`).
- **Summary by site** (`GET /payroll/summary`, Payroll History → By site): active items of finalized and paid runs whose period ends in the dates.
  Day pay and overtime from `payroll_item_days` go to the day's site; the rest of the gross (allowances, one-off amounts, and any cent between the
  day sums and the lines) and the deductions, advances and rounding go to the item's site, so the rows add up to the runs. Only sites the reader may see.
- **Daily cost is an estimate** (P9, `GET /reports/daily-cost`, `modules/reports/cost.service.ts`) worked out from attendance when asked for,
  never stored, and never added to payroll. It runs the payroll's own sums: `inputsFor` (shared with payroll runs, which call it from
  `gather`) reads each person's days, rules, wage and entries, and `laborPay` / `staffPay` give each day its pay and overtime pay at the site
  worked. Labor is worked out for the days asked; staff for each whole salary month that touches them, because the salary of one day depends on
  the month (*staff.divisor*). Allowances, one-off amounts and advances are left out: they belong to a payroll, not a day.
  *cost.days* = payroll (what payroll would pay: present, paid leave, paid holidays, paid medical) or present (days at work only);
  *cost.overtime* = approved, or waiting (overtime waiting for approval counts as approved; refused never). At most 92 days at a time;
  Reports "View" per site. Totals for payable and paid come only from finalized runs.
  `tests/acceptance-cost.test.ts` runs acceptance test 10: timekeepers send today's sheets at three sites in two projects (labor and staff, a
  half day, an absence, overtime); the cost of each site, project and the company is checked by hand, first without the overtime that
  waits, then with it once HR approves, and the HR dashboard gives the same figures (its labor and staff are pay without overtime).
- **HR dashboard on Home** (P9, `GET /reports/dashboard?date=`, `modules/reports/dashboard.service.ts`, `pages/home/HrDashboard.tsx`):
  one day at the active sites the reader may see in Reports, never a later day. Manpower comes from assignments on that day, present and
  absent from the entries, sheets from the same check as Pending Submissions (`findPending`, last 7 days for "late"), and what waits
  (corrections, overtime, medical leave, payrolls waiting for approval) grouped by site. The cost calls `dailyCost` for the day and the
  month so far, so it is the same estimate as the Daily Cost report. Payroll figures come only from runs: the previous labor period and the
  previous salary month (`periodOf(...).previous`), finalized but unpaid (`paidOn` empty), and paid this month, each summed over the items
  at sites the reader may see in Payroll; without Payroll "View" the part is left out. Shown to people with Reports "View" and
  *attendance.approve*; the site boards below it then show only sites that still need setting up. The Management dashboard and the timekeeper's Home are separate.
- **Management dashboard and site comparison** (P9, `GET /reports/site-comparison?from=YYYY-MM&to=YYYY-MM`,
  `modules/reports/comparison.service.ts`, `pages/home/ManagementDashboard.tsx`, `pages/reports/SiteComparisonPage.tsx`): Management
  (Reports "View" without *attendance.approve*) gets the HR dashboard read only, then six months of finalized payroll per site. The
  comparison calls `payrollSummary` (Payroll History → By site) once a month, so the two can never disagree: a run counts in the month its
  period ends, days at the site worked, the rest at the paying site. Cost = gross less deductions. Needs Reports and Payroll "View";
  only sites with both are counted. At most 24 months. Never estimates: daily cost stays apart.
- **Reports home and line reports** (P9, `pages/reports/ReportsPage.tsx`, `REPORTS` in `packages/shared/src/reports.ts`): every report
  of section 15 is one registry entry with the module whose "View" opens it; registers that live with their work (`page: true`) are
  linked, not copied, so there is one version of each. The search box lists the registry too. New reports share one engine each:
  `GET /reports/attendance-lines/{absent|overtime}` (entries, at the site of the day) and `GET /reports/payroll-lines/{overtime|deductions|advances}`
  (lines of finalized and paid runs whose period ends in the dates, at the paying site), `modules/reports/lines.service.ts`, with the
  same filters (dates, at most 366 days; site; project; category; employee) and the same site check: Reports "View", plus Payroll "View"
  for payroll lines. Monthly Workforce Expenses reads the site comparison's month totals.

## 9. Rights

Each user has rights **per site**: a level for each module, and extra rights. Levels: none, view, add, change, delete; each
includes the ones before. Templates fill in the ticks and any tick can be changed.

| | HR Manager | HR Officer | Timekeeper | Management |
|---|---|---|---|---|
| Projects and sites | Change | View | – | View |
| Employees | Delete | Change | View | View |
| Attendance | Delete | Change | Add | View |
| Leave | Delete | Change | – | View |
| Medical leave | Delete | Change | Add | View |
| Payroll | Delete | Change | – | View |
| Reports | View | View | – | View |
| See wages | Yes | Yes | – (can be switched on per person) | Yes |
| Change wages | Yes | – | – | – |
| Approve transfers | Yes | – | – | – |
| Approve attendance, leave, medical leave | Yes | Yes | – | – |
| Approve payroll, mark it paid | Yes | – | – | – |
| Change HR rules | Yes | – | – | – |
| Approve rule changes | Yes | – | – | – |
| Enter or change past dates | Yes | Yes | – | – |

- The Super Administrator has every right in their own company, and alone manages users, company settings and backups.
- The platform owner's rights are outside this table and no company screen shows them.
- Approving is never part of "change". Whether you may approve *your own* entry is a rule (section 5), checked by the
  server; the log marks when both were the same person.
- A payroll run for several sites needs the right in every one of them.
- "Delete" never removes history: finalized payroll, frozen attendance, and any record in use cannot be deleted.

## 10. Menu

| Group | Items |
|---|---|
| | Home (the dashboard, P9) |
| Workforce | Projects and Sites · Labor · Staff · Site Transfers |
| Attendance & Leave | Daily Attendance · History · Pending Submissions · Corrections · Overtime Approval · Leave · Medical Leave |
| Payroll | Labor Payroll · Staff Payroll · Approval · History · Advances |
| Reports | Reports |
| Setup | Settings · HR and Payroll Rules · Which Rule Applies? · Public Holidays · Attendance Statuses · Company · Users · Lists · Number formats · Audit log · Backups |

People see only what they have rights to. Frozen attendance is a
filter in Attendance History, not a separate page. The timekeeper gets Daily Attendance as the home page, with History,
Corrections and Medical Leave, in English or Urdu.

**English and Urdu** (`web/src/lib/language.ts`, `words.ts`, `register-words.ts`):

- One choice per device (`localStorage`), shared by every screen through a small store; it survives sign-out, so the sign-in page keeps it.
- A screen that has Urdu wraps itself in `<Speaks lang>`: `lang` and `dir="rtl"` on its root, and a React context that the shared parts
  (filter box, pager, loading and empty notes, export buttons) read for their own words. Outside a `<Speaks>` they stay English, so an
  office screen never turns half Urdu.
- Urdu is for the timekeeper's screens: menu, Home, register, History, Pending, Corrections, Notifications, sign-in. Office screens, Excel
  files and server messages stay English. Words live in plain objects, English and Urdu side by side with one type, so a missing Urdu line
  fails the typecheck; a test also checks that every Urdu line has Urdu letters in it.
- Marks carry the company's own Urdu name of the status (`nameUr`), so History and Corrections say what the register says.
- `pnpm --filter @wfp/web words` writes `docs/urdu-words.md` from these objects: every sentence in English and Urdu, with a column for an
  Urdu reader's corrections. It is made from the code, never edited by hand.

## 11. Decisions and reasons

| Decision | Reason |
|---|---|
| Company separation in the database | A forgotten filter in one query cannot show another company's payroll |
| Rules in one table with a registry, not a table per policy | One engine, one history and one screen pattern; a new rule needs no migration |
| Rule changes that wait are in their own table | A forgotten filter cannot make a waiting change count |
| Dated rows for pay, site and rules | Any past day can be worked out again exactly |
| Pay calculated by pure functions | Hundreds of cases can be tested in seconds |
| Payroll keeps full copies | It can be printed the same in ten years, whatever changes since |
| Leave balance worked out from the register, the rules and HR's adjustments | A stored balance drifts when something is corrected. A day of paid leave counts because it is on the register, however it got there |
| What is left of an advance worked out from its recoveries | Cash and payroll recoveries, a reversal giving them back: one sum, never a balance to keep in step |
| A worker is paid in the run of their last-day site | One payroll per person and period, wherever they moved; the cost of each day still goes to the site worked |
| Nobody paid twice is a database constraint | Two people making payroll for overlapping places at once cannot both pay the same worker |
| No ledger | The owner chose payroll only, with an Excel summary for the accountant |
| The side-by-side check reads the old sheet in the browser and stores nothing | It is used a few times before go-live; old pay sheets hold real pay of people who may never be in the program, so they never reach the server. Matching and reasons are one pure function (`comparePay`), tested on its own |
| Optional phone code uses an authenticator app | Works without SMS cost or an outside service |
| Reports worked out on request; PDF through the browser's print | Nothing stored can go stale, and no PDF engine to look after on the server |
| Answers given while building are business rules | The owner picked an option for questions such as notification opt-out, slip language, how pay is marked, where dashboards sit, Urdu screens and attendance without internet. Each is a company setting in `SETTINGS` (group `rules`) with every option built and tested; the answer is only the default, changed on Company, Business rules |

### Answers as business rules

The API enforces what it can: `notify()` ignores personal choices when `notifyOptOut` is no, and saving them is refused; `payMarking = run` refuses
marking single people; `offlineMode` other than `full` refuses the phone's day pack (marks already queued are still accepted, so nothing typed is lost).
The web follows the rest: `slipRule` and `say()` print slips in one or both languages, `setUrduAllowed` hides the pickers and shows English, `dashboardOf`
moves the dashboards to `/dashboard`, and with `offlineMode = typing` the register keeps typed marks in the browser's storage until they are sent
(removed at sign-out).

### PIN sign-in for timekeepers

The company rule `keeperSignIn` (password | pin) lets users sign in with `users.mobile` (digits only, unique on the platform) and a
6-digit PIN (`users.pin_hash`, argon2). Before sign-in nobody may read users, so `auth_find_mobile` (003_auth.sql, SECURITY DEFINER)
finds a person by number, only where a PIN is set. `loginWithPin` and `login` share one `signIn`: lock, secret, switched off,
company suspended, then the rule and the role (checked only after a right PIN, so a wrong one learns nothing), the phone code and the
token. Wrong PINs count towards the same lock as wrong passwords. PINs are set by the Super Administrator (`PUT/DELETE /users/:id/pin`),
never for a Super Administrator; a new PIN signs the person out. Company backups keep the number and the hash like the password hash;
a restore drops them when another person signs in with that number by then. A PIN has far fewer choices than a password, which is
why it is a rule the company switches on, with a plain warning, and `pinProblem` refuses repeated digits and runs.
