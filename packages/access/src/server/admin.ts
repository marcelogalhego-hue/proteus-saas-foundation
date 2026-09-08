import type { AuthenticatedActor } from "@proteus/auth";
import {
  createAccessRepository,
  findPermissionDefinition,
  type RoleRow,
} from "@proteus/database/access";
import type { TenantContext } from "@proteus/tenancy";

import { AccessError } from "../errors.js";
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
  await createAccessRepository(input.tenant).grantPermission(input.roleId, input.permission);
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
  const count = await createAccessRepository(input.tenant).revokePermission(
    input.roleId,
    input.permission,
  );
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
  await createAccessRepository(input.tenant).assignRole(input.targetUserId, input.roleId);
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
  const count = await createAccessRepository(input.tenant).unassignRole(
    input.targetUserId,
    input.roleId,
  );
  logAccessMutation({
    type: "access.role.unassigned",
    actorUserId: actorId(input.actor),
    tenantId: input.tenant.tenantId,
    correlationId: input.correlationId,
    detail: { targetUserId: input.targetUserId, roleId: input.roleId, removed: count },
  });
  return count;
}
