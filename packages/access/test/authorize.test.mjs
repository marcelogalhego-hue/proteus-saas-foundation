// Access decision + admin enforcement — integration against the real dev
// Postgres (ADR-005, ADR-012 §19). node:test conventions.

import test, { before, after } from "node:test";
import assert from "node:assert/strict";

import { mintTenantScope } from "@proteus/database/tenancy";
import { createSystemDataAccess } from "@proteus/database/system";
import {
  createTestUser,
  createTestRole,
  deleteTestUser,
  deleteTestTenants,
  deleteTestPermissionDefinitions,
  deleteTestSystemAuditEventsByCorrelation,
  disconnectTestPrisma,
} from "@proteus/database/test-support";

import { authorize } from "../dist/server/authorize.js";
import { requirePermission } from "../dist/server/require-permission.js";
import { createRole, grantPermissionToRole, assignRole, listAssignableRoles } from "../dist/server/admin.js";
import {
  buildPermissionRegistry,
  setActivePermissionRegistry,
  resetActivePermissionRegistry,
  PROTEUS_ACCESS_PERMISSIONS,
  AccessError,
  AccessDeniedError,
} from "../dist/index.js";

const SYS = { actor: { kind: "service", id: "authz-test" }, reason: "authz test", correlationId: "corr-authz" };
const sys = createSystemDataAccess(SYS);

const WIDGET_READ = "acct.widget.read";
const WIDGET_WRITE = "acct.widget.write";
const REGISTRY_IDS = [WIDGET_READ, WIDGET_WRITE, ...PROTEUS_ACCESS_PERMISSIONS.map((d) => d.id)];

let owner, pilot, stranger;
let tenantA, tenantB;
let pilotRoleId;

function ctx(tenant, userId) {
  return mintTenantScope({
    tenantId: tenant.id,
    tenantSlug: tenant.slug,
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
        { id: WIDGET_READ, namespace: "acct", description: "read widgets" },
        { id: WIDGET_WRITE, namespace: "acct", description: "write widgets" },
      ],
    ]),
  );
  await deleteTestPermissionDefinitions(...REGISTRY_IDS);
  await sys.syncPermissionRegistry([
    ...PROTEUS_ACCESS_PERMISSIONS.map((d) => ({ id: d.id, namespace: d.namespace, description: d.description })),
    { id: WIDGET_READ, namespace: "acct", description: "read widgets" },
    { id: WIDGET_WRITE, namespace: "acct", description: "write widgets" },
  ]);

  owner = await createTestUser();
  pilot = await createTestUser();
  stranger = await createTestUser();
  const n = Date.now();
  tenantA = await sys.provisionTenantWithOwnerAccess({ slug: `authz-a-${n}`, name: "Authz A", ownerUserId: owner.id });
  // A DIFFERENT owner than tenantA's — `owner` is SINGLE_TENANT by default
  // (User Access Lifecycle v1) and already has an ACTIVE membership in
  // tenantA, so a second `provisionTenantWithOwnerAccess` for `owner` would
  // now be rejected. `tenantB` only needs to exist as a cross-tenant
  // isolation target for `pilot` below; `stranger` never acts inside it.
  tenantB = await sys.provisionTenantWithOwnerAccess({ slug: `authz-b-${n}`, name: "Authz B", ownerUserId: stranger.id });

  // owner (via OWNER role) creates a `pilot` role, grants it widget.read, assigns pilot
  const pilotRole = await createRole({
    actor: { userId: owner.id },
    tenant: ctx(tenantA, owner.id),
    key: "pilot",
    name: "Pilot",
  });
  pilotRoleId = pilotRole.id;
  await grantPermissionToRole({
    actor: { userId: owner.id },
    tenant: ctx(tenantA, owner.id),
    roleId: pilotRoleId,
    permission: WIDGET_READ,
  });
  await assignRole({
    actor: { userId: owner.id },
    tenant: ctx(tenantA, owner.id),
    targetUserId: pilot.id,
    roleId: pilotRoleId,
  });
});

after(async () => {
  await deleteTestTenants(tenantA?.id, tenantB?.id);
  await deleteTestPermissionDefinitions(...REGISTRY_IDS);
  await deleteTestSystemAuditEventsByCorrelation(SYS.correlationId);
  for (const u of [owner, pilot, stranger]) await deleteTestUser(u?.id);
  resetActivePermissionRegistry();
  await disconnectTestPrisma();
});

// ---- decisions ------------------------------------------------------------

test("DEFAULT DENY: a user with no role assignment -> NO_ROLE_ASSIGNMENT", async () => {
  const d = await authorize({ actor: { userId: stranger.id }, tenant: ctx(tenantA, stranger.id), permission: WIDGET_READ });
  assert.deepEqual(d, { allowed: false, reason: "NO_ROLE_ASSIGNMENT" });
});

test("valid role permission -> ALLOW / ROLE_PERMISSION with matched role key", async () => {
  const d = await authorize({ actor: { userId: pilot.id }, tenant: ctx(tenantA, pilot.id), permission: WIDGET_READ });
  assert.equal(d.allowed, true);
  assert.equal(d.reason, "ROLE_PERMISSION");
  assert.deepEqual(d.matchedRoleKeys, ["pilot"]);
});

test("missing permission (role exists, permission not granted) -> PERMISSION_NOT_GRANTED", async () => {
  const d = await authorize({ actor: { userId: pilot.id }, tenant: ctx(tenantA, pilot.id), permission: WIDGET_WRITE });
  assert.deepEqual(d, { allowed: false, reason: "PERMISSION_NOT_GRANTED" });
});

test("OWNER: explicit ALLOW / OWNER_ROLE for any registered permission", async () => {
  for (const p of [WIDGET_READ, WIDGET_WRITE, "proteus.access.role.write"]) {
    const d = await authorize({ actor: { userId: owner.id }, tenant: ctx(tenantA, owner.id), permission: p });
    assert.equal(d.allowed, true, p);
    assert.equal(d.reason, "OWNER_ROLE", p);
    assert.deepEqual(d.matchedRoleKeys, ["owner"], p);
  }
});

test("multiple roles -> permissions are the UNION", async () => {
  // give pilot a second role that grants widget.write
  const r2 = await createRole({ actor: { userId: owner.id }, tenant: ctx(tenantA, owner.id), key: "writer", name: "Writer" });
  await grantPermissionToRole({ actor: { userId: owner.id }, tenant: ctx(tenantA, owner.id), roleId: r2.id, permission: WIDGET_WRITE });
  await assignRole({ actor: { userId: owner.id }, tenant: ctx(tenantA, owner.id), targetUserId: pilot.id, roleId: r2.id });
  const read = await authorize({ actor: { userId: pilot.id }, tenant: ctx(tenantA, pilot.id), permission: WIDGET_READ });
  const write = await authorize({ actor: { userId: pilot.id }, tenant: ctx(tenantA, pilot.id), permission: WIDGET_WRITE });
  assert.equal(read.allowed, true);
  assert.equal(write.allowed, true);
});

test("tenant A cannot use a tenant B assignment: pilot has no role in tenant B", async () => {
  const d = await authorize({ actor: { userId: pilot.id }, tenant: ctx(tenantB, pilot.id), permission: WIDGET_READ });
  assert.deepEqual(d, { allowed: false, reason: "NO_ROLE_ASSIGNMENT" });
});

test("forged TenantContext (plain object) -> authorize rejects", async () => {
  const forged = {
    tenantId: tenantA.id,
    tenantSlug: tenantA.slug,
    tenantStatus: "ACTIVE",
    actor: { userId: pilot.id },
    membership: { status: "ACTIVE", joinedAt: new Date() },
    resolvedAt: new Date(),
  };
  await assert.rejects(
    () => authorize({ actor: { userId: pilot.id }, tenant: forged, permission: WIDGET_READ }),
    (e) => e.name === "ForgedTenantScopeError",
  );
});

test("actor / TenantContext user mismatch -> AccessError", async () => {
  await assert.rejects(
    () => authorize({ actor: { userId: stranger.id }, tenant: ctx(tenantA, pilot.id), permission: WIDGET_READ }),
    (e) => e instanceof AccessError && e.code === "ACTOR_CONTEXT_MISMATCH",
  );
});

test("unregistered permission: throws AccessError in non-production (fail closed)", async () => {
  await assert.rejects(
    () => authorize({ actor: { userId: owner.id }, tenant: ctx(tenantA, owner.id), permission: "acct.widget.destroy" }),
    (e) => e instanceof AccessError && e.code === "UNREGISTERED_PERMISSION",
  );
});

test("unregistered permission: DENY (never ALLOW) + audit in production", async () => {
  const prev = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    const d = await authorize({ actor: { userId: owner.id }, tenant: ctx(tenantA, owner.id), permission: "acct.widget.destroy" });
    assert.deepEqual(d, { allowed: false, reason: "UNREGISTERED_PERMISSION" });
  } finally {
    if (prev === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prev;
  }
});

test("malformed permission -> AccessError", async () => {
  await assert.rejects(
    () => authorize({ actor: { userId: owner.id }, tenant: ctx(tenantA, owner.id), permission: "widget.read" }),
    (e) => e instanceof AccessError && e.code === "MALFORMED_PERMISSION",
  );
});

test("concurrency: interleaved decisions in different tenants never leak", async () => {
  const runs = [];
  for (let i = 0; i < 20; i += 1) {
    runs.push(authorize({ actor: { userId: pilot.id }, tenant: ctx(tenantA, pilot.id), permission: WIDGET_READ }));
    runs.push(authorize({ actor: { userId: pilot.id }, tenant: ctx(tenantB, pilot.id), permission: WIDGET_READ }));
  }
  const results = await Promise.all(runs);
  results.forEach((d, i) => {
    if (i % 2 === 0) assert.equal(d.allowed, true, "tenant A: pilot allowed");
    else assert.deepEqual(d, { allowed: false, reason: "NO_ROLE_ASSIGNMENT" }, "tenant B: no assignment");
  });
});

// ---- admin enforcement --------------------------------------------------

test("admin ops are permission-gated: a non-privileged member cannot createRole / assignRole", async () => {
  await assert.rejects(
    () => createRole({ actor: { userId: pilot.id }, tenant: ctx(tenantA, pilot.id), key: "sneaky", name: "Sneaky" }),
    (e) => e instanceof AccessDeniedError && e.reason === "PERMISSION_NOT_GRANTED",
  );
  await assert.rejects(
    () =>
      assignRole({
        actor: { userId: pilot.id },
        tenant: ctx(tenantA, pilot.id),
        targetUserId: stranger.id,
        roleId: pilotRoleId,
      }),
    (e) => e instanceof AccessDeniedError,
  );
});

test("requirePermission throws AccessDeniedError with the stable reason", async () => {
  await assert.rejects(
    () => requirePermission({ actor: { userId: stranger.id }, tenant: ctx(tenantA, stranger.id), permission: WIDGET_READ }),
    (e) => e instanceof AccessDeniedError && e.reason === "NO_ROLE_ASSIGNMENT" && e.permission === WIDGET_READ,
  );
});

test("granting an unregistered permission to a role is refused", async () => {
  await assert.rejects(
    () =>
      grantPermissionToRole({
        actor: { userId: owner.id },
        tenant: ctx(tenantA, owner.id),
        roleId: pilotRoleId,
        permission: "acct.widget.destroy",
      }),
    (e) => e instanceof AccessError && e.code === "UNREGISTERED_PERMISSION",
  );
});

// ---- logging posture (ADR-012 §6) -------------------------------------

test("DENY is logged; ALLOW is NOT logged", async () => {
  const lines = [];
  const orig = console.log;
  console.log = (...a) => lines.push(a.join(" "));
  try {
    await authorize({ actor: { userId: pilot.id }, tenant: ctx(tenantA, pilot.id), permission: WIDGET_READ }); // ALLOW
    await authorize({ actor: { userId: stranger.id }, tenant: ctx(tenantA, stranger.id), permission: WIDGET_READ }); // DENY
  } finally {
    console.log = orig;
  }
  const audits = lines
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter((e) => e && e.proteusAudit === true);
  assert.equal(audits.filter((e) => e.type === "access.decision.denied").length, 1);
  assert.ok(!audits.some((e) => String(e.type).startsWith("access.decision.allow")));
});

// ---------------------------------------------------------------------------
// listAssignableRoles — the roles a normal invitation may grant (ADR-028)
// ---------------------------------------------------------------------------

test("listAssignableRoles: offers only roles Invites would accept — never OWNER, system, or grants-all — and only THIS tenant's", async () => {
  await createTestRole({ tenantId: tenantA.id, key: "sysrole", isSystem: true });
  await createTestRole({ tenantId: tenantA.id, key: "godrole", grantsAllInTenant: true });
  await createTestRole({ tenantId: tenantB.id, key: "b-only" });

  const roles = await listAssignableRoles({
    actor: { userId: owner.id },
    tenant: ctx(tenantA, owner.id),
  });
  const keys = roles.map((r) => r.key);
  assert.ok(keys.includes("pilot"), "a plain custom role is offered");
  for (const excluded of ["owner", "sysrole", "godrole", "b-only"]) {
    assert.ok(!keys.includes(excluded), `${excluded} must not be offered`);
  }
  // minimal, safe projection only
  for (const r of roles) assert.deepEqual(Object.keys(r).sort(), ["id", "key", "name"]);
});

test("listAssignableRoles: tenant-isolated — tenant B's owner sees tenant B's roles only, never tenant A's", async () => {
  const roles = await listAssignableRoles({
    actor: { userId: stranger.id },
    tenant: ctx(tenantB, stranger.id),
  });
  const keys = roles.map((r) => r.key);
  assert.ok(keys.includes("b-only"));
  assert.ok(!keys.includes("pilot"), "another tenant's role must never appear");
});

test("listAssignableRoles: fails closed without proteus.access.assignment.write (a member whose role lacks it, and a user with no role)", async () => {
  // `pilot` holds a role, but not the assignment permission
  await assert.rejects(
    () => listAssignableRoles({ actor: { userId: pilot.id }, tenant: ctx(tenantA, pilot.id) }),
    (e) => e instanceof AccessDeniedError && e.permission === "proteus.access.assignment.write",
  );
  await assert.rejects(
    () => listAssignableRoles({ actor: { userId: stranger.id }, tenant: ctx(tenantA, stranger.id) }),
    AccessDeniedError,
  );
});

test("listAssignableRoles: a non-owner granted proteus.access.assignment.write may list (no OWNER shortcut required)", async () => {
  const assigner = await createTestUser();
  try {
    const role = await createRole({
      actor: { userId: owner.id },
      tenant: ctx(tenantA, owner.id),
      key: "assigner",
      name: "Assigner",
    });
    await grantPermissionToRole({
      actor: { userId: owner.id },
      tenant: ctx(tenantA, owner.id),
      roleId: role.id,
      permission: "proteus.access.assignment.write",
    });
    await assignRole({
      actor: { userId: owner.id },
      tenant: ctx(tenantA, owner.id),
      targetUserId: assigner.id,
      roleId: role.id,
    });
    const roles = await listAssignableRoles({
      actor: { userId: assigner.id },
      tenant: ctx(tenantA, assigner.id),
    });
    assert.ok(roles.some((r) => r.key === "pilot"));
  } finally {
    await deleteTestUser(assigner.id);
  }
});
