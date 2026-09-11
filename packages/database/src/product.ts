import type { PrismaClient } from "@prisma/client";

import { getScopedPrismaClient } from "./client.js";
import { assertTenantScope, runWithTenantScope, type TenantScope } from "./tenant-scope.js";

/**
 * PUBLIC subpath `@proteus/database/product` — the consuming-product
 * persistence seam (ADR-018 — Product Persistence Foundation v1).
 *
 * This is the ONLY sanctioned way for product / application code to reach the
 * database for its own tenant-owned models. It is deliberately narrow: a
 * product gets tenant-scoped database access bound to an already-validated
 * `TenantContext`, and builds its own repositories on top. Proteus owns the
 * mechanism (the Prisma project, the one generated client, the tenant-scope
 * enforcement and the fail-closed backstop); the product owns the semantics
 * (its models, repository methods, business queries, and product-specific
 * authorization composition).
 *
 * What this subpath DOES expose: `withProductTenantDb` (the tenant-scoped unit
 * of work), `newId` (the canonical Foundation UUIDv7 generator — ADR-007, so a
 * product never invents its own generator and never needs `@default(uuid())`
 * / a DB UUID default), the `ProductTenantDb` / `TenantScope` types, and the
 * two isolation error classes. Nothing else.
 *
 * What this subpath does NOT expose, and product code must never reach for:
 *  - the base (un-scoped) Prisma client;
 *  - `getScopedPrismaClient` / `getBasePrismaClient` / client construction;
 *  - `runWithTenantScope` / `AsyncLocalStorage` / the ambient-scope machinery;
 *  - `mintTenantScope` or any `TenantScope` minting primitive;
 *  - the Prisma client extension (`tenantScopeExtension`) internals;
 *  - `isValidUuid` / `isValidUuidV7` or any other `./id` helper, an alternative
 *    UUID algorithm, or the raw `uuid` dependency;
 *  - any other `@proteus/database` internal module.
 *
 * The lint boundary (`no-restricted-imports`, `@proteus/eslint-config`) blocks
 * this subpath everywhere except `apps/web` and product-owned packages, exactly
 * as it blocks `@proteus/database/access` / `/audit` / `/files` / … outside
 * their one owning package.
 *
 * No `import "server-only"` here — same as every other `@proteus/database`
 * subpath barrel; the boundary is enforced by lint, and the seam is only ever
 * consumed from server-side product code.
 */

/** The tenant-scoped database handle a product repository callback receives. */
export interface ProductTenantDb {
  /**
   * The validated tenant id for this unit of work. Force it into every
   * `where` / `data` your repository builds (the extension also reinforces it,
   * as a backstop — do not rely on the backstop alone).
   */
  readonly tenantId: string;
  /**
   * A tenant-scoped Prisma client. Use ONLY the model delegates for your
   * product's own models (`prisma.<yourModel>.…`). Every tenant-owned model
   * operation on it is reinforced with `tenantId`; an operation on a
   * tenant-owned model that somehow runs outside a `withProductTenantDb`
   * callback fails closed with `TenantScopeRequiredError`. It is NOT the base
   * client and there is no supported way to obtain one from here.
   */
  readonly prisma: PrismaClient;
}

/**
 * Run `fn` with tenant-scoped database access for `tenantContext` (ADR-018).
 *
 * `tenantContext` MUST be a genuine `TenantContext` produced by
 * `@proteus/tenancy`'s fail-closed resolver — it is a branded `TenantScope`.
 * A forged / hand-built / cast object is rejected up front with
 * `ForgedTenantScopeError`; a missing or invalid context never degrades into
 * unrestricted database access.
 *
 * Typical use — a product repository factory in `apps/web/` or a product
 * package:
 *
 * ```ts
 * import { newId, withProductTenantDb } from "@proteus/database/product";
 *
 * export function missionRepository(ctx: TenantContext) {
 *   return {
 *     list: () =>
 *       withProductTenantDb(ctx, ({ prisma, tenantId }) =>
 *         prisma.mission.findMany({ where: { tenantId } })),
 *     create: (input) =>
 *       withProductTenantDb(ctx, ({ prisma, tenantId }) =>
 *         prisma.mission.create({ data: { id: newId(), ...input, tenantId } })),
 *   };
 * }
 * ```
 *
 * The `Mission` model declares an explicit `id String @id @db.Uuid` primary key
 * with **no** `@default(...)` — the id is minted in the application by `newId()`
 * (ADR-007: one canonical UUIDv7 generator, no database default).
 *
 * The product never holds `prisma` outside a scoped callback, so "forgot the
 * tenant scope" is structurally impossible. Always returns a Promise; a bad
 * `tenantContext` yields a rejected Promise (`ForgedTenantScopeError`), never a
 * synchronous throw and never unrestricted access.
 */
export async function withProductTenantDb<T>(
  tenantContext: TenantScope,
  fn: (db: ProductTenantDb) => Promise<T>,
): Promise<T> {
  assertTenantScope(tenantContext);
  const prisma = getScopedPrismaClient();
  // `await fn(...)` INSIDE the `runWithTenantScope` callback — not just
  // `() => fn(...)`. A Prisma model op is a lazy `PrismaPromise`: returning it
  // unawaited lets `AsyncLocalStorage.run` tear the scope down before the query
  // executes, so the extension backstop would not fire for the ordinary
  // `withProductTenantDb(ctx, ({ prisma }) => prisma.mission.findMany(...))`
  // call. Awaiting here keeps the ambient scope alive for the whole unit of
  // work (same idiom as every tenant-scoped repository factory in this package).
  return runWithTenantScope(tenantContext, async () =>
    await fn({ tenantId: tenantContext.tenantId, prisma }),
  );
}

/**
 * The canonical Proteus identifier generator (ADR-007) — re-exported here so a
 * consuming product mints its tenant-owned entity ids the same way the
 * Foundation does, without importing a `@proteus/database` internal module.
 *
 * Returns a canonical lowercase **UUIDv7** string (application-generated,
 * time-ordered, opaque). Product models therefore declare
 * `id String @id @db.Uuid` with **no** `@default(...)`; the id is supplied in
 * `data: { id: newId(), ... }`. Do NOT use Prisma `@default(uuid())`, a
 * PostgreSQL UUID default, or a second generator.
 */
export { newId } from "./id.js";

/**
 * `TenantContext` type re-export so product code can type its repository
 * factories without importing a `@proteus/database` internal module. At a call
 * site, pass `@proteus/tenancy`'s `TenantContext` (it extends this).
 */
export type { TenantScope } from "./tenant-scope.js";

/** Thrown by `withProductTenantDb` when the passed context is not a genuine, resolver-minted `TenantContext`. */
export { ForgedTenantScopeError } from "./tenant-scope.js";

/** Thrown if a tenant-owned model operation runs outside a `withProductTenantDb` callback. */
export { TenantScopeRequiredError } from "./prisma-extension.js";
