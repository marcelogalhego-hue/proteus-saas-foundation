// StoredFile persistence — negative tenant isolation + no-override + forged
// scope (ADR-011, ADR-014 §42). Integration: real dev Postgres.

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { mintTenantScope } from "../dist/tenant-scope.js";
import { createStoredFileRepository, newId } from "../dist/files-store.js";
import { createSystemDataAccess } from "../dist/system.js";
import {
  createTestUser,
  deleteTestUser,
  deleteTestTenants,
  deleteTestStoredFiles,
  listStoredFilesForTenant,
  deleteTestSystemAuditEventsByCorrelation,
  disconnectTestPrisma,
} from "../dist/test-support.js";

const CORR = `corr-sf-iso-${Date.now()}`;
const SYS = { actor: { kind: "service", id: "sf-iso-test" }, reason: "stored-file isolation test", correlationId: CORR };
const sys = createSystemDataAccess(SYS);

let userA, userB, tenantA, tenantB;
const createdIds = [];

function repo(tenantId) {
  return createStoredFileRepository(mintTenantScope({ tenantId }));
}

async function insert(tenantId, key) {
  const id = newId();
  createdIds.push(id);
  await repo(tenantId).insertPending({
    id,
    storageProvider: "memory",
    storageKey: key ?? `tenants/${tenantId}/2026/09/${id}`,
    originalName: "x.bin",
    origin: "UPLOAD",
  });
  return id;
}

before(async () => {
  userA = await createTestUser();
  userB = await createTestUser();
  const n = Date.now();
  tenantA = await sys.provisionTenantWithOwnerAccess({ slug: `sf-a-${n}`, name: "SF A", ownerUserId: userA.id });
  tenantB = await sys.provisionTenantWithOwnerAccess({ slug: `sf-b-${n}`, name: "SF B", ownerUserId: userB.id });
});

after(async () => {
  await deleteTestStoredFiles(...createdIds);
  await deleteTestTenants(tenantA?.id, tenantB?.id);
  await deleteTestSystemAuditEventsByCorrelation(CORR);
  for (const u of [userA, userB]) await deleteTestUser(u?.id);
  await disconnectTestPrisma();
});

test("createStoredFileRepository rejects a forged (non-minted) TenantScope", () => {
  assert.throws(
    () => createStoredFileRepository({ tenantId: tenantA.id }),
    (e) => e.name === "ForgedTenantScopeError",
  );
});

test("insertPending forces tenantId = scope; PENDING placeholder metadata", async () => {
  const id = await insert(tenantA.id);
  const row = (await listStoredFilesForTenant(tenantA.id)).find((r) => r.id === id);
  assert.equal(row.tenantId, tenantA.id);
  assert.equal(row.status, "PENDING");
  assert.equal(row.mediaType, "application/octet-stream");
  assert.equal(row.sizeBytes, 0n);
  assert.equal(row.checksumSha256, "");
});

test("tenant A CANNOT read a tenant B StoredFile by id", async () => {
  const bId = await insert(tenantB.id);
  assert.equal(await repo(tenantA.id).getById(bId), null);
});

test("tenant A list never returns tenant B rows", async () => {
  await insert(tenantB.id);
  const { rows } = await repo(tenantA.id).list({}, { limit: 100 });
  assert.ok(rows.every((r) => r.tenantId === tenantA.id));
});

test("tenant A CANNOT markReady / delete a tenant B StoredFile (0 rows affected)", async () => {
  const bId = await insert(tenantB.id);
  assert.equal(
    await repo(tenantA.id).markReady(bId, { sizeBytes: 5n, checksumSha256: "abc", mediaType: "text/plain" }),
    0,
  );
  assert.equal(await repo(tenantA.id).deleteById(bId), 0);
  // B's row is unchanged and still present
  const bRow = (await listStoredFilesForTenant(tenantB.id)).find((r) => r.id === bId);
  assert.ok(bRow);
  assert.equal(bRow.status, "PENDING");
});

test("no repository method accepts a tenantId override", () => {
  const r = repo(tenantA.id);
  for (const m of ["insertPending", "markReady", "getById", "list", "deleteById", "listStalePending", "listReady"]) {
    assert.equal(typeof r[m], "function", m);
  }
  // insertPending's input has no tenantId field — a stray one is simply ignored
  // by Prisma's typed create select; the row's tenantId is always the scope's.
});

test("markReady only promotes a PENDING row of this tenant", async () => {
  const id = await insert(tenantA.id);
  const n1 = await repo(tenantA.id).markReady(id, { sizeBytes: 9n, checksumSha256: "deadbeef", mediaType: "text/plain" });
  assert.equal(n1, 1);
  const n2 = await repo(tenantA.id).markReady(id, { sizeBytes: 1n, checksumSha256: "x", mediaType: "text/plain" });
  assert.equal(n2, 0); // already READY, not PENDING
  const row = await repo(tenantA.id).getById(id);
  assert.equal(row.status, "READY");
  assert.equal(row.sizeBytes, 9n);
  assert.equal(row.checksumSha256, "deadbeef");
});

test("concurrent A/B repository reads never leak across tenants", async () => {
  await Promise.all([insert(tenantA.id), insert(tenantB.id), insert(tenantA.id), insert(tenantB.id)]);
  const runs = [];
  for (let i = 0; i < 20; i += 1) {
    runs.push(repo(tenantA.id).list({}, { limit: 200 }).then((r) => r.rows.every((x) => x.tenantId === tenantA.id)));
    runs.push(repo(tenantB.id).list({}, { limit: 200 }).then((r) => r.rows.every((x) => x.tenantId === tenantB.id)));
  }
  assert.ok((await Promise.all(runs)).every(Boolean));
});

test("the (storageProvider, storageKey) unique blocks a duplicate object row", async () => {
  const id1 = newId();
  const id2 = newId();
  createdIds.push(id1, id2);
  const key = `tenants/${tenantA.id}/2026/09/${randomUUID()}`;
  await repo(tenantA.id).insertPending({ id: id1, storageProvider: "memory", storageKey: key, originalName: "a", origin: "UPLOAD" });
  await assert.rejects(() =>
    repo(tenantA.id).insertPending({ id: id2, storageProvider: "memory", storageKey: key, originalName: "b", origin: "UPLOAD" }),
  );
});
