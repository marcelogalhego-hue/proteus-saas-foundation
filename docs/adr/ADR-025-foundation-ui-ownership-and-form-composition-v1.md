# ADR-025 — Foundation UI Ownership and Product Form Composition v1

Status: ACCEPTED
Implementation: IMPLEMENTED (`packages/ui` activated as `@proteus/ui`; the
11 shadcn primitives previously at `apps/web/components/ui/**` moved to
`packages/ui/src/components/ui/**` with no styling/behavior change; every
`apps/web` consumer re-pointed at `@proteus/ui`; `apps/web/components/ui/`
deleted; a new generic form-composition layer —
`FormContainer`/`FormSection`/`FormGrid`/`FormFieldGroup`/`FormActions` — added
under `packages/ui/src/form/**`. Documentation in root `AGENTS.md`,
`apps/web/AGENTS.md`, `packages/ui/AGENTS.md`, `product/README.md`, and
`ARCHITECTURE.md` §9d / §17. Gated by `packages/ui/test/*`,
`apps/web/test/ui-ownership.test.mjs`, and existing scoped
typecheck/lint/test.)
Date: 2026-09-14
Implemented: 2026-09-14

## Context

A pilot product is building its first real Product administration forms and
raised a Product Form Design System question: does Proteus's existing
shadcn/Tailwind stack already provide a sufficient composition model for
polished forms, or does Foundation need to add a small generic layer? The
prior report (Foundation map audit) concluded the raw shadcn primitives were
sufficient as raw material but that no generic page/section/grid/field/
actions composition existed anywhere, and recommended a small
`apps/web/components/form/**` layer.

Before implementing that, a real architectural problem was raised: ADR-020
(Product-Owned Code Root v1) makes `apps/web` the composition SHELL and
`product/<product-name>/` an optional, physically separate workspace root for
a product's own domain/application/repository/UI code — and `apps/web`
composes `product/<product-name>/`, never the reverse. Putting the new
form-composition layer (and, by extension, the shadcn primitives it builds
on) under `apps/web/components/**` would force a `product/<product-name>/`
package that wants to use it to add `"web"` as a workspace dependency — an
inversion of ADR-020's composition direction, and exactly the kind of ad hoc
cross-dependency ADR-001's acyclic package graph exists to prevent.

Investigation found the fix did not require inventing anything: `packages/ui`
(`@proteus/ui`) already exists in the workspace — present since the original
foundation-consolidation commit and listed in `ARCHITECTURE.md` §4's v0.0.1
topology diagram — but was never activated. Its entire contents were `src/
index.ts` exporting nothing (`// Shared UI components boundary. No public API
yet.`), no `react`/`react-dom` dependency, and zero consumers anywhere
(`apps/web` did not even depend on it). It is a reserved-but-dormant
Foundation package, not a new architectural concept.

## Decision

### 1. Activate `@proteus/ui` as the Foundation UI boundary

`packages/ui` gains a real public API, `react`/`react-dom` peer dependencies,
and its own shadcn raw-material dependencies (`cn`, `class-variance-authority`,
`radix-ui`, `lucide-react` — the same versions already used in `apps/web`).
It has **zero runtime dependency on any other `@proteus/*` package,
`apps/web`, or `product/**`** — the same "Foundation never depends downward"
discipline ADR-001/ADR-020 already apply everywhere else. It also imports no
Next.js API (no routing, navigation, server actions, `next/font`, `next/
image`) — React + Tailwind (via `className`) + shadcn's raw material only, so
it is usable unchanged by any future Next.js version or, in principle, a
non-Next React host.

### 2. Dependency direction

```
@proteus/ui   (leaf: no @proteus/* runtime deps, react/react-dom peer deps)
   ^                              ^
apps/web ("web")          product/<product-name>/
   |
   +-- composes ------------> product/<product-name>/   (never the reverse)
```

`apps/web` and every `product/<product-name>/` package depend on
`@proteus/ui` directly, as peers of each other — never through one another.
`apps/web` still composes `product/<product-name>/` per ADR-020; a product
package never depends on `"web"`. This resolves the question exactly:
`product/**` could not have cleanly consumed `apps/web/components/ui/**`
without inverting ADR-020's composition direction; it consumes `@proteus/ui`
instead, with no such inversion.

### 3. Primitive migration — one owner, no duplication

The 11 files at `apps/web/components/ui/**` (`badge`, `button`,
`dropdown-menu`, `input`, `label`, `popover`, `select`, `separator`, `sheet`,
`table`, `tooltip`) move to `packages/ui/src/components/ui/**` verbatim — same
styling, variants, `data-slot` attributes, and behavior. The only textual
change is `sheet.tsx`'s internal cross-import of `Button`, updated from the
app-local `@/components/ui/button` alias to a package-relative `./button.js`
(this repo's established NodeNext relative-import convention — see
`packages/directory/src/server/index.ts` for precedent). `apps/web/
components/ui/` is deleted; every consumer (17 files across `app/**` and
`components/**`) now imports from `@proteus/ui`. `apps/web/package.json`
drops `class-variance-authority` and `radix-ui` as direct dependencies — their
only uses lived in the migrated files — and gains `@proteus/ui`; `cn` and
`lucide-react` stay, since `apps/web` still uses both directly (a shared
`cn` re-export in `lib/utils.ts`, and `lucide-react` icons throughout).

There is no `components.json` in `packages/ui` — wiring the shadcn CLI to
generate directly into a plain library package with no Tailwind/Next project
of its own is not a solved setup worth carrying speculatively before a real
second primitive is needed. `packages/ui/AGENTS.md` documents the manual
path instead: generate a new primitive wherever convenient, move the file
into `src/components/ui/`, fix its imports to this package's conventions,
export it from the barrel, and delete any temporary local copy — never leave
one behind in `apps/web` or a product package.

### 4. Minimal form-composition layer (`packages/ui/src/form/**`)

Five components, explicit React composition, no framework:

- **`FormContainer`** — `width?: "narrow" | "standard" | "wide"` mapped to
  the three max-widths already in real, organic use across the app today
  (`max-w-sm` / `max-w-2xl` / `max-w-5xl`), plus responsive horizontal
  padding. Replaces three independently hand-typed widths with one named,
  reusable scale instead of forcing a single universal width.
- **`FormSection`** — a required `heading`, optional `description`, and a
  grouped content region.
- **`FormGrid`** — single column by default, two columns from `sm:` up;
  column span for an individual field stays the caller's `className`
  (`sm:col-span-2`), not a prop this wrapper invents.
- **`FormFieldGroup`** — label + optional description + a control/content
  slot + optional error message, with real accessible wiring: a generated
  (or caller-supplied) `id`, `<Label htmlFor>`, a description/error `id`
  combined into `aria-describedby`, and `role="alert"` on the error text.
  Deliberately named `FormFieldGroup`, not `FormField` — shadcn's own
  (not-yet-generated) `form.tsx` reserves `FormField` for its
  react-hook-form-bound context component, and this wrapper must never
  collide with that name if `form.tsx` is added later. `children` may be a
  plain node or a render function receiving `{ id, aria-describedby,
  aria-invalid }` to spread onto the actual control, so the wrapper makes no
  assumption about a validation library.
- **`FormActions`** — an action-row footer, stacked full-width
  (primary-last / thumb-reachable) on narrow viewports, right-aligned in a
  row from `sm:` up.

None of these encode domain grouping, field ordering, field meaning,
workflow, or validation rules — those stay product-owned, composed by
whatever calls them.

### 5. react-hook-form + zod: explicitly deferred, not part of v1

No concrete current need justifies adopting a new validation/state library.
The two real existing forms (`SignupForm`, `ResetPasswordForm`) both work
today on plain `useState` + a manual `validate()` function; nothing in this
decision's scope describes a form complex enough (dynamic field arrays,
cross-field async validation) to justify the cost of a new runtime
dependency — exactly the class of decision `docs/design/
PROTEUS_DESIGN_SYSTEM.md` §19 already says needs an explicit ADR, not a side
effect of a layout package. The five components above are built to not
require react-hook-form, so adopting it later (via a separate, explicitly
justified decision) changes nothing about how they're used. Correspondingly,
shadcn's `form.tsx` is not generated in this decision either — it is
meaningless without react-hook-form and would sit unused exactly like
`packages/ui` did before this ADR. A date picker/calendar primitive remains
deferred until a real form needs one.

## Rationale

Reusing `packages/ui` rather than inventing a new package costs nothing and
avoids an unnecessary architectural decision — the seam already existed,
reserved, in the original topology. Physically separating Foundation UI from
the `apps/web` composition shell (rather than documenting a convention on top
of the existing location) is achievable at zero technical cost, the same
reasoning ADR-020 already applied to `product/**`: pnpm/Turborepo already
support a clean package boundary natively, so there is no reason to accept a
weaker, logical-only one once a real cross-cutting consumer (`product/**`)
exists. Keeping the composition layer to five small, framework-agnostic
wrappers — rather than a declarative form-builder or a validation-library
integration — matches the explicit instruction to prefer composition over a
framework and avoids solving problems (schema-driven rendering, complex
cross-field validation) no real form in this repository has yet presented.

## Alternatives Considered

- **Create a new `@proteus/ui`-equivalent package from scratch.** Rejected —
  `packages/ui` already exists, reserved for exactly this purpose since the
  original topology; creating a second package would be pure duplication.
- **Keep the composition layer in `apps/web/components/form/**` and let
  `product/**` reach into `apps/web` for it.** Rejected — this is the
  dependency-inversion problem that triggered this ADR; a `product/<name>/`
  package depending on `"web"` inverts ADR-020's composition direction.
- **Document a convention instead of a physical package move** (e.g.,
  "product code may deep-import `apps/web/components/ui`"). Rejected for the
  same reason ADR-020 rejected a logical-only `product/**` boundary: nothing
  technical justifies a weaker boundary once `@proteus/ui` is free to host
  it cleanly.
- **Adopt react-hook-form + zod now, as part of the v1 composition
  contract.** Rejected — no concrete form in this repository needs it yet;
  adding a new runtime/validation dependency speculatively contradicts the
  design system's own "never add a library without an explicit, justified
  decision" governance rule (Section 19) and this repo's broader
  no-speculative-abstraction discipline.
- **Wire a `components.json` into `packages/ui` so the shadcn CLI can
  generate directly into it.** Deferred, not rejected outright — plausible
  future convenience, but unverified/untested monorepo CLI wiring is not
  worth carrying speculatively for a package that currently has exactly the
  11 primitives it inherited plus five new composition wrappers; documented
  as a manual generate-then-relocate workflow instead.

## Consequences

- `apps/web/package.json` gains `@proteus/ui` and drops
  `class-variance-authority` / `radix-ui` as direct dependencies (their sole
  uses moved to `packages/ui`); `cn` and `lucide-react` remain, since
  `apps/web` still uses both directly outside the migrated primitives.
- `packages/ui/package.json` gains a real public API, `react`/`react-dom`
  peer dependencies, and `cn` / `class-variance-authority` / `radix-ui` /
  `lucide-react` dependencies; its `tsconfig.json` adds `"jsx": "react-jsx"`
  and DOM libs locally (not in the shared `@proteus/tsconfig/base.json`,
  which stays DOM-agnostic for every non-UI package).
- No `tooling/installer/template-manifest.mjs` change was needed —
  `packages/*` is already an unconditionally inherited `roots` entry, and
  `packages/ui` is an ordinary package within it, exactly like `access` or
  `directory`.
- A future `product/<product-name>/` package adds `@proteus/ui` as an
  ordinary workspace dependency to use Foundation UI/form composition — it
  never depends on `"web"`.
- `docs/design/PROTEUS_DESIGN_SYSTEM.md` is unaffected structurally (it
  documents tokens/CSS/`data-slot` conventions, not a file-path location for
  the primitives), so it needed no edit.

## Invariants

- `@proteus/ui` has no runtime dependency on any other `@proteus/*` package,
  `apps/web`, or `product/**`; `react`/`react-dom` are its only non-shadcn-raw-material
  dependencies, both as peers.
- `@proteus/ui` imports no Next.js API (routing, navigation, server actions,
  `next/font`, `next/image`).
- `apps/web/components/ui/**` does not exist; every shadcn primitive has
  exactly one owner, `packages/ui/src/components/ui/**`.
- The form-composition layer's field wrapper is never named `FormField`.
- The form-composition components accept plain children or an
  id/`aria-*`-yielding render prop — none of them import or require
  react-hook-form or zod.
- `product/<product-name>/` never depends on `"web"` (`apps/web`'s package
  name) for UI or anything else (ADR-020).

## Agent Guidance

- Do not add a new shadcn primitive directly under `apps/web/components/ui/`
  or a product package's own UI folder — add it to `packages/ui` (see
  `packages/ui/AGENTS.md`'s generate-then-relocate workflow) so there stays
  exactly one owner.
- Do not import `@proteus/database`, `@proteus/tenancy`, `@proteus/access`,
  or any other Proteus runtime/control-plane package into `packages/ui` —
  there is no legitimate use, and it would reintroduce the coupling this ADR
  exists to prevent.
- Do not adopt react-hook-form / zod / a declarative form-builder as a side
  effect of an unrelated form feature — that remains a separate, explicitly
  justified decision requiring its own ADR (or an amendment to this one).
- Do not design or scaffold a product's own form layouts, field ordering, or
  validation rules as Foundation work — `packages/ui`'s form layer is
  structure/accessibility only; domain shape stays the product's decision
  (mirrors ADR-020's "Foundation does not define `product/<product-name>/`'s
  internal structure").

## Validation

- `packages/ui/test/`: rendering tests (`react-dom/server`'s
  `renderToStaticMarkup`, no DOM/jsdom dependency needed) for the five
  form-composition components — `FormContainer`'s width-scale class mapping,
  `FormSection`'s conditional description, `FormFieldGroup`'s id/`aria-describedby`/`aria-invalid`
  wiring and `role="alert"` error text, `FormActions`'s responsive class
  contract — plus a barrel-export smoke test confirming every migrated
  primitive and every form component is exported from `@proteus/ui`.
- `apps/web/test/ui-ownership.test.mjs` (new, source-level, mirroring this
  app's existing file-reading test style): `apps/web/components/ui/` does not
  exist; no source file imports `@/components/ui/*`; `package.json` depends
  on `@proteus/ui` and no longer directly on `class-variance-authority` or
  `radix-ui`.
- Scoped `tsc --noEmit` + `eslint` + `node:test` clean for `packages/ui` and
  `apps/web`. A full repo-wide build/lint/test is **recommended and
  deferred** (resource-constrained host).

## References

- ADR-001 (monorepo topology, acyclic dependency graph — the discipline this
  ADR applies to the `apps/web` / `product/**` / `@proteus/ui` boundary)
- ADR-020 (Product-Owned Code Root v1 — the composition-direction rule this
  ADR's dependency graph resolves the UI case of)
- `docs/design/PROTEUS_DESIGN_SYSTEM.md` (the token/CSS/`data-slot` design
  system this ADR's primitives continue to implement, unchanged)
- `ARCHITECTURE.md` §4 (v0.0.1 topology — where `packages/ui` was originally
  reserved, unused, since the foundation-consolidation commit)
