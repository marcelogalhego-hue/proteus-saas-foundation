# Installer reference (advanced operators & automation)

> **Just installing? Read [`docs/INSTALL.md`](INSTALL.md) instead.** That is the
> short, linear buyer guide. This document is the deeper reference: every flag,
> every environment variable, the non-interactive / CI path, the exact dry-run
> contract, and the Mode A / Mode B internals. The architectural authority is
> `docs/adr/ADR-016-install-bootstrap-foundation-v1.md`.

The interactive installer (`pnpm proteus install`) asks about five things —
application, database, file storage, email, first workspace — then shows a
**Review screen** (the full plan, no secrets) and asks **once**: `Proceed? [y/N]`.
After you confirm, it runs to completion with no further prompts. Technical
settings (SSL mode, environment name, pasting a full `DATABASE_URL`, the admin
database name) are behind `pnpm proteus install --advanced` and the equivalent
flags/environment variables.

The tool is `@proteus/installer`, run as `pnpm proteus <command>`:

```
pnpm proteus install            # prepare this application instance (--advanced for technical prompts)
pnpm proteus install --dry-run  # preview only — changes nothing
pnpm proteus doctor             # read-only health check
pnpm proteus permissions:sync   # reconcile the permission catalog
pnpm proteus workspace:create   # create the first workspace + owner (alias of tenant:bootstrap)
pnpm proteus test-db:init       # provision the dedicated test database (ADR-026; required for DB-writing tests)
pnpm proteus prepare            # compile the installer once, up front
```

> **Before you begin — create the project.** This guide assumes your product
> source tree already exists. If you are starting a **new** product from an
> authorized Proteus source, first run `proteus create` to produce a clean,
> independent source tree, then `pnpm install` in it, then come back here. See
> **[`docs/PROJECT_INITIALIZATION.md`](PROJECT_INITIALIZATION.md)** (architecture:
> `docs/adr/ADR-017-project-initialization-foundation-v1.md`).

> **First run compiles the tooling.** `proteus`'s executable is a small committed
> bootstrap, so `pnpm install` always links it. The first `pnpm proteus` command
> other than `create` compiles the installer and its Proteus-package closure
> **once** (topologically, via Turbo — no manual per-package builds); later
> commands skip straight to running. Do it as an explicit step with
> `pnpm proteus prepare` if you prefer. This is code compilation only — it does
> not touch PostgreSQL; `prisma generate` against your instance is still an
> explicit part of `proteus install` (section G).

---

## A. What the installer does

`pnpm proteus install` prepares the **application** on a host that is already
set up (see section B for what "already set up" means). In one run it:

- collects and validates configuration (interactive or from flags/environment);
- checks the environment (Node, pnpm, the repo, the database is reachable);
- validates the database connection you provide — **or**, if you ask it to,
  creates a dedicated least-privilege database role and database (never
  destructively);
- writes the environment files (`packages/database/.env`, `apps/web/.env`),
  generating a strong `BETTER_AUTH_SECRET` if one is not already set;
- runs the database migrations (`prisma migrate deploy`);
- generates the Prisma Client;
- synchronizes the permission catalog (Proteus's own permissions, plus your
  product's if you provide a `proteus.registry.mjs`);
- configures local file storage (and can create the storage directory);
- validates your mail (SMTP) configuration **structurally** — it never connects
  and never sends anything;
- optionally bootstraps the first workspace (Tenant) and its owner;
- writes a small, secret-free provenance file (`.proteus/instance.json`);
- runs the `doctor` health check and prints a summary.

It is **idempotent**: safe to run again. It detects what is already done and
skips or no-ops those steps.

> **`.proteus/instance.json` — runtime installation provenance.** It records
> *how and when this instance was installed*: the installer version, the runtime
> configuration (app URL, database host, storage root, migration state, …), and a
> `source` block **copied** from `proteus.source.json` (see
> `docs/PROJECT_INITIALIZATION.md`) — the Proteus commit / release the product
> source came from. It **references** source provenance, it does not replace it;
> it is git-ignored and per-instance. If `proteus.source.json` is absent (a
> direct-from-Proteus install), the installer uses live read-only Git only when
> it is actually a Proteus source tree; otherwise the `source` block is
> `"unknown"` — it never guesses. `proteus --version` reports the *tool* version,
> not any source commit.

---

## B. What it does NOT do

The installer prepares the application, not the server. It does **not** touch:

- DNS or Cloudflare
- a reverse proxy (nginx, Caddy, HAProxy, OpenLiteSpeed, …)
- TLS certificates
- the firewall
- systemd / process supervision
- CyberPanel or any hosting panel
- Docker
- **installing or upgrading the PostgreSQL server**
- installing Node.js
- OS hardening or backups

Those belong to *server preparation / deployment*. Do that first, then run the
installer. See `docs/deployment/README.md` for the boundary and future recipe
outlines.

---

## C. Prerequisites

- The Proteus-derived repository checked out on the host.
- A compatible Node.js (`>=20 <25`; **24 LTS recommended**) and pnpm (`>=10 <11`).
- A **running, reachable PostgreSQL server** (the installer does not install it).
- The application's public URL (e.g. `https://app.example.com`).
- A filesystem location for local file storage — an **absolute** path **outside**
  the repository and outside any web-served directory.
- SMTP details, only if you intend to configure mail now (you can skip it).

---

## D. Starting the installation

```
pnpm proteus install
```

- **Interactive** (the default): the installer asks a short series of questions.
- **Non-interactive** (for automation/CI): add `--non-interactive` and pass
  every required value as a flag or environment variable. Missing a required
  value fails immediately — it never prompts. **Pass secrets via environment
  variables, not command-line flags** (flags show up in process listings and
  shell history).

Add `--dry-run` to any `install` command to see exactly what would happen
without changing anything (section K).

---

## E. Database choice

You have two supported cases. In both, the installer will **never** drop,
recreate, or truncate an existing database or role.

### Case 1 — Use an existing database

Choose this if you (or a hosting panel, a database administration tool, a
managed-database provider, a script, or anyone else) have **already created** a
PostgreSQL database and a user for this application. The installer does not care
how it was created — it only needs valid connection details.

The interactive prompts:

```
Database:
  (1) Use an existing PostgreSQL database (enter connection details)
  (2) Let Proteus create a dedicated role + database
  (3) Paste a full DATABASE_URL
  [1]:

  Host [localhost]:
  Port [5432]:
  Database name:
  Database user:
  Database password:  ********
  SSL [auto]:
```

- **Host** defaults to `localhost`, **Port** to `5432`.
- The **password** input is hidden (no terminal echo) and is never logged.
- **SSL `auto`** means: `disable` for a local connection, `require` for a remote
  host. (The PostgreSQL driver Proteus uses has no opportunistic-TLS fallback —
  `prefer` behaves exactly like `require` and fails hard against a server that
  doesn't speak TLS — so `disable` is the correct default for a typical local
  PostgreSQL, which usually has no TLS configured at all.) You can type
  `disable`, `prefer`, `require`, `verify-ca`, or `verify-full` to override.
- The installer builds the connection string internally — **you never compose a
  `DATABASE_URL` by hand**. The finished URL is written only into the
  environment files, never printed with credentials.

For **non-interactive / automation**, a full `DATABASE_URL` (flag
`--database-url` or the `DATABASE_URL` environment variable) is the primary
form and always works. The equivalent split flags (`--db-host`, `--db-port`,
`--db-name`, `--db-user`, with the password in `PROTEUS_DB_PASSWORD` or
`PGPASSWORD`) are also accepted.

The installer then connects, runs `SELECT 1`, checks the role's privileges, and
classifies the database as **empty**, an **existing Proteus schema**, or
**something else**. If it is **non-empty and not a recognized Proteus schema,
the installer aborts** — point it at an empty database or one Proteus previously
initialized.

### Case 2 — Let Proteus create the database

Choose this (option `(1)` interactively — it is the default — or `--create-database`
for automation) if you want a clean, dedicated database and login.

**Prerequisite:** a **temporary PostgreSQL admin login** that can create
databases and logins (`CREATEDB CREATEROLE`, not a superuser). Create one once:

```bash
sudo -u postgres psql -c \
  "CREATE ROLE <slug>_installer LOGIN PASSWORD '<strong-password>' CREATEDB CREATEROLE NOSUPERUSER;"
```

The installer verifies this login **before** any changes and, if it lacks the
privileges, prints the exact `ALTER ROLE …` fix. It does **not** run `sudo`,
spawn `psql`, or touch `pg_hba.conf`. After a successful install you may
`DROP ROLE <slug>_installer;` — the app itself always runs as `<slug>_app`.

**Interactive prompts** (semantic — you never compose a URL):

```
  PostgreSQL host [localhost]:
  PostgreSQL port [5432]:
  Installer/admin login [<slug>_installer]:
  Installer/admin password: ********
  Application database name [<slug>]:
  Application database login [<slug>_app]:
```

**Non-interactive / CI:** `--create-database` with `PROTEUS_INSTALL_ADMIN_USER`
+ `PROTEUS_INSTALL_ADMIN_PASSWORD` (optionally `PROTEUS_INSTALL_ADMIN_HOST`,
`PROTEUS_INSTALL_ADMIN_PORT`, `PROTEUS_INSTALL_ADMIN_DB`), or a full
`--admin-database-url` / `PROTEUS_INSTALL_ADMIN_DATABASE_URL`. **Passwords are
never command-line flags.**

- **Admin credentials are held in memory for the run only. They are never
  written to any file and never logged.**
- The installer creates:
  - a **least-privilege application role** — `LOGIN`, and explicitly
    **not** a superuser, and without `CREATEDB`, `CREATEROLE`, `REPLICATION`, or
    `BYPASSRLS`;
  - an application **database** owned by that role;
  - `REVOKE ALL … FROM PUBLIC` + `GRANT CONNECT`.
- The application role's password is generated securely and written straight
  into the `DATABASE_URL` in the environment files. It is never printed.
- If the role or database **already exists**, it is left completely untouched
  and reused; the installer tells you so.

---

## F. Environment and secrets

The installer writes two files (the canonical split this repo uses):

- `packages/database/.env` — `DATABASE_URL` (Prisma reads it here);
- `apps/web/.env` — `DATABASE_URL`, `BETTER_AUTH_URL`, `BETTER_AUTH_SECRET`,
  `PROTEUS_STORAGE_PROVIDER` / `PROTEUS_STORAGE_LOCAL_ROOT`, and any SMTP /
  invite settings you provide.

Rules:

- If a file **does not exist**, the installer offers to create it.
- If a file **exists**, the installer refuses unless you pass `--update`. With
  `--update`, it **only adds missing keys** — an existing key is preserved
  untouched (a different value is reported as a warning, not overwritten), and
  an identical value is a no-op.
- Writes are **atomic** (write to a temp file, flush, rename) with mode `0600`,
  and any existing file is **backed up** first (`.env.bak.<timestamp>`).
- **`BETTER_AUTH_SECRET`** is generated automatically only if it is absent; an
  existing value is preserved exactly. The installer does not rotate secrets.
- **Secrets are never printed.** The plan preview and summary show only
  non-sensitive fields; sensitive values appear as `<redacted>`.

---

## G. Migrations and Prisma

- **`prisma migrate deploy`** applies the Proteus database structure (tables,
  indexes, constraints). The installer runs `prisma migrate status` first:
  - up to date → the step is skipped;
  - migrations pending → it runs `deploy` (after confirmation / with
    `--run-migrations`);
  - **history mismatch / drift / a failed migration → the installer STOPS** and
    prints the status output. It never tries to "resolve" or force anything.
- **`prisma generate`** prepares the database client the application uses.
  - If it **fails, the installation STOPS** (fail-closed) with the redacted
    error and the list of completed steps. Fix the cause and re-run.
  - If you pass **`--skip-generate`**, the step is intentionally skipped and is
    not a failure (use this when your build pipeline already runs
    `prisma generate`).
- The installer **never** runs `prisma migrate dev`, `prisma migrate reset`, or
  `prisma db push`.

---

## H. Permission registry

Proteus keeps its authorization permissions in code and mirrors them into a
database catalog. The installer synchronizes that catalog as part of `install`,
and you can run it on its own:

```
pnpm proteus permissions:sync
pnpm proteus permissions:sync --dry-run   # read-only: shows what would change
```

- The installer **always** includes Proteus's own core permissions.
- Your product can add its own by creating **`proteus.registry.mjs`** at the
  repository root (or passing `--registry <path>`):

  ```js
  // proteus.registry.mjs
  export const productPermissions = [
    { id: "shop.order.read", namespace: "shop", description: "View an order." },
    { id: "shop.order.write", namespace: "shop", description: "Create or change an order." },
  ];
  ```

  See `proteus.registry.mjs.example`. The `proteus` namespace is reserved.
- The catalog sync is **never** run automatically when the application boots —
  it is an install/deploy step only.

---

## I. Storage

- The only storage provider in v1 is the **local filesystem**.
- The storage root must be an **absolute path**, **outside the repository**, and
  **outside any web-served directory** (`public`, `public_html`, `www`,
  `htdocs`, …). Its parent directory must be writable.
- The installer can **create** the directory for you (with confirmation, or
  `--create-storage-dir`), with mode `0750`.
- The **application's runtime user must be able to read and write** the storage
  root.

> **Important — running as root.** If you run the installer as `root` but the
> application process runs as a different Linux user, a directory created by
> root (`root:root`, mode `0750`) will **not** be writable by that user. The
> installer **does not change ownership**. Either run the installer **as the
> application's runtime user**, or verify/fix ownership and permissions (e.g.
> `chown`) yourself before starting the application. `doctor` cannot confirm
> the runtime user can write when it is run as root — it will warn.
>
> Recording the runtime user (`--app-user`) so the installer can check
> precisely is a planned future improvement; it is not implemented today.

---

## J. Mail

- You can supply SMTP settings (`SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`,
  `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM`) or **skip mail** for now.
- The installer performs **structural validation only**: if `SMTP_HOST` is set,
  `SMTP_FROM` must be set and the port must be valid.
- **It never connects to a mail server and never sends a test email.** `doctor`
  also never connects.
- If you skip mail, the application captures outgoing mail to a local file in
  non-production and fails loudly if mail is required in production.

---

## K. Dry run

```
pnpm proteus install --dry-run [other flags…]
```

A dry run **writes nothing** — no database changes, no `.env` writes, no
`mkdir`, no migrations, no `prisma generate`, no tenant bootstrap, no provenance
file. It shows:

- the ordered plan and any point at which it would abort;
- a **redacted** preview of the environment changes;
- the exact role/database SQL it would run (password shown as `<redacted>`);
- a **real, read-only** difference against the permission catalog (would add /
  reactivate / deactivate / unchanged).

Steps whose effect cannot be simulated (`migrate deploy`, `generate`, the actual
`CREATE ROLE`/`CREATE DATABASE`, tenant provisioning, the provenance write) are
listed as `SKIPPED`.

---

## L. Doctor

```
pnpm proteus doctor
pnpm proteus doctor --json
```

`doctor` is **read-only** — it never migrates, generates, writes env, changes
the database, syncs permissions, creates directories, sends mail, or restarts
anything.

Each check reports `PASS`, `WARN`, or `FAIL`. The command exits non-zero only if
there is at least one `FAIL` (warnings do not fail it). `--json` emits a
machine-readable report for CI.

---

## M. First user / Tenant / OWNER

**The installer does not create login accounts.** Identity is owned by the
application's authentication (Better Auth).

The normal flow to create the first workspace and its owner:

1. Deploy and start the application.
2. The first person **signs up normally** through the application.
3. That person **verifies their email address**.
4. The operator runs:

   ```
   pnpm proteus workspace:create \
     --slug=<tenant-slug> \
     --name="<Tenant Name>" \
     --owner-email=<the verified email>
   ```

   (`tenant:bootstrap` is the same command under its older name — either works.)

5. The installer looks up that user, **requires that their email is verified**,
   then does exactly one of the following — never a raw database error:

   | Situation | Result |
   |---|---|
   | The workspace doesn't exist yet | Creates it, with that person as OWNER. |
   | It exists and that person is already OWNER | Nothing changes — a safe, repeatable no-op. Run this command again as many times as you like. |
   | It exists but has no OWNER (e.g. an earlier attempt was interrupted) | Asks you to confirm (`--yes` skips the prompt), then restores OWNER access for that person. |
   | It exists and someone **else** is already OWNER | Fails with a clear message — it will never silently reassign or add a second owner. |

Notes:

- There is **no authentication backdoor** — no installer-created user, no
  installer-set password.
- There is **no owner invitation** — and a normal invitation can never grant the
  OWNER role, by design.
- If the user does not exist or is not verified, the command fails with a clear
  message; sign up / verify and re-run.
- `.proteus/instance.json`'s `firstTenantBootstrapped` flag is just a
  convenience record for humans / `doctor` — the installer always checks the
  real database state, never that file, to decide what to do.

This is separate from **customer onboarding**: the installer prepares one
deployed instance; your product's normal signup flow creates customer users and
workspaces afterward.

---

## N. Safe re-runs / recovery

If `install` fails partway through:

- **Do not manually delete everything.** Nothing was rolled back, and nothing
  destructive was done.
- Read the reported failed step and the redacted error.
- Fix the underlying cause (a permission grant, a wrong URL, a full disk, …).
- Run `pnpm proteus install` again. It detects the real state of the system and
  resumes — completed steps become no-ops.

There is no automatic destructive rollback, and no "start over" command.

---

## O. Common warnings / troubleshooting

| Symptom | What it means / what to do |
|---|---|
| **"cannot connect" / PostgreSQL unreachable** | The database host/port is wrong or the server is down/firewalled. Fix connectivity; the installer changes nothing until it can connect. |
| **"non-empty and not a recognized Proteus schema" → abort** | The target database already has unrelated tables. Use an empty database, or one previously initialized by Proteus. |
| **"an .env file already exists"** | Re-run with `--update` to merge missing keys (existing values are preserved). |
| **migrate status: drift / failed migration → STOP** | The migration history does not match this Proteus release. Use an empty database or align the history manually; the installer will not force it. |
| **"prisma generate failed" → installation stops** | The client could not be generated (often a bad `DATABASE_URL` or an unreachable database at generate time). Fix it and re-run, or pass `--skip-generate` if your build does it. |
| **"storage root is not writable"** | The directory exists but the current user cannot write. Fix permissions/ownership. |
| **root storage-ownership warning** | You ran the installer as `root` but the app runs as another user. Verify ownership/permissions of the storage root for the app's user before starting it. |
| **"no SMTP configured"** | Mail was skipped. Fine for now in non-production; configure `SMTP_*` before relying on email in production. |
| **"Proteus core permissions missing/inactive"** | Run `pnpm proteus permissions:sync`. |
| **`workspace:create` (`tenant:bootstrap`) — user missing / not verified** | The owner must sign up and verify their email in the running app first, then re-run. |
| **`workspace:create` — "already has OWNER access for a different user"** | Someone else already owns that workspace. This is intentional — it never reassigns or adds a second owner automatically. Use a different `--slug`, or handle ownership change through normal product administration. |
| **"`pg` package is not installed"** | The optional PostgreSQL driver is needed for database creation and connectivity probes. Install it in the installer workspace: `pnpm --filter @proteus/installer add pg`. |
| **First sign-up fails with `INVALID_ORIGIN` through your reverse proxy, even though `doctor` passed** | Two known causes, check in this order. **(1) CyberPanel / OpenLiteSpeed:** that stack's custom OpenLiteSpeed build duplicates the `Origin` header on its way to Node, which Better Auth rejects. Proteus already supports this — set `PROTEUS_PROXY_COMPAT=cyberpanel-ols` in the app's environment and restart. See `docs/PROXY_COMPATIBILITY.md`. **(2) Any stack:** `BETTER_AUTH_URL` must be set to your app's exact public address — the same scheme + host (+ port, if not the default) a browser sends in its `Origin` header, with no trailing slash or path (e.g. `https://app.example.com`). It is validated as an absolute `http`/`https` URL at startup — an obviously malformed value fails loudly then, not on first sign-up. |

---

## P. Installation completion checklist

- `pnpm proteus doctor` reports no `FAIL`
- the database is reachable
- migrations are current (`migrate status` = up to date)
- the Prisma Client is usable
- the permission catalog is synchronized
- the storage root exists and is writable **by the application's runtime user**
- `BETTER_AUTH_URL` is the correct public URL
- mail is configured (if the application requires it)
- the first user has signed up and verified their email
- the first Tenant + OWNER are bootstrapped (if you want them now)
- `.proteus/instance.json` is present (provenance)
