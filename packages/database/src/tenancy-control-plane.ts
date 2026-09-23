import type { TenantStatus, TenantMembershipStatus } from "@prisma/client";

import { insertDefaultTenantRolesTx, insertOwnerAccessTx } from "./access-control-plane.js";
import {
  recordSystemAuditEventTx,
  type SystemAuditWriteInput,
} from "./audit-control-plane.js";
import { getBasePrismaClient } from "./client.js";
import { assertMembershipActivationAllowedTx } from "./user-access-control-plane.js";

/**
 * Control-plane reads/writes for the tenancy index (`Tenant`, `TenantMembership`)
 * — GLOBAL models (ADR-011 §20). These run on the UN-extended client on
 * purpose: the resolver must query memberships by `userId` ACROSS tenants to
 * find "which tenants can this user act in", which a tenant-scoped path could
 * not do. This module is INTERNAL to `packages/database` and is re-exported
 * only through `@proteus/database/tenancy`, which lint restricts to
 * `@proteus/tenancy`.
 */

export interface TenantRow {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly status: TenantStatus;
}

export interface MembershipRow {
  readonly id: string;
  readonly status: TenantMembershipStatus;
  readonly createdAt: Date;
}

export async function findTenantById(id: string): Promise<TenantRow | null> {
  return getBasePrismaClient().tenant.findUnique({
    where: { id },
    select: { id: true, slug: true, name: true, status: true },
  });
}

export async function findTenantBySlug(slug: string): Promise<TenantRow | null> {
  return getBasePrismaClient().tenant.findUnique({
    where: { slug },
    select: { id: true, slug: true, name: true, status: true },
  });
}

/** Tenant ids where this user has an ACTIVE membership (the resolver's step 2). */
export async function listActiveMembershipTenantIds(userId: string): Promise<string[]> {
  const rows = await getBasePrismaClient().tenantMembership.findMany({
    where: { userId, status: "ACTIVE" },
    select: { tenantId: true },
  });
  return rows.map((r) => r.tenantId);
}

export async function findActiveMembership(
  tenantId: string,
  userId: string,
): Promise<MembershipRow | null> {
  return getBasePrismaClient().tenantMembership.findFirst({
    where: { tenantId, userId, status: "ACTIVE" },
    select: { id: true, status: true, createdAt: true },
  });
}

/**
 * Provision a Tenant and its owner membership in one transaction. INTERNAL —
 * exposed to callers only through `SystemDataAccess.provisionTenant`, which
 * requires a `SystemOperationContext` and audits. Ids are supplied by the
 * caller (generated via `src/id.ts`).
 */
export async function insertTenantWithOwner(input: {
  tenantId: string;
  slug: string;
  name: string;
  status: TenantStatus;
  ownerMembershipId: string;
  ownerUserId: string;
  /** Durable SystemAuditEvent(s) to append on the SAME transaction (ADR-013). */
  systemAuditEvents?: readonly SystemAuditWriteInput[];
}): Promise<TenantRow> {
  return getBasePrismaClient().$transaction(async (tx) => {
    const tenant = await tx.tenant.create({
      data: {
        id: input.tenantId,
        slug: input.slug,
        name: input.name,
        status: input.status,
      },
      select: { id: true, slug: true, name: true, status: true },
    });
    await assertMembershipActivationAllowedTx(tx, { tenantId: input.tenantId, userId: input.ownerUserId });
    await tx.tenantMembership.create({
      data: {
        id: input.ownerMembershipId,
        tenantId: input.tenantId,
        userId: input.ownerUserId,
        status: "ACTIVE",
      },
    });
    for (const e of input.systemAuditEvents ?? []) {
      await recordSystemAuditEventTx(tx, e);
    }
    return tenant;
  });
}

/**
 * Provision a Tenant + owner ACTIVE membership + the built-in OWNER Role +
 * the owner's OWNER RoleAssignment, ALL in one transaction (ADR-012 §4).
 * INTERNAL — exposed only through `SystemDataAccess.provisionTenantWithOwnerAccess`.
 * Tenancy does not depend on Access: this composition lives in `packages/database`
 * (which owns every model and the transaction primitive — ADR-006), not in
 * `packages/tenancy`.
 */
export async function insertTenantWithOwnerAndAccess(input: {
  tenantId: string;
  slug: string;
  name: string;
  status: TenantStatus;
  ownerMembershipId: string;
  ownerUserId: string;
  /** Durable SystemAuditEvent(s) appended on the SAME transaction (ADR-013). */
  systemAuditEvents?: readonly SystemAuditWriteInput[];
}): Promise<{ tenant: TenantRow; ownerRoleId: string; ownerAssignmentId: string }> {
  return getBasePrismaClient().$transaction(async (tx) => {
    const tenant = await tx.tenant.create({
      data: {
        id: input.tenantId,
        slug: input.slug,
        name: input.name,
        status: input.status,
      },
      select: { id: true, slug: true, name: true, status: true },
    });
    await assertMembershipActivationAllowedTx(tx, { tenantId: input.tenantId, userId: input.ownerUserId });
    await tx.tenantMembership.create({
      data: {
        id: input.ownerMembershipId,
        tenantId: input.tenantId,
        userId: input.ownerUserId,
        status: "ACTIVE",
      },
    });
    const owner = await insertOwnerAccessTx(tx, {
      tenantId: input.tenantId,
      ownerUserId: input.ownerUserId,
    });
    // Tenant Roles v1 (ADR-029): every tenant provisioned with real Access
    // also gets the default ADMIN/MEMBER roles, in the SAME transaction —
    // never a separate step that could leave a tenant with OWNER only.
    await insertDefaultTenantRolesTx(tx, { tenantId: input.tenantId });
    for (const e of input.systemAuditEvents ?? []) {
      await recordSystemAuditEventTx(tx, e);
    }
    return { tenant, ownerRoleId: owner.roleId, ownerAssignmentId: owner.assignmentId };
  });
}
