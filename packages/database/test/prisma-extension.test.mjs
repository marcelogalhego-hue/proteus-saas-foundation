// Prisma client-extension backstop — the SECONDARY, defense-in-depth isolation
// layer (ADR-003, ADR-011 §5/§10/§23).
//
// v1 ships no tenant-owned Prisma model for the extension to route through at
// runtime, so its decision is factored into the pure function
// `scopeOperationArgs` and exercised here directly: GLOBAL models pass through,
// a non-GLOBAL model with NO ambient TenantScope FAILS CLOSED, and with an
// ambient scope `tenantId` is reinforced into every where/data shape.

import test from "node:test";
import assert from "node:assert/strict";

import { scopeOperationArgs, TenantScopeRequiredError } from "../dist/prisma-extension.js";
import { mintTenantScope, runWithTenantScope } from "../dist/tenant-scope.js";

test("GLOBAL model: args pass through untouched, no ambient scope required", () => {
  const args = { where: { id: "u1" } };
  // returns the SAME reference, unmodified
  assert.equal(scopeOperationArgs({ model: "User", operation: "findUnique", args }), args);
  // Tenant / TenantMembership are GLOBAL too (control plane) — never scoped,
  // never throw for a missing ambient scope.
  assert.doesNotThrow(() => scopeOperationArgs({ model: "Tenant", operation: "findMany", args: {} }));
  assert.doesNotThrow(() =>
    scopeOperationArgs({ model: "TenantMembership", operation: "findMany", args: {} }),
  );
});

test("non-GLOBAL model with NO ambient TenantScope: throws (fails closed)", () => {
  assert.throws(
    () => scopeOperationArgs({ model: "WidgetThing", operation: "findMany", args: {} }),
    TenantScopeRequiredError,
  );
  assert.throws(
    () => scopeOperationArgs({ model: "WidgetThing", operation: "create", args: { data: {} } }),
    TenantScopeRequiredError,
  );
});

test("non-GLOBAL model + ambient scope: full-where operations get AND-wrapped tenantId", () => {
  runWithTenantScope(mintTenantScope({ tenantId: "t-xyz" }), () => {
    for (const op of [
      "findMany",
      "findFirst",
      "findFirstOrThrow",
      "count",
      "aggregate",
      "groupBy",
      "updateMany",
      "deleteMany",
    ]) {
      const out = scopeOperationArgs({ model: "Widget", operation: op, args: { where: { label: "x" } } });
      assert.deepEqual(out.where, { AND: [{ tenantId: "t-xyz" }, { label: "x" }] }, op);
    }
  });
});

test("non-GLOBAL model + ambient scope: empty/absent where is still scoped", () => {
  runWithTenantScope(mintTenantScope({ tenantId: "t-1" }), () => {
    const out = scopeOperationArgs({ model: "Widget", operation: "findMany", args: {} });
    assert.deepEqual(out.where, { AND: [{ tenantId: "t-1" }, {}] });
  });
});

test("non-GLOBAL model + ambient scope: unique-where operations merge tenantId as a scalar", () => {
  runWithTenantScope(mintTenantScope({ tenantId: "t-xyz" }), () => {
    for (const op of ["findUnique", "findUniqueOrThrow", "update", "delete"]) {
      const out = scopeOperationArgs({ model: "Widget", operation: op, args: { where: { id: "w1" } } });
      assert.deepEqual(out.where, { id: "w1", tenantId: "t-xyz" }, op);
    }
  });
});

test("non-GLOBAL model + ambient scope: create / createMany force data.tenantId", () => {
  runWithTenantScope(mintTenantScope({ tenantId: "t-xyz" }), () => {
    for (const op of ["create", "createMany", "createManyAndReturn"]) {
      const out = scopeOperationArgs({ model: "Widget", operation: op, args: { data: { label: "x" } } });
      assert.deepEqual(out.data, { label: "x", tenantId: "t-xyz" }, op);
    }
    const arr = scopeOperationArgs({
      model: "Widget",
      operation: "createMany",
      args: { data: [{ label: "a" }, { label: "b" }] },
    });
    assert.deepEqual(arr.data, [
      { label: "a", tenantId: "t-xyz" },
      { label: "b", tenantId: "t-xyz" },
    ]);
  });
});

test("non-GLOBAL model + ambient scope: upsert scopes where AND forces create.tenantId", () => {
  runWithTenantScope(mintTenantScope({ tenantId: "t-xyz" }), () => {
    const out = scopeOperationArgs({
      model: "Widget",
      operation: "upsert",
      args: { where: { id: "w1" }, create: { label: "x" }, update: { label: "y" } },
    });
    assert.deepEqual(out.where, { id: "w1", tenantId: "t-xyz" });
    assert.deepEqual(out.create, { label: "x", tenantId: "t-xyz" });
  });
});

test("scopeOperationArgs does not mutate the caller's args object", () => {
  runWithTenantScope(mintTenantScope({ tenantId: "t-1" }), () => {
    const args = { where: { label: "x" } };
    scopeOperationArgs({ model: "Widget", operation: "findMany", args });
    assert.deepEqual(args, { where: { label: "x" } });
  });
});
