/**
 * Project Initialization Foundation v1 (ADR-017) — the CODE-OWNED template
 * manifest. This is the single source of truth for what `proteus create` copies
 * out of a Proteus source tree into a new derived product.
 *
 * A committed, human-reviewable copy of this exact data lives at the repo root
 * as `proteus.template.json`. `tooling/installer/test/create.test.mjs` asserts
 * the two never drift.
 *
 * Design: FAIL CLOSED. An entry NOT covered by `roots` / `files` is not copied.
 * `excludeSegments` / `excludeExactBasenames` / `reservedDocPrefixes` are a
 * second gate inside allowed roots; `denyBasenameGlobs` (minus `allowBasenames`)
 * is a hard third gate that ABORTS the run if it ever matches something the
 * first two gates missed (a signal that this manifest has a hole). When the
 * source is a Git repo, every copied file must also be tracked at HEAD.
 *
 * This module imports NOTHING (not even `node:*`) so the zero-dependency
 * bootstrap (`tooling/installer/create.mjs`) can load it on a pristine checkout
 * with no `pnpm install` / build.
 */

export const TEMPLATE_MANIFEST_VERSION = "1";

export const TEMPLATE_MANIFEST = {
  version: "1",

  /** Directory roots copied recursively (still subject to every exclusion gate). */
  roots: ["apps", "packages", "tooling", "docs", "product"],

  /** Individual repo-root files copied verbatim (package.json is then re-identified). */
  files: [
    "package.json",
    "pnpm-workspace.yaml",
    "pnpm-lock.yaml",
    "turbo.json",
    ".gitignore",
    ".editorconfig",
    ".nvmrc",
    ".env.example",
    "proteus.registry.mjs.example",
    "proteus.template.json",
    "README.md",
    "ROADMAP.md",
    "THIRD_PARTY_NOTICES.md",
    "LICENSE",
    "NOTICE",
    "ARCHITECTURE.md",
    "AGENTS.md",
    "CLAUDE.md",
  ],

  /**
   * Any path segment equal to one of these excludes the whole subtree, at any
   * depth, even inside an allowed root: dependencies, build output, caches,
   * runtime state, local editor / AI-tooling state.
   */
  excludeSegments: [
    "node_modules",
    ".git",
    ".turbo",
    ".next",
    ".next-staging",
    "out",
    "build",
    "dist",
    "coverage",
    ".proteus",
    ".dev-outbox",
    ".file-storage",
    ".storage",
    ".claude",
    ".vscode",
    ".idea",
    ".cache",
  ],

  /** Exact repo-root basenames that are never inherited (local tooling state). */
  excludeExactBasenames: ["skills-lock.json", ".DS_Store"],

  /**
   * Reserved documentation path prefixes (relative to the repo root). Present or
   * not today, these are Proteus-maintainer-only and must NEVER be
   * copied into a consuming product (ADR-017 decision 6).
   */
  reservedDocPrefixes: ["docs/internal/", "docs/commercial/"],

  /**
   * Consuming-product PERSISTENCE artifacts (ADR-018 Product Persistence v1).
   * A product created from Proteus authors its OWN tenant-owned Prisma models
   * under `schemaProductPrefix` and its OWN migrations (the `_product_` infix)
   * in the shared history. Those are that product's; they must NEVER propagate
   * into the NEXT product when `proteus create` runs FROM a derived product.
   * Fail-closed: anything under the product schema area is dropped EXCEPT the
   * canonical empty scaffolding (`schemaProductKeepBasenames`); any migration
   * directory matching `productMigrationDirPattern` is dropped whole. The
   * Proteus source itself ships none of these, so a clean-source `create` is
   * unaffected.
   */
  productPersistence: {
    schemaProductPrefix: "packages/database/prisma/schema/product/",
    schemaProductKeepBasenames: ["README.md", ".gitkeep"],
    migrationsPrefix: "packages/database/prisma/schema/migrations/",
    productMigrationDirPattern: "^[0-9]{14}_product_[a-z0-9]+(?:_[a-z0-9]+)*$",
  },

  /**
   * Product-Owned Code Root v1 (ADR-020). `product/` is a reserved top-level
   * workspace root for a consuming product's OWN domain/application/
   * repository/UI code — separate from `packages/*` (Foundation) and the
   * `apps/web` composition shell. The Proteus foundation source ships this
   * root EMPTY (only the canonical scaffolding survives here); a product
   * created from Proteus populates it with its own code, which must NEVER
   * propagate into the NEXT product when `proteus create` runs FROM a
   * derived product — same fail-closed shape as `productPersistence` above.
   */
  productOwnedRoot: {
    prefix: "product/",
    keepBasenames: ["README.md", ".gitkeep"],
  },

  /**
   * Hard-deny basenames (simple `*` globs). A match that survived the segment
   * gates ABORTS the run. `.env.example` is rescued by `allowBasenames`.
   */
  denyBasenameGlobs: [
    ".env",
    ".env.*",
    "*.tsbuildinfo",
    "next-env.d.ts",
    "*.log",
    "*.pem",
    "*.key",
    "*.p12",
    "*.pfx",
    "*.keystore",
    "*.jks",
    "id_rsa*",
    "id_dsa*",
    "id_ecdsa*",
    "id_ed25519*",
    ".npmrc",
    ".netrc",
    ".pgpass",
    "credentials",
    "credentials.json",
  ],

  /** Basenames explicitly rescued from `denyBasenameGlobs`. */
  allowBasenames: [".env.example"],

  /**
   * Basenames whose lowercased form contains one of these substrings get a
   * non-fatal WARNING — unless the extension is in `warnAllowExtensions`
   * (ordinary source / docs that legitimately discuss the topic).
   */
  warnSubstrings: ["secret", "password", "passwd", "token", "credential", "apikey"],
  warnAllowExtensions: [
    ".md",
    ".mdx",
    ".ts",
    ".tsx",
    ".mjs",
    ".cjs",
    ".js",
    ".jsx",
    ".json",
    ".yaml",
    ".yml",
    ".example",
    ".prisma",
    ".css",
  ],
};

export default TEMPLATE_MANIFEST;
