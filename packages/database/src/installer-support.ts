import {
  OWNER_ROLE_KEY,
  type PermissionRegistryEntry,
  type RegistrySyncSummary,
} from "./access-control-plane.js";
import { getBasePrismaClient } from "./client.js";
import {
  createSystemDataAccess,
  type SystemOperationContext,
} from "./system-data-access.js";

/**
 * Narrow system/bootstrap support for `@proteus/installer` ONLY (ADR-016 §25).
 * Re-exported through `installer.ts` (the `@proteus/database/installer` subpath),
 * lint-allowlisted to `@proteus/installer`.
 *
 * These are THIN wrappers over already-sanctioned `SystemDataAccess` behavior
 * plus a couple of read-only probes the installer / `doctor` need. There is NO
 * PostgreSQL admin DDL here — `CREATE ROLE` / `CREATE DATABASE` live inside
 * `@proteus/installer` (with `pg`), never in `packages/database` (ADR-006).
 *
 * `apps/web` and feature packages must never import this.
 */

export interface BootstrapUser {
  readonly id: string;
  readonly email: string;
  readonly emailVerified: boolean;
  /** Platform Admin Semantics v1 — `platform-admin:set` requires this `true`. */
  readonly twoFactorEnabled: boolean;
}

/** Resolve a Better Auth `User` by email (case-insensitive). Read-only. */
export async function findUserByEmail(email: string): Promise<BootstrapUser | null> {
  const row = await getBasePrismaClient().user.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
    select: { id: true, email: true, emailVerified: true, twoFactorEnabled: true },
  });
  return row
    ? {
        id: row.id,
        email: row.email,
        emailVerified: row.emailVerified,
        twoFactorEnabled: row.twoFactorEnabled === true,
      }
    : null;
}

export interface TenantBootstrapState {
  /** The tenant's id — needed by `runBootstrapOwnerAccess` for the recovery write. */
  readonly tenantId: string;
  /**
   * Ids of the Better Auth users currently holding VALID OWNER access in this
   * tenant — an ACTIVE `TenantMembership` AND an OWNER `RoleAssignment`,
   * together (ADR-016 §26). Empty when the tenant has no valid owner
   * ("ownerless" — the recovery branch). In the normal, non-corrupted case
   * this has at most one entry; it is a list only so the installer can tell a
   * conflicting different-user owner (§26 case D) from "no owner at all"
   * (§26 case C) without guessing.
   */
  readonly validOwnerUserIds: readonly string[];
}

/**
 * The narrow, read-only lookup `proteus workspace:create` / `tenant:bootstrap`
 * needs to make ADR-016 §26's idempotent bootstrap real: whether a tenant with
 * this slug exists, and — if it does — which user(s), if any, currently have
 * VALID OWNER access (not merely a Role row: an ACTIVE `TenantMembership` AND
 * an OWNER `RoleAssignment`, since that is what `resolveTenantContext`
 * actually requires to make the tenant usable for that user).
 *
 * Returns `null` iff no tenant has this slug. Exposes nothing else — no raw
 * Prisma, no general tenancy repository, no unrelated tenant fields.
 */
export async function findTenantBootstrapState(slug: string): Promise<TenantBootstrapState | null> {
  const prisma = getBasePrismaClient();
  const tenant = await prisma.tenant.findUnique({ where: { slug }, select: { id: true } });
  if (!tenant) return null;

  const ownerAssignments = await prisma.roleAssignment.findMany({
    where: { tenantId: tenant.id, role: { key: OWNER_ROLE_KEY } },
    select: { userId: true },
  });
  if (ownerAssignments.length === 0) {
    return { tenantId: tenant.id, validOwnerUserIds: [] };
  }

  const ownerUserIds = ownerAssignments.map((a) => a.userId);
  const activeMemberships = await prisma.tenantMembership.findMany({
    where: { tenantId: tenant.id, userId: { in: ownerUserIds }, status: "ACTIVE" },
    select: { userId: true },
  });
  return { tenantId: tenant.id, validOwnerUserIds: activeMemberships.map((m) => m.userId) };
}

/** Idempotent permission-catalog reconcile via `SystemDataAccess` (ADR-012 §13). */
export async function runPermissionRegistrySync(
  entries: ReadonlyArray<PermissionRegistryEntry>,
  ctx: SystemOperationContext,
): Promise<RegistrySyncSummary> {
  return createSystemDataAccess(ctx).syncPermissionRegistry(entries);
}

/** Provision a new Tenant + owner membership + OWNER role + assignment (one audited tx). */
export async function runProvisionTenantWithOwner(
  input: { slug: string; name: string; ownerUserId: string },
  ctx: SystemOperationContext,
): Promise<{ id: string; slug: string; name: string; status: string }> {
  return createSystemDataAccess(ctx).provisionTenantWithOwnerAccess(input);
}

/**
 * Restore a COMPLETE, usable OWNER state (ACTIVE membership + OWNER role +
 * assignment) for `ownerUserId` in a tenant that has no valid owner (ADR-016
 * §26 recovery branch). Call only after `findTenantBootstrapState` shows
 * `validOwnerUserIds` is empty for this tenant — this does not re-check that
 * itself, but IS idempotent/additive and fails closed (throws
 * `AmbiguousOwnerStateError` / `OwnerRecoveryConflictError`, changing nothing)
 * if the tenant/role/membership state cannot be safely repaired.
 */
export async function runBootstrapOwnerAccess(
  input: { tenantId: string; ownerUserId: string },
  ctx: SystemOperationContext,
): Promise<{ roleId: string; assignmentId: string }> {
  return createSystemDataAccess(ctx).bootstrapTenantOwnerAccess(input);
}

/** The installation's Platform Admin (User Access Lifecycle v1), or `null`. */
export async function runGetPlatformAdmin(
  ctx: SystemOperationContext,
): Promise<{ userId: string; assignedAt: Date; assignedBy: string | null } | null> {
  return createSystemDataAccess(ctx).getPlatformAdmin();
}

/**
 * Assign (if none exists) or replace (if one does) the installation's SINGLE
 * Platform Admin. The caller (the `platform-admin:set` CLI command) is
 * responsible for confirming `input.userId` is a real, verified Better Auth
 * user first — this never auto-selects one.
 */
export async function runAssignPlatformAdmin(
  input: { userId: string; assignedBy: string | null },
  ctx: SystemOperationContext,
): Promise<{ userId: string; assignedAt: Date; assignedBy: string | null }> {
  return createSystemDataAccess(ctx).assignPlatformAdmin(input);
}

/** Every Tenant (id/slug/name/status) — read-only, for iterating tenants (e.g. the default-roles backfill). */
export async function runListAllTenants(
  ctx: SystemOperationContext,
): Promise<ReadonlyArray<{ id: string; slug: string; name: string; status: string; createdAt: Date }>> {
  return createSystemDataAccess(ctx).listAllTenants();
}

/**
 * Ensure a tenant's default ADMIN/MEMBER roles exist (Tenant Roles v1,
 * ADR-029) — idempotent, additive, never touches a `TenantMembership` or
 * `RoleAssignment`. The sanctioned, no-SQL backfill for a tenant provisioned
 * before ADR-029.
 */
export async function runEnsureDefaultTenantRoles(
  input: { tenantId: string },
  ctx: SystemOperationContext,
): Promise<{ adminRoleId: string; memberRoleId: string; adminPermissionsGranted: number }> {
  return createSystemDataAccess(ctx).ensureDefaultTenantRoles(input);
}

/** Read-only: every `permission_definition` row's id + active flag (dry-run diff input). */
export async function readAllPermissionDefinitions(): Promise<
  Array<{ id: string; active: boolean }>
> {
  return getBasePrismaClient().permissionDefinition.findMany({
    select: { id: true, active: true },
    orderBy: { id: "asc" },
  });
}

/** Read-only: latest applied Prisma migration name + count (provenance / doctor). */
export async function readAppliedMigrations(): Promise<{ count: number; latest: string | null }> {
  const rows = (await getBasePrismaClient().$queryRawUnsafe(
    "SELECT migration_name FROM _prisma_migrations WHERE finished_at IS NOT NULL ORDER BY finished_at DESC",
  )) as Array<{ migration_name: string }>;
  return { count: rows.length, latest: rows[0]?.migration_name ?? null };
}

/** Read-only: a trivial round-trip that proves the generated client + connection work. */
export async function pingDatabase(): Promise<boolean> {
  const rows = (await getBasePrismaClient().$queryRawUnsafe("SELECT 1 AS ok")) as Array<{
    ok: number;
  }>;
  return rows[0]?.ok === 1;
}

export type { PermissionRegistryEntry, RegistrySyncSummary } from "./access-control-plane.js";
export {
  assertSystemOperationContext,
  type SystemOperationContext,
} from "./system-data-access.js";
