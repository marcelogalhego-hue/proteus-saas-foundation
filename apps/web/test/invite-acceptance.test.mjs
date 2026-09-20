// Canonical tenant-invite acceptance flow (ADR-028, refining ADR-015).
//
// Two layers, matching apps/web's conventions:
//  1. REAL behavior tests of the two pure helpers that carry the flow —
//     `lib/return-to.ts` (the continuation; open-redirect safety) and
//     `lib/invite-view.ts` (which state the public page renders) — loaded by
//     transpiling the actual source with TypeScript's own compiler API.
//  2. Source-level wiring assertions (no Prisma/auth runner exists in this
//     app) that the flow COMPOSES the existing Invites/Auth capabilities and
//     invents no second system. The acceptance/identity/single-use semantics
//     themselves are proven by the real-DB suite in packages/invites.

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

const { safeReturnTo, withReturnTo, postAuthDestination } = await loadTs("lib/return-to.ts");
const { decideInviteView } = await loadTs("lib/invite-view.ts");

// ---------------------------------------------------------------------------
// Continuation (`?returnTo=`) — real behavior
// ---------------------------------------------------------------------------

test("returnTo: an app-relative invite path is accepted verbatim", () => {
  assert.equal(safeReturnTo("/invite/abc_DEF-123"), "/invite/abc_DEF-123");
  assert.equal(safeReturnTo("/workspace/members?x=1#y"), "/workspace/members?x=1#y");
});

test("returnTo: every open-redirect shape is rejected (fail closed to null)", () => {
  for (const bad of [
    "https://evil.example/x",
    "http://evil.example",
    "//evil.example/x",
    "/\\evil.example",
    "\\evil.example",
    "javascript:alert(1)",
    "data:text/html,x",
    "invite/abc",
    "",
    "/ok\nHeader: injected",
    "/ok\u0000",
    "/" + "a".repeat(600),
    null,
    undefined,
    42,
    ["/invite/abc"],
  ]) {
    assert.equal(safeReturnTo(bad), null, `must reject ${JSON.stringify(bad)}`);
  }
});

test("returnTo: postAuthDestination falls back to '/' and never to an unsafe value", () => {
  assert.equal(postAuthDestination("/invite/tok"), "/invite/tok");
  assert.equal(postAuthDestination("https://evil.example"), "/");
  assert.equal(postAuthDestination(null), "/");
});

test("returnTo: withReturnTo carries only a SAFE continuation (+ extras) across auth pages", () => {
  assert.equal(withReturnTo("/login", "/invite/tok"), "/login?returnTo=%2Finvite%2Ftok");
  assert.equal(
    withReturnTo("/signup", "/invite/tok", { email: "a@b.co" }),
    "/signup?returnTo=%2Finvite%2Ftok&email=a%40b.co",
  );
  assert.equal(withReturnTo("/login", "https://evil.example"), "/login");
  assert.equal(withReturnTo("/verify-email", null), "/verify-email");
});

// ---------------------------------------------------------------------------
// Which state the invite page renders — the whole validation matrix
// ---------------------------------------------------------------------------

test("invite view: invalid / expired / revoked / used / garbage token -> one neutral 'invalid' state, regardless of who is looking", () => {
  // resolveInvite collapses all of these into { usable: false } (ADR-015 §30)
  for (const hasActor of [false, true]) {
    assert.equal(
      decideInviteView({ usable: false, hasActor, emailVerified: true, emailMatches: true }),
      "invalid",
    );
  }
});

test("invite view: valid invite, unauthenticated visitor (new or existing user) -> sign in / create account via existing Auth", () => {
  assert.equal(
    decideInviteView({ usable: true, hasActor: false, emailVerified: false, emailMatches: false }),
    "sign-in-required",
  );
});

test("invite view: valid invite, new user right after signup (matching email, NOT yet verified) -> verify email first", () => {
  assert.equal(
    decideInviteView({ usable: true, hasActor: true, emailVerified: false, emailMatches: true }),
    "verify-email",
  );
});

test("invite view: valid invite, existing verified user with the invited email -> ready to accept", () => {
  assert.equal(
    decideInviteView({ usable: true, hasActor: true, emailVerified: true, emailMatches: true }),
    "ready",
  );
});

test("invite view: authenticated with a DIFFERENT email is denied (verified or not) — never offered acceptance", () => {
  for (const emailVerified of [true, false]) {
    assert.equal(
      decideInviteView({ usable: true, hasActor: true, emailVerified, emailMatches: false }),
      "email-mismatch",
    );
  }
});

// ---------------------------------------------------------------------------
// Wiring: composes the existing capabilities, invents no second system
// ---------------------------------------------------------------------------

const PAGE = "app/(auth)/invite/[token]/page.tsx";
const ACTION = "app/actions/accept-invite.ts";

test("the invite page lives at the canonical /invite/[token] (public auth-layout group) and only composes resolveInvite + existing Auth", () => {
  const src = read(PAGE);
  assert.match(src, /import \{ createInviteService \} from "@proteus\/invites\/server"/);
  assert.match(src, /invites\.resolveInvite\(token\)/);
  assert.match(src, /import \{ getAuthenticatedActor \} from "@proteus\/auth\/server"/);
  assert.match(src, /emailsMatch\(actor\.user\.email, resolved\.invitedEmail\)/);
  assert.match(src, /decideInviteView\(/);
  // login / signup are the EXISTING pages, continued via returnTo
  assert.match(src, /withReturnTo\("\/login", returnTo/);
  assert.match(src, /withReturnTo\("\/signup", returnTo/);
});

test("the invite page keeps the token out of Referer/search indexes, and viewing it never accepts anything", () => {
  const src = read(PAGE);
  assert.match(src, /referrer: "no-referrer"/);
  assert.match(src, /robots: \{ index: false, follow: false \}/);
  assert.doesNotMatch(src, /acceptInvite\(/, "acceptance is an explicit action, never a side effect of rendering the page");
  assert.match(src, /<AcceptInviteButton token=\{token\} \/>/);
});

test("acceptance is a Server Action that re-derives the actor and delegates to the existing acceptInvite — one atomic membership creation, nothing else", () => {
  const src = read(ACTION);
  assert.match(src, /^"use server";/);
  assert.match(src, /getAuthenticatedActor\(await headers\(\)\)/);
  assert.match(src, /invites\.acceptInvite\(\{ rawToken, actor \}\)/);
  assert.match(src, /err instanceof InviteError/);
  // the newly joined tenant is selected through the existing validated seam
  assert.match(src, /import \{ selectTenant \} from "@\/app\/actions\/select-tenant"/);
  assert.match(src, /selectTenant\(tenantId\)/);
  // no second auth/invite system, no direct DB, no membership writes here
  assert.doesNotMatch(src, /@proteus\/database|@prisma\/client|better-auth/);
  assert.doesNotMatch(src, /tenantMembership|roleAssignment/i);
});

test("the continuation is threaded through EVERY existing auth surface (login, signup, email-code, 2FA, OAuth, verify-email, resend)", () => {
  for (const [rel, needle] of [
    ["app/(auth)/login/page.tsx", /safeReturnTo\(rawReturnTo\)/],
    ["app/(auth)/signup/page.tsx", /safeReturnTo\(rawReturnTo\)/],
    ["app/(auth)/login/email-code/page.tsx", /safeReturnTo\(rawReturnTo\)/],
    ["app/(auth)/two-factor/page.tsx", /safeReturnTo\(\(await searchParams\)\.returnTo\)/],
    ["app/(auth)/verify-email/page.tsx", /safeReturnTo\(rawReturnTo\)/],
    ["components/auth/login-form.tsx", /router\.push\(postAuthDestination\(returnTo\)\)/],
    ["components/auth/signup-form.tsx", /callbackURL: withReturnTo\("\/verify-email", returnTo\)/],
    ["components/auth/email-code-form.tsx", /router\.push\(postAuthDestination\(returnTo\)\)/],
    ["components/auth/two-factor-challenge-form.tsx", /router\.push\(postAuthDestination\(returnTo\)\)/],
    ["components/auth/oauth-buttons.tsx", /callbackURL: postAuthDestination\(returnTo\)/],
    ["components/auth/resend-verification-button.tsx", /callbackURL: withReturnTo\("\/verify-email", returnTo\)/],
  ]) {
    assert.match(read(rel), needle, `${rel} must carry the continuation`);
  }
  // password/email-code sign-in that lands on 2FA keeps the continuation too
  assert.match(read("components/auth/login-form.tsx"), /withReturnTo\("\/two-factor", returnTo\)/);
  assert.match(read("components/auth/email-code-form.tsx"), /withReturnTo\("\/two-factor", returnTo\)/);
});

test("after email verification the user continues straight to the invitation; a value that isn't a safe path is never followed", () => {
  const src = read("app/(auth)/verify-email/page.tsx");
  assert.match(src, /if \(returnTo\) \{\s*redirect\(returnTo\);/);
  // every page validates the raw query value server-side before use
  for (const rel of [
    "app/(auth)/login/page.tsx",
    "app/(auth)/signup/page.tsx",
    "app/(auth)/verify-email/page.tsx",
    "app/(auth)/two-factor/page.tsx",
    "app/(auth)/login/email-code/page.tsx",
  ]) {
    assert.match(read(rel), /safeReturnTo\(/, rel);
  }
});

test("the continuation is a query parameter only — no cookie, no localStorage, no Product-owned temporary state", () => {
  for (const rel of [
    "lib/return-to.ts",
    "lib/invite-view.ts",
    PAGE,
    ACTION,
    "components/invite/accept-invite-button.tsx",
    "components/invite/switch-account-button.tsx",
  ]) {
    const src = read(rel);
    assert.doesNotMatch(src, /localStorage|sessionStorage|document\.cookie/, rel);
  }
  assert.doesNotMatch(read("lib/return-to.ts"), /cookies\(/);
});

test("Product domain untouched: no product reference anywhere in the acceptance flow or the mail branding seam", () => {
  for (const rel of [
    PAGE,
    ACTION,
    "lib/return-to.ts",
    "lib/invite-view.ts",
    "components/invite/accept-invite-button.tsx",
    "components/invite/switch-account-button.tsx",
    "app/actions/tenant-invites.ts",
  ]) {
    assert.doesNotMatch(read(rel), /pilotapp/i, rel);
  }
  for (const rel of [
    "../../packages/config/src/mail-brand.ts",
    "../../packages/mail/src/server/brand.ts",
    "../../packages/mail/src/server/template.ts",
    "../../packages/invites/src/mail-content.ts",
  ]) {
    assert.doesNotMatch(read(rel), /pilotapp/i, rel);
  }
});

// ---------------------------------------------------------------------------
// Mail branding + tenant display name (Part B) — wiring
// ---------------------------------------------------------------------------

test("invite emails compose Foundation template + Product brand + tenant DISPLAY name + inviter name + locale", () => {
  const src = read("app/actions/tenant-invites.ts");
  assert.match(src, /const \{ invite, tenantName, rawToken \} = await invites\.createInvite\(tenant, \{\s*email,\s*roleId: requestedRoleId,\s*\}\)/);
  assert.match(src, /tenantName,\n\s+inviterName: actor\.user\.name \?\? undefined,\n\s+appName: brand\.appName,/);
  assert.match(src, /renderTransactionalEmail\(content, brand\)/);
  assert.match(src, /acceptUrl = `\$\{brand\.baseUrl\}\/invite\/\$\{rawToken\}`/);
  // the slug is never what the email says
  assert.doesNotMatch(src, /tenantName:\s*tenant\.tenantSlug/);
  assert.doesNotMatch(src, /getAuthEnv/);
});

test("Foundation auth emails use the same Product brand seam (one identity across every transactional email)", () => {
  const src = read("../../packages/auth/src/server/mail.ts");
  assert.equal((src.match(/getMailBrand\(\)/g) ?? []).length, 3);
});
