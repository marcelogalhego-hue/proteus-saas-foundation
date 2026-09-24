// requirePagePermission + <AccessDenied /> — first slice (option B).
//
//  1. REAL behavior tests of the pure core `lib/page-permission.ts`, loaded by
//     transpiling the actual source with TypeScript's compiler API (same
//     technique as invite-acceptance.test.mjs).
//  2. Source-level wiring assertions for `lib/permissions.ts`, the component,
//     the messages and the documented HTTP-200 limitation.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (rel) => readFileSync(root + rel, "utf8");

async function loadTs(rel) {
  const { outputText } = ts.transpileModule(read(rel), {
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
  });
  return import(`data:text/javascript;base64,${Buffer.from(outputText).toString("base64")}`);
}

const { toPagePermissionResult } = await loadTs("lib/page-permission.ts");

// Stand-ins shaped like @proteus/access's errors.
class FakeAccessDeniedError extends Error {
  constructor(reason, permission) {
    super("denied");
    this.reason = reason;
    this.permission = permission;
  }
}
class FakeAccessError extends Error {}
const isDenied = (e) => e instanceof FakeAccessDeniedError;

// ---------------------------------------------------------------------------
// Behavior
// ---------------------------------------------------------------------------

test("allowed: a check that resolves yields { allowed: true }", async () => {
  assert.deepEqual(await toPagePermissionResult(async () => {}, isDenied), { allowed: true });
});

test("denied: an AccessDeniedError becomes { allowed: false, reason, permission } — never thrown", async () => {
  for (const reason of ["PERMISSION_NOT_GRANTED", "NO_ROLE_ASSIGNMENT"]) {
    const result = await toPagePermissionResult(async () => {
      throw new FakeAccessDeniedError(reason, "acme.pilot.read");
    }, isDenied);
    assert.deepEqual(result, { allowed: false, reason, permission: "acme.pilot.read" });
  }
});

test("deployment fault: a non-denial access error (AccessError) is rethrown unchanged — still a 500", async () => {
  const fault = new FakeAccessError("unregistered permission");
  await assert.rejects(() => toPagePermissionResult(async () => { throw fault; }, isDenied), (e) => e === fault);
});

test("Next.js control flow: a redirect()/notFound()-style throw is rethrown, never swallowed", async () => {
  const redirectLike = Object.assign(new Error("NEXT_REDIRECT"), { digest: "NEXT_REDIRECT;replace;/login;307;" });
  await assert.rejects(() => toPagePermissionResult(async () => { throw redirectLike; }, isDenied), (e) => e === redirectLike);
});

test("unexpected failure: any other error (e.g. DB down) is rethrown unchanged", async () => {
  const boom = new TypeError("connection refused");
  await assert.rejects(() => toPagePermissionResult(async () => { throw boom; }, isDenied), (e) => e === boom);
});

// ---------------------------------------------------------------------------
// Wiring
// ---------------------------------------------------------------------------

test("lib/page-permission.ts has no imports (pure, framework-free core)", () => {
  assert.doesNotMatch(read("lib/page-permission.ts"), /^\s*import\s/m);
});

test("requirePagePermission lives in the canonical lib/permissions.ts seam and delegates to requirePermission, catching ONLY AccessDeniedError", () => {
  const src = read("lib/permissions.ts");
  assert.match(src, /export function requirePagePermission\(input: AuthorizeInput\)/);
  assert.match(src, /\(\) => baseRequirePermission\(input\)/);
  assert.match(src, /\(err\): err is AccessDeniedError => err instanceof AccessDeniedError/);
  assert.match(src, /import \{ AccessDeniedError, PROTEUS_ACCESS_PERMISSIONS \} from "@proteus\/access"/);
});

test("no experimental Next.js auth interrupts are used or enabled", () => {
  for (const rel of ["lib/permissions.ts", "lib/page-permission.ts", "components/access/access-denied.tsx", "next.config.ts"]) {
    const src = read(rel);
    assert.doesNotMatch(src, /\bforbidden\(|\bunauthorized\(|authInterrupts/, rel);
  }
});

test("<AccessDenied /> is translated (accessDenied namespace), generic, and never shows the missing permission", () => {
  const src = read("components/access/access-denied.tsx");
  assert.match(src, /getTranslations\("accessDenied"\)/);
  assert.match(src, /t\("title"\)/);
  assert.match(src, /t\("description"\)/);
  assert.doesNotMatch(src, /permission\s*[}:]/, "must not render or accept the permission id");
  for (const locale of ["en-US", "pt-BR"]) {
    const messages = JSON.parse(read(`messages/${locale}.json`));
    assert.equal(typeof messages.accessDenied?.title, "string", locale);
    assert.equal(typeof messages.accessDenied?.description, "string", locale);
  }
});

test("the HTTP 200 (not 403) limitation is documented in code and in the Product cookbook", () => {
  for (const rel of ["lib/permissions.ts", "lib/page-permission.ts", "components/access/access-denied.tsx"]) {
    assert.match(read(rel), /HTTP 200[\s\S]{0,40}not 403|200, not 403|200 — NOT 403/i, rel);
  }
  const agents = read("AGENTS.md");
  assert.match(agents, /requirePagePermission/);
  assert.match(agents, /HTTP 200, not 403/);
  assert.match(agents, /not a complete HTTP authorization-response solution/);
});
