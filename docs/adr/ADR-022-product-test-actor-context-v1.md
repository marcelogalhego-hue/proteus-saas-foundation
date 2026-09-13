# ADR-022 — Product Test Actor Context v1

Status: ACCEPTED
Implementation: IMPLEMENTED (`packages/audit/src/product-test-support.ts` —
`createProductTestAuditContext`, `InconsistentProductTestFixtureError`; new
`@proteus/audit/product-test-support` subpath in `packages/audit/package.json`;
`packages/database/src/product-test-support.ts` (ADR-021) extended with a
plain `ProductTestTenant.tenantSlug` field ONLY — no `TenantContext`-shaped
addition there; the lint boundary in `tooling/eslint/index.js`
(`RESTRICTED_IMPORT_PATTERNS` + `PRODUCT_TEST_RESTRICTED_IMPORT_PATTERNS`) and
`apps/web/eslint.restricted-imports.mjs`; boundary tests in `tooling/eslint/
test/import-boundary.test.mjs` and `apps/web/test/database-import-boundary.
test.mjs`; functional + end-to-end tests in `packages/audit/test/
product-test-support.test.mjs`.)
Date: 2026-09-13
Implemented: 2026-09-13

## Context

ADR-021 (Product Cross-Tenant Test Support v1) gave `product/**` tests a
disposable `User` + `Tenant` + ACTIVE membership fixture, plus a bare
`TenantScope` (`ProductTestTenant.scope`) sufficient for
`@proteus/database/product`'s `withProductTenantDb` — exactly what ADR-011
§14's mandatory negative cross-tenant test needs, and nothing more.

Two things needed clarifying and extending:

1. **ADR-011 §14's scope.** Does the mandatory negative cross-tenant test
   need to exercise `@proteus/audit/server`'s `withAuditTransaction`? **No** —
   direct fixture seeding through `withProductTenantDb` (bypassing the audit
   seam entirely) is a valid, intended pattern for that specific test. ADR-011
   §14 is about proving tenant isolation, not about proving every mutation
   path goes through audit. This ADR does not change ADR-021's existing
   fixture or guidance for that test.
2. **A separate, additional need.** A product may ALSO want a test that
   exercises a REAL mutation path — one that uses Foundation's audit-wrapped
   transaction seam (`withAuditTransaction`) — end-to-end, not just tenant
   isolation. `withAuditTransaction`'s parameter type is `@proteus/tenancy`'s
   `TenantContext` (not the bare `TenantScope` ADR-021 already provides), and
   it derives the actor solely from `tenantContext.actor.userId` — there is no
   separate actor parameter. ADR-021's fixture had no way to produce that.

**A first implementation of this ADR was corrected before being committed.**
It declared a `ProductTestAuditContext` type LOCALLY inside
`packages/database`, structurally mirroring `@proteus/tenancy`'s
`TenantContext` field-for-field, and added it as `ProductTestTenant.
auditContext`. That worked (an audit integration test proved it), but it was
architecturally wrong: `packages/database` cannot import `@proteus/tenancy`
(ADR-001, acyclic — `tenancy -> database`, not the reverse), so the shape had
no compiler-checked link to the type it was mimicking. If `TenantContext`
ever changed, `packages/database` would not fail to compile — the drift would
surface only later, if at all, at whatever call site happened to structurally
type-check against it. That is a real, if narrow, hole: a Foundation contract
(`TenantContext`) would have gained a second author that could not verify
itself against the original. This ADR's DECISION is unchanged from that first
attempt (product tests get a sanctioned, actor-aware audit context); its
ARCHITECTURE is corrected below.

## Decision

### 1. Split ownership: `packages/database` keeps the fixture; `packages/audit` owns the adapter

`@proteus/database/product-test-support` (ADR-021) is responsible ONLY for
provisioning the disposable Product test User/Tenant/`TenantScope` fixture —
completely unchanged in that responsibility. It gains exactly one new PLAIN
field, not a `TenantContext`-shaped anything:

```ts
export interface ProductTestTenant {
  readonly tenantId: string;
  readonly tenantSlug: string;   // NEW — a bare fact about the disposable Tenant
  readonly userId: string;
  readonly scope: TenantScope;   // unchanged
}
```

`tenantSlug` is just a string the fixture already knows (from the same
`provisionTenant` call ADR-021 already performs) — it carries no
tenancy-context semantics and duplicates no type. It exists so a
DIFFERENTLY-OWNED adapter can build a real `TenantContext` without
`packages/database` ever needing to know what one looks like.

A new subpath, `@proteus/audit/product-test-support`
(`packages/audit/src/product-test-support.ts`), owns the conversion:

```ts
export class InconsistentProductTestFixtureError extends Error { /* … */ }

export function createProductTestAuditContext(
  fixture: ProductTestTenant,       // imported from @proteus/database/product-test-support
): TenantContext;                   // the REAL type, imported from @proteus/tenancy
```

`packages/audit` legitimately depends on BOTH `@proteus/database` (for the
ADR-021 fixture) and `@proteus/tenancy` (for the real `TenantContext` type) —
no new dependency edge, and no cycle. Crucially, `createProductTestAuditContext`
imports `TenantContext` **by name** from `@proteus/tenancy` and checks its
return value against it with `satisfies TenantContext` — a real compile-time
assertion against the canonical type, re-verified on every `packages/audit`
build. If `@proteus/tenancy` ever changes `TenantContext`'s required shape,
this file fails to compile immediately, in Foundation's own build — not at
some later, possibly nonexistent, downstream call site.

### 2. Validation: a genuine, consistent fixture only

`createProductTestAuditContext`:

- Runs its `NODE_ENV === "test"` guard FIRST (§4).
- Calls `assertTenantScope(fixture.scope)` (imported the same way
  `@proteus/audit`'s own existing test suite already imports it) — a
  hand-built object that merely LOOKS like a `ProductTestTenant` (unbranded
  `scope`) is rejected with `ForgedTenantScopeError`, not honored.
- Reads `tenantId` from the VALIDATED `fixture.scope.tenantId`, never from
  the plain `fixture.tenantId` field directly.
- Cross-checks `fixture.tenantId === fixture.scope.tenantId` and throws the
  new `InconsistentProductTestFixtureError` if they disagree — an
  inconsistent fixture (however it arose) is refused, not silently trusted.
- Derives the actor exclusively from `fixture.userId` — the SAME disposable
  `User` `@proteus/database/product-test-support` already created. There is
  no parameter, override, or code path to mint a context for a different,
  caller-chosen user id.

### 3. What is still NOT exposed

Everything ADR-021 already excludes remains excluded. This ADR's adapter
additionally does NOT expose:
- **Arbitrary actor fabrication** (§2 — actor always derives from the
  fixture's own validated identity).
- **Control-plane/admin APIs or raw Prisma.** `createProductTestAuditContext`
  performs no database access at all — it is a pure transform of an
  already-created fixture's data.
- **`@proteus/tenancy`'s real fail-closed resolution pipeline**
  (`resolveTenantContext`, cookies, HTTP headers, `validateTenantSelection`).
  The returned context is minted directly — the same shortcut
  `@proteus/audit`'s own test suite already used for its fixtures before this
  ADR existed. It proves nothing about Auth/Tenancy's own resolution logic,
  only that a real, disposable actor+tenant pair exists for the mutation
  under test.

### 4. TEST-ONLY, mirroring ADR-021 exactly

**Lint boundary.** `@proteus/audit/product-test-support` is added to the
shared `RESTRICTED_IMPORT_PATTERNS` (`tooling/eslint/index.js`) — blocked
everywhere by default, including `apps/web`
(`apps/web/eslint.restricted-imports.mjs`), the same treatment
`@proteus/database/product-test-support` already gets. `PRODUCT_TEST_
RESTRICTED_IMPORT_PATTERNS` now excludes THREE groups instead of two:
`@proteus/database/product`, `@proteus/database/product-test-support`, and
`@proteus/audit/product-test-support` — the set a product's test files may
use. A product's PRODUCTION files still get `RESTRICTED_IMPORT_PATTERNS`
minus only `@proteus/database/product` (unchanged, `apps/web`'s own
`APP_RESTRICTED_IMPORT_PATTERNS` shape), so both test-support seams stay
blocked outside test files.

**Runtime guard.** `createProductTestAuditContext` throws unless
`process.env.NODE_ENV === "test"` EXACTLY — production, development, and any
undefined/other value are all rejected, identical in spirit and wording to
ADR-021's guard (each subpath owns its own copy of the check; there is no
shared runtime-guard helper module, since these are two different packages
and the check is a few lines).

## Rationale

Moving the adapter to `packages/audit` turns a documentation-level claim
("this mirrors `TenantContext`'s shape") into a compiler-enforced one
("this literally IS a `TenantContext`, checked on every build") — at zero
cost to the dependency graph, since `packages/audit` already depends on both
packages involved. Keeping `@proteus/database/product-test-support` limited
to the disposable fixture (plus one harmless plain fact, `tenantSlug`) keeps
that package's job exactly what ADR-021 said it was, and keeps a product test
that never touches audit from needing to know this adapter exists at all.
Splitting ownership costs a second import/call at a product test's call
site (`createProductTestTenant()` then `createProductTestAuditContext(fixture)`)
instead of one combined field — a small, one-time readability cost, traded
for removing an ongoing, compounding drift liability from a package that
cannot ever verify it against the type it was copying.

## Alternatives Considered (updated)

- **The rejected first attempt: duplicate `TenantContext`'s shape inside
  `packages/database`.** Described in Context above — works, but leaves a
  Foundation contract with an unverifiable second author. Not used.
- **Put the adapter in `packages/tenancy` instead of `packages/audit`.**
  Tenancy is `TenantContext`'s literal owner and already has an internal
  `buildTenantContext` this could reuse with LITERALLY zero duplication (not
  even a `satisfies` check). Rejected anyway: tenancy's entire public surface
  today is "real, fail-closed resolution," and `buildTenantContext` is
  deliberately unexported specifically so nothing can mint a context outside
  that pipeline. Adding a test-only minting seam there — even a guarded one —
  would expand tenancy's most security-sensitive package for a need that has
  nothing to do with tenancy's own job: this adapter exists solely to satisfy
  `withAuditTransaction`'s signature, a concern that belongs to
  `packages/audit`, which already owns that function and already takes on the
  parallel "test-only seam" responsibility ADR-021 established for
  `packages/database`.
- **A separate function, decoupled from the ADR-021 fixture shape entirely
  (e.g. taking raw `{tenantId, tenantSlug, userId}` instead of a
  `ProductTestTenant`).** Rejected — accepting the actual `ProductTestTenant`
  type keeps a single, typed contract between the two packages and is what
  makes `assertTenantScope(fixture.scope)` possible; a raw tuple of primitives
  would have no brand to validate at all, reopening the arbitrary-actor risk.
- **Skip the inconsistency check** (trust `fixture.tenantId` since it is
  "supposed to" match `fixture.scope.tenantId`). Rejected — `ProductTestTenant`
  is a plain, unbranded interface; nothing stops a caller (accidentally or
  otherwise) from constructing or mutating one with mismatched fields. Fail
  closed instead of trusting convention.

## Consequences

- `ProductTestTenant`'s shape grows by one plain field (`tenantSlug`) —
  additive/non-breaking for existing consumers of `tenantId`/`userId`/`scope`.
- A product test that wants an audit-wrapped mutation path now makes two
  calls instead of one field access: `const fixture = await
  createProductTestTenant(); const ctx =
  createProductTestAuditContext(fixture);` (the second only after installing
  `@proteus/audit` as a dependency and allowlisting its new subpath — already
  true of any product that uses `@proteus/audit/server` in production).
- `packages/audit/test/product-test-support.test.mjs` (renamed from
  `product-test-actor-context.test.mjs`) is Foundation's own test suite
  consuming both `@proteus/database/product-test-support` and its own new
  adapter — legitimate (not shipping/production code, and the only place in
  the Foundation package graph that can prove this integration point at all)
  but worth naming explicitly so a future reader does not mistake it for the
  intended usage LOCATION, which remains `product/**` (ADR-020).
- No change to `pnpm-workspace.yaml` or `proteus create`'s manifest.

## Invariants

- `packages/database` never imports `@proteus/tenancy` or reproduces any part
  of `TenantContext`'s shape — `ProductTestTenant` carries only `tenantId`,
  `tenantSlug`, `userId`, and the branded `TenantScope` `scope`.
- `createProductTestAuditContext`'s return type is imported, by name, from
  `@proteus/tenancy` and checked with `satisfies` against it — never a local,
  structurally-similar redeclaration.
- `createProductTestAuditContext` always calls `assertTenantScope(fixture.scope)`
  before reading anything from the fixture, and always throws
  `InconsistentProductTestFixtureError` when `fixture.tenantId !==
  fixture.scope.tenantId`.
- `auditContext.actor.userId` (the minted context's actor) always equals
  `fixture.userId` — never a different or caller-supplied id.
- Both `@proteus/database/product-test-support` and
  `@proteus/audit/product-test-support` refuse to run unless
  `NODE_ENV === "test"` exactly.
- `RESTRICTED_IMPORT_PATTERNS` blocks `@proteus/audit/product-test-support`
  everywhere by default, including `apps/web`; `PRODUCT_TEST_RESTRICTED_
  IMPORT_PATTERNS` is the only list that allows it.

## Agent Guidance

- Do not reintroduce a `TenantContext`-shaped type or field inside
  `packages/database` — that is the specific mistake this ADR corrects. Any
  future need for a real `TenantContext` from database-owned test data
  belongs in a package that can actually import `@proteus/tenancy` (today:
  `packages/audit`, via this seam, or a future package with the same
  dependency shape).
- Do not add a parameter to `createProductTestAuditContext` that lets a
  caller choose the actor or bypass the `assertTenantScope`/consistency
  checks.
- Do not treat `packages/audit/test/product-test-support.test.mjs` as an
  example of where a product's own test lives — that is `product/**`
  (ADR-020); this file exists only because it is the one place in
  Foundation's own package graph that can prove the integration end-to-end.
- Do not weaken or bypass either subpath's `NODE_ENV === "test"` guard or
  lint boundary.

## Validation

- `packages/database/test/product-test-support.test.mjs`: `tenantSlug` is
  present, matches the real `Tenant` row, and differs across two independent
  fixtures; no `TenantContext`-shaped field exists on `ProductTestTenant`.
- `packages/audit/test/product-test-support.test.mjs` (renamed, rewritten):
  `createProductTestAuditContext` returns a genuine branded context whose
  actor/tenant match the fixture; two fixtures produce two independent
  contexts; a forged (unbranded `scope`) fixture is rejected; an inconsistent
  fixture (`tenantId` disagreeing with `scope.tenantId`) is rejected with
  `InconsistentProductTestFixtureError`; the `NODE_ENV === "test"` guard
  rejects production/development/undefined; the module's exports are exactly
  `createProductTestAuditContext` and `InconsistentProductTestFixtureError`;
  and two end-to-end tests prove real interop with `withAuditTransaction`
  (commit path and rollback path), asserting the recorded audit event's
  `actorId` equals the fixture's `userId`.
- `tooling/eslint/test/import-boundary.test.mjs`: `@proteus/audit/
  product-test-support` is blocked in Foundation code and in a simulated
  product-production config, and allowed only in a simulated product-test
  config alongside both ADR-021/ADR-018 seams.
- `apps/web/test/database-import-boundary.test.mjs`: `apps/web` blocks the
  new subpath, same as the ADR-021 one.
- Scoped `tsc --noEmit` + `eslint` + `node:test` clean for `packages/database`
  (174 tests), `packages/audit` (24 tests), and `tooling/eslint` (12 tests). A
  full repo-wide build/lint/test is **recommended and deferred**
  (resource-constrained host).

## References

- ADR-021 (Product Cross-Tenant Test Support v1 — the seam this ADR extends;
  its fixture and ADR-011 §14 guidance are unchanged)
- ADR-011 §14 (the mandatory negative cross-tenant test; this ADR confirms it
  does not require exercising `withAuditTransaction`)
- ADR-013 (Audit / Event Log Foundation v1 — `withAuditTransaction`, the
  contract this ADR's adapter satisfies without modifying)
- ADR-001 (acyclic package dependency graph — why the adapter lives in
  `packages/audit`, not `packages/database` or `packages/tenancy`)
- ADR-018 / ADR-020 (the product persistence seam and code root this
  extension ultimately serves)
