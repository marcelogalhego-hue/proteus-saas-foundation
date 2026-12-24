import type { AuthenticatedActor } from "@proteus/auth";
import {
  createAccessRepository,
  findPermissionDefinition,
  MemberRemovalRefusedError,
  removeTenantMember,
  roleIsAssignable,
  type RoleRow,
} from "@proteus/database/access";

import type { TenantContext } from "@proteus/tenancy";

import {
  AccessError,
  MemberNotRemovableError,
  RoleNotAssignableError,
  RolePermissionsNotEditableError,
} from "../errors.js";
import { getActivePermissionRegistry } from "../registry.js";
import { isReservedRoleKey, isValidRoleKey } from "../roles.js";
import { logAccessMutation } from "./audit.js";
import { requirePermission } from "./require-permission.js";

/**
 * Access administrative operations (ADR-012 §9, §12). Every mutation:
 *  - is permission-gated (`proteus.access.role.write` /
 *    `proteus.access.assignment.write`) — OWNER holds both via `grantsAllInTenant`;
 *  - runs through the `@proteus/database/access` `TenantContext`-bound repo
 *    (never raw Prisma, never a tenantId override);
 *  - emits one structured audit line.
 *
 * `actor` is the already-resolved caller; `tenant` is the caller's validated
 * `TenantContext`.
 */

interface AdminBase {
  actor: { userId: string } | AuthenticatedActor;
  tenant: TenantContext;
  correlationId?: string;
}

function actorId(actor: AdminBase["actor"]): string {
  if ("user" in actor && actor.user) return actor.user.id;
  if ("userId" in actor) return actor.userId;
  throw new AccessError("ACTOR_CONTEXT_MISMATCH", "admin op: actor has no resolvable user id.");
}

export async function createRole(
  input: AdminBase & { key: string; name: string; description?: string },
): Promise<RoleRow> {
  await requirePermission({
    actor: input.actor,
    tenant: input.tenant,
    permission: "proteus.access.role.write",
    correlationId: input.correlationId,
  });
  if (isReservedRoleKey(input.key)) {
    throw new AccessError(
      "MALFORMED_PERMISSION",
      `Role key "${input.key}" is reserved for a Proteus built-in role.`,
    );
  }
  if (!isValidRoleKey(input.key)) {
    throw new AccessError("MALFORMED_PERMISSION", `Role key "${input.key}" is invalid.`);
  }
  const role = await createAccessRepository(input.tenant).createRole({
    key: input.key,
    name: input.name,
    description: input.description,
  });
  logAccessMutation({
    type: "access.role.created",
    actorUserId: actorId(input.actor),
    tenantId: input.tenant.tenantId,
    correlationId: input.correlationId,
    detail: { roleId: role.id, roleKey: role.key },
  });
  return role;
}

export async function grantPermissionToRole(
  input: AdminBase & { roleId: string; permission: string },
): Promise<void> {
  await requirePermission({
    actor: input.actor,
    tenant: input.tenant,
    permission: "proteus.access.role.write",
    correlationId: input.correlationId,
  });
  const repo = createAccessRepository(input.tenant);
  // Unconditional (ADR-031) — mirrors assignRole/unassignRole's guard on the
  // SAME protected-role set: OWNER, any system role, and any grants-all role
  // manage permissions implicitly via `grantsAllInTenant`, never through
  // explicit `RolePermission` rows, so this generic surface can never edit
  // them — regardless of the caller's own authority.
  const role = await repo.findRoleById(input.roleId);
  if (!roleIsAssignable(role)) {
    throw new RolePermissionsNotEditableError(input.roleId);
  }
  // registry (code) + catalog (DB) must both know it (ADR-012 §7, §13)
  if (!getActivePermissionRegistry().has(input.permission)) {
    throw new AccessError(
      "UNREGISTERED_PERMISSION",
      `Cannot grant "${input.permission}": it is not in the active permission registry.`,
    );
  }
  const catalogRow = await findPermissionDefinition(input.permission);
  if (!catalogRow || !catalogRow.active) {
    throw new AccessError(
      "UNREGISTERED_PERMISSION",
      `Cannot grant "${input.permission}": no active row in the permission catalog. Run the ` +
        `permission-registry sync for this deployment.`,
    );
  }
  await repo.grantPermission(input.roleId, input.permission);
  logAccessMutation({
    type: "access.role.permission.granted",
    actorUserId: actorId(input.actor),
    tenantId: input.tenant.tenantId,
    correlationId: input.correlationId,
    detail: { roleId: input.roleId, permission: input.permission },
  });
}

export async function revokePermissionFromRole(
  input: AdminBase & { roleId: string; permission: string },
): Promise<number> {
  await requirePermission({
    actor: input.actor,
    tenant: input.tenant,
    permission: "proteus.access.role.write",
    correlationId: input.correlationId,
  });
  const repo = createAccessRepository(input.tenant);
  // Symmetric with grantPermissionToRole above — unconditional.
  const role = await repo.findRoleById(input.roleId);
  if (!roleIsAssignable(role)) {
    throw new RolePermissionsNotEditableError(input.roleId);
  }
  const count = await repo.revokePermission(input.roleId, input.permission);
  logAccessMutation({
    type: "access.role.permission.revoked",
    actorUserId: actorId(input.actor),
    tenantId: input.tenant.tenantId,
    correlationId: input.correlationId,
    detail: { roleId: input.roleId, permission: input.permission, removed: count },
  });
  return count;
}

export async function assignRole(
  input: AdminBase & { targetUserId: string; roleId: string },
): Promise<void> {
  await requirePermission({
    actor: input.actor,
    tenant: input.tenant,
    permission: "proteus.access.assignment.write",
    correlationId: input.correlationId,
  });
  const repo = createAccessRepository(input.tenant);
  // Unconditional (ADR-029) — see RoleNotAssignableError's doc comment. Read
  // fresh inside this call, never cached, so a role edited after being
  // fetched elsewhere is still re-checked against its CURRENT shape.
  const role = await repo.findRoleById(input.roleId);
  if (!roleIsAssignable(role)) {
    throw new RoleNotAssignableError(input.roleId);
  }
  await repo.assignRole(input.targetUserId, input.roleId);
  logAccessMutation({
    type: "access.role.assigned",
    actorUserId: actorId(input.actor),
    tenantId: input.tenant.tenantId,
    correlationId: input.correlationId,
    detail: { targetUserId: input.targetUserId, roleId: input.roleId },
  });
}

export async function unassignRole(
  input: AdminBase & { targetUserId: string; roleId: string },
): Promise<number> {
  await requirePermission({
    actor: input.actor,
    tenant: input.tenant,
    permission: "proteus.access.assignment.write",
    correlationId: input.correlationId,
  });
  const repo = createAccessRepository(input.tenant);
  // Symmetric with assignRole's guard (ADR-029/ADR-030) — unconditional,
  // regardless of the caller's own authority: this generic surface can
  // never strip OWNER (or a system/grants-all role) from anyone, even when
  // more than one OWNER exists and the database-level LastOwnerRemovalError
  // alone would not stop it. OWNER's assignment can only ever be changed via
  // the dedicated bootstrap/recovery path (`SystemDataAccess`).
  const role = await repo.findRoleById(input.roleId);
  if (!roleIsAssignable(role)) {
    throw new RoleNotAssignableError(input.roleId);
  }
  const count = await repo.unassignRole(input.targetUserId, input.roleId);
  logAccessMutation({
    type: "access.role.unassigned",
    actorUserId: actorId(input.actor),
    tenantId: input.tenant.tenantId,
    correlationId: input.correlationId,
    detail: { targetUserId: input.targetUserId, roleId: input.roleId, removed: count },
  });
  return count;
}

/**
 * Remove a member from the caller's tenant (ADR-035 — Member Removal v1): in
 * ONE transaction the membership becomes REVOKED, every role assignment the
 * member holds in this tenant is deleted, and a durable tenant AuditEvent
 * (`proteus.access.member.removed`) is written. Tenant resolution re-checks
 * the membership on every request, so the removed member is refused from
 * their next request on.
 *
 * Gated by `proteus.access.assignment.write` — the permission that already
 * lets an administrator withdraw every role a member holds (ADR-030); no new
 * permission is introduced. Refuses, unconditionally, with
 * `MemberNotRemovableError`: a member holding OWNER (or any system/grants-all
 * role — so the last OWNER can never be removed), the actor's own
 * membership, and a user with no ACTIVE membership here.
 */
export async function removeMember(
  input: AdminBase & { targetUserId: string },
): Promise<{ removedRoleCount: number }> {
  await requirePermission({
    actor: input.actor,
    tenant: input.tenant,
    permission: "proteus.access.assignment.write",
    correlationId: input.correlationId,
  });
  const actorUserId = actorId(input.actor);
  let result;
  try {
    result = await removeTenantMember(input.tenant, {
      targetUserId: input.targetUserId,
      actorUserId,
      correlationId: input.correlationId,
    });
  } catch (err) {
    if (err instanceof MemberRemovalRefusedError) throw new MemberNotRemovableError(err.reason);
    throw err;
  }
  logAccessMutation({
    type: "access.member.removed",
    actorUserId,
    tenantId: input.tenant.tenantId,
    correlationId: input.correlationId,
    detail: { targetUserId: input.targetUserId, removedRoleCount: result.removedRoleCount },
  });
  return { removedRoleCount: result.removedRoleCount };
}

/** The minimal, safe projection of a role offered to an inviter. */
export interface AssignableRole {
  readonly id: string;
  readonly key: string;
  readonly name: string;
}

/**
 * The roles the caller's tenant lets a normal invitation grant — the SAME
 * rule Invites enforces at creation and acceptance (`roleIsAssignable`,
 * shared from `@proteus/database`): never OWNER, never a system role, never a
 * grants-everything role. Tenant-scoped by construction (the repository is
 * bound to `tenant`; there is no tenantId parameter), so another tenant's
 * roles can never appear.
 *
 * Gated by `proteus.access.assignment.write`: being able to hand a role to
 * someone is exactly what may see the list of roles that can be handed out. Fails
 * closed with `AccessDeniedError` — no new permission is introduced.
 *
 * This is a READ for a selector, not a grant: choosing a role still goes
 * through `createInvite`, which re-validates it (`INVITE_ROLE_NOT_ASSIGNABLE`).
 */
export async function listAssignableRoles(input: AdminBase): Promise<AssignableRole[]> {
  await requirePermission({
    actor: input.actor,
    tenant: input.tenant,
    permission: "proteus.access.assignment.write",
    correlationId: input.correlationId,
  });
  const roles = await createAccessRepository(input.tenant).listRoles();
  return roles
    .filter((r) => roleIsAssignable(r))
    .map((r) => ({ id: r.id, key: r.key, name: r.name }));
}

/**
 * A role currently assigned to some member, as shown back to an admin
 * managing that member's access. `protected` is true for OWNER, any system
 * role, or any grants-all role — the UI must never offer removing one of
 * these (and `unassignRole` refuses it unconditionally regardless).
 */
export interface MemberRole extends AssignableRole {
  readonly protected: boolean;
}

/**
 * The roles `targetUserId` currently holds in this tenant (Manage Member
 * Access v1) — the read half of the same aggregate `assignRole`/`unassignRole`
 * mutate. Gated by `proteus.access.assignment.write`, the SAME permission
 * that gates seeing/using `listAssignableRoles` and performing the
 * assign/unassign itself: whoever may change a member's roles may see what
 * they currently are. Tenant-scoped by construction; no membership is
 * fabricated for a Platform Admin override target — this reflects only real
 * `RoleAssignment` rows.
 */
export async function listMemberRoles(
  input: AdminBase & { targetUserId: string },
): Promise<MemberRole[]> {
  await requirePermission({
    actor: input.actor,
    tenant: input.tenant,
    permission: "proteus.access.assignment.write",
    correlationId: input.correlationId,
  });
  const repo = createAccessRepository(input.tenant);
  const assignments = await repo.listAssignmentsForUser(input.targetUserId);
  if (assignments.length === 0) return [];
  const roles = await repo.listRoles();
  const roleById = new Map(roles.map((r) => [r.id, r]));
  const held: RoleRow[] = [];
  for (const a of assignments) {
    const role = roleById.get(a.roleId);
    if (role) held.push(role);
  }
  return held.map((r) => ({ id: r.id, key: r.key, name: r.name, protected: !roleIsAssignable(r) }));
}

/**
 * A tenant role with its own granted permissions, as shown back to an admin
 * inspecting/editing the role's configuration (Manage Tenant Role
 * Permissions v1, ADR-031). `protected` (never editable through
 * `grantPermissionToRole`/`revokePermissionFromRole`, unconditionally) marks
 * OWNER, any system role, or any grants-all role; `grantsAllInTenant` is
 * surfaced too so the UI can show "grants every permission" instead of an
 * empty, misleading permission list for such a role — it never holds
 * explicit `RolePermission` rows by construction.
 */
export interface TenantRoleWithPermissions extends AssignableRole {
  readonly protected: boolean;
  readonly grantsAllInTenant: boolean;
  readonly permissionIds: readonly string[];
}

/**
 * EVERY role in this tenant (unlike `listAssignableRoles`, which filters out
 * OWNER/system/grants-all) with its currently granted permission ids —
 * Manage Tenant Role Permissions v1's read half of the
 * grant/revokePermissionToRole pair. Gated by `proteus.access.role.write`,
 * the SAME permission that gates the mutation itself: whoever may edit a
 * role's permissions may see every role and what it currently grants.
 * Tenant-scoped by construction (`createAccessRepository(tenant)`); no
 * membership is fabricated for a Platform Admin override caller.
 */
export async function listTenantRoles(input: AdminBase): Promise<TenantRoleWithPermissions[]> {
  await requirePermission({
    actor: input.actor,
    tenant: input.tenant,
    permission: "proteus.access.role.write",
    correlationId: input.correlationId,
  });
  const repo = createAccessRepository(input.tenant);
  const roles = await repo.listRoles();
  return Promise.all(
    roles.map(async (r) => ({
      id: r.id,
      key: r.key,
      name: r.name,
      protected: !roleIsAssignable(r),
      grantsAllInTenant: r.grantsAllInTenant,
      permissionIds: await repo.listRolePermissions(r.id),
    })),
  );
}
