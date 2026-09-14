import type { TenantContext } from "@proteus/tenancy";
import { assertTenantScope, mintTenantScope } from "@proteus/database/tenancy";
import type { ProductTestTenant } from "@proteus/database/product-test-support";
import { requireTestDatabaseUrl } from "@proteus/database/test-database-safety";

/**
 * PUBLIC, TEST-ONLY subpath `@proteus/audit/product-test-support` —
 * Product Test Actor Context v1 (ADR-022, extending ADR-021).
 *
 * ADR-011 §14's mandatory negative cross-tenant test does NOT require
 * exercising `@proteus/audit/server`'s `withAuditTransaction` — direct
 * fixture seeding through `@proteus/database/product`'s `withProductTenantDb`
 * remains valid and sufficient for that test on its own
 * (`@proteus/database/product-test-support`, ADR-021).
 *
 * Separately, a product test may want to exercise a REAL mutation path that
 * uses Foundation's audit-wrapped transaction seam end-to-end.
 * `withAuditTransaction`'s declared parameter is `@proteus/tenancy`'s
 * `TenantContext` — not the bare `TenantScope` ADR-021's fixture already
 * provides — and it derives its actor solely from `tenantContext.actor.userId`
 * (there is no separate actor argument). This subpath is the ONE narrow,
 * sanctioned way to bridge the two: `createProductTestAuditContext` converts
 * an ADR-021 `ProductTestTenant` fixture into a genuine `TenantContext`.
 *
 * Why this lives HERE, not in `@proteus/database`: `packages/database` never
 * depends on `@proteus/tenancy` (the dependency direction is strictly
 * `tenancy -> database`, acyclic per ADR-001), so it cannot import
 * `TenantContext` and could only ever hand-duplicate its shape — a real
 * architectural risk (a Foundation contract with two independent authors,
 * one of which cannot even type-check against the original). `packages/audit`
 * legitimately depends on BOTH `@proteus/database` (for the ADR-021 fixture)
 * and `@proteus/tenancy` (for the real `TenantContext` type), and it is the
 * package that actually owns the contract this seam exists to satisfy
 * (`withAuditTransaction`'s parameter). The return type below is imported
 * from `@proteus/tenancy` directly and checked against with `satisfies` — not
 * a structurally-similar local copy.
 *
 * What this subpath DOES expose: exactly one function,
 * `createProductTestAuditContext`. Nothing else.
 *
 * What this subpath does NOT expose, and product test code must never reach
 * for:
 *  - Arbitrary actor fabrication. The actor is always
 *    `fixture.userId` — the SAME disposable `User`
 *    `@proteus/database/product-test-support` already created. There is no
 *    parameter to mint a context for a different, caller-chosen user id.
 *  - An inconsistent fixture. If `fixture.tenantId` does not match
 *    `fixture.scope.tenantId` (the branded value), this throws rather than
 *    silently trusting the plain string — `tenantId` is always read off the
 *    VALIDATED `scope`, never off the plain field directly.
 *  - A forged fixture. `fixture.scope` is validated with `assertTenantScope`
 *    before anything is read from it — a hand-built object that merely LOOKS
 *    like a `ProductTestTenant` (unbranded `scope`) is rejected, not honored.
 *  - `SystemDataAccess`, any production control-plane/admin API, or the raw
 *    Prisma client — this function performs no database access at all; it is
 *    a pure transform of an already-created fixture's data.
 *  - `@proteus/tenancy`'s real fail-closed resolution pipeline
 *    (`resolveTenantContext`, cookies, HTTP headers). The returned context is
 *    minted directly, the same shortcut `@proteus/audit`'s own test suite
 *    already uses for its fixtures — it proves nothing about Auth/Tenancy's
 *    own resolution logic, only that a real, disposable actor+tenant pair
 *    exists for the mutation under test.
 *
 * TEST-ONLY, twice over — mirroring ADR-021's `@proteus/database/
 * product-test-support` exactly. First, the lint boundary
 * (`@proteus/eslint-config`'s `no-restricted-imports`) blocks this subpath
 * everywhere by default, including `apps/web`; a product's own
 * `eslint.config.js` must allow it ONLY for its test files
 * (`PRODUCT_TEST_RESTRICTED_IMPORT_PATTERNS`, `tooling/eslint`) — never for
 * its production files. Second, as defense in depth, this function goes
 * through the shared Proteus Test Database Safety / Isolation v1 contract
 * (ADR-026) — `requireTestDatabaseUrl()`, from `@proteus/database/
 * test-database-safety` — instead of a locally-duplicated NODE_ENV-only
 * check: `NODE_ENV === "test"` EXACTLY plus an explicitly configured,
 * non-overlapping `TEST_DATABASE_URL` are both required before this returns.
 * This function itself performs no database access, but every realistic
 * caller immediately hands the result to `withAuditTransaction`, which does
 * — failing here fails fast, at the same point `getBasePrismaClient()`'s own
 * guard would fail a moment later anyway.
 *
 * No `import "server-only"` here — same as every other test-only subpath
 * barrel; the boundary is enforced by lint, and this seam is only ever
 * consumed from `node:test` files.
 */

/** Thrown when a `ProductTestTenant`'s plain `tenantId` does not match its own branded `scope.tenantId`. */
export class InconsistentProductTestFixtureError extends Error {
  constructor(
    readonly fixtureTenantId: string,
    readonly scopeTenantId: string,
  ) {
    super(
      `createProductTestAuditContext: fixture.tenantId ("${fixtureTenantId}") does not match ` +
        `fixture.scope.tenantId ("${scopeTenantId}") — refusing an inconsistent fixture.`,
    );
    this.name = "InconsistentProductTestFixtureError";
  }
}

/**
 * Convert a `ProductTestTenant` fixture (`@proteus/database/product-test-support`,
 * ADR-021) into a genuine `TenantContext` — pass directly to
 * `@proteus/audit/server`'s `withAuditTransaction`. The actor is always the
 * fixture's own disposable `userId`; the tenant id is always read from the
 * fixture's VALIDATED, branded `scope` — never from a plain string alone.
 *
 * Throws if the fixture's `scope` is not a genuine, database-minted
 * `TenantScope` (`ForgedTenantScopeError`), or if `fixture.tenantId` does not
 * match `fixture.scope.tenantId` (`InconsistentProductTestFixtureError`).
 */
export function createProductTestAuditContext(fixture: ProductTestTenant): TenantContext {
  requireTestDatabaseUrl();
  assertTenantScope(fixture.scope);
  if (fixture.tenantId !== fixture.scope.tenantId) {
    throw new InconsistentProductTestFixtureError(fixture.tenantId, fixture.scope.tenantId);
  }
  return mintTenantScope({
    tenantId: fixture.scope.tenantId,
    tenantSlug: fixture.tenantSlug,
    tenantStatus: "ACTIVE",
    actor: Object.freeze({ userId: fixture.userId }),
    membership: Object.freeze({ status: "ACTIVE" as const, joinedAt: new Date() }),
    accessBasis: "TENANT_MEMBERSHIP" as const,
    resolvedAt: new Date(),
  }) satisfies TenantContext;
}
