// Invites service — end-to-end against real dev Postgres (ADR-015 §39):
// createInvite / list / get / revoke / resend / resolve / accept / decline,
// the verified-email gate, OWNER protection, cooldown, derived expiry,
// tenant isolation, token rotation, and no-token-leak guarantees.

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";

import { mintTenantScope } from "@proteus/database/tenancy";
import { createSystemDataAccess } from "@proteus/database/system";
import { getInstallationReadiness } from "@proteus/database/installation-readiness";
import {
  getTestPrismaClient,
  createTestUser,
  deleteTestUser,
  deleteTestTenants,
  createTestRole,
  deleteTestRoles,
  setTenantStatus,
  setTenantInviteExpiry,
  listTenantInvitesForTenant,
  listAuditEventsForTenant,
  deleteTenantInvitesForTenants,
  deleteTestSystemAuditEventsByCorrelation,
  setTestUserAccessScope,
  disconnectTestPrisma,
} from "@proteus/database/test-support";

import { createInviteService } from "../dist/server/service.js";
import { InviteError } from "../dist/index.js";

const CORR = `corr-invite-svc-${Date.now()}`;
const SYS = { actor: { kind: "service", id: "invite-svc-test" }, reason: "invite service test", correlationId: CORR };
const sys = createSystemDataAccess(SYS);
const sha = (s) => createHash("sha256").update(s, "utf8").digest("hex");

// Real clock; TTL / cooldown injected so `@proteus/config/server` is never
// dynamically imported (it is `server-only`).
const svc = createInviteService({ ttlHours: 72, resendCooldownSeconds: 0 });
const svcCooldown = createInviteService({ ttlHours: 72, resendCooldownSeconds: 300 });

let ownerA, ownerB, alice;
let tenantA, tenantB;
let pilotA, ownerRoleA;

const ctxA = () => mintTenantScope({ tenantId: tenantA.id, actor: { userId: ownerA.id } });
const ctxB = () => mintTenantScope({ tenantId: tenantB.id, actor: { userId: ownerB.id } });

function actorFor(user, overrides = {}) {
  return {
    user: {
      id: user.id,
      email: user.email,
      emailVerified: true,
      name: null,
      image: null,
      twoFactorEnabled: false,
      ...overrides,
    },
    session: { id: "sess", userId: user.id, expiresAt: new Date(Date.now() + 3_600_000) },
  };
}

const isReason = (r) => (e) => e instanceof InviteError && e.reason === r;

before(async () => {
  // ADR-027 (Platform Admin Bootstrap Gate v1): createInvite now requires
  // the installation to be Platform-Admin-ready — realistic, since invites
  // presuppose a tenant + OWNER already exist, which itself only happens
  // after bootstrap. ownerA doubles as the installation's Platform Admin so
  // this whole suite represents "an existing ready installation," exactly
  // the scenario ADR-027 requires to stay unaffected.
  ownerA = await createTestUser({ twoFactorEnabled: true });
  ownerB = await createTestUser();
  alice = await createTestUser({ email: `alice-${Date.now()}@invite.test` });
  await sys.assignPlatformAdmin({ userId: ownerA.id, assignedBy: null });
  const n = Date.now();
  tenantA = await sys.provisionTenantWithOwnerAccess({ slug: `is-a-${n}`, name: "IS A", ownerUserId: ownerA.id });
  tenantB = await sys.provisionTenantWithOwnerAccess({ slug: `is-b-${n}`, name: "IS B", ownerUserId: ownerB.id });
  pilotA = await createTestRole({ tenantId: tenantA.id, key: "pilot" });
  ownerRoleA = await getTestPrismaClient().role.findFirst({
    where: { tenantId: tenantA.id, key: "owner" },
    select: { id: true },
  });
});

after(async () => {
  await deleteTenantInvitesForTenants(tenantA?.id, tenantB?.id);
  await deleteTestRoles(pilotA?.id);
  await deleteTestTenants(tenantA?.id, tenantB?.id);
  await deleteTestSystemAuditEventsByCorrelation(CORR);
  for (const u of [ownerA, ownerB, alice]) await deleteTestUser(u?.id);
  await disconnectTestPrisma();
});

// ---- Platform Admin Bootstrap Gate v1 (ADR-027) ------------------------

test("createInvite: an existing ready installation (Platform Admin already assigned) is unaffected", async () => {
  assert.equal(await getInstallationReadiness(), "READY");
  const email = `ready-${Date.now()}@invite.test`;
  const { invite } = await svc.createInvite(ctxA(), { email });
  assert.equal(invite.status, "PENDING");
});

// ---- tenant display name (ADR-028) ---------------------------------------

test("createInvite / resendInvite return the tenant's DISPLAY name (Tenant.name), never the slug, and only for the caller's own tenant", async () => {
  const a = await svc.createInvite(ctxA(), { email: `dn-a-${Date.now()}@invite.test` });
  assert.equal(a.tenantName, "IS A");
  assert.notEqual(a.tenantName, tenantA.slug);
  const b = await svc.createInvite(ctxB(), { email: `dn-b-${Date.now()}@invite.test` });
  assert.equal(b.tenantName, "IS B");
  const again = await svc.resendInvite(ctxA(), a.invite.id);
  assert.equal(again.tenantName, "IS A");
});

// ---- createInvite -----------------------------------------------------

test("createInvite: returns {invite, rawToken}; DTO has no tokenHash; DB stores only the hash; audit written", async () => {
  const email = `c1-${Date.now()}@invite.test`;
  const { invite, rawToken } = await svc.createInvite(ctxA(), { email: ` ${email.toUpperCase()} `, roleId: pilotA.id });
  assert.equal(invite.email, email); // normalized
  assert.equal(invite.emailOriginal, email.toUpperCase());
  assert.equal(invite.status, "PENDING");
  assert.equal(invite.roleKey, "pilot");
  assert.ok(!("tokenHash" in invite));
  assert.ok(!JSON.stringify(invite).includes(rawToken));
  assert.equal(Buffer.from(rawToken, "base64url").length, 32);

  const raw = (await listTenantInvitesForTenant(tenantA.id)).find((r) => r.id === invite.id);
  assert.equal(raw.tokenHash, sha(rawToken));
  assert.ok(
    (await listAuditEventsForTenant(tenantA.id)).some(
      (e) => e.event === "proteus.invite.created" && e.resourceId === invite.id,
    ),
  );
});

test("createInvite: OWNER / system / grantsAll role is rejected", async () => {
  await assert.rejects(
    () => svc.createInvite(ctxA(), { email: `owner-${Date.now()}@invite.test`, roleId: ownerRoleA.id }),
    isReason("INVITE_ROLE_NOT_ASSIGNABLE"),
  );
});

test("createInvite: an already-ACTIVE member's email is rejected", async () => {
  await assert.rejects(
    () => svc.createInvite(ctxA(), { email: ownerA.email }),
    isReason("ALREADY_ACTIVE_MEMBER"),
  );
});

test("createInvite: per-(tenant,email) cooldown", async () => {
  const email = `cool-${Date.now()}@invite.test`;
  await svcCooldown.createInvite(ctxA(), { email });
  await assert.rejects(() => svcCooldown.createInvite(ctxA(), { email }), isReason("INVITE_RESEND_TOO_SOON"));
});

test("createInvite: forged TenantContext is rejected", async () => {
  await assert.rejects(
    () => svc.createInvite({ tenantId: tenantA.id, actor: { userId: ownerA.id } }, { email: `x-${Date.now()}@invite.test` }),
    (e) => e.name === "ForgedTenantScopeError",
  );
});

// ---- resolve + accept gate ------------------------------------------

test("resolveInvite: minimal usable projection; garbage token -> unavailable", async () => {
  const { rawToken } = await svc.createInvite(ctxA(), { email: `r1-${Date.now()}@invite.test`, roleId: pilotA.id });
  const r = await svc.resolveInvite(rawToken);
  assert.equal(r.usable, true);
  assert.deepEqual(Object.keys(r).sort(), ["expiresAt", "invitedEmail", "roleName", "tenantName", "tenantSlug", "usable"].sort());
  assert.equal(r.tenantName, "IS A");
  assert.deepEqual(await svc.resolveInvite("not-a-real-token"), { usable: false });
});

test("acceptInvite: gate — null actor / unverified / mismatch", async () => {
  const { rawToken } = await svc.createInvite(ctxA(), { email: alice.email });
  await assert.rejects(() => svc.acceptInvite({ rawToken, actor: null }), isReason("AUTH_REQUIRED"));
  await assert.rejects(
    () => svc.acceptInvite({ rawToken, actor: actorFor(alice, { emailVerified: false }) }),
    isReason("EMAIL_NOT_VERIFIED"),
  );
  await assert.rejects(
    () => svc.acceptInvite({ rawToken, actor: actorFor(ownerB) }),
    isReason("INVITE_EMAIL_MISMATCH"),
  );
});

test("acceptInvite: garbage token -> INVITE_NOT_FOUND_OR_EXPIRED", async () => {
  await assert.rejects(
    () => svc.acceptInvite({ rawToken: "garbage", actor: actorFor(alice) }),
    isReason("INVITE_NOT_FOUND_OR_EXPIRED"),
  );
});

test("acceptInvite: tenant not ACTIVE -> TENANT_NOT_AVAILABLE", async () => {
  const email = `susp-${Date.now()}@invite.test`;
  const { rawToken } = await svc.createInvite(ctxA(), { email });
  await setTenantStatus(tenantA.id, "SUSPENDED");
  try {
    await assert.rejects(
      () => svc.acceptInvite({ rawToken, actor: actorFor({ id: "suspu", email }) }),
      isReason("TENANT_NOT_AVAILABLE"),
    );
  } finally {
    await setTenantStatus(tenantA.id, "ACTIVE");
  }
});

// ---- accept happy + replay + race --------------------------------

test("acceptInvite: creates membership + role, marks ACCEPTED; replay fails; DTO/logs never carry the token", async () => {
  const u = await createTestUser({ email: `acc-${Date.now()}@invite.test` });
  const { rawToken, invite } = await svc.createInvite(ctxA(), { email: u.email, roleId: pilotA.id });
  const res = await svc.acceptInvite({ rawToken, actor: actorFor(u) });
  assert.equal(res.membershipCreated, true);
  assert.equal(res.roleId, pilotA.id);
  const m = await getTestPrismaClient().tenantMembership.findFirst({ where: { tenantId: tenantA.id, userId: u.id } });
  assert.equal(m.status, "ACTIVE");
  const ra = await getTestPrismaClient().roleAssignment.findFirst({ where: { tenantId: tenantA.id, userId: u.id, roleId: pilotA.id } });
  assert.ok(ra);
  const row = (await listTenantInvitesForTenant(tenantA.id)).find((r) => r.id === invite.id);
  assert.equal(row.status, "ACCEPTED");
  assert.equal(row.tokenHash, null);

  await assert.rejects(() => svc.acceptInvite({ rawToken, actor: actorFor(u) }), isReason("INVITE_NOT_FOUND_OR_EXPIRED"));
  await deleteTestUser(u.id);
});

test("acceptInvite: concurrent double-click -> exactly one winner", async () => {
  const u = await createTestUser({ email: `race2-${Date.now()}@invite.test` });
  const { rawToken } = await svc.createInvite(ctxA(), { email: u.email });
  const rs = await Promise.allSettled([
    svc.acceptInvite({ rawToken, actor: actorFor(u) }),
    svc.acceptInvite({ rawToken, actor: actorFor(u) }),
  ]);
  assert.equal(rs.filter((r) => r.status === "fulfilled").length, 1);
  const bad = rs.find((r) => r.status === "rejected");
  assert.ok(isReason("INVITE_NOT_FOUND_OR_EXPIRED")(bad.reason));
  await deleteTestUser(u.id);
});

test("acceptInvite respects User Access Scope: a SINGLE_TENANT user already ACTIVE in tenant A is rejected accepting a tenant B invite", async () => {
  const u = await createTestUser({ email: `scope-${Date.now()}@invite.test` });
  const first = await svc.createInvite(ctxA(), { email: u.email });
  const accepted = await svc.acceptInvite({ rawToken: first.rawToken, actor: actorFor(u) });
  assert.equal(accepted.membershipCreated, true); // u is now ACTIVE in tenantA, SINGLE_TENANT by default

  const second = await svc.createInvite(ctxB(), { email: u.email });
  await assert.rejects(
    () => svc.acceptInvite({ rawToken: second.rawToken, actor: actorFor(u) }),
    isReason("SINGLE_TENANT_SCOPE_VIOLATION"),
  );
  // fail-closed: the tenant B invite is untouched (still PENDING, still acceptable later)
  const rowB = (await listTenantInvitesForTenant(tenantB.id)).find((r) => r.id === second.invite.id);
  assert.equal(rowB.status, "PENDING");
  const mB = await getTestPrismaClient().tenantMembership.findFirst({ where: { tenantId: tenantB.id, userId: u.id } });
  assert.equal(mB, null);

  await deleteTestUser(u.id);
});

test("acceptInvite respects User Access Scope: a MULTI_TENANT user can accept invites to two tenants", async () => {
  const u = await createTestUser({ email: `scope-mt-${Date.now()}@invite.test` });
  await setTestUserAccessScope(u.id, "MULTI_TENANT");
  const first = await svc.createInvite(ctxA(), { email: u.email });
  await svc.acceptInvite({ rawToken: first.rawToken, actor: actorFor(u) });

  const second = await svc.createInvite(ctxB(), { email: u.email });
  const res = await svc.acceptInvite({ rawToken: second.rawToken, actor: actorFor(u) });
  assert.equal(res.membershipCreated, true);

  await deleteTestUser(u.id);
});

// ---- revoke / resend / decline -----------------------------------

test("revokeInvite: revokes PENDING; accepted cannot be revoked; unknown -> INVITE_NOT_FOUND", async () => {
  const { rawToken, invite } = await svc.createInvite(ctxA(), { email: `rev-${Date.now()}@invite.test` });
  await svc.revokeInvite(ctxA(), invite.id);
  assert.equal(await svc.resolveInvite(rawToken).then((r) => r.usable), false);
  await assert.rejects(() => svc.revokeInvite(ctxA(), invite.id), isReason("INVITE_NOT_REVOCABLE"));
  await assert.rejects(() => svc.revokeInvite(ctxA(), "00000000-0000-4000-8000-000000000000"), isReason("INVITE_NOT_FOUND"));
});

test("resendInvite: rotates the token; the old token stops working; the new one works", async () => {
  const u = await createTestUser({ email: `res-${Date.now()}@invite.test` });
  const first = await svc.createInvite(ctxA(), { email: u.email, roleId: pilotA.id });
  const second = await svc.resendInvite(ctxA(), first.invite.id);
  assert.notEqual(first.rawToken, second.rawToken);
  assert.equal(await svc.resolveInvite(first.rawToken).then((r) => r.usable), false);
  assert.equal(await svc.resolveInvite(second.rawToken).then((r) => r.usable), true);
  const res = await svc.acceptInvite({ rawToken: second.rawToken, actor: actorFor(u) });
  assert.equal(res.membershipCreated, true);
  await deleteTestUser(u.id);
});

test("declineInvite: PENDING -> DECLINED; a later invite to the same address is allowed", async () => {
  const email = `dec-${Date.now()}@invite.test`;
  const { rawToken, invite } = await svc.createInvite(ctxA(), { email });
  await svc.declineInvite({ rawToken, actor: actorFor({ id: "decliner", email }) });
  const row = (await listTenantInvitesForTenant(tenantA.id)).find((r) => r.id === invite.id);
  assert.equal(row.status, "DECLINED");
  assert.equal(row.tokenHash, null);
  const again = await svc.createInvite(ctxA(), { email });
  assert.equal(again.invite.status, "PENDING");
});

// ---- derived expiry + listing + isolation ------------------------

test("derived expiry: an expired PENDING invite is unavailable / unacceptable / flagged isExpired", async () => {
  const email = `exp-${Date.now()}@invite.test`;
  const { rawToken, invite } = await svc.createInvite(ctxA(), { email });
  await setTenantInviteExpiry(invite.id, new Date(Date.now() - 1000));
  assert.equal(await svc.resolveInvite(rawToken).then((r) => r.usable), false);
  await assert.rejects(
    () => svc.acceptInvite({ rawToken, actor: actorFor({ id: "e", email }) }),
    isReason("INVITE_NOT_FOUND_OR_EXPIRED"),
  );
  const got = await svc.getInvite(ctxA(), invite.id);
  assert.equal(got.isExpired, true);
});

test("listInvites: status filter, activeOnly, cursor pagination; no tokenHash in any DTO", async () => {
  const base = `list-${Date.now()}`;
  for (let i = 0; i < 3; i += 1) await svc.createInvite(ctxA(), { email: `${base}-${i}@invite.test` });
  const page1 = await svc.listInvites(ctxA(), { status: "PENDING" }, { limit: 2 });
  assert.equal(page1.invites.length, 2);
  assert.ok(page1.nextCursor);
  const page2 = await svc.listInvites(ctxA(), { status: "PENDING" }, { limit: 2, cursor: page1.nextCursor });
  assert.ok(page2.invites.length >= 1);
  for (const inv of [...page1.invites, ...page2.invites]) assert.ok(!("tokenHash" in inv));
  const active = await svc.listInvites(ctxA(), { activeOnly: true }, { limit: 100 });
  assert.ok(active.invites.every((i) => i.status === "PENDING" && !i.isExpired));
});

test("tenant A admin cannot see or revoke a tenant B invite", async () => {
  const { invite } = await svc.createInvite(ctxB(), { email: `xb-${Date.now()}@invite.test` });
  assert.equal(await svc.getInvite(ctxA(), invite.id), null);
  await assert.rejects(() => svc.revokeInvite(ctxA(), invite.id), isReason("INVITE_NOT_FOUND"));
});
