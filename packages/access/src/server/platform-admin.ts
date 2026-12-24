import {
  createSystemDataAccess,
  PlatformAdminRequiresTwoFactorError,
  type PlatformAdminRow,
  type SystemOperationContext,
} from "@proteus/database/system";

/**
 * Platform Admin + User Access Scope (User Access Lifecycle v1). Global to
 * the installation. Platform Admin is an installation-level authority, NOT a
 * tenant role and NOT a tenant-data superuser: since ADR-033 (Platform Admin
 * Tenant-Data Boundary v1) it grants no access to any tenant's data. A
 * Platform Admin reaches a tenant only through an ordinary ACTIVE
 * `TenantMembership` and is then authorized by the roles they hold there,
 * exactly like any other user. This module is the installation-level surface
 * (assignment and User access scope) — the only place Platform Admin
 * authority is consulted.
 *
 * `getPlatformAdmin` / `assignPlatformAdmin` are the operator/bootstrap
 * surface (mirroring `bootstrap.ts`'s `provisionTenantWithOwnerAccess` —
 * trusted by `SystemOperationContext`, e.g. the `platform-admin:set` CLI
 * command). `getUserAccessScope` is a plain read. `setUserAccessScope` is the
 * one RUNTIME-gated operation: only the CURRENT Platform Admin may change a
 * User's access scope (contract rule 4) — checked here, not left to the
 * caller, since this is the one place in the codebase that decision can be
 * made safely.
 *
 * Mandatory 2FA (not optional): `assignPlatformAdmin` fails closed with
 * {@link PlatformAdminRequiresTwoFactorError} if the target User does not
 * currently have 2FA enabled — enforced at the lowest layer
 * (`@proteus/database`'s `assignPlatformAdminTx`), so no caller can bypass it.
 */

export type { PlatformAdminRow };
export { PlatformAdminRequiresTwoFactorError };

/** Thrown by {@link setUserAccessScope} when the caller is not the current Platform Admin. */
export class PlatformAdminRequiredError extends Error {
  constructor(readonly actorUserId: string) {
    super(`Only the Platform Admin may change a User's access scope (caller: "${actorUserId}").`);
    this.name = "PlatformAdminRequiredError";
  }
}

/** The installation's Platform Admin, or `null` if none has been assigned yet. */
export async function getPlatformAdmin(
  system: SystemOperationContext,
): Promise<PlatformAdminRow | null> {
  return createSystemDataAccess(system).getPlatformAdmin();
}

/**
 * Assign (if none exists) or replace (if one does) the installation's SINGLE
 * Platform Admin. Never auto-selects a user — `input.userId` must already be
 * a real, verified Better Auth user; confirming that is the caller's
 * responsibility (mirroring the first Tenant/OWNER bootstrap, ADR-016 §25).
 */
export async function assignPlatformAdmin(
  input: { userId: string; assignedBy: string | null },
  system: SystemOperationContext,
): Promise<PlatformAdminRow> {
  return createSystemDataAccess(system).assignPlatformAdmin(input);
}

/** A User's access scope. Absence of a profile means `SINGLE_TENANT`. */
export async function getUserAccessScope(
  userId: string,
  system: SystemOperationContext,
): Promise<"SINGLE_TENANT" | "MULTI_TENANT"> {
  return createSystemDataAccess(system).getUserAccessScope(userId);
}

/**
 * Set a User's access scope. Only the CURRENT Platform Admin may call this
 * (throws {@link PlatformAdminRequiredError} otherwise) — a tenant OWNER/Admin
 * has no path to this function and could not use it even if invoked directly.
 * Narrowing MULTI_TENANT -> SINGLE_TENANT fails closed
 * (`MultipleActiveMembershipsError`, re-exported from `@proteus/database/system`)
 * if the target user currently has more than one ACTIVE `TenantMembership` —
 * it never revokes one to comply.
 */
export async function setUserAccessScope(
  input: {
    actor: { userId: string };
    targetUserId: string;
    accessScope: "SINGLE_TENANT" | "MULTI_TENANT";
  },
  system: SystemOperationContext,
): Promise<void> {
  const sda = createSystemDataAccess(system);
  const admin = await sda.getPlatformAdmin();
  if (!admin || admin.userId !== input.actor.userId) {
    throw new PlatformAdminRequiredError(input.actor.userId);
  }
  await sda.setUserAccessScope({ userId: input.targetUserId, accessScope: input.accessScope });
}
