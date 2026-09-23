/**
 * INTERNAL subpath `@proteus/database/installer` (ADR-016 §25).
 *
 * Narrow system/bootstrap support for `@proteus/installer` ONLY — lint
 * (`no-restricted-imports`) forbids any other package or app from importing it,
 * exactly like `@proteus/database/system` / `/access` / `/audit` / `/files` /
 * `/invites`.
 *
 * It exposes ONLY thin wrappers over sanctioned `SystemDataAccess` behavior
 * (`syncPermissionRegistry`, `provisionTenantWithOwnerAccess`,
 * `bootstrapTenantOwnerAccess`, `runGetPlatformAdmin`/`runAssignPlatformAdmin`
 * for the `platform-admin:set` operator command — User Access Lifecycle v1)
 * plus read-only probes (`findUserByEmail`, `findTenantBootstrapState`,
 * `readAllPermissionDefinitions`, `readAppliedMigrations`, `pingDatabase`).
 *
 * It contains NO PostgreSQL admin DDL — `CREATE ROLE` / `CREATE DATABASE` are
 * `@proteus/installer`'s responsibility (via `pg`), never `packages/database`'s
 * (ADR-006). `@proteus/database` never imports `@proteus/installer` (acyclic).
 *
 * No `import "server-only"`: consumed only by `@proteus/installer` (a Node CLI)
 * and this package's tests; the boundary is enforced by lint.
 */

export {
  findUserByEmail,
  findTenantBootstrapState,
  runPermissionRegistrySync,
  runProvisionTenantWithOwner,
  runBootstrapOwnerAccess,
  runGetPlatformAdmin,
  runAssignPlatformAdmin,
  runListAllTenants,
  runEnsureDefaultTenantRoles,
  readAllPermissionDefinitions,
  readAppliedMigrations,
  pingDatabase,
  assertSystemOperationContext,
  type BootstrapUser,
  type TenantBootstrapState,
  type SystemOperationContext,
  type PermissionRegistryEntry,
  type RegistrySyncSummary,
} from "./installer-support.js";

/** Thrown by `runBootstrapOwnerAccess` when owner recovery cannot proceed safely (ADR-016 §26). */
export { AmbiguousOwnerStateError, OwnerRecoveryConflictError } from "./access-control-plane.js";
