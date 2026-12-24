// Platform Admin + User Access Scope (User Access Lifecycle v1) — the
// runtime-gated public surface `@proteus/access/server` exposes on top of
// `@proteus/database/system`. Integration: real dev Postgres.
//
// Deliberately separate from tenant RBAC (authorize.test.mjs): Platform Admin
// is global to the installation, not a tenant role, and is never consulted
// by the RBAC decision engine or by tenant resolution (ADR-033).

import test, { after } from "node:test";
import assert from "node:assert/strict";

import { mintTenantScope } from "@proteus/database/tenancy";
import {
  createTestUser,
  deleteTestUser,
  deleteTestTenants,
  addTestMembership,
  disconnectTestPrisma,
} from "@proteus/database/test-support";
// Deep dist import: the package entrypoint also loads the HTTP adapter, whose
// auth dependency is `server-only` and cannot load in plain Node tests.
import { resolveTenantContextForActor } from "@proteus/tenancy/dist/resolve.js";

import {
  getPlatformAdmin,
  assignPlatformAdmin,
  getUserAccessScope,
  setUserAccessScope,
  PlatformAdminRequiredError,
  PlatformAdminRequiresTwoFactorError,
} from "../dist/server/platform-admin.js";
import { provisionTenantWithOwnerAccess } from "../dist/server/bootstrap.js";
import { authorize } from "../dist/server/authorize.js";
import { createRole, assignRole } from "../dist/server/admin.js";
import {
  buildPermissionRegistry,
  setActivePermissionRegistry,
  resetActivePermissionRegistry,
  PROTEUS_ACCESS_PERMISSIONS,
} from "../dist/index.js";

const SYS = { actor: { kind: "service", id: "pa-test" }, reason: "platform admin test", correlationId: `corr-pa-${Date.now()}` };

const createdUsers = [];
const createdTenants = [];

async function freshUser(overrides) {
  const u = await createTestUser(overrides);
  createdUsers.push(u.id);
  return u;
}

after(async () => {
  await deleteTestTenants(...createdTenants);
  for (const id of createdUsers) await deleteTestUser(id);
  resetActivePermissionRegistry();
  await disconnectTestPrisma();
});

test("getPlatformAdmin / assignPlatformAdmin round-trip through @proteus/access/server", async () => {
  const u = await freshUser({ twoFactorEnabled: true });
  const before = await getPlatformAdmin(SYS);
  const assigned = await assignPlatformAdmin({ userId: u.id, assignedBy: before?.userId ?? null }, SYS);
  assert.equal(assigned.userId, u.id);
  const after1 = await getPlatformAdmin(SYS);
  assert.equal(after1.userId, u.id);
});

test("assignPlatformAdmin: mandatory 2FA — fails closed for a user without 2FA enabled", async () => {
  const u = await freshUser(); // twoFactorEnabled: false (default)
  await assert.rejects(
    () => assignPlatformAdmin({ userId: u.id, assignedBy: null }, SYS),
    PlatformAdminRequiresTwoFactorError,
  );
});

test("setUserAccessScope: only the CURRENT Platform Admin may call it — a non-admin actor is rejected", async () => {
  const admin = await freshUser({ twoFactorEnabled: true });
  const nonAdmin = await freshUser();
  const target = await freshUser();
  await assignPlatformAdmin({ userId: admin.id, assignedBy: null }, SYS);

  await assert.rejects(
    () =>
      setUserAccessScope(
        { actor: { userId: nonAdmin.id }, targetUserId: target.id, accessScope: "MULTI_TENANT" },
        SYS,
      ),
    PlatformAdminRequiredError,
  );
  // unchanged
  assert.equal(await getUserAccessScope(target.id, SYS), "SINGLE_TENANT");
});

test("setUserAccessScope: the CURRENT Platform Admin succeeds", async () => {
  const admin = await freshUser({ twoFactorEnabled: true });
  const target = await freshUser();
  await assignPlatformAdmin({ userId: admin.id, assignedBy: null }, SYS);

  await setUserAccessScope(
    { actor: { userId: admin.id }, targetUserId: target.id, accessScope: "MULTI_TENANT" },
    SYS,
  );
  assert.equal(await getUserAccessScope(target.id, SYS), "MULTI_TENANT");
});

test("a tenant OWNER has no path to setUserAccessScope and cannot use it even called directly", async () => {
  setActivePermissionRegistry(buildPermissionRegistry([PROTEUS_ACCESS_PERMISSIONS]));
  const admin = await freshUser({ twoFactorEnabled: true });
  const owner = await freshUser();
  const target = await freshUser();
  await assignPlatformAdmin({ userId: admin.id, assignedBy: null }, SYS);

  const n = Date.now();
  const tenant = await provisionTenantWithOwnerAccess(
    { slug: `pa-owner-${n}`, name: "PA Owner", ownerUserId: owner.id },
    SYS,
  );
  createdTenants.push(tenant.id);

  // The tenant OWNER role grants everything WITHIN that tenant (authorize()),
  // but that is irrelevant here — setUserAccessScope only ever checks the
  // GLOBAL Platform Admin assignment, never a tenant permission.
  await assert.rejects(
    () =>
      setUserAccessScope(
        { actor: { userId: owner.id }, targetUserId: target.id, accessScope: "MULTI_TENANT" },
        SYS,
      ),
    PlatformAdminRequiredError,
  );
});

// --------------------------------------------------------------------------
// ADR-033 — Platform Admin Tenant-Data Boundary v1 (SEC-ID-01). The Platform
// Admin has NO tenant-data override: no access without a membership, and no
// implicit elevation inside one.
// --------------------------------------------------------------------------

test("ADR-033: a 2FA-verified Platform Admin with NO membership cannot resolve the tenant, and authorize() grants nothing", async () => {
  setActivePermissionRegistry(buildPermissionRegistry([PROTEUS_ACCESS_PERMISSIONS]));
  const admin = await freshUser({ twoFactorEnabled: true });
  const owner = await freshUser();
  await assignPlatformAdmin({ userId: admin.id, assignedBy: null }, SYS);

  const n = Date.now();
  const tenant = await provisionTenantWithOwnerAccess(
    { slug: `pa-nomember-${n}`, name: "PA No Member", ownerUserId: owner.id },
    SYS,
  );
  createdTenants.push(tenant.id);

  // Real resolution path: refused exactly like any other non-member.
  const resolution = await resolveTenantContextForActor({ userId: admin.id }, { tenantId: tenant.id });
  assert.deepEqual(resolution, { ok: false, reason: "NOT_A_TENANT_MEMBER" });

  // Defense in depth: even a hand-minted context for the tenant grants the
  // Platform Admin nothing, because they hold no role assignment there.
  const tenantCtx = mintTenantScope({
    tenantId: tenant.id,
    tenantSlug: tenant.slug,
    tenantStatus: "ACTIVE",
    actor: { userId: admin.id },
    membership: { status: "ACTIVE", joinedAt: new Date() },
    accessBasis: "TENANT_MEMBERSHIP",
    resolvedAt: new Date(),
  });
  const decision = await authorize({
    actor: { userId: admin.id },
    tenant: tenantCtx,
    permission: "proteus.access.role.write",
  });
  assert.deepEqual(decision, { allowed: false, reason: "NO_ROLE_ASSIGNMENT" });

  // Nothing was ever synthesized for the Platform Admin.
  const { getTestPrismaClient } = await import("@proteus/database/test-support");
  const prisma = getTestPrismaClient();
  assert.equal(await prisma.tenantMembership.count({ where: { tenantId: tenant.id, userId: admin.id } }), 0);
  assert.equal(await prisma.roleAssignment.count({ where: { tenantId: tenant.id, userId: admin.id } }), 0);
});

test("ADR-033: a Platform Admin who is a member with a LIMITED role is refused a permission that role lacks", async () => {
  setActivePermissionRegistry(buildPermissionRegistry([PROTEUS_ACCESS_PERMISSIONS]));
  const admin = await freshUser({ twoFactorEnabled: true });
  const owner = await freshUser();
  await assignPlatformAdmin({ userId: admin.id, assignedBy: null }, SYS);

  const n = Date.now();
  const tenant = await provisionTenantWithOwnerAccess(
    { slug: `pa-limited-${n}`, name: "PA Limited", ownerUserId: owner.id },
    SYS,
  );
  createdTenants.push(tenant.id);

  // The OWNER gives the Platform Admin an ordinary membership with a role
  // that grants no permission at all.
  await addTestMembership(tenant.id, admin.id);
  const ownerResolution = await resolveTenantContextForActor({ userId: owner.id }, { tenantId: tenant.id });
  assert.equal(ownerResolution.ok, true);
  const limited = await createRole({
    actor: { userId: owner.id },
    tenant: ownerResolution.context,
    key: `limited_${n}`,
    name: "Limited",
  });
  await assignRole({
    actor: { userId: owner.id },
    tenant: ownerResolution.context,
    targetUserId: admin.id,
    roleId: limited.id,
  });

  const adminResolution = await resolveTenantContextForActor({ userId: admin.id }, { tenantId: tenant.id });
  assert.equal(adminResolution.ok, true);
  assert.equal(adminResolution.context.accessBasis, "TENANT_MEMBERSHIP");

  const decision = await authorize({
    actor: { userId: admin.id },
    tenant: adminResolution.context,
    permission: "proteus.access.role.write",
  });
  assert.deepEqual(decision, { allowed: false, reason: "PERMISSION_NOT_GRANTED" });
});
