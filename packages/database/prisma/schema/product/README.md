# `prisma/schema/product/` — consuming-product tenant-owned models

**This directory is empty in the Proteus foundation source.** Proteus ships no
consuming-product domain model (ADR-011 §14, invariant 23).

A **product created from Proteus** (`proteus create`) places its own
tenant-owned Prisma model files here — this is the designated product
persistence area under **Product Persistence Foundation v1
([ADR-018](../../../../../docs/adr/ADR-018-product-persistence-foundation-v1.md))**.

Rules (v1 — see ADR-018 for the full contract):

- One shared Prisma project / one generated client / one shared append-only
  migration history. Files here are composed into the single foundation Prisma
  project by Prisma's multi-file schema folder (Prisma 6.19.3).
- Every model here is **tenant-owned**: non-null `tenantId String @db.Uuid`, a
  `[tenantId, …]` index, tenant-inclusive uniqueness where applicable, a
  relation to the foundation `Tenant`, and its own **mandatory negative
  cross-tenant test** (ADR-011 §14). A model here is never GLOBAL.
- Product **repositories, queries, and domain logic live outside foundation
  packages** (in `apps/web/` or a product package), on the narrow allowlisted
  `@proteus/database/product` accessor — never the base client or other
  `@proteus/database` internals.
- Product migrations go in the shared `packages/database/prisma/migrations/`
  directory, named `<timestamp>_product_<name>`.
- `proteus create` **excludes** this directory's product model files (and
  `*_product_*` migrations) from a newly generated product — only this
  `README.md` / `.gitkeep` are inherited.

This is an **explicitly transitional** arrangement (ADR-018 §9 lists the v2
exit criteria). Do not reopen the location/ownership decision during normal
product work.
