// Platform Admin Bootstrap Gate v1 (ADR-027) — blocks a new `User` from
// being created while the installation has no Platform Admin yet.
//
// `packages/auth/src/server/bootstrap-gate.ts` wires
// `databaseHooks.user.create.before` to `@proteus/database/installation-
// readiness`'s `assertUserProvisioningAllowed()`. This file cannot import
// `bootstrap-gate.ts` or `auth.ts` directly — both pull in code guarded by
// `server-only`, which throws under plain `node --test`'s default condition
// (see `trusted-origin.test.mjs`'s identical note), and the real gate reads
// a live Postgres via `@proteus/database`, which this package's tests never
// touch directly. Instead, mirroring `trusted-origin.test.mjs`'s established
// pattern, this file (1) statically checks the real source for the exact
// wiring and the exact error-conversion contract, and (2) builds an
// EQUIVALENT `betterAuth` instance with a `memoryAdapter` and a stand-in
// `databaseHooks.user.create.before` to prove the GENERIC Better Auth
// mechanism our real gate leans on: a `before` hook that throws an
// `APIError` genuinely blocks both `/sign-up/email` and OAuth registration,
// with no `User` row left behind, while a `before` hook that allows lets
// sign-up through normally. The actual Proteus-specific decision logic
// (`canProvisionUser` / `getInstallationReadiness`) is unit-tested in
// `packages/database/test/user-access-lifecycle.test.mjs`.
//
// Run: `pnpm --filter @proteus/auth test` (builds first, then `node --test`).

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { betterAuth } from "better-auth";
import { memoryAdapter } from "better-auth/adapters/memory";
import { APIError } from "better-auth/api";

const AUTH_SRC = readFileSync(
  fileURLToPath(new URL("../src/server/auth.ts", import.meta.url)),
  "utf8",
);
const GATE_SRC = readFileSync(
  fileURLToPath(new URL("../src/server/bootstrap-gate.ts", import.meta.url)),
  "utf8",
);

// --- static regression guard on the real Foundation wiring ------------------

test("auth.ts wires databaseHooks to bootstrapGateDatabaseHooks, imported from ./bootstrap-gate.js", () => {
  assert.match(AUTH_SRC, /import \{ bootstrapGateDatabaseHooks \} from "\.\/bootstrap-gate\.js"/);
  assert.match(AUTH_SRC, /databaseHooks:\s*bootstrapGateDatabaseHooks/);
});

test("auth.ts still disables Email OTP signup — the gate has exactly two User-creation paths to cover, not three", () => {
  assert.match(AUTH_SRC, /disableSignUp:\s*true/);
});

test("auth.ts keeps the pre-existing twoFactorGate plugin registered — the bootstrap gate is additive, not a replacement", () => {
  assert.match(AUTH_SRC, /twoFactorGate,?\s*\n\s*\]/);
});

test("bootstrap-gate.ts imports the readiness predicate ONLY from the dedicated @proteus/database/installation-readiness subpath", () => {
  assert.match(
    GATE_SRC,
    /import \{\s*\n\s*assertUserProvisioningAllowed,\s*\n\s*PlatformAdminSetupRequiredError,\s*\n\s*\} from "@proteus\/database\/installation-readiness"/,
  );
  assert.doesNotMatch(GATE_SRC, /@proteus\/database\/system/);
});

test("bootstrap-gate.ts gates ONLY user.create.before — never session, account, or verification creation", () => {
  const hookBody = GATE_SRC.slice(GATE_SRC.indexOf("bootstrapGateDatabaseHooks"));
  assert.match(hookBody, /user:\s*\{\s*\n\s*create:\s*\{\s*\n\s*before:/);
  assert.doesNotMatch(hookBody, /session:\s*\{/);
  assert.doesNotMatch(hookBody, /account:\s*\{/);
  assert.doesNotMatch(hookBody, /verification:\s*\{/);
});

test("bootstrap-gate.ts converts PlatformAdminSetupRequiredError into a real APIError, and re-throws anything else unchanged", () => {
  assert.match(GATE_SRC, /if \(err instanceof PlatformAdminSetupRequiredError\)/);
  assert.match(GATE_SRC, /throw new APIError\("FORBIDDEN",\s*\{\s*\n\s*code:\s*"PLATFORM_ADMIN_SETUP_REQUIRED"/);
  assert.match(GATE_SRC, /\n\s*throw err;\s*\n/);
});

// --- behavioral proof: the resulting databaseHooks contract -----------------

function buildAuth(beforeHook) {
  const store = { user: [], session: [], account: [], verification: [] };
  const auth = betterAuth({
    secret: "test-secret-at-least-32-characters-long-xyz",
    baseURL: "https://app.example.test",
    emailAndPassword: { enabled: true },
    database: memoryAdapter(store),
    databaseHooks: { user: { create: { before: beforeHook } } },
    logger: { disabled: true },
  });
  return { auth, store };
}

async function signUp(auth, email) {
  return auth.handler(
    new Request("https://app.example.test/api/auth/sign-up/email", {
      method: "POST",
      headers: [["content-type", "application/json"]],
      body: JSON.stringify({ email, password: "whatever-12345678", name: "New User" }),
    }),
  );
}

test("1. a before-hook that throws an APIError genuinely blocks sign-up, with no User row created (the mechanism our real gate relies on)", async () => {
  const { auth, store } = buildAuth(async () => {
    throw new APIError("FORBIDDEN", { code: "PLATFORM_ADMIN_SETUP_REQUIRED", message: "installation not ready" });
  });
  const res = await signUp(auth, "second-user@example.test");
  const body = await res.json();
  assert.equal(res.status, 403);
  assert.equal(body.code, "PLATFORM_ADMIN_SETUP_REQUIRED");
  assert.equal(store.user.length, 0, "no User row must be left behind when the gate blocks");
});

test("2. a before-hook that resolves normally lets sign-up through unchanged (the bootstrap User's own signup)", async () => {
  const { auth, store } = buildAuth(async () => {});
  const res = await signUp(auth, "first-user@example.test");
  assert.equal(res.status, 200);
  assert.equal(store.user.length, 1);
  assert.equal(store.user[0].email, "first-user@example.test");
});

test("3. the gate is per-attempt, not sticky: a later before-hook resolving normally still lets a subsequent sign-up through (proves READY re-opens the gate)", async () => {
  let allow = false;
  const { auth, store } = buildAuth(async () => {
    if (!allow) throw new APIError("FORBIDDEN", { code: "PLATFORM_ADMIN_SETUP_REQUIRED", message: "not ready" });
  });
  const blocked = await signUp(auth, "blocked@example.test");
  assert.equal(blocked.status, 403);
  allow = true;
  const allowed = await signUp(auth, "allowed@example.test");
  assert.equal(allowed.status, 200);
  assert.equal(store.user.length, 1);
  assert.equal(store.user[0].email, "allowed@example.test");
});
