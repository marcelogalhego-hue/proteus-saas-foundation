// Reverse-proxy duplicate-Origin compatibility (ADR-009) — confirmed in a real
// production deployment behind CyberPanel's custom OpenLiteSpeed build
// (`CyberPanel-OLS/2.4.4`'s "Origin Header Forwarding" patch appends a second,
// byte-identical `Origin` header when reverse-proxying to Node; see
// docs/PROXY_COMPATIBILITY.md and ADR-009 for the full investigation).
//
// The normalization mechanism itself (`@proteus/config`'s `resolveCompatOrigin`
// / `normalizeProxyCompatRequest`) is already exhaustively unit-tested in
// `packages/config/test/proxy-compat.test.mjs` (the pure rule, incl. 12
// malformed-duplicate shapes) and `packages/auth/test/proxy-compat.test.mjs`
// (the Better-Auth-specific origin-check integration). This file adds the ONE
// thing those don't cover: proof that enabling `PROTEUS_PROXY_COMPAT` on an
// `auth` instance shaped EXACTLY like the real Foundation config — secret +
// baseURL + the now-EXPLICIT `trustedOrigins: [authEnv.origin]` (the separate
// trusted-origin hardening fix) — never changes that trust surface, never
// disables CSRF/origin checking, and reproduces the exact real-world scenario
// end to end: a duplicated `Origin: https://app.example.com` on a real
// sign-in request.
//
// Run: `pnpm --filter @proteus/auth test` (builds first, then `node --test`).

import test from "node:test";
import assert from "node:assert/strict";

import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";

import { normalizeAuthOrigin, normalizeProxyCompatRequest } from "@proteus/config";

const MODE = "cyberpanel-ols";
const CANONICAL = "https://app.example.com";
const EVIL = "https://evil.example";
const URL_SIGN_IN = `${CANONICAL}/api/auth/sign-in/email`;

// Mirrors the REAL packages/auth/src/server/auth.ts construction exactly:
// baseURL and trustedOrigins both derived from the same validated authEnv.
const authEnv = { secret: "test-secret-at-least-32-characters-long-xyz", baseUrl: CANONICAL, origin: normalizeAuthOrigin(CANONICAL) };

const auth = betterAuth({
  secret: authEnv.secret,
  baseURL: authEnv.baseUrl,
  trustedOrigins: [authEnv.origin],
  emailAndPassword: { enabled: true },
  database: memoryAdapter({ user: [], session: [], account: [], verification: [] }),
  logger: { disabled: true },
});

// Mirrors packages/auth/src/server/handlers.ts's POST exactly.
const postWithCompat = (request) => auth.handler(normalizeProxyCompatRequest(request, MODE));
const postWithoutCompat = (request) => auth.handler(request);

async function signInOutcome(handler, origins) {
  const res = await handler(
    new Request(URL_SIGN_IN, {
      method: "POST",
      headers: [
        ["content-type", "application/json"],
        ["cookie", "better-auth.session=x"], // makes Better Auth run its origin check
        ...origins.map((o) => ["origin", o]),
      ],
      body: JSON.stringify({ email: "user@example.com", password: "whatever-12345678" }),
    }),
  );
  let code;
  try {
    code = (await res.clone().json())?.code;
  } catch {
    code = undefined;
  }
  return { status: res.status, code };
}

const isOriginRejected = (o) => o.status === 403 && (o.code === "INVALID_ORIGIN" || o.code === "MISSING_OR_NULL_ORIGIN");
const isOriginAccepted = (o) => !isOriginRejected(o);

test("1. one valid Origin remains accepted", async () => {
  assert.ok(isOriginAccepted(await signInOutcome(postWithCompat, [CANONICAL])));
});

test("2. two identical valid Origins (the exact OpenLiteSpeed/CyberPanel defect) are normalized and accepted", async () => {
  assert.ok(isOriginRejected(await signInOutcome(postWithoutCompat, [CANONICAL, CANONICAL])), "sanity: without the compat layer this reproduces the reported 403");
  assert.ok(isOriginAccepted(await signInOutcome(postWithCompat, [CANONICAL, CANONICAL])));
});

test("3. two DIFFERENT Origins are rejected (compat never grants trust)", async () => {
  assert.ok(isOriginRejected(await signInOutcome(postWithCompat, [CANONICAL, EVIL])));
  assert.ok(isOriginRejected(await signInOutcome(postWithCompat, [EVIL, EVIL])), "identical duplicate of an UNTRUSTED origin is still rejected downstream");
});

test("4. a malformed duplicate Origin is rejected", async () => {
  assert.ok(isOriginRejected(await signInOutcome(postWithCompat, ["null", "null"])));
  assert.ok(isOriginRejected(await signInOutcome(postWithCompat, ["http://a b", "http://a b"])), "internal whitespace does not qualify as a clean serialized origin, so it is forwarded unchanged and Better Auth's own URL parsing rejects it");
});

test("5. no Origin header preserves existing Better Auth behavior (compat layer is a no-op)", async () => {
  const withCompat = await signInOutcome(postWithCompat, []);
  const withoutCompat = await signInOutcome(postWithoutCompat, []);
  assert.deepEqual(withCompat, withoutCompat);
});

test("6. origin and CSRF protections remain enabled with compat mode ON", async () => {
  assert.notEqual(auth.options.advanced?.disableOriginCheck, true);
  assert.notEqual(auth.options.advanced?.disableCSRFCheck, true);
  // functional proof: an unrelated origin is still rejected even with the
  // compat layer active on this exact request path.
  assert.ok(isOriginRejected(await signInOutcome(postWithCompat, [EVIL])));
});

test("7. trustedOrigins remains exact and explicit — enabling compat mode never touches it", () => {
  assert.deepEqual(auth.options.trustedOrigins, [CANONICAL]);
});

test("8. no wildcard or localhost production trust is introduced by the compat layer", () => {
  assert.ok(!auth.options.trustedOrigins.some((o) => o.includes("*") || o.includes("?")));
  assert.ok(!auth.options.trustedOrigins.some((o) => /localhost|127\.0\.0\.1/i.test(o)));
});
