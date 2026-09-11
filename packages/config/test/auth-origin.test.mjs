// `normalizeAuthOrigin` (ADR-004 / reverse-proxy trusted-origin hardening).
// Pure, client-safe — no env read, no `server-only` — so it is testable
// directly, unlike `getAuthEnv()` itself (guarded by `server-only`, which
// throws under plain `node --test`'s default condition; see
// `packages/invites/test/service.test.mjs`'s note on the same constraint).
//
// This is the exact normalization `getAuthEnv()` applies to `BETTER_AUTH_URL`
// to produce the `origin` Better Auth's `trustedOrigins` must receive.
//
// Run: `pnpm --filter @proteus/config test` (builds first, then `node --test`).

import test from "node:test";
import assert from "node:assert/strict";

import { normalizeAuthOrigin } from "@proteus/config";

test("normalizeAuthOrigin: a bare https origin is returned unchanged", () => {
  assert.equal(normalizeAuthOrigin("https://app.example.com"), "https://app.example.com");
});

test("normalizeAuthOrigin: http is accepted too (non-production / reverse-proxy-terminated TLS)", () => {
  assert.equal(normalizeAuthOrigin("http://localhost:3000"), "http://localhost:3000");
});

test("normalizeAuthOrigin: strips a trailing slash", () => {
  assert.equal(normalizeAuthOrigin("https://app.example.com/"), "https://app.example.com");
});

test("normalizeAuthOrigin: strips a path (e.g. an accidentally-included /api/auth)", () => {
  assert.equal(normalizeAuthOrigin("https://app.example.com/api/auth"), "https://app.example.com");
  assert.equal(normalizeAuthOrigin("https://app.example.com/some/deep/path?x=1#y"), "https://app.example.com");
});

test("normalizeAuthOrigin: strips an explicit default port", () => {
  assert.equal(normalizeAuthOrigin("https://app.example.com:443/"), "https://app.example.com");
  assert.equal(normalizeAuthOrigin("http://app.example.com:80/"), "http://app.example.com");
});

test("normalizeAuthOrigin: preserves a non-default port", () => {
  assert.equal(normalizeAuthOrigin("https://app.example.com:8443"), "https://app.example.com:8443");
});

test("normalizeAuthOrigin: lower-cases scheme and host", () => {
  assert.equal(normalizeAuthOrigin("HTTPS://APP.Example.COM"), "https://app.example.com");
});

test("normalizeAuthOrigin: rejects a relative / schemeless value", () => {
  assert.throws(() => normalizeAuthOrigin("app.example.com"), /absolute URL/i);
  assert.throws(() => normalizeAuthOrigin("//app.example.com"), /absolute URL/i);
  assert.throws(() => normalizeAuthOrigin(""), /absolute URL/i);
});

test("normalizeAuthOrigin: rejects a non-http(s) scheme", () => {
  assert.throws(() => normalizeAuthOrigin("ftp://app.example.com"), /http:\/\/ or https:\/\//);
  assert.throws(() => normalizeAuthOrigin("mailto:owner@app.example.com"), /http:\/\/ or https:\/\//);
});

test("normalizeAuthOrigin: error message names the offending value and the configured env var", () => {
  assert.throws(() => normalizeAuthOrigin("not-a-url"), /BETTER_AUTH_URL/);
  assert.throws(() => normalizeAuthOrigin("not-a-url"), /not-a-url/);
  assert.throws(() => normalizeAuthOrigin("ftp://x", "SOME_OTHER_VAR"), /SOME_OTHER_VAR/);
});
