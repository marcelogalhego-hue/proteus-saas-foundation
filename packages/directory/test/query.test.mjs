// Tenant Member Directory v1 (ADR-023) — @proteus/directory/server.
// Integration: real dev Postgres.

import test, { before, after } from "node:test";
import assert from "node:assert/strict";

import { mintTenantScope } from "@proteus/database/tenancy";
import { createSystemDataAccess } from "@proteus/database/system";
import {
  createTestUser,
  deleteTestUser,
  deleteTestTenants,
  addTestMembership,
  setMembershipStatus,
  disconnectTestPrisma,
} from "@proteus/database/test-support";

import { listTenantMembers, getTenantMember } from "../dist/server/query.js";

const SYS = {
  actor: { kind: "service", id: "directory-test" },
  reason: "directory test",
  correlationId: `corr-dir-${Date.now()}`,
};
const sys = createSystemDataAccess(SYS);

/** A hand-minted TenantContext for `tenant`, resolved as `userId` (test-only shortcut — same pattern @proteus/audit's own tests use). */
function tctx(tenant, userId) {
  return mintTenantScope({
    tenantId: tenant.id,
    tenantSlug: tenant.slug,
    tenantStatus: "ACTIVE",
    actor: { userId },
    membership: { status: "ACTIVE", joinedAt: new Date() },
    resolvedAt: new Date(),
  });
}

const createdUsers = [];
const createdTenants = [];

async function freshUser(overrides) {
  const u = await createTestUser(overrides);
  createdUsers.push(u.id);
  return u;
}

let tenantA, tenantB;
let ownerA, memberA1, memberA2, revokedA, ownerB;

before(async () => {
  ownerA = await freshUser({ name: "Owner A" });
  memberA1 = await freshUser({ name: "Member A1" });
  memberA2 = await freshUser({ name: "Member A2" });
  revokedA = await freshUser({ name: "Revoked A" });
  ownerB = await freshUser({ name: "Owner B" });

  const n = Date.now();
  tenantA = await sys.provisionTenant({ slug: `dir-a-${n}`, name: "Dir A", ownerUserId: ownerA.id });
  tenantB = await sys.provisionTenant({ slug: `dir-b-${n}`, name: "Dir B", ownerUserId: ownerB.id });
  createdTenants.push(tenantA.id, tenantB.id);

  await addTestMembership(tenantA.id, memberA1.id, "ACTIVE");
  await addTestMembership(tenantA.id, memberA2.id, "ACTIVE");
  await addTestMembership(tenantA.id, revokedA.id, "ACTIVE");
  await setMembershipStatus(tenantA.id, revokedA.id, "REVOKED");
});

after(async () => {
  await deleteTestTenants(...createdTenants);
  for (const id of createdUsers) await deleteTestUser(id);
  await disconnectTestPrisma();
});

test("listTenantMembers: lists every ACTIVE member of the resolved tenant, with safe display fields only", async () => {
  const { members, nextCursor } = await listTenantMembers(tctx(tenantA, ownerA.id));
  const byId = new Map(members.map((m) => [m.userId, m]));

  assert.deepEqual(new Set(byId.keys()), new Set([ownerA.id, memberA1.id, memberA2.id]));
  assert.equal(nextCursor, null);

  const m1 = byId.get(memberA1.id);
  assert.equal(m1.name, "Member A1");
  assert.equal(m1.email, memberA1.email);
  assert.deepEqual(Object.keys(m1).sort(), ["email", "name", "userId"]);
});

test("listTenantMembers: excludes a REVOKED membership", async () => {
  const { members } = await listTenantMembers(tctx(tenantA, ownerA.id));
  assert.ok(!members.some((m) => m.userId === revokedA.id), "a REVOKED member must not be listed");
});

test("getTenantMember: a REVOKED membership resolves to null", async () => {
  const result = await getTenantMember(tctx(tenantA, ownerA.id), revokedA.id);
  assert.equal(result, null);
});

test("listTenantMembers: excludes a member of a DIFFERENT tenant", async () => {
  const { members } = await listTenantMembers(tctx(tenantA, ownerA.id));
  assert.ok(!members.some((m) => m.userId === ownerB.id), "a different tenant's member must not be listed");

  // ...and the reverse: tenant B's own listing shows ONLY its own owner.
  const b = await listTenantMembers(tctx(tenantB, ownerB.id));
  assert.deepEqual(b.members.map((m) => m.userId), [ownerB.id]);
});

test("getTenantMember: single-member lookup returns the exact safe display identity", async () => {
  const result = await getTenantMember(tctx(tenantA, ownerA.id), memberA2.id);
  assert.deepEqual(result, { userId: memberA2.id, name: "Member A2", email: memberA2.email });
});

test("getTenantMember: a member of another tenant resolves to null (cross-tenant lookup)", async () => {
  const result = await getTenantMember(tctx(tenantA, ownerA.id), ownerB.id);
  assert.equal(result, null, "ownerB is a real ACTIVE member, but of tenant B, not tenant A");
});

test("getTenantMember: an unknown userId resolves to null", async () => {
  const result = await getTenantMember(tctx(tenantA, ownerA.id), "not-a-real-user-id");
  assert.equal(result, null);
});

test("the Platform Admin is NOT fabricated into a tenant's member list or lookup without a real ACTIVE membership", async () => {
  const admin = await freshUser({ name: "Platform Admin", twoFactorEnabled: true });
  await sys.assignPlatformAdmin({ userId: admin.id, assignedBy: null });

  // Even resolving a TenantContext "as" the Platform Admin (accessBasis is a
  // @proteus/tenancy resolution detail this package never reads) must not
  // surface them here — they hold no real TenantMembership row in tenantA.
  const { members } = await listTenantMembers(tctx(tenantA, admin.id));
  assert.ok(!members.some((m) => m.userId === admin.id), "Platform Admin must not appear without a real membership");

  const result = await getTenantMember(tctx(tenantA, admin.id), admin.id);
  assert.equal(result, null);
});

test("pagination: cursor pages through every ACTIVE member exactly once, in stable (name, userId) order, with no skip or duplicate", async () => {
  const pageOwner = await freshUser({ name: "Page Owner" });
  const n = Date.now();
  const tenant = await sys.provisionTenant({ slug: `dir-page-${n}`, name: "Dir Page", ownerUserId: pageOwner.id });
  createdTenants.push(tenant.id);
  const names = ["Alpha", "Bravo", "Charlie", "Delta", "Echo"];
  // `createTestUser` returns only `{id, email}` (no `name`) — track the name
  // assigned to each user explicitly rather than relying on the return value.
  const named = [{ id: pageOwner.id, name: "Page Owner" }]; // already an ACTIVE member via provisionTenant
  for (const name of names) {
    const u = await freshUser({ name });
    await addTestMembership(tenant.id, u.id, "ACTIVE");
    named.push({ id: u.id, name });
  }
  const expectedOrder = named
    .slice()
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.id < b.id ? -1 : 1))
    .map((u) => u.id);

  const seen = [];
  let cursor;
  let pages = 0;
  for (;;) {
    const { members, nextCursor } = await listTenantMembers(tctx(tenant, pageOwner.id), { cursor, limit: 2 });
    pages += 1;
    assert.ok(members.length <= 2, "must never exceed the requested limit");
    seen.push(...members.map((m) => m.userId));
    if (nextCursor === null) break;
    cursor = nextCursor;
    assert.ok(pages <= 10, "pagination did not terminate — possible infinite loop");
  }

  assert.equal(seen.length, expectedOrder.length, "every member must be seen exactly once across all pages");
  assert.deepEqual(new Set(seen), new Set(expectedOrder), "no member skipped or fabricated");
  assert.deepEqual(seen, expectedOrder, "order must be stable and match (name, userId) ASC across page boundaries");
  assert.ok(pages >= 3, "the fixture must actually require multiple pages at limit=2");
});
