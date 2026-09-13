# ADR-021 — Product Cross-Tenant Test Support v1

Status: ACCEPTED
Implementation: IMPLEMENTED (`packages/database/src/product-test-support.ts` —
`createProductTestTenant` / `cleanupProductTestTenant`; the new
`@proteus/database/product-test-support` subpath in `packages/database/
package.json`; the lint boundary in `tooling/eslint/index.js`
(`RESTRICTED_IMPORT_PATTERNS` + the new `PRODUCT_TEST_RESTRICTED_IMPORT_
PATTERNS` export) and `apps/web/eslint.restricted-imports.mjs`; boundary
tests in `tooling/eslint/test/import-boundary.test.mjs` and `apps/web/test/
database-import-boundary.test.mjs`; functional tests in `packages/database/
test/product-test-support.test.mjs`.)
Date: 2026-09-13
Implemented: 2026-09-13
Extended by: [ADR-022](ADR-022-product-test-actor-context-v1.md) — Product Test
Actor Context v1. `ProductTestTenant` gains one plain field, `tenantSlug`; the
separate `@proteus/audit/product-test-support` seam's
`createProductTestAuditContext(fixture)` converts this fixture into a real
`TenantContext` for exercising `withAuditTransaction`. This ADR's own fixture
(`scope`) and guidance are otherwise unchanged by that extension.

## Context

ADR-011 §14 requires every consuming-product tenant-owned model to ship its
own **mandatory negative cross-tenant test**: create two tenants, attempt a
cross-tenant read/update/delete, assert it fails. ADR-018 gives a product a
production seam for its tenant-owned persistence (`@proteus/database/product`
— `withProductTenantDb`), and ADR-020 gives it a physical code root
(`product/<product-name>/`) to write that test in. Neither answers the
remaining question: **how does a test under `product/**` get the disposable
Foundation identity/tenancy state — a `User`, a `Tenant`, and the ACTIVE
membership between them — the negative cross-tenant test actually needs?**

Foundation already solves this for its OWN test suites via
`@proteus/database/test-support` (`packages/database/src/test-support.ts`):
a wide, deliberately unrestricted internal contract — the raw Prisma client,
direct `TenantStatus` / `TenantMembershipStatus` mutation, RBAC role
fixtures, invite/audit/file fixtures, an access-scope bypass, and more. It
exists so Foundation's own isolation/resolution tests can set up any state
they need without touching production control-plane code. Handing this
contract to product test code wholesale would be a real widening of the
Foundation/Product boundary ADR-018/ADR-020 just drew: a product test could
mutate any tenant's status, forge RBAC grants, or reach the base Prisma
client directly — none of which a negative cross-tenant test needs, and all
of which undermine the isolation the test is supposed to be proving.

## Decision

### 1. A new, narrow subpath: `@proteus/database/product-test-support`

A new module, `packages/database/src/product-test-support.ts`, exposes
exactly two functions and one type:

```ts
export interface ProductTestTenant {
  readonly tenantId: string;
  readonly userId: string;
  readonly scope: TenantScope; // pass directly to withProductTenantDb
}

export async function createProductTestTenant(): Promise<ProductTestTenant>;
export async function cleanupProductTestTenant(fixture: ProductTestTenant): Promise<void>;
```

`createProductTestTenant()` atomically creates one disposable `User`, one
disposable `Tenant`, and the ACTIVE membership connecting them — reusing
`SystemDataAccess.provisionTenant`, the exact primitive `packages/database`'s
own isolation tests already use for this — and returns a genuine, branded
`TenantScope` for the new tenant, ready to pass straight into
`@proteus/database/product`'s `withProductTenantDb`. A negative cross-tenant
test calls it **twice** for the two independent tenants ADR-011 §14 needs.
`cleanupProductTestTenant()` deletes the `Tenant` (cascading its membership)
and the `User` — the same deterministic teardown Foundation's own test
strategy already requires (every existing isolation/resolution test suite
tears down its fixtures in an `after()` hook against a real dev Postgres;
there is no mocking to fall back on).

### 2. What it reuses, and what it deliberately does not expose

**Reuses** existing Foundation test-fixture internals rather than
reimplementing them: `createTestUser` / `deleteTestUser` (identity) and
`SystemDataAccess.provisionTenant` (tenant + ACTIVE membership, atomically)
— the same functions `@proteus/database/test-support` and Foundation's own
isolation tests already call.

**Does NOT expose:**
- `@proteus/database/test-support`'s full internal contract — no raw Prisma
  client, no direct `TenantStatus`/`TenantMembershipStatus` mutation, no RBAC
  role fixtures, no invite/audit/file fixtures, no access-scope bypass. This
  seam wraps exactly the three primitives a cross-tenant test needs (user,
  tenant, membership) and nothing more.
- `SystemDataAccess` / `SystemOperationContext` / `provisionTenant` /
  `provisionTenantWithOwnerAccess`, or any other production control-plane/
  admin API. `createProductTestTenant` uses `SystemDataAccess` internally to
  build the fixture; it is never returned to, or constructible by, the
  caller.
- Any RBAC (`Role` / `RoleAssignment`) fixture — a negative cross-tenant test
  needs only tenant identity, never a permission grant.
- Any product-domain fixture. Foundation does not define what a product's
  tenant-owned models look like (ADR-018) or how `product/<name>/` is
  organized internally (ADR-020); this seam stays at the identity/tenancy
  layer only.

### 3. TEST-ONLY, enforced twice

**Lint boundary (primary).** `@proteus/database/product-test-support` is
added to the shared `RESTRICTED_IMPORT_PATTERNS`
(`tooling/eslint/index.js`) — blocked everywhere by default, exactly like
every other internal subpath, and blocked in `apps/web` too
(`apps/web/eslint.restricted-imports.mjs`), the same treatment
`@proteus/database/test-support` already gets there. A product-owned
package must allow it **only for its own test files**, never package-wide:
`tooling/eslint` now also exports `PRODUCT_TEST_RESTRICTED_IMPORT_PATTERNS`
— `RESTRICTED_IMPORT_PATTERNS` minus exactly the two consuming-product seams
a product test legitimately uses (`@proteus/database/product` and
`@proteus/database/product-test-support`). A product's `eslint.config.js`
applies this list ONLY to a `files: ["**/*.test.*"]` (or equivalent) block;
its production files keep the plain `RESTRICTED_IMPORT_PATTERNS` minus only
`@proteus/database/product` (the same shape `apps/web`'s
`APP_RESTRICTED_IMPORT_PATTERNS` already uses) — so `product-test-support`
stays blocked outside test files even though both seams ship in the same
`packages/database` and are consumed by the same `product/<name>/` package.

**Runtime guard (defense in depth).** Both functions throw immediately
unless `process.env.NODE_ENV === "test"` EXACTLY — production, development,
and any undefined/other value are all rejected. This is strictly test-only,
not merely "not production" (an earlier draft of this ADR used a
production-only check, mirroring `packages/access/src/server/authorize.ts`'s
`isProductionEnv` / `packages/mail/src/server/send-mail.ts`; it was
tightened before acceptance because "not production" still let the seam run
under an ordinary `pnpm dev` or ad hoc local script). Since this repository's
OWN `test` scripts never set `NODE_ENV=test` (every Foundation package's
`test` script is `pnpm run build && node --test test/`, unchanged), using
this seam is a positive obligation on the CALLER: a product's own test
invocation must explicitly set it, e.g. `NODE_ENV=test node --test test/`.
This guard does not, by itself, prove the caller is a genuine test file —
the lint boundary above is what confines the seam to test files — but unlike
a production-only check it also closes off every non-test invocation, not
only a production one.

## Rationale

Mirroring `@proteus/database/product`'s (ADR-018) exact shape — a narrow,
purpose-built seam carved out of much more powerful internals, documented
with an explicit "does NOT expose" list, gated by the same lint mechanism —
keeps this addition consistent with how Proteus already draws every other
Foundation/Product boundary, rather than inventing a new pattern. Reusing
`createTestUser` and `provisionTenant` (not reimplementing user/tenant
creation) keeps exactly one source of truth for "what a disposable test
Tenant/User looks like." The two-function surface is deliberately as small
as it can be: a negative cross-tenant test needs disposable identity/tenancy
state and nothing else — it does not need to control tenant status, does not
need RBAC, and Foundation must not guess at product-domain fixtures it has
no way to know the shape of.

## Alternatives Considered

- **Allow product code to import `@proteus/database/test-support` directly**
  (e.g. by adding `product/*` to its lint allowlist). Rejected — that
  contract is unrestricted by design for Foundation's own use (raw Prisma
  client, direct status mutation, RBAC/invite/audit/file fixtures); handing
  it to product test code would reopen exactly the boundary ADR-018/ADR-020
  just closed, for a feature (mandatory negative cross-tenant tests) that
  needs a tiny fraction of it.
- **Have a product hand-roll its own fixtures** via `@proteus/tenancy` /
  `@proteus/access` public APIs (e.g. provisioning a tenant through a real
  HTTP-shaped resolution flow). Rejected as the default path — those APIs
  assume a resolved actor/session and are considerably heavier for a unit
  test; they also do not by themselves solve "how do I get a `TenantScope`
  to hand to `withProductTenantDb`" without reaching for tenancy internals a
  product must never import.
- **A single combined "two-tenant fixture" function** (returning both
  tenants from one call) instead of a function called twice. Rejected — it
  would bake in an assumption (a test always wants exactly two, all created
  together) that the two-call, single-purpose shape does not; calling
  `createProductTestTenant()` twice is no more verbose and stays composable
  for a test that wants three tenants, or two created at different points.
- **File-glob-only enforcement with no runtime guard** (matching how
  `@proteus/database/test-support` is enforced today — package-wide "off",
  not actually file-scoped, per its own aspirational doc comment). Rejected
  for this NEW seam: since it is being designed today rather than
  inherited, it is held to a tighter standard — an actually file-scoped
  recommended pattern (`PRODUCT_TEST_RESTRICTED_IMPORT_PATTERNS`) plus a
  runtime guard neither existing test-support module has.

## Consequences

- `packages/database`'s own test suite gains
  `test/product-test-support.test.mjs`, exercising the new seam exactly as a
  product test would (create, use with `withProductTenantDb`, clean up,
  production-guard).
- `tooling/eslint` gains a new export, `PRODUCT_TEST_RESTRICTED_IMPORT_
  PATTERNS`, alongside `RESTRICTED_IMPORT_PATTERNS` — both are needed by a
  future product-owned package's own `eslint.config.js` (production vs. test
  files respectively). Foundation does not write that config file today
  (ADR-020 — Foundation does not define `product/<name>/`'s internal
  structure); this ADR only makes the two building blocks it needs exist and
  documents the exact pattern to copy.
- `apps/web` gains one more blocked group
  (`@proteus/database/product-test-support`), consistent with how it already
  blocks `@proteus/database/test-support`.

## Invariants

- `@proteus/database/product-test-support` exposes exactly
  `createProductTestTenant`, `cleanupProductTestTenant`, and the
  `ProductTestTenant` type — nothing else (asserted by a closed-surface
  test).
- Neither function ever returns a `SystemDataAccess`, a
  `SystemOperationContext`, or the base Prisma client to its caller.
- Neither function ever creates a `Role` or `RoleAssignment`.
- Both functions throw unless `NODE_ENV === "test"` exactly — production,
  development, and undefined/other are all rejected.
- `RESTRICTED_IMPORT_PATTERNS` blocks `@proteus/database/product-test-support`
  everywhere by default, including `apps/web`.
- `PRODUCT_TEST_RESTRICTED_IMPORT_PATTERNS` differs from
  `RESTRICTED_IMPORT_PATTERNS` by exactly two groups:
  `@proteus/database/product` and `@proteus/database/product-test-support`.

## Agent Guidance

- Do not widen this seam with a product-domain fixture, an RBAC helper, or a
  direct status-mutation function "for convenience" — if a product test
  needs more than disposable identity/tenancy state, that is either a
  product-owned test helper built on top of this seam (in the product's own
  code) or a signal to raise as a new Foundation question, not a reason to
  grow this module.
- Do not allowlist `@proteus/database/product-test-support` package-wide in
  a product's `eslint.config.js` ("off"-style). Use
  `PRODUCT_TEST_RESTRICTED_IMPORT_PATTERNS` scoped to that package's test
  files only.
- Do not import `@proteus/database/test-support` from product code under any
  circumstance — this ADR's seam exists precisely so that never needs to
  happen.

## Validation

- `packages/database/test/product-test-support.test.mjs`: fixture creation
  (User + Tenant + ACTIVE membership + valid `TenantScope`), two independent
  fixtures from two calls, the returned scope working with
  `withProductTenantDb`, no RBAC side effects, deterministic cleanup, the
  strict `NODE_ENV="test"` guard on both functions (rejecting production,
  development, and undefined), and a closed-exports check.
- `tooling/eslint/test/import-boundary.test.mjs`: the new subpath is blocked
  in Foundation code and in a simulated product-production config, allowed
  only in a simulated product-test config (alongside `@proteus/database/
  product`), and every other internal subpath remains blocked even in the
  product-test config.
- `apps/web/test/database-import-boundary.test.mjs`: `apps/web` blocks the
  new subpath, same as `@proteus/database/test-support`.
- Scoped `tsc --noEmit` + `eslint` + `node:test` clean for `packages/database`,
  `tooling/eslint`, and the touched `apps/web` test. A full repo-wide
  build/lint/test is **recommended and deferred** (resource-constrained
  host).

## References

- ADR-011 §14 (the mandatory negative cross-tenant test this seam exists to
  support)
- ADR-018 (Product Persistence Foundation v1 — `@proteus/database/product`,
  the seam this ADR's design mirrors and whose fixtures this seam feeds)
- ADR-020 (Product-Owned Code Root v1 — `product/<product-name>/`, where a
  product test consuming this seam physically lives)
- ADR-006 (Prisma data access boundary — the general pattern of a narrow
  public seam over an internal module)
