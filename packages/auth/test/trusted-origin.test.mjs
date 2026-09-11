// Better Auth `trustedOrigins` hardening — independent correctness/clarity
// improvement, NOT a fix for any specific reverse-proxy incident.
//
// Better Auth 1.7.2 already derives ONE trusted origin from `baseURL`
// internally (see `packages/auth/test/proxy-compat.test.mjs`'s own comment:
// "trustedOrigins defaults to [baseURL]"), but that derivation was entirely
// IMPLICIT — nothing in Proteus's own config declared, validated, or tested
// it. `packages/auth/src/server/auth.ts` now declares
// `trustedOrigins: [authEnv.origin]` explicitly, built from the SAME
// `getAuthEnv()` call as `baseURL`, using `@proteus/config`'s
// `normalizeAuthOrigin` — the exact `scheme://host[:port]` form Better Auth's
// exact-match origin comparison requires (a raw URL with a path or trailing
// slash would still happen to work today only because Better Auth calls
// `new URL(...).origin` on it internally; asserting the ALREADY-normalized
// form here removes that reliance). This makes a malformed `BETTER_AUTH_URL`
// fail loudly at startup instead of silently at first sign-up.
//
// This is UNRELATED to a reverse proxy duplicating the `Origin` header
// (confirmed on a pilot product's CyberPanel/OpenLiteSpeed deployment) — that was
// already solved by the pre-existing ADR-009 `PROTEUS_PROXY_COMPAT=cyberpanel-ols`
// (`packages/auth/src/server/handlers.ts`), which the deployment simply had not
// enabled. See `packages/auth/test/reverse-proxy-duplicate-origin.test.mjs` and
// `docs/PROXY_COMPATIBILITY.md`.
//
// This file cannot import `packages/auth/src/server/auth.ts` itself (it pulls
// in `@proteus/database/auth-adapter`, requiring a live Postgres) or
// `@proteus/config/server`'s `getAuthEnv()` (guarded by `server-only`, which
// throws under plain `node --test`'s default condition). Instead, mirroring
// `proxy-compat.test.mjs`'s established pattern, it (1) statically checks the
// real source for the exact wiring and the absence of any security-weakening
// option, and (2) builds an equivalent `betterAuth` instance with a
// `memoryAdapter` to prove the resulting origin-check CONTRACT behavior.
//
// Run: `pnpm --filter @proteus/auth test` (builds first, then `node --test`).

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";

import { normalizeAuthOrigin } from "@proteus/config";

const AUTH_SRC = readFileSync(
  fileURLToPath(new URL("../src/server/auth.ts", import.meta.url)),
  "utf8",
);

// --- static regression guard on the real Foundation config -----------------

test("auth.ts declares trustedOrigins explicitly, from the same validated authEnv as baseURL", () => {
  assert.match(AUTH_SRC, /trustedOrigins:\s*\[\s*authEnv\.origin\s*\]/);
  assert.match(AUTH_SRC, /baseURL:\s*authEnv\.baseUrl/);
});

test("auth.ts introduces no wildcard origin, no localhost trusted origin, and no second/hardcoded origin", () => {
  const trustedOriginsLine = AUTH_SRC.match(/trustedOrigins:\s*\[[^\]]*\]/)?.[0] ?? "";
  assert.ok(trustedOriginsLine, "trustedOrigins must be present");
  assert.ok(!/\*/.test(trustedOriginsLine), "no wildcard");
  assert.ok(!/localhost/i.test(trustedOriginsLine), "no localhost literal");
  assert.ok(!/https?:\/\//.test(trustedOriginsLine), "no hardcoded origin literal — only the validated authEnv.origin");
});

test("auth.ts does not disable origin or CSRF checking", () => {
  assert.ok(!/disableOriginCheck\s*:\s*true/.test(AUTH_SRC));
  assert.ok(!/disableCSRFCheck\s*:\s*true/.test(AUTH_SRC));
  assert.ok(!/skipOriginCheck\s*:\s*true/.test(AUTH_SRC));
});

// --- behavioral proof: the resulting origin-check contract ------------------

const CANONICAL = "https://app.example.com";
const EVIL = "https://evil.example";
const URL_SIGN_UP = `${CANONICAL}/api/auth/sign-up/email`;

// Mirrors the exact shape auth.ts now constructs: baseURL + trustedOrigins
// both derived from the same normalized origin.
const authEnv = { secret: "test-secret-at-least-32-characters-long-xyz", baseUrl: CANONICAL, origin: normalizeAuthOrigin(CANONICAL) };

const auth = betterAuth({
  secret: authEnv.secret,
  baseURL: authEnv.baseUrl,
  trustedOrigins: [authEnv.origin],
  emailAndPassword: { enabled: true },
  database: memoryAdapter({ user: [], session: [], account: [], verification: [] }),
  logger: { disabled: true },
});

async function signUpOriginOutcome(origin) {
  const res = await auth.handler(
    new Request(URL_SIGN_UP, {
      method: "POST",
      headers: [
        ["content-type", "application/json"],
        ["cookie", "better-auth.session=x"], // makes Better Auth run its origin check
        ...(origin != null ? [["origin", origin]] : []),
      ],
      body: JSON.stringify({ email: "new-buyer@example.com", password: "whatever-12345678", name: "New Buyer" }),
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

const isOriginRejected = (o) => o.status === 403 && o.code === "INVALID_ORIGIN";
const isOriginAccepted = (o) => !isOriginRejected(o);

test("1. the canonical BETTER_AUTH_URL origin is trusted — a real sign-up request is not blocked by origin/CSRF", async () => {
  const outcome = await signUpOriginOutcome(CANONICAL);
  assert.ok(isOriginAccepted(outcome), `expected the canonical origin to be trusted, got ${JSON.stringify(outcome)}`);
});

test("2. an unrelated origin remains rejected", async () => {
  assert.ok(isOriginRejected(await signUpOriginOutcome(EVIL)));
});

test("3. no wildcard is introduced — trustedOrigins is exactly the one canonical origin", () => {
  assert.deepEqual(auth.options.trustedOrigins, [CANONICAL]);
  assert.ok(!auth.options.trustedOrigins.some((o) => o.includes("*") || o.includes("?")));
});

test("4. origin and CSRF checks remain enabled (not disabled to accommodate the proxy)", async () => {
  assert.notEqual(auth.options.advanced?.disableOriginCheck, true);
  assert.notEqual(auth.options.advanced?.disableCSRFCheck, true);
  // functional proof, not just a config-flag read: a null Origin with a
  // cookie present must still be rejected fail-closed — the check genuinely
  // runs (Better Auth's own, more specific, MISSING_OR_NULL_ORIGIN code for
  // this exact case — still a 403, never silently accepted).
  const outcome = await signUpOriginOutcome("null");
  assert.equal(outcome.status, 403);
  assert.equal(outcome.code, "MISSING_OR_NULL_ORIGIN");
});

test("5. same-origin request with no Origin header and no cookie is not blocked by the origin check (baseline, unaffected)", async () => {
  const res = await auth.handler(
    new Request(URL_SIGN_UP, {
      method: "POST",
      headers: [["content-type", "application/json"]],
      body: JSON.stringify({ email: "another-buyer@example.com", password: "whatever-12345678", name: "Another Buyer" }),
    }),
  );
  assert.notEqual(res.status, 403);
});
