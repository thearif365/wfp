# Workforce & Payroll: notes for Claude (and developers)

Attendance, payroll and HR for construction companies with many sites. First customer: Tameer Construction, Pakistan (PKR).
"Workforce & Payroll" is a working name, changeable on the platform branding page.
To add a feature, use the `/wfp-feature` skill (`.claude/skills/wfp-feature/SKILL.md`).
What to build: `docs/BRIEF.md` (decisions), `docs/PHASES.md` (order), `docs/REQUIREMENTS.md` (the owner's full request).
Every question asked of the owner, its answer and the rule it became: `docs/DECISIONS.md` (add each new one when it is asked).
Design and reasons: `docs/ARCHITECTURE.md`. What users see: `docs/user-manual.md`, with the guides beside it on Help
(`docs/guide-timekeeper.md` and `-ur.md`, `docs/guide-hr.md`, `docs/go-live-checklist.md`): change a guide when its screens change.

## Layout (pnpm monorepo)

| Path | What |
|---|---|
| `apps/backend` | Express + Prisma API (`src/modules/<area>/*.routes.ts` and `*.service.ts`, `src/services/*`, `src/db/seed.ts`) |
| `apps/web` | React + Vite app for every role (`src/pages/<area>`, routes in `src/App.tsx`, menu in `src/lib/nav.ts`) |
| `apps/server` | Windows server kit: `src/manage.ts` (bundled to `app\manage.js`), `kit/*.ps1` (setup, update, uninstall), `scripts/release.mjs` |
| `apps/desktop` | Windows app (Electron): opens the server, or keeps the data with its own PostgreSQL; `scripts/package.mjs` makes the installer |
| `packages/shared` | Registries and helpers used by both sides: `MODULES`, rights, `SETTINGS`, `LIST_KINDS`, `DOC_SERIES`, money, dates |
| `database/schema.prisma` | The schema; migrations in `database/migrations` |
| `database/policies/*.sql` | Row-level security, grants, guards; applied in order; safe to re-run |
| `assets/branding` | Tameer and Izhar Group logos |

## Rules that matter

- **Company isolation is in the database.** Every company table has `tenant_id`, RLS with FORCE, listed in
  `database/policies/001_rls.sql`. Company data only inside `withContext(req.ctx!, async (tx) => …)`.
  The API connects as `wfp_app`, which cannot bypass RLS. `tests/security.audit.test.ts` enforces it.
- **The platform owner is independent.** Its account, rights and log are seen and changed only by the platform owner.
  `audit_logs.by_platform` rows are hidden from every company by RLS. Where a company record needs an author, show
  "Platform support". The platform owner can read all logs.
- **Site isolation**: a user sees only their sites. Check it in the API for every route that takes a site or a site's record.
  `tests/site-limits.test.ts` walks every route: a new route fails it until it is listed there with a request aimed at a hidden site.
- **No policy in code.** Leave days, divisors, overtime, periods, hours, weekly holidays, approvals and locks are rules with
  from/to dates, read through the rules engine. Order: employee, site, project, category, company. Every option is built and tested.
  Every change goes through `changeRules` (`modules/rules/requests.service.ts`), which keeps it waiting when the company wants approval.
- **Own approval**: HR may approve its own tasks by default; a rule per approval type switches that off.
- **Finalized payroll never changes.** It keeps its own copy of rates, attendance and rules. Corrections are adjustments or a reversal.
- **Attendance belongs to the site of that date.** A transfer never rewrites history. One record per employee and date.
- **Money** is `Decimal(19,4)`; calculate with integer cents or `Prisma.Decimal`, never float sums. No ledger: payroll exports to Excel.
- **Dates**: a business day is the company's local day (`timezone` setting), never `toISOString().slice(0,10)`.
- **Everything is data**: lists in `list_items`, settings in `SETTINGS`, themes and number formats in tables.
- **Permissions** come from `MODULES` (view, add, change, delete, per site) and `EXTRA_RIGHTS`; the same `can()` checks in the API and the UI.
- **Audit**: changes that matter call `audit(tx, ctx, { action, entity, recordId, before, after })`.
- **Delete with safety check**: 409 with a plain message when a record is used elsewhere; offer "switch off".
- **Look**: Modern view and the Site Office theme are the defaults. Headings, labels and figures use Barlow (`--font-sign`); amber (`--signal`)
  only for what needs attention and the open menu item. New themes must pass `theme.test.ts`; check Classic, a dark theme and a phone.
- **Design system** (Modern view): `apps/web/src/design.css`, looks only. Filters go in `<ListHeader filters>`, pages of a list in `<Pager>`, long forms in `<FormDialog parts>`,
  boxes the server insists on get `needed` (a mark, no check), cards on a record's page are `panel`, a page that is one long form is `settings-page`. The Employees pages are the example.
- **Lists** have Print, PDF, Excel and Email: root `report-page`, `<ListHeader tools={<ExportButtons rows={…} />}>`, then `<PrintHead>` with the
  filters used. Excel rows give each detail its own column. Screen-only parts, also cells, get `no-print`. A list in pages passes `prepare` from `useWholeList`, so every row is in it.
- **Codes**: every box for a new code is `CodeInput` with a suggestion from `lib/codes.ts` (Tab fills it); put the name before the code.
- **Screens**: shared parts from `components/ui.tsx`; colours only from theme variables; every module has an icon, a menu group and a
  search provider; pages open `?open=<id>`. Timekeeper screens: few, big buttons, phone first, English and Urdu (right to left).
- **Files** (photos, documents) go through `services/files.ts`; a route sends one only after checking the rights to its owner's record.
- **CSV and Excel** cells are escaped against formula injection.
- **Text for users** is plain English, short, says what to do next. Never hard-code the product name in UI.
- `BUILT_PHASE` in `packages/shared/src/modules.ts`: raise it when a phase is done, so its menu items lose their "P2"-style note.
  A page finished earlier in the phase gets `built: true` until then.

## Schema changes

1. Edit `database/schema.prisma`.
2. `node scripts/migration-diff.mjs <name>` writes the migration (compares with the last commit; no database touched).
   Never `migrate dev`; never edit an applied migration.
3. New company table: add it to the RLS array in `001_rls.sql`.
4. Test database: `pnpm --filter @wfp/backend db:deploy:test`, then `node scripts/apply-policies.mjs --env=.env.test`.
5. The migration moves or rewrites company rows? Do the same in `bringUpToDate` (`backups.service.ts`), so an older backup can still be restored.
6. Dev database only at the end of a phase: `pnpm db:deploy`, `pnpm db:policies`, `pnpm db:seed`.

## Commands

| | |
|---|---|
| `pnpm dev` | API on :4320, web on :5283 |
| `pnpm typecheck` | Everything; run before every commit |
| `pnpm --filter @wfp/backend test` | API tests (real PostgreSQL, `_test` database from `.env.test`) |
| `pnpm --filter @wfp/web test` | Web tests |
| `pnpm build`, then `pnpm --filter @wfp/backend test:e2e` | Click-through tests in Edge or Chrome (`E2E_SHOTS=<folder>` saves pictures); `tests-e2e/acceptance.e2e.ts` is the ten acceptance tests on a computer and a phone |
| `pnpm --filter @wfp/backend perf` | Speed test: 2,000 people, a year of attendance, in the test database (`--keep`, `SLOW_QUERY_MS=200`) |
| `pnpm --filter @wfp/backend rehearse` | Backup and restore rehearsal on scratch test databases (`--big`, `--keep`) |
| `pnpm server:release` | The server zip (`apps/server/release`, never committed). Never run its setup on this PC. Kit tests: `pnpm --filter @wfp/server test` after `pnpm build` |
| `pnpm desktop:package` | The Windows installer (`apps/desktop/release`, never committed). Never run it on this PC. Tests: `pnpm --filter @wfp/desktop test` after `pnpm build` |
| `pnpm db:test:prepare` | Create or refresh the test database |
| `pnpm db:seed` | Themes, defaults, platform owner, demo company |

## Working agreements

- Never stop the owner's own dev servers. No Docker. No helper agents unless asked.
- Never commit or read out `.env`, `.env.test` or a key. The owner fills them in. `contact_card.jpeg` stays out of git.
- No real employee or pay records in the repo; demo people are made up. Never send the owner's or project's details to outside services.
- Commit only when asked. Work on a `phase-N` branch. "commit" = commit and push the branch;
  "commit and push" = also fast-forward `main` and push it. End commit messages with the Co-Authored-By line.
- Each phase ends with: docs, OpenAPI version bump, demo company updated, dev database migrated, all tests and typecheck green,
  a short plain-words report to the owner. Then wait.
