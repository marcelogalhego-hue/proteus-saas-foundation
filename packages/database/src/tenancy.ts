/**
 * INTERNAL subpath `@proteus/database/tenancy` (ADR-011 §4, §11).
 *
 * The tenancy-runtime contract for `@proteus/tenancy` ONLY — lint
 * (`no-restricted-imports`) forbids any other package or app from importing
 * this subpath, the same way `@proteus/database/auth-adapter` is restricted to
 * `@proteus/auth`. It exposes:
 *
 *  - the `TenantScope` minting/asserting/ambient primitives — `@proteus/tenancy`
 *    calls `mintTenantScope` only after its full fail-closed resolution
 *    pipeline succeeds;
 *  - the tenancy control-plane reads the resolver needs (`Tenant` /
 *    `TenantMembership` lookups on the un-extended client);
 *  - the structured audit sink;
 *  - the id generator (for provisioning orchestration / tests).
 *
 * `@proteus/database` never depends on `@proteus/tenancy` — the dependency
 * direction is strictly `tenancy -> database` (acyclic).
 *
 * No `import "server-only"`: consumed only by `@proteus/tenancy` (itself
 * server-only) and this package's tests; the boundary is enforced by lint.
 */

export {
  type TenantScope,
  mintTenantScope,
  assertTenantScope,
  isTenantScope,
  runWithTenantScope,
  getAmbientTenantScope,
  ForgedTenantScopeError,
} from "./tenant-scope.js";

export {
  findTenantById,
  findTenantBySlug,
  listActiveMembershipTenantIds,
  findActiveMembership,
  type TenantRow,
  type MembershipRow,
} from "./tenancy-control-plane.js";

export {
  emitAuditEvent,
  setAuditClock,
  type AuditEvent,
  type AuditActor,
  type AuditOutcome,
} from "./audit.js";

export { newId, isValidUuid, isValidUuidV7 } from "./id.js";
