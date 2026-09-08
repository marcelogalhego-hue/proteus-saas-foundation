import type { PrismaClient, TenantStatus, TenantMembershipStatus } from "@prisma/client";

import { getBasePrismaClient } from "./client.js";
import { newId } from "./id.js";

/**
 * TEST-ONLY entrypoint `@proteus/database/test-support`.
 *
 * Lint forbids importing this from any shipping code (see `tooling/eslint`).
 * It exists so the isolation / resolution test suites can set up and tear down
 * fixtures (users, tenant status transitions, membership revocation) without
 * importing `@prisma/client` directly and without widening the real
 * `@proteus/database/tenancy` / `@proteus/database/system` contracts.
 */

/** The plain Prisma client — arbitrary test setup/teardown. */
export function getTestPrismaClient(): PrismaClient {
  return getBasePrismaClient();
}

export async function createTestUser(overrides?: {
  id?: string;
  email?: string;
  name?: string;
}): Promise<{ id: string; email: string }> {
  const id = overrides?.id ?? `test_user_${newId()}`;
  const email = overrides?.email ?? `${id}@tenancy.test`;
  await getBasePrismaClient().user.create({
    data: { id, email, name: overrides?.name ?? "Tenancy Test User", emailVerified: true },
  });
  return { id, email };
}

export async function deleteTestUser(id: string): Promise<void> {
  await getBasePrismaClient().user.deleteMany({ where: { id } });
}

export async function setTenantStatus(tenantId: string, status: TenantStatus): Promise<void> {
  await getBasePrismaClient().tenant.update({ where: { id: tenantId }, data: { status } });
}

export async function setMembershipStatus(
  tenantId: string,
  userId: string,
  status: TenantMembershipStatus,
): Promise<void> {
  await getBasePrismaClient().tenantMembership.updateMany({
    where: { tenantId, userId },
    data: { status },
  });
}

export async function addTestMembership(
  tenantId: string,
  userId: string,
  status: TenantMembershipStatus = "ACTIVE",
): Promise<void> {
  await getBasePrismaClient().tenantMembership.create({
    data: { id: newId(), tenantId, userId, status },
  });
}

/** Deletes tenants by id (cascades memberships, roles, assignments). */
export async function deleteTestTenants(...tenantIds: string[]): Promise<void> {
  if (tenantIds.length === 0) return;
  await getBasePrismaClient().tenant.deleteMany({ where: { id: { in: tenantIds } } });
}

/** Insert a GLOBAL permission-catalog row (Access tests). */
export async function createTestPermissionDefinition(input: {
  id: string;
  namespace?: string;
  description?: string;
  active?: boolean;
}): Promise<void> {
  await getBasePrismaClient().permissionDefinition.create({
    data: {
      id: input.id,
      namespace: input.namespace ?? input.id.split(".")[0]!,
      description: input.description ?? input.id,
      active: input.active ?? true,
    },
  });
}

export async function deleteTestPermissionDefinitions(...ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await getBasePrismaClient().permissionDefinition.deleteMany({ where: { id: { in: ids } } });
}

/** Raw read of a tenant's audit rows (Audit tests — assertions only). */
export async function listAuditEventsForTenant(
  tenantId: string,
): Promise<Array<Record<string, unknown>>> {
  return getBasePrismaClient().auditEvent.findMany({
    where: { tenantId },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
  });
}

/** Raw read of system audit rows by correlation id (Audit tests). */
export async function listSystemAuditEventsByCorrelation(
  correlationId: string,
): Promise<Array<Record<string, unknown>>> {
  return getBasePrismaClient().systemAuditEvent.findMany({
    where: { correlationId },
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
  });
}

export async function deleteTestSystemAuditEventsByCorrelation(
  ...correlationIds: string[]
): Promise<void> {
  if (correlationIds.length === 0) return;
  await getBasePrismaClient().systemAuditEvent.deleteMany({
    where: { correlationId: { in: correlationIds } },
  });
}

/** Raw read of a tenant's StoredFile rows (Files tests — assertions only). */
export async function listStoredFilesForTenant(
  tenantId: string,
): Promise<Array<Record<string, unknown>>> {
  return getBasePrismaClient().storedFile.findMany({
    where: { tenantId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
}

export async function deleteTestStoredFiles(...ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await getBasePrismaClient().storedFile.deleteMany({ where: { id: { in: ids } } });
}

export async function disconnectTestPrisma(): Promise<void> {
  await getBasePrismaClient().$disconnect();
}
