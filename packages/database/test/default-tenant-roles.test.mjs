// Tenant Roles v1 (ADR-029) — default ADMIN/MEMBER role provisioning +
// idempotent backfill. Integration: real dev Postgres.

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { createSystemDataAccess } from "../dist/system.js";
import {
  ADMIN_ROLE_KEY,
  MEMBER_ROLE_KEY,
  DEFAULT_ADMIN_PERMISSION_IDS,
  ensureDefaultTenantRoles,
} from "../dist/access-control-plane.js";
import {
  getTestPrismaClient,
  createTestUser,
  deleteTestUser,
  deleteTestTenants,
  deleteTestPermissionDefinitions,
  deleteTestSystemAuditEventsByCorrelation,
  disconnectTestPrisma,
} from "../dist/test-support.js";

const CORR = `corr-dtr-${Date.now()}`;
const SYS = { actor: { kind: "service", id: "dtr-test" }, reason: "default tenant roles test", correlationId: CORR };
const sys = createSystemDataAccess(SYS);
const prisma = getTestPrismaClient();

const createdUsers = [];
const createdTenants = [];

async function freshUser() {
  const u = await createTestUser();
  createdUsers.push(u.id);
  return u;
}

async function freshTenant(ownerId) {
  const n = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
  const t = await sys.provisionTenantWithOwnerAccess({ slug: `dtr-${n}`, name: "DTR", ownerUserId: ownerId });
  createdTenants.push(t.id);
  return t;
}

async function rolesOf(tenantId) {
  return prisma.role.findMany({ where: { tenantId }, select: { id: true, key: true, isSystem: true, grantsAllInTenant: true } });
}

before(async () => {
  // Ensure the full default ADMIN permission set is registered/active —
  // provisioning grants only what is currently active (FK to
  // permission_definition); tests below deliberately narrow/widen this.
  await deleteTestPermissionDefinitions(...DEFAULT_ADMIN_PERMISSION_IDS, "proteus.audit.read");
  await sys.syncPermissionRegistry(
    [...DEFAULT_ADMIN_PERMISSION_IDS, "proteus.audit.read"].map((id) => ({ id, namespace: id.split(".")[0], description: id })),
  );
});

after(async () => {
  await deleteTestTenants(...createdTenants);
  for (const id of createdUsers) await deleteTestUser(id);
  await deleteTestPermissionDefinitions(...DEFAULT_ADMIN_PERMISSION_IDS, "proteus.audit.read");
  await deleteTestSystemAuditEventsByCorrelation(CORR);
  await disconnectTestPrisma();
});

test("provisioning a new tenant automatically creates ADMIN and MEMBER, alongside OWNER — neither isSystem nor grantsAllInTenant", async () => {
  const owner = await freshUser();
  const t = await freshTenant(owner.id);
  const roles = await rolesOf(t.id);
  const keys = roles.map((r) => r.key).sort();
  assert.deepEqual(keys, ["admin", "member", "owner"]);

  const admin = roles.find((r) => r.key === ADMIN_ROLE_KEY);
  const member = roles.find((r) => r.key === MEMBER_ROLE_KEY);
  for (const role of [admin, member]) {
    assert.equal(role.isSystem, false);
    assert.equal(role.grantsAllInTenant, false);
  }
});

test("ADMIN receives exactly DEFAULT_ADMIN_PERMISSION_IDS (when all are active) — never proteus.access.role.write, never a Product permission", async () => {
  const owner = await freshUser();
  const t = await freshTenant(owner.id);
  const admin = (await rolesOf(t.id)).find((r) => r.key === ADMIN_ROLE_KEY);
  const grants = await prisma.rolePermission.findMany({ where: { tenantId: t.id, roleId: admin.id }, select: { permissionId: true } });
  assert.deepEqual(grants.map((g) => g.permissionId).sort(), [...DEFAULT_ADMIN_PERMISSION_IDS].sort());
  assert.ok(!grants.some((g) => g.permissionId === "proteus.access.role.write"));
  assert.ok(!grants.some((g) => g.permissionId.startsWith("pilotapp.")));
});

test("MEMBER receives NO permissions by default", async () => {
  const owner = await freshUser();
  const t = await freshTenant(owner.id);
  const member = (await rolesOf(t.id)).find((r) => r.key === MEMBER_ROLE_KEY);
  const grants = await prisma.rolePermission.count({ where: { tenantId: t.id, roleId: member.id } });
  assert.equal(grants, 0);
});

test("default-role provisioning creates no extra TenantMembership or RoleAssignment beyond the owner's own", async () => {
  const owner = await freshUser();
  const t = await freshTenant(owner.id);
  const memberships = await prisma.tenantMembership.findMany({ where: { tenantId: t.id } });
  assert.equal(memberships.length, 1);
  assert.equal(memberships[0].userId, owner.id);
  const assignments = await prisma.roleAssignment.findMany({ where: { tenantId: t.id } });
  assert.equal(assignments.length, 1, "only the owner's OWNER assignment — admin/member roles exist unassigned");
});

test("insertDefaultTenantRolesTx only grants permission ids CURRENTLY ACTIVE in the catalog — never throws on an unregistered/inactive one", async () => {
  const owner = await freshUser();

  // A tenant provisioned WITHOUT the catalog yet containing one of the ids
  // (simulates a tenant older than a later-added default permission, or a
  // deployment where permissions:sync hasn't run yet for it).
  const narrowed = DEFAULT_ADMIN_PERMISSION_IDS.slice(0, 2);
  await sys.syncPermissionRegistry(narrowed.map((id) => ({ id, namespace: id.split(".")[0], description: id })));
  const t = await freshTenant(owner.id);
  // restore the full set for the rest of the suite
  await sys.syncPermissionRegistry(
    DEFAULT_ADMIN_PERMISSION_IDS.map((id) => ({ id, namespace: id.split(".")[0], description: id })),
  );

  const admin = (await rolesOf(t.id)).find((r) => r.key === ADMIN_ROLE_KEY);
  const grants = await prisma.rolePermission.findMany({ where: { tenantId: t.id, roleId: admin.id }, select: { permissionId: true } });
  assert.deepEqual(grants.map((g) => g.permissionId).sort(), [...narrowed].sort(), "only the currently-active ids are granted, not-yet-registered ones are skipped (never a thrown FK error)");

  // Backfill (ADR-029): re-running ensureDefaultTenantRoles AFTER the
  // catalog catches up fills in exactly the missing grant(s) — additive,
  // never touching the roles' ids or any membership/assignment.
  const before = await prisma.tenantMembership.count({ where: { tenantId: t.id } });
  const result = await ensureDefaultTenantRoles({ tenantId: t.id });
  assert.equal(result.adminRoleId, admin.id, "the SAME role row is reused, never re-created");
  assert.ok(result.adminPermissionsGranted >= 1);
  const after = await prisma.rolePermission.findMany({ where: { tenantId: t.id, roleId: admin.id }, select: { permissionId: true } });
  assert.deepEqual(after.map((g) => g.permissionId).sort(), [...DEFAULT_ADMIN_PERMISSION_IDS].sort());
  assert.equal(await prisma.tenantMembership.count({ where: { tenantId: t.id } }), before, "membership count unchanged by the backfill");
});

test("ensureDefaultTenantRoles is idempotent: a second call on an already-covered tenant grants nothing new and changes no membership/assignment", async () => {
  const owner = await freshUser();
  const t = await freshTenant(owner.id);
  const membershipsBefore = await prisma.tenantMembership.findMany({ where: { tenantId: t.id } });
  const assignmentsBefore = await prisma.roleAssignment.findMany({ where: { tenantId: t.id } });

  const first = await ensureDefaultTenantRoles({ tenantId: t.id });
  assert.equal(first.adminPermissionsGranted, 0, "already granted at provisioning — nothing new");
  const second = await ensureDefaultTenantRoles({ tenantId: t.id });
  assert.equal(second.adminRoleId, first.adminRoleId);
  assert.equal(second.memberRoleId, first.memberRoleId);
  assert.equal(second.adminPermissionsGranted, 0);

  assert.deepEqual(await prisma.tenantMembership.findMany({ where: { tenantId: t.id } }), membershipsBefore);
  assert.deepEqual(await prisma.roleAssignment.findMany({ where: { tenantId: t.id } }), assignmentsBefore);
  const roleCount = await prisma.role.count({ where: { tenantId: t.id, key: { in: [ADMIN_ROLE_KEY, MEMBER_ROLE_KEY] } } });
  assert.equal(roleCount, 2, "still exactly one admin + one member role, never duplicated");
});

test("ensureDefaultTenantRoles never renames/re-creates an existing role, and is purely ADDITIVE for permissions — it re-asserts the default grant but never revokes an extra permission an operator added", async () => {
  const owner = await freshUser();
  const t = await freshTenant(owner.id);
  const admin = (await rolesOf(t.id)).find((r) => r.key === ADMIN_ROLE_KEY);

  // An operator renames the role and grants it one EXTRA permission beyond
  // the default set (there is no role editor yet, but the DB state is the
  // same as if there were — the backfill must not clobber it).
  await prisma.role.update({ where: { id: admin.id }, data: { name: "Custom Admin Name" } });
  await prisma.rolePermission.create({
    data: { id: randomUUID(), tenantId: t.id, roleId: admin.id, permissionId: "proteus.audit.read" },
  });
  // ...and revokes one of the DEFAULT permissions.
  await prisma.rolePermission.deleteMany({
    where: { tenantId: t.id, roleId: admin.id, permissionId: DEFAULT_ADMIN_PERMISSION_IDS[0] },
  });

  await ensureDefaultTenantRoles({ tenantId: t.id });

  const reread = await prisma.role.findUnique({ where: { id: admin.id } });
  assert.equal(reread.name, "Custom Admin Name", "an existing role is never renamed back — creation-only fields");
  const grants = (await prisma.rolePermission.findMany({ where: { tenantId: t.id, roleId: admin.id } })).map((g) => g.permissionId);
  // the revoked default permission is RESTORED — the default grant is a
  // standing baseline this function re-asserts on every idempotent call,
  // not a one-time seed (documented behavior, ADR-029) — while the extra,
  // non-default permission the operator added is left untouched (additive,
  // never revokes anything beyond the default set it manages).
  assert.ok(grants.includes(DEFAULT_ADMIN_PERMISSION_IDS[0]), "a revoked default permission is restored");
  assert.ok(grants.includes("proteus.audit.read"), "an extra, non-default grant is never revoked by this function");
});

test("insertDefaultTenantRolesTx is tenant-isolated: running it for tenant A never creates or touches roles in tenant B", async () => {
  const ownerA = await freshUser();
  const ownerB = await freshUser();
  const tA = await freshTenant(ownerA.id);
  const tB = await freshTenant(ownerB.id);
  const beforeB = await rolesOf(tB.id);

  await ensureDefaultTenantRoles({ tenantId: tA.id });

  const afterB = await rolesOf(tB.id);
  assert.deepEqual(afterB, beforeB);
});
