// Negative cross-tenant isolation — the mandatory tests (root AGENTS.md,
// ADR-003, ADR-011 §10/§23). Integration: runs against the real dev Postgres.
//
// Tenancy Foundation v1 ships no tenant-owned domain model, so these tests run
// against a TEST-ONLY raw-SQL fixture table (`test/fixtures/scoped-fixture.mjs`)
// that mirrors the canonical tenant-scoped repository pattern. The fixture is
// created/dropped by the hooks below and is never part of schema.prisma or any
// migration. "Missing tenant scope fails closed" is unit-tested separately in
// `test/prisma-extension.test.mjs`.

import test, { before, after } from "node:test";
import assert from "node:assert/strict";

import { mintTenantScope, ForgedTenantScopeError } from "../dist/tenant-scope.js";
import { createSystemDataAccess } from "../dist/system.js";
import {
  createTestUser,
  deleteTestUser,
  deleteTestTenants,
  deleteTestSystemAuditEventsByCorrelation,
  disconnectTestPrisma,
} from "../dist/test-support.js";
import {
  createFixtureTable,
  dropFixtureTable,
  createFixtureRepository,
  insertFixtureRow,
  getFixtureRowById,
} from "./fixtures/scoped-fixture.mjs";

const SYS = { actor: { kind: "service", id: "isolation-test" }, reason: "isolation test", correlationId: "corr-iso" };
const sys = createSystemDataAccess(SYS);

let userA, userB;
let tenantA, tenantB;
let recA, recB;

before(async () => {
  await createFixtureTable();
  userA = await createTestUser();
  userB = await createTestUser();
  const now = Date.now();
  tenantA = await sys.provisionTenant({ slug: `iso-a-${now}`, name: "Iso A", ownerUserId: userA.id });
  tenantB = await sys.provisionTenant({ slug: `iso-b-${now}`, name: "Iso B", ownerUserId: userB.id });
  recA = await insertFixtureRow(tenantA.id, "a-rec");
  recB = await insertFixtureRow(tenantB.id, "b-rec");
});

after(async () => {
  await dropFixtureTable();
  await deleteTestTenants(tenantA?.id, tenantB?.id);
  await deleteTestSystemAuditEventsByCorrelation(SYS.correlationId);
  await deleteTestUser(userA?.id);
  await deleteTestUser(userB?.id);
  await disconnectTestPrisma();
});

function repoFor(tenantId) {
  return createFixtureRepository(mintTenantScope({ tenantId }));
}

test("the repository factory rejects a forged (non-minted) TenantScope", () => {
  assert.throws(() => createFixtureRepository({ tenantId: tenantA.id }), ForgedTenantScopeError);
});

test("tenant A repository lists only tenant A rows", async () => {
  const rows = await repoFor(tenantA.id).list();
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, recA.id);
  assert.equal(rows[0].tenantId, tenantA.id);
});

test("tenant A CANNOT READ a tenant B row by id", async () => {
  assert.equal(await repoFor(tenantA.id).getById(recB.id), null);
});

test("tenant A CANNOT READ a tenant B row by its (B-scoped) label", async () => {
  assert.equal(await repoFor(tenantA.id).getByLabel("b-rec"), null);
});

test("tenant A CANNOT UPDATE a tenant B row (0 rows affected)", async () => {
  assert.equal(await repoFor(tenantA.id).updateLabel(recB.id, "hijacked"), 0);
  assert.equal((await getFixtureRowById(recB.id)).label, "b-rec"); // B unchanged
});

test("tenant A CANNOT DELETE a tenant B row (0 rows affected)", async () => {
  assert.equal(await repoFor(tenantA.id).deleteById(recB.id), 0);
  assert.ok(await getFixtureRowById(recB.id), "B's row still exists");
});

test("tenant A create() forces tenantId = A regardless of anything the caller does", async () => {
  const created = await repoFor(tenantA.id).create({ label: `created-${Date.now()}` });
  assert.equal(created.tenantId, tenantA.id);
  await repoFor(tenantA.id).deleteById(created.id);
});

test("concurrent repositories for A and B never see each other's rows", async () => {
  const iterations = 25;
  const runs = [];
  for (let i = 0; i < iterations; i += 1) {
    runs.push(
      repoFor(tenantA.id)
        .list()
        .then((rows) => rows.every((r) => r.tenantId === tenantA.id)),
    );
    runs.push(
      repoFor(tenantB.id)
        .list()
        .then((rows) => rows.every((r) => r.tenantId === tenantB.id)),
    );
  }
  const results = await Promise.all(runs);
  assert.ok(
    results.every(Boolean),
    "interleaved A/B repository reads must each stay within their own tenant",
  );
});
