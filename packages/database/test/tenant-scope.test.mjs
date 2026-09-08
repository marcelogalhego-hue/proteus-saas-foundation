// TenantScope brand / forgery protection (ADR-011 §4, §12, §23).

import test from "node:test";
import assert from "node:assert/strict";

import {
  mintTenantScope,
  isTenantScope,
  assertTenantScope,
  ForgedTenantScopeError,
  runWithTenantScope,
  getAmbientTenantScope,
} from "../dist/tenant-scope.js";

test("mintTenantScope: returns a frozen object carrying tenantId + extra fields", () => {
  const scope = mintTenantScope({ tenantId: "t-1", tenantSlug: "acme", extra: 42 });
  assert.equal(scope.tenantId, "t-1");
  assert.equal(scope.tenantSlug, "acme");
  assert.equal(scope.extra, 42);
  assert.ok(Object.isFrozen(scope));
});

test("mintTenantScope: rejects a missing/empty tenantId", () => {
  assert.throws(() => mintTenantScope({}), TypeError);
  assert.throws(() => mintTenantScope({ tenantId: "" }), TypeError);
});

test("isTenantScope / assertTenantScope: accept a genuinely minted scope", () => {
  const scope = mintTenantScope({ tenantId: "t-2" });
  assert.equal(isTenantScope(scope), true);
  assert.doesNotThrow(() => assertTenantScope(scope));
});

test("forgery: a plain object with the same shape is NOT a TenantScope", () => {
  const forged = { tenantId: "t-3" };
  assert.equal(isTenantScope(forged), false);
  assert.throws(() => assertTenantScope(forged), ForgedTenantScopeError);
});

test("forgery: a Symbol-keyed impostor cannot reproduce the private brand", () => {
  const impostor = { tenantId: "t-4", [Symbol("proteus.database.tenantScope")]: true };
  assert.equal(isTenantScope(impostor), false);
  assert.throws(() => assertTenantScope(impostor), ForgedTenantScopeError);
});

test("forgery: the brand does not survive a spread copy", () => {
  const scope = mintTenantScope({ tenantId: "t-5" });
  const copy = { ...scope };
  assert.equal(isTenantScope(copy), false, "spread drops the non-enumerable brand symbol");
});

test("runWithTenantScope: sets the ambient scope for the duration of fn only", () => {
  const scope = mintTenantScope({ tenantId: "t-6" });
  assert.equal(getAmbientTenantScope(), undefined);
  const seen = runWithTenantScope(scope, () => getAmbientTenantScope());
  assert.equal(seen, scope);
  assert.equal(getAmbientTenantScope(), undefined, "ambient scope is cleared after fn returns");
});

test("runWithTenantScope: rejects a forged scope", () => {
  assert.throws(() => runWithTenantScope({ tenantId: "x" }, () => 1), ForgedTenantScopeError);
});

test("concurrency: two async runWithTenantScope regions do not leak into each other", async () => {
  const a = mintTenantScope({ tenantId: "A" });
  const b = mintTenantScope({ tenantId: "B" });
  const results = await Promise.all([
    runWithTenantScope(a, async () => {
      await new Promise((r) => setTimeout(r, 10));
      return getAmbientTenantScope()?.tenantId;
    }),
    runWithTenantScope(b, async () => {
      await new Promise((r) => setTimeout(r, 5));
      return getAmbientTenantScope()?.tenantId;
    }),
  ]);
  assert.deepEqual(results, ["A", "B"]);
});
