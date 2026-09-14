/**
 * INTERNAL subpath `@proteus/database/directory` — the Tenant Member
 * Directory read seam (ADR-023).
 *
 * Lint (`no-restricted-imports`) restricts this subpath to `@proteus/directory`
 * ONLY — normal product / application code must not query `User` /
 * `TenantMembership` directly and bypass the safe-display-field boundary
 * `@proteus/directory` enforces.
 *
 * `@proteus/database` never imports `@proteus/directory` — the dependency
 * direction is strictly `directory -> database` (acyclic, ADR-001).
 *
 * No `import "server-only"`: consumed only by `@proteus/directory` (itself
 * server-only) and this package's tests.
 */

export {
  createTenantMemberReader,
  encodeTenantMemberCursor,
  type TenantMemberReader,
  type TenantMemberView,
  type TenantMemberPage,
  type TenantMemberPageResult,
} from "./directory-repositories.js";
