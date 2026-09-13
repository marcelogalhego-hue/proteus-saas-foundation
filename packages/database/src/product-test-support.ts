import { createSystemDataAccess, type SystemOperationContext } from "./system-data-access.js";
import { createTestUser, deleteTestUser, deleteTestTenants } from "./test-support.js";
import { mintTenantScope, type TenantScope } from "./tenant-scope.js";
import { newId } from "./id.js";

/**
 * PUBLIC, TEST-ONLY subpath `@proteus/database/product-test-support` —
 * Product Cross-Tenant Test Support v1 (ADR-021).
 *
 * ADR-011 §14 requires every consuming-product tenant-owned model to ship its
 * own mandatory negative cross-tenant test (create two tenants; attempt a
 * cross-tenant read/update/delete; assert failure). A test under `product/**`
 * needs disposable Foundation identity/tenancy state to do that — a `User`, a
 * `Tenant`, and the ACTIVE membership connecting them — plus a `TenantScope`
 * it can hand straight to `@proteus/database/product`'s `withProductTenantDb`.
 * This subpath is the ONE narrow, sanctioned way to get that state, and it is
 * responsible ONLY for that: provisioning the disposable fixture. It is
 * deliberately NOT responsible for producing anything shaped like
 * `@proteus/tenancy`'s `TenantContext` — see ADR-022 below.
 *
 * What this subpath DOES expose: `createProductTestTenant` (a disposable
 * User + Tenant + ACTIVE membership, atomically, returned as one fixture with
 * a genuine `TenantScope`) and `cleanupProductTestTenant` (deterministic
 * teardown). Call `createProductTestTenant` TWICE for the two independent
 * tenants a negative cross-tenant test needs. Nothing else is exposed.
 *
 * What this subpath does NOT expose, and product test code must never reach
 * for:
 *  - `@proteus/database/test-support`'s full internal contract — the raw
 *    Prisma client (`getTestPrismaClient`), direct `TenantStatus` /
 *    `TenantMembershipStatus` mutation, RBAC role fixtures, invite / audit /
 *    file fixtures, the access-scope bypass, and everything else it exposes
 *    for Foundation's OWN test suites. This seam wraps exactly the three
 *    primitives a cross-tenant test needs (user, tenant, membership) and
 *    nothing more — it is not a rebrand of that contract.
 *  - `SystemDataAccess` / `SystemOperationContext` / `provisionTenant` /
 *    `provisionTenantWithOwnerAccess`, or any other production
 *    control-plane/admin API — used internally to build the fixture, never
 *    returned to the caller.
 *  - Any RBAC (`Role` / `RoleAssignment`) or product-domain fixture. A
 *    negative cross-tenant test only needs tenant identity; it is not the
 *    place for permission grants or product-specific setup — Foundation does
 *    not define a product's domain fixtures (ADR-020).
 *  - `@proteus/tenancy`'s `TenantContext` (or anything shaped like it).
 *    `packages/database` never depends on `@proteus/tenancy` (the dependency
 *    direction is strictly `tenancy -> database`, acyclic per ADR-001), so
 *    this module could not honestly reproduce that type even if it tried —
 *    an earlier draft of ADR-022 attempted a structurally-equivalent local
 *    copy here and was corrected specifically because it duplicated a
 *    contract this package does not own and cannot verify against the real
 *    type. A product test that needs a genuine `TenantContext` — to exercise
 *    `@proteus/audit/server`'s `withAuditTransaction` end-to-end — uses the
 *    separate, audit-owned adapter, `@proteus/audit/product-test-support`'s
 *    `createProductTestAuditContext(fixture)`, which converts THIS fixture
 *    into a real `TenantContext` from the package that actually owns that
 *    type and can type-check against it directly. ADR-011 §14's mandatory
 *    negative cross-tenant test does not need that at all — direct fixture
 *    seeding through `withProductTenantDb` remains valid and sufficient for
 *    it on its own.
 *
 * TEST-ONLY, twice over. First, the lint boundary
 * (`@proteus/eslint-config`'s `no-restricted-imports`) blocks this subpath
 * everywhere by default; a product's own `eslint.config.js` must allow it
 * ONLY for its test files (`PRODUCT_TEST_RESTRICTED_IMPORT_PATTERNS`,
 * `tooling/eslint`) — never for its production files, even though both live
 * under the same `product/<name>/` package. Second, as defense in depth on
 * top of that lint boundary, every export here refuses to run unless
 * `NODE_ENV === "test"` EXACTLY — production, development, and any
 * undefined/other value are all rejected. This is strictly test-only, not
 * merely "not production": a caller must explicitly run with `NODE_ENV=test`
 * to use this seam at all (e.g. `NODE_ENV=test node --test test/` in a
 * product's own test script). This guard does not by itself prove the caller
 * is a genuine test file — the lint boundary is what confines it to test
 * files — but unlike a production-only check it also refuses an ordinary
 * `pnpm dev` / local script / any other non-test invocation.
 *
 * No `import "server-only"` here — same as every other `@proteus/database`
 * subpath barrel; the boundary is enforced by lint, and this seam is only
 * ever consumed from `node:test` files.
 */

function assertTestOnlyEnv(fnName: string): void {
  if (process.env.NODE_ENV !== "test") {
    const current = process.env.NODE_ENV === undefined ? "undefined" : JSON.stringify(process.env.NODE_ENV);
    throw new Error(
      `${fnName}: @proteus/database/product-test-support is strictly test-only — it requires ` +
        `NODE_ENV="test" (current: ${current}). It refuses to run in production, development, or any ` +
        `other/undefined environment.`,
    );
  }
}

/**
 * A disposable Foundation identity/tenancy fixture for a product's negative
 * cross-tenant test.
 */
export interface ProductTestTenant {
  /** The disposable `Tenant`'s id. */
  readonly tenantId: string;
  /**
   * The disposable `Tenant`'s slug — a plain fact, not part of any
   * `TenantContext`-shaped construct. Exposed so a downstream, differently-
   * owned test adapter (`@proteus/audit/product-test-support`, ADR-022) can
   * build a real `TenantContext` without this package needing to know or
   * reproduce that type.
   */
  readonly tenantSlug: string;
  /** The disposable `User`'s id — holds the sole ACTIVE membership in `tenantId`. */
  readonly userId: string;
  /**
   * A genuine, branded `TenantScope` for `tenantId` — pass directly to
   * `@proteus/database/product`'s `withProductTenantDb`. Deliberately not a
   * full `TenantContext` (no slug / actor / membership / accessBasis): a
   * product's tenant-owned repository needs only `tenantId`, and
   * `withProductTenantDb` accepts any genuine `TenantScope`.
   */
  readonly scope: TenantScope;
}

function systemContext(): SystemOperationContext {
  return {
    actor: { kind: "service", id: "product-test-support" },
    reason: "product cross-tenant test fixture (ADR-021)",
    correlationId: newId(),
  };
}

/**
 * Create one disposable `User`, one disposable `Tenant`, and the ACTIVE
 * membership connecting them, atomically — the same
 * `SystemDataAccess.provisionTenant` primitive `packages/database`'s own
 * isolation test suites already use for exactly this purpose. Returns a
 * `TenantScope` ready for `withProductTenantDb`. Call it TWICE to get the two
 * independent tenants a negative cross-tenant test (ADR-011 §14) needs.
 */
export async function createProductTestTenant(): Promise<ProductTestTenant> {
  assertTestOnlyEnv("createProductTestTenant");
  const user = await createTestUser();
  const tenant = await createSystemDataAccess(systemContext()).provisionTenant({
    slug: `product-test-${newId()}`,
    name: "Product Test Tenant",
    ownerUserId: user.id,
  });
  return {
    tenantId: tenant.id,
    tenantSlug: tenant.slug,
    userId: user.id,
    scope: mintTenantScope({ tenantId: tenant.id }),
  };
}

/**
 * Deterministically tear down a fixture created by
 * {@link createProductTestTenant} — deleting the `Tenant` cascades its
 * membership; the disposable `User` is deleted separately.
 */
export async function cleanupProductTestTenant(fixture: ProductTestTenant): Promise<void> {
  assertTestOnlyEnv("cleanupProductTestTenant");
  await deleteTestTenants(fixture.tenantId);
  await deleteTestUser(fixture.userId);
}
