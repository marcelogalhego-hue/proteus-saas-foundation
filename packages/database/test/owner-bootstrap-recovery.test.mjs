// First Tenant / OWNER bootstrap idempotency (ADR-016 §26) — the Foundation
// correction for the confirmed production defect: `bootstrapTenantOwnerAccess`
// used to create Role + RoleAssignment WITHOUT the ACTIVE TenantMembership
// `resolveTenantContext` actually requires, so an "owner-bootstrapped" tenant
// could still be unusable through TenantContext. This proves the corrected,
// idempotent, fail-closed recovery primitive AND the read-only lookup the
// installer uses to decide which of the four ADR-016 §26 cases applies.
//
// Integration: runs against the real dev Postgres.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { createSystemDataAccess } from "../dist/system.js";
import {
  findTenantBootstrapState,
  runBootstrapOwnerAccess,
  AmbiguousOwnerStateError,
  OwnerRecoveryConflictError,
} from "../dist/installer.js";
// Deeper primitive (no subpath maps to it) — needed only to force a
// mid-transaction failure and prove atomicity (Foundation-internal test).
import { bootstrapOwnerAccess } from "../dist/access-control-plane.js";
import {
  createTestUser,
  deleteTestUser,
  deleteTestTenants,
  deleteTestSystemAuditEventsByCorrelation,
  setMembershipStatus,
  addTestMembership,
  getMembership,
  listRoleAssignments,
  getTestPrismaClient,
  disconnectTestPrisma,
} from "../dist/test-support.js";

const CORR = `corr-owner-rec-${Date.now()}`;
const SYS = { actor: { kind: "service", id: "owner-recovery-test" }, reason: "owner recovery test", correlationId: CORR };
const sys = createSystemDataAccess(SYS);
const prisma = getTestPrismaClient();

const createdUsers = [];
const createdTenants = [];

/**
 * A tenant with NO Access rows at all, and a fresh candidate `owner` user who
 * has NOTHING in this tenant yet (no membership, no role) — the real "before"
 * state ADR-016 §26's recovery branch must handle. `provisionTenant` always
 * gives ITS `ownerUserId` an ACTIVE membership, so that id is a throwaway
 * placeholder, never the user under test.
 */
async function freshTenant() {
  const placeholder = await createTestUser();
  createdUsers.push(placeholder.id);
  const t = await sys.provisionTenant({ slug: `owner-rec-${randomUUID()}`, name: "Owner Recovery", ownerUserId: placeholder.id });
  createdTenants.push(t.id);
  const owner = await createTestUser();
  createdUsers.push(owner.id);
  return { tenant: t, owner };
}

after(async () => {
  await deleteTestTenants(...createdTenants);
  await deleteTestSystemAuditEventsByCorrelation(CORR);
  for (const id of createdUsers) await deleteTestUser(id);
  await disconnectTestPrisma();
});

// --------------------------------------------------------------------------
// findTenantBootstrapState — the read-only lookup
// --------------------------------------------------------------------------

test("findTenantBootstrapState: absent slug -> null", async () => {
  assert.equal(await findTenantBootstrapState(`nope-${randomUUID()}`), null);
});

test("findTenantBootstrapState: tenant exists, no owner role at all -> ownerless", async () => {
  const { tenant } = await freshTenant();
  const state = await findTenantBootstrapState(tenant.slug);
  assert.deepEqual(state, { tenantId: tenant.id, validOwnerUserIds: [] });
});

test("findTenantBootstrapState: valid owner (ACTIVE membership + OWNER assignment) is reported", async () => {
  const { tenant, owner } = await freshTenant();
  await runBootstrapOwnerAccess({ tenantId: tenant.id, ownerUserId: owner.id }, SYS);
  const state = await findTenantBootstrapState(tenant.slug);
  assert.deepEqual(state, { tenantId: tenant.id, validOwnerUserIds: [owner.id] });
});

test("findTenantBootstrapState: an OWNER assignment whose membership is REVOKED does not count as valid", async () => {
  const { tenant, owner } = await freshTenant();
  await runBootstrapOwnerAccess({ tenantId: tenant.id, ownerUserId: owner.id }, SYS);
  await setMembershipStatus(tenant.id, owner.id, "REVOKED");
  const state = await findTenantBootstrapState(tenant.slug);
  assert.deepEqual(state, { tenantId: tenant.id, validOwnerUserIds: [] }, "a revoked-membership owner is not a valid owner");
});

// --------------------------------------------------------------------------
// runBootstrapOwnerAccess — the corrected, complete recovery primitive
// --------------------------------------------------------------------------

test("recovery on a fully ownerless tenant creates ACTIVE membership + OWNER role + assignment", async () => {
  const { tenant, owner } = await freshTenant();
  const result = await runBootstrapOwnerAccess({ tenantId: tenant.id, ownerUserId: owner.id }, SYS);
  assert.ok(result.roleId && result.assignmentId);

  const membership = await getMembership(tenant.id, owner.id);
  assert.equal(membership.status, "ACTIVE");
  const assignments = await listRoleAssignments(tenant.id, owner.id);
  assert.equal(assignments.length, 1);
  assert.equal(assignments[0].roleId, result.roleId);

  const state = await findTenantBootstrapState(tenant.slug);
  assert.deepEqual(state.validOwnerUserIds, [owner.id], "the tenant is now usable through TenantContext for this owner");
});

test("REGRESSION: Role+RoleAssignment already exist without a membership row (the historical bug) -> recovery adds ONLY the missing membership", async () => {
  const { tenant, owner } = await freshTenant();
  // Reproduce the pre-fix defect directly: Role + RoleAssignment, no membership.
  const roleId = randomUUID();
  await prisma.role.create({
    data: { id: roleId, tenantId: tenant.id, key: "owner", name: "Owner", isSystem: true, grantsAllInTenant: true },
  });
  const assignmentId = randomUUID();
  await prisma.roleAssignment.create({ data: { id: assignmentId, tenantId: tenant.id, roleId, userId: owner.id } });
  assert.equal(await getMembership(tenant.id, owner.id), null, "sanity: no membership yet, exactly the reported defect");

  const result = await runBootstrapOwnerAccess({ tenantId: tenant.id, ownerUserId: owner.id }, SYS);
  assert.equal(result.roleId, roleId, "reused the existing role, did not create a second one");
  assert.equal(result.assignmentId, assignmentId, "reused the existing assignment, did not create a second one");

  const membership = await getMembership(tenant.id, owner.id);
  assert.ok(membership && membership.status === "ACTIVE", "the missing membership was created");
  const roles = await prisma.role.findMany({ where: { tenantId: tenant.id, key: "owner" } });
  assert.equal(roles.length, 1, "no duplicate owner role");
  const assignments = await listRoleAssignments(tenant.id, owner.id);
  assert.equal(assignments.length, 1, "no duplicate assignment");
});

test("recovery is idempotent: membership ACTIVE but no role/assignment yet -> adds only those, no duplicate membership", async () => {
  const { tenant, owner } = await freshTenant();
  await addTestMembership(tenant.id, owner.id, "ACTIVE"); // pre-existing plain membership, no role
  const result = await runBootstrapOwnerAccess({ tenantId: tenant.id, ownerUserId: owner.id }, SYS);
  assert.ok(result.roleId && result.assignmentId);
  const memberships = await prisma.tenantMembership.findMany({ where: { tenantId: tenant.id, userId: owner.id } });
  assert.equal(memberships.length, 1, "the pre-existing membership was reused, not duplicated");
  assert.equal(memberships[0].status, "ACTIVE");
});

test("recovery on an ALREADY fully valid owner is a safe no-op at the primitive level (same ids, no duplicates)", async () => {
  const { tenant, owner } = await freshTenant();
  const first = await runBootstrapOwnerAccess({ tenantId: tenant.id, ownerUserId: owner.id }, SYS);
  const second = await runBootstrapOwnerAccess({ tenantId: tenant.id, ownerUserId: owner.id }, SYS);
  assert.deepEqual(second, first, "calling the primitive again for the same already-valid owner changes nothing and returns the same ids");
  const assignments = await listRoleAssignments(tenant.id, owner.id);
  assert.equal(assignments.length, 1, "still exactly one assignment — no raw unique-constraint violation, no duplicate");
});

test("case D — a DIFFERENT user already has valid OWNER access -> OwnerRecoveryConflictError, no mutation", async () => {
  const { tenant, owner } = await freshTenant();
  await runBootstrapOwnerAccess({ tenantId: tenant.id, ownerUserId: owner.id }, SYS);

  const other = await createTestUser();
  createdUsers.push(other.id);
  await assert.rejects(
    () => runBootstrapOwnerAccess({ tenantId: tenant.id, ownerUserId: other.id }, SYS),
    OwnerRecoveryConflictError,
  );
  assert.equal(await getMembership(tenant.id, other.id), null, "no membership created for the rejected user");
  const assignments = await listRoleAssignments(tenant.id, owner.id);
  assert.equal(assignments.length, 1, "the original owner's single assignment is untouched");
});

test("case C ambiguity — target user has a REVOKED membership -> AmbiguousOwnerStateError, never silently reactivated", async () => {
  const { tenant, owner } = await freshTenant();
  await addTestMembership(tenant.id, owner.id, "REVOKED");
  await assert.rejects(
    () => runBootstrapOwnerAccess({ tenantId: tenant.id, ownerUserId: owner.id }, SYS),
    AmbiguousOwnerStateError,
  );
  const membership = await getMembership(tenant.id, owner.id);
  assert.equal(membership.status, "REVOKED", "the revoked membership was not silently flipped to ACTIVE");
  const assignments = await listRoleAssignments(tenant.id, owner.id);
  assert.equal(assignments.length, 0, "no OWNER role/assignment was created either — fully rejected, not partially applied");
});

test("a non-built-in role keyed \"owner\" blocks recovery with a clear diagnostic (never reused or replaced)", async () => {
  const { tenant, owner } = await freshTenant();
  await prisma.role.create({
    data: { id: randomUUID(), tenantId: tenant.id, key: "owner", name: "Not The Real Owner", isSystem: false, grantsAllInTenant: false },
  });
  await assert.rejects(
    () => runBootstrapOwnerAccess({ tenantId: tenant.id, ownerUserId: owner.id }, SYS),
    AmbiguousOwnerStateError,
  );
  assert.equal(await getMembership(tenant.id, owner.id), null);
});

test("ATOMICITY: a forced failure after membership+role+assignment writes rolls back ALL of it", async () => {
  const { tenant, owner } = await freshTenant();
  await assert.rejects(
    bootstrapOwnerAccess({
      tenantId: tenant.id,
      ownerUserId: owner.id,
      systemAuditEvents: [
        {
          event: "proteus.test.owner.recovery.oversized",
          outcome: "SUCCESS",
          actorType: "SERVICE",
          actorId: "owner-recovery-test",
          reason: "force rollback",
          correlationId: CORR,
          metadata: { blob: "x".repeat(5000) }, // oversized -> assertMetadataWithinDbLimits throws inside the tx
        },
      ],
    }),
  );
  assert.equal(await getMembership(tenant.id, owner.id), null, "membership write rolled back");
  const assignments = await listRoleAssignments(tenant.id, owner.id);
  assert.equal(assignments.length, 0, "role assignment write rolled back");
  const roles = await prisma.role.findMany({ where: { tenantId: tenant.id, key: "owner" } });
  assert.equal(roles.length, 0, "role write rolled back — tenant left in its ORIGINAL (ownerless) state, no partial repair");
});
