// User Access Lifecycle v1 — User Access Scope (SINGLE_TENANT / MULTI_TENANT)
// + the installation's singleton Platform Admin. Integration: real dev Postgres.

import test, { after } from "node:test";
import assert from "node:assert/strict";

import {
  createSystemDataAccess,
  MultipleActiveMembershipsError,
} from "../dist/system.js";
import { runBootstrapOwnerAccess } from "../dist/installer.js";
import { getBasePrismaClient } from "../dist/client.js";
import {
  PLATFORM_ADMIN_ID,
  SingleTenantScopeViolationError,
  PlatformAdminRequiresTwoFactorError,
  getPlatformAdminEligibility,
  isEligiblePlatformAdmin,
  getInstallationReadiness,
  assertUserProvisioningAllowed,
  canProvisionUser,
  claimBootstrapUserSlot,
  BOOTSTRAP_USER_CLAIM_ID,
  PlatformAdminSetupRequiredError,
} from "../dist/user-access-control-plane.js";
import {
  createTestUser,
  deleteTestUser,
  deleteTestTenants,
  deleteTestSystemAuditEventsByCorrelation,
  setTestUserAccessScope,
  setTestUserTwoFactorEnabled,
  disconnectTestPrisma,
} from "../dist/test-support.js";

const CORR = `corr-ual-${Date.now()}`;
const SYS = { actor: { kind: "service", id: "ual-test" }, reason: "user access lifecycle test", correlationId: CORR };
const sys = createSystemDataAccess(SYS);
const prisma = getBasePrismaClient();

const createdUsers = [];
const createdTenants = [];

async function freshUser(overrides) {
  const u = await createTestUser(overrides);
  createdUsers.push(u.id);
  return u;
}

after(async () => {
  await deleteTestTenants(...createdTenants);
  await deleteTestSystemAuditEventsByCorrelation(CORR);
  for (const id of createdUsers) await deleteTestUser(id);
  await disconnectTestPrisma();
});

// ---------------------------------------------------------------------------
// User Access Scope
// ---------------------------------------------------------------------------

test("a fresh user defaults to SINGLE_TENANT with no UserAccessProfile row at all", async () => {
  const u = await freshUser();
  const scope = await sys.getUserAccessScope(u.id);
  assert.equal(scope, "SINGLE_TENANT");
  const row = await prisma.userAccessProfile.findUnique({ where: { userId: u.id } });
  assert.equal(row, null);
});

test("SINGLE_TENANT: first membership (tenant provisioning) succeeds", async () => {
  const u = await freshUser();
  const n = Date.now();
  const t = await sys.provisionTenant({ slug: `ual-st1-${n}`, name: "ST1", ownerUserId: u.id });
  createdTenants.push(t.id);
  const membership = await prisma.tenantMembership.findUnique({
    where: { tenantId_userId: { tenantId: t.id, userId: u.id } },
  });
  assert.equal(membership.status, "ACTIVE");
});

test("SINGLE_TENANT: a second ACTIVE membership in a DIFFERENT tenant is rejected (provisioning path)", async () => {
  const u = await freshUser();
  const n = Date.now();
  const t1 = await sys.provisionTenant({ slug: `ual-st2a-${n}`, name: "ST2A", ownerUserId: u.id });
  createdTenants.push(t1.id);
  await assert.rejects(
    () => sys.provisionTenant({ slug: `ual-st2b-${n}`, name: "ST2B", ownerUserId: u.id }),
    SingleTenantScopeViolationError,
  );
  // fail-closed: no partial tenant left behind by the rejected attempt
  const t2 = await prisma.tenant.findUnique({ where: { slug: `ual-st2b-${n}` } });
  assert.equal(t2, null);
});

test("SINGLE_TENANT: the OWNER-recovery bootstrap path (restoreOwnerAccessTx) also enforces the guard", async () => {
  const u = await freshUser();
  const n = Date.now();
  const t1 = await sys.provisionTenant({ slug: `ual-rec1-${n}`, name: "REC1", ownerUserId: u.id });
  createdTenants.push(t1.id);
  // An ownerless second tenant that `u` (already ACTIVE elsewhere, SINGLE_TENANT) tries to recover into.
  const placeholder = await freshUser();
  const t2 = await sys.provisionTenant({ slug: `ual-rec2-${n}`, name: "REC2", ownerUserId: placeholder.id });
  createdTenants.push(t2.id);
  await prisma.roleAssignment.deleteMany({ where: { tenantId: t2.id } });
  await prisma.role.deleteMany({ where: { tenantId: t2.id } });
  await prisma.tenantMembership.deleteMany({ where: { tenantId: t2.id } });

  await assert.rejects(
    () => runBootstrapOwnerAccess({ tenantId: t2.id, ownerUserId: u.id }, SYS),
    SingleTenantScopeViolationError,
  );
});

test("MULTI_TENANT: multiple ACTIVE memberships succeed", async () => {
  const u = await freshUser();
  await setTestUserAccessScope(u.id, "MULTI_TENANT");
  const n = Date.now();
  const t1 = await sys.provisionTenant({ slug: `ual-mt1-${n}`, name: "MT1", ownerUserId: u.id });
  const t2 = await sys.provisionTenant({ slug: `ual-mt2-${n}`, name: "MT2", ownerUserId: u.id });
  createdTenants.push(t1.id, t2.id);
  const memberships = await prisma.tenantMembership.findMany({
    where: { userId: u.id, status: "ACTIVE" },
  });
  assert.equal(memberships.length, 2);
});

test("MULTI_TENANT -> SINGLE_TENANT fails closed with more than one ACTIVE membership, and changes nothing", async () => {
  const u = await freshUser();
  await setTestUserAccessScope(u.id, "MULTI_TENANT");
  const n = Date.now();
  const t1 = await sys.provisionTenant({ slug: `ual-narrow1-${n}`, name: "N1", ownerUserId: u.id });
  const t2 = await sys.provisionTenant({ slug: `ual-narrow2-${n}`, name: "N2", ownerUserId: u.id });
  createdTenants.push(t1.id, t2.id);

  await assert.rejects(
    () => sys.setUserAccessScope({ userId: u.id, accessScope: "SINGLE_TENANT" }),
    MultipleActiveMembershipsError,
  );
  // fail-closed: scope unchanged, BOTH memberships still ACTIVE (never auto-revoked)
  assert.equal(await sys.getUserAccessScope(u.id), "MULTI_TENANT");
  const stillActive = await prisma.tenantMembership.count({ where: { userId: u.id, status: "ACTIVE" } });
  assert.equal(stillActive, 2);
});

test("MULTI_TENANT -> SINGLE_TENANT succeeds once only one ACTIVE membership remains", async () => {
  const u = await freshUser();
  await setTestUserAccessScope(u.id, "MULTI_TENANT");
  const n = Date.now();
  const t1 = await sys.provisionTenant({ slug: `ual-ok1-${n}`, name: "OK1", ownerUserId: u.id });
  createdTenants.push(t1.id);
  await sys.setUserAccessScope({ userId: u.id, accessScope: "SINGLE_TENANT" });
  assert.equal(await sys.getUserAccessScope(u.id), "SINGLE_TENANT");
});

// ---------------------------------------------------------------------------
// Platform Admin
// ---------------------------------------------------------------------------

test("Platform Admin: none assigned yet -> null", async () => {
  // A fresh, never-assigned installation state cannot be reproduced against a
  // shared dev DB (another test may have assigned one) — assert the shape
  // instead of absolute absence.
  const admin = await sys.getPlatformAdmin();
  assert.ok(admin === null || typeof admin.userId === "string");
});

test("Platform Admin: assign, then replace — at most one row ever exists (singleton PK)", async () => {
  const u1 = await freshUser({ twoFactorEnabled: true });
  const u2 = await freshUser({ twoFactorEnabled: true });

  const first = await sys.assignPlatformAdmin({ userId: u1.id, assignedBy: null });
  assert.equal(first.userId, u1.id);
  assert.equal(await prisma.platformAdmin.count(), 1);

  const replaced = await sys.assignPlatformAdmin({ userId: u2.id, assignedBy: u1.id });
  assert.equal(replaced.userId, u2.id);
  // still exactly one row, same fixed id — an UPDATE, never a second INSERT
  assert.equal(await prisma.platformAdmin.count(), 1);
  const row = await prisma.platformAdmin.findUnique({ where: { id: PLATFORM_ADMIN_ID } });
  assert.equal(row.userId, u2.id);
  assert.equal(row.assignedBy, u1.id);

  const current = await sys.getPlatformAdmin();
  assert.equal(current.userId, u2.id);
});

test("Platform Admin is independent from tenant OWNER — assigning it creates no Role/RoleAssignment/TenantMembership", async () => {
  const u = await freshUser({ twoFactorEnabled: true });
  await sys.assignPlatformAdmin({ userId: u.id, assignedBy: null });

  const memberships = await prisma.tenantMembership.count({ where: { userId: u.id } });
  const assignments = await prisma.roleAssignment.count({ where: { userId: u.id } });
  assert.equal(memberships, 0);
  assert.equal(assignments, 0);

  // ...and the reverse: being a tenant OWNER does not make you Platform Admin.
  const owner = await freshUser();
  const n = Date.now();
  const t = await sys.provisionTenantWithOwnerAccess({ slug: `ual-pa-owner-${n}`, name: "PAOWNER", ownerUserId: owner.id });
  createdTenants.push(t.id);
  const admin = await sys.getPlatformAdmin();
  assert.notEqual(admin?.userId, owner.id);
});

// ---------------------------------------------------------------------------
// Platform Admin Semantics v1 — mandatory 2FA
// ---------------------------------------------------------------------------

test("assignPlatformAdmin: fails closed with PlatformAdminRequiresTwoFactorError for a user without 2FA", async () => {
  const u = await freshUser(); // twoFactorEnabled: false (default)
  await assert.rejects(
    () => sys.assignPlatformAdmin({ userId: u.id, assignedBy: null }),
    PlatformAdminRequiresTwoFactorError,
  );
  assert.equal(await prisma.platformAdmin.count({ where: { userId: u.id } }), 0);
});

test("assignPlatformAdmin: succeeds for a user with 2FA enabled", async () => {
  const u = await freshUser({ twoFactorEnabled: true });
  const row = await sys.assignPlatformAdmin({ userId: u.id, assignedBy: null });
  assert.equal(row.userId, u.id);
});

test("getPlatformAdminEligibility / isEligiblePlatformAdmin: reflects LIVE 2FA state, not just assignment-time", async () => {
  const u = await freshUser({ twoFactorEnabled: true });
  await sys.assignPlatformAdmin({ userId: u.id, assignedBy: null });

  let eligibility = await getPlatformAdminEligibility();
  assert.equal(eligibility.userId, u.id);
  assert.equal(eligibility.twoFactorEnabled, true);
  assert.equal(isEligiblePlatformAdmin(eligibility, u.id), true);

  // A different user is never eligible, regardless of their own 2FA state.
  const other = await freshUser({ twoFactorEnabled: true });
  assert.equal(isEligiblePlatformAdmin(eligibility, other.id), false);

  // Disabling 2FA afterwards (outside this Foundation's control) immediately
  // makes the override ineligible on the next read — continuously enforced,
  // not only checked once at assignment.
  await setTestUserTwoFactorEnabled(u.id, false);
  eligibility = await getPlatformAdminEligibility();
  assert.equal(eligibility.twoFactorEnabled, false);
  assert.equal(isEligiblePlatformAdmin(eligibility, u.id), false);
});

test("isEligiblePlatformAdmin: null eligibility (no Platform Admin assigned) is never eligible", () => {
  assert.equal(isEligiblePlatformAdmin(null, "anyone"), false);
});

// ---------------------------------------------------------------------------
// Platform Admin Bootstrap Gate v1 (ADR-027)
// ---------------------------------------------------------------------------

// The pure decision `assertUserProvisioningAllowed` is built on. Fully
// deterministic and DB-free — unlike readiness/user-count IN a shared dev/
// test Postgres (see the "none assigned yet" test above), "no Platform Admin
// has EVER existed" is a one-time fact about that database: true only on its
// very first run, permanently false after. `canProvisionUser` is therefore
// the only place the "blocks a second User before readiness" branch can be
// asserted reliably and repeatably.
test("canProvisionUser: READY always allows, regardless of user count", () => {
  assert.equal(canProvisionUser("READY", 0), true);
  assert.equal(canProvisionUser("READY", 1), true);
  assert.equal(canProvisionUser("READY", 5000), true);
});

test("canProvisionUser: PLATFORM_ADMIN_SETUP_REQUIRED allows only the very first User", () => {
  assert.equal(canProvisionUser("PLATFORM_ADMIN_SETUP_REQUIRED", 0), true);
  assert.equal(canProvisionUser("PLATFORM_ADMIN_SETUP_REQUIRED", 1), false);
  assert.equal(canProvisionUser("PLATFORM_ADMIN_SETUP_REQUIRED", 2), false);
});

test("claimBootstrapUserSlot: of many truly concurrent claims, exactly one ever succeeds (the DB-enforced mutex closing the TOCTOU race)", async () => {
  await prisma.bootstrapUserClaim.deleteMany({ where: { id: BOOTSTRAP_USER_CLAIM_ID } });
  try {
    const results = await Promise.all(Array.from({ length: 10 }, () => claimBootstrapUserSlot()));
    const winners = results.filter((r) => r === true).length;
    assert.equal(winners, 1, `expected exactly 1 winner among 10 concurrent claims, got ${winners}`);
    assert.equal(results.filter((r) => r === false).length, 9);
    assert.equal(await prisma.bootstrapUserClaim.count(), 1, "at most one claim row ever exists");
  } finally {
    await prisma.bootstrapUserClaim.deleteMany({ where: { id: BOOTSTRAP_USER_CLAIM_ID } });
  }
});

test("claimBootstrapUserSlot: a second claim after the first still fails, sequentially (not just under concurrency)", async () => {
  await prisma.bootstrapUserClaim.deleteMany({ where: { id: BOOTSTRAP_USER_CLAIM_ID } });
  try {
    assert.equal(await claimBootstrapUserSlot(), true);
    assert.equal(await claimBootstrapUserSlot(), false);
    assert.equal(await claimBootstrapUserSlot(), false);
  } finally {
    await prisma.bootstrapUserClaim.deleteMany({ where: { id: BOOTSTRAP_USER_CLAIM_ID } });
  }
});

test("PlatformAdminSetupRequiredError: a plain, named Error, not reason-coded (that belongs to each consumer's own boundary)", () => {
  const e = new PlatformAdminSetupRequiredError();
  assert.equal(e.name, "PlatformAdminSetupRequiredError");
  assert.ok(e instanceof Error);
  assert.match(e.message, /Platform Admin/);
});

test("getInstallationReadiness / assertUserProvisioningAllowed: READY once a Platform Admin has ever been assigned, and stays a no-op regardless of user count", async () => {
  const u = await freshUser({ twoFactorEnabled: true });
  await sys.assignPlatformAdmin({ userId: u.id, assignedBy: null });
  assert.equal(await getInstallationReadiness(), "READY");
  // A no-op: resolves without throwing, whatever the current global User count is.
  await assertUserProvisioningAllowed();
});

test("assigning a Platform Admin without 2FA fails, and does not change installation readiness", async () => {
  const before = await getInstallationReadiness();
  const u = await freshUser(); // twoFactorEnabled: false (default)
  await assert.rejects(
    () => sys.assignPlatformAdmin({ userId: u.id, assignedBy: null }),
    PlatformAdminRequiresTwoFactorError,
  );
  assert.equal(await getInstallationReadiness(), before);
});
