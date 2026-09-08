import {
  createSystemDataAccess,
  type SystemOperationContext,
} from "@proteus/database/system";

/**
 * Provisioning composition (ADR-012 §4). Application code calls these; they
 * delegate to the single atomic `SystemDataAccess` operation that creates the
 * Tenant + owner membership + OWNER Role + OWNER RoleAssignment in ONE
 * transaction. `@proteus/tenancy` does not depend on `@proteus/access`; there
 * is no `@proteus/provisioning` package yet.
 *
 * `apps/web` (or a consuming product's app) is not allowlisted for
 * `@proteus/database/system`, so this is the sanctioned entry point.
 */

export interface ProvisionTenantWithOwnerAccessInput {
  slug: string;
  name: string;
  ownerUserId: string;
  status?: "ACTIVE" | "PENDING" | "SUSPENDED" | "ARCHIVED";
}

export async function provisionTenantWithOwnerAccess(
  input: ProvisionTenantWithOwnerAccessInput,
  system: SystemOperationContext,
): Promise<{ id: string; slug: string; name: string; status: string }> {
  return createSystemDataAccess(system).provisionTenantWithOwnerAccess(input);
}

/**
 * Bootstrap OWNER Access for a tenant that already exists and already has the
 * owner's membership (e.g. tenants provisioned before Access existed).
 */
export async function bootstrapTenantOwnerAccess(
  input: { tenantId: string; ownerUserId: string },
  system: SystemOperationContext,
): Promise<{ roleId: string; assignmentId: string }> {
  return createSystemDataAccess(system).bootstrapTenantOwnerAccess(input);
}

/**
 * Deployment/maintenance: reconcile the persisted permission catalog with the
 * composed code registry. Run this on deploy AFTER code that changes the
 * registry, not on every app boot (ADR-012 §13). Idempotent.
 */
export async function syncPermissionRegistry(
  entries: ReadonlyArray<{ id: string; namespace: string; description: string }>,
  system: SystemOperationContext,
): Promise<{ added: number; reactivated: number; deactivated: number; unchanged: number }> {
  return createSystemDataAccess(system).syncPermissionRegistry(entries);
}
