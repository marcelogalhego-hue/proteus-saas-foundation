# tooling/installer — Scoped Instructions

Read the root `AGENTS.md` first. This file only adds what is specific to this boundary. Full rationale: [ADR-016](../../docs/adr/ADR-016-install-bootstrap-foundation-v1.md) (Install / Bootstrap Foundation v1 — the authoritative detail).

## What's built (Install / Bootstrap Foundation v1)

`@proteus/installer` — an operator/dev CLI (`bin: proteus`) that prepares one Proteus-derived **application** instance. Commands: `proteus install`, `proteus doctor`, `proteus permissions:sync`, `proteus tenant:bootstrap`.

- `src/config.ts` — the single normalized `InstallConfig`, pure validators (replicated from `@proteus/config`'s server validators, which are `import "server-only"` and can't load in a plain-Node CLI), and `parseCli` (`node:util` `parseArgs` — no external CLI framework).
- `src/env.ts` — `.env` parse / merge-missing-only / atomic write (`0o600`) / backup. Canonical split KEPT: `packages/database/.env` (Prisma) + `apps/web/.env` (app).
- `src/db.ts` — `pg`-based Mode A (opt-in `CREATE ROLE`/`CREATE DATABASE`, NON-destructive) + Mode B (validate an existing DB — a full `DATABASE_URL`, or **friendly split fields** host/port/name/user/password/ssl that `assembleConfig` assembles into a URL via `buildDatabaseUrl`). `pg` is a dynamic string `import` (optional dep). `PgConnector` is injectable for tests.
- `src/platform.ts` — `runningAsRoot(getuid)` detection (injectable) + the root storage-ownership WARN text. NO `chown`, NO Linux-user management. `--app-user` is PLANNED/backlog.
- `src/prisma.ts` — `migrate status` / `migrate deploy` / `generate` via an injectable `execFile`-style runner (argv array, `shell: false`). NEVER `migrate dev` / `db push` / `migrate reset` / `resolve --force`.
- `src/permissions.ts` — composes `PROTEUS_ACCESS_PERMISSIONS` + `PROTEUS_AUDIT_PERMISSIONS` + `PROTEUS_INVITE_PERMISSIONS` (+ an optional `proteus.registry.mjs` project entrypoint) and diffs / syncs the catalog.
- `src/storage.ts`, `src/tenant.ts`, `src/provenance.ts`, `src/preflight.ts`, `src/plan.ts`, `src/doctor.ts`, `src/prompts.ts`, `src/redact.ts`, `src/secrets.ts`, `src/commands.ts`, `src/cli.ts`.
- `src/db-installer.ts` — the injectable seam over `@proteus/database/installer` (loaded lazily; fully faked in tests).

## Rules

- **NEVER a runtime dependency of `apps/web`** or any feature package. This is `tooling/`, not `packages/`.
- **DB-admin DDL lives HERE, never in `@proteus/database`** (ADR-006). `CREATE ROLE` / `CREATE DATABASE` use `pg` with identifiers validated `^[a-z][a-z0-9_]{0,62}$` + double-quoted, and a base64url password. They are **NON-destructive** — no `DROP`, no `ALTER` of an existing role's password, no recreate, no `TRUNCATE`, no reset. An existing role/database is detected and preserved.
- **`pg` and `@proteus/database/installer` are lint-allowlisted to this package only.** `pg` is an `optionalDependency`, dynamically imported so the build/tests work without it.
- **No `psql`/`createdb`/`createuser` subprocess.** Reads use bind params. Every subprocess is `execFile` with an argv ARRAY — never `sh -c` / `shell: true` / string interpolation.
- **Interactive + non-interactive share ONE `assembleConfig`.** Prompts (`node:readline/promises`) only gather a `RawInput`. `--non-interactive` fails on a missing required value. **Secrets come from env, not argv** (`PROTEUS_INSTALL_ADMIN_DATABASE_URL`, `PROTEUS_DB_PASSWORD` / `PGPASSWORD` for a Mode B split-field password, `SMTP_PASSWORD`, an optional pre-set `BETTER_AUTH_SECRET`). There is **no `--db-password` flag.**
- **Existing DB (Mode B) friendly input:** interactive prompts `Host [localhost]` / `Port [5432]` / `Database name` / `Database user` / `Database password` (echo off) / `SSL [auto]`; the operator never composes a URL. `SSL auto` → `prefer` (local) / `require` (remote). Generic PostgreSQL — **no CyberPanel / pgAdmin / hosting-provider assumptions** in installer logic (the DB may have been created by anything). A full `DATABASE_URL` remains the primary non-interactive form.
- **Env:** refuse an existing file unless `--update`; with `--update`, **merge missing keys only** (existing keys preserved; a differing value is a WARN, left as-is). Atomic (temp → `fsync` → rename), `0o600`, `.bak.<ts>` first. **Never print a secret value.**
- **`BETTER_AUTH_SECRET`:** generate if absent (`randomBytes(48).toString("base64url")`); **preserve an existing one exactly**; never rotate.
- **`BETTER_AUTH_URL`** is the one canonical origin — no `APP_PUBLIC_URL` in v1.
- **Mail:** structural validation only. NEVER connect to SMTP, NEVER send. `proteus mail:test` is deferred.
- **Storage:** `local` only. Root must be absolute, outside the repo, outside web roots; parent writable. May `mkdir` (`0o750`) behind a gate. **When running as root, emit the storage-ownership WARN** (the app runtime user must be able to write; the installer does NOT `chown`). `doctor` downgrades an otherwise-PASS storage check to WARN when run as root — root's own `fs.access` proves nothing for the app user.
- **Migrations:** `prisma migrate status` classify → `up-to-date` skip / `pending` deploy (gated) / `drift-or-failed` **STOP** (raw redacted output, no `resolve`/`--force`). A `deploy` failure STOPS with a redacted error — **no destructive rollback**; re-run to resume.
- **`prisma generate` is FAIL-CLOSED:** a failure STOPS the install (`FAILED at step "generate"`, redacted, completed steps listed, no rollback). Only `--skip-generate` makes it a deliberate, non-failing skip. `doctor` never generates.
- **Permission sync** goes through `syncPermissionRegistry` (ADR-012 §13) — a deploy step, **never on app boot**. No product strings in installer source; the project supplies its own via `proteus.registry.mjs` / `--registry`.
- **First Tenant / OWNER:** optional, default OFF. The installer **NEVER** creates a Better Auth user, **NEVER** issues an OWNER invite, **NEVER** weakens Invites OWNER safety. It resolves an existing `emailVerified` user by `--owner-email` and calls `provisionTenantWithOwnerAccess` / `bootstrapTenantOwnerAccess` (audited control plane). Missing / unverified → FAIL.
- **`--dry-run`** writes NOTHING (DB, env, mkdir, migrations, generate, tenant, provenance). Its permission diff is a REAL read-only catalog comparison. Non-simulatable steps are labelled `SKIPPED`.
- **Idempotency** is decided from real system state, not `.proteus/instance.json` (provenance is advisory only). No install-state journal. No destructive "start over".
- **`redact()`** runs over ALL output, including child-process errors. The final summary is allowlist-based.
- **No Prisma schema change, no migration, no install-state table.**
- **VPS testing rule:** on the shared dev VPS, do NOT run real `prisma` / `pg` / first-tenant / permission-write / end-to-end paths without explicit per-command authorization. Every test mocks them.
- **Dependency direction:** `@proteus/installer -> { config, access, audit, invites (safe barrels), @proteus/database/installer (lazy), pg (optional, dynamic), node:* }`. Nothing imports `@proteus/installer`.

## Project creation — `proteus create` (ADR-017)

`proteus create <destination>` turns an authorized Proteus source tree into a clean, independent product source tree (the step BEFORE `proteus install`). Full detail: [ADR-017](../../docs/adr/ADR-017-project-initialization-foundation-v1.md); operator guide: [docs/PROJECT_INITIALIZATION.md](../../docs/PROJECT_INITIALIZATION.md).

- **Two entrypoints, ONE shared core.** `create.mjs` (zero-dependency bootstrap — runs on a pristine checkout, Node built-ins only, no `pnpm install` / build), `src/create.ts` (the `proteus create` subcommand), and the root `pnpm create-project` script ALL delegate to `create-core.mjs`. Never duplicate the copy / safety / provenance logic. Keep `create.mjs`, `create-core.mjs`, `template-manifest.mjs` importing only `node:*` + each other (a test enforces it) — no `@proteus/*`, no `pg`, no `node:net`/`http`.
- **Fail-closed allowlist copy.** Gates in order: excluded path segment / exact basename / reserved doc prefix → manifest allowlist (depth-1) → symlink (Git-less: abort; Git: untracked skipped, tracked `120000` abort) → tracked-at-HEAD (untracked file simply not copied) → deny/warn basenames (a deny hit that reached here = exclusion-gate hole → abort). With Git, bytes written are the **committed blob** (`git cat-file blob`), never the working tree.
- **Template manifest = code + committed mirror.** Edit BOTH `template-manifest.mjs` (source of truth) and `proteus.template.json` (byte-identical mirror); `test/create.test.mjs` asserts parity + workspace-root coverage + sensitive-path exclusion. Never add a second denylist.
- **Never copied:** `.git/`, `.env*` (≠ `.env.example`), `node_modules/`, build output, `.turbo/`, `.proteus/`, `.dev-outbox/`, `.file-storage/`/`.storage/`, `.claude/`, `skills-lock.json`, editor state, keys/logs, symlinks, `docs/internal/**` + `docs/commercial/**` (reserved). **Inherited:** all `AGENTS.md`/`CLAUDE.md`/`ARCHITECTURE.md`/`docs/**` (incl. every ADR).
- **No Git writes, ever.** `.git/` is never copied; `create` runs no `init`/`add`/`commit`/`remote`/`tag`/`push`. There is **no `--git-init`** in v1. Read-only Git only (`rev-parse`, `describe`, `status`, `ls-files`, `cat-file`).
- **Atomic:** temp sibling dir → `rename`; any failure removes the temp dir and leaves the destination untouched. **Destination:** absolute, safe, not the source / inside it / containing it, parent exists, no symlink components; missing → create after confirm; empty → after confirm; **non-empty → ABORT** (no merge/overwrite/clean/`--force`).
- **Root:** WARN via the injected `getuid` seam; **never `chown`**, never change effective user. `--app-user` is PLANNED (shared with ADR-016 §19).
- **Provenance — three records, never conflated** (ADR-016 §28, ADR-017 §11):
  - **SOURCE** — `proteus.source.json` in the destination, authoritative, committed. `proteus create` writes it from live read-only Git: full HEAD SHA always; release tag **only** on `git describe --tags --exact-match`, else `null`. Never relabel a commit as a tag.
  - **INSTALLER IDENTITY** — `src/version.ts`: `INSTALLER_VERSION` (`proteus --version`) + `INSTALLER_BUILD_RELEASE` / `INSTALLER_BUILD_COMMIT` (the installer *package* build — `proteus-v0.1.0` / `3951a53`, values preserved; renamed from `PROTEUS_RELEASE` / `PROTEUS_COMMIT` which implied source provenance). `proteus create` reads none of these.
  - **RUNTIME** — `.proteus/instance.json` (`schemaVersion 2`), written by `proteus install`: `installerVersion` + `installerBuild` + a `source` block resolved by `provenance.ts` `resolveSourceProvenance()` — a valid `proteus.source.json` (`origin:"source-file"`), else live Git **only in a raw Proteus source tree** (root `package.json` name unchanged; `origin:"git"`), else `origin:"unknown"`. Build constants are **never** substituted for `proteusCommit` / `proteusRelease`; a malformed `proteus.source.json` → `"unknown"` + WARN, never invented, never a fall-through to the product's own Git. `doctor` reads both files read-only and WARNs on a v1 file or a runtime-vs-source mismatch.
- **Boundary:** `create` never runs `pnpm install`, the installer, Prisma, a DB/service op, or Docker. Non-Git distribution / baked `proteus.build.json` is **DEFERRED / PLANNED**.
- **VPS rule:** do not run a real `create` into a real destination (including a real product) without explicit authorization; tests use fixture repos + temp dirs only.
