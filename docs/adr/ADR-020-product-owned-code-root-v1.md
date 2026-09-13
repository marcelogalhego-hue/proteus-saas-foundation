# ADR-020 — Product-Owned Code Root v1

Status: ACCEPTED
Implementation: IMPLEMENTED (`product/*` added to `pnpm-workspace.yaml`; the
empty canonical scaffold `product/README.md` + `product/.gitkeep`;
`tooling/installer/template-manifest.mjs`'s `roots` + new `productOwnedRoot`
exclusion gate, mirrored in `proteus.template.json` and enforced in
`create-core.mjs`; ownership documentation in root `AGENTS.md`,
`apps/web/AGENTS.md`, and `ARCHITECTURE.md` §18.0. Gated by
`tooling/installer/test/create.test.mjs`.)
Date: 2026-09-13
Implemented: 2026-09-13

## Context

A pilot product is about to author its first real product-domain code. Today,
Proteus has two established locations for product work: `apps/web` (the
composition/routing shell — routes, server actions, UI, wiring) and, for
tenant-owned Prisma persistence specifically, `packages/database/prisma/schema/
product/**` (ADR-018, Product Persistence Foundation v1). Neither gives a
product a place to keep its own domain/application/repository/UI **code**
(as opposed to Prisma schema) physically separate from Proteus's own
composition-shell code inside `apps/web` — everything not backed by a
tenant-owned Prisma model has, until now, had to live inside `apps/web`
itself, mixed in with Foundation-shipped scaffolding (auth screens, account
settings, shell, theme).

This was raised as a generic Foundation architecture question (not an
pilot-specific feature request): should Proteus formally recognize a
`product/<product-name>/` root, and if so, what is the minimum contract
required now — workspace recognition, `proteus create` handling, and the
ownership documentation a future `proteus update` will need to respect?

Unlike ADR-018's Prisma case, nothing about plain TypeScript/React code
technically *forces* physical coupling — pnpm workspaces and Turborepo
already separate `apps/*` / `packages/*` / `tooling/*` cleanly. This decision
is a pure discipline/convention choice, made deliberately *before* the first
real product-domain code is written rather than after, following the same
instinct as ADR-012 and ADR-018: define the boundary while there is nothing
yet on the wrong side of it.

## Decision

### 1. `product/*` is a first-class workspace root

`pnpm-workspace.yaml` gains `"product/*"` alongside `"apps/*"`, `"packages/*"`,
`"tooling/*"`. Each direct child of `product/` (e.g. `product/<product-name>/`)
is a pnpm workspace package like any other; it participates in `turbo run
build|lint|typecheck|dev` automatically once it has its own `package.json` —
**no `turbo.json` change is needed**, since Turborepo's tasks are workspace-
package-driven, not path-filtered.

### 2. The three-way ownership boundary

- **`packages/*`** — Proteus Foundation / reusable capabilities. Unchanged.
- **`apps/web`** — the application/composition shell: routing, Foundation-
  shipped generic UI (auth, account, shell, theme), and the wiring that
  composes `@proteus/*` packages (and, when used, `product/<product-name>`
  packages).
- **`product/<product-name>/`** — a product's OWN domain/application/
  repository/UI code, when the product wants it physically separate from the
  composition shell. **Optional**, not mandatory: a product may still keep
  everything in `apps/web` if it prefers; nothing in this decision forces a
  migration.

### 3. Foundation does not define `product/<product-name>/`'s internal structure

Whether a product's `product/<product-name>/` is one package or several, how
domain/application/repository/UI subdivide inside it, and what it's named
internally are entirely the product's decision. Proteus recognizes and
protects the root; it does not prescribe what goes inside it. (If a product
later wants finer-grained internal packages — e.g. `product/<name>/domain`,
`product/<name>/ui` as separate workspace packages — that is an additional
glob the product's own, now-forked `pnpm-workspace.yaml` can add; Proteus
does not need to pre-plan every possible internal shape.)

### 4. `proteus create` scaffolds it empty, and excludes it when re-seeding

Mirroring ADR-018's `productPersistence` gate exactly:

- **`roots`** in `tooling/installer/template-manifest.mjs` (and its
  byte-mirrored `proteus.template.json`) gains `"product"`, so a fresh
  `proteus create` from Proteus foundation source copies the canonical empty
  scaffold — `product/README.md` + `product/.gitkeep` — into every new
  derived project. Inert by default: nothing forces a product to populate it.
- A new **`productOwnedRoot`** manifest block (`{ prefix: "product/",
  keepBasenames: ["README.md", ".gitkeep"] }`) drives a new exclusion gate in
  `create-core.mjs` (gate 2e, alongside ADR-018's gate 2d): when `proteus
  create` runs **FROM an existing derived product** (to seed a *different*,
  new product), everything that product authored under `product/**` is
  dropped — only the two canonical scaffold basenames survive. This prevents
  one product's real domain code from leaking into an unrelated new product.
  A path merely containing a `product` segment elsewhere (e.g.
  `apps/web/app/product/page.tsx`) is unaffected — only a path actually
  rooted at `product/` matches.

### 5. `product/**` is product-owned — a future `proteus update` must not overwrite it

There is **no** `proteus update` / sync / upgrade operation today
(`ARCHITECTURE.md` §18.2 remains an open question). This ADR does not design
one. It does, however, record a constraint that future design must honor:
**`product/**` is entirely product-owned from inception** — Proteus ships it
empty, so (unlike `apps/web` or `packages/*`, where a future updater must
solve the harder problem of distinguishing unchanged-inherited content from
product modifications, §18.2 dimension C) a future update/sync mechanism can
simply **skip `product/**` entirely** rather than diff it, and must never
overwrite it implicitly.

## Rationale

A physical boundary (a separate workspace root), not merely a documented
convention, is achievable here with zero technical cost — pnpm/Turborepo
already support it natively — so there is no reason to settle for a weaker,
logical-only boundary the way ADR-018 had to for the Prisma case. Defining it
now, before the pilot product writes its first domain code, costs one workspace glob,
one manifest root, one exclusion gate, and a documentation pass; defining it
after real product code already exists inside `apps/web` would require an
actual migration. The contract is kept deliberately minimal — recognition +
`create` handling + documentation — because nothing today requires more: the
internal shape of `product/<product-name>/` and the `proteus update` design
are both separable decisions that should wait for real evidence (the same
discipline ADR-018 §9 and `ARCHITECTURE.md` §18.2 already apply).

## Alternatives Considered

- **Do nothing; keep all product code inside `apps/web`.** Rejected as the
  *only* option — it remains available (see §2, "optional, not mandatory"),
  but leaves no path for a product that wants physical separation, and risks
  the boundary being invented ad hoc, inconsistently, per product.
- **Model `product/<name>` as a nested Prisma-style logical boundary inside
  `apps/web`** (a documented subfolder convention, no new workspace root).
  Rejected: unlike the Prisma case, there is no technical reason to accept a
  weaker boundary — a real workspace package is strictly better and equally
  cheap.
- **Define `product/<product-name>`'s internal structure now** (e.g.
  mandating `domain/`, `application/`, `ui/` subfolders). Rejected per the
  explicit scope of this decision — that is product-specific design, not a
  Foundation concern, and doing it now would be designing a pilot product's
  structure under the guise of a generic decision.
- **Design `proteus update`/sync now so `product/**` protection is actually
  enforced.** Rejected/deferred — no such command exists to attach protection
  to, and root `AGENTS.md` / `ARCHITECTURE.md` §18.2 already instruct against
  inventing one ahead of real need. The correct minimum action now is the
  documented constraint (§5), not an enforcement mechanism.

## Consequences

- New derived products (and the pilot product, on its next `proteus create`-based
  refresh or manually) gain an empty `product/` directory; nothing existing
  breaks, since the glob matches zero real packages until a product adds one.
- `apps/web` keeps its current role and contents unchanged — this is
  additive, not a migration (there is no existing product-domain code to
  move: the pilot product has none yet).
- `tooling/installer/test/create.test.mjs`'s manifest/exclusion tests gain
  the `product` root and a `productOwnedRoot` exclusion case, following the
  same fixture shape as the existing ADR-018 test.
- Documentation in root `AGENTS.md`, `apps/web/AGENTS.md`, and
  `ARCHITECTURE.md` now names `product/<product-name>/` as a recognized
  option wherever "where should this code go?" is answered, alongside
  `apps/web`.

## Invariants

- `product/*` is a recognized pnpm workspace root; the Proteus foundation
  source ships it with only `README.md` and `.gitkeep`.
- `proteus create`, run FROM a derived product, never inherits anything under
  `product/**` beyond those two canonical basenames.
- A path with `product` as a segment anywhere OTHER than the root
  (`apps/web/app/product/**`, etc.) is never affected by the `productOwnedRoot`
  gate.
- Foundation code (`packages/*`, `tooling/*`) never depends on, imports from,
  or defines the internal structure of `product/<product-name>/`.
- `proteus.template.json` and `tooling/installer/template-manifest.mjs`
  remain in sync (asserted by existing test); any future change to one is
  made in both.

## Agent Guidance

- Do not design or scaffold a pilot product's (or any product's) internal
  `product/<product-name>/` structure as part of Foundation work — that is
  the product's decision.
- Do not implement, stub, or design a `proteus update` / sync command as part
  of this decision — `ARCHITECTURE.md` §18.2 remains open; surface a need for
  it rather than inventing one.
- Do not treat `product/*` as mandatory — a product may still keep its code
  in `apps/web`; this ADR adds an option, it does not deprecate the existing
  one.
- When asked "where does this product code go," offer both `apps/web` and
  `product/<product-name>/` per the boundary in §2, and do not silently pick
  one without it being the product's call.

## Validation

- `tooling/installer/test/create.test.mjs`: manifest coverage asserts
  `"product"` is in `TEMPLATE_MANIFEST.roots`; a new test mirrors the existing
  ADR-018 persistence-exclusion test — a source tree shaped like a derived
  product with real content under `product/<name>/**` has all of it excluded
  except `product/README.md` / `product/.gitkeep`, while an unrelated
  `product`-segment path elsewhere is untouched; the existing allowlist test
  is extended to expect `product/README.md` / `product/.gitkeep` to survive a
  clean-source `create`.
- `proteus.template.json is byte-identical to the code-owned manifest` passes
  unchanged (regenerated from the manifest).
- Scoped `tsc --noEmit` + `eslint` + `node:test` clean for
  `tooling/installer`. A full repo-wide build/lint/test is **recommended and
  deferred** (resource-constrained host).

## References

- ADR-001 (monorepo topology, acyclic dependency graph)
- ADR-017 (Project Initialization Foundation v1 — `proteus create`, the
  template manifest, the fail-closed allowlist copy this ADR extends)
- ADR-018 (Product Persistence Foundation v1 — the precedent this ADR
  generalizes: a reserved product-owned area, an empty Foundation scaffold,
  a `create`-time exclusion gate, and an explicit "not the final word, input
  to §18.2" framing)
- `ARCHITECTURE.md` §18.0 (this decision), §18.2 (Derived Product Foundation
  Updates — the still-open question this ADR records a constraint for,
  without resolving it)
