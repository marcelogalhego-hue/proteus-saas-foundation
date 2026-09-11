// `@proteus/database/product` public seam (ADR-018 — Product Persistence
// Foundation v1). Proves the entrypoint resolves/builds, is deliberately
// narrow, and returns tenant-scoped access through the existing Proteus
// mechanism — fail-closed. No real product model, no schema change, no DB
// round-trip (the tenant-scope backstop throws before any query runs).

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import * as productSeam from "../dist/product.js";
import { withProductTenantDb, ForgedTenantScopeError, TenantScopeRequiredError, newId } from "../dist/product.js";
import { mintTenantScope } from "../dist/tenant-scope.js";
import { getBasePrismaClient } from "../dist/client.js";
import { newId as foundationNewId, isValidUuidV7 } from "../dist/id.js";

test("the seam's public surface is exactly the narrow ADR-018 set + the ADR-007 id generator", () => {
  assert.deepEqual(
    Object.keys(productSeam).sort(),
    ["ForgedTenantScopeError", "TenantScopeRequiredError", "newId", "withProductTenantDb"].sort(),
    "no extra symbols — no base client, no getScopedPrismaClient, no runWithTenantScope, no mintTenantScope, no extension internals, no id helpers beyond newId",
  );
  assert.equal(typeof withProductTenantDb, "function");
  assert.equal(typeof newId, "function");
});

test("the seam exposes the CANONICAL Foundation UUIDv7 generator (ADR-007), not a redundant one", () => {
  // same function identity as `./id`'s newId — one generation site, not a copy
  assert.equal(newId, foundationNewId, "product `newId` must BE the Foundation `newId`, not a re-implementation");
  assert.equal(productSeam.newProductId, undefined, "no semantically redundant `newProductId`");
});

test("newId(): values conform to the existing UUIDv7 expectations", () => {
  for (let i = 0; i < 200; i += 1) {
    const id = newId();
    assert.equal(typeof id, "string");
    assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    assert.equal(id, id.toLowerCase());
    assert.ok(isValidUuidV7(id));
  }
  const N = 5000;
  const set = new Set(Array.from({ length: N }, () => newId()));
  assert.equal(set.size, N, "ids are unique");
});

test("the seam exposes NO id-implementation internals or alternative algorithms", () => {
  for (const k of ["isValidUuid", "isValidUuidV7", "v7", "uuid", "generateUuidV7", "getBasePrismaClient", "getScopedPrismaClient"]) {
    assert.equal(productSeam[k], undefined, `the seam must not expose ${k}`);
  }
});

// --- POLICY CONSISTENCY (ADR-007 product-ID guidance) -----------------------

test("the product schema README teaches the ADR-007 id policy and NOT @default(uuid())", () => {
  const readmePath = fileURLToPath(new URL("../prisma/schema/product/README.md", import.meta.url));
  const readme = readFileSync(readmePath, "utf8");
  assert.ok(/newId\(\)/.test(readme), "README must point product code at newId()");
  assert.ok(/@proteus\/database\/product/.test(readme));
  assert.ok(/id\s+String\s+@id\s+@db\.Uuid/.test(readme), "README must show an explicit uuid primary key");
  // it explicitly PROHIBITS the wrong ID mechanisms...
  assert.ok(/[Dd]o\s+not\s+use[^.]*@default\(uuid\(\)\)/s.test(readme), "README must explicitly forbid @default(uuid())");
  // ...and never demonstrates them in a model example
  const prismaBlocks = [...readme.matchAll(/```prisma\n([\s\S]*?)```/g)].map((m) => m[1]).join("\n");
  assert.ok(prismaBlocks.length > 0, "README has a prisma example block");
  assert.ok(!/@default\(uuid\(\)\)/.test(prismaBlocks), "the model example must not use @default(uuid())");
  assert.ok(!/@default\(/.test(prismaBlocks.split("\n").find((l) => /\bid\s+String\s+@id/.test(l)) ?? ""), "the id line has no @default");
  // and it reflects the delivered ADR-018 §5A contract, not the stale guidance
  assert.ok(!/relation to the foundation `Tenant`/.test(readme), "no stale 'relation to Tenant' guidance");
  assert.ok(!/\bdatabase\/prisma\/migrations\//.test(readme), "stale `database/prisma/migrations/` path must be gone");
  assert.ok(/schema\/migrations\//.test(readme), "README must name the canonical `schema/migrations/` path");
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
