// Manage Member Access v1 (ADR-030) — listMemberRoles (the read half) and
// the unassignRole OWNER-protection hardening (symmetric with ADR-029's
// assignRole guard). Integration against real dev Postgres.

import test, { before, after } from "node:test";
import assert from "node:assert/strict";

import { mintTenantScope } from "@proteus/database/tenancy";
import { createSystemDataAccess } from "@proteus/database/system";
import { ADMIN_ROLE_KEY, MEMBER_ROLE_KEY, DEFAULT_ADMIN_PERMISSION_IDS, createAccessRepository } from "@proteus/database/access";
import {
  createTestUser,
  deleteTestUser,
  deleteTestTenants,
  deleteTestPermissionDefinitions,
  deleteTestSystemAuditEventsByCorrelation,
  disconnectTestPrisma,
} from "@proteus/database/test-support";

import { assignRole, unassignRole, listMemberRoles } from "../dist/server/admin.js";
import {
  buildPermissionRegistry,
  setActivePermissionRegistry,
  resetActivePermissionRegistry,
  PROTEUS_ACCESS_PERMISSIONS,
  RoleNotAssignableError,
} from "../dist/index.js";

const SYS = { actor: { kind: "service", id: "manage-member-access-test" }, reason: "manage member access test", correlationId: "corr-manage-member-access" };
const sys = createSystemDataAccess(SYS);

const REGISTRY_IDS = [...PROTEUS_ACCESS_PERMISSIONS.map((d) => d.id)];

let owner, admin, member;
let tenant;
let ownerRoleId, adminRoleId, memberRoleId;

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

  owner = await createTestUser();
  admin = await createTestUser();
  member = await createTestUser();
  const n = Date.now();
  tenant = await sys.provisionTenantWithOwnerAccess({ slug: `manage-access-${n}`, name: "Manage Access", ownerUserId: owner.id });

  const roles = await listAssignableRolesRaw();
  ownerRoleId = roles.owner.id;
  adminRoleId = roles.admin.id;
  memberRoleId = roles.member.id;

  await assignRole({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id), targetUserId: admin.id, roleId: adminRoleId });
  await assignRole({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id), targetUserId: member.id, roleId: memberRoleId });
});

after(async () => {
  await deleteTestTenants(tenant?.id);
  await deleteTestPermissionDefinitions(...REGISTRY_IDS, ...DEFAULT_ADMIN_PERMISSION_IDS);
  await deleteTestSystemAuditEventsByCorrelation(SYS.correlationId);
  for (const u of [owner, admin, member]) await deleteTestUser(u?.id);
  resetActivePermissionRegistry();
  await disconnectTestPrisma();
});

// Raw role lookup (bypassing any permission gate) — test setup only.
async function listAssignableRolesRaw() {
  const repo = createAccessRepository(ctx(tenant, owner.id));
  const all = await repo.listRoles();
  return {
    owner: all.find((r) => r.key === "owner"),
    admin: all.find((r) => r.key === ADMIN_ROLE_KEY),
    member: all.find((r) => r.key === MEMBER_ROLE_KEY),
  };
}

// ---------------------------------------------------------------------------
// listMemberRoles
// ---------------------------------------------------------------------------

test("listMemberRoles: returns the owner's OWNER role marked protected", async () => {
  const roles = await listMemberRoles({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id), targetUserId: owner.id });
  assert.equal(roles.length, 1);
  assert.equal(roles[0].key, "owner");
  assert.equal(roles[0].protected, true);
});

test("listMemberRoles: returns ADMIN's own role, unprotected", async () => {
  const roles = await listMemberRoles({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id), targetUserId: admin.id });
  assert.equal(roles.length, 1);
  assert.equal(roles[0].key, ADMIN_ROLE_KEY);
  assert.equal(roles[0].protected, false);
});

test("listMemberRoles: a member who accepted without a role returns an empty list, not an error", async () => {
  const roleLess = await createTestUser();
  try {
    // Simplest way to get a role-less ACTIVE member of `tenant`: assign then
    // unassign MEMBER (mirrors "accepted an invite without a role").
    await assignRole({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id), targetUserId: roleLess.id, roleId: memberRoleId });
    await unassignRole({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id), targetUserId: roleLess.id, roleId: memberRoleId });
    const roles = await listMemberRoles({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id), targetUserId: roleLess.id });
    assert.deepEqual(roles, []);
  } finally {
    await deleteTestUser(roleLess.id);
  }
});

test("listMemberRoles: fails closed without proteus.access.assignment.write", async () => {
  await assert.rejects(
    () => listMemberRoles({ actor: { userId: member.id }, tenant: ctx(tenant, member.id), targetUserId: admin.id }),
    (e) => e.name === "AccessDeniedError" && e.permission === "proteus.access.assignment.write",
  );
});

// ---------------------------------------------------------------------------
// unassignRole — symmetric OWNER protection (ADR-030)
// ---------------------------------------------------------------------------

test("unassignRole: refuses to remove OWNER from the owner, even though the CALLER is ADMIN with assignment.write", async () => {
  await assert.rejects(
    () => unassignRole({ actor: { userId: admin.id }, tenant: ctx(tenant, admin.id), targetUserId: owner.id, roleId: ownerRoleId }),
    (e) => e instanceof RoleNotAssignableError && e.roleId === ownerRoleId,
  );
  // no side effect: the owner still holds OWNER
  const roles = await listMemberRoles({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id), targetUserId: owner.id });
  assert.ok(roles.some((r) => r.key === "owner"));
});

test("unassignRole: refuses to remove OWNER even when the CALLER is the owner themselves", async () => {
  await assert.rejects(
    () => unassignRole({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id), targetUserId: owner.id, roleId: ownerRoleId }),
    (e) => e instanceof RoleNotAssignableError && e.roleId === ownerRoleId,
  );
});

test("unassignRole: ADMIN/MEMBER remain normally removable (regression guard)", async () => {
  const target = await createTestUser();
  try {
    await assignRole({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id), targetUserId: target.id, roleId: memberRoleId });
    const count = await unassignRole({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id), targetUserId: target.id, roleId: memberRoleId });
    assert.equal(count, 1);
    const roles = await listMemberRoles({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id), targetUserId: target.id });
    assert.deepEqual(roles, []);
  } finally {
    await deleteTestUser(target.id);
  }
});
