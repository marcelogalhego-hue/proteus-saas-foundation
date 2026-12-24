import "server-only";

import {
  assignRole as baseAssignRole,
  authorize as baseAuthorize,
  buildPermissionRegistry,
  ensureActivePermissionRegistry,
  grantPermissionToRole as baseGrantPermissionToRole,
  listAssignableRoles as baseListAssignableRoles,
  listMemberRoles as baseListMemberRoles,
  listTenantRoles as baseListTenantRoles,
  removeMember as baseRemoveMember,
  requirePermission as baseRequirePermission,
  revokePermissionFromRole as baseRevokePermissionFromRole,
  unassignRole as baseUnassignRole,
  type AuthorizeInput,
} from "@proteus/access/server";
import { AccessDeniedError, PROTEUS_ACCESS_PERMISSIONS } from "@proteus/access";
import { toPagePermissionResult, type PagePermissionResult } from "./page-permission";
import { PROTEUS_AUDIT_PERMISSIONS } from "@proteus/audit";
import { PROTEUS_INVITE_PERMISSIONS } from "@proteus/invites";
import { PROTEUS_DIRECTORY_PERMISSIONS } from "@proteus/directory";
// import productPermissions from "../../../proteus.registry.mjs"; // add this product's own permissions here (ADR-024) — none yet.

/**
 * The canonical Foundation + Product permission-registry composition point
 * (ADR-024 — Product Permission Registry Runtime Contract). `proteus create`
 * scaffolds this file so every derived product has ONE explicit place to
 * compose its permissions, valid with Foundation permissions alone from day
 * one.
 *
 * Every server module that authorizes should import `requirePermission` (or
 * `authorize`) FROM HERE — not directly from `@proteus/access/server` — so
 * that simply importing the authorization entrypoint (even transitively)
 * guarantees `ensureActivePermissionRegistry` has already run in the SAME
 * server module graph. Correctness does not depend on any call site
 * remembering a separate side-effect import, and does not depend on
 * `instrumentation.ts` (Next.js does not run it in every server module graph
 * — route handlers, server actions, and middleware can each get their own).
 * `instrumentation.ts` MAY also call `ensureActivePermissionRegistry` for an
 * early startup check; that is optional defense-in-depth, never the
 * contractual guarantee.
 *
 * When this product adds its own permissions: declare them in
 * `proteus.registry.mjs` at the repo root (the same file `proteus
 * permissions:sync` already reads for the deploy-time catalog — ADR-016 §23),
 * import its `productPermissions` export here, and add it to the array below.
 * Do not invent a second, divergent way to declare product permissions.
 */
const foundationPermissionLists = [
  PROTEUS_ACCESS_PERMISSIONS,
  PROTEUS_AUDIT_PERMISSIONS,
  PROTEUS_INVITE_PERMISSIONS,
  PROTEUS_DIRECTORY_PERMISSIONS,
];

export const permissionRegistry = ensureActivePermissionRegistry(
  buildPermissionRegistry([
    ...foundationPermissionLists,
    // productPermissions,
  ]),
);

/**
 * Ids of the Foundation-owned permissions composed above — everything else in
 * `permissionRegistry` came from the Product. Presentation only (e.g. the
 * Roles page labels a permission "Foundation" or "Product"); never an
 * authorization input.
 */
export const foundationPermissionIds: ReadonlySet<string> = new Set(
  foundationPermissionLists.flatMap((list) => list.map((d) => d.id)),
);

export const requirePermission = baseRequirePermission;
export const authorize = baseAuthorize;
// Self-gated on `proteus.access.assignment.write` — re-exported here so it, like
// every other authorization entrypoint, runs after the registry is ensured.
export const listAssignableRoles = baseListAssignableRoles;
// Manage Member Access v1 (ADR-030) — the read/mutate pair behind the
// Members page's "Manage access" action. Both self-gate on
// `proteus.access.assignment.write` and both refuse OWNER/system/grants-all
// unconditionally (`RoleNotAssignableError`) — never a role editor.
export const listMemberRoles = baseListMemberRoles;
export const assignRole = baseAssignRole;
export const unassignRole = baseUnassignRole;
// Member Removal v1 (ADR-035) — self-gates on `proteus.access.assignment.write`;
// refuses OWNER/system/grants-all holders and self-removal unconditionally
// (`MemberNotRemovableError`).
export const removeMember = baseRemoveMember;
// Manage Tenant Role Permissions v1 (ADR-031) — the read/mutate pair behind
// the Roles page. All three self-gate on `proteus.access.role.write` and the
// mutations refuse OWNER/system/grants-all unconditionally
// (`RolePermissionsNotEditableError`) — never a separate permission system.
export const listTenantRoles = baseListTenantRoles;
export const grantPermissionToRole = baseGrantPermissionToRole;
export const revokePermissionFromRole = baseRevokePermissionFromRole;

/**
 * Page-level permission check for Server Components: same decision as
 * `requirePermission`, but a normal denial (`AccessDeniedError`) is RETURNED
 * as `{ allowed: false, reason, permission }` instead of thrown, so an
 * authenticated user without the permission sees `<AccessDenied />` rather
 * than an unhandled error (HTTP 500). Every other error is rethrown.
 *
 * Call it AFTER the login redirect and tenant resolution:
 *
 *   const access = await requirePagePermission({ actor, tenant, permission });
 *   if (!access.allowed) return <AppShell ...><AccessDenied /></AppShell>;
 *
 * First slice: the denial page is served with HTTP 200, not 403. Correct 403
 * semantics are a follow-up. Server Actions keep their `{ ok: false, reason }`
 * result contract; this helper is for pages only.
 */
export function requirePagePermission(input: AuthorizeInput): Promise<PagePermissionResult<AccessDeniedError["reason"]>> {
  return toPagePermissionResult(
    () => baseRequirePermission(input),
    (err): err is AccessDeniedError => err instanceof AccessDeniedError,
  );
}

export type { AuthorizeInput, PagePermissionResult };
