// ADR-018 Product Persistence Foundation v1 — Stage 7.
//
// Proves the CONTRACT BEHAVIOUR (not the shape) of the consuming-product
// persistence seam `@proteus/database/product`:
//
//   TENANCY
//     1. a product unit of work sees only its own tenant's rows;
//     2. a second tenant's unit of work can never reach the first tenant's
//        rows — even asking for "everything" (the scoped client reinforces
//        `tenantId` on every tenant-owned model op);
//     3. work attempted outside a valid `TenantContext` fails closed;
//     4. a forged / hand-built context is rejected up front;
//     5. the seam yields NO supported path to an unscoped client — the
//        handle it hands out fails closed the instant it is used outside its
//        callback.
//
//   AUDIT ATOMICITY (ADR-013 §9, unchanged by ADR-018)
//     6. a product mutation + its Foundation `AuditEvent` written inside one
//        `withAuditTransaction` both persist on success;
//     7. a forced failure after both writes rolls BOTH back.
//
// The seam owns no tenant-owned domain model (a consuming product authors its
// own under `prisma/schema/product/**`). These tests therefore stand one in:
//   * `auditEvent` — a real Foundation tenant-owned model — for the delegate
//     reinforcement proof (2)/(3)/(5);
//   * `_test_tenant_scoped_record_runtime_safety` — this file's own raw-SQL
//     fixture table from `test/fixtures/scoped-fixture.mjs` — for the product
//     mutation inside the audit transaction (6)/(7). It is never in schema or
//     any migration, and no other test file creates or drops it.
//
// Integration: runs against the real dev Postgres.

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { mintTenantScope, ForgedTenantScopeError } from "../dist/tenant-scope.js";
import {
  withProductTenantDb,
  TenantScopeRequiredError,
  ForgedTenantScopeError as ProductForgedError,
} from "../dist/product.js";
import { withAuditTransaction } from "../dist/audit-store.js";
import { getBasePrismaClient } from "../dist/client.js";
import { createSystemDataAccess } from "../dist/system.js";
import {
  createTestUser,
  deleteTestUser,
  deleteTestTenants,
  listAuditEventsForTenant,
  disconnectTestPrisma,
} from "../dist/test-support.js";
import {
  createFixtureTable,
  dropFixtureTable,
  getFixtureRowById,
} from "./fixtures/scoped-fixture.mjs";

const CORR = `corr-prod-rt-${Date.now()}`;
const SYS = {
  actor: { kind: "service", id: "product-rt-test" },
  reason: "product runtime safety test",
  correlationId: CORR,
};
const sys = createSystemDataAccess(SYS);
const base = getBasePrismaClient();
const FIXTURE = "_test_tenant_scoped_record_runtime_safety";

let userA, userB;
let tenantA, tenantB;

/** A genuine, resolver-minted context (what `@proteus/tenancy` hands a product). */
function ctx(tenantId) {
  return mintTenantScope({ tenantId });
}

/** Seed one Foundation tenant-owned row (AuditEvent) for `tenantId`. */
async function seedAuditRow(tenantId, event) {
  return base.auditEvent.create({
    data: {
      id: randomUUID(),
      tenantId,
      event,
      outcome: "SUCCESS",
      actorType: "SERVICE",
      actorId: "product-rt-test",
      correlationId: CORR,
      occurredAt: new Date(),
    },
    select: { id: true },
  });
}

before(async () => {
  await createFixtureTable(FIXTURE);
  userA = await createTestUser();
  userB = await createTestUser();
  const n = Date.now();
  tenantA = await sys.provisionTenant({ slug: `prt-a-${n}`, name: "PRT A", ownerUserId: userA.id });
  tenantB = await sys.provisionTenant({ slug: `prt-b-${n}`, name: "PRT B", ownerUserId: userB.id });
  await seedAuditRow(tenantA.id, "proteus.test.prt.a.seed");
  await seedAuditRow(tenantB.id, "proteus.test.prt.b.seed");
});

after(async () => {
  await dropFixtureTable(FIXTURE);
  await deleteTestTenants(tenantA?.id, tenantB?.id); // cascades audit_event + fixture rows
  await deleteTestUser(userA?.id);
  await deleteTestUser(userB?.id);
  await disconnectTestPrisma();
});

// --------------------------------------------------------------------------
// TENANCY
// --------------------------------------------------------------------------

test("withProductTenantDb hands the callback the validated tenant id and a Promise", async () => {
  const seen = await withProductTenantDb(ctx(tenantA.id), async (db) => {
    assert.equal(db.tenantId, tenantA.id);
    assert.equal(typeof db.prisma.$queryRawUnsafe, "function");
    return db.tenantId;
  });
  assert.equal(seen, tenantA.id);
});

test("(1) a product unit of work reads only its OWN tenant's rows", async () => {
  const aRows = await withProductTenantDb(ctx(tenantA.id), (db) =>
    db.prisma.auditEvent.findMany({ where: {} }),
  );
  assert.ok(aRows.length >= 1, "tenant A has at least its seed row");
  assert.ok(aRows.every((r) => r.tenantId === tenantA.id), "every row belongs to tenant A");
  assert.ok(aRows.some((r) => r.event === "proteus.test.prt.a.seed"));
});

test("(2) a SECOND tenant can never reach the first tenant's rows, even asking for everything", async () => {
  const bView = await withProductTenantDb(ctx(tenantB.id), (db) =>
    db.prisma.auditEvent.findMany({ where: {} }), // no filter — the scoped client must still confine it
  );
  assert.ok(bView.every((r) => r.tenantId === tenantB.id), "scoped client confined tenant B to its own rows");
  assert.ok(!bView.some((r) => r.event === "proteus.test.prt.a.seed"), "tenant A's row is invisible to tenant B");

  // And a targeted lookup of A's row id from within B's unit of work finds nothing.
  const aRow = await seedAuditRow(tenantA.id, "proteus.test.prt.a.targeted");
  const hit = await withProductTenantDb(ctx(tenantB.id), (db) =>
    db.prisma.auditEvent.findUnique({ where: { id: aRow.id } }),
  );
  assert.equal(hit, null, "tenant B cannot fetch tenant A's row by id");
});

test("(3) work attempted OUTSIDE a valid TenantContext fails closed (no ambient scope leaks out)", async () => {
  let escaped;
  await withProductTenantDb(ctx(tenantA.id), async (db) => {
    escaped = db.prisma; // capture the handle, then use it after the scope closes
  });
  await assert.rejects(
    () => escaped.auditEvent.findMany({ where: {} }),
    (e) => e instanceof TenantScopeRequiredError || e.name === "TenantScopeRequiredError",
    "a tenant-owned op on the captured handle must fail closed once the callback has returned",
  );
});

test("(4) a forged / hand-built context is rejected up front (rejected Promise, never unrestricted access)", async () => {
  await assert.rejects(
    () => withProductTenantDb({ tenantId: tenantA.id }, async () => "should never run"),
    (e) => e instanceof ProductForgedError || e instanceof ForgedTenantScopeError,
  );
  await assert.rejects(
    () => withProductTenantDb(null, async () => "should never run"),
    (e) => e instanceof ProductForgedError || e instanceof ForgedTenantScopeError,
  );
});

test("(5) the seam exposes NO supported path to an unscoped client", async () => {
  const handle = await withProductTenantDb(ctx(tenantA.id), async (db) => db.prisma);
  assert.notEqual(handle, getBasePrismaClient(), "the handed-out client is not the base client");
  // Its only escape hatch — raw SQL — is exactly what a product must self-scope;
  // the tenant-owned model delegates fail closed outside the callback (proven in (3)).
  await assert.rejects(
    () => handle.auditEvent.count(),
    (e) => e instanceof TenantScopeRequiredError || e.name === "TenantScopeRequiredError",
  );
});

// --------------------------------------------------------------------------
// AUDIT ATOMICITY — the product mutation participates in withAuditTransaction
// --------------------------------------------------------------------------

test("(6) product mutation + Foundation AuditEvent in ONE withAuditTransaction both COMMIT", async () => {
  const recId = randomUUID();
  const label = `prt-commit-${Date.now()}`;
  await withAuditTransaction(ctx(tenantA.id), async (tx, audit) => {
    // the "product model" write, on the SAME tx
    await tx.$executeRawUnsafe(
      `INSERT INTO "${FIXTURE}" ("id", "tenant_id", "label") VALUES ($1::uuid, $2::uuid, $3);`,
      recId,
      tenantA.id,
      label,
    );
    await audit.record({
      event: "proteus.test.prt.product.committed",
      outcome: "SUCCESS",
      actorType: "SERVICE",
      actorId: "product-rt-test",
      resourceType: "test_tenant_scoped_record",
      resourceId: recId,
      correlationId: CORR,
    });
  });

  const row = await getFixtureRowById(recId, FIXTURE);
  assert.ok(row, "product row committed");
  assert.equal(row.tenantId, tenantA.id);
  const audits = await listAuditEventsForTenant(tenantA.id);
  assert.ok(
    audits.some((r) => r.event === "proteus.test.prt.product.committed" && r.resourceId === recId),
    "audit row committed in the same transaction",
  );
});

test("(7) a forced failure AFTER both writes rolls BOTH back (atomicity unchanged)", async () => {
  const recId = randomUUID();
  const label = `prt-rollback-${Date.now()}`;
  await assert.rejects(
    withAuditTransaction(ctx(tenantA.id), async (tx, audit) => {
      await tx.$executeRawUnsafe(
        `INSERT INTO "${FIXTURE}" ("id", "tenant_id", "label") VALUES ($1::uuid, $2::uuid, $3);`,
        recId,
        tenantA.id,
        label,
      );
      await audit.record({
        event: "proteus.test.prt.product.shouldnotpersist",
        outcome: "SUCCESS",
        actorType: "SERVICE",
        actorId: "product-rt-test",
        resourceId: recId,
        correlationId: CORR,
      });
      throw new Error("product-boom");
    }),
    /product-boom/,
  );

  assert.equal(await getFixtureRowById(recId, FIXTURE), null, "product row rolled back");
  const audits = await listAuditEventsForTenant(tenantA.id);
  assert.ok(
    !audits.some((r) => r.event === "proteus.test.prt.product.shouldnotpersist"),
    "audit row rolled back",
  );
});
