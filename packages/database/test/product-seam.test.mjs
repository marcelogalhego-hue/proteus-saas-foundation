// `@proteus/database/product` public seam (ADR-018 — Product Persistence
// Foundation v1). Proves the entrypoint resolves/builds, is deliberately
// narrow, and returns tenant-scoped access through the existing Proteus
// mechanism — fail-closed. No real product model, no schema change, no DB
// round-trip (the tenant-scope backstop throws before any query runs).

import test from "node:test";
import assert from "node:assert/strict";

import * as productSeam from "../dist/product.js";
import { withProductTenantDb, ForgedTenantScopeError, TenantScopeRequiredError } from "../dist/product.js";
import { mintTenantScope } from "../dist/tenant-scope.js";
import { getBasePrismaClient } from "../dist/client.js";

test("the seam's public surface is exactly the narrow ADR-018 set", () => {
  assert.deepEqual(
    Object.keys(productSeam).sort(),
    ["ForgedTenantScopeError", "TenantScopeRequiredError", "withProductTenantDb"].sort(),
    "no extra symbols — no base client, no getScopedPrismaClient, no runWithTenantScope, no mintTenantScope, no extension internals",
  );
  assert.equal(typeof withProductTenantDb, "function");
});

test("fail-closed: a forged / hand-built context is rejected up front", async () => {
  await assert.rejects(
    () => withProductTenantDb({ tenantId: "t-forged" }, async () => "unreachable"),
    ForgedTenantScopeError,
  );
  await assert.rejects(
    () => withProductTenantDb(null, async () => "unreachable"),
    ForgedTenantScopeError,
  );
});

test("a genuine TenantContext yields { tenantId, prisma } bound to that tenant", async () => {
  const ctx = mintTenantScope({ tenantId: "11111111-1111-7111-8111-111111111111" });
  const seen = await withProductTenantDb(ctx, async (db) => {
    assert.equal(db.tenantId, ctx.tenantId);
    assert.equal(typeof db.prisma, "object");
    // it is a Prisma client (has model delegates + lifecycle), not a plain object
    assert.equal(typeof db.prisma.$transaction, "function");
    assert.equal(typeof db.prisma.auditEvent, "object");
    return Object.keys(db).sort();
  });
  assert.deepEqual(seen, ["prisma", "tenantId"], "the handle exposes only tenantId + prisma");
});

test("the returned client is the tenant-SCOPED one, not the base client", async () => {
  const ctx = mintTenantScope({ tenantId: "22222222-2222-7222-8222-222222222222" });

  let captured;
  await withProductTenantDb(ctx, async ({ prisma }) => {
    captured = prisma;
  });

  // Used OUTSIDE the callback there is no ambient scope, so a tenant-owned
  // model op fails closed in the extension BEFORE any query is sent. The base
  // client would not throw here. (AuditEvent is a real tenant-owned model.)
  await assert.rejects(() => captured.auditEvent.findMany({}), TenantScopeRequiredError);

  // And it is not the base client instance.
  assert.notEqual(captured, getBasePrismaClient());
});

test("there is no exported path to an unscoped base client", () => {
  assert.equal(productSeam.getBasePrismaClient, undefined);
  assert.equal(productSeam.getScopedPrismaClient, undefined);
  assert.equal(productSeam.runWithTenantScope, undefined);
  assert.equal(productSeam.mintTenantScope, undefined);
  assert.equal(productSeam.tenantScopeExtension, undefined);
});
