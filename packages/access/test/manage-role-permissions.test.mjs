// Manage Tenant Role Permissions v1 (ADR-031) — listTenantRoles (the read
// half) and the grantPermissionToRole/revokePermissionFromRole OWNER/system/
// grants-all protection (symmetric with ADR-029/030's assignRole/
// unassignRole guards). Integration against real dev Postgres.

import test, { before, after } from "node:test";
import assert from "node:assert/strict";

import { mintTenantScope } from "@proteus/database/tenancy";
import { createSystemDataAccess } from "@proteus/database/system";
import {
  createTestUser,
  createTestRole,
  deleteTestUser,
  deleteTestTenants,
  deleteTestRoles,
  deleteTestPermissionDefinitions,
  deleteTestSystemAuditEventsByCorrelation,
  disconnectTestPrisma,
} from "@proteus/database/test-support";

import { createRole, grantPermissionToRole, revokePermissionFromRole, listTenantRoles } from "../dist/server/admin.js";
import {
  buildPermissionRegistry,
  setActivePermissionRegistry,
  resetActivePermissionRegistry,
  PROTEUS_ACCESS_PERMISSIONS,
  RolePermissionsNotEditableError,
  AccessError,
  AccessDeniedError,
} from "../dist/index.js";

const SYS = { actor: { kind: "service", id: "manage-role-permissions-test" }, reason: "manage role permissions test", correlationId: "corr-manage-role-permissions" };
const sys = createSystemDataAccess(SYS);

const WIDGET_READ = "rp.widget.read";
const WIDGET_WRITE = "rp.widget.write";
const REGISTRY_IDS = [WIDGET_READ, WIDGET_WRITE, ...PROTEUS_ACCESS_PERMISSIONS.map((d) => d.id)];

let owner, stranger;
let tenant;
let ordinaryRoleId;
let systemRoleId;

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
  setActivePermissionRegistry(
    buildPermissionRegistry([
      PROTEUS_ACCESS_PERMISSIONS,
      [
        { id: WIDGET_READ, namespace: "rp", description: "read widgets" },
        { id: WIDGET_WRITE, namespace: "rp", description: "write widgets" },
      ],
    ]),
  );
  await deleteTestPermissionDefinitions(...REGISTRY_IDS);
  await sys.syncPermissionRegistry([
    ...PROTEUS_ACCESS_PERMISSIONS.map((d) => ({ id: d.id, namespace: d.namespace, description: d.description })),
    { id: WIDGET_READ, namespace: "rp", description: "read widgets" },
    { id: WIDGET_WRITE, namespace: "rp", description: "write widgets" },
  ]);

  owner = await createTestUser();
  stranger = await createTestUser();
  const n = Date.now();
  tenant = await sys.provisionTenantWithOwnerAccess({ slug: `manage-role-perms-${n}`, name: "Manage Role Perms", ownerUserId: owner.id });

  const ordinary = await createRole({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id), key: "pilot", name: "Pilot" });
  ordinaryRoleId = ordinary.id;

  const sysRole = await createTestRole({ tenantId: tenant.id, key: "sysrole", isSystem: true });
  systemRoleId = sysRole.id;
});

after(async () => {
  await deleteTestRoles(systemRoleId);
  await deleteTestTenants(tenant?.id);
  await deleteTestPermissionDefinitions(...REGISTRY_IDS);
  await deleteTestSystemAuditEventsByCorrelation(SYS.correlationId);
  for (const u of [owner, stranger]) await deleteTestUser(u?.id);
  resetActivePermissionRegistry();
  await disconnectTestPrisma();
});

// ---------------------------------------------------------------------------
// listTenantRoles
// ---------------------------------------------------------------------------

test("listTenantRoles: returns EVERY role (including OWNER, the ADR-029 default admin/member roles, and a system role), unlike listAssignableRoles", async () => {
  const roles = await listTenantRoles({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id) });
  const keys = roles.map((r) => r.key).sort();
  assert.deepEqual(keys, ["admin", "member", "owner", "pilot", "sysrole"]);
});

test("listTenantRoles: OWNER is protected, grantsAllInTenant, and has an EMPTY explicit permissionIds list", async () => {
  const roles = await listTenantRoles({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id) });
  const owner_ = roles.find((r) => r.key === "owner");
  assert.equal(owner_.protected, true);
  assert.equal(owner_.grantsAllInTenant, true);
  assert.deepEqual(owner_.permissionIds, []);
});

test("listTenantRoles: a system (non-grants-all) role is protected but NOT grantsAllInTenant", async () => {
  const roles = await listTenantRoles({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id) });
  const sys_ = roles.find((r) => r.key === "sysrole");
  assert.equal(sys_.protected, true);
  assert.equal(sys_.grantsAllInTenant, false);
});

test("listTenantRoles: an ordinary role is NOT protected and reflects its real granted permissions", async () => {
  await grantPermissionToRole({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id), roleId: ordinaryRoleId, permission: WIDGET_READ });
  const roles = await listTenantRoles({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id) });
  const pilot = roles.find((r) => r.key === "pilot");
  assert.equal(pilot.protected, false);
  assert.equal(pilot.grantsAllInTenant, false);
  assert.deepEqual(pilot.permissionIds, [WIDGET_READ]);
  await revokePermissionFromRole({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id), roleId: ordinaryRoleId, permission: WIDGET_READ });
});

test("listTenantRoles: fails closed without proteus.access.role.write", async () => {
  await assert.rejects(
    () => listTenantRoles({ actor: { userId: stranger.id }, tenant: ctx(tenant, stranger.id) }),
    (e) => e instanceof AccessDeniedError && e.permission === "proteus.access.role.write",
  );
});

// ---------------------------------------------------------------------------
// grantPermissionToRole / revokePermissionFromRole — OWNER/system protection
// ---------------------------------------------------------------------------

test("grantPermissionToRole: refuses OWNER unconditionally, even though the CALLER is the owner themselves", async () => {
  const roles = await listTenantRoles({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id) });
  const ownerRoleId = roles.find((r) => r.key === "owner").id;
  await assert.rejects(
    () => grantPermissionToRole({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id), roleId: ownerRoleId, permission: WIDGET_READ }),
    (e) => e instanceof RolePermissionsNotEditableError && e.roleId === ownerRoleId,
  );
});

test("grantPermissionToRole: refuses a system role", async () => {
  await assert.rejects(
    () => grantPermissionToRole({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id), roleId: systemRoleId, permission: WIDGET_READ }),
    (e) => e instanceof RolePermissionsNotEditableError && e.roleId === systemRoleId,
  );
});

test("revokePermissionFromRole: refuses OWNER and a system role unconditionally (symmetric with grant)", async () => {
  const roles = await listTenantRoles({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id) });
  const ownerRoleId = roles.find((r) => r.key === "owner").id;
  await assert.rejects(
    () => revokePermissionFromRole({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id), roleId: ownerRoleId, permission: WIDGET_READ }),
    (e) => e instanceof RolePermissionsNotEditableError && e.roleId === ownerRoleId,
  );
  await assert.rejects(
    () => revokePermissionFromRole({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id), roleId: systemRoleId, permission: WIDGET_READ }),
    (e) => e instanceof RolePermissionsNotEditableError && e.roleId === systemRoleId,
  );
});

test("grantPermissionToRole/revokePermissionFromRole: an ordinary role remains fully editable (regression guard)", async () => {
  await grantPermissionToRole({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id), roleId: ordinaryRoleId, permission: WIDGET_WRITE });
  let roles = await listTenantRoles({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id) });
  assert.deepEqual(roles.find((r) => r.key === "pilot").permissionIds, [WIDGET_WRITE]);

  const removed = await revokePermissionFromRole({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id), roleId: ordinaryRoleId, permission: WIDGET_WRITE });
  assert.equal(removed, 1);
  roles = await listTenantRoles({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id) });
  assert.deepEqual(roles.find((r) => r.key === "pilot").permissionIds, []);
});

test("grantPermissionToRole: still refuses an unregistered permission on an ordinary, editable role (unchanged behavior)", async () => {
  await assert.rejects(
    () => grantPermissionToRole({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id), roleId: ordinaryRoleId, permission: "rp.widget.destroy" }),
    (e) => e instanceof AccessError && e.code === "UNREGISTERED_PERMISSION",
  );
});

test("grantPermissionToRole/revokePermissionFromRole: fail closed without proteus.access.role.write", async () => {
  await assert.rejects(
    () => grantPermissionToRole({ actor: { userId: stranger.id }, tenant: ctx(tenant, stranger.id), roleId: ordinaryRoleId, permission: WIDGET_READ }),
    (e) => e instanceof AccessDeniedError && e.permission === "proteus.access.role.write",
  );
  await assert.rejects(
    () => revokePermissionFromRole({ actor: { userId: stranger.id }, tenant: ctx(tenant, stranger.id), roleId: ordinaryRoleId, permission: WIDGET_READ }),
    (e) => e instanceof AccessDeniedError && e.permission === "proteus.access.role.write",
  );
});
