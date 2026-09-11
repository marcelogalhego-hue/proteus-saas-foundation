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
 * This root entrypoint is NOT broadened for consuming-product persistence.
 * Under ADR-018 (Product Persistence Foundation v1) a product's tenant-owned
 * models, migrations, and repositories are product-owned and live OUTSIDE the
 * foundation packages; product code reaches the database only through the
 * dedicated `@proteus/database/product` seam (`withProductTenantDb`, `newId`).
 * The Foundation itself still ships no tenant-owned domain model; the
 * tenant-scoped repository pattern and the fail-closed backstop are proven by
 * `test/` fixtures. Do NOT add product repository factories or the raw client
 * here.
 */

export { GLOBAL_MODELS, type GlobalModelName } from "./global-models.js";

export {
  type TenantScope,
  ForgedTenantScopeError,
} from "./tenant-scope.js";

export { TenantScopeRequiredError } from "./prisma-extension.js";
