import {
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
}

/** Resolve a Better Auth `User` by email (case-insensitive). Read-only. */
export async function findUserByEmail(email: string): Promise<BootstrapUser | null> {
  const row = await getBasePrismaClient().user.findFirst({
    where: { email: { equals: email, mode: "insensitive" } },
    select: { id: true, email: true, emailVerified: true },
  });
  return row ? { id: row.id, email: row.email, emailVerified: row.emailVerified } : null;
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

/** Bootstrap OWNER access for a tenant that already exists (+ has the owner membership). */
export async function runBootstrapOwnerAccess(
  input: { tenantId: string; ownerUserId: string },
  ctx: SystemOperationContext,
): Promise<{ roleId: string; assignmentId: string }> {
  return createSystemDataAccess(ctx).bootstrapTenantOwnerAccess(input);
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
