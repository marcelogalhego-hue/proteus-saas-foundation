// Product Test Actor Context v1 (ADR-022, extending ADR-021) — the
// audit-owned test-only adapter, `@proteus/audit/product-test-support`, that
// converts an ADR-021 `ProductTestTenant` fixture into a genuine
// `@proteus/tenancy` `TenantContext`, and proves it actually works
// end-to-end with `@proteus/audit/server`'s `withAuditTransaction`.
//
// This is FOUNDATION verifying its own new test-support seam, not an example
// of where a real product test lives — that is `product/**` (ADR-020).
// `packages/audit` is the only Foundation package that can exercise this
// integration at all: `packages/database` cannot import `@proteus/audit` or
// `@proteus/tenancy`'s `TenantContext` type (the dependency direction is
// `audit -> {database, tenancy}`, acyclic, ADR-001), so this end-to-end proof
// can only run from here (or from actual product code).
//
// Integration: real dev Postgres. The seam is strictly test-only
// (NODE_ENV must be exactly "test"), so this file forces that env.

import test, { after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import {
  createProductTestTenant,
  cleanupProductTestTenant,
} from "@proteus/database/product-test-support";
import { getTestPrismaClient, listAuditEventsForTenant } from "@proteus/database/test-support";
import { isTenantScope } from "@proteus/database/tenancy";

import {
  createProductTestAuditContext,
  InconsistentProductTestFixtureError,
} from "../dist/product-test-support.js";
import { withAuditTransaction } from "../dist/server/transaction.js";

const ORIGINAL_NODE_ENV = process.env.NODE_ENV;
process.env.NODE_ENV = "test";

const prisma = getTestPrismaClient();
const createdFixtures = [];

after(async () => {
  for (const f of createdFixtures) {
    await prisma.tenant.deleteMany({ where: { id: f.tenantId } });
    await prisma.user.deleteMany({ where: { id: f.userId } });
  }
  process.env.NODE_ENV = ORIGINAL_NODE_ENV;
});

async function fixture() {
  const f = await createProductTestTenant();
  createdFixtures.push(f);
  return f;
}

test("createProductTestAuditContext: returns a genuine TenantScope-branded context whose actor is the fixture's own disposable User", async () => {
  const f = await fixture();
  const ctx = createProductTestAuditContext(f);
  assert.equal(isTenantScope(ctx), true);
  assert.equal(ctx.tenantId, f.tenantId);
  assert.equal(ctx.tenantSlug, f.tenantSlug);
  assert.equal(ctx.tenantStatus, "ACTIVE");
  assert.equal(ctx.actor.userId, f.userId);
  assert.equal(ctx.accessBasis, "TENANT_MEMBERSHIP");
  assert.equal(ctx.membership.status, "ACTIVE");
  assert.ok(ctx.membership.joinedAt instanceof Date);
  assert.ok(ctx.resolvedAt instanceof Date);
});

test("createProductTestAuditContext: two fixtures produce two fully independent contexts", async () => {
  const a = await fixture();
  const b = await fixture();
  const ctxA = createProductTestAuditContext(a);
  const ctxB = createProductTestAuditContext(b);
  assert.notEqual(ctxA.tenantId, ctxB.tenantId);
  assert.notEqual(ctxA.actor.userId, ctxB.actor.userId);
});

test("createProductTestAuditContext: rejects a forged fixture whose scope is not a genuine branded TenantScope", async () => {
  const f = await fixture();
  const forged = { ...f, scope: { tenantId: f.tenantId } }; // plain object, no brand
  assert.throws(() => createProductTestAuditContext(forged));
});

test("createProductTestAuditContext: rejects an inconsistent fixture whose plain tenantId does not match scope.tenantId", async () => {
  const a = await fixture();
  const b = await fixture();
  const inconsistent = { ...a, tenantId: b.tenantId }; // plain tenantId now disagrees with a.scope.tenantId
  assert.throws(
    () => createProductTestAuditContext(inconsistent),
    InconsistentProductTestFixtureError,
  );
});

test("createProductTestAuditContext: refuses to run unless NODE_ENV=test — rejects production, development, and undefined", async () => {
  const f = await fixture();
  const prev = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "production";
    assert.throws(() => createProductTestAuditContext(f), /NODE_ENV/);

    process.env.NODE_ENV = "development";
    assert.throws(() => createProductTestAuditContext(f), /NODE_ENV/);

    delete process.env.NODE_ENV;
    assert.throws(() => createProductTestAuditContext(f), /NODE_ENV/);
  } finally {
    process.env.NODE_ENV = prev;
  }
});

test("the module's surface stays closed — exactly the documented exports, nothing more", async () => {
  const mod = await import("../dist/product-test-support.js");
  assert.deepEqual(
    Object.keys(mod).sort(),
    ["InconsistentProductTestFixtureError", "createProductTestAuditContext"].sort(),
  );
});

test("end-to-end: createProductTestAuditContext works with withAuditTransaction — commits business + audit atomically, actor is the fixture's own disposable User", async () => {
  const f = await fixture();
  const ctx = createProductTestAuditContext(f);
  const roleId = randomUUID();

  await withAuditTransaction(ctx, async (tx, audit) => {
    await tx.role.create({
      data: { id: roleId, tenantId: f.tenantId, key: `product-audit-ctx-${Date.now()}`, name: "Product Audit Context Test" },
    });
    await audit.record({
      event: "proteus.test.product_audit_context.ok",
      outcome: "SUCCESS",
      resourceType: "role",
      resourceId: roleId,
    });
  });

  const events = await listAuditEventsForTenant(f.tenantId);
  const recorded = events.find((e) => e.resourceId === roleId);
  assert.ok(recorded, "expected the audit event to be recorded");
  assert.equal(recorded.actorId, f.userId, "actor must be the fixture's own disposable User, not a fabricated one");
  assert.equal(recorded.actorType, "USER");

  const role = await prisma.role.findUnique({ where: { id: roleId } });
  assert.ok(role, "expected the business mutation to have committed");

  await cleanupProductTestTenant(f);
});

test("end-to-end: a thrown callback rolls back BOTH the business mutation and the audit record", async () => {
  const f = await fixture();
  const ctx = createProductTestAuditContext(f);
  const roleId = randomUUID();

  await assert.rejects(
    withAuditTransaction(ctx, async (tx, audit) => {
      await tx.role.create({
        data: { id: roleId, tenantId: f.tenantId, key: `product-audit-ctx-bad-${Date.now()}`, name: "Rollback" },
      });
      await audit.record({ event: "proteus.test.product_audit_context.bad", outcome: "SUCCESS", resourceId: roleId });
      throw new Error("kaboom");
    }),
    /kaboom/,
  );

  const role = await prisma.role.findUnique({ where: { id: roleId } });
  assert.equal(role, null, "the business mutation must be rolled back");
  const events = await listAuditEventsForTenant(f.tenantId);
  assert.ok(!events.some((e) => e.resourceId === roleId), "the audit row must be rolled back too");
});
