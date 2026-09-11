# ADR-018 — Product Persistence Foundation v1

Status: ACCEPTED
Implementation: IMPLEMENTED (the Prisma schema folder
`packages/database/prisma/schema/` with `foundation/**` + empty `product/**` +
`migrations/`, the `@proteus/database/product` seam (`withProductTenantDb`), the
`<timestamp>_product_<name>` migration convention, the origin-aware structural
invariant, the `_product_`-migration tenant-FK check, and the fail-closed
`proteus create` exclusions all exist and are gated by tests. The clean-room
consumer simulation (`packages/database/test/product-clean-room.test.mjs`) is the
release gate. §5A was added during implementation after the clean-room test
proved a Prisma `Tenant` relation on a product model forces a forbidden
`foundation/**` edit.)
Date: 2026-09-10
Implemented: 2026-09-10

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
- **One append-only migration history**
  (`packages/database/prisma/schema/migrations/` — Prisma 6.19.3 resolves the
  migrations directory INSIDE the configured schema folder; ADR-007 unchanged).

### 2. Where product Prisma declarations live

`packages/database` uses a Prisma **schema folder** (standard in Prisma 6.19.3),
converted from the single `schema.prisma` — configured via `package.json`
`prisma.schema = "prisma/schema"`:

- `prisma/schema/datasource.prisma` — the `generator` + `datasource` blocks.
- `prisma/schema/foundation/**` — foundation-owned models (Better Auth, tenancy
  control plane, Access, Audit, Files, Invites). Changed only by foundation
  work.
- `prisma/schema/product/**` — **product-authored** tenant-owned models.
  **Empty in the Proteus source** (a committed `product/README.md` + `.gitkeep`
  only). Each derived product populates it **after `proteus create`**.

Physically this is inside a foundation package for v1 — an accepted, documented
trade-off, not the final boundary (§9 exit criteria).

### 3. The public Product Persistence contract — `@proteus/database/product`

The public persistence seam is **`@proteus/database/product`**, a
lint-allowlisted subpath (allowlisted to `apps/web` + product packages, the
inverse of the internal `@proteus/database/*` subpaths). The Product Persistence
public contract is deliberately **narrow**:

1. `@proteus/database/product` is the **smallest public persistence primitive**.
   As delivered it exports **`withProductTenantDb(tenantContext, fn)`** — it
   validates `tenantContext` (a forged / cast object throws
   `ForgedTenantScopeError`), then runs `fn({ tenantId, prisma })` inside the
   ambient `TenantScope`, where `prisma` is the existing `TenantContext`-bound
   scoped client (`getScopedPrismaClient()` — `base.$extends(
   tenantScopeExtension)`). A tenant-owned operation that escapes the callback
   fails closed with `TenantScopeRequiredError`. It also re-exports **`newId`**
   — the canonical Foundation UUIDv7 generator (ADR-007) — so product code mints
   tenant-owned entity ids the Foundation way (`data: { id: newId(), … }`) with
   no separate generator, no Prisma `@default(uuid())`, and no database UUID
   default; product models declare an explicit `id String @id @db.Uuid` with no
   `@default`. Also exported: the `ProductTenantDb` / `TenantScope` types and
   the two error classes. Nothing else — no base client, no
   `getScopedPrismaClient` / `runWithTenantScope` / `mintTenantScope`, no
   `isValidUuid` / `isValidUuidV7` / raw `uuid`, no extension internals.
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
`_product_`-named migration directories. In particular, **`prisma/schema/foundation/**`
is never edited by product work** — a product does not add a back-relation field
(or anything else) to the Foundation `Tenant` model. §5A defines how a product
model references tenancy without touching a Foundation file.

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
  to be GLOBAL or a well-formed tenant-owned model. For a **product-owned**
  model the required shape is: non-null `tenantId String @db.Uuid`
  (`@map("tenant_id")`), a tenant index (`@@index([tenantId, …])`), and
  tenant-inclusive uniqueness for every tenant-scoped semantic key
  (`@@unique([tenantId, …])` — no tenant-independent `@@unique` / `@unique` on a
  tenant-scoped key). A product-owned model is **not** required to declare a
  Prisma `tenant Tenant @relation(...)` field (see §5A). Foundation-owned
  tenant models keep their existing relation rules. Product models are otherwise
  automatically subject to the invariant.
- **Product → Foundation `Tenant` reference — see §5A.** A product model
  references tenancy **structurally** (`tenant_id` column) and the PostgreSQL
  foreign key `tenant_id → tenant(id)` is authored by the **product migration**,
  not by a Prisma relation field.
- **Transactional audit atomicity is preserved, unchanged.**
  `withAuditTransaction(tenantContext, cb)` opens one interactive transaction on
  the one shared client; `cb(tx, audit)` runs the product mutation on `tx`
  (cast to the client transaction type, exactly as ADR-013 and
  `packages/database/AGENTS.md` already describe) and `audit.record(...)` on the
  same `tx`. Both commit or both roll back. **Preserving this guarantee on
  Prisma 6.19.3 is the primary reason v1 keeps one client** — a separate product
  client cannot share the transaction.

### 5A. Product → Foundation `Tenant` reference: structural, not a Prisma relation

Stage 8 of the v1 implementation (clean-room consumer simulation) empirically
established that requiring a product model to declare
`tenant Tenant @relation(fields: [tenantId], references: [id], …)` forces
Prisma 6.19.3 to require the **opposite relation field** on the Foundation
`Tenant` model (`prisma validate` error P1012 otherwise). That is an edit to
`prisma/schema/foundation/tenancy.prisma`, which §4 forbids, and it causes
**product leakage**: `proteus create` run from a derived product would carry
that Foundation-file back-relation into the next product, whose schema then
references a model that `proteus create` correctly dropped — the next product
fails `prisma validate`. Teaching `proteus create` to semantically rewrite
Foundation Prisma files is explicitly rejected: `create` excludes product-owned
artifacts, it does not understand and surgically edit product-specific changes
inside Foundation schema.

The v1 contract is therefore:

1. **A product-owned tenant-scoped model references tenancy structurally**, via a
   non-null `tenantId String @db.Uuid` (`@map("tenant_id")`) column plus the
   tenant index and tenant-inclusive uniqueness of §5 — the same tenant-safety
   shape every tenant-owned model has.
2. **A Prisma-level `Tenant` relation field is NOT required** for a product-owned
   model, and the structural-invariant tooling MUST NOT require one. (A product
   MAY still model relations **among its own** product models normally.)
3. **Product code must not require any modification of the Foundation `Tenant`
   model** — or any `prisma/schema/foundation/**` file. The Foundation `Tenant`
   model acquires no product-specific back-relations.
4. **The real PostgreSQL foreign key `tenant_id → tenant(id)` is authored in the
   `_product_` migration** by the product, alongside the `CREATE TABLE`. Because
   the Prisma datamodel does not express the relation, `prisma migrate diff`
   will not emit this FK; the product adds it to the migration SQL by hand
   (the same hand-authored `migrate diff … --script` flow already documented in
   `packages/database/AGENTS.md`).
5. **Database referential integrity remains mandatory.** Absence of a Prisma
   relation does not mean absence of a foreign key. Every tenant-owned product
   table has a real `FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id")` with
   the lifecycle the contract requires — normally `ON DELETE CASCADE`, matching
   Foundation tenant-owned tables.
6. **This is an intentional v1 ownership boundary**, chosen so that Foundation
   knows nothing about individual product domain models and `proteus create`
   never has to reason about Foundation schema contents — not an accidental
   workaround of a Prisma limitation.
7. **This decision may be reconsidered under the existing §9 v2 exit criteria**
   if a future Prisma composition capability lets a product express the relation
   without editing a Foundation file (e.g. cross-file model extension, or model
   sources contributed by a separate product package).

The clean-room / release gate proves this end to end: `foundation/tenancy.prisma`
is byte-identical before and after a product adds a model; the `_product_`
migration contains the required tenant FK; and `proteus create` from the derived
product yields a next product that still passes `prisma validate` / `prisma
generate`.

**Primary keys — ADR-007, unchanged.** Product-owned persistent entities use the
Foundation ID policy defined by **ADR-007** (application-generated UUIDv7; one
canonical generator; no database default for a persistent-entity primary key),
reached through this same public boundary: `newId` is re-exported from
`@proteus/database/product`. A product model declares `id String @id @db.Uuid`
with **no** `@default(...)`, and writes `data: { id: newId(), … }`. ADR-007
remains the source of truth for ID generation; this is only a cross-reference.

### 6. Shared migration history — a KNOWN, UNSOLVED v1 pressure point

For v1 there is **one** append-only migration timeline
(`packages/database/prisma/schema/migrations/` — the migrations directory lives
INSIDE the schema folder, where Prisma 6.19.3 resolves it for a multi-file
schema). Product-authored migrations use the documented **`_product_` naming
convention** (`<timestamp>_product_<name>`),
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

### 7. `proteus create` is fail-closed against product-artifact leakage

`proteus create` excludes product persistence artifacts when the source material
contains them, protecting against inheritance of:

- product Prisma declarations (`prisma/schema/product/**`, except the committed
  `README.md` / `.gitkeep`);
- product migrations (`prisma/schema/migrations/*_product_*/`, matched by
  `productPersistence.productMigrationDirPattern`);
- any other explicitly product-owned persistence artifact.

This is fail-closed: a domain model authored by one consuming product cannot
silently appear in a newly created product. The rule lives in the code-owned
template manifest (`tooling/installer/template-manifest.mjs`,
`productPersistence`), mirrored byte-for-byte in `proteus.template.json`
(ADR-017 §4); `tooling/installer/create-core.mjs` applies it in `buildCopyPlan`.
`tooling/installer/test/create.test.mjs` covers propagation of synthetic product
models/migrations (excluded), canonical `README.md` / `.gitkeep` (kept),
Foundation schema + migrations (kept), unrelated `product`-segment paths (kept),
and a clean Foundation source (no product gate triggered). The end-to-end proof
is `packages/database/test/product-clean-room.test.mjs` steps 10–11.

`proteus create` protection is **exclusion of product-owned artifacts only**. It
does **not** parse, understand, or rewrite Foundation Prisma model files. This is
why §4 / §5A keep product changes entirely inside `prisma/schema/product/**` and
`_product_` migrations and out of `prisma/schema/foundation/**`: a product model
that stayed structural (no Prisma `Tenant` relation) leaves every Foundation
schema file byte-identical, so plain exclusion is sufficient and fail-closed.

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
   manifest exclusion of product artifacts is not reliably fail-closed, or a
   product's persistence changes stop being fully contained in
   `prisma/schema/product/**` + `_product_` migrations (so plain exclusion no
   longer yields a valid next product — §5A, §7).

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
- **C — `create` subtraction (§7).** Implemented and fail-closed
  (`tooling/installer/template-manifest.mjs` `productPersistence` +
  `create-core.mjs` + `create.test.mjs` + the clean-room gate). Residual risk:
  the exclusion is only as good as the manifest patterns — a product artifact
  outside `prisma/schema/product/**` and the `_product_` migration name would
  not be caught (a §9 exit trigger).
- **D — Prisma 7 (§9.1).** Prisma 7 moves connection config to `prisma.config.ts`
  + driver adapters and may relax schema composition and/or the migration model;
  the v2 ADR must preserve audit atomicity through whatever cross-project
  transaction seam Prisma 7 provides (or by routing audit-significant product
  writes through a foundation transactional primitive).
- **E — Product `Tenant` FK is migration-authored, not Prisma-expressed
  (§5A).** A product model references tenancy structurally; the
  `tenant_id → tenant(id)` foreign key (normally `ON DELETE CASCADE`) is written
  by hand into the `_product_` migration and is **not** produced by
  `prisma migrate diff`. It is enforced by the clean-room / product-migration
  verification (`productMigrationTenantFkFindings` — a targeted check for the
  `FOREIGN KEY ("tenant_id") REFERENCES "tenant"` + `ON DELETE CASCADE` clause),
  not by the Prisma schema. Exit: a §9 Prisma-capability improvement that lets
  the relation be expressed without editing a Foundation file.

## Consequences

### Positive

- No new infrastructure: one datasource, one client, one history, one schema.
- Tenant safety and audit-transaction atomicity are preserved by the **existing**
  runtime machinery — it covers product models automatically. The structural
  invariant tooling gains a small product-vs-Foundation split (a product model is
  held to the tenant-safety shape but not to the Foundation relation rule) plus a
  targeted `_product_`-migration foreign-key check (§5A) — no runtime code
  changes.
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
- A product model's `Tenant` foreign key is expressed in SQL in the `_product_`
  migration, not in the Prisma schema (§5A) — one hand-authored `ALTER TABLE …
  ADD CONSTRAINT … FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE
  CASCADE` per product table, verified by the clean-room / product-migration
  check rather than by `prisma validate`.
- `packages/database` moved from a single `schema.prisma` to the schema folder
  `prisma/schema/` (`datasource.prisma` + `foundation/**` + empty `product/**` +
  `migrations/`; configured via `package.json` `prisma.schema`), and gained one
  allowlisted subpath (`./product`) plus the `productPersistence` manifest
  block. The eight historical migrations + `migration_lock.toml` relocated
  byte-identical into `prisma/schema/migrations/`.

## Invariants

- Product Persistence v1 uses **one** PostgreSQL datasource, **one** Prisma
  project, **one** foundation-owned generated client, and **one** append-only
  migration history.
- The **only** public product persistence entrypoint is
  `@proteus/database/product` (`withProductTenantDb`, `newId`, the
  `ProductTenantDb` / `TenantScope` types, the two isolation errors). Product
  code never imports the base Prisma client, `tenantScopeExtension`, the
  `AsyncLocalStorage` primitives, a private ID helper, an alternative UUID
  algorithm, or any other non-public `@proteus/database` machinery.
- Product-owned persistent entities follow ADR-007: an explicit
  `id String @id @db.Uuid` with **no** `@default`, minted by `newId()` from
  `@proteus/database/product`. No Prisma `@default(uuid())`, no database UUID
  default, no second generator.
- Product-authored files under `packages/database` are limited to
  `prisma/schema/product/**` and `<timestamp>_product_<name>/` migration
  directories. No product repository, query, or domain logic lives in
  `packages/database`.
- Every product tenant-owned model is a well-formed tenant-owned model
  (non-null `tenant_id uuid`, tenant index, tenant-inclusive uniqueness) and is
  covered by `schema-invariant.test.mjs`. A product-owned model is **not**
  required to declare a Prisma `tenant Tenant @relation(...)` field and product
  work never edits `prisma/schema/foundation/**`; the Foundation `Tenant` model
  acquires no product back-relation (§4, §5A). The PostgreSQL foreign key
  `tenant_id → tenant(id)` (normally `ON DELETE CASCADE`) is authored in the
  model's `_product_` migration and verified by the clean-room / product-migration
  check. Every product tenant-owned model ships its own negative cross-tenant
  test (ADR-011 §14, unchanged).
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

- **Architecture is ACCEPTED; implementation is IMPLEMENTED.** The
  `prisma/schema/product/` folder (empty in the Proteus source — `README.md` +
  `.gitkeep`), the `@proteus/database/product` seam (`withProductTenantDb`), the
  `<timestamp>_product_<name>` migration convention, and the `proteus create`
  exclusions all exist. A consuming product populates `prisma/schema/product/**`
  **after `proteus create`**; the Proteus source itself never adds a product
  model or a `_product_` migration.
- During normal product development, **follow ADR-018** — do not reopen the
  location / ownership decision. If a real §9 exit criterion appears, surface it
  as a "Product Persistence v2" question; do not act on it unilaterally.
- Do not add a tenant-owned domain model, a product repository, or a
  product-specific query to `packages/database`. Product repositories are built
  on `@proteus/database/product` in the product's own layer, using
  `withProductTenantDb(tenantContext, ({ prisma, tenantId }) => …)`.
- A product tenant-owned model references tenancy **structurally**
  (`tenantId String @db.Uuid` + tenant index + tenant-inclusive uniqueness) and
  declares **no** Prisma `Tenant` relation field. Never edit
  `prisma/schema/foundation/tenancy.prisma` (or any `foundation/**` file) for
  product work. Author the `tenant_id → tenant(id)` foreign key (normally
  `ON DELETE CASCADE`) directly in the `_product_` migration SQL — `prisma
  migrate diff` will not generate it (§5A).
- Product entity primary keys follow **ADR-007**: `id String @id @db.Uuid` with
  **no** `@default`; mint the id with `newId()` from `@proteus/database/product`
  (`data: { id: newId(), … }`). Do not use `@default(uuid())`, a PostgreSQL
  UUID default, a second UUID generator, or a private `@proteus/database` ID
  helper.
- Do not enable Prisma `previewFeatures` (`multiSchema` or otherwise) for
  product persistence without a demonstrated requirement and its own decision.
- The shared-migration-history interaction with later Proteus changes is
  unsolved — see `ARCHITECTURE.md` §18.2. Do not design an updater or overload
  provenance.

## Validation — delivered (all green)

- **`packages/database/test/schema-invariant.test.mjs`** — origin-aware
  structural invariant. A relation-less synthetic product model under
  `prisma/schema/product/` is accepted; malformed variants (missing `tenantId`,
  nullable / wrong-typed / unmapped `tenantId`, missing tenant index,
  tenant-independent uniqueness, a field-level `@unique`, or a Prisma `Tenant`
  relation) are each rejected. Foundation-owned models keep their existing
  relation rule; the Foundation invariant is not globally weakened. A dedicated
  test proves a product model needs no edit to `foundation/tenancy.prisma`.
- **`packages/database/test/migration-convention.test.mjs`** +
  **`test/fixtures/migration-rules.mjs`** — `<timestamp>_product_<name>` naming;
  `productMigrationTenantFkFindings` (the §5A tenant-FK check); a repo guard that
  every `_product_` migration in the shared history carries the
  `FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") … ON DELETE CASCADE`.
- **`packages/database/test/product-seam.test.mjs`** — the
  `@proteus/database/product` surface is exactly
  `{ withProductTenantDb, ForgedTenantScopeError, TenantScopeRequiredError }`;
  fail-closed on a forged context and outside the callback.
- **`packages/database/test/product-runtime-safety.test.mjs`** — tenant A/B
  isolation through the seam; no unscoped path; `withAuditTransaction` product
  mutation + `AuditEvent` both commit / both roll back.
- **`tooling/installer/test/create.test.mjs`** — `prisma/schema/product/**` and
  `*_product_*` migration directories are excluded by `proteus create`;
  `README.md` / `.gitkeep` inherited; unrelated `product`-segment paths kept;
  clean Foundation source triggers no product gate; manifest ↔
  `proteus.template.json` parity holds.
- **`packages/database/test/product-clean-room.test.mjs`** — the RELEASE GATE:
  `proteus create` a product; add a structural (relation-less) tenant-owned
  product model under `prisma/schema/product/**`; every
  `prisma/schema/foundation/**` file is **byte-identical** before/after;
  `prisma validate` / `prisma generate` succeed; the `_product_` migration
  carries the hand-authored tenant FK (`prisma migrate diff` does not emit it);
  a repository built only on `@proteus/database/product` passes tenant A/B
  isolation and product-mutation + `AuditEvent` atomicity; `proteus create`
  **from** that derived product yields a second product that has Foundation
  persistence + the canonical empty product scaffolding, contains no reference
  to the product model anywhere, and itself passes `prisma validate` /
  `prisma generate`.
- `proteus install` / `proteus doctor` behavior unchanged (one
  `_prisma_migrations`, one client) — no installer code changed for v1.
- A negative cross-tenant test remains **mandatory per product tenant-owned
  model** (ADR-011 §14); consuming products author it in their own layer.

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
