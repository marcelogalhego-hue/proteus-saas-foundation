import type { Prisma, PrismaClient } from "@prisma/client";

import {
  recordSystemAuditEventTx,
  type SystemAuditWriteInput,
} from "./audit-control-plane.js";
import { getBasePrismaClient } from "./client.js";
import { newId } from "./id.js";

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
 * - `insertOwnerAccessTx` is the OWNER-bootstrap write, only ever reached
 *   through `SystemDataAccess` (`provisionTenantWithOwnerAccess` /
 *   `bootstrapTenantOwnerAccess`).
 *
 * This module is INTERNAL to `packages/database`. It is re-exported (reads only)
 * through `@proteus/database/access`, which lint restricts to `@proteus/access`.
 * `packages/database` never imports `@proteus/access` (acyclic — ADR-001).
 */

/** The built-in owner role's frozen machine key (mirrors `@proteus/access`). */
export const OWNER_ROLE_KEY = "owner";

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

/** Open a transaction just for the OWNER bootstrap (tenant already exists). */
export async function bootstrapOwnerAccess(input: {
  tenantId: string;
  ownerUserId: string;
  systemAuditEvents?: readonly SystemAuditWriteInput[];
}): Promise<OwnerBootstrapResult> {
  const prisma: PrismaClient = getBasePrismaClient();
  return prisma.$transaction((tx) => insertOwnerAccessTx(tx, input));
}
