import "server-only";

/**
 * Proteus Access — SERVER entrypoint (`@proteus/access/server`). ADR-005, ADR-012.
 *
 * Everything here makes or enforces an authorization decision, or administers
 * Access data, and must run only on the server. The `import "server-only"`
 * above makes a client-bundle import fail the build. The individual modules
 * below deliberately avoid a transitive `server-only` import so this package's
 * `node:test` suite can load them directly.
 *
 * Dependency direction (ADR-012 §13): `access -> { auth (type-only),
 * tenancy (type-only), database (runtime, via @proteus/database/access and
 * /system) }`. `auth`, `tenancy`, and `database` never import `access`.
 */

export { authorize, type AuthorizeInput } from "./authorize.js";
export { requirePermission } from "./require-permission.js";

export {
  createRole,
  grantPermissionToRole,
  revokePermissionFromRole,
  assignRole,
  unassignRole,
  listAssignableRoles,
  listMemberRoles,
  listTenantRoles,
  removeMember,
  type AssignableRole,
  type MemberRole,
  type TenantRoleWithPermissions,
} from "./admin.js";

export {
  provisionTenantWithOwnerAccess,
  bootstrapTenantOwnerAccess,
  syncPermissionRegistry,
  type ProvisionTenantWithOwnerAccessInput,
} from "./bootstrap.js";

export {
  getPlatformAdmin,
  assignPlatformAdmin,
  getUserAccessScope,
  setUserAccessScope,
  PlatformAdminRequiredError,
  type PlatformAdminRow,
} from "./platform-admin.js";

export { MultipleActiveMembershipsError } from "@proteus/database/system";

export {
  buildPermissionRegistry,
  setActivePermissionRegistry,
  getActivePermissionRegistry,
  ensureActivePermissionRegistry,
} from "../index.js";
