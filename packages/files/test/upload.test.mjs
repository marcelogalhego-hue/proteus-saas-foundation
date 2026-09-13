// Upload flow — PENDING -> READY, SHA-256, byte count, zero-byte, size limit,
// policy limit, MIME allowlist, spoofed Content-Type, provider-failure
// compensation, READY-transition failure (ADR-014 §42). Real dev Postgres.

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { Readable } from "node:stream";

import { mintTenantScope } from "@proteus/database/tenancy";
import { createSystemDataAccess } from "@proteus/database/system";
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
import { FilePolicyViolationError, FileUploadFailedError } from "../dist/index.js";
import { createMemoryProvider } from "./fixtures/memory-provider.mjs";

const CORR = `corr-files-up-${Date.now()}`;
const SYS = { actor: { kind: "service", id: "files-up-test" }, reason: "files upload test", correlationId: CORR };
const sys = createSystemDataAccess(SYS);
const CEILING = 1024; // 1 KiB test ceiling
const IMAGE_POLICY = { allowedMediaTypes: ["image/png", "image/jpeg"], maxBytes: 1024 };

let provider;
let files;
let user, tenantA, tenantB;

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.from("fake png body"),
]);
const sha = (b) => createHash("sha256").update(b).digest("hex");
const scopeA = () => mintTenantScope({ tenantId: tenantA.id });

before(async () => {
  user = await createTestUser();
  // `user` owns BOTH tenants below — User Access Lifecycle v1 defaults every
  // user to SINGLE_TENANT, which would reject the second provisioning call.
  await setTestUserAccessScope(user.id, "MULTI_TENANT");
  const n = Date.now();
  tenantA = await sys.provisionTenantWithOwnerAccess({ slug: `fu-a-${n}`, name: "FU A", ownerUserId: user.id });
  tenantB = await sys.provisionTenantWithOwnerAccess({ slug: `fu-b-${n}`, name: "FU B", ownerUserId: user.id });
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

test("happy path: PENDING -> READY with correct SHA-256, byte count, detected type", async () => {
  const { fileId } = await files.beginUpload(scopeA(), { originalName: "photo.png", createdByUserId: user.id });
  const pending = (await listStoredFilesForTenant(tenantA.id)).find((r) => r.id === fileId);
  assert.equal(pending.status, "PENDING");

  const view = await files.finishUpload(scopeA(), { fileId, body: Readable.from(PNG), policy: IMAGE_POLICY });
  assert.equal(view.status, "READY");
  assert.equal(view.mediaType, "image/png");
  assert.equal(view.sizeBytes, BigInt(PNG.length));
  assert.equal(view.checksumSha256, sha(PNG));
  assert.equal(view.origin, "UPLOAD");
  assert.equal(view.createdByUserId, user.id);
  assert.ok(!("storageKey" in view), "DTO must not expose storageKey");
  assert.equal(provider.objects.size >= 1, true);
});

test("a spoofed browser Content-Type does not override the detected type", async () => {
  // caller "declares" image/jpeg by policy but streams a PNG -> detected PNG,
  // which IS in the allowlist, so it stores as image/png (detected), not jpeg.
  const { fileId } = await files.beginUpload(scopeA(), { originalName: "trick.jpg" });
  const view = await files.finishUpload(scopeA(), {
    fileId,
    body: Readable.from(PNG),
    policy: { allowedMediaTypes: ["image/png", "image/jpeg"], maxBytes: 1024 },
  });
  assert.equal(view.mediaType, "image/png");
});

test("MIME allowlist: a PDF rejected by an image-only policy -> MEDIA_TYPE_NOT_ALLOWED + compensated", async () => {
  const { fileId } = await files.beginUpload(scopeA(), { originalName: "doc.pdf" });
  await assert.rejects(
    () =>
      files.finishUpload(scopeA(), {
        fileId,
        body: Readable.from(Buffer.from("%PDF-1.4\n...")),
        policy: IMAGE_POLICY,
      }),
    (e) => e instanceof FilePolicyViolationError && e.reason === "MEDIA_TYPE_NOT_ALLOWED",
  );
  assert.equal((await listStoredFilesForTenant(tenantA.id)).find((r) => r.id === fileId), undefined, "PENDING row compensated");
});

test("zero-byte rejected by default; allowed only with allowZeroByte", async () => {
  const b1 = await files.beginUpload(scopeA(), { originalName: "empty" });
  await assert.rejects(
    () => files.finishUpload(scopeA(), { fileId: b1.fileId, body: Readable.from(Buffer.alloc(0)), policy: IMAGE_POLICY }),
    (e) => e instanceof FilePolicyViolationError && e.reason === "EMPTY_FILE",
  );

  const b2 = await files.beginUpload(scopeA(), { originalName: "empty-ok" });
  const view = await files.finishUpload(scopeA(), {
    fileId: b2.fileId,
    body: Readable.from(Buffer.alloc(0)),
    policy: { allowedMediaTypes: ["application/octet-stream"], maxBytes: 1024, allowZeroByte: true },
  });
  assert.equal(view.status, "READY");
  assert.equal(view.sizeBytes, 0n);
});

test("size limit: policy maxBytes < ceiling is enforced; ceiling is enforced too", async () => {
  const big = Buffer.alloc(600, 0x89); // > 500, < 1024
  const b1 = await files.beginUpload(scopeA(), { originalName: "big.png" });
  await assert.rejects(
    () =>
      files.finishUpload(scopeA(), {
        fileId: b1.fileId,
        body: Readable.from(Buffer.concat([PNG, big])),
        policy: { allowedMediaTypes: ["image/png"], maxBytes: 500 },
      }),
    (e) => e instanceof FilePolicyViolationError && e.reason === "SIZE_EXCEEDED",
  );

  const huge = Buffer.alloc(CEILING + 10, 0x89);
  const b2 = await files.beginUpload(scopeA(), { originalName: "huge.png" });
  await assert.rejects(
    () =>
      files.finishUpload(scopeA(), {
        fileId: b2.fileId,
        body: Readable.from(huge),
        policy: { allowedMediaTypes: ["image/png"], maxBytes: 10_000_000 }, // clamped to CEILING
      }),
    (e) => e instanceof FilePolicyViolationError && e.reason === "SIZE_EXCEEDED",
  );
});

test("provider put failure -> compensation removes the PENDING row + FileUploadFailedError", async () => {
  const { fileId } = await files.beginUpload(scopeA(), { originalName: "x.png" });
  provider.state.failNextPut = true;
  await assert.rejects(
    () => files.finishUpload(scopeA(), { fileId, body: Readable.from(PNG), policy: IMAGE_POLICY }),
    FileUploadFailedError,
  );
  assert.equal((await listStoredFilesForTenant(tenantA.id)).find((r) => r.id === fileId), undefined);
});

test("READY-transition failure: object written but the row was concurrently removed -> reconcilable", async () => {
  const { fileId } = await files.beginUpload(scopeA(), { originalName: "race.png" });
  // simulate the row vanishing between put and markReady
  await deleteTestStoredFiles(fileId);
  await assert.rejects(
    () => files.finishUpload(scopeA(), { fileId, body: Readable.from(PNG), policy: IMAGE_POLICY }),
  );
  // the compensating delete removed the object too
  const key = `tenants/${tenantA.id}`;
  const leftover = [...provider.objects.keys()].filter((k) => k.startsWith(key));
  assert.ok(leftover.every((k) => !k.endsWith(fileId)), "object compensated");
});

test("tenant B cannot finish an upload begun in tenant A", async () => {
  const { fileId } = await files.beginUpload(scopeA(), { originalName: "a.png" });
  await assert.rejects(
    () =>
      files.finishUpload(mintTenantScope({ tenantId: tenantB.id }), {
        fileId,
        body: Readable.from(PNG),
        policy: IMAGE_POLICY,
      }),
  ); // FileNotFoundError — the row is invisible in tenant B's scope
});

test("concurrent uploads in tenant A and tenant B never cross scope", async () => {
  const runs = [];
  for (let i = 0; i < 8; i += 1) {
    runs.push(
      (async () => {
        const { fileId } = await files.beginUpload(mintTenantScope({ tenantId: tenantA.id }), { originalName: `a${i}.png` });
        const v = await files.finishUpload(mintTenantScope({ tenantId: tenantA.id }), { fileId, body: Readable.from(PNG), policy: IMAGE_POLICY });
        return v.tenantId === tenantA.id;
      })(),
    );
    runs.push(
      (async () => {
        const { fileId } = await files.beginUpload(mintTenantScope({ tenantId: tenantB.id }), { originalName: `b${i}.png` });
        const v = await files.finishUpload(mintTenantScope({ tenantId: tenantB.id }), { fileId, body: Readable.from(PNG), policy: IMAGE_POLICY });
        return v.tenantId === tenantB.id;
      })(),
    );
  }
  assert.ok((await Promise.all(runs)).every(Boolean));
});
