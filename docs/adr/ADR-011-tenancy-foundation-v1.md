# ADR-011 — Tenancy Foundation v1

Status: ACCEPTED
Date: 2026-09-07

## Context

ADR-002 (Tenant Model) and ADR-003 (Tenant Enforcement) define *what* Proteus
tenancy is: `Tenant` is the isolation boundary, distinct from a Better Auth
`Organization`; `User` has no fixed `tenantId`; `TenantContext` is opaque and
fail-closed; cross-tenant access goes through `SystemDataAccess`; PostgreSQL
Row-Level Security stays prepared but off.

Two things were left implicit and are now being built, so they need to be
pinned down:

1. **Sequencing.** ADR-002 describes an explicit `Organization` ↔ `Tenant` 1:1
   binding "no v0.0.1" and phrases resolution as validating "session, candidate
   **Organization**, membership, binding, active Tenant". Read literally, that
   makes an `Organization` entity and a binding table a prerequisite of the
   *first* tenancy slice. That is the wrong shape for a product-agnostic
   foundation: Proteus must support individual-user / micro-SaaS products where
   a `Tenant` has users and memberships and **no `Organization` entity at all**.

2. **Concrete v1 surface.** The exact minimal schema, the resolver pipeline and
   its deny reasons, the active-tenant cookie, the layered database isolation
   mechanisms, the `GLOBAL_MODELS` classification, the shape of
   `SystemDataAccess`, the migration procedure on this host, and the audit sink
   — none of these were specified at implementation granularity.

This ADR is a **sequencing refinement of ADR-002 / ADR-003**, not a
replacement. Every invariant in those ADRs still holds unless this document
explicitly supersedes it.

## Decision

### 1. Tenant is mandatory infrastructure; Organization is optional

- **`Tenant`** is the mandatory data-isolation boundary. Every Proteus
  deployment has it. Every tenant-owned row references `Tenant.id`.
- **`TenantMembership`** (Proteus-owned) is the canonical association between a
  Better Auth `User` and a `Tenant`. It is valid and complete on its own: a
  product may operate **indefinitely** on `Tenant` + `TenantMembership` with no
  `Organization` whatsoever.
- **`Organization`** is a **separate, optional** business/domain capability.
  Status: **PLANNED / OPTIONAL — not required, not started.** Proteus does not
  ship it in v1 and does not assume every `Tenant` will eventually acquire one.
- If a consuming product needs `Organization`, its relationship to `Tenant`
  (1:1, 1:N, or none) and any integration with the Better Auth Organization
  plugin **must be defined by a future dedicated ADR** at that time. This ADR
  deliberately does **not** pre-commit to an `Organization` ↔ `Tenant` 1:1
  binding.

**Supersession (explicit):** ADR-011 supersedes the ADR-002 assumption that the
`Organization` binding necessarily arrives in the initial tenancy sequence, and
the ADR-003 wording that makes "candidate Organization" a resolution step. The
ADR-002 invariant **`Tenant` ≠ `Organization`** (distinct ids, distinct
persistence, never treated as equivalent even if values coincide) is
**preserved unchanged**.

### 2. Minimal `Tenant` model

`id` (UUIDv7, application-generated, native `uuid` column, **no** DB default),
`slug` (globally unique, URL-safe, human-readable; not an isolation or
authorization identifier), `name` (display only), `status`
(`PENDING | ACTIVE | SUSPENDED | ARCHIVED`; only `ACTIVE` can yield a
`TenantContext`), `createdAt`, `updatedAt`. **Nothing else** — no
`organizationId`, no billing / subscription / plan / credits / Stripe, no
branding / custom-domain / locale, no roles / permissions, no
consuming-product fields.

### 3. `TenantMembership` — association only

`id` (UUIDv7), `tenantId` (uuid FK → `tenant.id`, cascade), `userId` (Better
Auth `user.id`, TEXT — never coerced to a Tenant id), `status`
(`ACTIVE | REVOKED`; only `ACTIVE` participates in resolution), timestamps.
`@@unique([tenantId, userId])`. It carries **no role, permission, entitlement,
or access decision** — authorization is ADR-005 (`packages/access`), which is
not part of this phase.

### 4. Opaque, immutable `TenantContext`

`TenantContext` extends the branded `TenantScope` (a module-private
`unique symbol` non-enumerable own property + `Object.freeze`). It is minted
**only** by the `@proteus/tenancy` resolver, only after the full pipeline
below succeeds. It cannot be constructed by feature code, by the
client/browser, or by casting; the brand does not survive a spread copy
(`{ ...ctx }` is not a valid scope — desirable). Repository factories call
`assertTenantScope` and reject a forged/cast value at runtime.

### 5. Fail-closed resolution pipeline

Ordered; any missing, ambiguous, or errored step ⇒ **deny**. No partial
context, no fallback, no best-effort guess.

1. **Authenticated actor** — else `NOT_AUTHENTICATED`.
2. **Candidate tenant selection** — from an explicit selector or the
   `proteus_active_tenant` cookie (§6). A malformed candidate ⇒
   `INVALID_TENANT_SELECTOR`. With no candidate, apply §7 (auto-resolve /
   require selection).
3. **Tenant exists** — else `TENANT_NOT_FOUND`.
4. **Tenant is `ACTIVE`** — else `TENANT_INACTIVE`.
5. **Actor has an `ACTIVE` `TenantMembership` for that tenant** — else
   `NOT_A_TENANT_MEMBER`.
6. **Mint** the immutable `TenantContext`.

Any thrown error inside the pipeline ⇒ `RESOLUTION_ERROR` (a safe audit event
is emitted; no detail leaks to the caller). Deny reasons are a closed, stable
set: `NOT_AUTHENTICATED`, `INVALID_TENANT_SELECTOR`, `NO_TENANT_MEMBERSHIP`,
`TENANT_SELECTION_REQUIRED`, `TENANT_NOT_FOUND`, `TENANT_INACTIVE`,
`NOT_A_TENANT_MEMBER`, `RESOLUTION_ERROR`.

A client-supplied tenant identifier is **always** fully revalidated
server-side (steps 3–5) before it can influence a context. A spoofed cookie
for a tenant the actor is not a member of fails at step 5.

### 6. `proteus_active_tenant` cookie

First-party, `httpOnly`, `SameSite=Lax`, `Secure` in production, `Path=/`. It
holds a **candidate** tenant id only — never proof of access. It is
re-validated through steps 3–5 on **every** request. It is written only by a
server action after `validateTenantSelection` confirms the actor has an
`ACTIVE` membership in an `ACTIVE` tenant.

### 7. Single-membership auto-resolve

With no explicit selector and no cookie candidate:

- **exactly one** `ACTIVE` membership ⇒ deterministically auto-resolve that
  tenant, still running the full validation (steps 3–5);
- **zero** memberships ⇒ `NO_TENANT_MEMBERSHIP`;
- **two or more** ⇒ `TENANT_SELECTION_REQUIRED` — the resolver never guesses.

### 8. Layered database isolation

- **PRIMARY — `TenantContext`-bound repositories / factories.** A factory takes
  a validated scope, captures `tenantId` in a closure, and injects it into
  every `where` / `data`. **No repository method accepts a `tenantId` argument
  or any scope override.** This is the mechanism feature code uses.
- **SECONDARY — Prisma client-extension + `AsyncLocalStorage` backstop.**
  Defense-in-depth only. A tenant-owned model operation with **no ambient
  `TenantScope`** throws `TenantScopeRequiredError` (fails loud); with an
  ambient scope it reinforces `tenantId`. It is explicitly **not** trusted for
  nested relation reads/writes, `$queryRaw` / `$executeRaw`, or
  `SystemDataAccess` (which uses the un-extended client on purpose).
- **STRUCTURAL — schema invariant.** Every Prisma model is EITHER in
  `GLOBAL_MODELS` OR tenant-owned with the required shape (non-null
  `tenantId @db.Uuid` FK to `tenant`, `[tenantId, …]` index, tenant-inclusive
  uniqueness). Enforced by an automated test.
- **FUTURE — PostgreSQL RLS.** See the dedicated section below. **Not enabled
  in this phase.**

### 9. `GLOBAL_MODELS`

A frozen list: the Better-Auth-owned identity models (`User`, `Session`,
`Account`, `Verification`, `TwoFactor`) plus the Proteus tenancy control plane
(`Tenant`, `TenantMembership`). Everything else is presumed tenant-owned.
Adding a model here is a deliberate act that opts it out of automatic
isolation; it must be justified in the model's schema doc-comment. An
automated test asserts the list matches exactly.

### 10. Minimal `SystemDataAccess`

Separate entrypoint (`@proteus/database/system`), lint-allowlisted to
`@proteus/tenancy` and package tests only. Constructing it **throws** without a
complete `SystemOperationContext` (`{ actor: { kind, id }, reason,
correlationId }`). It runs on the un-extended client (it must cross tenant
boundaries) and emits one structured audit event per call. v1 exposes only
`provisionTenant` (transactional `Tenant` + owner `ACTIVE` membership) and
`listAllTenants`. It has **no tenant-owned-record accessors**, because v1 ships
no tenant-owned domain model.

### 11. One additive migration

`20260907195937_add_tenancy_foundation` creates `tenant_status` /
`tenant_membership_status` enums and the `tenant` / `tenant_membership` tables
with their indexes and FKs. It performs **no** `ALTER` on any Better-Auth table
(the `User.tenantMemberships` relation is a Prisma-level back-relation only — no
column is added to `user`). Produced with the host procedure from
`packages/database/AGENTS.md`: `prisma migrate diff --from-url "$DATABASE_URL"
--to-schema-datamodel prisma/schema --script` (the schema is a folder since
ADR-018), written by hand, applied
with `prisma migrate deploy` — **not** `prisma migrate dev` (the DEV role has
no `CREATEDB`, so there is no shadow database; `P3014`).

### 12. Structured audit sink

Deny reasons, resolution errors, tenant selections, and every
`SystemDataAccess` call emit a single structured JSON line
(`{ proteusAudit: true, at, type, outcome, … }`) to server logs. **No database
audit table in v1** — that is a later capability.

### 13. Single UUIDv7 generator

`packages/database/src/id.ts` is the one site that generates ids for
Proteus-owned entities, via the `uuid` package's `v7`. Better Auth ids stay
TEXT. No `autoincrement()`, no `cuid()`, no UUIDv4 for new Proteus-owned models
(ADR-007).

### 14. No consuming-product tenant-owned domain model in v1

Tenancy Foundation v1 ships **no** tenant-owned domain model. `Tenant` and
`TenantMembership` are the tenancy *control plane* (GLOBAL), not tenant-owned
data. The first real tenant-owned models will come from **consuming products**
(e.g. a pilot product), not from the foundation — creating one here would be
scaffolding a capability that does not yet exist (root `AGENTS.md`).

Consequently, the isolation guarantees are validated with **test-only
fixtures**, never with a model shipped in the `prisma/schema/` folder or a
migration:

- `test/isolation.test.mjs` — a raw-SQL fixture table
  (`_test_tenant_scoped_record`), created and dropped by the test hooks and
  referenced by nothing else, exercised through a fixture repository that
  mirrors the canonical `TenantContext`-bound pattern: cross-tenant read,
  cross-tenant update, and cross-tenant delete all return nothing / affect 0
  rows; a forged scope is rejected; concurrent A/B repositories never leak.
- `test/prisma-extension.test.mjs` — the SECONDARY backstop's decision
  (`scopeOperationArgs`) is unit-tested directly: GLOBAL passes through, a
  non-GLOBAL model with no ambient scope **fails closed**, and with a scope
  `tenantId` is reinforced into every `where` / `data` shape.
- `test/schema-invariant.test.mjs` — the STRUCTURAL checker is proven against
  synthetic model definitions (one well-formed → accepted; several malformed →
  each rejected), so it stays meaningful while there is no real tenant-owned
  model in the schema.

**When the first real tenant-owned model is introduced (in a consuming
product), it MUST receive its own mandatory negative cross-tenant tests**
(create two tenants; attempt cross-tenant read/update/delete; assert failure) —
root `AGENTS.md` and ADR-003.

## PostgreSQL Row-Level Security — RLS-ready now, activation deferred

**Status: PLANNED. RLS is not enabled, configured, or partially enabled in
Tenancy Foundation v1.** It must never be described as IMPLEMENTED or
CONFIGURABLE until the dedicated ADR below is ACCEPTED and its implementation
has shipped.

**A. What "RLS-ready" means today.** The schema already has the shape an RLS
policy needs: `Tenant` / `TenantMembership` are a clean control plane, and the
STRUCTURAL invariant (§8, §9) guarantees every future tenant-owned model
carries a non-null `tenant_id uuid` column with an index — the exact column an
`ENABLE`/`FORCE ROW LEVEL SECURITY` policy filters on. No schema change is
required to *become* RLS-eligible.

**B. Why it is deferred.** As ADR-003 already records, enabling RLS safely
requires a solved connection/transaction-context story. With connection
pooling, the tenant identity a policy reads must be bound to the *transaction*,
not the session/connection, or one request's scope leaks into another's. That
mechanism is not built.

**C. What activation will require** (indicative, to be finalised in the ADR):

- a dedicated **least-privilege application database role** that does **not**
  bypass RLS (i.e. not the table owner / not `BYPASSRLS`);
- `ALTER TABLE … ENABLE ROW LEVEL SECURITY` **and** `FORCE ROW LEVEL SECURITY`
  on every tenant-owned table, with policies keyed on `tenant_id`;
- a **transaction-scoped** tenant context — `SET LOCAL` of a GUC (e.g.
  `SET LOCAL app.tenant_id = …`) at the start of every tenant-scoped
  transaction, read by the policies via `current_setting(...)`;
- the wiring that guarantees no tenant-scoped query ever runs outside such a
  transaction.

**D. The repository layer REMAINS after RLS.** RLS is added **beneath** the
existing `TenantContext`-bound repository layer as an additional, independent
enforcement tier — it does not replace it. Application code keeps going through
scoped repositories; RLS becomes a database-enforced backstop that holds even
if application code has a bug.

**E. Gated on a dedicated future ADR:** *"PostgreSQL RLS and Tenant Transaction
Context"* (not yet written). That ADR owns the role model, the policy
definitions, the `SET LOCAL` transaction wrapper, the pooling interaction, the
rollout (expand → enable `FORCE` → verify), and the test strategy.

**F. Discoverability.** This PLANNED status is recorded here, in
`docs/PRODUCT_CAPABILITIES.md`, in `packages/database/AGENTS.md`, and in
`ARCHITECTURE.md` (§7, §17).

## Rationale

Making `Tenant` + `TenantMembership` self-sufficient — and `Organization`
genuinely optional — is what keeps Proteus product-agnostic: a single-operator
product and a multi-org enterprise product both sit on the same isolation
boundary without one paying for the other's model. Deferring the
`Organization` relationship to a future ADR costs nothing now and avoids
baking a binding table into every deployment that may never use it.

The layered isolation (type + repository as the primary contract, extension +
ALS as loud backstop, schema invariant as structural guard, RLS as the future
database tier) turns "remember the tenant filter" into a precondition enforced
at four independent levels, without a generic repository per table.

Validating isolation with test-only fixtures rather than a shipped reference
model keeps the foundation's schema honest: it contains only real foundation
entities, and the first tenant-owned table a deployment ever gets is one its
own product defined.

## Alternatives Considered

- **Ship `Organization` + a 1:1 binding now (literal ADR-002 reading).**
  Rejected: forces an organization model on individual-user products and
  pre-commits a relationship no consumer has specified.
- **Ship a permanent reference tenant-owned model (`TenantScopedRecord`) as an
  isolation canary.** Considered and initially built; rejected because it
  permanently plants a purposeless table in every downstream schema and, once
  the migration is shared, can only be removed with a contract migration.
  Replaced with test-only fixtures.
- **A second, test-only Prisma schema + generated client for the fixture.**
  Rejected as over-engineered for this phase (extra codegen, a second client)
  on a resource-constrained host; a raw-SQL fixture table proves the same
  properties.
- **Enable RLS now.** Rejected per ADR-003 — unsolved pooling / transaction
  context.
- **Allow a `tenantId` override parameter on repositories "for system jobs".**
  Rejected — that is precisely what `SystemDataAccess` (audited, allowlisted)
  is for.

## Consequences

### Positive

- Individual-user and multi-org products share one isolation boundary.
- The shipped schema contains only real foundation entities; no scaffolding.
- Tenant resolution has one code path, fail-closed, with a closed set of deny
  reasons that is easy to test exhaustively.
- Four independent isolation tiers; a bug in any one does not by itself breach
  tenancy.
- RLS can be switched on later with **no schema migration** for the models
  that exist by then.

### Negative / Trade-offs

- No end-to-end test against a *real* Prisma tenant-owned model until a
  consuming product adds one; the backstop and the pattern are covered
  separately (unit + raw-SQL fixture) in the meantime.
- `Organization` work later carries its own ADR and, potentially, a data
  backfill for products that adopt it.
- The client-extension backstop's non-GLOBAL runtime path has no live consumer
  in v1 (only its decision function is exercised).

## Invariants

- `Tenant` exists in every deployment; `Organization` does not and is never
  assumed.
- `Tenant` ≠ `Organization` (ADR-002) — unchanged.
- `TenantMembership` carries no role / permission / entitlement / access
  decision.
- No `User` has a fixed `tenantId`.
- `TenantContext` / `TenantScope` is minted only by the `@proteus/tenancy`
  resolver, never by the client, never by feature code, never by a cast.
- Any missing / ambiguous / errored resolution step ⇒ deny; deny reasons are a
  closed, stable set; no partial context.
- The `proteus_active_tenant` cookie is a candidate only and is revalidated
  every request.
- No tenant-scoped repository method accepts a `tenantId` / scope override.
- A tenant-owned model operation with no ambient `TenantScope` fails loud.
- Every Prisma model is in `GLOBAL_MODELS` or is a well-formed tenant-owned
  model (structural test).
- `SystemDataAccess` requires a complete `SystemOperationContext` and audits
  every call; it is never a workaround for typing or a fast path for an
  ordinary feature.
- Proteus-owned ids are UUIDv7 from the single generator; Better Auth ids stay
  TEXT.
- Applied migrations are append-only once shared (ADR-007).
- RLS is PLANNED, not active; activation is gated on a dedicated future ADR and
  the repository layer remains beneath it.

## Agent Guidance

- Do not add an `Organization` model, an `organizationId` column, or an
  `Organization` ↔ `Tenant` binding as part of tenancy work. That is a separate
  future ADR.
- Do not add a tenant-owned domain model to `packages/database` beyond what
  ADR-018 designates. Tenant-owned domain models belong to consuming products;
  each one ships with its own negative cross-tenant tests. **ADR-018 (Product
  Persistence Foundation v1) settles the "where":** under the transitional v1,
  product `.prisma` model sources live in
  `packages/database/prisma/schema/product/**` (this schema project stays the
  one project), while product repositories / queries / domain logic live
  **outside** foundation packages on the allowlisted `@proteus/database/product`
  accessor. Follow ADR-018.
- Do not reconstruct `TenantContext` in feature code or accept a tenant id from
  the client without the full pipeline.
- Do not "fix" a type error by exporting the raw client or adding a `tenantId`
  parameter to a repository.
- Do not enable RLS, add RLS policies, or a bypass role, before the dedicated
  ADR exists.
- To do a sanctioned cross-tenant operation, use `SystemDataAccess` with a real
  `SystemOperationContext`.

## Validation

- Focused package tests (`node:test`): resolver pipeline incl. every deny
  reason, single-membership auto-resolve, spoofed cookie, forged context,
  concurrency (`@proteus/tenancy`); negative cross-tenant read/update/delete,
  forged-scope rejection, concurrency (`@proteus/database` isolation fixture);
  backstop fail-closed + `tenantId` reinforcement (`prisma-extension`);
  structural invariant checker incl. synthetic valid/malformed models
  (`schema-invariant`); `SystemDataAccess` context validation + audit emission.
- `prisma validate` passes; `prisma migrate status` reports the schema up to
  date; the DB has exactly `tenant` and `tenant_membership` (no
  tenant-owned/reference table); no `ALTER` on Better-Auth tables.
- Scoped `tsc --noEmit` and `eslint` for `@proteus/database` and
  `@proteus/tenancy` are clean. A full repo-wide `pnpm build` / `prisma
  generate` is **recommended and deferred** (resource-constrained host — root
  `AGENTS.md`, "Resource-Constrained Environment").
- Auth and i18n regression checks unaffected (no changes to those surfaces).

## References

- [ADR-002](ADR-002-tenant-model.md) — Tenant Model (refined here).
- [ADR-003](ADR-003-tenant-enforcement.md) — Tenant Enforcement (refined here).
- [ADR-005](ADR-005-proteus-access-v1.md) — Proteus Access V1 (authorization;
  not part of this phase).
- [ADR-006](ADR-006-prisma-data-access.md) — Prisma Data-Access Strategy.
- [ADR-007](ADR-007-migration-id-strategy.md) — Migration and ID Strategy.
- Future ADR (not yet written): *PostgreSQL RLS and Tenant Transaction
  Context*.
- `packages/tenancy/AGENTS.md`, `packages/database/AGENTS.md`,
  `docs/PRODUCT_CAPABILITIES.md`.
