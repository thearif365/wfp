# Workforce & Payroll

Attendance, payroll and HR for construction companies with a head office and many sites.
Plan: [docs/PHASES.md](docs/PHASES.md). Design: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Rules for developers: [CLAUDE.md](CLAUDE.md).

## First-time setup (Windows, PowerShell)

You need Node 20 or newer, pnpm 10 and PostgreSQL. Docker is not used.

```powershell
pnpm install
copy .env.example .env
copy .env.example .env.test
```

Edit both files; the comments inside explain each line. Use only letters and digits in the database passwords, and write each
one again inside its `DATABASE_URL` line. The two files share the same two database users, so **use the same
`MIGRATOR_DB_PASSWORD` and `APP_DB_PASSWORD` in both**. In `.env.test` also set `DB_NAME=wfp_test` and end both
`DATABASE_URL` lines in `/wfp_test`. These files are never committed.

```powershell
pnpm db:setup          # database users and the database
pnpm db:deploy         # tables
pnpm db:policies       # separation between companies
pnpm db:seed           # themes, platform owner, demo company
pnpm db:test:prepare   # the same for the test database
pnpm dev               # http://localhost:5283 (API on port 4320)
```

If the platform owner loses both their phone and their recovery codes, run `pnpm phone-code:off <User ID>` on the server.
Phone codes are locked with `JWT_SECRET`: after changing it, people use a recovery code or have the phone code switched off, then set it up again.

Sign in with `SEED_PLATFORM_LOGIN`, or with `demo.admin`, `demo.hr`, `demo.manager` or `demo.keeper1` and your demo password.

## Checks

```powershell
pnpm typecheck
pnpm test
pnpm build
```

The API tests only run on a database whose name ends in `_test`.
