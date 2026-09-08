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

Foundational Architecture Decision Records (ADR-001 through ADR-009, plus ADR-011 — Tenancy Foundation v1, refining ADR-002/003 — ADR-012 — Access / RBAC Foundation v1, refining ADR-005 — ADR-013 — Audit / Event Log Foundation v1 — and ADR-014 — Files / Storage Foundation v1) have been accepted and remain the authoritative source for how the system is built. Proteus has moved past architecture consolidation into active implementation: a working application foundation exists (`apps/web`, on Next.js/Tailwind/shadcn), backed by a real PostgreSQL database managed through Prisma migrations. The Proteus Design System (ten Theme Presets, light/dark/system color mode, a responsive application shell) is implemented. Auth Foundation v1 (email/password, email verification, password reset, TOTP two-factor with backup codes, Google/Microsoft OAuth, passwordless email sign-in) and Internationalization Foundation v1 (en-US/pt-BR) are both complete. Tenancy Foundation v1 (`packages/tenancy` + `packages/database`) — minimal `Tenant` / `TenantMembership` schema, fail-closed `TenantContext` resolver, layered tenant-data isolation; Access / RBAC Foundation v1 (`packages/access` + `packages/database`) — tenant-scoped `Role` / `RolePermission` / `RoleAssignment` + a global `PermissionDefinition` catalog, default-deny `authorize` / `requirePermission`, one built-in Owner role, a code+catalog permission registry; and Audit / Event Log Foundation v1 (`packages/audit` + `packages/database`) — tenant-owned `AuditEvent` + global `SystemAuditEvent`, `recordAuditEvent` (explicit durability), `withAuditTransaction` (audit atomic with the business change), a cursor-paginated `proteus.audit.read`-gated read API, a strict metadata sanitizer, and automatic durable system-event records; and Files / Storage Foundation v1 (`packages/files` + `packages/database`) — tenant-owned `StoredFile` metadata (bytes never in PostgreSQL), an S3-compatible-shaped `StorageProvider` contract with a **local filesystem** provider, server-generated storage keys, a two-step streamed upload with a trusted server-side `UploadPolicy` + content sniffing + a one-pass SHA-256 + a 100 MiB configurable ceiling, `PENDING → READY` with compensation and a callable `reconcile`, `putGenerated`, and app-streamed private download — are all implemented. **No** Organizations, ABAC/policy engine, direct permission grants, client permission UI, management UI, billing, entitlements, event bus / outbox, audit export/retention/immutability, S3/R2/MinIO storage, public/signed URLs, CDN, malware scanning, object backup, deduplication, or storage quotas; audit is append-only **by API contract only**, `checksumSha256` is a content hash only, and PostgreSQL RLS is **PLANNED** (RLS-ready, not enabled). Organizations, a Domain Events / Outbox foundation, an S3 storage provider, Tenant Lifecycle (physical file cleanup on tenant delete), Jobs, and Docker/Compose have **not** started — see `ARCHITECTURE.md` Sections 5/7/8/9a/9b and `docs/adr/ADR-011`..`ADR-014` for scope, and `docs/PRODUCT_CAPABILITIES.md` for the full, verified capability inventory.

## Documentation

- [`ARCHITECTURE.md`](ARCHITECTURE.md) — consolidated architecture, kept in sync with accepted ADRs.
- [`AGENTS.md`](AGENTS.md) — operational rules for humans and coding agents working in this repository.
- [`docs/adr/`](docs/adr/) — the authoritative Architecture Decision Records.
- [`docs/PRODUCT_CAPABILITIES.md`](docs/PRODUCT_CAPABILITIES.md) — the factual, commercially oriented inventory of what Proteus actually delivers today (for positioning, landing-page copy, and comparison material).
