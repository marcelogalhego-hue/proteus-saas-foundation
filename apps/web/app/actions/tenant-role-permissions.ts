"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";

import { getAuthenticatedActor } from "@proteus/auth/server";
import { resolveTenantContext, type TenantDenyReason } from "@proteus/tenancy";
import { AccessDeniedError, AccessError, RolePermissionsNotEditableError, type AccessDenyReason } from "@proteus/access";
import { grantPermissionToRole, requirePermission, revokePermissionFromRole } from "@/lib/permissions";

/**
 * Manage Tenant Role Permissions v1 (ADR-031) — grants/revokes a REGISTERED
 * permission on an ordinary tenant role. Both actions independently
 * re-establish the actor + `TenantContext` and re-check
 * `proteus.access.role.write` themselves before touching anything — the
 * Roles page only decides whether to render the affordance at all, never
 * the enforcement.
 *
 * Neither action adds a role editor, a new roles slice, or a separate
 * permission system: `grantPermissionToRole`/`revokePermissionFromRole` (via
 * `@/lib/permissions`) already refuse OWNER/system/grants-all
 * unconditionally (`RolePermissionsNotEditableError`) and already validate
 * the permission against the active registry + catalog
 * (`AccessError("UNREGISTERED_PERMISSION")`).
 */
export type ManageRolePermissionsReason =
  | "AUTH_REQUIRED"
  | TenantDenyReason
  | AccessDenyReason
  | "ROLE_PERMISSIONS_NOT_EDITABLE"
  | "UNREGISTERED_PERMISSION";

export type ManageRolePermissionsActionResult =
  | { ok: true }
  | { ok: false; reason: ManageRolePermissionsReason };

export async function grantRolePermissionAction(
  roleId: string,
  permission: string,
): Promise<ManageRolePermissionsActionResult> {
  const headerList = await headers();
  const actor = await getAuthenticatedActor(headerList);
  if (!actor) return { ok: false, reason: "AUTH_REQUIRED" };

  const resolution = await resolveTenantContext(headerList);
  if (!resolution.ok) return { ok: false, reason: resolution.reason };
  const tenant = resolution.context;

  try {
    await requirePermission({ actor, tenant, permission: "proteus.access.role.write" });
  } catch (err) {
    if (err instanceof AccessDeniedError) return { ok: false, reason: err.reason };
    throw err;
  }

  try {
    await grantPermissionToRole({ actor, tenant, roleId, permission });
  } catch (err) {
    if (err instanceof RolePermissionsNotEditableError) return { ok: false, reason: "ROLE_PERMISSIONS_NOT_EDITABLE" };
    if (err instanceof AccessError) return { ok: false, reason: "UNREGISTERED_PERMISSION" };
    throw err;
  }

  revalidatePath("/workspace/roles");
  return { ok: true };
}

export async function revokeRolePermissionAction(
  roleId: string,
  permission: string,
): Promise<ManageRolePermissionsActionResult> {
  const headerList = await headers();
  const actor = await getAuthenticatedActor(headerList);
  if (!actor) return { ok: false, reason: "AUTH_REQUIRED" };

  const resolution = await resolveTenantContext(headerList);
  if (!resolution.ok) return { ok: false, reason: resolution.reason };
  const tenant = resolution.context;

  try {
    await requirePermission({ actor, tenant, permission: "proteus.access.role.write" });
  } catch (err) {
    if (err instanceof AccessDeniedError) return { ok: false, reason: err.reason };
    throw err;
  }

  try {
    await revokePermissionFromRole({ actor, tenant, roleId, permission });
  } catch (err) {
    if (err instanceof RolePermissionsNotEditableError) return { ok: false, reason: "ROLE_PERMISSIONS_NOT_EDITABLE" };
    if (err instanceof AccessError) return { ok: false, reason: "UNREGISTERED_PERMISSION" };
    throw err;
  }

  revalidatePath("/workspace/roles");
  return { ok: true };
}
