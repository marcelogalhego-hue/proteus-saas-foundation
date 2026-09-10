# ADR-018 — Product Persistence Foundation v1

Status: ACCEPTED
Implementation: PENDING (architecture is accepted; the schema folder, the
`@proteus/database/product` accessor, the `_product_` migration convention, and
the `proteus create` exclusions do not exist yet — see §16)
Date: 2026-09-10

## Context

Proteus ships **no** consuming-product tenant-owned domain model. ADR-011 §14
states that the first such models "belong to the consuming product," but the
foundation never defined **where** a product's Prisma declarations, migrations,
and `TenantContext`-bound repositories physically live or who owns the generated
client and migration history. `ARCHITECTURE.md` §18.1 recorded this as an open
architectural question.

A pilot product — the first real consuming product — performed a technical inspection
and confirmed the stack constraints on **Prisma 6.19.3** (the pinned version;
`packages/database/AGENTS.md`):

- One Prisma project ⇒ one datasource config, one generated client, one
  `_prisma_migrations` table.
- Prisma 6.19.3 multi-file schema **folders** are supported and compose freely
  *within one project*, but do **not** assemble `.prisma` declarations
  contributed by arbitrary product **packages** as separate projects.
- Two Prisma projects targeting the same PostgreSQL schema collide on the fixed
  `_prisma_migrations` table. Genuinely independent product migration histories
  therefore require a **separate PostgreSQL schema** (a namespace on one
  connection — not a separate datasource) **or** a future Prisma
  capability/version.
- A separate product Prisma project ⇒ a separate generated client ⇒
  `withAuditTransaction` (one interactive transaction on one client) can no
  longer span a product mutation **and** a foundation `AuditEvent` — breaking
  the ADR-013 §9A atomicity guarantee unless new cross-client transaction
  machinery is built.
- A genuinely product-owned Prisma project additionally requires new **reusable
  foundation** work: product-client integration, a reusable tenant-scope
  extension for that client, reusable structural tenant checks, and installer
  support for multiple migration projects.

The architectural direction remains **product-owned persistence**. The question
this ADR answers is *how to get there safely given the current stack*, weighing
architectural purity against operational simplicity: Proteus is meant to be a
conventional, understandable, self-hosted foundation, so any persistence
architecture that introduces multiple Prisma clients, migration pipelines,
PostgreSQL schemas, transaction coordination, or installer complexity must show
that the ownership benefit justifies the cost. The first real consumer currently
has **zero** domain models.

## Decision

Product Persistence **v1** is an **explicitly transitional bridge**: each
consuming product **contributes** its tenant-owned domain models to the single
foundation Prisma project, with a **logical** (not physical) Product/Foundation
ownership boundary enforced by folder layout, a narrow allowlisted accessor,
`AGENTS.md` guidance, the `proteus create` template manifest, and tests. It is
**not** the desired final physical ownership boundary. A future **Product
Persistence v2** ADR moves to a genuinely product-owned Prisma project when a
§7 exit criterion is met.

### 1. One datasource, one project, one client, one history

- **One PostgreSQL datasource** — one connection, one credential, one
  `DATABASE_URL`. No second datasource.
- **One Prisma schema project**, owned by `packages/database`.
- **One foundation-owned generated Prisma Client** (`@proteus/database`'s).
- **One append-only migration history** (`packages/database/prisma/migrations/`,
  ADR-007 unchanged).

### 2. Where product Prisma declarations live

`packages/database` converts its single `schema.prisma` into a **schema folder**
(standard in Prisma 6.19.3):

- `prisma/schema/foundation/**` — foundation-owned models (Better Auth, tenancy
  control plane, Access, Audit, Files, Invites). Changed only by foundation
  work.
- `prisma/schema/product/**` — **product-authored** tenant-owned models.
  **Empty in the Proteus source** (a committed `product/README.md` + `.gitkeep`
  only). Each derived product populates it **after `proteus create`**.

Physically this is inside a foundation package for v1 — an accepted, documented
trade-off, not the final boundary (§7).

### 3. The public Product Persistence contract — `@proteus/database/product`

The public persistence seam is **`@proteus/database/product`**, a new
lint-allowlisted subpath (allowlisted to `apps/web` + product packages). The
Product Persistence public contract is deliberately **narrow**:

1. `@proteus/database/product` is the **smallest public persistence primitive**
   required by v1. For v1 it MAY return the existing `TenantContext`-bound
   scoped Prisma client (`getScopedPrismaClient()` — `base.$extends(
   tenantScopeExtension)`), already bound to a resolved `TenantContext`.
2. Products **build their own repositories** on top of this accessor.
3. Product repository / domain logic remains **product-owned** and lives outside
   foundation packages.
4. Products **must not** import or depend on foundation database internals
   outside this documented subpath — not the base Prisma client, not
   `AsyncLocalStorage` details, not `$extends` details, not `tenantScopeExtension`
   internals, not internal client construction, not any other non-public
   database machinery.
5. The implementation **behind** this accessor stays **foundation-owned** and
   may evolve freely while preserving the documented contract.

This ADR does not expand the accessor API beyond what the accepted architecture
requires.

### 4. Ownership — Foundation vs Product

**Foundation owns:** the Prisma project infrastructure; the generated client;
`TenantContext` integration; the tenant-safety machinery (`tenantScopeExtension`
+ the `AsyncLocalStorage` backstop); the structural tenant invariants
(`schema-invariant.test.mjs`); the migration machinery; and the generic
transactional / audit primitives (`withAuditTransaction`, …).

**Product owns:** its Prisma model *meaning*; its domain behavior; its
repositories; its product-specific queries; its product-specific authorization
composition (`requirePermission(<product permission>)` around a call); and its
product-specific tests (including the mandatory negative cross-tenant test,
ADR-011 §14).

**No pilot-specific — or any product-specific — repository or model belongs
in `packages/database`.** The only product-authored files under `packages/database`
are the `.prisma` model sources in `prisma/schema/product/**` and the
`_product_`-named migration directories.

### 5. Tenant safety, structural invariants, Tenant reference, audit atomicity

- **Tenant safety inherits for free.** Product models are non-GLOBAL models in
  the one project, so `tenantScopeExtension` reinforces `tenantId` on every
  product-model operation and the `AsyncLocalStorage` backstop throws
  `TenantScopeRequiredError` on an unscoped operation. Products use the canonical
  `TenantContext`-bound repository pattern from `packages/database/AGENTS.md`
  (no method takes a `tenantId`; mutations use `updateMany` / `deleteMany` with
  `{ id, tenantId }`).
- **Structural invariants inherit for free.** `schema-invariant.test.mjs` runs
  over the whole schema folder (foundation + product) and requires every model
  to be GLOBAL or a well-formed tenant-owned model (non-null `tenant_id uuid`,
  index, tenant-inclusive uniqueness). Product models are automatically subject
  to it.
- **Product → Foundation `Tenant` reference.** A native Prisma relation to
  `Tenant` is available (same project): `tenantId String @db.Uuid` + index +
  `tenant Tenant @relation(...)`, with a tenant-inclusive composite FK
  `(tenant_id, id)` where a child relationship needs DB-level cross-tenant
  safety (mirroring the Access models). `ON DELETE` is the product's choice
  (foundation tenant-owned tables use `CASCADE`).
- **Transactional audit atomicity is preserved, unchanged.**
  `withAuditTransaction(tenantContext, cb)` opens one interactive transaction on
  the one shared client; `cb(tx, audit)` runs the product mutation on `tx`
  (cast to the client transaction type, exactly as ADR-013 and
  `packages/database/AGENTS.md` already describe) and `audit.record(...)` on the
  same `tx`. Both commit or both roll back. **Preserving this guarantee on
  Prisma 6.19.3 is the primary reason v1 keeps one client** — a separate product
  client cannot share the transaction.

### 6. Shared migration history — a KNOWN, UNSOLVED v1 pressure point

For v1 there is **one** append-only migration timeline
(`packages/database/prisma/migrations/`). Product-authored migrations use the
documented **`_product_` naming convention** (`<timestamp>_product_<name>`),
authored with the same hand-written `prisma migrate diff … --script` flow
already documented in `packages/database/AGENTS.md`, applied by
`prisma migrate deploy`.

**A shared, append-only timeline means future foundation updates must coexist
safely with migrations already authored by consuming products** — ordering,
interleaving, and reconciliation of foundation migrations that are
timestamp-earlier than existing product migrations.

**ADR-018 does NOT solve this.** It is an explicit **design input** to the
separate, still-open question **"Derived Product Foundation Updates"**
(`ARCHITECTURE.md` §18.2). It is recorded here as a known Product Persistence v1
pressure point exposed by the first real consumer. This ADR does **not** define
an update / synchronize mechanism and does **not** modify `proteus.source.json`
provenance behavior or schema.

### 7. `proteus create` must be fail-closed against product-artifact leakage

A future `proteus create` implementation MUST exclude product persistence
artifacts when the source material contains them, protecting against inheritance
of:

- product Prisma declarations (`prisma/schema/product/**`, except the committed
  `README.md` / `.gitkeep`);
- product migrations (`prisma/migrations/*_product_*/`);
- any other explicitly product-owned persistence artifact.

The eventual implementation and its tests must be **fail-closed** enough that a
domain model authored by one consuming product cannot silently appear in a
newly created product. **This ADR does not implement these exclusions** — that
is a separate reviewed task; the template manifest is code-owned truth mirrored
byte-for-byte in `proteus.template.json` (ADR-017 §4), and both plus their tests
change together.

### 8. PostgreSQL schema arrangement

Product Persistence v1 stays on the **existing conventional PostgreSQL
arrangement** — a single schema (`public`) with a `product_` table-name
convention (`@@map`) for product models. **Prisma's `multiSchema` preview is NOT
enabled** for cosmetic namespace separation in v1; preview-feature complexity is
not introduced without a demonstrated requirement. A dedicated `product`
PostgreSQL **namespace** may be part of Product Persistence v2 (as an
implementation requirement of a product-owned project's independent migration
history) — **without** implying a separate datasource, connection, or
credential, and therefore **not** the multi-schema / multi-datasource
architecture ("option C").

### 9. v2 exit criteria — v1 cannot become permanent by inertia

Hitting **any** of the following reopens the architecture in a "Product
Persistence v2" ADR:

1. **Prisma capability** materially improves the composition / independent
   migration model — e.g. a Prisma version that composes model sources from a
   separate product package, **or** supports an independent product migration
   history on the shared datasource without `_prisma_migrations` collision and
   without a second credential.
2. **Real consuming-product migration complexity** makes the shared history
   materially painful — e.g. a product genuinely needs to deploy its migrations
   independently of foundation migrations in production, the shared schema
   folder becomes unmanageable at its model count, or foundation updates
   repeatedly conflict with product migrations (§6 / §18.2).
3. **The Product/Foundation ownership boundary begins to erode** — product code
   leaks into `packages/database` beyond `prisma/schema/product/**`, the
   `_product_` migrations, and the allowlisted accessor (product repository
   logic, product enums referenced by foundation code).
4. **Create-from-derived-product artifact subtraction proves fragile** — if
   `proteus create` from a derived product becomes a real workflow and the
   manifest exclusion of product artifacts is not reliably fail-closed.

## Alternatives Considered

- **B2/C — a genuinely product-owned Prisma project now.** Cleanest ownership
  boundary. On Prisma 6.19.3 it needs a separate generated client, a reusable
  tenant-scope extension rebuilt for it, reusable structural checks, dual-project
  installer support, and a `product` PostgreSQL schema for the second
  `_prisma_migrations`. It **breaks** `withAuditTransaction` atomicity unless new
  cross-client transaction machinery is built. Rejected for **v1** as
  operationally premature — the cost is not justified while the first consumer
  has zero domain models — but retained as the **v2** direction.
- **B1 — product-authored sources assembled into the one foundation project.**
  The inspection judged this "largely a cosmetic ownership boundary plus an
  assembly mechanism; migration history and generated client remain Foundation
  owned." That assessment is **accepted as accurate**: this ADR *is* a
  disciplined B1 (allowlisted accessor + folder + docs + manifest + tests +
  explicit transitional framing + exit criteria). For v1, a **logical** boundary
  enforced by convention and tooling is sufficient and proportionate; the
  physical boundary is deferred to v2 with concrete triggers — not disguised as
  the final architecture.
- **A separate PostgreSQL schema alone (no separate project).** Prisma cannot
  split one project's migration history across schemas, so this does not by
  itself yield an independent product history; `multiSchema` would only namespace
  tables at preview-feature cost (§8). Not adopted in v1.

## Risks / backlog

- **A — Shared migration timeline vs foundation updates (§6).** The primary
  known v1 pressure point; an explicit input to `ARCHITECTURE.md` §18.2, not
  solved here.
- **B — Physical boundary is logical only (§2, §4).** Product `.prisma` sources
  live inside `packages/database`; enforced by the allowlisted accessor,
  manifest exclusions, `AGENTS.md`, and tests rather than by package separation.
  Exit: §9.
- **C — `create` subtraction (§7).** Fail-closed manifest exclusions are
  required; a hole means product models could be inherited. Implementation +
  tests are a separate reviewed task.
- **D — Prisma 7 (§9.1).** Prisma 7 moves connection config to `prisma.config.ts`
  + driver adapters and may relax schema composition and/or the migration model;
  the v2 ADR must preserve audit atomicity through whatever cross-project
  transaction seam Prisma 7 provides (or by routing audit-significant product
  writes through a foundation transactional primitive).

## Consequences

### Positive

- No new infrastructure: one datasource, one client, one history, one schema.
- Tenant safety, structural invariants, and audit-transaction atomicity are
  preserved with **zero new code** — the existing machinery covers product
  models automatically.
- `proteus install` and `proteus doctor` are unchanged.
- Smallest comprehensible surface for developers and coding agents: "put models
  in `prisma/schema/product/`, write your repositories on `@proteus/database/
  product`, run `pnpm proteus install`."
- A clean, criteria-gated promotion path to a genuinely product-owned project.

### Negative / Trade-offs

- Product persistence physically resides in a foundation package for v1.
- One shared migration timeline couples foundation and product migration
  ordering (§6) — an unsolved interaction handed to §18.2.
- The Product/Foundation boundary is convention- and tooling-enforced, not
  physical.
- `packages/database` moves from a single `schema.prisma` to a schema folder
  (mechanical), and gains one allowlisted subpath and two manifest exclusions.

## Invariants

- Product Persistence v1 uses **one** PostgreSQL datasource, **one** Prisma
  project, **one** foundation-owned generated client, and **one** append-only
  migration history.
- The **only** public product persistence entrypoint is
  `@proteus/database/product`. Product code never imports the base Prisma
  client, `tenantScopeExtension`, the `AsyncLocalStorage` primitives, or any
  other non-public `@proteus/database` machinery.
- Product-authored files under `packages/database` are limited to
  `prisma/schema/product/**` and `<timestamp>_product_<name>/` migration
  directories. No product repository, query, or domain logic lives in
  `packages/database`.
- Every product tenant-owned model is a well-formed tenant-owned model
  (non-null `tenant_id uuid`, index, tenant-inclusive uniqueness) and is covered
  by `schema-invariant.test.mjs`; every product tenant-owned model ships its own
  negative cross-tenant test (ADR-011 §14, unchanged).
- `withAuditTransaction` remains the atomic seam for "product mutation +
  `AuditEvent`"; product audit events use the product namespace (ADR-013).
- `proteus create` must be **fail-closed** against inheriting product Prisma
  declarations, product migrations, or other product persistence artifacts.
- Product Persistence v1 is **transitional**. Hitting any §9 exit criterion
  reopens the architecture; v1 must not become the permanent architecture by
  inertia.
- ADR-018 does **not** define a derived-product update / synchronize mechanism
  and does **not** change `proteus.source.json` behavior or schema; "Derived
  Product Foundation Updates" (§18.2) stays open and distinct.

## Agent Guidance

- **Architecture is ACCEPTED; implementation is PENDING.** The
  `prisma/schema/product/` folder, the `@proteus/database/product` accessor, the
  `_product_` migration convention, and the `proteus create` exclusions **do not
  exist yet**. Normal consuming-product persistence work must **wait** until
  Product Persistence v1 has been delivered and verified. Do not create the
  folder, the accessor, product models, or product migrations as part of
  ordinary product work before then.
- During normal product development, **follow ADR-018** — do not reopen the
  location / ownership decision. If a real §9 exit criterion appears, surface it
  as a "Product Persistence v2" question; do not act on it unilaterally.
- Do not add a tenant-owned domain model, a product repository, or a
  product-specific query to `packages/database`. Product repositories are built
  on `@proteus/database/product` in the product's own layer.
- Do not enable Prisma `previewFeatures` (`multiSchema` or otherwise) for
  product persistence without a demonstrated requirement and its own decision.
- The shared-migration-history interaction with later Proteus changes is
  unsolved — see `ARCHITECTURE.md` §18.2. Do not design an updater or overload
  provenance.

## Validation

When implemented (a separate reviewed task), at minimum:

- `schema-invariant.test.mjs` exercised against a synthetic product model in
  `prisma/schema/product/` (accepted) and malformed variants (rejected).
- A negative cross-tenant test template shipped for consuming products.
- `create.test.mjs` asserts `prisma/schema/product/**` and `*_product_*`
  migration directories are **excluded** by `proteus create`, while
  `prisma/schema/product/README.md` **is** inherited; the manifest ↔
  `proteus.template.json` parity test still passes.
- A `withAuditTransaction` test covering a product-model mutation + `AuditEvent`
  that both commit, and one where the audit insert fails and the product
  mutation rolls back.
- `proteus install` / `proteus doctor` behavior unchanged (one
  `_prisma_migrations`, one client).

## References

- ADR-011 §14 (no consuming-product tenant-owned domain model in v1; this ADR
  resolves the "where" it left open).
- ADR-006 (Prisma data-access strategy — no direct client import).
- ADR-007 (migration + ID strategy — append-only history, UUIDv7).
- ADR-013 §9A (`withAuditTransaction` atomicity).
- ADR-016 (install / bootstrap — `migrate deploy`, `generate`), ADR-017
  (`proteus create` — template manifest, fail-closed allowlist).
- `ARCHITECTURE.md` §18.1 (resolved by this ADR) and §18.2 (Derived Product
  Foundation Updates — remains open; §6 above is an input to it).
- `packages/database/AGENTS.md` (canonical `TenantContext`-bound repository
  pattern; hand-written `migrate diff` flow).
