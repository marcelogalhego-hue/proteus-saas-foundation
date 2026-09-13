// @proteus/audit/server — integration against the real dev Postgres (ADR-013 §32).

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { mintTenantScope } from "@proteus/database/tenancy";
import { createSystemDataAccess } from "@proteus/database/system";
import {
  createTestUser,
  deleteTestUser,
  deleteTestTenants,
  listAuditEventsForTenant,
  deleteTestSystemAuditEventsByCorrelation,
  disconnectTestPrisma,
  setTestUserAccessScope,
} from "@proteus/database/test-support";

import { recordAuditEvent, recordAuditEventTx } from "../dist/server/record.js";
import { withAuditTransaction } from "../dist/server/transaction.js";
import { queryAuditEvents } from "../dist/server/query.js";
import { recordSystemAuditEvent, querySystemAuditEvents } from "../dist/server/system.js";
import { AuditError, AuditMetadataError } from "../dist/index.js";

const CORR = `corr-audit-int-${Date.now()}`;
const SYS = { actor: { kind: "service", id: "audit-int-test" }, reason: "audit integration test", correlationId: CORR };
const sys = createSystemDataAccess(SYS);

let owner, other;
let tenantA, tenantB;

function tctx(tenant, userId) {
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
  owner = await createTestUser();
  other = await createTestUser();
  // `owner` owns BOTH tenants below — User Access Lifecycle v1 defaults every
  // user to SINGLE_TENANT, which would reject the second provisioning call.
  await setTestUserAccessScope(owner.id, "MULTI_TENANT");
  const n = Date.now();
  tenantA = await sys.provisionTenantWithOwnerAccess({ slug: `aint-a-${n}`, name: "AInt A", ownerUserId: owner.id });
  tenantB = await sys.provisionTenantWithOwnerAccess({ slug: `aint-b-${n}`, name: "AInt B", ownerUserId: owner.id });
});

after(async () => {
  await deleteTestTenants(tenantA?.id, tenantB?.id);
  await deleteTestSystemAuditEventsByCorrelation(CORR);
  for (const u of [owner, other]) await deleteTestUser(u?.id);
  await disconnectTestPrisma();
});

// --------------------------------------------------------------------------

test("recordAuditEvent requires an explicit durability", async () => {
  await assert.rejects(
    () => recordAuditEvent({ event: "proteus.test.no.durability", outcome: "SUCCESS" }, tctx(tenantA, owner.id)),
    AuditError,
  );
});

test("recordAuditEvent { durability: 'required' } persists and derives the actor from context", async () => {
  const { id } = await recordAuditEvent(
    { event: "proteus.test.req.persisted", outcome: "SUCCESS", durability: "required", correlationId: CORR, actorLabel: owner.email },
    tctx(tenantA, owner.id),
  );
  assert.ok(id);
  const rows = await listAuditEventsForTenant(tenantA.id);
  const row = rows.find((r) => r.id === id);
  assert.equal(row.actorType, "USER");
  assert.equal(row.actorId, owner.id, "actorId comes from TenantContext, not caller input");
  assert.equal(row.actorLabel, owner.email);
  assert.equal(row.tenantId, tenantA.id);
});

test("recordAuditEvent ignores any attempt to pass actorId/actorType/tenantId in the input", async () => {
  const { id } = await recordAuditEvent(
    {
      event: "proteus.test.spoof.attempt",
      outcome: "SUCCESS",
      durability: "required",
      correlationId: CORR,
      // these are not part of the type and must have no effect:
      actorId: "attacker",
      actorType: "SERVICE",
      tenantId: tenantB.id,
    },
    tctx(tenantA, owner.id),
  );
  const row = (await listAuditEventsForTenant(tenantA.id)).find((r) => r.id === id);
  assert.equal(row.actorId, owner.id);
  assert.equal(row.actorType, "USER");
  assert.equal(row.tenantId, tenantA.id);
  // nothing landed in tenant B
  assert.ok(!(await listAuditEventsForTenant(tenantB.id)).some((r) => r.id === id));
});

test("recordAuditEvent { durability: 'best_effort' } swallows a PERSISTENCE failure, logs audit.persist.failed, returns { id: null }", async () => {
  // a TenantContext for a tenant that does not exist -> auditEvent.create hits
  // the tenant FK and fails. That is a persistence failure, which best_effort swallows.
  const ghost = mintTenantScope({
    tenantId: randomUUID(),
    tenantSlug: "ghost",
    tenantStatus: "ACTIVE",
    actor: { userId: owner.id },
    membership: { status: "ACTIVE", joinedAt: new Date() },
    resolvedAt: new Date(),
  });
  const lines = [];
  const orig = console.log;
  console.log = (...a) => lines.push(a.join(" "));
  let result;
  try {
    result = await recordAuditEvent(
      { event: "proteus.test.besteffort.persistfail", outcome: "SUCCESS", durability: "best_effort", correlationId: CORR },
      ghost,
    );
  } finally {
    console.log = orig;
  }
  assert.deepEqual(result, { id: null });
  const failed = lines
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter((e) => e && e.proteusAudit === true)
    .find((e) => e.type === "audit.persist.failed");
  assert.ok(failed, "audit.persist.failed line emitted");
  assert.equal(failed.detail.event, "proteus.test.besteffort.persistfail");
});

test("the SAME persistence failure with { durability: 'required' } THROWS", async () => {
  const ghost = mintTenantScope({
    tenantId: randomUUID(),
    tenantSlug: "ghost",
    tenantStatus: "ACTIVE",
    actor: { userId: owner.id },
    membership: { status: "ACTIVE", joinedAt: new Date() },
    resolvedAt: new Date(),
  });
  await assert.rejects(() =>
    recordAuditEvent(
      { event: "proteus.test.required.persistfail", outcome: "SUCCESS", durability: "required", correlationId: CORR },
      ghost,
    ),
  );
});

test("a metadata violation is an INPUT fault: it THROWS for BOTH durabilities (never swallowed)", async () => {
  for (const durability of ["required", "best_effort"]) {
    await assert.rejects(
      () =>
        recordAuditEvent(
          { event: "proteus.test.badmeta", outcome: "SUCCESS", durability, metadata: { apiKey: "secret" } },
          tctx(tenantA, owner.id),
        ),
      AuditMetadataError,
      `durability=${durability}`,
    );
  }
});

test("withAuditTransaction (via @proteus/audit) commits business + audit atomically; rollback removes both", async () => {
  // commit
  const okId = randomUUID();
  await withAuditTransaction(tctx(tenantA, owner.id), async (tx, audit) => {
    await tx.role.create({ data: { id: okId, tenantId: tenantA.id, key: `wtx-ok-${Date.now()}`, name: "OK" } });
    await audit.record({ event: "proteus.test.wtx.ok", outcome: "SUCCESS", resourceType: "role", resourceId: okId, correlationId: CORR });
  });
  assert.ok((await listAuditEventsForTenant(tenantA.id)).some((r) => r.resourceId === okId));

  // rollback
  const badId = randomUUID();
  await assert.rejects(
    withAuditTransaction(tctx(tenantA, owner.id), async (tx, audit) => {
      await tx.role.create({ data: { id: badId, tenantId: tenantA.id, key: `wtx-bad-${Date.now()}`, name: "BAD" } });
      await audit.record({ event: "proteus.test.wtx.bad", outcome: "SUCCESS", resourceId: badId, correlationId: CORR });
      throw new Error("kaboom");
    }),
    /kaboom/,
  );
  assert.ok(!(await listAuditEventsForTenant(tenantA.id)).some((r) => r.resourceId === badId), "audit row rolled back");
});

test("recordAuditEventTx appends on a caller-supplied context (round-trips the event)", async () => {
  // Use withAuditTransaction only to obtain a live tx; append via recordAuditEventTx.
  const marker = `proteus.test.tx.append.${Date.now()}`;
  await withAuditTransaction(tctx(tenantA, owner.id), async (tx) => {
    await recordAuditEventTx(tx, { event: marker, outcome: "SUCCESS", correlationId: CORR }, tctx(tenantA, owner.id));
  });
  assert.ok((await listAuditEventsForTenant(tenantA.id)).some((r) => r.event === marker));
});

test("queryAuditEvents: newest-first, cursor pagination, tenant-scoped, fixed filters", async () => {
  const ctx = tctx(tenantA, owner.id);
  const runCorr = `${CORR}-q`;
  for (let i = 0; i < 5; i += 1) {
    await recordAuditEvent(
      { event: `proteus.test.q.n${i}`, outcome: "SUCCESS", durability: "required", correlationId: runCorr, resourceType: "doc", resourceId: `q-${i}` },
      ctx,
    );
  }
  const page1 = await queryAuditEvents({ correlationId: runCorr }, ctx, { limit: 2 });
  assert.equal(page1.events.length, 2);
  assert.ok(page1.events[0].occurredAt >= page1.events[1].occurredAt, "newest first");
  assert.ok(page1.nextCursor);

  const all = new Set([...page1.events.map((e) => e.id)]);
  let cursor = page1.nextCursor;
  for (let g = 0; g < 10 && cursor; g += 1) {
    const p = await queryAuditEvents({ correlationId: runCorr }, ctx, { limit: 2, cursor });
    p.events.forEach((e) => {
      assert.equal(e.tenantId, tenantA.id);
      all.add(e.id);
    });
    cursor = p.nextCursor;
  }
  assert.equal(all.size, 5);

  // filter by resource, still tenant-scoped
  const byResource = await queryAuditEvents({ resourceType: "doc", resourceId: "q-3" }, ctx, {});
  assert.equal(byResource.events.length, 1);

  // a different tenant sees none of tenant A's events
  const fromB = await queryAuditEvents({ correlationId: runCorr }, tctx(tenantB, owner.id), {});
  assert.deepEqual(fromB.events, []);

  // returned objects are plain DTOs (no Prisma model machinery)
  assert.equal(page1.events[0].constructor, Object);
});

test("system audit: recordSystemAuditEvent requires a valid SystemOperationContext", async () => {
  await assert.rejects(
    () => recordSystemAuditEvent({ event: "proteus.test.sys.x", outcome: "SUCCESS" }, undefined),
  );
  await assert.rejects(
    () =>
      recordSystemAuditEvent(
        { event: "proteus.test.sys.x", outcome: "SUCCESS" },
        { actor: { kind: "service", id: "" }, reason: "r", correlationId: "c" },
      ),
  );
  const { id } = await recordSystemAuditEvent(
    { event: "proteus.test.sys.ok", outcome: "SUCCESS", targetTenantId: tenantA.id },
    SYS,
  );
  assert.ok(id);
  const res = await querySystemAuditEvents({ correlationId: CORR, event: "proteus.test.sys.ok" }, SYS, {});
  assert.ok(res.events.some((e) => e.id === id && e.reason === "audit integration test"));
});

test("querySystemAuditEvents requires a valid SystemOperationContext", async () => {
  await assert.rejects(() => querySystemAuditEvents({}, undefined, {}));
});
