---
name: wfp-feature
description: Add or change a feature in Workforce & Payroll end to end (scope questions, schema and security, rules, API, tests, screens, demo data, docs, report). Use whenever the owner asks for a new capability, a change, or the next phase of this project.
---

# Building a Workforce & Payroll feature

Read `CLAUDE.md` first: its rules apply to every step. For a phase, read its part of `docs/PHASES.md` and the matching
sections of `docs/REQUIREMENTS.md`.

## 1. Understand and agree the scope
- Look at what exists first (modules, pages, `docs/user-manual.md`). Say briefly what is already there.
- Ask 1-4 questions with **AskUserQuestion**, recommended option first, only where the answer changes what you build.
  Do not ask what BRIEF or REQUIREMENTS already answers.
- **Answers are settings, not code.** Build and test every option of a business rule; the answer is only the default.
  Small answers count too (a print language, where a page sits): when in doubt it is a rule. Add every question, its answer
  and its rule key (or "setup") to `docs/DECISIONS.md` at once.
- Big requests: split into slices you can finish and test one at a time; say what they are.

## 2. Data and security (`database/`)
- `tenantId` + `@@index` starting with `tenantId`; money `Decimal(19,4)`; timestamps `Timestamptz(3)`; snake_case `@map`.
- Pay, assignments and rules are rows with from/to dates; never overwrite an old one.
- Migration with `node scripts/migration-diff.mjs <name>`. New company table: RLS array in `001_rls.sql`. Apply to the test database.

## 3. API (`apps/backend/src`)
- Service in `modules/<area>/<area>.service.ts` taking `(tx, ctx, input)`; routes validate with zod, check rights **and site**,
  run inside `withContext`. Mount in `src/app.ts`; document in `src/openapi.ts`.
- Module entry in `MODULES`, rights in `EXTRA_RIGHTS` and role templates. Changes call `audit(...)`. Deletes check use first.
- Pay and leave sums live in pure functions that take the rules as input, so they can be tested without a database.

## 4. Tests
- `apps/backend/tests/<area>.test.ts`: happy path, refusals by role, another site and another company cannot see it, the
  platform owner's log stays hidden. Clean up in `afterAll`. Run the file, then everything.
- New routes: add each one to `apps/backend/tests/site-limits.test.ts` (owner only, no site, or site with a request aimed at the
  hidden site), and give the hidden site a record of the new kind carrying the marker name.
- Rules: test each option, and a change of rule part-way through a period. Payroll: finalized runs stay the same after later
  changes. Keep the two pay examples in REQUIREMENTS (22,312.50 and 56,000) as tests.
- Tick off the acceptance tests (REQUIREMENTS section 23) that belong to the phase.

## 5. Screens
- Page in `src/pages/<area>/`, route in `App.tsx`, parts from `components/ui.tsx`, `api()` + React Query.
- Search provider for the records; `?open=<id>`. Hide what the user cannot do.
- Every list gets the Print, PDF, Excel and Email buttons (see Lists in CLAUDE.md).
- Timekeeper screens: phone width first, big buttons, few choices, works in Urdu right to left.
- Check every theme and phone width; look at screenshots.

## 6. Demo, docs and checks
- The demo company shows the feature. Update the user manual, ARCHITECTURE (decisions and why), README if setup changes,
  the OpenAPI version, and `BUILT_PHASE` when the phase is complete.
- Typecheck and all tests green.

## 7. Report, then wait
- Plain words: what the owner can now do, where, how to try it, what was left out, test results.
- Do **not** commit until asked.
