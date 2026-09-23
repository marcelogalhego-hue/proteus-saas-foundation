import type { Prisma, PrismaClient } from "@prisma/client";

import {
  recordSystemAuditEventTx,
  type SystemAuditWriteInput,
} from "./audit-control-plane.js";
import { getBasePrismaClient } from "./client.js";
import { newId } from "./id.js";
import { assertMembershipActivationAllowedTx } from "./user-access-control-plane.js";

/** The `SystemOperationContext`-derived fields a durable system audit needs. */
export interface SystemAuditContext {
  readonly actorType: "USER" | "SERVICE";
  readonly actorId: string;
  readonly reason: string;
  readonly correlationId: string;
}

/**
 * Access / RBAC control-plane reads + writes (ADR-005, ADR-006, ADR-012).
 *
 * - GLOBAL reads of the permission catalog (`permission_definition`) run on the
 *   UN-extended client — the catalog is product-wide, not tenant-partitioned.
 * - `syncPermissionRegistry` is the sanctioned, idempotent maintenance write;
 *   it is only ever reached through `SystemDataAccess`.
 * - `insertOwnerAccessTx` is the OWNER-bootstrap write for a BRAND-NEW tenant
 *   (the caller already knows nothing exists yet) — reached only through
 *   `SystemDataAccess.provisionTenantWithOwnerAccess`.
 * - `restoreOwnerAccessTx` is the OWNER-RECOVERY write for an EXISTING tenant
 *   with no valid owner (ADR-016 §26) — idempotent/additive and fail-closed on
 *   ambiguous state, reached only through
 *   `SystemDataAccess.bootstrapTenantOwnerAccess`.
 * - `findTenantBootstrapState` is the read-only lookup the installer uses to
 *   tell these cases apart before deciding which write (if any) to make —
 *   reached only through `@proteus/database/installer`.
 *
 * This module is INTERNAL to `packages/database`. It is re-exported (reads only)
 * through `@proteus/database/access`, which lint restricts to `@proteus/access`.
 * `packages/database` never imports `@proteus/access` (acyclic — ADR-001).
 */

/** The built-in owner role's frozen machine key (mirrors `@proteus/access`). */
export const OWNER_ROLE_KEY = "owner";

/**
 * Tenant Roles v1 (ADR-029) — the two DEFAULT, non-owner built-in roles every
 * tenant is provisioned with, alongside OWNER. Neither is `isSystem` or
 * `grantsAllInTenant`: both are ordinary, editable/re-assignable roles (an
 * OWNER may grant/revoke their permissions or unassign them like any other
 * role) — only their EXISTENCE and starting permission grant are Foundation
 * defaults, not a protected/undeletable shape like OWNER.
 */
export const ADMIN_ROLE_KEY = "admin";
export const MEMBER_ROLE_KEY = "member";

/**
 * ADMIN's default permission grant (ADR-029) — day-to-day tenant
 * administration only: the member directory, tenant invitations (read,
 * create/revoke, and — because inviting with a role requires it — assigning
 * one of the tenant's own non-owner roles). Deliberately EXCLUDES
 * `proteus.access.role.write` (creating roles / changing what any role
 * grants) — that stays OWNER-only-by-default, matching "must not receive
 * OWNER-only authority." Foundation permission ids only — no Product
 * permission is ever in this list, so a Product's own permissions are never
 * auto-granted to ADMIN.
 */
export const DEFAULT_ADMIN_PERMISSION_IDS: readonly string[] = Object.freeze([
  "proteus.directory.read",
  "proteus.invite.read",
  "proteus.invite.write",
  "proteus.access.assignment.write",
]);

export interface PermissionDefinitionRow {
  readonly id: string;
  readonly namespace: string;
  readonly description: string;
  readonly active: boolean;
}

export interface PermissionRegistryEntry {
  readonly id: string;
  readonly namespace: string;
  readonly description: string;
}

export interface RegistrySyncSummary {
  readonly added: number;
  readonly reactivated: number;
  readonly deactivated: number;
  readonly unchanged: number;
}

/** All ACTIVE permission ids in the catalog. */
export async function listActivePermissionIds(): Promise<string[]> {
  const rows = await getBasePrismaClient().permissionDefinition.findMany({
    where: { active: true },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

export async function listPermissionDefinitions(): Promise<PermissionDefinitionRow[]> {
  return getBasePrismaClient().permissionDefinition.findMany({
    select: { id: true, namespace: true, description: true, active: true },
    orderBy: { id: "asc" },
  });
}

export async function findPermissionDefinition(
  id: string,
): Promise<PermissionDefinitionRow | null> {
  return getBasePrismaClient().permissionDefinition.findUnique({
    where: { id },
    select: { id: true, namespace: true, description: true, active: true },
  });
}

/**
 * Idempotently reconcile the persisted catalog with the code registry:
 *  - insert registry entries that have no row (`added`);
 *  - flip `active: false -> true` and refresh description/namespace for entries
 *    whose row exists but was deactivated (`reactivated`);
 *  - flip `active: true -> false` for rows NOT in the registry (`deactivated`) —
 *    never delete, so historical `role_permission` links stay valid;
 *  - leave already-correct rows untouched (`unchanged`).
 *
 * Only reached via `SystemDataAccess.syncPermissionRegistry` (audited).
 */
export async function syncPermissionRegistry(
  entries: ReadonlyArray<PermissionRegistryEntry>,
  auditContext?: SystemAuditContext,
): Promise<RegistrySyncSummary> {
  const prisma = getBasePrismaClient();
  const wanted = new Map(entries.map((e) => [e.id, e]));

  return prisma.$transaction(async (tx) => {
    const existing = await tx.permissionDefinition.findMany({
      select: { id: true, namespace: true, description: true, active: true },
    });
    const existingById = new Map(existing.map((r) => [r.id, r]));

    let added = 0;
    let reactivated = 0;
    let unchanged = 0;

    for (const [id, entry] of wanted) {
      const row = existingById.get(id);
      if (!row) {
        await tx.permissionDefinition.create({
          data: { id, namespace: entry.namespace, description: entry.description, active: true },
        });
        added += 1;
        continue;
      }
      const needsReactivate = !row.active;
      const needsFieldUpdate =
        row.namespace !== entry.namespace || row.description !== entry.description;
      if (needsReactivate || needsFieldUpdate) {
        await tx.permissionDefinition.update({
          where: { id },
          data: { active: true, namespace: entry.namespace, description: entry.description },
        });
        if (needsReactivate) reactivated += 1;
        else unchanged += 1; // field-only refresh isn't a lifecycle change
      } else {
        unchanged += 1;
      }
    }

    const toDeactivate = existing.filter((r) => r.active && !wanted.has(r.id)).map((r) => r.id);
    if (toDeactivate.length > 0) {
      await tx.permissionDefinition.updateMany({
        where: { id: { in: toDeactivate } },
        data: { active: false },
      });
    }

    const summary = { added, reactivated, deactivated: toDeactivate.length, unchanged };

    if (auditContext) {
      await recordSystemAuditEventTx(tx, {
        event: "proteus.access.registry.synced",
        outcome: "SUCCESS",
        actorType: auditContext.actorType,
        actorId: auditContext.actorId,
        reason: auditContext.reason,
        correlationId: auditContext.correlationId,
        resourceType: "permission_registry",
        metadata: { registered: entries.length, ...summary },
      });
    }

    return summary;
  });
}

/** Row types other Access modules and `@proteus/access` consume. */
export interface OwnerBootstrapResult {
  readonly roleId: string;
  readonly assignmentId: string;
}

export interface DefaultTenantRolesResult {
  readonly adminRoleId: string;
  readonly memberRoleId: string;
  /** How many of `DEFAULT_ADMIN_PERMISSION_IDS` were newly granted this call — 0 on a pure re-run. */
  readonly adminPermissionsGranted: number;
}

/**
 * Ensure the tenant's two DEFAULT roles (ADMIN, MEMBER) exist, with ADMIN
 * holding its default permission grant — inside an already-open transaction.
 * Idempotent and additive, the same shape as {@link restoreOwnerAccessTx}:
 * safe to call on a brand-new tenant (provisioning) OR an existing one
 * (backfill) any number of times. It NEVER creates, changes, or removes a
 * `TenantMembership` or a `RoleAssignment` — only the two `Role` rows and
 * ADMIN's `RolePermission` grants. A tenant that already has roles keyed
 * "admin"/"member" is left exactly as it is (including if an operator later
 * edited their permissions or renamed them) — this only fills in what is
 * MISSING, never overwrites.
 */
export async function insertDefaultTenantRolesTx(
  tx: Prisma.TransactionClient,
  input: {
    tenantId: string;
    systemAuditEvents?: readonly SystemAuditWriteInput[];
  },
): Promise<DefaultTenantRolesResult> {
  const { tenantId } = input;

  async function ensureRole(key: string, name: string, description: string): Promise<string> {
    const existing = await tx.role.findUnique({ where: { tenantId_key: { tenantId, key } } });
    if (existing) return existing.id;
    const id = newId();
    await tx.role.create({
      data: { id, tenantId, key, name, description, isSystem: false, grantsAllInTenant: false },
    });
    return id;
  }

  const adminRoleId = await ensureRole(
    ADMIN_ROLE_KEY,
    "Admin",
    "Delegated tenant administrator: manages members, invitations, and non-owner role assignments.",
  );
  const memberRoleId = await ensureRole(
    MEMBER_ROLE_KEY,
    "Member",
    "Ordinary tenant member. No administrative permissions by default.",
  );

  // Grant only permission ids CURRENTLY ACTIVE in the global catalog
  // (`permission_definition` — `RolePermission.permissionId` has a FK to
  // it). A tenant provisioned before the deploy-time `permissions:sync`
  // step has registered these ids simply has fewer grants for now, never a
  // failure — re-running this (via `ensureDefaultTenantRoles` /
  // `tenant-roles:ensure`) after the catalog catches up fills in the rest,
  // since this whole function is additive and re-runnable.
  let adminPermissionsGranted = 0;
  for (const permissionId of DEFAULT_ADMIN_PERMISSION_IDS) {
    const definition = await tx.permissionDefinition.findUnique({
      where: { id: permissionId },
      select: { active: true },
    });
    if (!definition?.active) continue;
    const already = await tx.rolePermission.findFirst({
      where: { tenantId, roleId: adminRoleId, permissionId },
      select: { id: true },
    });
    if (already) continue;
    await tx.rolePermission.create({
      data: { id: newId(), tenantId, roleId: adminRoleId, permissionId },
    });
    adminPermissionsGranted++;
  }

  for (const e of input.systemAuditEvents ?? []) {
    await recordSystemAuditEventTx(tx, e);
  }
  return { adminRoleId, memberRoleId, adminPermissionsGranted };
}

/** Open a transaction just for ensuring the default tenant roles (tenant already exists). */
export async function ensureDefaultTenantRoles(input: {
  tenantId: string;
  systemAuditEvents?: readonly SystemAuditWriteInput[];
}): Promise<DefaultTenantRolesResult> {
  const prisma: PrismaClient = getBasePrismaClient();
  return prisma.$transaction((tx) => insertDefaultTenantRolesTx(tx, input));
}

/**
 * Insert the built-in OWNER role (`grantsAllInTenant`) and its assignment for
 * `ownerUserId`, inside an already-open transaction. Idempotent-ish: throws on
 * a second call for the same tenant via the `(tenantId, key)` unique — callers
 * (provisioning) run it exactly once.
 */
export async function insertOwnerAccessTx(
  tx: Prisma.TransactionClient,
  input: {
    tenantId: string;
    ownerUserId: string;
    /** Durable SystemAuditEvent(s) to append on the SAME transaction. */
    systemAuditEvents?: readonly SystemAuditWriteInput[];
  },
): Promise<OwnerBootstrapResult> {
  const roleId = newId();
  const assignmentId = newId();
  await tx.role.create({
    data: {
      id: roleId,
      tenantId: input.tenantId,
      key: OWNER_ROLE_KEY,
      name: "Owner",
      description: "Full access within this tenant. Built-in, undeletable.",
      isSystem: true,
      grantsAllInTenant: true,
    },
  });
  await tx.roleAssignment.create({
    data: {
      id: assignmentId,
      tenantId: input.tenantId,
      roleId,
      userId: input.ownerUserId,
    },
  });
  for (const e of input.systemAuditEvents ?? []) {
    await recordSystemAuditEventTx(tx, e);
  }
  return { roleId, assignmentId };
}

/**
 * Thrown by {@link restoreOwnerAccessTx} when a DIFFERENT user already holds
 * valid OWNER access for this tenant (ADR-016 §26 case D). Recovery never
 * changes owner automatically or assigns a second bootstrap owner implicitly.
 */
export class OwnerRecoveryConflictError extends Error {
  constructor(readonly tenantId: string) {
    super(
      `tenant ${tenantId} already has valid OWNER access for a different user — ` +
        `owner recovery refuses to change or add an owner implicitly (ADR-016 §26).`,
    );
    this.name = "OwnerRecoveryConflictError";
  }
}

/**
 * Thrown by {@link restoreOwnerAccessTx} when the tenant/role state cannot be
 * safely repaired without guessing (ADR-016 §26 case C). Recovery never
 * silently overwrites ambiguous or conflicting state — it fails closed with a
 * diagnostic instead.
 */
export class AmbiguousOwnerStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AmbiguousOwnerStateError";
  }
}

/**
 * Restore a COMPLETE, usable OWNER state for `ownerUserId` in a tenant that
 * currently has no valid owner (ADR-016 §26 recovery branch). "Usable" means
 * what `resolveTenantContext` actually requires: an ACTIVE `TenantMembership`
 * PLUS the built-in OWNER `Role` + `RoleAssignment` — not Role/RoleAssignment
 * alone (the historical defect this corrects: a Role+RoleAssignment with no
 * membership is invisible to `TenantContext` resolution).
 *
 * Idempotent / additive: reuses an existing OWNER role or an existing
 * membership/assignment for this user rather than re-creating them (never a
 * raw unique-constraint violation on a documented retry). Fails closed
 * (throws, changes nothing) rather than guessing when:
 *   - a DIFFERENT user already holds valid OWNER access ({@link OwnerRecoveryConflictError});
 *   - this user has a non-ACTIVE (e.g. REVOKED) membership already — recovery
 *     never silently reactivates a membership an operator deliberately revoked
 *     ({@link AmbiguousOwnerStateError});
 *   - a role keyed `"owner"` exists but is not the built-in OWNER shape
 *     ({@link AmbiguousOwnerStateError}).
 *
 * All-or-nothing: the caller opens the transaction, so any thrown error rolls
 * back every write attempted here, leaving the tenant in its original state.
 */
export async function restoreOwnerAccessTx(
  tx: Prisma.TransactionClient,
  input: {
    tenantId: string;
    ownerUserId: string;
    /** Durable SystemAuditEvent(s) to append on the SAME transaction. */
    systemAuditEvents?: readonly SystemAuditWriteInput[];
  },
): Promise<OwnerBootstrapResult> {
  const { tenantId, ownerUserId } = input;

  const role = await tx.role.findUnique({ where: { tenantId_key: { tenantId, key: OWNER_ROLE_KEY } } });
  if (role && !(role.isSystem && role.grantsAllInTenant)) {
    throw new AmbiguousOwnerStateError(
      `tenant ${tenantId} already has a role keyed "${OWNER_ROLE_KEY}" that is not the built-in OWNER role — ` +
        `owner recovery will not reuse or replace it.`,
    );
  }

  if (role) {
    const assignments = await tx.roleAssignment.findMany({
      where: { tenantId, roleId: role.id },
      select: { userId: true },
    });
    const assignedUserIds = assignments.map((a) => a.userId);
    if (assignedUserIds.length > 0) {
      const activeElsewhere = await tx.tenantMembership.findMany({
        where: { tenantId, userId: { in: assignedUserIds }, status: "ACTIVE" },
        select: { userId: true },
      });
      if (activeElsewhere.some((m) => m.userId !== ownerUserId)) {
        throw new OwnerRecoveryConflictError(tenantId);
      }
    }
  }

  const membership = await tx.tenantMembership.findUnique({
    where: { tenantId_userId: { tenantId, userId: ownerUserId } },
  });
  if (membership && membership.status !== "ACTIVE") {
    throw new AmbiguousOwnerStateError(
      `user ${ownerUserId} has a ${membership.status} membership in tenant ${tenantId} — ` +
        `owner recovery will not silently reactivate it. Resolve the membership state first.`,
    );
  }
  if (!membership) {
    await assertMembershipActivationAllowedTx(tx, { tenantId, userId: ownerUserId });
    await tx.tenantMembership.create({
      data: { id: newId(), tenantId, userId: ownerUserId, status: "ACTIVE" },
    });
  }

  const roleId = role?.id ?? newId();
  if (!role) {
    await tx.role.create({
      data: {
        id: roleId,
        tenantId,
        key: OWNER_ROLE_KEY,
        name: "Owner",
        description: "Full access within this tenant. Built-in, undeletable.",
        isSystem: true,
        grantsAllInTenant: true,
      },
    });
  }

  const existingAssignment = await tx.roleAssignment.findUnique({
    where: { tenantId_userId_roleId: { tenantId, userId: ownerUserId, roleId } },
  });
  const assignmentId = existingAssignment?.id ?? newId();
  if (!existingAssignment) {
    await tx.roleAssignment.create({
      data: { id: assignmentId, tenantId, roleId, userId: ownerUserId },
    });
  }

  for (const e of input.systemAuditEvents ?? []) {
    await recordSystemAuditEventTx(tx, e);
  }
  return { roleId, assignmentId };
}

/** Open a transaction just for the OWNER recovery (tenant already exists). */
export async function bootstrapOwnerAccess(input: {
  tenantId: string;
  ownerUserId: string;
  systemAuditEvents?: readonly SystemAuditWriteInput[];
}): Promise<OwnerBootstrapResult> {
  const prisma: PrismaClient = getBasePrismaClient();
  return prisma.$transaction((tx) => restoreOwnerAccessTx(tx, input));
}
