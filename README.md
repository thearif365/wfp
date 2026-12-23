# Workforce & Payroll

Attendance, payroll and HR for construction companies with a head office and many sites.
Plan: [docs/PHASES.md](docs/PHASES.md). Design: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md). Rules for developers: [CLAUDE.md](CLAUDE.md).
For users: [the manual](docs/user-manual.md), the [timekeeper guide](docs/guide-timekeeper.md) ([اردو](docs/guide-timekeeper-ur.md)),
the [HR guide](docs/guide-hr.md) and the [go-live checklist](docs/go-live-checklist.md), also inside the program under Help.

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

Sign in with `SEED_PLATFORM_LOGIN`, or with `demo.admin`, `demo.hr`, `demo.officer`, `demo.manager`, `demo.keeper1` or `demo.keeper2` and your demo password.

## The server kit (a Windows server)

`pnpm server:release` makes `apps/server/release/workforce-payroll-server-<version>.zip`: the program, the web app, the database
updates and policies, Node.js and PostgreSQL from this PC, and three tools downloaded once into `apps/server/.cache` (WinSW for
the Windows services, Caddy for HTTPS, cloudflared for Cloudflare Tunnel). It stops if any `.env` or key file would go in.
The zip and the cache are never committed. On the server, unzip it and run `setup.cmd`; its `README.txt` says the rest
(`setup`, `update` and `uninstall`, each with `-DryRun`). The live server starts with no demo company.

Tests: `pnpm --filter @wfp/server test` (after `pnpm build` and `node scripts/build.mjs` in `apps/server`) sets up a server in
the temp folder with its own PostgreSQL and a database named `wfp_kit_test`. With `WFP_KIT_RELEASE=<unzipped folder>` the same
test runs on the release's own files.

On a kit server the next section changes like this: `C:\WorkforcePayroll\runtime\pgsql\bin\pg_restore.exe` with `-h 127.0.0.1 -p 54332`,
the password is `MIGRATOR_PASSWORD` in `config\database.env`, photos and documents go to `data\files`, step 1 is stopping the
`WFPAPI` service, and step 4 is running `update.cmd` from the unzipped kit of the installed version (it makes a backup, applies the
updates and policies, and starts the program again).

## The desktop version (Windows installer)

`pnpm desktop:package` makes `apps/desktop/release/<Product> Setup <version>.exe` (product name from the Branding default): the Windows
app with the program, the web app, the database updates and policies, and PostgreSQL's program files from this PC (`PG_HOME` or
Program Files). It stops if any `.env` or key file would go in. The installer and `apps/desktop/.stage` are never committed.
On the first start the person chooses: **on the head-office server** (type its address) or **on this computer** (its own database;
other computers on the network open `http://<this computer>:4330` in a browser). For data on this computer it asks for the platform
owner, the company and its Super Administrator; the company starts empty.

From source: `pnpm build`, then `pnpm --filter @wfp/desktop start` (uses the PostgreSQL installed on this PC; its settings go to
`%APPDATA%\<Product>`, so set `WFP_DESKTOP_HOME` to a scratch folder when trying it). Tests: `pnpm --filter @wfp/desktop test`
(after `pnpm build`) run a real start in the temp folder with a database named `wfp_desktop_test`. A smoke check of the packed app,
without installing it: `WFP_DESKTOP_HOME=<empty folder> WFP_DESKTOP_SMOKE=1 apps/desktop/release/win-unpacked/<Product>.exe` writes
`smoke.json` there and quits.

## Restore the whole database

The platform owner's **Backups** page makes the copies (`.dump` files in `backups/database`). Putting one back replaces
**everything**, for every company, so it is done by hand:

1. Stop the program. On a new computer, first do the set-up above up to `pnpm db:setup`.
2. Put the copy back, with your PostgreSQL version and file name. It asks for `MIGRATOR_DB_PASSWORD`.

   ```powershell
   & "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe" --clean --if-exists --no-owner --single-transaction -h localhost -U wfp_migrator -d wfp backups\database\<file>.dump
   ```

3. Photos and documents: copy each `backups\companies\<company>\files` folder to `files\<company>` (or to `FILES_DIR`, if it is set in `.env`).
4. Run `pnpm db:deploy` and `pnpm db:policies`, then start the program. Never skip the policies: they also protect the audit log again.

Keep `.env` safe as well, outside the database copy: without the same `JWT_SECRET`, phone codes stop working. One company's data is
restored inside the program, on its **Backups** page.

These steps are rehearsed by `pnpm --filter @wfp/backend rehearse` (add `--big` for a company of 2,000 people with a year of
attendance, `--keep` to look at what it made). It uses scratch test databases and the temp folder only. With the big company the
copy is about 31 MB and putting it back takes about 15 s, plus about 4 s for step 4.

## Checks

```powershell
pnpm typecheck
pnpm test
pnpm build
```

The API tests only run on a database whose name ends in `_test`.

Speed with a large company (12 sites, 2,000 people, a year of attendance), on the test database only; it takes about four minutes
and removes the company again afterwards:

```powershell
pnpm --filter @wfp/backend perf
```

## Phones without internet

The built app (`pnpm build`, served by the API) installs on a phone and opens without a signal. Browsers allow this only over
**https**, or on the computer itself (`localhost`). Over plain http on the office network, a page that is open still keeps its marks,
but the app does not open without a signal. Put it behind https before timekeepers rely on it.

## Urdu words

```powershell
pnpm --filter @wfp/web words
```

writes `docs/urdu-words.md`: every sentence of the timekeeper screens in English and Urdu, for an Urdu reader to check.
Put their corrections in `apps/web/src/lib/words.ts` or `register-words.ts`, then run it again.
