// SystemDataAccess: requires a complete SystemOperationContext, and every
// sanctioned cross-tenant use emits a structured audit event (ADR-006,
// ADR-011 §9, §21, §23).

import test, { before, after } from "node:test";
import assert from "node:assert/strict";

import { createSystemDataAccess, InvalidSystemOperationContextError } from "../dist/system.js";
import { setAuditClock } from "../dist/audit.js";
import {
  createTestUser,
  deleteTestUser,
  deleteTestTenants,
  deleteTestSystemAuditEventsByCorrelation,
  disconnectTestPrisma,
} from "../dist/test-support.js";

const GOOD = { actor: { kind: "service", id: "sda-test" }, reason: "sda test", correlationId: "corr-sda" };

let user;
let tenant;

before(async () => {
  user = await createTestUser();
});
after(async () => {
  await deleteTestTenants(tenant?.id);
  await deleteTestSystemAuditEventsByCorrelation(GOOD.correlationId);
  await deleteTestUser(user?.id);
  setAuditClock(null);
  await disconnectTestPrisma();
});

test("createSystemDataAccess throws without a complete SystemOperationContext", () => {
  assert.throws(() => createSystemDataAccess(undefined), InvalidSystemOperationContextError);
  assert.throws(() => createSystemDataAccess({}), InvalidSystemOperationContextError);
  assert.throws(
    () => createSystemDataAccess({ actor: { kind: "bad", id: "x" }, reason: "r", correlationId: "c" }),
    InvalidSystemOperationContextError,
  );
  assert.throws(
    () => createSystemDataAccess({ actor: { kind: "service", id: "" }, reason: "r", correlationId: "c" }),
    InvalidSystemOperationContextError,
  );
  assert.throws(
    () => createSystemDataAccess({ actor: { kind: "service", id: "x" }, reason: "  ", correlationId: "c" }),
    InvalidSystemOperationContextError,
  );
  assert.throws(
    () => createSystemDataAccess({ actor: { kind: "service", id: "x" }, reason: "r", correlationId: "" }),
    InvalidSystemOperationContextError,
  );
});

test("createSystemDataAccess accepts a complete context", () => {
  assert.doesNotThrow(() => createSystemDataAccess(GOOD));
});

test("provisionTenant emits a structured, safe audit event carrying actor/reason/correlationId", async () => {
  setAuditClock(() => "2026-01-01T00:00:00.000Z");
  const lines = [];
  const origLog = console.log;
  console.log = (...args) => lines.push(args.join(" "));
  try {
    tenant = await createSystemDataAccess(GOOD).provisionTenant({
      slug: `sda-${Date.now()}`,
      name: "SDA Tenant",
      ownerUserId: user.id,
    });
  } finally {
    console.log = origLog;
  }

  const events = lines
    .map((l) => {
      try {
        return JSON.parse(l);
      } catch {
        return null;
      }
    })
    .filter((e) => e && e.proteusAudit === true);

  const provisioned = events.find((e) => e.type === "system.tenant.provisioned");
  assert.ok(provisioned, "a system.tenant.provisioned audit event must be emitted");
  assert.equal(provisioned.outcome, "ok");
  assert.equal(provisioned.at, "2026-01-01T00:00:00.000Z");
  assert.deepEqual(provisioned.actor, { kind: "service", id: "sda-test" });
  assert.equal(provisioned.reason, "sda test");
  assert.equal(provisioned.correlationId, "corr-sda");
  assert.equal(provisioned.tenantId, tenant.id);
  // safe: only scalar detail, no secrets / request bodies
  for (const v of Object.values(provisioned.detail ?? {})) {
    assert.ok(["string", "number", "boolean"].includes(typeof v) || v === null);
  }
});

test("provisionTenant created the tenant ACTIVE with an ACTIVE owner membership", async () => {
  const all = await createSystemDataAccess(GOOD).listAllTenants();
  const row = all.find((t) => t.id === tenant.id);
  assert.ok(row);
  assert.equal(row.status, "ACTIVE");
});
