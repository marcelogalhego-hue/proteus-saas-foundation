# `product/` — product-owned code root

**This directory is empty in the Proteus foundation source.** Proteus ships no
product domain/application/repository/UI code. Only this `README.md` and
`.gitkeep` are committed here.

A **product created from Proteus** (`proteus create`) places its own code
here, under `product/<product-name>/` — domain logic, application/use-case
code, repositories, and product-specific UI. This is the designated
product-owned code root under **Product-Owned Code Root v1
([ADR-020](../docs/adr/ADR-020-product-owned-code-root-v1.md))**.

## Rules (v1 — see ADR-020 for the full contract)

- `product/*` is a first-class pnpm/Turborepo workspace root, alongside
  `apps/*`, `packages/*`, and `tooling/*` (`pnpm-workspace.yaml`).
- For UI, a `product/<product-name>/` package depends on **`@proteus/ui`**
  directly — the shadcn primitives (`Button`, `Input`, `Select`, …) and the
  generic form-composition layer (`FormContainer`/`FormSection`/`FormGrid`/
  `FormFieldGroup`/`FormActions`) — as a peer of `apps/web`, never by
  depending on `apps/web` ("web") itself. See
  **[ADR-025](../docs/adr/ADR-025-foundation-ui-ownership-and-form-composition-v1.md)
  — Foundation UI Ownership and Product Form Composition v1.**
- `packages/*` remains Proteus Foundation / reusable capabilities.
  `apps/web` remains the application/composition shell. `product/**` is
  where a product's OWN domain/application/repository/UI code lives.
- Proteus does **not** define the internal structure of `product/<name>/` —
  one package or several, how domain/application/UI subdivide inside it, and
  what it's named are entirely the product's decision, not Foundation's.
- `proteus create` **excludes** this directory's product-authored contents
  when run FROM a derived product — only this `README.md` / `.gitkeep` are
  inherited by the next product.
- `product/**` is **product-owned**: a future `proteus update` / sync
  operation (not yet designed or implemented — see `ARCHITECTURE.md` §18.2)
  must never overwrite it implicitly.
- A tenant-owned model (ADR-018) requires its own **mandatory negative
  cross-tenant test** (ADR-011 §14). For the disposable Foundation identity/
  tenancy state that test needs (a test `User`, `Tenant`, and the ACTIVE
  membership between them), use the narrow, TEST-ONLY
  `@proteus/database/product-test-support` seam — never
  `@proteus/database/test-support` (Foundation's own, unrestricted internal
  contract). See **[ADR-021](../docs/adr/ADR-021-product-cross-tenant-test-support-v1.md)
  — Product Cross-Tenant Test Support v1**. Allow it only for your test files
  in your own `eslint.config.js` (`PRODUCT_TEST_RESTRICTED_IMPORT_PATTERNS`
  from `@proteus/eslint-config`) — never package-wide. That mandatory test
  does **not** require exercising `@proteus/audit/server`'s
  `withAuditTransaction` — direct fixture seeding via `withProductTenantDb`
  is valid on its own. If a SEPARATE test wants to exercise a real
  audit-wrapped mutation path end-to-end, pass the same fixture to
  `@proteus/audit/product-test-support`'s `createProductTestAuditContext(fixture)`
  (**[ADR-022](../docs/adr/ADR-022-product-test-actor-context-v1.md)
  — Product Test Actor Context v1**) to get a real `TenantContext` — its
  actor is always the fixture's own disposable User. That seam needs the
  same test-files-only `eslint.config.js` allowance as above.
- **Every database-writing test command your `product/<name>/` package
  defines MUST set `NODE_ENV=test`** — Proteus Test Database Safety /
  Isolation v1 (**[ADR-026](../docs/adr/ADR-026-test-database-safety-isolation-v1.md)**)
  has no way to detect "this is a test" other than that exact environment
  variable; a `node --test` invocation that omits it runs as ordinary
  runtime and reaches your real `DATABASE_URL`, unguarded, exactly like any
  other use of `@proteus/database`. Your `package.json`'s `test` script
  must follow the same pattern every Foundation package uses — the
  `NODE_ENV=test` prefix goes on the actual test process, not a build step:
  ```json
  "test": "NODE_ENV=test node --test test/"
  ```
  (or `"<your build step> && NODE_ENV=test node --test test/"` if your
  package compiles first). Provision the dedicated test database once with
  `pnpm proteus test-db:init` — the same one Foundation's own suites use,
  carrying the integrated Foundation + Product migration history — and set
  `TEST_DATABASE_URL` (never reuse `DATABASE_URL`; there is no fallback).
  Do **not** invent your own NODE_ENV check or test-database guard —
  `@proteus/database`'s `getBasePrismaClient()` already enforces this
  centrally for every call your test makes.

This is a **v1, deliberately minimal** contract: workspace recognition plus
`proteus create` handling plus this ownership boundary. It does not itself
prescribe how a product organizes its own code.
