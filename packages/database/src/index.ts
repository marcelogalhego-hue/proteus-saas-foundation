import "server-only";

/**
 * Prisma data-access boundary — PUBLIC entrypoint (ADR-006, ADR-007, ADR-011).
 *
 * What is exported here: the `TenantScope` type (feature code holds/passes it
 * but cannot mint one), the `GLOBAL_MODELS` classification, and the isolation
 * errors so callers can catch them.
 *
 * What is NOT and never will be exported here: the raw `PrismaClient`, the
 * `TenantScope` minting primitive, the tenancy control-plane reads, or
 * `SystemDataAccess`. Those live behind the `@proteus/database/auth-adapter`,
 * `@proteus/database/tenancy` and `@proteus/database/system` internal subpaths,
 * each lint-allowlisted to exactly one consuming package.
 *
 * Tenant-owned repository FACTORIES will be added here when the first real
 * tenant-owned model exists (it will come from a consuming product, not the
 * foundation — ADR-011). Tenancy Foundation v1 ships no tenant-owned domain
 * model; the tenant-scoped repository pattern and the fail-closed backstop are
 * proven by `test/` fixtures instead. When that first factory lands, follow the
 * pattern this package's `AGENTS.md` describes — do NOT export the raw client.
 */

export { GLOBAL_MODELS, type GlobalModelName } from "./global-models.js";

export {
  type TenantScope,
  ForgedTenantScopeError,
} from "./tenant-scope.js";

export { TenantScopeRequiredError } from "./prisma-extension.js";
