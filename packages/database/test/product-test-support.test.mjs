// Product Cross-Tenant Test Support v1 (ADR-021) — the narrow, product-facing
// test-support seam. Integration: real dev Postgres.
//
// The seam is strictly test-only (NODE_ENV must be exactly "test" — not
// merely "not production"), so this file forces that env for its own
// functional tests and restores the original value on exit; the dedicated
// guard tests below explicitly cover the rejected environments instead.

import test, { after } from "node:test";
import assert from "node:assert/strict";

import {
  createProductTestTenant,
  cleanupProductTestTenant,
} from "../dist/product-test-support.js";
import { withProductTenantDb } from "../dist/product.js";
import { isTenantScope } from "../dist/tenant-scope.js";
import { getBasePrismaClient } from "../dist/client.js";

const ORIGINAL_NODE_ENV = process.env.NODE_ENV;
process.env.NODE_ENV = "test";

const prisma = getBasePrismaClient();
const createdFixtures = [];

after(async () => {
  // best-effort: tests are expected to clean up their own fixtures via
  // cleanupProductTestTenant; this only mops up if an assertion threw first.
  for (const f of createdFixtures) {
    await prisma.tenant.deleteMany({ where: { id: f.tenantId } });
    await prisma.user.deleteMany({ where: { id: f.userId } });
  }
  await prisma.$disconnect();
  process.env.NODE_ENV = ORIGINAL_NODE_ENV;
});

async function fixture() {
  const f = await createProductTestTenant();
  createdFixtures.push(f);
  return f;
}

test("createProductTestTenant: creates a disposable User + Tenant + ACTIVE membership, and a usable TenantScope", async () => {
  const f = await fixture();
  assert.equal(typeof f.tenantId, "string");
  assert.equal(typeof f.tenantSlug, "string");
  assert.equal(typeof f.userId, "string");
  assert.equal(isTenantScope(f.scope), true);
  assert.equal(f.scope.tenantId, f.tenantId);

  const membership = await prisma.tenantMembership.findFirst({
    where: { tenantId: f.tenantId, userId: f.userId },
  });
  assert.ok(membership, "expected an ACTIVE membership row");
  assert.equal(membership.status, "ACTIVE");

  const user = await prisma.user.findUnique({ where: { id: f.userId } });
  assert.ok(user, "expected the disposable User row to exist");

  const tenant = await prisma.tenant.findUnique({ where: { id: f.tenantId } });
  assert.ok(tenant, "expected the disposable Tenant row to exist");
  assert.equal(tenant.status, "ACTIVE");
  assert.equal(f.tenantSlug, tenant.slug, "tenantSlug must match the real Tenant row");
});

test("createProductTestTenant: two calls return two fully independent fixtures", async () => {
  const a = await fixture();
  const b = await fixture();
  assert.notEqual(a.tenantId, b.tenantId);
  assert.notEqual(a.tenantSlug, b.tenantSlug);
  assert.notEqual(a.userId, b.userId);
});

test("the returned TenantScope is directly usable with @proteus/database/product's withProductTenantDb", async () => {
  const f = await fixture();
  const seenTenantId = await withProductTenantDb(f.scope, async ({ tenantId }) => tenantId);
  assert.equal(seenTenantId, f.tenantId);
});

test("cleanupProductTestTenant: removes the Tenant (cascading its membership) and the User", async () => {
  const f = await createProductTestTenant();
  await cleanupProductTestTenant(f);

  const tenant = await prisma.tenant.findUnique({ where: { id: f.tenantId } });
  assert.equal(tenant, null);
  const membership = await prisma.tenantMembership.findFirst({ where: { tenantId: f.tenantId } });
  assert.equal(membership, null);
  const user = await prisma.user.findUnique({ where: { id: f.userId } });
  assert.equal(user, null);
});

test("mandatory 2FA / RBAC are untouched — no Role/RoleAssignment/PlatformAdmin side effects", async () => {
  const f = await fixture();
  const assignments = await prisma.roleAssignment.count({ where: { tenantId: f.tenantId } });
  assert.equal(assignments, 0);
  const roles = await prisma.role.count({ where: { tenantId: f.tenantId } });
  assert.equal(roles, 0);
});

test("createProductTestTenant: refuses to run unless NODE_ENV=test — rejects production, development, and undefined", async () => {
  const prev = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "production";
    await assert.rejects(() => createProductTestTenant(), /NODE_ENV/);

    process.env.NODE_ENV = "development";
    await assert.rejects(() => createProductTestTenant(), /NODE_ENV/);

    delete process.env.NODE_ENV;
    await assert.rejects(() => createProductTestTenant(), /NODE_ENV/);
  } finally {
    process.env.NODE_ENV = prev;
  }
});

test("cleanupProductTestTenant: refuses to run unless NODE_ENV=test — rejects production, development, and undefined", async () => {
  const f = await fixture();
  const prev = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "production";
    await assert.rejects(() => cleanupProductTestTenant(f), /NODE_ENV/);

    process.env.NODE_ENV = "development";
    await assert.rejects(() => cleanupProductTestTenant(f), /NODE_ENV/);

    delete process.env.NODE_ENV;
    await assert.rejects(() => cleanupProductTestTenant(f), /NODE_ENV/);
  } finally {
    process.env.NODE_ENV = prev;
  }
});

test("the module's surface stays closed — exactly the documented exports, nothing more", async () => {
  const mod = await import("../dist/product-test-support.js");
  assert.deepEqual(
    Object.keys(mod).sort(),
    ["cleanupProductTestTenant", "createProductTestTenant"].sort(),
  );
});
