import { PrismaClient } from "@prisma/client";

import { tenantScopeExtension } from "./prisma-extension.js";
import { requireTestDatabaseUrl, withTestDatabaseSafetyGuard } from "./test-database-safety.js";

/**
 * The ONE Prisma connection for this process (ADR-006 — `packages/database`
 * owns connection lifecycle). Two views onto the same underlying client:
 *
 *  - `getBasePrismaClient()` — the plain client. Used by the Better Auth
 *    adapter, the tenancy resolver's control-plane reads, and `SystemDataAccess`.
 *    It is NOT exported from `@proteus/database`'s public entrypoint.
 *
 *  - `getScopedPrismaClient()` — `base.$extends(tenantScopeExtension)`. The
 *    DEFENSE-IN-DEPTH client the first real tenant-bound repository will use:
 *    it throws if a tenant-owned model is queried with no ambient `TenantScope`
 *    and reinforces `tenantId` on supported top-level operations. Same
 *    connection pool as base (`$extends` wraps, it does not open a new
 *    connection). Tenancy Foundation v1 ships NO tenant-owned model, so nothing
 *    routes through the non-global path at runtime yet; that path's decision
 *    logic is `scopeOperationArgs` in `prisma-extension.ts` and is unit-tested
 *    directly (`test/prisma-extension.test.mjs`), and the end-to-end scoping
 *    pattern is covered by `test/isolation.test.mjs` against a test-only
 *    fixture table (ADR-011).
 *
 * No `import "server-only"` here: this is a pure runtime module the
 * isolation-layer test suite imports directly. The client-bundle guarantee is
 * enforced on `@proteus/database`'s public entrypoints and by lint on the
 * internal subpaths.
 *
 * Proteus Test Database Safety / Isolation v1 (ADR-026): under
 * `NODE_ENV === "test"`, this is also the ONE chokepoint that redirects every
 * Foundation/Product data-access path (every repository, `SystemDataAccess`,
 * `test-support.ts`, `product-test-support.ts` — none of them construct their
 * own `PrismaClient`) away from the runtime `DATABASE_URL` and onto an
 * explicitly configured, verified `TEST_DATABASE_URL` — there is no fallback.
 * `requireTestDatabaseUrl()` fails closed synchronously (NODE_ENV + config-
 * level identity); `withTestDatabaseSafetyGuard` additionally makes the very
 * first query wait on the async marker/connected-identity proof before it is
 * allowed to reach PostgreSQL. In any other `NODE_ENV`, this branch does not
 * run and behavior is completely unchanged.
 */

let base: PrismaClient | undefined;
let scoped: PrismaClient | undefined;

export function getBasePrismaClient(): PrismaClient {
  if (base) return base;
  if (process.env.NODE_ENV === "test") {
    const testUrl = requireTestDatabaseUrl();
    base = withTestDatabaseSafetyGuard(new PrismaClient({ datasourceUrl: testUrl }), testUrl, process.env.DATABASE_URL);
  } else {
    base = new PrismaClient();
  }
  return base;
}

export function getScopedPrismaClient(): PrismaClient {
  // `tenantScopeExtension` is a `query`-only extension: it adds no client
  // methods and removes none, so the extended client is API-compatible with
  // `PrismaClient` at every call site (the model delegates we use). The cast
  // keeps those delegates strongly typed for repository code; `$extends`'s own
  // return type (`DynamicClientExtensionThis<…>`) would erase them to `unknown`.
  scoped ??= getBasePrismaClient().$extends(tenantScopeExtension) as unknown as PrismaClient;
  return scoped;
}
