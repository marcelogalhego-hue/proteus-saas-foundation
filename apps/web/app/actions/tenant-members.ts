"use server";

import { headers } from "next/headers";
import { revalidatePath } from "next/cache";

import { getAuthenticatedActor } from "@proteus/auth/server";
import { resolveTenantContext, type TenantDenyReason } from "@proteus/tenancy";
import { AccessDeniedError, RoleNotAssignableError, type AccessDenyReason } from "@proteus/access";
import { assignRole, requirePermission, unassignRole } from "@/lib/permissions";

/**
 * Manage Member Access v1 (ADR-030) — the mutation half of the Members
 * page's "Manage access" action. Both actions independently re-establish
 * the actor + `TenantContext` and re-check `proteus.access.assignment.write`
 * themselves before touching anything — the sheet only decides whether to
 * render the affordance at all (page-side `authorize()`), never the
 * enforcement.
 *
 * Neither action adds any role-editor or OWNER-transfer logic of its own:
 * `assignRole`/`unassignRole` (via `@/lib/permissions`) already refuse
 * OWNER/system/grants-all unconditionally (`RoleNotAssignableError`) and
 * `unassignRole` still cannot remove a tenant's last OWNER
 * (`LastOwnerRemovalError`, surfaced as `ROLE_NOT_ASSIGNABLE`'s sibling
 * reason below only if it were ever reachable through this UI — it is not,
 * since a protected role is never offered for removal here).
 */
export type ManageMemberAccessReason =
  | "AUTH_REQUIRED"
  | TenantDenyReason
  | AccessDenyReason
  | "ROLE_NOT_ASSIGNABLE";

export type ManageMemberAccessActionResult =
  | { ok: true }
  | { ok: false; reason: ManageMemberAccessReason };

export async function assignMemberRoleAction(
  targetUserId: string,
  roleId: string,
): Promise<ManageMemberAccessActionResult> {
  const headerList = await headers();
  const actor = await getAuthenticatedActor(headerList);
  if (!actor) return { ok: false, reason: "AUTH_REQUIRED" };

  const resolution = await resolveTenantContext(headerList);
  if (!resolution.ok) return { ok: false, reason: resolution.reason };
  const tenant = resolution.context;

  try {
    await requirePermission({ actor, tenant, permission: "proteus.access.assignment.write" });
  } catch (err) {
    if (err instanceof AccessDeniedError) return { ok: false, reason: err.reason };
    throw err;
  }

  try {
    await assignRole({ actor, tenant, targetUserId, roleId });
  } catch (err) {
    if (err instanceof RoleNotAssignableError) return { ok: false, reason: "ROLE_NOT_ASSIGNABLE" };
    throw err;
  }

  revalidatePath("/workspace/members");
  return { ok: true };
}

export async function unassignMemberRoleAction(
  targetUserId: string,
  roleId: string,
): Promise<ManageMemberAccessActionResult> {
  const headerList = await headers();
  const actor = await getAuthenticatedActor(headerList);
  if (!actor) return { ok: false, reason: "AUTH_REQUIRED" };

  const resolution = await resolveTenantContext(headerList);
  if (!resolution.ok) return { ok: false, reason: resolution.reason };
  const tenant = resolution.context;

  try {
    await requirePermission({ actor, tenant, permission: "proteus.access.assignment.write" });
  } catch (err) {
    if (err instanceof AccessDeniedError) return { ok: false, reason: err.reason };
    throw err;
  }

  try {
    await unassignRole({ actor, tenant, targetUserId, roleId });
  } catch (err) {
    if (err instanceof RoleNotAssignableError) return { ok: false, reason: "ROLE_NOT_ASSIGNABLE" };
    throw err;
  }

  revalidatePath("/workspace/members");
  return { ok: true };
}
