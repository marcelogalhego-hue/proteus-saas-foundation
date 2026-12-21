# ADR-016 — Install / Bootstrap Foundation v1

Status: ACCEPTED
Amended: 2026-11-16 (§7 — supported Node range widened to 20–24; see the note in §7)
Date: 2026-09-08

## Context

`proteus-v0.1.0` (commit `3951a53`) is the release baseline used to initialize
the first consuming product (a pilot product). Before that, creating a new
Proteus-derived SaaS instance meant manually repeating fragile setup steps
(env, secrets, database, migrations, permission-catalog sync, storage, first
owner). Proteus needs a small, reusable operator tool that prepares the
**application** safely and repeatably — and that is explicitly **not** a VPS
provisioning system.

## Decision

### 1. Capability + placement — `tooling/installer` (`@proteus/installer`, bin `proteus`)

Operator/dev tooling that ORCHESTRATES already-sanctioned public/server APIs. It
lives in `tooling/` (ADR-001's dev/operator bucket — a sequencing addition to
that ADR's v0.0.1 list), **not** `packages/*` (the "reusable runtime capability"
namespace). **It must never be a runtime dependency of `apps/web`** or any
feature package. No general-purpose `@proteus/cli` package. Commands:
`proteus install`, `proteus doctor`, `proteus permissions:sync`,
`proteus tenant:bootstrap`.

### 2. Installer vs deployment — a hard boundary

**The installer MAY:** env + application secrets; DB connectivity validation
(or opt-in non-destructive app role/db creation); `prisma migrate deploy`;
`prisma generate`; permission-registry sync; local storage config; structural
mail validation; optional first Tenant/OWNER bootstrap; provenance; `doctor`.

**The installer MUST NOT:** DNS, Cloudflare, CyberPanel, OpenLiteSpeed,
nginx/Caddy/HAProxy, systemd, TLS, firewall, Linux package install, PostgreSQL
*server* install/upgrade, Node install, Docker, OS hardening, backups, CI/CD.
No infrastructure-provider assumptions in reusable installer code. Deployment
recipes are *documentation* (`docs/deployment/`), added per environment later.

### 3. `@proteus/database/installer` — a new allowlisted internal subpath

Lint-allowlisted to `@proteus/installer` ONLY (like `/system`, `/access`,
`/audit`, `/files`, `/invites`). It exposes ONLY thin wrappers over sanctioned
`SystemDataAccess` behavior (`runPermissionRegistrySync`,
`runProvisionTenantWithOwner`, `runBootstrapOwnerAccess`) plus read-only probes
(`findUserByEmail`, `readAllPermissionDefinitions`, `readAppliedMigrations`,
`pingDatabase`). **It contains NO PostgreSQL admin DDL.** `@proteus/database`
never imports `@proteus/installer` (acyclic).

### 4. DB-admin stays OUTSIDE `@proteus/database` (ADR-006)

`CREATE ROLE` / `CREATE DATABASE` and connectivity probes are `@proteus/installer`'s
responsibility, via the **`pg`** driver (an installer-scoped `optionalDependency`,
loaded with a dynamic string `import`). Lint bans `pg` everywhere except
`tooling/installer`. No `psql` / `createdb` / `createuser` subprocess. Reads use
bind parameters; the two `CREATE` DDL statements use identifiers validated
against `^[a-z][a-z0-9_]{0,62}$` and double-quoted, and a base64url password
(no escaping hazard). Every subprocess (`prisma`) uses `execFile` with an argv
ARRAY — never `sh -c` / `shell: true` / string interpolation.

### 5. Interactive + non-interactive — one normalized `InstallConfig`

Both supported. Interactive is a thin `node:readline/promises` prompt layer that
produces a `RawInput`; non-interactive builds the same `RawInput` from flags/env.
Both feed the single `assembleConfig(raw, env, repoRoot)` — no duplicated
validation/business logic. `--non-interactive` fails on any missing required
value (never prompts). Secrets come from **env** (`PROTEUS_INSTALL_ADMIN_DATABASE_URL`,
`SMTP_PASSWORD`, an optional pre-set `BETTER_AUTH_SECRET`), not argv.

### 6. Install phase order

`preflight → collect config → normalize/validate → plan → database → env write →
prisma migrate deploy → prisma generate → permission registry sync → storage
setup → mail structural validation → optional first Tenant/OWNER → provenance →
doctor`. Bad config fails BEFORE any mutation. The database exists (created or
validated) before its `DATABASE_URL` is written; the env is written before
migrations read it.

### 7. Preflight — read-only

Node in `>=20 <25` (amended 2026-11-16, was `>=20 <21`: Node 20 reached
end-of-life in April 2026 and Node 24 is the current LTS; the range lives in
`tooling/installer/src/preflight.ts` and matches root `engines.node`; `.nvmrc`
recommends 24); pnpm present; repo is Proteus-derived (`pnpm-workspace.yaml`,
`package.json`, `packages/database/prisma/schema/` — the Prisma schema folder,
per ADR-018); env dirs writable; app
URL valid; storage-root shape valid; provider supported (`local` only). No
system-package installation, no automatic remediation. Actionable failures.

### 8. `InstallConfig` — product-agnostic

`appUrl`, `environmentName`, `defaultLocale`, `db` (Mode A/B), `betterAuthSecret?`
(pre-set only), `smtp` or skip, `storageRoot`, `storageMaxBytes?`,
`inviteTtlHours?`, `inviteResendCooldownSeconds?`, `bootstrapTenant?
{ slug, name, ownerEmail }`, `registryPath?`. **No** branding, product roles,
product modules, or hardcoded product permissions.

### 9. Database — Mode B (default): use an existing database

The operator points the installer at an **existing** PostgreSQL database. Two
input forms, one result:

- a full `DATABASE_URL` (`--database-url` / `DATABASE_URL` env) — the primary
  form for non-interactive / CI, always supported; **or**
- **friendly split fields** so the human operator never has to compose a URL by
  hand. Interactively: `Host [localhost]` → `Port [5432]` → `Database name` →
  `Database user` → `Database password` (terminal echo disabled) → `SSL [auto]`.
  The installer assembles the `DATABASE_URL` internally with the existing
  URL-encoding logic (`buildDatabaseUrl`); an empty password omits the `:`
  (peer/trust auth). `SSL "auto"` resolves to `disable` for a local connection
  and `require` for a remote host — the `pg` driver has no opportunistic-TLS
  behavior (`prefer` behaves identically to `require`: it fails hard if the
  server doesn't support TLS), so `disable` is the only coherent default for a
  local PostgreSQL, which typically has no TLS configured at all (`disable` /
  `prefer` / `require` / `verify-ca` / `verify-full` override explicitly). The
  split‑field password
  comes from the interactive prompt or `PROTEUS_DB_PASSWORD` / `PGPASSWORD` —
  **never a command-line flag**. The equivalent non-interactive split flags
  (`--db-host`, `--db-port`, `--db-name`, `--db-user`) are accepted but not
  required. This is generic PostgreSQL — **no** CyberPanel / pgAdmin / hosting-
  provider assumption anywhere in installer logic; the database may have been
  created by anything.

Then: validate URL shape; connect; `SELECT 1`; check `is_superuser` (WARN if
`on`) and `has_schema_privilege(current_user,'public','CREATE')`; classify the
schema by its `public` tables: **empty** / **proteus** (only known Proteus
tables) / **foreign** (any other table). A **foreign, non-empty** database →
**ABORT** (no `--allow-existing-nonempty` in v1). Nothing is created or changed.
Split-field values (host/port/name/user/password) are held only long enough to
build the `DATABASE_URL`, which is written solely to the canonical env files and
never printed with credentials.

### 10. Database — Mode A (opt-in `--create-database`): non-destructive

Requires a separate admin connection (`--admin-database-url` /
`PROTEUS_INSTALL_ADMIN_DATABASE_URL`; admin creds are MEMORY-ONLY, never
persisted, never logged, redacted from errors). It MAY: create the app role if
absent; create the app database (owner = app role) if absent; `REVOKE ALL … FROM
PUBLIC` + `GRANT CONNECT, TEMPORARY`. It NEVER: `DROP` role/database, `ALTER` an
existing role's password, recreate an existing database, `TRUNCATE`, or reset.
An existing role/database is detected and **preserved**.

### 11. App DB role privileges

If created: `LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION
NOBYPASSRLS`, owner of its own database, no privileges on unrelated databases.
(No `CREATEDB` — so `prisma migrate dev` fails `P3014`, the desired guard.)
`doctor` WARNs if the app role is superuser / `CREATEROLE` / `CREATEDB` /
`BYPASSRLS`.

### 12. Identifiers

`db-name` / `db-role` must match `^[a-z][a-z0-9_]{0,62}$` (rejected otherwise).
No arbitrary SQL identifiers; DDL identifiers are double-quoted after validation;
all reads parameterized; no shell interpolation.

### 13. App role password (Mode A)

`crypto.randomBytes(24).toString("base64url")` (~192 bits, URL-safe). NEVER
printed. Written directly into the constructed `DATABASE_URL`. If the role
already exists, the password is **not** generated/changed — the installer
reports "role preserved" and requires a full `DATABASE_URL` instead.

### 14. Env files — canonical split KEPT

Targets: `packages/database/.env` (`DATABASE_URL` for Prisma) and `apps/web/.env`
(`DATABASE_URL` + `BETTER_AUTH_*` + `PROTEUS_STORAGE_*` [+ `PROTEUS_INVITE_*`,
SMTP if given]). **No new root `.env` architecture.** Missing file → may create
after a gate. Existing file → **refuse unless `--update`**; with `--update`,
**merge missing keys only** — an existing key is preserved (a differing value is
a WARN, left as-is), a same value is a no-op. Atomic (temp → `fsync` → rename),
mode `0o600`, with a timestamped `.bak` of any pre-existing file. Secret values
are never printed (a redacted plan preview is shown).

### 15. `BETTER_AUTH_SECRET`

Absent → `crypto.randomBytes(48).toString("base64url")` (~384 bits). Present →
**preserved exactly**. The installer never reads, prints, or rotates an existing
secret. No secret-rotation command in v1.

### 16. `BETTER_AUTH_URL`

One canonical origin (`appUrl`): absolute URL, `https` in production (`http`
only for localhost), no path/query/fragment, trailing slash normalized. Sets
`BETTER_AUTH_URL` and nothing else. **No `APP_PUBLIC_URL` in v1.**

### 17. `DATABASE_URL`

Mode A: constructed `postgresql://<role>:<encodeURIComponent(pw)>@<host>:<port>/<db>?schema=public&sslmode=<mode>`
(`disable` for localhost, `require` remote — see §9 for why `disable`, not
`prefer`; `--sslmode` overrides), written to
BOTH env files. Mode B: parsed for validity, connectivity checked; credentials
never surface (errors run through `redact()`).

### 18. Mail

Collect SMTP fields or **skip**. **Structural validation only** — if `SMTP_HOST`
is set, `SMTP_FROM` must be set; port a valid integer (mirrors `getMailEnv()`).
The installer NEVER opens an SMTP connection and NEVER sends a message.
`proteus mail:test` is **deferred** from v1. `doctor` does not connect to SMTP.

### 19. Storage + root / runtime-user ownership

`local` only. Write `PROTEUS_STORAGE_PROVIDER=local` + a validated absolute
`PROTEUS_STORAGE_LOCAL_ROOT` (`PROTEUS_STORAGE_MAX_BYTES` only if given). The
root must be absolute, outside the repo, and outside obvious web-served
directories (`public`, `public_html`, `www`, `htdocs`, `static`, `dist`,
`build`); its parent must be writable. The installer MAY `mkdir` it (mode
`0o750`) behind a gate. No S3/R2/MinIO.

**Root vs application runtime user.** The installer may be executed as `root`
while the application process runs as a different Linux user; a directory
created by root (`root:root`, `0o750`) would then not be writable by that user.
For v1 the installer:

- **does NOT `chown`** or otherwise mutate ownership, and has no Linux-user
  management (`runningAsRoot(getuid)` is a small injectable detection helper —
  `process.getuid?.() === 0`, `false` where unavailable);
- when storage is created/configured **and** it is running as root, emits a
  clear **WARN** that the application's runtime user must have read/write access
  and that ownership/permissions must be verified (or the installer run as that
  user);
- in `doctor`, when running as root, **downgrades an otherwise‑PASS storage
  check to WARN** — root's own `fs.access` result does **not** prove the
  application's runtime user can write there;
- documents (in `docs/INSTALLATION.md`) that the installer should preferably be
  run as the application runtime user, or ownership verified before starting the
  application.

**`--app-user`** (record the runtime user so writability can be checked
precisely) is **PLANNED / backlog — not implemented in v1.**

### 20. Invites config

No prompt by default. `--invite-ttl-hours` (1–720) / `--invite-resend-cooldown-seconds`
(0–3600) write the two vars if given; otherwise `getInviteEnv()`'s defaults
(72 h / 60 s) apply.

### 21. Migrations

`pnpm --filter @proteus/database exec prisma migrate deploy` (argv array).
**NEVER** `migrate dev` / `db push` / `migrate reset` / `migrate resolve
--force`. `prisma migrate status` runs first and is classified:
`up-to-date` → skip; `pending` → deploy (gated); `not-initialized` → deploy;
`drift-or-failed` / unrecognized → **STOP** (print the raw redacted output, no
`resolve`/`--force`). A `deploy` failure → STOP, print the redacted error,
**no destructive rollback**, re-run to resume.

### 22. Prisma generate — FAIL-CLOSED

`pnpm --filter @proteus/database exec prisma generate` after migrations. **If it
fails the installation STOPS** (fail-closed) — failed step = `generate`, redacted
error, list of completed steps, no rollback, "fix and re-run" (the existing
forward-recovery model). *Exception:* when the operator explicitly passed
`--skip-generate`, the step is intentionally skipped and is **not** a failure
(logged `generate: skipped (--skip-generate)`). `doctor` NEVER generates; it
detects a stale/missing client (`pingDatabase` + `readAppliedMigrations` via the
generated client) and WARNs.

### 23. Permission registry

The installer ALWAYS composes the three Proteus-core descriptor lists —
`PROTEUS_ACCESS_PERMISSIONS` (`@proteus/access`), `PROTEUS_AUDIT_PERMISSIONS`
(`@proteus/audit`), `PROTEUS_INVITE_PERMISSIONS` (`@proteus/invites`). No
aggregate product registry is hardcoded. It OPTIONALLY loads a project
entrypoint (`proteus.registry.mjs` at the repo root, or `--registry <path>`)
exporting `productPermissions: PermissionDescriptor[]`, composes it via
`buildPermissionRegistry([...])` (rejects malformed ids / duplicates / namespace
mismatches / the reserved `proteus` namespace), and syncs the flat entry list
through `syncPermissionRegistry(entries, systemContext)` (ADR-012 §13 — a deploy
step, **never** on app boot). `systemContext` = `{ actor: { kind: "service", id:
"proteus-installer" }, reason, correlationId }`. Standalone: `proteus
permissions:sync`. No product strings in installer source.

### 24. `--dry-run` — the semantic contract (preview, never mutation)

`--dry-run` seeds derived defaults so it does not interrogate, collects only what
it must, then prints the **Review screen** (§31) and stops with `Dry run — no
changes will be made.`

**A dry run MAY:** compile the installer's own code once (a one-time local build,
no database — §35); connect to the database **read-only** (`SELECT 1`, catalog
inspection, `prisma migrate status`, the `permission_definition` read for the
`would add / reactivate / deactivate / unchanged` diff); and read existing `.env`
files. With `--advanced` it also previews the redacted env diff and the Mode-A
DDL (`PASSWORD '<redacted>'`).

The `permission_definition` diff is real and read-only **only in Mode B**
(existing database), where a concrete, already-usable `DATABASE_URL` exists —
`@proteus/database`'s Prisma client reads `process.env.DATABASE_URL` once, with
no dotenv loading or datasource override of its own, so the process env is set
to the in-memory URL for the duration of that one call and restored
immediately after (nothing is ever written to disk). In Mode A (create) the
application database/login do not exist yet, so this diff is reported as
"not available yet" without attempting a connection. Either way, a check that
cannot be performed safely is reported as a clean, operator-friendly
skipped/unavailable message — never a raw driver/ORM error.

**A dry run MUST NOT:** create or alter PostgreSQL roles, databases, grants, or
schema; run `migrate deploy`; run `prisma generate` as an install step; write,
back up, or delete any file; create a directory; bootstrap a tenant/owner;
connect to or send mail; or restart anything.

`--yes` never overrides `--dry-run`. A failed read-only database check does not
stop a dry run — it is shown as a note and the preview still renders.

### 25. First Tenant / OWNER — optional, default OFF

The installer **NEVER** creates a Better Auth user, **NEVER** issues an OWNER
invite, and **NEVER** weakens Invites' OWNER restrictions. Flow: the operator
deploys the app → a person signs up through normal Auth → verifies their email →
the operator runs `proteus workspace:create --slug … --name … --owner-email …`
(canonical command; `tenant:bootstrap` is the technical alias — this is
installer/operator bootstrap for the **first** workspace only, not ongoing
customer onboarding — §27). The installer resolves the `User` by email
(`findUserByEmail`), **requires `emailVerified === true`**, then uses the
sanctioned, audited control plane (`provisionTenantWithOwnerAccess` for a new
tenant, `bootstrapTenantOwnerAccess` for an existing tenant without a valid
OWNER). Missing / unverified user → FAIL with an actionable message.

### 26. Existing tenant — idempotent (real production behavior, not test-only)

The installer decides which of four cases applies via
`@proteus/database/installer`'s `findTenantBootstrapState(slug)` — a narrow,
read-only lookup wired into **both** real callers (`cmdInstall`'s optional
bootstrap step and `cmdTenantBootstrap` / `workspace:create`), not merely
available to tests. It reports: the tenant is absent; or, if present, which
user(s) — if any — currently hold **valid OWNER access**. **Valid OWNER access**
is not "a Role row exists" — it is what `resolveTenantContext` actually
requires to make the tenant usable for that user: an **ACTIVE**
`TenantMembership` **AND** an OWNER `RoleAssignment`, together.

- **A — slug absent.** Provision a complete new tenant (Tenant + ACTIVE owner
  membership + OWNER role + assignment + `SystemAuditEvent`s), unchanged from
  §25, now reached only after the real lookup confirms absence.
- **B — the supplied (verified) user already has valid OWNER access.** Clean,
  idempotent **no-op**: exits successfully, mutates nothing (no Tenant /
  Membership / Role / RoleAssignment write, no additional durable
  `SystemAuditEvent` — a repeated successful invocation leaves durable state
  byte-for-byte unchanged), and tells the operator plainly that the workspace
  already has the requested OWNER access.
- **C — the tenant exists with no valid owner ("ownerless").** Requires
  explicit confirmation unless `--yes` is supplied (`cmdTenantBootstrap`
  prompts; `cmdInstall` treats its own single up-front Review-screen consent,
  §31, as covering this — never a second prompt mid-run). On confirmation,
  **restores a COMPLETE, usable OWNER state**: an ACTIVE `TenantMembership`
  AND the OWNER role/assignment for the supplied user — additively (it reuses
  whatever of these already exists rather than re-creating it, so a documented
  retry never hits a raw uniqueness violation), atomically (one transaction;
  the tenant ends up either fully repaired or in its original state — no
  partial repair), with the existing `proteus.access.owner.bootstrapped`
  `SystemAuditEvent` recorded. It **fails closed** with a clear diagnostic —
  changing nothing — rather than guessing, when the target user already has a
  non-ACTIVE (e.g. `REVOKED`) membership in this tenant, or when a role keyed
  `"owner"` exists but is not the built-in OWNER shape.
- **D — a DIFFERENT user already has valid OWNER access.** Explicit,
  operator-facing **conflict** (`workspace "<slug>" already has OWNER access
  for a different user`) — no database mutation, no raw uniqueness error, no
  automatic owner change, no implicit second owner, no durable audit event for
  the rejected attempt. A supported owner-transfer / multi-owner workflow is
  normal product/platform administration, not first-workspace bootstrap.

No destructive tenant changes in any case. `.proteus/instance.json`'s
`firstTenantBootstrapped` (§28) is set `true` after A, B, or a confirmed C —
**advisory only**, never consulted to decide any of the above; the real
database state via `findTenantBootstrapState` is always authoritative.

### 27. Installer vs customer onboarding

**Installer** prepares ONE deployed application instance. **Product onboarding**
creates customer users/Tenants during normal SaaS operation. The installer is
not the customer signup system. Documented in `ARCHITECTURE.md` and
`docs/PRODUCT_CAPABILITIES.md`.

### 28. Provenance — runtime installation provenance

`.proteus/instance.json` — advisory ONLY, NEVER trusted for idempotency
decisions, NEVER contains a secret, `.proteus/` gitignored. It records **how/when
THIS instance was installed** and keeps three concerns cleanly separated
(refined by ADR-017 §10-§11):

- **`schemaVersion`** — `2` (see below).
- **Installer identity** — `installerVersion` (the value `proteus --version`
  prints) and `installerBuild` (`{ release, commit }` — the Proteus release the
  installer *package* was cut at: `proteus-v0.1.0` / `3951a53`). These describe
  the **tool**, never a product's source.
- **`source`** — a COPY of the product's source provenance
  (`{ proteusCommit, proteusRelease, proteusRef, templateManifestVersion,
  origin }`), resolved on each run by `resolveSourceProvenance()` from, in order:
  a valid `proteus.source.json` at the project root (`origin: "source-file"` —
  authoritative, ADR-017); else, only when this is a raw Proteus source tree
  (root `package.json` name unchanged), live read-only Git (`origin: "git"`,
  exact HEAD SHA, release tag only when HEAD *is* that tag); else `origin:
  "unknown"` with all fields `null`. **Installer build constants are never
  substituted for these.** A present-but-malformed `proteus.source.json` yields
  `origin: "unknown"` + a WARN — never invented provenance, never a fall-through
  to the product's own Git.
- **Runtime fields** — `installedAt` (preserved across re-runs), `lastRunAt`,
  `node`, `environmentName`, `appUrl`, `databaseName`, `databaseHost` (host:port,
  never a credential URL), `storageProvider`, `storageRoot`,
  `migrationsAppliedThrough`, `firstTenantBootstrapped`.

**`schemaVersion` 1 → 2:** v1 wrote `proteusRelease` / `proteusCommit` at the top
level from installer baked constants — conflating installer identity with source
provenance. v2 moves source provenance into `source` (resolved as above) and puts
the build constants under `installerBuild`. A v1 file is re-written to v2 on the
next `proteus install`; `doctor` flags a v1 file as legacy.

### 29. `proteus doctor` — read-only

Never migrates, generates, writes env, changes the DB, syncs permissions,
creates dirs, sends mail, or restarts anything. Checks (PASS / WARN / FAIL):
Node/pnpm/workspace; env files; `BETTER_AUTH_SECRET` length; `BETTER_AUTH_URL`;
`DATABASE_URL`; storage path (exists/writable/not-world-writable); mail
structural; invite config ranges; `prisma migrate status`; (with a client)
`SELECT 1`, Proteus-core permission ids active, latest applied migration;
provenance display. Exit non-zero only when a FAIL exists. `--json` supported.

### 30. Idempotency — real system state is authoritative

Every step: detect the real state → `run` / `noop` / `confirm` / `abort`. The
provenance file is NOT consulted for decisions. **No install-state journal.**
No destructive "start over" — a `proteus reset` would be a separate, explicitly
dangerous command (out of v1).

### 31. Confirmation — one Review screen, one consent (Operator Installation Experience V1)

**Interactive:** the installer collects configuration in five semantic sections
(application, database, file storage, email, first workspace), then renders a
**Review screen** — the complete plan built from the real config + detected state
+ step plan, with **no secrets and no internal vocabulary** (no `Prisma`,
`Turbo`, `tsc`, `packages/*/.env`, `DATABASE_URL`, `sslmode`, permission-registry
internals) — and asks **once**: `Proceed? [y/N]`. After `y`, execution runs to
completion with **no further per-step prompts**. If the plan contains an ABORT
condition, no `Proceed?` is offered.

**Non-interactive:** unchanged safety — the per-step gate flags
(`--create-database`, `--write-env`, `--run-migrations`, `--create-storage-dir`,
`--bootstrap-tenant`) or `--yes` are still required, and `--yes` never overrides
`--dry-run`.

**Derived defaults (ASK ONCE · DERIVE WHEN SAFE · ALLOW OVERRIDE):**
`deriveDefaults(repoRoot)` reads `proteus.source.json` + `package.json` and seeds
the app name, slug, `<slug>` database name, `<slug>_app` application login,
`<slug>_installer` bootstrap-login default, workspace name/slug, `production`
environment, `en-US` locale, `localhost:5432`, and a validated storage-folder
path. The operator accepts each with Enter or overrides it.

**`--advanced`** (interactive only) exposes the technical prompts that do not
belong in the default flow: SSL mode, environment name, pasting a full
`DATABASE_URL`, and the admin database name. The equivalent flags / environment
variables always work regardless of `--advanced`.

### 31a. Database UX — semantic prompts, deterministic bootstrap role

The interactive installer **never asks the operator to compose a `postgresql://…`
URL.** It asks host / port / login / password (hidden) and builds the connection
string internally with `buildDatabaseUrl`.

**Mode A (create) uses the deterministic bootstrap-role strategy.** There is **no
peer-auth / `sudo` / `psql` auto-attempt.** The operator runs one documented
one-time command as a PostgreSQL superuser:

```
CREATE ROLE <slug>_installer LOGIN PASSWORD '<pw>' CREATEDB CREATEROLE NOSUPERUSER;
```

then gives that login + password to the installer (interactively, or via
`PROTEUS_INSTALL_ADMIN_USER` / `PROTEUS_INSTALL_ADMIN_PASSWORD` /
`PROTEUS_INSTALL_ADMIN_HOST` / `PROTEUS_INSTALL_ADMIN_PORT` /
`PROTEUS_INSTALL_ADMIN_DB`, or a full `--admin-database-url`). **Passwords are
never CLI flags.** The role name is not hard-coded to `proteus_installer`. After
a successful install the summary tells the operator the bootstrap login may be
dropped; the application always runs as `<slug>_app`.

### 31b. Pre-mutation database checks

Before the Review screen and before any mutation, `detectState` verifies the
database: **reachable** vs **authentication failure** vs (Mode A) **admin login
lacks `CREATEDB` / `CREATEROLE`** vs the existing-database classification. A
failure stops with an operator-facing message (what failed / what to do next — the
exact `ALTER ROLE …` for the privilege case / "safe to re-run: yes") and
**nothing is changed**. (A `--dry-run` continues past a failed database check so
the operator still gets the preview.)

### 31c. Mode A partial-failure recovery

When Mode A creates the application role, its **generated password is written to
the canonical env files immediately** (0600), before any fallible step. A re-run
after a later failure reads the connection back from `packages/database/.env` and
resumes.

If the application role pre-exists and no password is known and none is saved,
the installer stops with an operator-facing recovery path whose **safe/default action
is to recover or reset the password for that existing application login** and
re-run choosing "use a database you already created". Removing the role is
documented only as an **advanced/destructive alternative**, to be done by an
admin **after verifying the role is disposable and has no dependencies**. The
installer **never** runs `ALTER … PASSWORD` or `DROP ROLE` — forward-only,
zero automatic destructive action. This does not weaken secret handling — a
generated password only ever lives in the 0600 env file it was always destined
for.

### 32. Redaction

One central `redact()` over ALL stdout/stderr/log — including child-process
(`prisma`, `pg`) error text. Masks credential-bearing URLs and any
`*SECRET*` / `*PASSWORD*` / `*TOKEN*` / `*_KEY` / `DATABASE_URL` /
`ADMIN_DATABASE_URL` key/value. NEVER prints the app-DB password, admin
password, `BETTER_AUTH_SECRET`, `SMTP_PASSWORD`, or a full credential URL. The
final summary is allowlist-based (URL, DB name/host/role, storage provider/root,
migration status, permission-sync counts, tenant outcome).

### 33. Failure / recovery — idempotent forward recovery

On any step failure: stop; report completed steps + the failed step + the
redacted underlying error + the exact safe re-run; exit non-zero. **No
destructive rollback** (a created DB/role/dir/env stays). Re-running `proteus
install` detects completed steps and resumes.

### 34. No DB schema change

Install Foundation v1 requires **no Prisma schema change and no new migration**.
It ships **no** install-state table. `@proteus/database` gains only two new
non-schema TypeScript modules (`installer-support.ts`, `installer.ts`) and a
`./installer` export.

### 35. `proteus` is a build-free bootstrap that self-prepares its compiled closure

`tooling/installer/dist/**` is git-ignored and excluded by `proteus create`
(ADR-017), so a freshly created product tree has installer **source** but no
compiled CLI, and every `@proteus/*` package resolves only through its
`./dist/**` entrypoint. If the `bin` pointed at `dist/cli.js`, `pnpm install`
would fail to link the `proteus` executable and the command would arrive broken.

The `@proteus/installer` **`bin.proteus` points at a committed, dependency-free
`bin/proteus.mjs`** (Node built-ins only, no `@proteus/*` imports, never
connects to PostgreSQL — the same spirit as `create.mjs`). It:

- answers `create` / `--version` / `--help` / `prepare` **build-free** (`create`
  delegates straight to `create.mjs`);
- for any other command, if the installer's compiled `@proteus` closure
  (`{config, mail, database, auth, tenancy, access, audit, invites}` + the
  installer itself) is absent, compiles it **once**, transparently, via
  `turbo run build --filter=@proteus/installer...` (topological order derived
  from the workspace graph — the bootstrap hard-codes no build order), then
  dispatches to `dist/cli.js`. `pnpm --filter "@proteus/installer..." run build`
  is the fallback. `proteus prepare` runs this explicitly.

This is **TypeScript/codegen compilation only**. `@proteus/database`'s build runs
`prisma generate` **before** `tsc` (its `@prisma/client` type imports resolve
only through the generated client) — `prisma generate` reads the schema file,
never the database. The installer's own **fail-closed `prisma generate` step
(§22)** against the finalized instance environment is unchanged and remains the
explicit instance step; `--skip-generate` still applies there. No large build
runs during `pnpm install`; the one-time compile happens on first `proteus` use
and is announced on stderr.

## Risks / backlog

- **A. `mail:test`** deferred — the only path that would ever send a real email
  is intentionally not shipped.
- **B. `pg` is an `optionalDependency`** loaded dynamically; on a host without
  it, Mode A and connectivity probes fail with an actionable "install pg"
  message. The pilot product's install adds it explicitly.
- **C. No admin-DDL rollback** — Mode A never drops anything; a partly-created
  DB/role is reused on re-run.
- **D. `proteus reset`** (a loud, gated, data-deleting command) is a possible
  future addition; not in v1.
- **E. Upgrade manager** — provenance records the baseline; a Proteus→Proteus
  upgrade tool is future work.
- **F. Deployment recipes** — `docs/deployment/` is a stub; per-environment
  recipes (generic-linux, cyberpanel-openlitespeed, docker-compose) are future
  documentation, no automation.
- **G. Multi-target env** — the installer writes the two canonical files; a repo
  with a different env layout needs `--update` and/or manual steps.
- **H. Runtime-user storage ownership** — the installer WARNs when run as root
  but does not `chown`; the operator must verify ownership/permissions, or run
  the installer as the application's runtime user. `--app-user` (precise
  writability check) is PLANNED / backlog.
- **I. User-facing manual** — `docs/INSTALLATION.md` is the operational guide
  for operators; it must be kept in sync with the installer's behavior (this
  ADR remains the architectural authority).

## Consequences

### Positive

- A new Proteus-derived instance is prepared with one command, safely and
  repeatably; re-runs converge with no destructive action.
- DB-admin, `pg`, and the installer stay out of the application's runtime graph.
- The permission catalog is synced as an explicit deploy step, never on boot.
- `doctor` gives a fast, read-only, CI-friendly health signal.

### Negative / Trade-offs

- A new top-level `tooling/installer` entry and an 8th allowlisted
  `@proteus/database/*` subpath.
- `pg` (optional) is a new dependency, installer-scoped.
- Mode A needs an admin connection the operator must provide out-of-band.
- The installer is not atomic across DB + FS + Prisma (forward recovery, not
  rollback).

## Invariants

- `@proteus/installer` is operator tooling — never a runtime dependency of
  `apps/web` or any feature package. `pg` and `@proteus/database/installer` are
  used only by `@proteus/installer` (lint-enforced).
- No PostgreSQL admin DDL in `@proteus/database`; `CREATE ROLE`/`CREATE DATABASE`
  are the installer's, via `pg`, and are NON-destructive (no DROP/ALTER-password/
  recreate/TRUNCATE).
- The installer never runs `prisma migrate dev` / `db push` / `migrate reset` /
  `migrate resolve --force`; only `migrate deploy` / `migrate status` /
  `generate`, each with an argv array.
- The installer never creates a Better Auth user, never issues an OWNER invite,
  and never weakens Invites' OWNER restrictions; the first OWNER is an existing
  `emailVerified` user attached via the audited `SystemDataAccess` control plane.
- An existing `.env` key / DB / role is never silently overwritten; env writes
  are atomic, `0o600`, backed up.
- `BETTER_AUTH_SECRET` is generated only if absent and never rotated by the
  installer.
- Secrets never reach stdout/stderr/log; the final summary is allowlist-based.
- `--dry-run` writes nothing anywhere; its permission diff is a real read-only
  catalog comparison.
- Idempotency is decided from real system state, not `.proteus/instance.json`;
  there is no install-state journal.
- Install Foundation v1 makes no Prisma schema change and adds no migration.
- `@proteus/installer`'s `bin` is a committed, dependency-free `bin/proteus.mjs`
  (never `dist/cli.js`); it self-prepares the compiled `@proteus` closure once
  via the workspace build graph (no hard-coded build order) and dispatches. This
  compile is codegen only (`prisma generate` from the schema, not the database);
  the fail-closed instance `prisma generate` step (§22) is unchanged. The bin is a
  pure entry point — no `process.argv[1]` / main-module equality guard (that
  broke `pnpm proteus` under pnpm's symlinked `.bin` shim); helpers live in
  `bin/bootstrap-lib.mjs`. Preparation is quiet by default (`Preparing … / ✓
  Installer ready`); `--verbose` / `PROTEUS_VERBOSE=1` shows the full build log; a
  failure prints operator-facing guidance (never a maintainer build command) and, on
  `--verbose`, the captured output.
- The interactive installer asks semantic questions about the operator's application
  and infrastructure only — never a `postgresql://…` URL, never SSL-mode jargon,
  never internal file paths — shows one secret-free **Review screen**, and takes
  **one** `Proceed?` consent; after which no per-step prompts. Mode A uses a
  deterministic, operator-created bootstrap login (`<slug>_installer`,
  `CREATEDB CREATEROLE NOSUPERUSER`); Proteus never runs `sudo` / `psql` /
  `pg_hba` edits. A Mode-A generated app-role password is persisted to the 0600
  env file immediately so a partial-install re-run recovers. Every operator-facing
  error states what failed / what to do next / whether it is safe to re-run.

## Agent Guidance

- Use `@proteus/installer`'s CLI (`proteus install|doctor|permissions:sync|
  tenant:bootstrap`) — do not re-implement its steps ad hoc.
- Never add DB-admin DDL to `@proteus/database`; never import `pg` or
  `@proteus/database/installer` outside `tooling/installer`.
- Never make the installer send email, run `migrate dev`, create a Better Auth
  user, issue an OWNER invite, or perform a destructive DB/FS operation.
- Do not run the installer's real `prisma` / `pg` /
  first-tenant / permission-write paths without explicit per-command
  authorization; unit tests mock every one of them.
- Do not add VPS/DNS/TLS/reverse-proxy/Docker automation to the installer — that
  is deployment documentation, per environment.

## Validation

- Focused `node:test` (all mocked — no real DB / Prisma / pg / network):
  `@proteus/installer` — **62/62** (config normalization + URL/identifier/slug
  validation + secret generation + redaction + plan; env parse/merge-missing/
  no-op/conflict/atomic/`0o600`/backup + redacted preview; Mode-B classification
  and Mode-A plan/apply with a fake `PgConnector` — existing role/db preserved,
  foreign DB abort, NO `DROP`/`TRUNCATE`, safe quoting, password never in the
  plan, URL credential encoding incl. empty-password form; **friendly
  split-field existing-DB input** — host defaults `localhost`, port `5432`,
  `SSL auto` → disable(local)/require(remote), split fields build the
  `DATABASE_URL` internally, password from `PROTEUS_DB_PASSWORD`/`PGPASSWORD`
  (there is no `--db-password` flag), full `DATABASE_URL` unchanged,
  `collectInteractive` fills the fields + reads the password via `secret()`;
  `classifyMigrateStatus` + the runner always gets an argv array + redacted
  output; **`prisma generate` fail-closed** — success continues, failure →
  `cmdInstall` STOP (`FAILED at step "generate"`, redacted, no rollback),
  `--skip-generate` → skipped without failure; **root/runtime-user** —
  `runningAsRoot(getuid)` seam, `cmdInstall` emits the storage-ownership WARN
  when root, `doctor` downgrades an otherwise-PASS storage check to WARN when
  root, and a scan proves no `chown`/`setuid`/`setgid` anywhere in the built
  output; core-registry composition + project registry loading +
  reserved-namespace/duplicate/malformed rejection + read-only `diffCatalog`;
  storage-root rejection of relative/repo/web-root paths + `inspectStorageRoot`;
  first-tenant with a fake `InstallerDb` — missing/unverified user → fail,
  verified → control-plane provision with **no** user-insert / invite call,
  idempotent existing-tenant; `doctor` PASS/WARN/FAIL + `--json` + never mutates
  + only `migrate status` subprocess; `cmdInstall --dry-run --non-interactive`
  makes no writes and prints the banner; CLI parse + unknown-flag detection +
  help; `README.md` points to `docs/INSTALLATION.md`). `@proteus/database`
  schema-invariant 6/6 (unchanged); `dist/installer.js` barrel resolves without
  opening a DB connection.
- Scoped `tsc --noEmit` + `eslint` for `@proteus/installer` and
  `@proteus/database` clean.
- **NOT executed during implementation (ADR-016 §22, root `AGENTS.md`):** any real
  `prisma generate` / `prisma migrate deploy` / `prisma migrate status` /
  `CREATE ROLE` / `CREATE DATABASE` / first-tenant bootstrap / permission-catalog
  write / end-to-end installer run. The first real end-to-end run is the
  pilot product installation, in a separate task, with explicit step-by-step
  operator authorization.

## References

- [ADR-001](ADR-001-monorepo-topology.md) — Monorepo Topology (tooling bucket).
- [ADR-006](ADR-006-prisma-data-access.md) — Prisma Data-Access Strategy
  (DB-admin stays out of `@proteus/database`).
- [ADR-004](ADR-004-better-auth-boundary.md) — Better Auth Boundary (no auth
  backdoor for the first OWNER).
- [ADR-011](ADR-011-tenancy-foundation-v1.md), [ADR-012](ADR-012-access-rbac-foundation-v1.md)
  — `SystemDataAccess`, `provisionTenantWithOwnerAccess`, `syncPermissionRegistry`.
- [ADR-013](ADR-013-audit-event-log-foundation-v1.md),
  [ADR-014](ADR-014-files-storage-foundation-v1.md),
  [ADR-015](ADR-015-invites-foundation-v1.md) — the foundations whose config the
  installer prepares.
- Future ADR (not written): *Proteus Upgrade Manager*.
- **`docs/INSTALLATION.md`** — the user-facing operational guide for operators
  (this ADR is the architectural authority; that document is the how-to).
- `tooling/installer/AGENTS.md`, `packages/database/AGENTS.md`,
  `docs/deployment/README.md`, `docs/PRODUCT_CAPABILITIES.md`, `README.md`.
