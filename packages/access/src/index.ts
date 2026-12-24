/**
 * Proteus Access authorization boundary — SAFE entrypoint (`@proteus/access`).
 * ADR-005, ADR-012.
 *
 * Contains only plain data contracts, constants, pure functions, and error
 * classes — no server-only code, no database access, no Better Auth. Safe to
 * import from anywhere (including a client bundle for typing), though every
 * authorization DECISION runs server-side via `@proteus/access/server`.
 *
 * V1 is tenant-scoped RBAC, default-deny, server-enforced. NOT included:
 * Organizations, roles/permissions beyond this model, ABAC/policy engine,
 * direct user→permission grants, a client permission summary, entitlements,
 * a durable audit database, RLS enforcement — see ADR-012.
 */

export {
  ACCESS_ALLOW_REASONS,
  ACCESS_DENY_REASONS,
  ACCESS_RESERVED_POLICY_DENY_REASONS,
  type AccessAllowReason,
  type AccessDenyReason,
  type AccessDecision,
} from "./reason-codes.js";

export {
  AccessError,
  AccessDeniedError,
  RoleNotAssignableError,
  RolePermissionsNotEditableError,
  MemberNotRemovableError,
  type MemberNotRemovableReason,
  type AccessErrorCode,
} from "./errors.js";

export {
  BUILTIN_ROLE_OWNER,
  RESERVED_ROLE_KEYS,
  isValidRoleKey,
  isReservedRoleKey,
} from "./roles.js";

export {
  PROTEUS_ACCESS_PERMISSIONS,
  PROTEUS_ACCESS_PERMISSION_IDS,
  buildPermissionRegistry,
  isValidPermissionId,
  normalizePermission,
  permissionNamespace,
  type PermissionDescriptor,
  type PermissionRegistry,
} from "./permissions.js";

export {
  setActivePermissionRegistry,
  getActivePermissionRegistry,
  resetActivePermissionRegistry,
  ensureActivePermissionRegistry,
} from "./registry.js";
