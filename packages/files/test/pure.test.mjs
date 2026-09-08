// Pure unit tests — no DB, no filesystem (ADR-014 §24, §19, §22, §8).

import test from "node:test";
import assert from "node:assert/strict";

import {
  sanitizeFilename,
  contentDispositionValue,
  detectMediaType,
  buildStorageKey,
  isSafeStorageKey,
  clampUploadPolicy,
  InvalidUploadPolicyError,
} from "../dist/index.js";

test("sanitizeFilename: metadata only, never a path", () => {
  assert.equal(sanitizeFilename("../../etc/passwd"), "passwd");
  assert.equal(sanitizeFilename("/absolute/path/report.pdf"), "report.pdf");
  assert.equal(sanitizeFilename("C:\\Users\\evil\\shell.exe"), "shell.exe");
  assert.equal(sanitizeFilename("a\u0000b\u001fc.txt"), "abc.txt"); // NUL + control stripped
  assert.equal(sanitizeFilename("..."), "file"); // dots-only -> fallback
  assert.equal(sanitizeFilename(""), "file");
  assert.equal(sanitizeFilename(null), "file");
  assert.equal(sanitizeFilename("  spaced   name .png  "), "spaced name .png");
  const long = "x".repeat(5000) + ".jpg";
  const s = sanitizeFilename(long);
  assert.ok(Buffer.byteLength(s, "utf8") <= 255);
  assert.ok(s.endsWith(".jpg"));
  assert.equal(sanitizeFilename("café menú.pdf".normalize("NFD")), "café menú.pdf".normalize("NFC"));
});

test("contentDispositionValue: no header injection, ASCII fallback + filename*", () => {
  const v = contentDispositionValue('evil"\r\nSet-Cookie: x=y.txt');
  assert.ok(!v.includes("\r"));
  assert.ok(!v.includes("\n"));
  assert.ok(!/filename="[^"]*"[^;]/.test(v.replace(/filename\*=.*/, ""))); // quoted value can't break out
  assert.ok(v.startsWith("attachment; filename="));
  assert.ok(v.includes("filename*=UTF-8''"));
  assert.equal(
    contentDispositionValue("relatório.pdf", "inline").startsWith("inline; "),
    true,
  );
});

test("detectMediaType: magic bytes, not extension/Content-Type", () => {
  assert.equal(detectMediaType(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0])), "image/jpeg");
  assert.equal(
    detectMediaType(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    "image/png",
  );
  assert.equal(detectMediaType(Buffer.from("%PDF-1.7\n...", "ascii")), "application/pdf");
  assert.equal(detectMediaType(Buffer.from("GIF89a", "ascii")), "image/gif");
  assert.equal(detectMediaType(Buffer.from("just some plain text here", "ascii")), "text/plain");
  assert.equal(detectMediaType(Buffer.from([0x00, 0x01, 0x02, 0x03])), null); // binary, unknown
  assert.equal(detectMediaType(Buffer.alloc(0)), null); // empty
  // an .exe renamed to .jpg still detects as unknown/binary, not image/jpeg
  assert.equal(detectMediaType(Buffer.from([0x4d, 0x5a, 0x90, 0x00])), null); // "MZ"
});

test("buildStorageKey: server-generated, uuid-only, shard by month", () => {
  const t = "018f2a1b-2c3d-4e5f-8a9b-0c1d2e3f4a5b";
  const f = "018f2a1b-9999-4444-8888-000011112222";
  const key = buildStorageKey({ tenantId: t, fileId: f, now: new Date("2026-09-08T12:00:00Z") });
  assert.equal(key, `tenants/${t}/2026/09/${f}`);
  assert.throws(() => buildStorageKey({ tenantId: "not-a-uuid", fileId: f }));
  assert.throws(() => buildStorageKey({ tenantId: t, fileId: "../evil" }));
});

test("isSafeStorageKey: rejects traversal / absolute / backslash / control", () => {
  const t = "018f2a1b-2c3d-4e5f-8a9b-0c1d2e3f4a5b";
  const f = "018f2a1b-9999-4444-8888-000011112222";
  assert.equal(isSafeStorageKey(buildStorageKey({ tenantId: t, fileId: f })), true);
  assert.equal(isSafeStorageKey("tenants/../../etc/passwd"), false);
  assert.equal(isSafeStorageKey("/tenants/x/y/z"), false);
  assert.equal(isSafeStorageKey("tenants\\x\\y"), false);
  assert.equal(isSafeStorageKey("tenants/x/y\u0000"), false);
  assert.equal(isSafeStorageKey("x/y"), false); // < 3 segments / not "tenants"
  assert.equal(isSafeStorageKey("evil/a/b"), false); // first segment must be "tenants"
});

test("clampUploadPolicy: clamps to ceiling, rejects a bad policy", () => {
  const p = clampUploadPolicy({ allowedMediaTypes: ["image/jpeg", "IMAGE/PNG"], maxBytes: 999_999_999 }, 1_000_000);
  assert.equal(p.maxBytes, 1_000_000);
  assert.equal(p.allowZeroByte, false);
  assert.ok(p.allowedMediaTypes.has("image/jpeg"));
  assert.ok(p.allowedMediaTypes.has("image/png")); // lowercased

  assert.throws(() => clampUploadPolicy({ allowedMediaTypes: [], maxBytes: 10 }, 100), InvalidUploadPolicyError);
  assert.throws(() => clampUploadPolicy({ allowedMediaTypes: ["nope"], maxBytes: 10 }, 100), InvalidUploadPolicyError);
  assert.throws(() => clampUploadPolicy({ allowedMediaTypes: ["a/b"], maxBytes: 0 }, 100), InvalidUploadPolicyError);
  assert.throws(() => clampUploadPolicy({ allowedMediaTypes: ["a/b"], maxBytes: 10 }, 0), InvalidUploadPolicyError);
});
