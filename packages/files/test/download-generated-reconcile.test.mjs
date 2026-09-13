// Download / generated / reconcile / delete (ADR-014 §42). Real dev Postgres.

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { Readable } from "node:stream";

import { mintTenantScope } from "@proteus/database/tenancy";
import { createSystemDataAccess } from "@proteus/database/system";
import { createStoredFileRepository, newId } from "@proteus/database/files";
import {
  createTestUser,
  deleteTestUser,
  deleteTestTenants,
  deleteTestStoredFiles,
  listStoredFilesForTenant,
  deleteTestSystemAuditEventsByCorrelation,
  disconnectTestPrisma,
  setTestUserAccessScope,
} from "@proteus/database/test-support";

import { createFilesService } from "../dist/server/service.js";
import {
  FileNotFoundError,
  FileNotReadyError,
  FileObjectMissingError,
  FileDeleteFailedError,
} from "../dist/index.js";
import { createMemoryProvider } from "./fixtures/memory-provider.mjs";

const CORR = `corr-files-dgr-${Date.now()}`;
const SYS = { actor: { kind: "service", id: "files-dgr-test" }, reason: "files dgr test", correlationId: CORR };
const sys = createSystemDataAccess(SYS);
const CEILING = 1_000_000;
const PDF = Buffer.from("%PDF-1.7\n%generated mission record\n");
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("body")]);
const sha = (b) => createHash("sha256").update(b).digest("hex");

let provider, files, user, tenantA, tenantB;
const scopeA = () => mintTenantScope({ tenantId: tenantA.id });

async function drain(stream) {
  const chunks = [];
  for await (const c of stream) chunks.push(c);
  return Buffer.concat(chunks);
}

before(async () => {
  user = await createTestUser();
  // `user` owns BOTH tenants below — User Access Lifecycle v1 defaults every
  // user to SINGLE_TENANT, which would reject the second provisioning call.
  await setTestUserAccessScope(user.id, "MULTI_TENANT");
  const n = Date.now();
  tenantA = await sys.provisionTenantWithOwnerAccess({ slug: `fd-a-${n}`, name: "FD A", ownerUserId: user.id });
  tenantB = await sys.provisionTenantWithOwnerAccess({ slug: `fd-b-${n}`, name: "FD B", ownerUserId: user.id });
  provider = createMemoryProvider();
  files = createFilesService({ provider, maxBytesCeiling: CEILING });
});

after(async () => {
  const ids = [
    ...(await listStoredFilesForTenant(tenantA.id)),
    ...(await listStoredFilesForTenant(tenantB.id)),
  ].map((r) => r.id);
  await deleteTestStoredFiles(...ids);
  await deleteTestTenants(tenantA?.id, tenantB?.id);
  await deleteTestSystemAuditEventsByCorrelation(CORR);
  await deleteTestUser(user?.id);
  await disconnectTestPrisma();
});

async function uploadPng(name = "p.png") {
  const { fileId } = await files.beginUpload(scopeA(), { originalName: name, createdByUserId: user.id });
  return files.finishUpload(scopeA(), {
    fileId,
    body: Readable.from(PNG),
    policy: { allowedMediaTypes: ["image/png"], maxBytes: CEILING },
  });
}

// --- download ------------------------------------------------------------

test("only a READY file is served; the stream round-trips; downloadName is sanitised", async () => {
  const v = await uploadPng("../../evil name.png");
  const r = await files.getReadableFile(scopeA(), v.id);
  assert.equal(r.mediaType, "image/png");
  assert.equal(r.sizeBytes, BigInt(PNG.length));
  assert.equal(r.downloadName, "evil name.png"); // basename, no traversal
  assert.deepEqual(await drain(r.stream), PNG);
});

test("a PENDING file is not served (FileNotReadyError)", async () => {
  const { fileId } = await files.beginUpload(scopeA(), { originalName: "pending.png" });
  await assert.rejects(() => files.getReadableFile(scopeA(), fileId), FileNotReadyError);
});

test("a foreign-tenant file id is FileNotFoundError (no leak)", async () => {
  const v = await uploadPng();
  await assert.rejects(
    () => files.getReadableFile(mintTenantScope({ tenantId: tenantB.id }), v.id),
    FileNotFoundError,
  );
  assert.equal(await files.getFile(mintTenantScope({ tenantId: tenantB.id }), v.id), null);
});

test("a READY row whose physical object vanished -> FileObjectMissingError", async () => {
  const v = await uploadPng();
  // wipe the object out from under the row
  for (const k of [...provider.objects.keys()]) provider.objects.delete(k);
  await assert.rejects(() => files.getReadableFile(scopeA(), v.id), FileObjectMissingError);
});

// --- generated ---------------------------------------------------------

test("putGenerated uses the same lifecycle/provider; origin = GENERATED; checksum computed", async () => {
  const v = await files.putGenerated(scopeA(), {
    body: Readable.from(PDF),
    mediaType: "application/pdf",
    originalName: "Mission-42-Record.pdf",
    createdByUserId: user.id,
  });
  assert.equal(v.origin, "GENERATED");
  assert.equal(v.status, "READY");
  assert.equal(v.mediaType, "application/pdf");
  assert.equal(v.sizeBytes, BigInt(PDF.length));
  assert.equal(v.checksumSha256, sha(PDF));
  assert.deepEqual(await drain((await files.getReadableFile(scopeA(), v.id)).stream), PDF);
});

// --- delete ----------------------------------------------------------

test("deleteFile: object then row; provider-delete failure keeps the row + FileDeleteFailedError", async () => {
  const v = await uploadPng();
  provider.state.failNextDelete = true;
  await assert.rejects(() => files.deleteFile(scopeA(), v.id), FileDeleteFailedError);
  assert.ok(await files.getFile(scopeA(), v.id), "row kept for retry");

  await files.deleteFile(scopeA(), v.id); // retry succeeds
  assert.equal(await files.getFile(scopeA(), v.id), null);
});

test("tenant A cannot delete a tenant B file", async () => {
  const v = await uploadPng();
  await assert.rejects(
    () => files.deleteFile(mintTenantScope({ tenantId: tenantB.id }), v.id),
    FileNotFoundError,
  );
  assert.ok(await files.getFile(scopeA(), v.id));
});

// --- reconcile -------------------------------------------------------

test("reconcile: stale PENDING rows + their objects removed; healthy READY untouched; missing-object READY removed", async () => {
  const healthy = await uploadPng("healthy.png");

  // a PENDING row with an orphan object present (pendingOlderThanMs: 0 below
  // treats every PENDING row created before "now" as stale)
  const stalePendingId = newId();
  const repo = createStoredFileRepository(scopeA());
  const staleKey = `tenants/${tenantA.id}/2026/01/${stalePendingId}`;
  await repo.insertPending({ id: stalePendingId, storageProvider: "memory", storageKey: staleKey, originalName: "s.bin", origin: "UPLOAD" });
  provider.objects.set(staleKey, Buffer.from("orphan bytes"));

  // a READY row whose object is gone
  const goneReady = await uploadPng("gone.png");
  for (const k of [...provider.objects.keys()]) {
    if (k.endsWith(goneReady.id)) provider.objects.delete(k);
  }

  const res = await files.reconcile(scopeA(), { pendingOlderThanMs: 0 }); // every PENDING before "now" is stale
  assert.ok(res.pendingRowsChecked >= 1);
  assert.ok(res.pendingRowsDeleted >= 1);
  assert.ok(res.pendingObjectsDeleted >= 1);
  assert.ok(res.readyRowsDeleted >= 1);

  assert.equal(await files.getFile(scopeA(), stalePendingId), null, "stale PENDING gone");
  assert.equal(provider.objects.has(staleKey), false, "stale object gone");
  assert.equal(await files.getFile(scopeA(), goneReady.id), null, "dangling READY row gone");
  assert.ok(await files.getFile(scopeA(), healthy.id), "healthy READY untouched");
});
