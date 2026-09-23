// Tenant Roles v1 (ADR-029) — real authorize()-level checks for the default
// ADMIN / MEMBER roles, plus the assignRole hardening that makes granting
// ADMIN proteus.access.assignment.write safe. Integration against real dev
// Postgres, following the conventions in authorize.test.mjs.

import test, { before, after } from "node:test";
import assert from "node:assert/strict";

import { createSystemDataAccess } from "@proteus/database/system";
import { mintTenantScope } from "@proteus/database/tenancy";
import { ADMIN_ROLE_KEY, MEMBER_ROLE_KEY, DEFAULT_ADMIN_PERMISSION_IDS, createAccessRepository } from "@proteus/database/access";
import {
  createTestUser,
  deleteTestUser,
  deleteTestTenants,
  deleteTestPermissionDefinitions,
  deleteTestSystemAuditEventsByCorrelation,
  disconnectTestPrisma,
} from "@proteus/database/test-support";

import { authorize } from "../dist/server/authorize.js";
import { assignRole } from "../dist/server/admin.js";
import {
  buildPermissionRegistry,
  setActivePermissionRegistry,
  resetActivePermissionRegistry,
  PROTEUS_ACCESS_PERMISSIONS,
  RoleNotAssignableError,
} from "../dist/index.js";

const SYS = { actor: { kind: "service", id: "tenant-roles-v1-test" }, reason: "tenant roles v1 test", correlationId: "corr-tenant-roles-v1" };
const sys = createSystemDataAccess(SYS);

const UNRELATED = "acct.widget.read";
const REGISTRY_IDS = [UNRELATED, ...PROTEUS_ACCESS_PERMISSIONS.map((d) => d.id)];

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
  setActivePermissionRegistry(
    buildPermissionRegistry([
      PROTEUS_ACCESS_PERMISSIONS,
      [
        { id: UNRELATED, namespace: "acct", description: "read widgets" },
        ...DEFAULT_ADMIN_PERMISSION_IDS.filter((id) => !PROTEUS_ACCESS_PERMISSIONS.some((d) => d.id === id)).map((id) => ({
          id,
          namespace: id.split(".")[0],
          description: id,
        })),
      ],
    ]),
  );
  await deleteTestPermissionDefinitions(...REGISTRY_IDS, ...DEFAULT_ADMIN_PERMISSION_IDS);
  await sys.syncPermissionRegistry([
    ...PROTEUS_ACCESS_PERMISSIONS.map((d) => ({ id: d.id, namespace: d.namespace, description: d.description })),
    { id: UNRELATED, namespace: "acct", description: "read widgets" },
    // DEFAULT_ADMIN_PERMISSION_IDS are already inside PROTEUS_ACCESS_PERMISSIONS
    // (proteus.access.assignment.write) except for the invite/directory ones,
    // which are owned by other packages' registries — register them too so
    // provisioning's tolerant-of-incomplete-catalog behavior doesn't skip them
    // in THIS test and mask what we're trying to verify.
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
  tenant = await sys.provisionTenantWithOwnerAccess({ slug: `tenant-roles-v1-${n}`, name: "Tenant Roles V1", ownerUserId: owner.id });

  const roles = await createAccessRepoRoles();
  ownerRoleId = roles.find((r) => r.key === "owner").id;
  adminRoleId = roles.find((r) => r.key === ADMIN_ROLE_KEY).id;
  memberRoleId = roles.find((r) => r.key === MEMBER_ROLE_KEY).id;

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

// The default roles' ids are read directly via the same allowlisted
// `@proteus/database/access` subpath this package itself uses.
async function createAccessRepoRoles() {
  return createAccessRepository(ctx(tenant, owner.id)).listRoles();
}

// ---------------------------------------------------------------------------
// ADMIN — exactly the default permission set, never role.write, never Product
// ---------------------------------------------------------------------------

test("ADMIN: ALLOWED for every default admin permission", async () => {
  for (const permission of DEFAULT_ADMIN_PERMISSION_IDS) {
    const d = await authorize({ actor: { userId: admin.id }, tenant: ctx(tenant, admin.id), permission });
    assert.equal(d.allowed, true, permission);
    assert.equal(d.reason, "ROLE_PERMISSION", permission);
    assert.deepEqual(d.matchedRoleKeys, [ADMIN_ROLE_KEY], permission);
  }
});

test("ADMIN: DENIED for proteus.access.role.write — never OWNER-only authority", async () => {
  const d = await authorize({ actor: { userId: admin.id }, tenant: ctx(tenant, admin.id), permission: "proteus.access.role.write" });
  assert.deepEqual(d, { allowed: false, reason: "PERMISSION_NOT_GRANTED" });
});

test("ADMIN: DENIED for an arbitrary/unrelated (Product) permission — never inherits all Product permissions", async () => {
  const d = await authorize({ actor: { userId: admin.id }, tenant: ctx(tenant, admin.id), permission: UNRELATED });
  assert.deepEqual(d, { allowed: false, reason: "PERMISSION_NOT_GRANTED" });
});

// ---------------------------------------------------------------------------
// MEMBER — no administrative permissions by default
// ---------------------------------------------------------------------------

test("MEMBER: DENIED for every default admin permission — PERMISSION_NOT_GRANTED, not NO_ROLE_ASSIGNMENT (member DOES hold a role)", async () => {
  for (const permission of DEFAULT_ADMIN_PERMISSION_IDS) {
    const d = await authorize({ actor: { userId: member.id }, tenant: ctx(tenant, member.id), permission });
    assert.deepEqual(d, { allowed: false, reason: "PERMISSION_NOT_GRANTED" }, permission);
  }
});

test("MEMBER: DENIED for proteus.access.role.write and an unrelated permission", async () => {
  for (const permission of ["proteus.access.role.write", UNRELATED]) {
    const d = await authorize({ actor: { userId: member.id }, tenant: ctx(tenant, member.id), permission });
    assert.deepEqual(d, { allowed: false, reason: "PERMISSION_NOT_GRANTED" }, permission);
  }
});

// ---------------------------------------------------------------------------
// assignRole hardening (ADR-029) — RoleNotAssignableError is UNCONDITIONAL
// ---------------------------------------------------------------------------

test("assignRole: refuses to assign OWNER to a non-owner, even though the CALLER is ADMIN with proteus.access.assignment.write", async () => {
  await assert.rejects(
    () => assignRole({ actor: { userId: admin.id }, tenant: ctx(tenant, admin.id), targetUserId: member.id, roleId: ownerRoleId }),
    (e) => e instanceof RoleNotAssignableError && e.roleId === ownerRoleId,
  );
});

test("assignRole: refuses to assign OWNER even when the CALLER is the OWNER themselves — the guard is unconditional, not a caller-authority check", async () => {
  const other = await createTestUser();
  try {
    await assert.rejects(
      () => assignRole({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id), targetUserId: other.id, roleId: ownerRoleId }),
      (e) => e instanceof RoleNotAssignableError && e.roleId === ownerRoleId,
    );
    // and no assignment was created as a side effect of the attempt
    const d = await authorize({ actor: { userId: other.id }, tenant: ctx(tenant, other.id), permission: DEFAULT_ADMIN_PERMISSION_IDS[0] });
    assert.deepEqual(d, { allowed: false, reason: "NO_ROLE_ASSIGNMENT" });
  } finally {
    await deleteTestUser(other.id);
  }
});

test("assignRole: ADMIN and MEMBER remain assignable through the normal path (regression guard against the OWNER fix over-reaching)", async () => {
  const target = await createTestUser();
  try {
    await assignRole({ actor: { userId: owner.id }, tenant: ctx(tenant, owner.id), targetUserId: target.id, roleId: memberRoleId });
    const d = await authorize({ actor: { userId: target.id }, tenant: ctx(tenant, target.id), permission: DEFAULT_ADMIN_PERMISSION_IDS[0] });
    assert.deepEqual(d, { allowed: false, reason: "PERMISSION_NOT_GRANTED" }, "assigned MEMBER, correctly has no admin permission");
  } finally {
    await deleteTestUser(target.id);
  }
});
