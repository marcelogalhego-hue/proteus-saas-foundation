// TenantInvite persistence — tenant isolation, forged-scope rejection, OWNER
// protection, cross-tenant role safety, atomic acceptance / rollback / race,
// derived expiry, decline, token-hash lifecycle, minimal control-plane lookup
// (ADR-015 §39). Integration: real dev Postgres.

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";

import { mintTenantScope } from "../dist/tenant-scope.js";
import { createSystemDataAccess } from "../dist/system.js";
import {
  createTenantInviteRepository,
  resolveInviteByTokenHash,
  acceptTenantInviteTx,
  declineTenantInviteTx,
  expireStaleInviteTokensTx,
  newId,
  InviteRoleNotAssignableError,
  InviteNotAcceptableError,
  InviteNotDeclinableError,
} from "../dist/invites-store.js";
import {
  getTestPrismaClient,
  createTestUser,
  deleteTestUser,
  deleteTestTenants,
  createTestRole,
  setRoleGrantsAll,
  deleteTestRoles,
  listTenantInvitesForTenant,
  getTenantInviteById,
  setTenantInviteExpiry,
  deleteTenantInvitesForTenants,
  addTestMembership,
  getMembership,
  listRoleAssignments,
  listAuditEventsForTenant,
  deleteTestSystemAuditEventsByCorrelation,
  disconnectTestPrisma,
} from "../dist/test-support.js";

const CORR = `corr-invite-iso-${Date.now()}`;
const SYS = {
  actor: { kind: "service", id: "invite-iso-test" },
  reason: "invite isolation test",
  correlationId: CORR,
};
const sys = createSystemDataAccess(SYS);
const sha = (s) => createHash("sha256").update(s, "utf8").digest("hex");
const token = () => {
  const raw = randomBytes(32).toString("base64url");
  return { raw, hash: sha(raw) };
};
const future = () => new Date(Date.now() + 3_600_000);

let ownerA, ownerB, recip, revokedUser;
let tenantA, tenantB;
let pilotA, pilotB, ownerRoleA;

function repo(tenantId, userId) {
  return createTenantInviteRepository(mintTenantScope({ tenantId, actor: { userId } }));
}

before(async () => {
  ownerA = await createTestUser();
  ownerB = await createTestUser();
  recip = await createTestUser({ email: `recip-${Date.now()}@invite.test` });
  revokedUser = await createTestUser({ email: `revoked-${Date.now()}@invite.test` });
  const n = Date.now();
  tenantA = await sys.provisionTenantWithOwnerAccess({ slug: `iv-a-${n}`, name: "IV A", ownerUserId: ownerA.id });
  tenantB = await sys.provisionTenantWithOwnerAccess({ slug: `iv-b-${n}`, name: "IV B", ownerUserId: ownerB.id });
  pilotA = await createTestRole({ tenantId: tenantA.id, key: "pilot" });
  pilotB = await createTestRole({ tenantId: tenantB.id, key: "pilot" });
  ownerRoleA = await getTestPrismaClient().role.findFirst({
    where: { tenantId: tenantA.id, key: "owner" },
    select: { id: true },
  });
  // revokedUser starts as a REVOKED member of tenant A
  await addTestMembership(tenantA.id, revokedUser.id, "REVOKED");
});

after(async () => {
  await deleteTenantInvitesForTenants(tenantA?.id, tenantB?.id);
  await deleteTestRoles(pilotA?.id, pilotB?.id);
  await deleteTestTenants(tenantA?.id, tenantB?.id);
  await deleteTestSystemAuditEventsByCorrelation(CORR);
  for (const u of [ownerA, ownerB, recip, revokedUser]) await deleteTestUser(u?.id);
  await disconnectTestPrisma();
});

// ---- forged scope / isolation ------------------------------------------

test("createTenantInviteRepository rejects a forged (non-minted) scope", () => {
  assert.throws(
    () => createTenantInviteRepository({ tenantId: tenantA.id }),
    (e) => e.name === "ForgedTenantScopeError",
  );
});

test("create forces tenantId, stores only the hash, snapshots the role key", async () => {
  const t = token();
  const row = await repo(tenantA.id, ownerA.id).create({
    email: "a1@invite.test",
    emailOriginal: "A1@invite.test",
    tokenHash: t.hash,
    roleId: pilotA.id,
    expiresAt: future(),
    invitedByUserId: ownerA.id,
    actorUserId: ownerA.id,
  });
  assert.equal(row.tenantId, tenantA.id);
  assert.equal(row.status, "PENDING");
  assert.equal(row.roleKeySnapshot, "pilot");
  assert.equal(row.tokenHashPresent, true);
  const raw = await getTenantInviteById(row.id);
  assert.equal(raw.tokenHash, t.hash);
  assert.equal(raw.email, "a1@invite.test");
  // durable created audit
  const events = await listAuditEventsForTenant(tenantA.id);
  assert.ok(events.some((e) => e.event === "proteus.invite.created" && e.resourceId === row.id));
});

test("tenant A cannot read / list / revoke a tenant B invite", async () => {
  const t = token();
  const bRow = await repo(tenantB.id, ownerB.id).create({
    email: "b1@invite.test",
    emailOriginal: "b1@invite.test",
    tokenHash: t.hash,
    roleId: null,
    expiresAt: future(),
    invitedByUserId: ownerB.id,
    actorUserId: ownerB.id,
  });
  assert.equal(await repo(tenantA.id, ownerA.id).getById(bRow.id), null);
  const { rows } = await repo(tenantA.id, ownerA.id).list({}, { limit: 100 });
  assert.ok(rows.every((r) => r.tenantId === tenantA.id));
  const affected = await repo(tenantA.id, ownerA.id).revoke({ inviteId: bRow.id, actorUserId: ownerA.id });
  assert.equal(affected, 0);
  assert.equal((await getTenantInviteById(bRow.id)).status, "PENDING");
});

// ---- OWNER protection + cross-tenant role -----------------------------

test("create REJECTS the OWNER role", async () => {
  await assert.rejects(
    () =>
      repo(tenantA.id, ownerA.id).create({
        email: "owner-role@invite.test",
        emailOriginal: "owner-role@invite.test",
        tokenHash: token().hash,
        roleId: ownerRoleA.id,
        expiresAt: future(),
        invitedByUserId: ownerA.id,
        actorUserId: ownerA.id,
      }),
    (e) => e instanceof InviteRoleNotAssignableError,
  );
});

test("create REJECTS a grantsAllInTenant role and a cross-tenant role", async () => {
  await setRoleGrantsAll(pilotA.id, true);
  await assert.rejects(
    () =>
      repo(tenantA.id, ownerA.id).create({
        email: "grants-all@invite.test",
        emailOriginal: "grants-all@invite.test",
        tokenHash: token().hash,
        roleId: pilotA.id,
        expiresAt: future(),
        invitedByUserId: ownerA.id,
        actorUserId: ownerA.id,
      }),
    (e) => e instanceof InviteRoleNotAssignableError,
  );
  await setRoleGrantsAll(pilotA.id, false);

  await assert.rejects(
    () =>
      repo(tenantA.id, ownerA.id).create({
        email: "xtenant-role@invite.test",
        emailOriginal: "xtenant-role@invite.test",
        tokenHash: token().hash,
        roleId: pilotB.id, // belongs to tenant B
        expiresAt: future(),
        invitedByUserId: ownerA.id,
        actorUserId: ownerA.id,
      }),
    (e) => e instanceof InviteRoleNotAssignableError,
  );
});

test("a role referenced by a PENDING invite cannot be hard-deleted (FK RESTRICT)", async () => {
  const throwaway = await createTestRole({ tenantId: tenantA.id, key: "throwaway_role" });
  await repo(tenantA.id, ownerA.id).create({
    email: "restrict@invite.test",
    emailOriginal: "restrict@invite.test",
    tokenHash: token().hash,
    roleId: throwaway.id,
    expiresAt: future(),
    invitedByUserId: ownerA.id,
    actorUserId: ownerA.id,
  });
  await assert.rejects(() => getTestPrismaClient().role.delete({ where: { id: throwaway.id } }));
});

// ---- one live invite / partial unique index --------------------------

test("create supersedes a prior live PENDING invite for the same (tenant, email)", async () => {
  const email = "dup@invite.test";
  const first = await repo(tenantA.id, ownerA.id).create({
    email,
    emailOriginal: email,
    tokenHash: token().hash,
    roleId: null,
    expiresAt: future(),
    invitedByUserId: ownerA.id,
    actorUserId: ownerA.id,
  });
  const second = await repo(tenantA.id, ownerA.id).create({
    email,
    emailOriginal: email,
    tokenHash: token().hash,
    roleId: null,
    expiresAt: future(),
    invitedByUserId: ownerA.id,
    actorUserId: ownerA.id,
  });
  const rows = (await listTenantInvitesForTenant(tenantA.id)).filter((r) => r.email === email);
  const pending = rows.filter((r) => r.status === "PENDING");
  assert.equal(pending.length, 1);
  assert.equal(pending[0].id, second.id);
  const priorRow = rows.find((r) => r.id === first.id);
  assert.equal(priorRow.status, "REVOKED");
  assert.equal(priorRow.tokenHash, null);
});

test("partial unique index forbids two raw PENDING rows for the same (tenant, email)", async () => {
  const data = (h) => ({
    id: newId(),
    tenantId: tenantA.id,
    email: "raw-dup@invite.test",
    emailOriginal: "raw-dup@invite.test",
    tokenHash: h,
    status: "PENDING",
    expiresAt: future(),
    invitedByUserId: ownerA.id,
  });
  await getTestPrismaClient().tenantInvite.create({ data: data(sha("r1")) });
  await assert.rejects(() => getTestPrismaClient().tenantInvite.create({ data: data(sha("r2")) }));
});

// ---- control-plane token resolution ----------------------------------

test("resolveInviteByTokenHash returns ONLY the minimal candidate; wrong/terminal hash -> null", async () => {
  const t = token();
  const row = await repo(tenantA.id, ownerA.id).create({
    email: "resolve@invite.test",
    emailOriginal: "resolve@invite.test",
    tokenHash: t.hash,
    roleId: pilotA.id,
    expiresAt: future(),
    invitedByUserId: ownerA.id,
    actorUserId: ownerA.id,
  });
  const cand = await resolveInviteByTokenHash(t.hash);
  assert.deepEqual(
    Object.keys(cand).sort(),
    [
      "email",
      "expiresAt",
      "id",
      "roleAssignable",
      "roleId",
      "roleKey",
      "roleName",
      "status",
      "tenantId",
      "tenantName",
      "tenantSlug",
      "tenantStatus",
    ].sort(),
  );
  assert.equal(cand.tenantId, tenantA.id);
  assert.equal(cand.roleAssignable, true);
  assert.equal(cand.tenantStatus, "ACTIVE");
  assert.equal(cand.roleKey, "pilot");
  assert.ok(!("tokenHash" in cand) && !("invitedByUserId" in cand));

  assert.equal(await resolveInviteByTokenHash(sha("nope")), null);
  // revoke -> tokenHash NULLed -> not resolvable
  await repo(tenantA.id, ownerA.id).revoke({ inviteId: row.id, actorUserId: ownerA.id });
  assert.equal(await resolveInviteByTokenHash(t.hash), null);
});

// ---- atomic acceptance ---------------------------------------------

async function pendingInvite(email, roleId, userId = ownerA.id) {
  const t = token();
  const row = await repo(tenantA.id, ownerA.id).create({
    email,
    emailOriginal: email,
    tokenHash: t.hash,
    roleId,
    expiresAt: future(),
    invitedByUserId: ownerA.id,
    actorUserId: userId,
  });
  return { row, ...t };
}

test("acceptTenantInviteTx: creates ACTIVE membership + role assignment + ACCEPTED + audit, atomically", async () => {
  const { row } = await pendingInvite(recip.email, pilotA.id);
  const res = await acceptTenantInviteTx({
    inviteId: row.id,
    tenantId: tenantA.id,
    roleId: pilotA.id,
    acceptedByUserId: recip.id,
  });
  assert.equal(res.membershipCreated, true);
  const m = await getMembership(tenantA.id, recip.id);
  assert.equal(m.status, "ACTIVE");
  const ra = await listRoleAssignments(tenantA.id, recip.id);
  assert.ok(ra.some((a) => a.roleId === pilotA.id));
  const inv = await getTenantInviteById(row.id);
  assert.equal(inv.status, "ACCEPTED");
  assert.equal(inv.tokenHash, null);
  assert.equal(inv.acceptedByUserId, recip.id);
  assert.ok(inv.acceptedAt);
  const audit = (await listAuditEventsForTenant(tenantA.id)).find(
    (e) => e.event === "proteus.invite.accepted" && e.resourceId === row.id,
  );
  assert.ok(audit);
  assert.equal(audit.actorId, recip.id);
  assert.equal(audit.metadata.membershipCreated, true);
});

test("acceptTenantInviteTx: replay of an accepted invite -> InviteNotAcceptableError", async () => {
  const { row } = await pendingInvite(`replay-${Date.now()}@invite.test`, null);
  await acceptTenantInviteTx({ inviteId: row.id, tenantId: tenantA.id, roleId: null, acceptedByUserId: recip.id });
  await assert.rejects(
    () => acceptTenantInviteTx({ inviteId: row.id, tenantId: tenantA.id, roleId: null, acceptedByUserId: recip.id }),
    (e) => e instanceof InviteNotAcceptableError,
  );
});

test("acceptTenantInviteTx: FAIL-CLOSED when the role became non-assignable — nothing is mutated", async () => {
  const u = await createTestUser({ email: `failclosed-${Date.now()}@invite.test` });
  const { row } = await pendingInvite(u.email, pilotA.id);
  await setRoleGrantsAll(pilotA.id, true); // role now non-assignable
  await assert.rejects(
    () => acceptTenantInviteTx({ inviteId: row.id, tenantId: tenantA.id, roleId: pilotA.id, acceptedByUserId: u.id }),
    (e) => e instanceof InviteRoleNotAssignableError,
  );
  await setRoleGrantsAll(pilotA.id, false);
  assert.equal(await getMembership(tenantA.id, u.id), null);
  assert.equal((await getTenantInviteById(row.id)).status, "PENDING");
  assert.ok(
    !(await listAuditEventsForTenant(tenantA.id)).some(
      (e) => e.event === "proteus.invite.accepted" && e.resourceId === row.id,
    ),
  );
  await deleteTestUser(u.id);
});

test("acceptTenantInviteTx: forced audit failure (oversized metadata) rolls EVERYTHING back", async () => {
  const u = await createTestUser({ email: `rollback-${Date.now()}@invite.test` });
  const { row } = await pendingInvite(u.email, null);
  await assert.rejects(() =>
    acceptTenantInviteTx({
      inviteId: row.id,
      tenantId: tenantA.id,
      roleId: null,
      acceptedByUserId: u.id,
      extraAuditMetadata: { blob: "x".repeat(5000) },
    }),
  );
  assert.equal(await getMembership(tenantA.id, u.id), null);
  assert.equal((await getTenantInviteById(row.id)).status, "PENDING");
  assert.ok(
    !(await listAuditEventsForTenant(tenantA.id)).some(
      (e) => e.event === "proteus.invite.accepted" && e.resourceId === row.id,
    ),
  );
  await deleteTestUser(u.id);
});

test("acceptTenantInviteTx: REVOKED membership is reactivated", async () => {
  const { row } = await pendingInvite(revokedUser.email, null);
  const res = await acceptTenantInviteTx({
    inviteId: row.id,
    tenantId: tenantA.id,
    roleId: null,
    acceptedByUserId: revokedUser.id,
  });
  assert.equal(res.membershipReactivated, true);
  assert.equal((await getMembership(tenantA.id, revokedUser.id)).status, "ACTIVE");
  const audit = (await listAuditEventsForTenant(tenantA.id)).find(
    (e) => e.event === "proteus.invite.accepted" && e.resourceId === row.id,
  );
  assert.equal(audit.metadata.membershipReactivated, true);
});

test("acceptTenantInviteTx: already-ACTIVE member -> no-op membership, invite still ACCEPTED", async () => {
  const { row } = await pendingInvite(`already-${Date.now()}@invite.test`, null);
  const res = await acceptTenantInviteTx({
    inviteId: row.id,
    tenantId: tenantA.id,
    roleId: null,
    acceptedByUserId: ownerA.id, // owner is already ACTIVE
  });
  assert.equal(res.membershipAlreadyActive, true);
  assert.equal((await getTenantInviteById(row.id)).status, "ACCEPTED");
});

test("acceptTenantInviteTx: derived expiry (expiresAt in the past) is not acceptable", async () => {
  const { row } = await pendingInvite(`expired-${Date.now()}@invite.test`, null);
  await setTenantInviteExpiry(row.id, new Date(Date.now() - 1000));
  await assert.rejects(
    () => acceptTenantInviteTx({ inviteId: row.id, tenantId: tenantA.id, roleId: null, acceptedByUserId: recip.id }),
    (e) => e instanceof InviteNotAcceptableError,
  );
});

test("acceptTenantInviteTx: wrong tenantId in the guard is not acceptable", async () => {
  const { row } = await pendingInvite(`wrongtenant-${Date.now()}@invite.test`, null);
  await assert.rejects(
    () => acceptTenantInviteTx({ inviteId: row.id, tenantId: tenantB.id, roleId: null, acceptedByUserId: recip.id }),
    (e) => e instanceof InviteNotAcceptableError,
  );
  assert.equal((await getTenantInviteById(row.id)).status, "PENDING");
});

test("acceptTenantInviteTx: concurrent acceptance yields exactly one winner", async () => {
  const u = await createTestUser({ email: `race-${Date.now()}@invite.test` });
  const { row } = await pendingInvite(u.email, null);
  const results = await Promise.allSettled([
    acceptTenantInviteTx({ inviteId: row.id, tenantId: tenantA.id, roleId: null, acceptedByUserId: u.id }),
    acceptTenantInviteTx({ inviteId: row.id, tenantId: tenantA.id, roleId: null, acceptedByUserId: u.id }),
  ]);
  const ok = results.filter((r) => r.status === "fulfilled");
  const bad = results.filter((r) => r.status === "rejected");
  assert.equal(ok.length, 1);
  assert.equal(bad.length, 1);
  assert.ok(bad[0].reason instanceof InviteNotAcceptableError);
  await deleteTestUser(u.id);
});

// ---- decline + token cleanup -----------------------------------------

test("declineTenantInviteTx: PENDING -> DECLINED, tokenHash cleared, audit; re-invite allowed", async () => {
  const email = `decline-${Date.now()}@invite.test`;
  const { row } = await pendingInvite(email, null);
  await declineTenantInviteTx({ inviteId: row.id, tenantId: tenantA.id, declinedByUserId: recip.id });
  const inv = await getTenantInviteById(row.id);
  assert.equal(inv.status, "DECLINED");
  assert.equal(inv.tokenHash, null);
  assert.ok(inv.declinedAt);
  assert.ok(
    (await listAuditEventsForTenant(tenantA.id)).some(
      (e) => e.event === "proteus.invite.declined" && e.resourceId === row.id,
    ),
  );
  await assert.rejects(
    () => declineTenantInviteTx({ inviteId: row.id, tenantId: tenantA.id, declinedByUserId: recip.id }),
    (e) => e instanceof InviteNotDeclinableError,
  );
  // a fresh invite for the same address is allowed (no live pending)
  const again = await pendingInvite(email, null);
  assert.equal(again.row.status, "PENDING");
});

test("expireStaleInviteTokensTx clears tokenHash on past-due PENDING invites only", async () => {
  const { row, hash } = await pendingInvite(`stale-${Date.now()}@invite.test`, null);
  await setTenantInviteExpiry(row.id, new Date(Date.now() - 1000));
  const cleared = await expireStaleInviteTokensTx(mintTenantScope({ tenantId: tenantA.id }));
  assert.ok(cleared >= 1);
  assert.equal((await getTenantInviteById(row.id)).tokenHash, null);
  assert.equal(await resolveInviteByTokenHash(hash), null);
});
