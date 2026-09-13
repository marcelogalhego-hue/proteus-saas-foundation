import type { Prisma, PrismaClient, UserAccessScope } from "@prisma/client";

import {
  recordSystemAuditEventTx,
  type SystemAuditWriteInput,
} from "./audit-control-plane.js";
import { getBasePrismaClient } from "./client.js";

/**
 * User Access Lifecycle v1 control-plane reads + writes — Platform Admin
 * (installation-global, singleton) and User Access Scope (SINGLE_TENANT /
 * MULTI_TENANT). GLOBAL models (`global-models.ts`), reached only through
 * `SystemDataAccess` (writes) or the narrow reads re-exported through
 * `@proteus/database/access`. Deliberately separate from tenant RBAC
 * (`access-control-plane.ts`'s `Role`/`RoleAssignment` machinery) — neither
 * concept here is a tenant role, and neither is enforced by that engine.
 *
 * This module is INTERNAL to `packages/database`.
 */

/** The fixed, hardcoded id of the one `PlatformAdmin` row (ADR: User Access
 *  Lifecycle v1). A second row can never be inserted — it would collide on
 *  this primary key — so "at most one Platform Admin" is a database-enforced
 *  fact. Replacing the Platform Admin is an UPDATE of this row's `userId`. */
export const PLATFORM_ADMIN_ID = "platform-admin";

export interface PlatformAdminRow {
  readonly userId: string;
  readonly assignedAt: Date;
  readonly assignedBy: string | null;
}

/** The installation's Platform Admin, or `null` if none has been assigned yet. */
export async function getPlatformAdminRow(): Promise<PlatformAdminRow | null> {
  const row = await getBasePrismaClient().platformAdmin.findUnique({
    where: { id: PLATFORM_ADMIN_ID },
    select: { userId: true, assignedAt: true, assignedBy: true },
  });
  return row;
}

/**
 * Thrown when assigning/replacing the Platform Admin would leave the
 * installation's superuser without 2FA. Mandatory, not optional (Platform
 * Admin Semantics v1): a User whose `twoFactorEnabled` is not `true` can never
 * become or remain the Platform Admin through this function.
 */
export class PlatformAdminRequiresTwoFactorError extends Error {
  constructor(readonly userId: string) {
    super(`User "${userId}" cannot be assigned as Platform Admin — 2FA is not enabled (mandatory).`);
    this.name = "PlatformAdminRequiresTwoFactorError";
  }
}

/**
 * Assign (if none exists) or replace (if one does) the singleton Platform
 * Admin, inside an already-open transaction. Idempotent: assigning the same
 * `userId` again is a harmless no-op write (still updates `assignedAt`/
 * `assignedBy` — a deliberate re-confirmation, not silently skipped).
 *
 * Fails closed with {@link PlatformAdminRequiresTwoFactorError} if the target
 * User does not currently have 2FA enabled — the one, un-bypassable place this
 * mandatory precondition is enforced, regardless of caller (CLI bootstrap, a
 * future admin UI, or any other future entrypoint).
 */
export async function assignPlatformAdminTx(
  tx: Prisma.TransactionClient,
  input: { userId: string; assignedBy: string | null },
): Promise<PlatformAdminRow> {
  const user = await tx.user.findUnique({
    where: { id: input.userId },
    select: { twoFactorEnabled: true },
  });
  if (!user?.twoFactorEnabled) {
    throw new PlatformAdminRequiresTwoFactorError(input.userId);
  }
  return tx.platformAdmin.upsert({
    where: { id: PLATFORM_ADMIN_ID },
    create: { id: PLATFORM_ADMIN_ID, userId: input.userId, assignedBy: input.assignedBy },
    update: { userId: input.userId, assignedBy: input.assignedBy },
    select: { userId: true, assignedAt: true, assignedBy: true },
  });
}

/**
 * Eligibility facts for the Platform Admin RBAC/tenancy override — the SINGLE
 * source of truth both `@proteus/tenancy` (cross-tenant resolution) and
 * `@proteus/access` (RBAC decision) consult, via their respective
 * `@proteus/database/tenancy` / `@proteus/database/access` subpaths, so
 * "is this actor the eligible Platform Admin" is never independently
 * reimplemented.
 */
export interface PlatformAdminEligibility {
  readonly userId: string;
  readonly twoFactorEnabled: boolean;
}

/**
 * Read the installation's Platform Admin plus their CURRENT `twoFactorEnabled`
 * state, or `null` if none is assigned. Always reflects live state — if 2FA is
 * later disabled outside this Foundation's control (e.g. the Better Auth
 * account UI), the next read here reflects that immediately, which is what
 * makes 2FA a continuously-enforced precondition of the override rather than a
 * one-time check at assignment.
 */
export async function getPlatformAdminEligibility(): Promise<PlatformAdminEligibility | null> {
  const row = await getBasePrismaClient().platformAdmin.findUnique({
    where: { id: PLATFORM_ADMIN_ID },
    select: { userId: true, user: { select: { twoFactorEnabled: true } } },
  });
  if (!row) return null;
  return { userId: row.userId, twoFactorEnabled: row.user.twoFactorEnabled === true };
}

/**
 * `true` only if `userId` IS the current Platform Admin AND currently has 2FA
 * enabled. Fails closed (`false`) for everything else — no Platform Admin
 * assigned, a different user, or 2FA disabled.
 */
export function isEligiblePlatformAdmin(
  eligibility: PlatformAdminEligibility | null,
  userId: string,
): boolean {
  return eligibility !== null && eligibility.userId === userId && eligibility.twoFactorEnabled === true;
}

/** Open a transaction just for the Platform Admin assignment/replacement. */
export async function assignPlatformAdmin(input: {
  userId: string;
  assignedBy: string | null;
  systemAuditEvents?: readonly SystemAuditWriteInput[];
}): Promise<PlatformAdminRow> {
  const prisma: PrismaClient = getBasePrismaClient();
  return prisma.$transaction(async (tx) => {
    const row = await assignPlatformAdminTx(tx, input);
    for (const e of input.systemAuditEvents ?? []) {
      await recordSystemAuditEventTx(tx, e);
    }
    return row;
  });
}

/** A User's access scope. Absence of a `UserAccessProfile` row means the
 *  conservative default, `SINGLE_TENANT` — never guessed any other way. */
export async function getUserAccessScopeRow(userId: string): Promise<UserAccessScope> {
  const row = await getBasePrismaClient().userAccessProfile.findUnique({
    where: { userId },
    select: { accessScope: true },
  });
  return row?.accessScope ?? "SINGLE_TENANT";
}

/**
 * Thrown by {@link setUserAccessScopeTx} when narrowing a User from
 * MULTI_TENANT to SINGLE_TENANT would leave more than one ACTIVE
 * `TenantMembership` in place. Fails closed — no membership is ever silently
 * revoked to make the change fit.
 */
export class MultipleActiveMembershipsError extends Error {
  constructor(
    readonly userId: string,
    readonly activeMembershipCount: number,
  ) {
    super(
      `User "${userId}" has ${activeMembershipCount} ACTIVE tenant memberships — cannot set ` +
        `access scope to SINGLE_TENANT without first reducing that to at most one. Memberships are ` +
        `never revoked automatically.`,
    );
    this.name = "MultipleActiveMembershipsError";
  }
}

/**
 * Set a User's access scope, inside an already-open transaction. Narrowing to
 * SINGLE_TENANT fails closed ({@link MultipleActiveMembershipsError}) if more
 * than one ACTIVE `TenantMembership` currently exists for this user — it
 * never revokes a membership to make the change fit. Widening to
 * MULTI_TENANT has no such constraint.
 */
export async function setUserAccessScopeTx(
  tx: Prisma.TransactionClient,
  input: { userId: string; accessScope: UserAccessScope },
): Promise<void> {
  if (input.accessScope === "SINGLE_TENANT") {
    const activeCount = await tx.tenantMembership.count({
      where: { userId: input.userId, status: "ACTIVE" },
    });
    if (activeCount > 1) {
      throw new MultipleActiveMembershipsError(input.userId, activeCount);
    }
  }
  await tx.userAccessProfile.upsert({
    where: { userId: input.userId },
    create: { userId: input.userId, accessScope: input.accessScope },
    update: { accessScope: input.accessScope },
  });
}

/** Open a transaction just for the User access-scope change. */
export async function setUserAccessScope(input: {
  userId: string;
  accessScope: UserAccessScope;
  systemAuditEvents?: readonly SystemAuditWriteInput[];
}): Promise<void> {
  const prisma: PrismaClient = getBasePrismaClient();
  await prisma.$transaction(async (tx) => {
    await setUserAccessScopeTx(tx, input);
    for (const e of input.systemAuditEvents ?? []) {
      await recordSystemAuditEventTx(tx, e);
    }
  });
}

/**
 * Thrown by {@link assertMembershipActivationAllowedTx} when a User whose
 * access scope is SINGLE_TENANT already has an ACTIVE `TenantMembership` in a
 * DIFFERENT tenant. Must be called, inside the SAME transaction as the write
 * that would make a `TenantMembership` ACTIVE, BEFORE that write executes —
 * every membership-activation path (invite acceptance, tenant provisioning,
 * OWNER-recovery bootstrap) calls this first.
 */
export class SingleTenantScopeViolationError extends Error {
  constructor(
    readonly userId: string,
    readonly tenantId: string,
  ) {
    super(
      `User "${userId}" has SINGLE_TENANT access scope and already has an ACTIVE membership in a ` +
        `different tenant — cannot activate a membership in tenant "${tenantId}".`,
    );
    this.name = "SingleTenantScopeViolationError";
  }
}

/**
 * The central SINGLE_TENANT enforcement gate (User Access Lifecycle v1). A
 * no-op for a MULTI_TENANT user, or for a SINGLE_TENANT user whose only
 * existing ACTIVE membership (if any) is already in THIS SAME tenant
 * (idempotent reactivation, not a second tenant). Throws
 * {@link SingleTenantScopeViolationError} otherwise. Read-your-writes safe:
 * always pass the transaction that will perform the activation, so a
 * concurrent activation cannot race past this check.
 */
export async function assertMembershipActivationAllowedTx(
  tx: Prisma.TransactionClient,
  input: { tenantId: string; userId: string },
): Promise<void> {
  const profile = await tx.userAccessProfile.findUnique({
    where: { userId: input.userId },
    select: { accessScope: true },
  });
  const scope = profile?.accessScope ?? "SINGLE_TENANT";
  if (scope === "MULTI_TENANT") return;

  const existing = await tx.tenantMembership.findFirst({
    where: { userId: input.userId, status: "ACTIVE", tenantId: { not: input.tenantId } },
    select: { id: true },
  });
  if (existing) {
    throw new SingleTenantScopeViolationError(input.userId, input.tenantId);
  }
}
