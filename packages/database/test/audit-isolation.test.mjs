// Durable Audit persistence — negative tenant isolation, atomic transactions,
// append-only surface, deletion survival, system audit (ADR-013 §27, §32).
// Integration: runs against the real dev Postgres.

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { mintTenantScope } from "../dist/tenant-scope.js";
import {
  createAuditWriter,
  createAuditReader,
  withAuditTransaction,
  recordSystemAuditEvent,
} from "../dist/audit-store.js";
import { createSystemDataAccess } from "../dist/system.js";
import {
  createTestUser,
  deleteTestUser,
  deleteTestTenants,
  listAuditEventsForTenant,
  listSystemAuditEventsByCorrelation,
  deleteTestSystemAuditEventsByCorrelation,
  getTestPrismaClient,
  disconnectTestPrisma,
} from "../dist/test-support.js";

const CORR = `corr-audit-${Date.now()}`;
const SYS = { actor: { kind: "service", id: "audit-iso-test" }, reason: "audit isolation test", correlationId: CORR };
const sys = createSystemDataAccess(SYS);
const prisma = getTestPrismaClient();

let userA, userB;
let tenantA, tenantB;

function ctx(tenantId) {
  return mintTenantScope({ tenantId });
}

const base = (over = {}) => ({
  event: "proteus.test.thing.happened",
  outcome: "SUCCESS",
  actorType: "USER",
  actorId: "u-x",
  ...over,
});

before(async () => {
  userA = await createTestUser();
  userB = await createTestUser();
  const n = Date.now();
  tenantA = await sys.provisionTenantWithOwnerAccess({ slug: `audit-a-${n}`, name: "Audit A", ownerUserId: userA.id });
  tenantB = await sys.provisionTenantWithOwnerAccess({ slug: `audit-b-${n}`, name: "Audit B", ownerUserId: userB.id });
});

after(async () => {
  await deleteTestTenants(tenantA?.id, tenantB?.id); // cascades audit_event
  await deleteTestSystemAuditEventsByCorrelation(CORR);
  for (const u of [userA, userB]) await deleteTestUser(u?.id);
  await disconnectTestPrisma();
});

// --------------------------------------------------------------------------

test("createAuditWriter rejects a forged (non-minted) TenantScope", () => {
  assert.throws(
    () => createAuditWriter({ tenantId: tenantA.id }),
    (e) => e.name === "ForgedTenantScopeError",
  );
});

test("writer forces tenantId = scope; reader is tenant-scoped", async () => {
  await createAuditWriter(ctx(tenantA.id)).record(base({ event: "proteus.test.a.one", correlationId: CORR }));
  await createAuditWriter(ctx(tenantB.id)).record(base({ event: "proteus.test.b.one", correlationId: CORR }));

  const aRows = await listAuditEventsForTenant(tenantA.id);
  assert.ok(aRows.every((r) => r.tenantId === tenantA.id));
  assert.ok(aRows.some((r) => r.event === "proteus.test.a.one"));
  assert.ok(!aRows.some((r) => r.event === "proteus.test.b.one"));

  const viaReader = await createAuditReader(ctx(tenantA.id)).list({}, { limit: 100 });
  assert.ok(viaReader.events.every((e) => e.tenantId === tenantA.id));
});

test("tenant A reader CANNOT see tenant B events, even filtering by B's own values", async () => {
  await createAuditWriter(ctx(tenantB.id)).record(
    base({ event: "proteus.test.b.two", actorId: "actor-b", resourceType: "widget", resourceId: "widget-b-1", correlationId: CORR }),
  );
  const r1 = await createAuditReader(ctx(tenantA.id)).list({ actorId: "actor-b" }, {});
  assert.deepEqual(r1.events, []);
  const r2 = await createAuditReader(ctx(tenantA.id)).list({ resourceType: "widget", resourceId: "widget-b-1" }, {});
  assert.deepEqual(r2.events, []);
  const r3 = await createAuditReader(ctx(tenantA.id)).list({ event: "proteus.test.b.two" }, {});
  assert.deepEqual(r3.events, []);
});

test("filters: event / actorId / resource / outcome / date range, all tenant-scoped", async () => {
  const w = createAuditWriter(ctx(tenantA.id));
  await w.record(base({ event: "proteus.test.filter.alpha", actorId: "fa", resourceType: "doc", resourceId: "d1", outcome: "SUCCESS", correlationId: CORR }));
  await w.record(base({ event: "proteus.test.filter.beta", actorId: "fb", resourceType: "doc", resourceId: "d2", outcome: "DENIED", correlationId: CORR }));

  const reader = createAuditReader(ctx(tenantA.id));
  assert.equal((await reader.list({ event: "proteus.test.filter.alpha" }, {})).events.length, 1);
  assert.equal((await reader.list({ event: ["proteus.test.filter.alpha", "proteus.test.filter.beta"] }, {})).events.length, 2);
  assert.equal((await reader.list({ actorId: "fb" }, {})).events[0].event, "proteus.test.filter.beta");
  assert.equal((await reader.list({ resourceType: "doc", resourceId: "d1" }, {})).events.length, 1);
  assert.equal((await reader.list({ outcome: "DENIED" }, {})).events.length, 1);
  const future = new Date(Date.now() + 3_600_000);
  assert.equal((await reader.list({ occurredAfter: future }, {})).events.length, 0);
});

test("cursor pagination: stable order, no cross-tenant, terminates", async () => {
  const w = createAuditWriter(ctx(tenantA.id));
  for (let i = 0; i < 7; i += 1) {
    await w.record(base({ event: `proteus.test.page.n${i}`, correlationId: `${CORR}-page` }));
  }
  const reader = createAuditReader(ctx(tenantA.id));
  const seen = [];
  let cursor;
  for (let guard = 0; guard < 20; guard += 1) {
    const { events, nextCursor } = await reader.list({ correlationId: `${CORR}-page` }, { limit: 3, cursor });
    events.forEach((e) => {
      assert.equal(e.tenantId, tenantA.id);
      seen.push(e.id);
    });
    if (!nextCursor) break;
    cursor = nextCursor;
  }
  assert.equal(seen.length, 7);
  assert.equal(new Set(seen).size, 7); // no duplicates across pages
});

test("withAuditTransaction: business mutation + audit row COMMIT atomically", async () => {
  const roleId = randomUUID();
  await withAuditTransaction(ctx(tenantA.id), async (tx, audit) => {
    await tx.role.create({ data: { id: roleId, tenantId: tenantA.id, key: `atx-${Date.now()}`, name: "ATX" } });
    await audit.record(base({ event: "proteus.test.atx.committed", resourceType: "role", resourceId: roleId, correlationId: CORR }));
  });
  const role = await prisma.role.findUnique({ where: { id: roleId } });
  assert.ok(role, "business row committed");
  const rows = await listAuditEventsForTenant(tenantA.id);
  assert.ok(rows.some((r) => r.event === "proteus.test.atx.committed" && r.resourceId === roleId));
  await prisma.role.delete({ where: { id: roleId } });
});

test("withAuditTransaction: callback throw ROLLS BACK both the business row and the audit row", async () => {
  const roleId = randomUUID();
  await assert.rejects(
    withAuditTransaction(ctx(tenantA.id), async (tx, audit) => {
      await tx.role.create({ data: { id: roleId, tenantId: tenantA.id, key: `rbk-${Date.now()}`, name: "RBK" } });
      await audit.record(base({ event: "proteus.test.rbk.shouldnotpersist", resourceId: roleId, correlationId: CORR }));
      throw new Error("boom");
    }),
    /boom/,
  );
  assert.equal(await prisma.role.findUnique({ where: { id: roleId } }), null, "business row rolled back");
  const rows = await listAuditEventsForTenant(tenantA.id);
  assert.ok(!rows.some((r) => r.event === "proteus.test.rbk.shouldnotpersist"), "audit row rolled back");
});

test("withAuditTransaction: an audit-insert failure ROLLS BACK the business mutation (fail-closed)", async () => {
  const roleId = randomUUID();
  await assert.rejects(
    withAuditTransaction(ctx(tenantA.id), async (tx, audit) => {
      await tx.role.create({ data: { id: roleId, tenantId: tenantA.id, key: `fcl-${Date.now()}`, name: "FCL" } });
      // oversized metadata -> the DB-layer coarse guard throws inside the tx
      await audit.record(base({ event: "proteus.test.fcl.bad", metadata: { blob: "x".repeat(5000) }, correlationId: CORR }));
    }),
  );
  assert.equal(await prisma.role.findUnique({ where: { id: roleId } }), null, "business row rolled back because audit failed");
});

test("the writer / reader expose NO update or delete method", () => {
  const w = createAuditWriter(ctx(tenantA.id));
  const r = createAuditReader(ctx(tenantA.id));
  for (const bad of ["update", "updateMany", "delete", "deleteMany", "upsert"]) {
    assert.equal(typeof w[bad], "undefined", `writer must not expose ${bad}`);
    assert.equal(typeof r[bad], "undefined", `reader must not expose ${bad}`);
  }
});

test("historical audit survives target (role) AND actor (user) deletion", async () => {
  const victim = await createTestUser();
  const roleId = randomUUID();
  await prisma.role.create({ data: { id: roleId, tenantId: tenantA.id, key: `surv-${Date.now()}`, name: "Surv" } });
  await createAuditWriter(ctx(tenantA.id)).record(
    base({ event: "proteus.test.survives.deletion", actorId: victim.id, actorLabel: victim.email, resourceType: "role", resourceId: roleId, correlationId: CORR }),
  );
  await prisma.role.delete({ where: { id: roleId } });
  await deleteTestUser(victim.id);

  const rows = await listAuditEventsForTenant(tenantA.id);
  const row = rows.find((r) => r.event === "proteus.test.survives.deletion");
  assert.ok(row, "audit row still exists after role + user deletion");
  assert.equal(row.actorId, victim.id, "actor id snapshot preserved");
  assert.equal(row.actorLabel, victim.email, "actor label snapshot preserved");
  assert.equal(row.resourceId, roleId, "resource id snapshot preserved");
});

test("concurrent A/B writers + readers never leak across tenants", async () => {
  const runs = [];
  for (let i = 0; i < 15; i += 1) {
    runs.push(
      createAuditWriter(ctx(tenantA.id))
        .record(base({ event: `proteus.test.conc.a${i}`, correlationId: `${CORR}-conc` }))
        .then(() => createAuditReader(ctx(tenantA.id)).list({ correlationId: `${CORR}-conc` }, { limit: 200 }))
        .then((res) => res.events.every((e) => e.tenantId === tenantA.id)),
    );
    runs.push(
      createAuditWriter(ctx(tenantB.id))
        .record(base({ event: `proteus.test.conc.b${i}`, correlationId: `${CORR}-conc` }))
        .then(() => createAuditReader(ctx(tenantB.id)).list({ correlationId: `${CORR}-conc` }, { limit: 200 }))
        .then((res) => res.events.every((e) => e.tenantId === tenantB.id)),
    );
  }
  assert.ok((await Promise.all(runs)).every(Boolean));
});

// --- system audit -------------------------------------------------------

test("provisionTenantWithOwnerAccess wrote SystemAuditEvent rows in the SAME transaction", async () => {
  const rows = await listSystemAuditEventsByCorrelation(CORR);
  const provisioned = rows.filter((r) => r.event === "proteus.tenant.provisioned");
  const bootstrapped = rows.filter((r) => r.event === "proteus.access.owner.bootstrapped");
  assert.ok(provisioned.length >= 2, "a system provisioning row per tenant");
  assert.ok(bootstrapped.length >= 2, "a system owner-bootstrap row per tenant");
  for (const r of [...provisioned, ...bootstrapped]) {
    assert.equal(r.actorType, "SERVICE");
    assert.equal(r.actorId, "audit-iso-test");
    assert.equal(r.reason, "audit isolation test");
    assert.equal(r.tenantId === undefined, true); // GLOBAL — no tenantId column value on the row object
  }
  assert.ok(provisioned.some((r) => r.targetTenantId === tenantA.id));
});

test("recordSystemAuditEvent (standalone) appends a GLOBAL row", async () => {
  const { id } = await recordSystemAuditEvent({
    event: "proteus.test.system.thing",
    outcome: "SUCCESS",
    actorType: "SERVICE",
    actorId: "audit-iso-test",
    correlationId: CORR,
    targetTenantId: tenantA.id,
  });
  assert.ok(id);
  const rows = await listSystemAuditEventsByCorrelation(CORR);
  assert.ok(rows.some((r) => r.id === id && r.event === "proteus.test.system.thing"));
});
