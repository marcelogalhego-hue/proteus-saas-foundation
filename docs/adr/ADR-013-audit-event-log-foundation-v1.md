# ADR-013 — Audit / Event Log Foundation v1

Status: ACCEPTED
Date: 2026-09-07

## Context

Proteus has Auth, Tenancy, and Access. Each already emits **operational
structured stdout logs** (`packages/database/src/audit.ts`'s `emitAuditEvent`)
for security decisions and system operations. Those answer "what happened
operationally / what broke" and are rotated with the application logs.

Proteus now needs a **durable** accountability record — one that survives log
rotation and answers a different question:

> **WHO** did **WHAT** to **WHICH RESOURCE** inside **WHICH TENANT**, **WHEN**,
> with **WHAT OUTCOME** (+ optional correlation).

## Decision

### 1. Audit Event vs Domain Event vs application log

- **Audit Event** — a durable, append-only accountability *record* in
  PostgreSQL. Past-tense, factual, about an action that completed or was
  denied. Retained beyond log rotation. **This is what Audit v1 builds.**
- **Domain Event** — a *message* that something happened, meant to be
  *consumed* (workflows, jobs, integrations, projections), needing delivery
  guarantees, ordering, subscribers, an outbox/bus. **Explicitly NOT v1** — a
  future *Events / Outbox Foundation* with its own ADR. An `AuditEvent` row is
  a record, not a message; nothing subscribes to the audit table.
- **Application / security log** — operational observability (the existing
  stdout sink). Kept; Audit does not replace it. Select audit-worthy events
  additionally get a durable row.

Audit v1 is NOT an event bus, outbox, queue, event sourcing, CQRS, SIEM,
analytics, distributed tracing, a legal archive, or cryptographically
tamper-proof storage.

### 2. Two models — tenant-owned + global

- **`AuditEvent`** — TENANT-OWNED. Non-null `tenant_id uuid` FK → `tenant`
  (`ON DELETE CASCADE`), tenant-leading indexes, `@@unique([tenantId, id])`.
  Satisfies the ADR-011 schema invariant **unchanged** and is RLS-ready by
  construction. Written only through `@proteus/audit`.
- **`SystemAuditEvent`** — GLOBAL (added to `GLOBAL_MODELS`). No `tenant_id`.
  For genuinely tenant-less control-plane history (tenant provisioning,
  permission-registry sync, OWNER bootstrap, cross-tenant admin, infra). A
  `target_tenant_id` column records the tenant a system event *acted on* — as
  plain text, **NOT a FK**, no isolation semantics. Written only through a
  `SystemOperationContext`-gated path. Not subject to per-tenant RLS.

A single nullable-`tenantId` model was rejected: it would require refining the
ADR-011 invariant to permit `tenantId String?` on one enumerated model, and an
RLS policy that special-cases `tenant_id IS NULL`. The two-model split touches
no invariant and mirrors the `TenantContext` vs `SystemOperationContext`
boundary. **No synthetic "system tenant" id.**

### 3. Actor — snapshot, no FK

Audit actor data comes ONLY from a trusted context — `TenantContext` for
tenant events, `SystemOperationContext` for system events. The event **input
has no `actorId` / `actorType` / `tenantId` field** (anti-spoofing). Stored:

- `actorType` — `USER | SERVICE` (v1). `JOB` / `API_CLIENT` reserved, added
  additively later.
- `actorId?` — the Better Auth `user.id` or the service-principal id. **NOT a
  FK to `User`** — audit history must survive `User` deletion.
- `actorLabel?` — an **immutable display snapshot** at event time (email / name
  / service label). Display-only, never re-resolved, **never an authority
  source**.

### 4. Event naming — code-defined, no catalog

Canonical: `<namespace>.<domain...>.<past-tense-action>` — lowercase,
`[a-z0-9_]+` segments, at least 3, first segment the namespace. `proteus.*` is
reserved; each consuming product owns its namespace. Names are **syntactically
validated at write time** (`@proteus/audit`'s `assertValidEventName`). **No
persisted `EventDefinition` catalog** — audit event names have no relational
dependency (nothing FKs them), so a catalog would add a table and a sync step
for no v1 value.

### 5. Resource / target — value fields, no polymorphic FK

`resourceType?` (product-agnostic token), `resourceId?` (affected id **as
text**, not necessarily a UUID), `resourceLabel?` (immutable snapshot). **No
FK, no polymorphic relation, no generic `Resource` entity.** Historical rows
survive target deletion. A read query by `resourceId` is always AND-ed with the
context `tenantId`.

### 6. Metadata — bounded jsonb + strict sanitizer

`metadata Json?` (Postgres `jsonb`), optional. A strict **write-time sanitizer**
(`assertSafeAuditMetadata`, in `@proteus/audit`) runs before any value reaches
the database and **THROWS on any violation — it never silently redacts or
truncates**:

- serialized size **> 4 KB**;
- object nesting **> 2 levels** below the root;
- string value **> 1 KB**;
- arrays, `Date` / `Buffer` / class instances, non-JSON-serializable values;
- a **prohibited key** — matched with **precise word-token boundaries** (a
  small explicit denylist: `password`/`passwd`/`pwd`/`pass`/`passphrase`,
  `secret`, `token`, `credential`, `authorization`, `cookie`, `session`, `jwt`,
  `bearer`, `apikey`, `otp`/`totp`, plus token pairs like `api`+`key`,
  `client`+`secret`, `access`/`refresh`/`reset`/`verification`+`token`,
  `backup`+`code`, `oauth`+`code`, `session`+`id`). Legitimate keys such as
  `passenger_count` are **not** rejected (naive substring matching is not used).

Prohibited categories: passwords / hashes, tokens, secrets, credentials,
Authorization header, cookies, API keys, session values, OAuth codes/tokens,
verification/reset tokens, TOTP secrets / backup codes, raw request headers or
bodies, uploaded file contents / base64 blobs, whole serialized business
entities, bulk PII.

`@proteus/database/audit` additionally applies a coarse belt (JSON-serializable
+ ≤ 4 KB) on the sole storage path as defense in depth.

### 7. Before / after — optional `changes` convention only

**No** generic before/after object snapshots, **no** diff/temporal engine.
Only the optional convention `metadata.changes = { field: { from: scalar, to:
scalar } }` — scalars only, a bounded number of fields, subject to the same
sanitizer (this is exactly why the depth limit is 2 object levels).

### 8. Outcome

`outcome` enum — required: `SUCCESS | FAILURE | DENIED`. No `PENDING` /
`IN_PROGRESS`. A `SUCCESS` row for a state mutation is persisted **only** if
that mutation's transaction commits (§9).

### 9. Transaction / atomicity

- **`withAuditTransaction(tenantContext, cb)`** — the required-durability path.
  `@proteus/database/audit` opens ONE `$transaction`; `cb(tx, audit)` performs
  the business mutation on `tx` **and** appends its `AuditEvent` via
  `audit.record(...)` on the same `tx`. Both commit or both roll back — **if
  the audit insert fails, the business mutation is rolled back.** This is the
  path for high-value operations (e.g. a future product's mission closure).
  Verified working on Prisma 6.19.3 (interactive transaction + client
  extension) — no transaction-integration problem.
- **`recordAuditEvent(input, ctx)`** — standalone single-insert path.
- **`recordAuditEventTx(tx, input, tenantContext)`** — append on a transaction
  already opened by `packages/database`.
- `SystemAuditEvent` rows for `SystemDataAccess` operations are written **in
  the same transaction** as the operation, via `packages/database`'s own
  `audit-control-plane` helper (no `database -> @proteus/audit` dependency).

### 10. Durability parameter

`recordAuditEvent` **requires** an explicit `durability: "required" |
"best_effort"` — no hidden default:

- `"required"` — a persistence failure **throws**;
- `"best_effort"` — a persistence failure is caught, an operational
  `audit.persist.failed` line is emitted (event name + error class only, **no
  metadata**), and `{ id: null }` is returned.

`required` is **never** silently downgraded. A **metadata sanitizer violation
is an input fault** — it throws for both durabilities (it is not a "persistence
failure").

### 11. Append-only — by API contract

The Audit APIs expose only **append** and **read** — never `update` / `delete`
/ `upsert`. `@proteus/database/audit` exposes no mutating method; the raw
Prisma client is never exported. **No DB trigger / `REVOKE` in v1.**

Documented honestly: **"append-only by API contract, NOT tamper-proof / NOT
DB-immutable in v1."** The application role owns the table. UPDATE/DELETE
hardening (a least-privilege role, `REVOKE`, or a trigger) is future work under
the planned *"PostgreSQL RLS and Tenant Transaction Context"* ADR.

### 12. Deletion / retention

- **Tenant deletion:** `AuditEvent.tenant` FK `ON DELETE CASCADE` — acceptable
  for v1 because **no tenant-deletion capability exists yet**. When it is
  built, that ADR decides retention / legal-hold / export-before-delete.
  `SystemAuditEvent` has no tenant FK and survives tenant deletion.
- **User / target deletion:** no FK from `actorId` / `resourceId` — historical
  rows survive.
- **Anonymization / configurable retention:** PLANNED. The model accommodates
  it (nullable snapshot fields, no FKs). GDPR/LGPD retention is explicitly NOT
  solved here — no legal/compliance claims.

### 13. RLS readiness

`AuditEvent` is RLS-ready under ADR-011 (non-null `tenant_id uuid` FK,
tenant-leading indexes, tenant-inclusive uniqueness, `TenantContext`-bound
access). `SystemAuditEvent` is GLOBAL — not per-tenant RLS, protected by the
`SystemOperationContext` requirement and (future) role GRANTs. **RLS is NOT
enabled.** Future hardening (policies + `SET LOCAL` context + append-only
`REVOKE`) belongs to the planned RLS ADR.

### 14. Read API

`queryAuditEvents(filter, tenantContext, page)` — `tenantId` is derived from
the context, **never a caller parameter**. Newest-first (`occurredAt DESC, id
DESC`), **cursor pagination only** (opaque base64 `occurredAt|id`), default
limit 50, hard max 200. Fixed filters: `event`, `actorId`, `resourceType`,
`resourceId`, `correlationId`, `outcome`, `occurredAfter`, `occurredBefore`.
Returns plain DTOs, not Prisma types. No analytics, no query language, no
offset pagination. `querySystemAuditEvents(filter, systemContext)` is the
GLOBAL admin/support equivalent.

### 15. Audit-read access control — caller-enforced

`@proteus/audit` has **no runtime dependency on `@proteus/access`**.
`queryAuditEvents` does **not** self-call `requirePermission`. Application code
does `requirePermission("proteus.audit.read")` → `queryAuditEvents(...)`.
Proteus defines exactly **`proteus.audit.read`** in v1. **`proteus.audit.export`
is NOT defined** — export does not exist, so the permission does not exist; it
is added in the change set that implements export. OWNER receives
`proteus.audit.read` via `grantsAllInTenant`.

### 16. Audit writes are not permission-gated

An audit append is a trusted side-effect of an action that was **already**
authorized. The Audit boundary validates: trusted context, event-name shape,
metadata, tenant isolation, durability semantics. It does **not** re-authorize
the original business action. There is no `audit.write` permission.

### 17. System audit integration

`SystemDataAccess` operations that require durable system history write a
`SystemAuditEvent` **in the same transaction** as the operation:
`provisionTenant` / `provisionTenantWithOwnerAccess` → `proteus.tenant.provisioned`;
`provisionTenantWithOwnerAccess` / `bootstrapTenantOwnerAccess` →
`proteus.access.owner.bootstrapped`; `syncPermissionRegistry` →
`proteus.access.registry.synced` (with the sync summary as metadata). This
happens inside `packages/database` — no `database -> @proteus/audit`
dependency.

### 18. Access-logging integration — seam, no dependency

Access keeps its operational stdout logs unchanged. **No `@proteus/access ->
@proteus/audit` dependency.** Tenant-scoped Access administrative mutations
that should become durable (`role.created` / `role.assigned` / `role.unassigned`
/ `role.permission.granted` / `role.permission.revoked`) are bridged at the
**application / composition layer** — an optional injected audit recorder into
the Access admin operations is the intended seam. Access DENY decisions stay
stdout-only by default; a consuming product may explicitly record a high-value
denied attempt via `recordAuditEvent(..., outcome: "DENIED")`.

### 19. IP / user agent — deferred

No `AuditEvent` column for IP or user-agent in v1. Audit core does not parse
HTTP headers (no framework coupling), and trusted-proxy semantics are not
solved here (Proteus's stack mangles headers — ADR-009). Better Auth already
stores `session.ipAddress` / `session.userAgent`. A future product with a
validated requirement passes a pre-resolved trusted value in safe `metadata`,
or a later ADR adds an explicit field.

### 20. Correlation

One optional `correlationId` on both models. No separate `requestId` column in
v1. Audit does not generate or manage correlation ids — the caller supplies
one; system events reuse `SystemOperationContext.correlationId`. Stored as-is,
never interpolated.

### 21. Package boundary

New package **`packages/audit`** (`@proteus/audit` safe barrel;
`@proteus/audit/server` server-only barrel). Runtime persistence boundary
**`@proteus/database/audit`** — lint-allowlisted to `@proteus/audit` ONLY, so
application code cannot write `AuditEvent` / `SystemAuditEvent` directly and
bypass validation / the sanitizer / actor-from-context / durability semantics.
It is a **different file** from `packages/database/src/audit.ts` (the stdout
sink, unchanged): the durable store is `src/audit-repositories.ts` +
`src/audit-control-plane.ts` + the `src/audit-store.ts` barrel.

Dependency direction: `audit -> { database (runtime), auth (type-only),
tenancy (type-only), server-only }`. `database`, `auth`, `tenancy`, `access`
**never** import `audit` — acyclic (ADR-001). `apps/web -> @proteus/audit`.

## Rationale

Two models keep the ADR-011 schema invariant untouched and make tenant audit
RLS-ready by construction, while giving genuinely tenant-less events an honest
global home. Actor and resource as value-snapshots (no FKs) is the only design
where history reliably survives the deletion of the things it describes. The
allowlisted `@proteus/database/audit` subpath is what makes "you cannot write
an unsanitised or mis-attributed audit row" true by construction, not by
convention. A required `durability` parameter forces every caller to choose
consciously between "no audit, no change" and "losing this line is
acceptable".

## Alternatives Considered

- **One nullable-`tenantId` model** — rejected: needs an ADR-011 invariant
  carve-out and an RLS `NULL` special case.
- **FK from `actorId` to `User`** — rejected: forces a bad choice on user
  deletion (cascade wipes history / SetNull erases the actor / Restrict blocks
  erasure).
- **A persisted `EventDefinition` catalog** — rejected: no relational
  dependency, so no v1 value; a sync step and a table for nothing.
- **Generic before/after JSON snapshots / a temporal engine** — rejected:
  storage growth, sensitive-data risk, schema-evolution churn.
- **DB trigger / `REVOKE` immutability now** — rejected for v1: the app role
  owns the table; honest append-only-by-API plus a future role/RLS ADR.
- **Auto-`export` permission / an export API** — rejected: export does not
  exist yet.
- **`audit -> access` for a self-gated read** — rejected: caller-enforced keeps
  the dependency surface narrow.
- **Storing IP / user-agent** — rejected for v1: privacy, spoofing / mangled
  proxy headers, framework coupling.

## Consequences

### Positive

- One durable, queryable, tenant-scoped accountability trail; the ADR-011
  invariant is unchanged and `AuditEvent` is RLS-ready.
- Application code physically cannot write an unsanitised or mis-attributed
  audit row, or `update`/`delete` one.
- History survives `User`, resource, and (for `SystemAuditEvent`) tenant
  deletion.
- A required-durability path guarantees "no audit ⇒ no state change" for
  high-value operations.

### Negative / Trade-offs

- A fifth allowlisted `@proteus/database/*` internal subpath.
- Append-only is an API contract, not a database guarantee, until the future
  RLS/role ADR.
- No system-audit / IP-UA / export / retention capability yet — each is
  explicitly a later change set.
- `withAuditTransaction`'s `tx` is `unknown` at the `@proteus/audit` boundary;
  a data-layer caller casts it.

## Invariants

- Audit actor comes only from `TenantContext` / `SystemOperationContext`; the
  input has no actor / tenant field.
- `AuditEvent` is tenant-owned and RLS-ready; `SystemAuditEvent` is GLOBAL;
  neither has a synthetic system tenant.
- `actorId` / `resourceId` are not foreign keys; history survives deletion.
- Event names are validated code-defined strings; there is no catalog.
- Metadata is sanitised at write time and the sanitizer throws (never
  redacts); prohibited keys are matched with word boundaries.
- The only allowed nesting beyond scalars is the `changes` convention.
- A `SUCCESS` state-mutation audit row exists only if the mutation committed;
  `withAuditTransaction` rolls the business mutation back if the audit insert
  fails.
- `recordAuditEvent` requires an explicit `durability`; `required` is never
  downgraded.
- The Audit API exposes append + read only; no `update` / `delete`; append-only
  is by API contract, not DB-enforced, in v1.
- `queryAuditEvents` derives `tenantId` from the context; audit read is
  default-deny and CALLER-enforced via `proteus.audit.read`;
  `proteus.audit.export` does not exist in v1.
- `@proteus/database/audit` is imported only by `@proteus/audit`; no
  `database`/`auth`/`tenancy`/`access` → `audit` edge; the graph is acyclic.
- RLS is PLANNED, not enabled. Organizations are not involved.
- A Domain-Events / Outbox foundation is separate and not implemented.

## Agent Guidance

- Record audit via `@proteus/audit/server` (`recordAuditEvent` /
  `withAuditTransaction` / `recordSystemAuditEvent`) — never write `AuditEvent`
  / `SystemAuditEvent` rows directly, never import `@proteus/database/audit`
  outside `packages/audit`.
- Never put a password, token, secret, credential, cookie, session value, or a
  whole business entity in `metadata` — the sanitizer will throw; pass
  identifiers and scalar deltas.
- Use `withAuditTransaction` when a missing audit line is unacceptable; use
  `recordAuditEvent` with an explicit `durability` otherwise.
- Do not add `update`/`delete` to the Audit API, a DB immutability trigger, an
  `EventDefinition` catalog, `proteus.audit.export`, IP/UA columns, a
  `requestId` column, or an event bus / outbox as part of Audit v1 — each is a
  separate future decision.
- Do not create a `database`/`auth`/`tenancy`/`access` → `@proteus/audit`
  dependency.
- Do not claim tamper-proof / DB-immutable / WORM / cryptographic integrity /
  compliance / legal evidence.

## Validation

- Focused `node:test`: tenant A cannot read / append into tenant B; `tenantId`
  cannot be overridden; forged `TenantContext` rejected; actor cannot be
  spoofed by event input; `SystemOperationContext` required for system events;
  append works; `withAuditTransaction` commits atomically; rollback removes
  both rows; an audit-insert failure rolls back the business mutation;
  no `update`/`delete` on the API; metadata sanitizer blocks prohibited
  keys/shapes and allows `passenger_count` + `changes`; resource/actor queries
  stay tenant-scoped; cursor pagination cannot cross tenant; event-name
  validation; correlation round-trip; target + `User` deletion survival;
  concurrency / no `TenantContext` leakage; the GLOBAL-vs-tenant-owned schema
  invariant (`AuditEvent` tenant-owned, `SystemAuditEvent` GLOBAL).
- One additive migration (`add_audit_foundation`), applied with `prisma
  migrate deploy`; `prisma migrate status` up to date; **no `ALTER` on any
  existing table** (only a virtual `Tenant.auditEvents` back-relation).
- Scoped `tsc --noEmit` + `eslint` for `@proteus/database` and `@proteus/audit`
  clean; `@proteus/tenancy` and `@proteus/access` unchanged (19/19, 21/21).
- A full repo-wide build / lint / test is **recommended and deferred**
  (resource-constrained host).

## References

- [ADR-011](ADR-011-tenancy-foundation-v1.md) — Tenancy Foundation v1.
- [ADR-012](ADR-012-access-rbac-foundation-v1.md) — Access / RBAC Foundation v1.
- [ADR-006](ADR-006-prisma-data-access.md) — Prisma Data-Access Strategy.
- [ADR-007](ADR-007-migration-id-strategy.md) — Migration and ID Strategy.
- [ADR-009](ADR-009-reverse-proxy-origin-compat.md) — Reverse-Proxy Origin
  Compatibility (why Audit does not parse HTTP headers).
- Future ADR (not written): *PostgreSQL RLS and Tenant Transaction Context*.
- Future ADR (not written): *Domain Events / Outbox Foundation*.
- `packages/audit/AGENTS.md`, `packages/database/AGENTS.md`,
  `docs/PRODUCT_CAPABILITIES.md`.
