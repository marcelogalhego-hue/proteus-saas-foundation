// Access / RBAC persistence — negative cross-tenant isolation + DB constraints
// + SystemDataAccess bootstrap/sync (ADR-006, ADR-011, ADR-012 §19).
// Integration: runs against the real dev Postgres.

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { mintTenantScope } from "../dist/tenant-scope.js";
import { createAccessRepository, LastOwnerRemovalError } from "../dist/access.js";
import {
  createSystemDataAccess,
  InvalidSystemOperationContextError,
} from "../dist/system.js";
import { newId } from "../dist/id.js";
import {
  getTestPrismaClient,
  createTestUser,
  deleteTestUser,
  deleteTestTenants,
  deleteTestPermissionDefinitions,
  deleteTestSystemAuditEventsByCorrelation,
  disconnectTestPrisma,
} from "../dist/test-support.js";

const SYS = { actor: { kind: "service", id: "access-iso-test" }, reason: "access isolation test", correlationId: "corr-acc-iso" };
const sys = createSystemDataAccess(SYS);
const prisma = getTestPrismaClient();

let ownerA, ownerB, memberA;
let tenantA, tenantB;
let ownerRoleA, ownerRoleB;
const PERMS = ["proteus.access.role.write", "iso.widget.read"];

before(async () => {
  ownerA = await createTestUser();
  ownerB = await createTestUser();
  memberA = await createTestUser();
  const n = Date.now();
  await deleteTestPermissionDefinitions(...PERMS);
  await sys.syncPermissionRegistry(
    PERMS.map((id) => ({ id, namespace: id.split(".")[0], description: id })),
  );
  tenantA = await sys.provisionTenantWithOwnerAccess({ slug: `acc-a-${n}`, name: "Acc A", ownerUserId: ownerA.id });
  tenantB = await sys.provisionTenantWithOwnerAccess({ slug: `acc-b-${n}`, name: "Acc B", ownerUserId: ownerB.id });
  ownerRoleA = await prisma.role.findFirst({ where: { tenantId: tenantA.id, key: "owner" } });
  ownerRoleB = await prisma.role.findFirst({ where: { tenantId: tenantB.id, key: "owner" } });
});

after(async () => {
  await deleteTestTenants(tenantA?.id, tenantB?.id);
  await deleteTestPermissionDefinitions(...PERMS);
  await deleteTestSystemAuditEventsByCorrelation(SYS.correlationId);
  for (const u of [ownerA, ownerB, memberA]) await deleteTestUser(u?.id);
  await disconnectTestPrisma();
});

function repo(tenantId) {
  return createAccessRepository(mintTenantScope({ tenantId }));
}

test("provisionTenantWithOwnerAccess is atomic: tenant + owner membership + OWNER role + assignment", async () => {
  const membership = await prisma.tenantMembership.findFirst({
    where: { tenantId: tenantA.id, userId: ownerA.id, status: "ACTIVE" },
  });
  assert.ok(membership, "owner ACTIVE membership exists");
  assert.ok(ownerRoleA, "OWNER role exists");
  assert.equal(ownerRoleA.isSystem, true);
  assert.equal(ownerRoleA.grantsAllInTenant, true);
  const assignment = await prisma.roleAssignment.findFirst({
    where: { tenantId: tenantA.id, roleId: ownerRoleA.id, userId: ownerA.id },
  });
  assert.ok(assignment, "owner RoleAssignment exists");
});

test("createAccessRepository rejects a forged (non-minted) TenantScope", () => {
  assert.throws(
    () => createAccessRepository({ tenantId: tenantA.id }),
    (e) => e.name === "ForgedTenantScopeError",
  );
});

test("tenant A repository never sees tenant B's roles or assignments", async () => {
  const rolesA = await repo(tenantA.id).listRoles();
  assert.ok(rolesA.every((r) => r.tenantId === tenantA.id));
  assert.equal(await repo(tenantA.id).findRoleById(ownerRoleB.id), null);
  const asgA = await repo(tenantA.id).listAssignmentsForUser(ownerB.id);
  assert.deepEqual(asgA, []); // ownerB has no assignment in tenant A
});

test("cross-tenant RoleAssignment is rejected by the composite FK", async () => {
  await assert.rejects(
    () =>
      prisma.roleAssignment.create({
        data: { id: newId(), tenantId: tenantA.id, roleId: ownerRoleB.id, userId: memberA.id },
      }),
    (e) => e.code === "P2003" || /foreign key/i.test(String(e.message)),
  );
});

test("cross-tenant RolePermission is rejected by the composite FK", async () => {
  await assert.rejects(
    () =>
      prisma.rolePermission.create({
        data: {
          id: newId(),
          tenantId: tenantA.id,
          roleId: ownerRoleB.id,
          permissionId: "iso.widget.read",
        },
      }),
    (e) => e.code === "P2003" || /foreign key/i.test(String(e.message)),
  );
});

test("createRole forces tenantId = A, isSystem/grantsAll = false, rejects reserved key", async () => {
  const r = await repo(tenantA.id).createRole({ key: `viewer_${Date.now()}`, name: "Viewer" });
  assert.equal(r.tenantId, tenantA.id);
  assert.equal(r.isSystem, false);
  assert.equal(r.grantsAllInTenant, false);
  await assert.rejects(() => repo(tenantA.id).createRole({ key: "owner", name: "x" }));
});

test("a role from tenant B cannot be assigned through tenant A's repository", async () => {
  // The repo looks up the role within its own tenant scope first — not found.
  await assert.rejects(() => repo(tenantA.id).assignRole(memberA.id, ownerRoleB.id));
});

test("unassigning the last OWNER assignment throws LastOwnerRemovalError", async () => {
  await assert.rejects(
    () => repo(tenantA.id).unassignRole(ownerA.id, ownerRoleA.id),
    LastOwnerRemovalError,
  );
});

test("concurrent repositories for A and B never see each other's roles", async () => {
  const runs = [];
  for (let i = 0; i < 20; i += 1) {
    runs.push(repo(tenantA.id).listRoles().then((rs) => rs.every((r) => r.tenantId === tenantA.id)));
    runs.push(repo(tenantB.id).listRoles().then((rs) => rs.every((r) => r.tenantId === tenantB.id)));
  }
  assert.ok((await Promise.all(runs)).every(Boolean));
});

test("SystemDataAccess construction requires a complete SystemOperationContext", () => {
  assert.throws(() => createSystemDataAccess(undefined), InvalidSystemOperationContextError);
  assert.throws(
    () => createSystemDataAccess({ actor: { kind: "service", id: "" }, reason: "r", correlationId: "c" }),
    InvalidSystemOperationContextError,
  );
});

test("syncPermissionRegistry is idempotent and deactivates removed entries (never deletes)", async () => {
  const ids = [`synctest.a.read.${Date.now()}`, `synctest.b.read.${Date.now()}`];
  try {
    const first = await sys.syncPermissionRegistry(
      ids.map((id) => ({ id, namespace: "synctest", description: id })),
    );
    assert.equal(first.added, 2);
    const second = await sys.syncPermissionRegistry(
      ids.map((id) => ({ id, namespace: "synctest", description: id })),
    );
    assert.equal(second.added, 0);
    assert.equal(second.unchanged, 2);
    // drop the 2nd from the registry -> deactivated, not deleted
    const third = await sys.syncPermissionRegistry([
      { id: ids[0], namespace: "synctest", description: ids[0] },
    ]);
    assert.equal(third.deactivated, 1);
    const row = await prisma.permissionDefinition.findUnique({ where: { id: ids[1] } });
    assert.ok(row, "deactivated row still exists");
    assert.equal(row.active, false);
    // re-registering reactivates
    const fourth = await sys.syncPermissionRegistry(
      ids.map((id) => ({ id, namespace: "synctest", description: id })),
    );
    assert.equal(fourth.reactivated, 1);
  } finally {
    await deleteTestPermissionDefinitions(...ids);
  }
});

test("random unknown roleId in tenant A repo just fails to find (no cross-tenant leak)", async () => {
  assert.equal(await repo(tenantA.id).findRoleById(randomUUID()), null);
});
