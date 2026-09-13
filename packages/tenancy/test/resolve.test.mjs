// Tenant resolution pipeline — positive + fail-closed negative paths
// (ADR-003, ADR-011 §18, §23). Integration: real dev Postgres.

import test, { before, after } from "node:test";
import assert from "node:assert/strict";

import { randomUUID } from "node:crypto";

import {
  resolveTenantContextForActor,
  resolveTenantContextForRequest,
  validateTenantSelection,
  readActiveTenantCandidate,
  ACTIVE_TENANT_COOKIE_NAME,
} from "../dist/resolve.js";
import { provisionTenant } from "../dist/provision.js";
import { isTenantScope } from "@proteus/database/tenancy";
import { createSystemDataAccess } from "@proteus/database/system";
import {
  createTestUser,
  deleteTestUser,
  deleteTestTenants,
  deleteTestSystemAuditEventsByCorrelation,
  addTestMembership,
  setTenantStatus,
  setMembershipStatus,
  setTestUserAccessScope,
  setTestUserTwoFactorEnabled,
  disconnectTestPrisma,
} from "@proteus/database/test-support";

const SYS = { actor: { kind: "service", id: "resolve-test" }, reason: "resolve test", correlationId: "corr-res" };

// fixtures
//
//  uMain   -> member of tA only (also gets a REVOKED-then-restored role in a few
//             single-shot tests); used for the "one membership" auto-resolve path.
//  uMulti  -> ACTIVE member of BOTH tA and tC (selection-required path).
//  uConc   -> member of tC only (concurrency path).
//  uNone   -> zero memberships.
//  uOther  -> zero memberships (non-member / spoof path).
//  uInact  -> ACTIVE member of tPending / tSuspended / tArchived only, so the
//             tenant status — not the membership — is the sole reason for denial.
let uMain, uMulti, uNone, uOther, uConc, uInact, uAdmin;
let tA, tC, tPending, tSuspended, tArchived;

before(async () => {
  uMain = await createTestUser();
  uMulti = await createTestUser();
  uNone = await createTestUser();
  uOther = await createTestUser();
  uConc = await createTestUser();
  uAdmin = await createTestUser({ twoFactorEnabled: true });
  uInact = await createTestUser();
  const n = Date.now();

  tA = await provisionTenant({ slug: `res-a-${n}`, name: "Res A", ownerUserId: uMain.id, system: SYS });
  tC = await provisionTenant({ slug: `res-c-${n}`, name: "Res C", ownerUserId: uMulti.id, system: SYS });
  await addTestMembership(tA.id, uMulti.id); // uMulti is in BOTH tA and tC
  await addTestMembership(tC.id, uConc.id); // uConc is in tC only

  // `uInact` owns THREE tenants below — User Access Lifecycle v1 defaults
  // every user to SINGLE_TENANT, which would reject the 2nd/3rd provisioning
  // call.
  await setTestUserAccessScope(uInact.id, "MULTI_TENANT");
  tPending = await provisionTenant({ slug: `res-p-${n}`, name: "Res P", ownerUserId: uInact.id, system: SYS });
  await setTenantStatus(tPending.id, "PENDING");
  tSuspended = await provisionTenant({ slug: `res-s-${n}`, name: "Res S", ownerUserId: uInact.id, system: SYS });
  await setTenantStatus(tSuspended.id, "SUSPENDED");
  tArchived = await provisionTenant({ slug: `res-r-${n}`, name: "Res R", ownerUserId: uInact.id, system: SYS });
  await setTenantStatus(tArchived.id, "ARCHIVED");

  // Platform Admin Semantics v1 — uAdmin holds NO membership anywhere; the
  // override below is the only thing that can ever resolve a tenant for them.
  await createSystemDataAccess(SYS).assignPlatformAdmin({ userId: uAdmin.id, assignedBy: null });
});

after(async () => {
  await deleteTestTenants(tA?.id, tC?.id, tPending?.id, tSuspended?.id, tArchived?.id);
  await deleteTestSystemAuditEventsByCorrelation(SYS.correlationId);
  for (const u of [uMain, uMulti, uNone, uOther, uConc, uInact, uAdmin]) await deleteTestUser(u?.id);
  await disconnectTestPrisma();
});

// --------------------------------------------------------------------------

test("VALID: explicit selector + ACTIVE tenant + ACTIVE membership -> immutable TenantContext", async () => {
  const r = await resolveTenantContextForActor({ userId: uMain.id }, { tenantId: tA.id });
  assert.equal(r.ok, true);
  assert.equal(r.context.tenantId, tA.id);
  assert.equal(r.context.tenantSlug, tA.slug);
  assert.equal(r.context.tenantStatus, "ACTIVE");
  assert.equal(r.context.actor.userId, uMain.id);
  assert.equal(r.context.membership.status, "ACTIVE");
  assert.ok(r.context.membership.joinedAt instanceof Date);
  assert.equal(r.context.accessBasis, "TENANT_MEMBERSHIP");
  assert.ok(r.context.resolvedAt instanceof Date);
  assert.ok(Object.isFrozen(r.context));
  assert.equal(isTenantScope(r.context), true);
});

test("SINGLE-MEMBERSHIP AUTO-RESOLVE: one ACTIVE membership + no selector -> resolves it", async () => {
  const r = await resolveTenantContextForActor({ userId: uMain.id });
  assert.equal(r.ok, true);
  assert.equal(r.context.tenantId, tA.id);
});

test("MULTIPLE MEMBERSHIPS + no selector -> TENANT_SELECTION_REQUIRED (never guesses)", async () => {
  const r = await resolveTenantContextForActor({ userId: uMulti.id });
  assert.deepEqual(r, { ok: false, reason: "TENANT_SELECTION_REQUIRED" });
});

test("MULTIPLE MEMBERSHIPS + explicit selector -> resolves the selected one", async () => {
  const r = await resolveTenantContextForActor({ userId: uMulti.id }, { tenantId: tC.id });
  assert.equal(r.ok, true);
  assert.equal(r.context.tenantId, tC.id);
});

test("NO SESSION -> NOT_AUTHENTICATED", async () => {
  const r = await resolveTenantContextForRequest({ actor: null, cookieHeader: null });
  assert.deepEqual(r, { ok: false, reason: "NOT_AUTHENTICATED" });
});

test("NO MEMBERSHIPS + no selector -> NO_TENANT_MEMBERSHIP", async () => {
  const r = await resolveTenantContextForActor({ userId: uNone.id });
  assert.deepEqual(r, { ok: false, reason: "NO_TENANT_MEMBERSHIP" });
});

test("UNKNOWN TENANT selector -> TENANT_NOT_FOUND", async () => {
  const r = await resolveTenantContextForActor({ userId: uMain.id }, { tenantId: randomUUID() });
  assert.deepEqual(r, { ok: false, reason: "TENANT_NOT_FOUND" });
});

test("INVALID SELECTOR (not a UUID) -> INVALID_TENANT_SELECTOR", async () => {
  const r = await resolveTenantContextForActor({ userId: uMain.id }, { tenantId: "totally-not-a-uuid" });
  assert.deepEqual(r, { ok: false, reason: "INVALID_TENANT_SELECTOR" });
});

for (const [label, getT] of [
  ["PENDING", () => tPending],
  ["SUSPENDED", () => tSuspended],
  ["ARCHIVED", () => tArchived],
]) {
  test(`${label} TENANT (actor IS a member) -> TENANT_INACTIVE`, async () => {
    const r = await resolveTenantContextForActor({ userId: uInact.id }, { tenantId: getT().id });
    assert.deepEqual(r, { ok: false, reason: "TENANT_INACTIVE" });
  });
}

test("REVOKED MEMBERSHIP -> NOT_A_TENANT_MEMBER", async () => {
  const victim = await createTestUser();
  try {
    await addTestMembership(tA.id, victim.id, "ACTIVE");
    await setMembershipStatus(tA.id, victim.id, "REVOKED");
    const r = await resolveTenantContextForActor({ userId: victim.id }, { tenantId: tA.id });
    assert.deepEqual(r, { ok: false, reason: "NOT_A_TENANT_MEMBER" });
  } finally {
    await deleteTestUser(victim.id);
  }
});

test("USER NOT A MEMBER of the selected (valid, ACTIVE) tenant -> NOT_A_TENANT_MEMBER", async () => {
  const r = await resolveTenantContextForActor({ userId: uOther.id }, { tenantId: tA.id });
  assert.deepEqual(r, { ok: false, reason: "NOT_A_TENANT_MEMBER" });
});

test("SPOOFED active-tenant cookie: candidate for a tenant the actor is NOT in -> fail closed", async () => {
  const r = await resolveTenantContextForRequest({
    actor: { userId: uOther.id },
    cookieHeader: `theme=dark; ${ACTIVE_TENANT_COOKIE_NAME}=${tA.id}; x=y`,
  });
  assert.deepEqual(r, { ok: false, reason: "NOT_A_TENANT_MEMBER" });
});

test("cookie candidate is honoured for a legitimate member", async () => {
  const r = await resolveTenantContextForRequest({
    actor: { userId: uMulti.id },
    cookieHeader: `${ACTIVE_TENANT_COOKIE_NAME}=${tC.id}`,
  });
  assert.equal(r.ok, true);
  assert.equal(r.context.tenantId, tC.id);
});

test("FORGED TenantContext: a hand-made object is not a valid scope; a resolved one is", async () => {
  assert.equal(isTenantScope({ tenantId: tA.id, tenantSlug: tA.slug }), false);
  const r = await resolveTenantContextForActor({ userId: uMain.id }, { tenantId: tA.id });
  assert.equal(r.ok, true);
  assert.equal(isTenantScope(r.context), true);
  assert.equal(isTenantScope({ ...r.context }), false); // brand does not survive a spread
});

test("CONCURRENT resolutions for different (actor, tenant) pairs do not leak context", async () => {
  const runs = [];
  for (let i = 0; i < 20; i += 1) {
    runs.push(resolveTenantContextForActor({ userId: uMain.id }, { tenantId: tA.id }));
    runs.push(resolveTenantContextForActor({ userId: uConc.id }, { tenantId: tC.id }));
  }
  const results = await Promise.all(runs);
  results.forEach((r, i) => {
    assert.equal(r.ok, true);
    if (i % 2 === 0) {
      assert.equal(r.context.tenantId, tA.id);
      assert.equal(r.context.actor.userId, uMain.id);
    } else {
      assert.equal(r.context.tenantId, tC.id);
      assert.equal(r.context.actor.userId, uConc.id);
    }
  });
});

test("validateTenantSelection: member -> ok; non-member -> NOT_A_TENANT_MEMBER; inactive -> TENANT_INACTIVE", async () => {
  assert.deepEqual(await validateTenantSelection({ actor: { userId: uMain.id }, tenantId: tA.id }), {
    ok: true,
    tenantId: tA.id,
  });
  assert.deepEqual(await validateTenantSelection({ actor: { userId: uOther.id }, tenantId: tA.id }), {
    ok: false,
    reason: "NOT_A_TENANT_MEMBER",
  });
  assert.deepEqual(
    await validateTenantSelection({ actor: { userId: uInact.id }, tenantId: tSuspended.id }),
    { ok: false, reason: "TENANT_INACTIVE" },
  );
  assert.deepEqual(
    await validateTenantSelection({ actor: { userId: uMain.id }, tenantId: "nope" }),
    { ok: false, reason: "INVALID_TENANT_SELECTOR" },
  );
});

// --------------------------------------------------------------------------
// Platform Admin Semantics v1 — cross-tenant override
// --------------------------------------------------------------------------

test("PLATFORM ADMIN OVERRIDE: 2FA-verified Platform Admin resolves a tenant they hold NO membership in", async () => {
  const r = await resolveTenantContextForActor({ userId: uAdmin.id }, { tenantId: tA.id });
  assert.equal(r.ok, true);
  assert.equal(r.context.tenantId, tA.id);
  assert.equal(r.context.membership, null);
  assert.equal(r.context.accessBasis, "PLATFORM_ADMIN_OVERRIDE");
  assert.equal(isTenantScope(r.context), true);
});

test("PLATFORM ADMIN OVERRIDE: still requires an explicit selector — no auto-resolve across every tenant", async () => {
  const r = await resolveTenantContextForActor({ userId: uAdmin.id });
  assert.deepEqual(r, { ok: false, reason: "NO_TENANT_MEMBERSHIP" });
});

test("PLATFORM ADMIN OVERRIDE: still fails closed on an INACTIVE tenant (v1 does not extend the override there)", async () => {
  const r = await resolveTenantContextForActor({ userId: uAdmin.id }, { tenantId: tSuspended.id });
  assert.deepEqual(r, { ok: false, reason: "TENANT_INACTIVE" });
});

test("PLATFORM ADMIN OVERRIDE: does NOT apply once 2FA is disabled — fails closed like any other non-member", async () => {
  await setTestUserTwoFactorEnabled(uAdmin.id, false);
  try {
    const r = await resolveTenantContextForActor({ userId: uAdmin.id }, { tenantId: tA.id });
    assert.deepEqual(r, { ok: false, reason: "NOT_A_TENANT_MEMBER" });
  } finally {
    await setTestUserTwoFactorEnabled(uAdmin.id, true);
  }
});

test("validateTenantSelection: PLATFORM ADMIN OVERRIDE selects a tenant with no membership; denied once 2FA is off", async () => {
  assert.deepEqual(await validateTenantSelection({ actor: { userId: uAdmin.id }, tenantId: tA.id }), {
    ok: true,
    tenantId: tA.id,
  });
  await setTestUserTwoFactorEnabled(uAdmin.id, false);
  try {
    assert.deepEqual(await validateTenantSelection({ actor: { userId: uAdmin.id }, tenantId: tA.id }), {
      ok: false,
      reason: "NOT_A_TENANT_MEMBER",
    });
  } finally {
    await setTestUserTwoFactorEnabled(uAdmin.id, true);
  }
});

test("readActiveTenantCandidate: parses the cookie, or returns undefined", () => {
  assert.equal(
    readActiveTenantCandidate(`a=1; ${ACTIVE_TENANT_COOKIE_NAME}=abc-123 ; b=2`),
    "abc-123",
  );
  assert.equal(readActiveTenantCandidate("a=1; b=2"), undefined);
  assert.equal(readActiveTenantCandidate(null), undefined);
});
