/**
 * INTERNAL subpath `@proteus/database/access` (ADR-006, ADR-011, ADR-012).
 *
 * The Access / RBAC persistence contract for `@proteus/access` ONLY — lint
 * (`no-restricted-imports`) forbids any other package or app from importing it,
 * exactly like `@proteus/database/tenancy` / `@proteus/database/system`.
 *
 * Rationale (ADR-012 §5): feature/application code must not be able to create a
 * `RoleAssignment` or `RolePermission` directly and thereby bypass
 * `@proteus/access`'s administrative permission checks. `packages/access` is the
 * sole sanctioned runtime consumer; `SystemDataAccess` is the sole sanctioned
 * bootstrap/maintenance path.
 *
 * Exposes:
 *  - `createAccessRepository(scope)` — the `TenantContext`-bound aggregate repo
 *    (reads + admin writes; no `tenantId` override on any method);
 *  - GLOBAL permission-catalog reads;
 *  - the structured audit sink (so `@proteus/access` emits one line format);
 *  - row/result types.
 *
 * No `import "server-only"`: consumed only by `@proteus/access` (itself
 * server-only) and this package's tests; the boundary is enforced by lint.
 * `@proteus/database` never imports `@proteus/access` (acyclic — ADR-001).
 */

export { roleIsAssignable } from "./role-assignability.js";

export {
  createAccessRepository,
  LastOwnerRemovalError,
  UnknownPermissionError,
  type AccessRepository,
  type RoleRow,
  type RoleAssignmentRow,
  type EffectiveAccess,
} from "./access-repositories.js";

export {
  listPermissionDefinitions,
  findPermissionDefinition,
  listActivePermissionIds,
  OWNER_ROLE_KEY,
  ADMIN_ROLE_KEY,
  MEMBER_ROLE_KEY,
  DEFAULT_ADMIN_PERMISSION_IDS,
  type PermissionDefinitionRow,
} from "./access-control-plane.js";

export {
  emitAuditEvent,
  setAuditClock,
  type AuditEvent,
  type AuditActor,
  type AuditOutcome,
} from "./audit.js";

export {
  type TenantScope,
  assertTenantScope,
  isTenantScope,
  ForgedTenantScopeError,
} from "./tenant-scope.js";

// User Access Lifecycle v1 / Platform Admin Semantics v1 — the single source
// of truth `@proteus/access`'s RBAC decision (`authorize()`) consults for the
// Platform Admin superuser override. Same predicate `@proteus/database/tenancy`
// exposes to `@proteus/tenancy`'s cross-tenant resolution override
// (`user-access-control-plane.ts` is the shared implementation).
export {
  getPlatformAdminEligibility,
  isEligiblePlatformAdmin,
  type PlatformAdminEligibility,
} from "./user-access-control-plane.js";
