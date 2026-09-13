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

This is a **v1, deliberately minimal** contract: workspace recognition plus
`proteus create` handling plus this ownership boundary. It does not itself
prescribe how a product organizes its own code.
