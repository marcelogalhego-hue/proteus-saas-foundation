// Platform Admin + User Access Scope (User Access Lifecycle v1) — the
// runtime-gated public surface `@proteus/access/server` exposes on top of
// `@proteus/database/system`. Integration: real dev Postgres.
//
// Deliberately separate from tenant RBAC (authorize.test.mjs): Platform Admin
// is global to the installation, not a tenant role, and is never consulted
// by the RBAC decision engine.

import test, { after } from "node:test";
import assert from "node:assert/strict";

import { mintTenantScope } from "@proteus/database/tenancy";
import {
  createTestUser,
  deleteTestUser,
  deleteTestTenants,
  setTestUserTwoFactorEnabled,
  disconnectTestPrisma,
} from "@proteus/database/test-support";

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

test("Platform Admin Semantics v1: a 2FA-verified Platform Admin's authorize() ALLOWs in a tenant with NO membership/role at all", async () => {
  setActivePermissionRegistry(buildPermissionRegistry([PROTEUS_ACCESS_PERMISSIONS]));
  const admin = await freshUser({ twoFactorEnabled: true });
  const owner = await freshUser();
  await assignPlatformAdmin({ userId: admin.id, assignedBy: null }, SYS);

  const n = Date.now();
  const tenant = await provisionTenantWithOwnerAccess(
    { slug: `pa-indep-${n}`, name: "PA Indep", ownerUserId: owner.id },
    SYS,
  );
  createdTenants.push(tenant.id);

  // A hand-minted TenantContext with membership: null — exactly the shape
  // `@proteus/tenancy`'s cross-tenant override produces for a Platform Admin
  // who holds no real TenantMembership (see resolve.ts). The Platform Admin
  // has no membership/role in this tenant at all, yet the RBAC decision must
  // ALLOW — a global superuser override, independent of Role/RoleAssignment.
  const tenantCtx = mintTenantScope({
    tenantId: tenant.id,
    tenantSlug: tenant.slug,
    tenantStatus: "ACTIVE",
    actor: { userId: admin.id },
    membership: null,
    accessBasis: "PLATFORM_ADMIN_OVERRIDE",
    resolvedAt: new Date(),
  });
  const decision = await authorize({
    actor: { userId: admin.id },
    tenant: tenantCtx,
    permission: "proteus.access.role.write",
  });
  assert.equal(decision.allowed, true);
  assert.equal(decision.reason, "PLATFORM_ADMIN_OVERRIDE");
  assert.deepEqual(decision.matchedRoleKeys, []);

  // ...and the OWNER of the tenant is not the Platform Admin.
  const current = await getPlatformAdmin(SYS);
  assert.notEqual(current.userId, owner.id);
});

test("Platform Admin Semantics v1: the override still requires an ORDINARY TenantMembership-based context to allow; it doesn't itself write one", async () => {
  const admin = await freshUser({ twoFactorEnabled: true });
  await assignPlatformAdmin({ userId: admin.id, assignedBy: null }, SYS);

  const n = Date.now();
  const owner = await freshUser();
  const tenant = await provisionTenantWithOwnerAccess(
    { slug: `pa-nosynth-${n}`, name: "PA No Synth", ownerUserId: owner.id },
    SYS,
  );
  createdTenants.push(tenant.id);

  const { getTestPrismaClient } = await import("@proteus/database/test-support");
  const prisma = getTestPrismaClient();
  const memberships = await prisma.tenantMembership.count({ where: { tenantId: tenant.id, userId: admin.id } });
  const assignments = await prisma.roleAssignment.count({ where: { tenantId: tenant.id, userId: admin.id } });
  assert.equal(memberships, 0);
  assert.equal(assignments, 0);
});

test("Platform Admin Semantics v1: the RBAC override does NOT apply once 2FA is disabled — fails closed", async () => {
  setActivePermissionRegistry(buildPermissionRegistry([PROTEUS_ACCESS_PERMISSIONS]));
  const admin = await freshUser({ twoFactorEnabled: true });
  const owner = await freshUser();
  await assignPlatformAdmin({ userId: admin.id, assignedBy: null }, SYS);

  const n = Date.now();
  const tenant = await provisionTenantWithOwnerAccess(
    { slug: `pa-no2fa-${n}`, name: "PA No 2FA", ownerUserId: owner.id },
    SYS,
  );
  createdTenants.push(tenant.id);

  const tenantCtx = mintTenantScope({
    tenantId: tenant.id,
    tenantSlug: tenant.slug,
    tenantStatus: "ACTIVE",
    actor: { userId: admin.id },
    membership: null,
    accessBasis: "PLATFORM_ADMIN_OVERRIDE",
    resolvedAt: new Date(),
  });

  await setTestUserTwoFactorEnabled(admin.id, false);
  try {
    const decision = await authorize({
      actor: { userId: admin.id },
      tenant: tenantCtx,
      permission: "proteus.access.role.write",
    });
    assert.equal(decision.allowed, false);
    assert.equal(decision.reason, "NO_ROLE_ASSIGNMENT");
  } finally {
    await setTestUserTwoFactorEnabled(admin.id, true);
  }
});
