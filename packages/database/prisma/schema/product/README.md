# `prisma/schema/product/` — consuming-product tenant-owned models

**This directory is empty in the Proteus foundation source.** Proteus ships no
consuming-product domain model (ADR-011 §14). Only this `README.md` and
`.gitkeep` are committed here.

A **product created from Proteus** (`proteus create`) places its own
tenant-owned Prisma model files here. This is the designated product
persistence area under **Product Persistence Foundation v1
([ADR-018](../../../../../docs/adr/ADR-018-product-persistence-foundation-v1.md))**.

## Rules (v1 — see ADR-018 for the full contract)

- **One** shared Prisma project / **one** generated client / **one** shared
  append-only migration history. Files here are composed into the single
  foundation Prisma project by Prisma's multi-file schema folder (6.19.3).
- Every model here is **tenant-owned** (never GLOBAL) and must have:
  - `tenantId String @map("tenant_id") @db.Uuid` — non-null;
  - `@@index([tenantId, …])` — a tenant index;
  - `@@unique([tenantId, …])` for every tenant-scoped semantic key (no
    tenant-independent `@@unique` / field-level `@unique` on such a key);
  - its own **mandatory negative cross-tenant test** (ADR-011 §14) — build its
    disposable fixture state (a test `User`, `Tenant`, and their ACTIVE
    membership) via the narrow, TEST-ONLY `@proteus/database/product-test-support`
    seam ([ADR-021](../../../../../docs/adr/ADR-021-product-cross-tenant-test-support-v1.md)),
    never `@proteus/database/test-support` (Foundation's own internal contract).
- **Do NOT declare a Prisma relation to the Foundation `Tenant` model.** A
  `tenant Tenant @relation(...)` field would force an opposite relation field on
  `Tenant`, i.e. an edit to `../foundation/tenancy.prisma` — which is
  forbidden (ADR-018 §4, §5A). Tenancy is referenced **structurally**, by the
  `tenant_id` column only. **Never edit anything under `../foundation/`** for
  product work.
- **Primary keys follow ADR-007:** declare an explicit `id String @id @db.Uuid`
  with **no** `@default(...)`. Do not use Prisma `@default(uuid())`, a
  PostgreSQL UUID default (`gen_random_uuid()`, `uuidv7()`), a second UUID
  generator, or a private Foundation ID helper. Mint the id in the application
  with `newId()` from `@proteus/database/product`.
- Product **repositories, queries, and domain logic live outside foundation
  packages** (`apps/web/` or a product package), on the narrow allowlisted
  `@proteus/database/product` seam — `withProductTenantDb(...)` — never the base
  client or other `@proteus/database` internals.
- **Product migrations** live in the shared history at
  `../migrations/` (i.e. `packages/database/prisma/schema/migrations/` — Prisma
  6.19.3 resolves the migrations directory INSIDE the schema folder), named
  `<timestamp>_product_<name>`. Because the model declares no Prisma `Tenant`
  relation, `prisma migrate diff` will **not** emit the tenant foreign key —
  hand-author it into the migration:

  ```sql
  ALTER TABLE "<table>" ADD CONSTRAINT "<table>_tenant_id_fkey"
    FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE;
  ```

- `proteus create` **excludes** this directory's product model files and
  `*_product_*` migrations from a newly generated product — only this
  `README.md` / `.gitkeep` are inherited.

## Copy-paste starting point

`prisma/schema/product/mission.prisma`:

```prisma
/// Product-owned, tenant-scoped. No Prisma relation to `Tenant` (ADR-018 §5A);
/// the tenant_id -> tenant(id) FK is hand-authored in the `_product_` migration.
model Mission {
  id        String   @id @db.Uuid
  tenantId  String   @map("tenant_id") @db.Uuid
  name      String
  createdAt DateTime @default(now()) @map("created_at")

  @@unique([tenantId, name])
  @@index([tenantId])
  @@map("mission")
}
```

Repository (in `apps/web/` or a product package):

```ts
import { newId, withProductTenantDb } from "@proteus/database/product";
import type { TenantContext } from "@proteus/tenancy";

export function missionRepository(ctx: TenantContext) {
  return {
    list: () =>
      withProductTenantDb(ctx, ({ prisma, tenantId }) =>
        prisma.mission.findMany({ where: { tenantId } })),
    create: (input: { name: string }) =>
      withProductTenantDb(ctx, ({ prisma, tenantId }) =>
        prisma.mission.create({ data: { id: newId(), ...input, tenantId } })),
  };
}
```

This is an **explicitly transitional** arrangement (ADR-018 §9 lists the v2 exit
criteria). Do not reopen the location/ownership decision during normal product
work.
