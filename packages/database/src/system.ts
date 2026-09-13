/**
 * INTERNAL subpath `@proteus/database/system` — the separate `SystemDataAccess`
 * entrypoint required by ADR-006 / ADR-011 §21 / ADR-012 / ADR-013.
 *
 * Cross-tenant / administrative / bootstrap data access. Lint-allowlisted to
 * `@proteus/tenancy` (provisioning orchestration), `@proteus/access` (OWNER
 * bootstrap, registry sync) and `@proteus/audit` (system-event recording), plus
 * this package's tests. Never importable from `@proteus/database`'s public
 * entrypoint, never from `apps/web` or feature packages.
 */

export {
  createSystemDataAccess,
  assertSystemOperationContext,
  InvalidSystemOperationContextError,
  type SystemDataAccess,
  type SystemOperationContext,
} from "./system-data-access.js";

export {
  MultipleActiveMembershipsError,
  SingleTenantScopeViolationError,
  PlatformAdminRequiresTwoFactorError,
  type PlatformAdminRow,
} from "./user-access-control-plane.js";
