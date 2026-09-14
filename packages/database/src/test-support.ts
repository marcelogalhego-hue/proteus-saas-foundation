import type { PrismaClient, TenantStatus, TenantMembershipStatus, UserAccessScope } from "@prisma/client";

import { getBasePrismaClient as getGuardedBasePrismaClient } from "./client.js";
import { newId } from "./id.js";
import { requireTestDatabaseUrl } from "./test-database-safety.js";

/**
 * TEST-ONLY entrypoint `@proteus/database/test-support`.
 *
 * Lint forbids importing this from any shipping code (see `tooling/eslint`).
 * It exists so the isolation / resolution test suites can set up and tear down
 * fixtures (users, tenant status transitions, membership revocation) without
 * importing `@prisma/client` directly and without widening the real
 * `@proteus/database/tenancy` / `@proteus/database/system` contracts.
 *
 * Proteus Test Database Safety / Isolation v1 (ADR-026) — DEFENSE IN DEPTH:
 * `getBasePrismaClient()` (`client.ts`) is already the authoritative
 * chokepoint (it redirects to a verified `TEST_DATABASE_URL` under
 * `NODE_ENV === "test"`, with no fallback, and guards the first query on the
 * async marker proof). Every function below still goes through it — nothing
 * here constructs its own `PrismaClient`. This local wrapper additionally
 * re-asserts the synchronous half of that contract (NODE_ENV + configured,
 * non-overlapping `TEST_DATABASE_URL`) independently, so a future change to
 * `client.ts` cannot silently remove this file's own guarantee.
 */
function getBasePrismaClient(): PrismaClient {
  requireTestDatabaseUrl();
  return getGuardedBasePrismaClient();
}

/** The plain Prisma client — arbitrary test setup/teardown. */
export function getTestPrismaClient(): PrismaClient {
  return getBasePrismaClient();
}

export async function createTestUser(overrides?: {
  id?: string;
  email?: string;
  name?: string;
  /** Platform Admin Semantics v1 — set `true` to fabricate an already-2FA-enabled user. */
  twoFactorEnabled?: boolean;
}): Promise<{ id: string; email: string }> {
  const id = overrides?.id ?? `test_user_${newId()}`;
  const email = overrides?.email ?? `${id}@tenancy.test`;
  await getBasePrismaClient().user.create({
    data: {
      id,
      email,
      name: overrides?.name ?? "Tenancy Test User",
      emailVerified: true,
      twoFactorEnabled: overrides?.twoFactorEnabled ?? false,
    },
  });
  return { id, email };
}

export async function deleteTestUser(id: string): Promise<void> {
  await getBasePrismaClient().user.deleteMany({ where: { id } });
}

/** Directly flip a User's `twoFactorEnabled` (Platform Admin override tests —
 *  e.g. simulating 2FA being disabled after Platform Admin was assigned). */
export async function setTestUserTwoFactorEnabled(userId: string, enabled: boolean): Promise<void> {
  await getBasePrismaClient().user.update({ where: { id: userId }, data: { twoFactorEnabled: enabled } });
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

/**
 * Directly set a User's access scope (User Access Lifecycle v1), bypassing
 * the real `setUserAccessScope` (and its fail-closed multi-membership guard)
 * — for fixtures that need a MULTI_TENANT user set up before provisioning a
 * second tenant for them, without exercising that guard itself.
 */
export async function setTestUserAccessScope(userId: string, accessScope: UserAccessScope): Promise<void> {
  await getBasePrismaClient().userAccessProfile.upsert({
    where: { userId },
    create: { userId, accessScope },
    update: { accessScope },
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

/** Insert a tenant role directly (Invites tests need a non-OWNER role). */
export async function createTestRole(input: {
  tenantId: string;
  key: string;
  name?: string;
  isSystem?: boolean;
  grantsAllInTenant?: boolean;
}): Promise<{ id: string; key: string }> {
  const id = newId();
  await getBasePrismaClient().role.create({
    data: {
      id,
      tenantId: input.tenantId,
      key: input.key,
      name: input.name ?? input.key,
      isSystem: input.isSystem ?? false,
      grantsAllInTenant: input.grantsAllInTenant ?? false,
    },
  });
  return { id, key: input.key };
}

export async function setRoleGrantsAll(id: string, grantsAllInTenant: boolean): Promise<void> {
  await getBasePrismaClient().role.update({ where: { id }, data: { grantsAllInTenant } });
}

export async function deleteTestRoles(...ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await getBasePrismaClient().role.deleteMany({ where: { id: { in: ids } } });
}

/** Raw read of a tenant's TenantInvite rows (Invites tests — assertions only). */
export async function listTenantInvitesForTenant(
  tenantId: string,
): Promise<Array<Record<string, unknown>>> {
  return getBasePrismaClient().tenantInvite.findMany({
    where: { tenantId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
}

export async function getTenantInviteById(id: string): Promise<Record<string, unknown> | null> {
  return getBasePrismaClient().tenantInvite.findUnique({ where: { id } });
}

/** Force a TenantInvite's `expiresAt` (Invites tests — derived-expiry cases). */
export async function setTenantInviteExpiry(id: string, expiresAt: Date): Promise<void> {
  await getBasePrismaClient().tenantInvite.update({ where: { id }, data: { expiresAt } });
}

/** Force a TenantInvite's `createdAt` (Invites tests — cooldown cases). */
export async function setTenantInviteCreatedAt(id: string, createdAt: Date): Promise<void> {
  await getBasePrismaClient().tenantInvite.update({ where: { id }, data: { createdAt } });
}

export async function deleteTestTenantInvites(...ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  await getBasePrismaClient().tenantInvite.deleteMany({ where: { id: { in: ids } } });
}

/** Delete every TenantInvite belonging to the given tenants (test cleanup). */
export async function deleteTenantInvitesForTenants(...tenantIds: string[]): Promise<void> {
  if (tenantIds.length === 0) return;
  await getBasePrismaClient().tenantInvite.deleteMany({ where: { tenantId: { in: tenantIds } } });
}

/** Raw read of a user's role assignments in a tenant (Invites tests). */
export async function listRoleAssignments(
  tenantId: string,
  userId: string,
): Promise<Array<Record<string, unknown>>> {
  return getBasePrismaClient().roleAssignment.findMany({ where: { tenantId, userId } });
}

/** Raw read of a user's membership row in a tenant (Invites tests). */
export async function getMembership(
  tenantId: string,
  userId: string,
): Promise<Record<string, unknown> | null> {
  return getBasePrismaClient().tenantMembership.findFirst({ where: { tenantId, userId } });
}

export async function disconnectTestPrisma(): Promise<void> {
  await getBasePrismaClient().$disconnect();
}
