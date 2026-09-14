# ADR-024 — Product Permission Registry Runtime Contract v1

Status: ACCEPTED
Implementation: IMPLEMENTED (`packages/access/src/registry.ts` —
`ensureActivePermissionRegistry`, exported from both `@proteus/access` and
`@proteus/access/server`; `packages/access/src/errors.ts`'s new
`REGISTRY_CONFLICT` `AccessErrorCode`; the canonical composition module
`apps/web/lib/permissions.ts`, scaffolded into every derived product via
`proteus create` as an ordinary `apps/web` file — no manifest change;
`authorize()` and `UNREGISTERED_PERMISSION` are UNCHANGED. Tests in
`packages/access/test/unit.test.mjs`, `apps/web/test/
permissions-registry.test.mjs`, and `tooling/installer/test/create.test.mjs`.)
Date: 2026-09-14
Implemented: 2026-09-14

## Context

A pilot product confirmed that relying on a one-time `setActivePermissionRegistry(...)`
call from a Next.js `instrumentation.ts` hook is not sufficient under
production Next.js/Turbopack (or any bundler's) multi-module-graph server
execution: route handlers, server actions, middleware, and RSC rendering can
each end up with their OWN separate instantiation of `packages/access`'s
`registry.ts` module — and therefore their own separate copy of the
module-level `let active` variable that holds "the active registry." A
single startup hook mutates only the module graph it happens to run in;
other graphs silently keep running on `registry.ts`'s bare default
(`PROTEUS_ACCESS_PERMISSIONS` only), which makes every Product permission
look unregistered there.

This was never an existing broken integration to migrate — there is no
`instrumentation.ts`, no `proteus.registry.mjs`, and no runtime-registry
composition anywhere in this repo today (confirmed by search). The design
below is green-field: it defines the contract before any derived product
needs to invent its own ad hoc bootstrap.

## Decision

### 1. `ensureActivePermissionRegistry` — idempotent, module-graph-local activation

```ts
export function ensureActivePermissionRegistry(registry: PermissionRegistry): PermissionRegistry;
```

Added to `packages/access/src/registry.ts`, alongside the existing
`setActivePermissionRegistry` / `getActivePermissionRegistry` /
`resetActivePermissionRegistry`. Semantics:

- **First call in a module graph**: installs `registry` as the active one,
  records its permission-id set, returns it.
- **A later call in the SAME graph with the SAME effective permission-id
  set** (order-insensitive; namespace/description text never compared, only
  which ids exist — the only thing `authorize()`'s `.has(id)` ever reads): a
  no-op. Returns the ORIGINALLY installed registry object, not a new one.
- **A later call in the SAME graph with a DIFFERENT id set**: throws
  `AccessError("REGISTRY_CONFLICT")` — a new `AccessErrorCode` alongside the
  existing `REGISTRY_MALFORMED_ID` / `REGISTRY_NAMESPACE_MISMATCH` /
  `REGISTRY_DUPLICATE_ID` family — naming both id-set sizes. The active
  registry is left completely unchanged when this throws. Two different
  composed registries active in sequence in one runtime is a configuration
  bug (e.g. two competing bootstrap modules), never something to silently
  paper over by replacing authorization state.
- **No cross-module-graph state sharing of any kind** — no `globalThis`, no
  cross-process coordination (confirmed: zero precedent for that pattern
  anywhere in this codebase). Correctness comes from calling this in every
  graph that authorizes (§3), not from one graph's call reaching another's.
  This is what makes the fix generic rather than bundler-specific: it
  corrects the actual root cause (module-graph-local state is normal ES
  module behavior, true under webpack, Turbopack, or any other bundler),
  not a Turbopack quirk.

### 2. `authorize()`, `UNREGISTERED_PERMISSION`, and Platform Admin are UNCHANGED

`authorize()` still does exactly one thing with the registry:
`getActivePermissionRegistry().has(permission)`, throw in dev/test / DENY +
loud audit in production on a miss — the exact existing branch, untouched.
Since that gate runs before any RBAC/Platform-Admin logic in the function,
an unregistered permission still fails closed regardless of Platform Admin
status: ADR-019's override semantics need no change, because nothing about
*how* a registry is reached changes — only how reliably it's *populated*
before `authorize()` runs. `authorize()` does not discover Product modules,
does not accept a registry argument, and is not made aware this ADR exists.

### 3. `setActivePermissionRegistry` / `resetActivePermissionRegistry` — unchanged behavior, one addition

`setActivePermissionRegistry` remains the raw, unconditional, always-overwrite
primitive it always was — no guard, no idempotency, no conflict detection.
Tests keep using it exactly as before to swap registries freely between
cases. `resetActivePermissionRegistry` additionally now clears
`ensureActivePermissionRegistry`'s own idempotency tracking (the recorded
id-set), so test teardown returns to a fully pristine state — not just a
pristine registry — and a subsequent `ensure()` call in a fresh test case is
treated as a genuine first call, never a stale conflict.

### 4. Export surface: both `@proteus/access` and `@proteus/access/server`

`ensureActivePermissionRegistry` is exported from both barrels, exactly
following the existing precedent for every other registry mutator/reader
(`setActivePermissionRegistry` / `getActivePermissionRegistry` /
`buildPermissionRegistry` are already dual-exported this way). No broader
redesign of `@proteus/access`'s export shape was made or is needed —
`resetActivePermissionRegistry` stays safe-barrel-only, matching its
existing test/teardown-only asymmetry.

### 5. Canonical application integration: `apps/web/lib/permissions.ts`

Correctness must not depend on every authorization call site remembering a
separate side-effect import. The mechanism: ONE server-only module,
scaffolded by `proteus create` into every derived product, that (a) composes
the Foundation permission lists (and the product's own, once it has one),
(b) calls `ensureActivePermissionRegistry(...)` at module initialization,
and (c) re-exports `requirePermission` / `authorize` — so importing the
authorization entrypoint from this module, instead of straight from
`@proteus/access/server`, automatically guarantees the registry has been
ensured in that exact server module graph. This works because of standard
ES module semantics, not anything Next.js- or bundler-specific: a module's
top-level code runs exactly once per module-graph instantiation of that
module, the first time anything in that graph imports it.

`apps/web/AGENTS.md`'s permission-check cookbook now points at `lib/permissions.ts`
as the import source, not `@proteus/access/server` directly.

`instrumentation.ts` MAY also call `ensureActivePermissionRegistry(...)` —
harmless (idempotent) and catches a misconfigured registry at process start
in whichever graph `instrumentation.ts` itself runs in — but it is
explicitly documented as optional defense-in-depth, never the contractual
guarantee, since Next.js does not run it inside every server module graph
(e.g. Edge middleware).

### 6. `proteus create` scaffolds the canonical composition point

`apps/web/lib/permissions.ts` ships in the Proteus source, composing ONLY
the four Foundation core permission lists (`PROTEUS_ACCESS_PERMISSIONS`,
`PROTEUS_AUDIT_PERMISSIONS`, `PROTEUS_INVITE_PERMISSIONS`,
`PROTEUS_DIRECTORY_PERMISSIONS` — the same four `tooling/installer/src/
permissions.ts` already composes for the deploy-time catalog sync), with a
commented-out, clearly marked spot for the product's own `proteus.registry.mjs`-sourced
list. A fresh derived product gets a working, type-checking, Foundation-only
registry from `proteus create` alone — no product permission required to
compile or pass tests — and one obvious, explicit place to extend when it
adds its first one. No manifest change was needed: the file lives under
`apps/web/`, already an inherited `roots` entry.

## Rationale

The fix targets the actual failure mode (module-graph-local state, a normal
property of ES modules under any bundler) rather than pattern-matching
Turbopack specifically, so it generalizes to whatever multi-graph execution
model a future Next.js version, a different framework, or a different
deployment target introduces. Making the activation function idempotent and
conflict-detecting — rather than leaving `setActivePermissionRegistry`'s
unconditional-overwrite behavior as the only option — turns a class of silent
misconfiguration (two different composed registries active in the same
runtime, one clobbering the other with no signal) into an explicit, loud
failure at the exact point it occurs. Threading the guarantee through a
single canonical import (`lib/permissions.ts`) rather than a documentation
rule ("remember to call ensure() everywhere") removes the human-discipline
dependency the original `instrumentation.ts`-only design implicitly relied on.

## Alternatives Considered

- **`globalThis`-keyed shared state**, so every module graph reads the SAME
  underlying registry object. Rejected — no precedent anywhere in this
  codebase, and it ties correctness to assumptions about a specific
  runtime's global-object behavior across isolates/workers/edge functions
  that may not hold uniformly across every deployment target Proteus
  supports. The module-graph-local + canonical-import design achieves the
  same practical guarantee without that dependency.
- **Make `authorize()` accept a registry (or a Product module list) as a
  parameter.** Rejected per the explicit constraint: `authorize()` stays
  focused on the authorization decision; it must not discover Product
  modules or require a registry argument on every call. Every existing
  caller of `authorize()`/`requirePermission()` keeps its exact current
  call shape.
- **Rely on `instrumentation.ts` alone, better documented.** Rejected as
  insufficient by the pilot product's finding itself — Next.js does not
  guarantee `instrumentation.ts` runs inside every server module graph that
  can reach `authorize()` (e.g. Edge middleware), so no amount of
  documentation makes a single hook a reliable guarantee.
- **Compare full descriptor equality (id + namespace + description) for the
  idempotency check**, not just the id set. Rejected — namespace is
  derivable from id (redundant), and description is pure catalog/documentation
  metadata `authorize()` never reads; comparing only what's authorization-relevant
  keeps the no-op path from firing spuriously on a harmless wording change
  elsewhere in a descriptor's `description`.

## Consequences

- `apps/web/package.json` gains `@proteus/access`, `@proteus/audit`,
  `@proteus/invites`, and `@proteus/directory` as real dependencies (needed
  for `lib/permissions.ts` to resolve) — previously apps/web had none of
  these wired in at all, since no runtime permission composition existed.
- A product test/build against `apps/web` now typechecks/lints a real,
  working permission-registry composition from day one, even with zero
  product permissions declared.
- `docs/adr/ADR-012-access-rbac-foundation-v1.md` §5 and `packages/access/AGENTS.md`
  are amended to point at `ensureActivePermissionRegistry` + the
  `lib/permissions.ts` pattern as the recommended activation path;
  `setActivePermissionRegistry` remains documented as the lower-level
  primitive it always was.

## Invariants

- `ensureActivePermissionRegistry` never changes the active registry when
  the candidate's permission-id set differs from what was already ensured
  in this module graph — it throws instead.
- `ensureActivePermissionRegistry` never rebuilds/replaces the active
  registry object on a same-id-set repeat call — it returns the original.
- `authorize()`'s `UNREGISTERED_PERMISSION` throw (dev/test) / DENY + audit
  (production) branches are byte-for-byte unchanged by this ADR.
- The Platform Admin override (ADR-019/021/022) is checked, exactly as
  before, only AFTER the registry gate — an unregistered permission is
  never overridable.
- `resetActivePermissionRegistry()` always clears both the active registry
  AND `ensureActivePermissionRegistry`'s own recorded id-set.
- No `globalThis` key, module cache hack, or cross-process mechanism is used
  to share registry state across module graphs.

## Agent Guidance

- Do not call `setActivePermissionRegistry` from application/product code —
  it is the raw primitive tests use to swap freely; use
  `ensureActivePermissionRegistry` (via `lib/permissions.ts`) instead.
- Do not import `requirePermission`/`authorize` directly from
  `@proteus/access/server` in application code — import them from
  `lib/permissions.ts` so the registry is guaranteed ensured in that module
  graph.
- Do not add a registry parameter to `authorize()`/`requirePermission()`, and
  do not have `@proteus/access` discover or import a Product's permission
  module — the composition happens one layer up, in the application.
- Do not treat `instrumentation.ts` as sufficient on its own for permission
  registry activation — document it as optional defense-in-depth only.
- Do not weaken `UNREGISTERED_PERMISSION`'s fail-closed behavior or the
  Platform Admin override ordering while working on registry activation —
  neither is in scope for this contract.

## Validation

- `packages/access/test/unit.test.mjs`: first `ensure()` installs the
  registry and returns it; an identical effective id-set (different list
  order, different description text) is a no-op returning the ORIGINAL
  registry object; a different id-set throws `AccessError("REGISTRY_CONFLICT")`
  and leaves the active registry unchanged; `resetActivePermissionRegistry()`
  clears the idempotency state so a subsequent different `ensure()` is
  accepted as a fresh first call.
- `apps/web/test/permissions-registry.test.mjs` (new, source-level, mirroring
  this app's existing file-reading test style — no compiled dist / TS loader
  for `node --test` here): `lib/permissions.ts` is `server-only`; it uses
  `ensureActivePermissionRegistry`, never `setActivePermissionRegistry`; it
  composes all four Foundation permission lists; it re-exports
  `requirePermission`/`authorize`; it has an explicit, commented product-list
  slot with no product namespace hardcoded.
- `tooling/installer/test/create.test.mjs`: `apps/web/lib/permissions.ts`
  survives a clean `proteus create` (added to the existing allowlist-copy
  assertion — an ordinary file under an already-inherited root, no new
  exclusion-gate logic).
- Scoped `tsc --noEmit` + `eslint` + `node:test` clean for `packages/access`
  (33 tests), `apps/web` (18 tests), and `tooling/installer` (193 tests). A
  full repo-wide build/lint/test is **recommended and deferred**
  (resource-constrained host).

## References

- ADR-012 (Access RBAC Foundation v1 — the registry/`authorize()` contract this ADR refines, not replaces)
- ADR-019 / ADR-021 / ADR-022 (Platform Admin semantics — confirmed unaffected)
- ADR-016 §23 (`proteus.registry.mjs` / `permissions:sync` — the deploy-time catalog path this ADR's runtime path stays distinct from)
- ADR-020 (Product-Owned Code Root v1 — why no `proteus create` manifest change was needed: `apps/web` is already an inherited root)
