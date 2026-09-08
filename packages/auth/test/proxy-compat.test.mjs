// Reverse-proxy Origin compatibility (ADR-009) — Better Auth API-path
// integration tests. Proves that normalizing a duplicated Origin header before
// Better Auth's handler does NOT change its trusted-origin decision: a genuine
// duplicate is accepted, an untrusted or malformed one is still rejected.
//
// The pure normalization rule and the Next.js Server Action regression live in
// `packages/config/test/proxy-compat.test.mjs` (the rule is shared, in
// `@proteus/config`). This file only covers what is Better-Auth-specific.
//
// Run: `pnpm --filter @proteus/auth test` (builds first, then `node --test`).
// Node's built-in `node:test` + `node:assert` and `better-auth` (already a
// dependency of this package) only — no new dependency, no repo-wide test setup.

import test from "node:test";
import assert from "node:assert/strict";

import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";

// The single shared implementation — same module `apps/web/proxy.ts` uses.
import { normalizeProxyCompatRequest } from "@proteus/config";

const TRUSTED = "https://app.example";
const EVIL = "https://evil.example";
const MODE = "cyberpanel-ols";
const URL_SIGN_IN = `${TRUSTED}/api/auth/sign-in/email`;

const auth = betterAuth({
  secret: "test-secret-at-least-32-characters-long-xyz",
  baseURL: TRUSTED, // trustedOrigins defaults to [baseURL] -> only https://app.example is trusted
  emailAndPassword: { enabled: true },
  database: memoryAdapter({ user: [], session: [], account: [], verification: [] }),
  logger: { disabled: true },
});

// Mirrors packages/auth/src/server/handlers.ts POST.
const postWithCompat = (request) => auth.handler(normalizeProxyCompatRequest(request, MODE));
const postWithoutCompat = (request) => auth.handler(request);

async function signInOriginOutcome(handler, origins) {
  const res = await handler(
    new Request(URL_SIGN_IN, {
      method: "POST",
      headers: [
        ["content-type", "application/json"],
        ["cookie", "better-auth.session=x"], // makes Better Auth run its origin check
        ...origins.map((o) => ["origin", o]),
      ],
      body: JSON.stringify({ email: "nobody@app.example", password: "whatever-12345678" }),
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
// Origin accepted -> request proceeds to auth logic; unknown user -> 401.
const isOriginAccepted = (o) => o.status !== 403 && o.code !== "INVALID_ORIGIN";

test("compat DISABLED + duplicated genuine Origin -> still rejected (strict behavior unchanged)", async () => {
  assert.ok(isOriginRejected(await signInOriginOutcome(postWithoutCompat, [TRUSTED, TRUSTED])));
});

test("compat DISABLED + single genuine Origin -> accepted (baseline)", async () => {
  assert.ok(isOriginAccepted(await signInOriginOutcome(postWithoutCompat, [TRUSTED])));
});

test("compat ENABLED + duplicated genuine Origin -> origin check PASSES", async () => {
  assert.ok(isOriginAccepted(await signInOriginOutcome(postWithCompat, [TRUSTED, TRUSTED])));
});

test("compat ENABLED + duplicated EVIL Origin -> still rejected (normalization != trust)", async () => {
  assert.ok(isOriginRejected(await signInOriginOutcome(postWithCompat, [EVIL, EVIL])));
});

test("compat ENABLED + mixed genuine/evil Origin -> still rejected", async () => {
  assert.ok(isOriginRejected(await signInOriginOutcome(postWithCompat, [TRUSTED, EVIL])));
});

test("compat ENABLED + genuinely unparseable duplicated Origin -> still rejected", async () => {
  assert.ok(isOriginRejected(await signInOriginOutcome(postWithCompat, ["null", "null"])));
  assert.ok(
    isOriginRejected(await signInOriginOutcome(postWithCompat, ["http://a b", "http://a b"])),
  );
});

test("compat ENABLED never changes the outcome for a non-collapsible Origin (fail closed = no behavior change)", async () => {
  const nonCollapsible = [
    [TRUSTED, EVIL], // mixed
    [`${TRUSTED}/x`, `${TRUSTED}/x`], // path -> Better Auth parses to a trusted origin and accepts
    [`${TRUSTED}/`, `${TRUSTED}/`], // trailing slash -> same
    [`${TRUSTED}:443`, `${TRUSTED}:443`], // explicit default port
    ["null", "null"],
    ["http://a b", "http://a b"], // whitespace in authority
    ["HTTPS://APP.EXAMPLE", "HTTPS://APP.EXAMPLE"], // case drift
  ];
  for (const origins of nonCollapsible) {
    const withOff = await signInOriginOutcome(postWithoutCompat, origins);
    const withOn = await signInOriginOutcome(postWithCompat, origins);
    assert.deepEqual(
      withOn,
      withOff,
      `compat ON changed the outcome for ${JSON.stringify(origins)}: ${JSON.stringify(withOn)} vs ${JSON.stringify(withOff)}`,
    );
  }
});

test("compat ENABLED + single genuine Origin -> accepted, unchanged", async () => {
  assert.ok(isOriginAccepted(await signInOriginOutcome(postWithCompat, [TRUSTED])));
});

test("compat ENABLED + no Origin, no cookie -> unchanged", async () => {
  const res = await postWithCompat(
    new Request(URL_SIGN_IN, {
      method: "POST",
      headers: [["content-type", "application/json"]],
      body: JSON.stringify({ email: "nobody@app.example", password: "whatever-12345678" }),
    }),
  );
  assert.notEqual(res.status, 403);
});
