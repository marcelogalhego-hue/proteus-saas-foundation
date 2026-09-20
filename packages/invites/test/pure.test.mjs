// Pure Invites contracts — no DB, no network (ADR-015 §39).

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import {
  INVITE_REASONS,
  InviteError,
  isInviteReason,
  normalizeInviteEmail,
  inviteEmailOriginal,
  emailsMatch,
  looksLikeEmail,
  PROTEUS_INVITE_PERMISSIONS,
  PROTEUS_INVITE_PERMISSION_IDS,
  buildInviteEmailContent,
  INVITE_MAIL_MESSAGES,
} from "../dist/index.js";
import {
  generateInviteToken,
  hashInviteToken,
  inviteHashesEqual,
  INVITE_TOKEN_BYTES,
} from "../dist/server/token.js";

// ---- token ---------------------------------------------------------------

test("generateInviteToken: 256-bit raw token, sha256-hex hash, deterministic hash", () => {
  const a = generateInviteToken();
  const b = generateInviteToken();
  assert.equal(INVITE_TOKEN_BYTES, 32);
  assert.equal(Buffer.from(a.raw, "base64url").length, 32);
  assert.match(a.hash, /^[0-9a-f]{64}$/);
  assert.equal(hashInviteToken(a.raw), a.hash);
  assert.notEqual(a.raw, b.raw);
  assert.notEqual(a.hash, b.hash);
});

test("inviteHashesEqual is length-safe and correct", () => {
  const { raw, hash } = generateInviteToken();
  assert.ok(inviteHashesEqual(hash, hashInviteToken(raw)));
  assert.ok(!inviteHashesEqual(hash, "abc"));
  assert.ok(!inviteHashesEqual(hash, hash.replace(/.$/, hash.endsWith("0") ? "1" : "0")));
});

// ---- email normalization ----------------------------------------------------

test("normalizeInviteEmail: trim -> NFC -> lowercase, NO provider canonicalization", () => {
  assert.equal(normalizeInviteEmail("  Alice@Example.COM \n"), "alice@example.com");
  // dots and plus-addressing are preserved (no Gmail-style canonicalization)
  assert.equal(normalizeInviteEmail("a.b+tag@gmail.com"), "a.b+tag@gmail.com");
  // NFC: composed vs decomposed é must normalize equal
  assert.equal(normalizeInviteEmail("josé@x.com"), normalizeInviteEmail("josé@x.com"));
  assert.equal(inviteEmailOriginal("  Alice@Example.COM  "), "Alice@Example.COM");
});

test("emailsMatch binds a verified address to the normalized invite address", () => {
  assert.ok(emailsMatch("ALICE@Example.com", "alice@example.com"));
  assert.ok(!emailsMatch("bob@example.com", "alice@example.com"));
});

test("looksLikeEmail is a shape guard only", () => {
  assert.ok(looksLikeEmail("a@b.co"));
  assert.ok(!looksLikeEmail("nope"));
});

// ---- reasons --------------------------------------------------------------

test("INVITE_REASONS is a frozen closed set; InviteError carries the reason", () => {
  assert.ok(Object.isFrozen(INVITE_REASONS));
  for (const r of [
    "INVITE_NOT_FOUND_OR_EXPIRED",
    "AUTH_REQUIRED",
    "EMAIL_NOT_VERIFIED",
    "INVITE_EMAIL_MISMATCH",
    "TENANT_NOT_AVAILABLE",
    "INVITE_ROLE_NOT_ASSIGNABLE",
    "ACCEPTANCE_ERROR",
    "ALREADY_ACTIVE_MEMBER",
    "INVITE_RESEND_TOO_SOON",
    "INVITE_NOT_FOUND",
    "INVITE_NOT_REVOCABLE",
    "PLATFORM_ADMIN_SETUP_REQUIRED",
  ]) {
    assert.ok(INVITE_REASONS.includes(r), r);
    assert.ok(isInviteReason(r));
  }
  const e = new InviteError("AUTH_REQUIRED");
  assert.equal(e.name, "InviteError");
  assert.equal(e.reason, "AUTH_REQUIRED");
  assert.ok(e instanceof Error);
});

test("createInvite (ADR-027): the Platform Admin Bootstrap Gate is checked first, before any tenant-scoped read/write", () => {
  const src = readFileSync(
    fileURLToPath(new URL("../src/server/service.ts", import.meta.url)),
    "utf8",
  );
  const createInviteBody = src.slice(src.indexOf("async createInvite(tenant, input) {"));
  const gateIndex = createInviteBody.indexOf("assertUserProvisioningAllowed");
  const firstOtherReadIndex = createInviteBody.indexOf("normalizeInviteEmail");
  assert.ok(gateIndex > 0, "createInvite must call assertUserProvisioningAllowed()");
  assert.ok(gateIndex < firstOtherReadIndex, "the bootstrap gate must run before any other work");
  assert.match(src, /import \{\s*\n\s*assertUserProvisioningAllowed,\s*\n\s*PlatformAdminSetupRequiredError,\s*\n\s*\} from "@proteus\/database\/installation-readiness"/);
});

// ---- permissions --------------------------------------------------------

test("PROTEUS_INVITE_PERMISSIONS is exactly write + read, namespace proteus", () => {
  assert.ok(Object.isFrozen(PROTEUS_INVITE_PERMISSIONS));
  assert.deepEqual([...PROTEUS_INVITE_PERMISSION_IDS].sort(), [
    "proteus.invite.read",
    "proteus.invite.write",
  ]);
  for (const d of PROTEUS_INVITE_PERMISSIONS) assert.equal(d.namespace, "proteus");
});

// ---- mail content ------------------------------------------------------

test("buildInviteEmailContent: en-US + pt-BR, uses caller URL, no product wording", () => {
  const expiresAt = new Date("2026-09-20T12:00:00.000Z");
  const en = buildInviteEmailContent({
    locale: "en-US",
    tenantName: "Acme Air",
    acceptUrl: "https://app.example.com/invite/RAWTOKEN",
    expiresAt,
  });
  assert.ok(en.subject.includes("Acme Air"));
  assert.equal(en.actionUrl, "https://app.example.com/invite/RAWTOKEN");
  assert.ok(en.expiryNote.length > 0 && en.ignoreNote.length > 0);

  const pt = buildInviteEmailContent({
    locale: "pt-BR",
    tenantName: "Acme Air",
    inviterName: "Jordan",
    acceptUrl: "https://app.example.com/invite/RAWTOKEN",
    expiresAt,
  });
  assert.ok(/convidad/i.test(pt.subject));
  assert.ok(pt.intro.includes("Jordan"));

  const blob = JSON.stringify(INVITE_MAIL_MESSAGES) + JSON.stringify(en) + JSON.stringify(pt);
  assert.ok(!/pilotapp/i.test(blob), "no product wording in generic invite copy");
  assert.ok(!blob.includes("RAWTOKEN".toLowerCase())); // token only in the caller-supplied URL, untouched
});

test("the safe barrel does NOT export the server service", async () => {
  const barrel = await import("../dist/index.js");
  assert.equal(barrel.createInviteService, undefined);
  assert.equal(barrel.generateInviteToken, undefined);
});

// ---- invite email branding seam (ADR-028) ------------------------------------

test("buildInviteEmailContent: the app name is a generic input (default = the Foundation identity), and the tenant DISPLAY name is used verbatim", () => {
  const base = {
    locale: "en-US",
    tenantName: "Team Rocket HQ",
    inviterName: "Ana",
    acceptUrl: "https://app.example.test/invite/tok",
    expiresAt: new Date("2030-01-01T00:00:00Z"),
  };
  const generic = buildInviteEmailContent(base);
  assert.match(generic.intro, /Ana invited you to join Team Rocket HQ on Proteus\./);
  assert.match(generic.subject, /Team Rocket HQ/);

  const branded = buildInviteEmailContent({ ...base, appName: "Acme Cloud" });
  assert.match(branded.intro, /on Acme Cloud\./);
  assert.doesNotMatch(JSON.stringify(branded), /Proteus/);

  const pt = buildInviteEmailContent({ ...base, locale: "pt-BR", appName: "Acme Cloud" });
  assert.match(pt.intro, /no Acme Cloud\./);
  assert.match(pt.heading, /Team Rocket HQ/);
});
