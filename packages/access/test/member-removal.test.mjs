// Member Removal v1 (ADR-035, SEC-ID-02) — removeMember revokes the
// membership, removes every role assignment and writes the tenant audit event
// in ONE transaction, with the OWNER / self-removal protections. Integration
// against real dev Postgres.

import test, { before, after } from "node:test";
import assert from "node:assert/strict";

import { mintTenantScope } from "@proteus/database/tenancy";
import { createSystemDataAccess } from "@proteus/database/system";
import {
  ADMIN_ROLE_KEY,
  MEMBER_ROLE_KEY,
  DEFAULT_ADMIN_PERMISSION_IDS,
  MEMBER_REMOVED_EVENT,
  createAccessRepository,
} from "@proteus/database/access";
import {
  createTestUser,
  deleteTestUser,
  deleteTestTenants,
  deleteTestPermissionDefinitions,
  deleteTestSystemAuditEventsByCorrelation,
  addTestMembership,
  getMembership,
  listRoleAssignments,
  listAuditEventsForTenant,
  disconnectTestPrisma,
} from "@proteus/database/test-support";
// Deep dist import: the package entrypoint also loads the HTTP adapter, whose
// auth dependency is `server-only` and cannot load in plain Node tests.
import { resolveTenantContextForActor } from "@proteus/tenancy/dist/resolve.js";

import { assignRole, removeMember } from "../dist/server/admin.js";
import {
  buildPermissionRegistry,
  setActivePermissionRegistry,
  resetActivePermissionRegistry,
  PROTEUS_ACCESS_PERMISSIONS,
  AccessDeniedError,
  MemberNotRemovableError,
} from "../dist/index.js";

const SYS = { actor: { kind: "service", id: "member-removal-test" }, reason: "member removal test", correlationId: "corr-member-removal" };
const sys = createSystemDataAccess(SYS);

const REGISTRY_IDS = [...PROTEUS_ACCESS_PERMISSIONS.map((d) => d.id)];

const createdUsers = [];
let owner, owner2, otherOwner;
let tenant, otherTenant;
let roles;

function ctx(t, userId) {
  return mintTenantScope({
    tenantId: t.id,
    tenantSlug: t.slug,
    tenantStatus: "ACTIVE",
    actor: { userId },
    membership: { status: "ACTIVE", joinedAt: new Date() },
    resolvedAt: new Date(),
  });
}

async function freshUser() {
  const u = await createTestUser();
  createdUsers.push(u.id);
  return u;
}

/** A new ACTIVE member of `t` holding the role `roleId` (or no role). */
async function freshMember(t, roleId) {
  const u = await freshUser();
  await addTestMembership(t.id, u.id);
  if (roleId) {
    await assignRole({ actor: { userId: owner.id }, tenant: ctx(t, owner.id), targetUserId: u.id, roleId });
  }
  return u;
}

function removalEventsFor(events, userId) {
  return events.filter((e) => e.event === MEMBER_REMOVED_EVENT && e.metadata?.targetUserId === userId);
}

before(async () => {
  setActivePermissionRegistry(buildPermissionRegistry([PROTEUS_ACCESS_PERMISSIONS]));
  await deleteTestPermissionDefinitions(...REGISTRY_IDS, ...DEFAULT_ADMIN_PERMISSION_IDS);
  await sys.syncPermissionRegistry([
    ...PROTEUS_ACCESS_PERMISSIONS.map((d) => ({ id: d.id, namespace: d.namespace, description: d.description })),
    ...DEFAULT_ADMIN_PERMISSION_IDS.filter((id) => !PROTEUS_ACCESS_PERMISSIONS.some((d) => d.id === id)).map((id) => ({
      id,
      namespace: id.split(".")[0],
      description: id,
    })),
  ]);

  owner = await freshUser();
  owner2 = await freshUser();
  otherOwner = await freshUser();
  const n = Date.now();
  tenant = await sys.provisionTenantWithOwnerAccess({ slug: `member-removal-${n}`, name: "Member Removal", ownerUserId: owner.id });
  otherTenant = await sys.provisionTenantWithOwnerAccess({ slug: `member-removal-b-${n}`, name: "Member Removal B", ownerUserId: otherOwner.id });

  const all = await createAccessRepository(ctx(tenant, owner.id)).listRoles();
  roles = {
    owner: all.find((r) => r.key === "owner"),
    admin: all.find((r) => r.key === ADMIN_ROLE_KEY),
    member: all.find((r) => r.key === MEMBER_ROLE_KEY),
  };

  // A co-owner, set up through the raw repository (the generic assignRole
  // surface refuses OWNER by design).
  await addTestMembership(tenant.id, owner2.id);
  await createAccessRepository(ctx(tenant, owner.id)).assignRole(owner2.id, roles.owner.id);
});

after(async () => {
  await deleteTestTenants(tenant?.id, otherTenant?.id);
  await deleteTestPermissionDefinitions(...REGISTRY_IDS, ...DEFAULT_ADMIN_PERMISSION_IDS);
  await deleteTestSystemAuditEventsByCorrelation(SYS.correlationId);
  for (const id of createdUsers) await deleteTestUser(id);
  resetActivePermissionRegistry();
  await disconnectTestPrisma();
});

test("an ADMIN removes a MEMBER: membership REVOKED, roles removed, audit recorded, refused on the next request", async () => {
  const admin = await freshMember(tenant, roles.admin.id);
  const member = await freshMember(tenant, roles.member.id);

  // Before: the member resolves the tenant normally.
  const before = await resolveTenantContextForActor({ userId: member.id }, { tenantId: tenant.id });
  assert.equal(before.ok, true);

  const result = await removeMember({
    actor: { userId: admin.id },
    tenant: ctx(tenant, admin.id),
    targetUserId: member.id,
    correlationId: "corr-member-removal-ok",
  });
  assert.deepEqual(result, { removedRoleCount: 1 });

  const membership = await getMembership(tenant.id, member.id);
  assert.equal(membership.status, "REVOKED", "the row is kept and marked REVOKED, never deleted");
  assert.equal((await listRoleAssignments(tenant.id, member.id)).length, 0);

  const events = removalEventsFor(await listAuditEventsForTenant(tenant.id), member.id);
  assert.equal(events.length, 1);
  assert.equal(events[0].outcome, "SUCCESS");
  assert.equal(events[0].actorType, "USER");
  assert.equal(events[0].actorId, admin.id);
  assert.equal(events[0].resourceType, "tenant_membership");
  assert.equal(events[0].resourceId, membership.id);
  assert.equal(events[0].correlationId, "corr-member-removal-ok");
  assert.equal(events[0].metadata.removedRoleCount, 1);
  assert.equal(events[0].metadata.removedRoleKeys, MEMBER_ROLE_KEY);

  // After: the very next resolution is refused.
  const after1 = await resolveTenantContextForActor({ userId: member.id }, { tenantId: tenant.id });
  assert.deepEqual(after1, { ok: false, reason: "NOT_A_TENANT_MEMBER" });
});

test("a member with NO role can be removed (removedRoleCount 0)", async () => {
  const roleless = await freshMember(tenant, null);
  const result = await removeMember({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id), targetUserId: roleless.id });
  assert.deepEqual(result, { removedRoleCount: 0 });
  assert.equal((await getMembership(tenant.id, roleless.id)).status, "REVOKED");
});

test("the tenant's OWNER cannot be removed — even by another OWNER, and even when more than one OWNER exists", async () => {
  const admin = await freshMember(tenant, roles.admin.id);
  for (const [actorId, targetId] of [
    [admin.id, owner.id],
    [owner2.id, owner.id],
    [owner.id, owner2.id],
  ]) {
    await assert.rejects(
      () => removeMember({ actor: { userId: actorId }, tenant: ctx(tenant, actorId), targetUserId: targetId }),
      (e) => e instanceof MemberNotRemovableError && e.reason === "PROTECTED_ROLE",
    );
  }
  // Nothing changed, and nothing was audited as removed.
  for (const id of [owner.id, owner2.id]) {
    assert.equal((await getMembership(tenant.id, id)).status, "ACTIVE");
    assert.equal((await listRoleAssignments(tenant.id, id)).length, 1);
    assert.equal(removalEventsFor(await listAuditEventsForTenant(tenant.id), id).length, 0);
  }
});

test("the last OWNER cannot be removed", async () => {
  // otherTenant has exactly one OWNER; its own ADMIN tries to remove them.
  const all = await createAccessRepository(ctx(otherTenant, otherOwner.id)).listRoles();
  const otherAdminRole = all.find((r) => r.key === ADMIN_ROLE_KEY);
  const otherAdmin = await freshUser();
  await addTestMembership(otherTenant.id, otherAdmin.id);
  await assignRole({
    actor: { userId: otherOwner.id },
    tenant: ctx(otherTenant, otherOwner.id),
    targetUserId: otherAdmin.id,
    roleId: otherAdminRole.id,
  });

  await assert.rejects(
    () => removeMember({ actor: { userId: otherAdmin.id }, tenant: ctx(otherTenant, otherAdmin.id), targetUserId: otherOwner.id }),
    (e) => e instanceof MemberNotRemovableError && e.reason === "PROTECTED_ROLE",
  );
  assert.equal((await getMembership(otherTenant.id, otherOwner.id)).status, "ACTIVE");
});

test("self-removal is refused", async () => {
  const admin = await freshMember(tenant, roles.admin.id);
  await assert.rejects(
    () => removeMember({ actor: { userId: admin.id }, tenant: ctx(tenant, admin.id), targetUserId: admin.id }),
    (e) => e instanceof MemberNotRemovableError && e.reason === "SELF_REMOVAL",
  );
  assert.equal((await getMembership(tenant.id, admin.id)).status, "ACTIVE");
});

test("an actor without proteus.access.assignment.write is denied and nothing changes", async () => {
  const plain = await freshMember(tenant, roles.member.id);
  const target = await freshMember(tenant, roles.member.id);
  await assert.rejects(
    () => removeMember({ actor: { userId: plain.id }, tenant: ctx(tenant, plain.id), targetUserId: target.id }),
    (e) => e instanceof AccessDeniedError && e.reason === "PERMISSION_NOT_GRANTED",
  );
  assert.equal((await getMembership(tenant.id, target.id)).status, "ACTIVE");
  assert.equal((await listRoleAssignments(tenant.id, target.id)).length, 1);
});

test("a user with no ACTIVE membership here is refused (NOT_A_MEMBER), including a second removal", async () => {
  const stranger = await freshUser();
  await assert.rejects(
    () => removeMember({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id), targetUserId: stranger.id }),
    (e) => e instanceof MemberNotRemovableError && e.reason === "NOT_A_MEMBER",
  );

  const once = await freshMember(tenant, null);
  await removeMember({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id), targetUserId: once.id });
  await assert.rejects(
    () => removeMember({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id), targetUserId: once.id }),
    (e) => e instanceof MemberNotRemovableError && e.reason === "NOT_A_MEMBER",
  );
  assert.equal(removalEventsFor(await listAuditEventsForTenant(tenant.id), once.id).length, 1);
});

test("cross-tenant: an OWNER of one tenant cannot remove a member of another tenant", async () => {
  const otherMember = await freshUser();
  await addTestMembership(otherTenant.id, otherMember.id);

  await assert.rejects(
    () => removeMember({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id), targetUserId: otherMember.id }),
    (e) => e instanceof MemberNotRemovableError && e.reason === "NOT_A_MEMBER",
  );
  assert.equal((await getMembership(otherTenant.id, otherMember.id)).status, "ACTIVE");
  assert.equal(removalEventsFor(await listAuditEventsForTenant(otherTenant.id), otherMember.id).length, 0);
});
