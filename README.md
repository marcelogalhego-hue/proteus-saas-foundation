# Proteus SaaS Foundation

**One foundation. Any product.**

Proteus SaaS Foundation is an AI-native, self-hostable foundation for building modern SaaS applications, built and maintained by **AEROLEX**.

## Purpose

Proteus provides a reusable, production-oriented base — authentication, tenancy, authorization, and data access — so that multiple products can be built on top of it without duplicating that foundation. Product-specific business logic never enters Proteus itself:

> Proteus must never know Acme CRM. Acme CRM may depend on Proteus.

## Core Principles

- Self-hostable by design — own the data, own the runtime, abstract the providers.
- AI-native — architecture, boundaries, and invariants are explicit enough for coding agents to work safely.
- Reusable — Proteus provides capabilities; consuming products provide domain logic.
- Strict tenant isolation, enforced server-side and fail-closed.
- Authentication and authorization are separate concerns.

## Stack (high level)

TypeScript · Next.js (App Router) · React · Tailwind CSS · shadcn/ui · Node.js · pnpm · Turborepo · PostgreSQL · Prisma · Better Auth · Redis · BullMQ · Docker / Docker Compose. Specialized AI workloads are planned as a separate FastAPI service.

## Current Status

Foundational Architecture Decision Records (ADR-001 through ADR-009, plus ADR-011 — Tenancy Foundation v1, refining ADR-002/003 — ADR-012 — Access / RBAC Foundation v1, refining ADR-005 — ADR-013 — Audit / Event Log Foundation v1 — ADR-014 — Files / Storage Foundation v1 — ADR-015 — Invites / Tenant Invitations Foundation v1, refining ADR-004 — ADR-016 — Install / Bootstrap Foundation v1 — ADR-017 — Project Initialization Foundation v1 — and ADR-018 — Product Persistence Foundation v1) have been accepted and remain the authoritative source for how the system is built. Proteus has moved past architecture consolidation into active implementation: a working application foundation exists (`apps/web`, on Next.js/Tailwind/shadcn), backed by a real PostgreSQL database managed through Prisma migrations. The Proteus Design System (ten Theme Presets, light/dark/system color mode, a responsive application shell) is implemented. Auth Foundation v1 (email/password, email verification, password reset, TOTP two-factor with backup codes, Google/Microsoft OAuth, passwordless email sign-in) and Internationalization Foundation v1 (en-US/pt-BR) are both complete. Tenancy Foundation v1 (`packages/tenancy` + `packages/database`) — minimal `Tenant` / `TenantMembership` schema, fail-closed `TenantContext` resolver, layered tenant-data isolation; Access / RBAC Foundation v1 (`packages/access` + `packages/database`) — tenant-scoped `Role` / `RolePermission` / `RoleAssignment` + a global `PermissionDefinition` catalog, default-deny `authorize` / `requirePermission`, one built-in Owner role, a code+catalog permission registry; and Audit / Event Log Foundation v1 (`packages/audit` + `packages/database`) — tenant-owned `AuditEvent` + global `SystemAuditEvent`, `recordAuditEvent` (explicit durability), `withAuditTransaction` (audit atomic with the business change), a cursor-paginated `proteus.audit.read`-gated read API, a strict metadata sanitizer, and automatic durable system-event records; Files / Storage Foundation v1 (`packages/files` + `packages/database`) — tenant-owned `StoredFile` metadata (bytes never in PostgreSQL), an S3-compatible-shaped `StorageProvider` contract with a **local filesystem** provider, server-generated storage keys, a two-step streamed upload with a trusted server-side `UploadPolicy` + content sniffing + a one-pass SHA-256 + a 100 MiB configurable ceiling, `PENDING → READY` with compensation and a callable `reconcile`, `putGenerated`, and app-streamed private download; and Invites / Tenant Invitations Foundation v1 (`packages/invites` + `packages/database`, refining ADR-004) — a Proteus-owned tenant-owned `TenantInvite`, 256-bit single-use tokens stored only as a SHA-256 hash (cleared on every terminal state), a mandatory verified-email identity gate, one optional non-OWNER initial role (OWNER rejected at creation and acceptance), a fail-closed role re-check plus one atomic transaction for membership + role + `ACCEPTED` + a `proteus.invite.accepted` audit event, revoke / resend (token rotation) / decline, derived expiry (no scheduler) with a per-address cooldown, and generic localized (en-US / pt-BR) invite email content composed by the application; and Install / Bootstrap Foundation v1 (`tooling/installer` + `packages/database`) — the `@proteus/installer` operator CLI (`proteus install` / `doctor` / `permissions:sync` / `tenant:bootstrap`) with one normalized config for interactive and non-interactive use, read-only preflight, supplied-`DATABASE_URL` validation (abort on a foreign non-empty DB) and opt-in non-destructive least-privilege role/database creation (via a `pg` driver scoped to the installer), atomic merge-missing `.env` writes with a generated-if-absent `BETTER_AUTH_SECRET`, `prisma migrate deploy` (never `dev`) with drift → stop, `prisma generate`, permission-catalog sync composing the Proteus-core lists plus an optional `proteus.registry.mjs`, local storage config, structural mail validation (no send), an optional audited first-owner bootstrap for an existing verified user (no auth backdoor, no OWNER invite), a secret-free provenance file, a read-only `doctor`, and `--dry-run`; and Product Persistence Foundation v1 (`packages/database` + `tooling/installer`) — a consuming product's tenant-owned models live in the Prisma schema **folder** at `packages/database/prisma/schema/product/**` (empty in Proteus), its migrations are `<timestamp>_product_<name>` in the one shared history, its repositories use only the `@proteus/database/product` seam (`withProductTenantDb`, and `newId` for ADR-007 UUIDv7 ids), the product model carries a structural `tenant_id` but no Prisma `Tenant` relation and an explicit `@id @db.Uuid` with no `@default` (its `tenant_id → tenant(id)` FK is hand-authored in the product migration), and `proteus create` from a derived product is fail-closed against inheriting product persistence — are all implemented. **No** Organizations, ABAC/policy engine, direct permission grants, client permission UI, management UI, billing, entitlements, event bus / outbox, audit export/retention/immutability, S3/R2/MinIO storage, public/signed URLs, CDN, malware scanning, object backup, deduplication, storage quotas, bulk/CSV invites, invitation domain allowlists, owner transfer, async/queued invite delivery, invitation analytics, a general rate-limit platform, a reference acceptance UI, VPS/DNS/TLS/reverse-proxy/systemd/Docker automation, DB backup/restore, CI/CD, or an upgrade manager; audit is append-only **by API contract only**, `checksumSha256` is a content hash only, and PostgreSQL RLS is **PLANNED** (RLS-ready, not enabled). Organizations, a Domain Events / Outbox foundation, an S3 storage provider, a Rate Limit foundation, Tenant Lifecycle (physical file cleanup + invite/audit retention on tenant delete), Jobs, and Docker/Compose have **not** started — see `ARCHITECTURE.md` Sections 5/7/8/9a/9b/9c/14a and `docs/adr/ADR-011`..`ADR-016` for scope, and `docs/PRODUCT_CAPABILITIES.md` for the full, verified capability inventory.

## Creating a project

A licensed Proteus user starts a new product from an **authorized copy of the
Proteus source**:

- **[`docs/PROJECT_INITIALIZATION.md`](docs/PROJECT_INITIALIZATION.md)** — how
  `proteus create` turns an authorized Proteus source tree into a clean,
  independent product source tree (fail-closed allowlist copy, committed-content
  only, safe exclusions, `proteus.source.json` provenance, `--dry-run`,
  destination protection).

```
# from inside the authorized Proteus source (no pnpm install needed for this step):
node tooling/installer/create.mjs /path/to/new-product --name "My Product"
#   or:  pnpm create-project /path/to/new-product
#   or (once the workspace is installed):  pnpm proteus create /path/to/new-product
```

`create` copies the foundation source (never `.git`, `.env`, `node_modules`,
build output, or local tooling state), records which Proteus commit it came from,
and stops there — it runs no `git init`, no `pnpm install`, and no installer.
Then: `cd /path/to/new-product && pnpm install`, and continue with **Installing**
below. The first `pnpm proteus …` command after that install compiles the
installer and its Proteus packages once, automatically — no manual per-package
build. `docs/adr/ADR-017-project-initialization-foundation-v1.md` is the
architectural authority; `docs/PROJECT_INITIALIZATION.md` is the operational guide.

## Installing

**Follow [`docs/INSTALL.md`](docs/INSTALL.md)** — the one buyer guide to standing
up a Proteus application, written for a non-technical or lightly technical
reader. In short:

```
cd /path/to/your-app
pnpm install                     # links the `proteus` command
pnpm proteus install --dry-run   # preview — changes nothing
pnpm proteus install             # 5 sections of questions → one review → confirm
pnpm proteus doctor              # installation health check
# then: run it as a service (systemd) + connect a domain (reverse proxy + TLS)
```

The installer asks about **your application** and **your infrastructure** — not
about Proteus internals — and shows a full plan before it changes anything. The
first `pnpm proteus` command compiles the installer once, automatically (no
manual per-package builds).

**`proteus install` configures the application — it does not make it run or make
it public.** Installation, a running background service, and public deployment
are three separate stages: after `install` you still start the app under a
process manager and put a reverse proxy + DNS + TLS in front of it. `INSTALL.md`
§10–§14 and `docs/deployment/` cover that.

`docs/INSTALLATION.md` is a deeper reference for advanced operators and
automation; `docs/adr/ADR-016` is the architecture record. Choosing where to
host? See [`docs/HOSTING_COMPATIBILITY.md`](docs/HOSTING_COMPATIBILITY.md) for
hosting requirements and a reverse-proxy compatibility matrix.

## Documentation

- [`ARCHITECTURE.md`](ARCHITECTURE.md) — consolidated architecture, kept in sync with accepted ADRs.
- [`docs/INSTALL.md`](docs/INSTALL.md) — **the** buyer guide to installing a Proteus application (prerequisites → create → install → deploy → troubleshooting).
- [`docs/HOSTING_COMPATIBILITY.md`](docs/HOSTING_COMPATIBILITY.md) — hosting requirements and a reverse-proxy compatibility matrix, for choosing where to host before you install.
- [`docs/PROJECT_INITIALIZATION.md`](docs/PROJECT_INITIALIZATION.md) — details of creating a new Proteus-derived product source tree with `proteus create` (see also `docs/adr/ADR-017`).
- [`docs/WORKING_WITH_AGENTS.md`](docs/WORKING_WITH_AGENTS.md) — how to build a product on Proteus with an AI coding agent: the two development modes (Architect + Coder, or Single Agent), **copy-paste starter prompts for each**, and product-vs-foundation decisions (agent-facing version: root `AGENTS.md` "For Coding Agents: Start Here").
- [`docs/INSTALLATION.md`](docs/INSTALLATION.md) — deeper installer reference for advanced operators and automation (see also `docs/adr/ADR-016`).
- [`AGENTS.md`](AGENTS.md) — operational rules for humans and coding agents working in this repository.
- [`docs/adr/`](docs/adr/) — the authoritative Architecture Decision Records.
- [`docs/PRODUCT_CAPABILITIES.md`](docs/PRODUCT_CAPABILITIES.md) — the factual, commercially oriented inventory of what Proteus actually delivers today (for positioning, landing-page copy, and comparison material).
