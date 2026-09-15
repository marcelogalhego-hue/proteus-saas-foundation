// Import-boundary guardrail tests (ADR-006 / ADR-011 / ADR-018).
//
// Exercises the shared `no-restricted-imports` `patterns` list directly with
// ESLint's flat-config `Linter`, so the architectural boundary is a test, not
// only a `pnpm lint` gate. `eslint` is a peerDependency of this config package
// and is present via the workspace root — no extra install.
//
// Focus: the Stage 3 addition — `@proteus/database/product` (the PUBLIC
// consuming-product persistence seam, ADR-018) is blocked in a Foundation
// location and allowed in a product/app location — plus a regression check
// that the pre-existing internal-subpath bans still fire.

import test from "node:test";
import assert from "node:assert/strict";
import { Linter } from "eslint";

import { RESTRICTED_IMPORT_PATTERNS, PRODUCT_TEST_RESTRICTED_IMPORT_PATTERNS } from "../index.js";

const linter = new Linter({ configType: "flat" });

// The `no-restricted-imports` rule operates on `ImportDeclaration` nodes
// identically regardless of parser; the base espree parser on module syntax is
// enough to exercise the `patterns` list. (`pnpm lint` runs it for real over
// `.ts` via typescript-eslint's parser from the shared config.)
const languageOptions = { sourceType: "module", ecmaVersion: "latest" };

/** The shared Foundation guardrail (what every `packages/*` + `tooling/*` gets). */
const foundationConfig = [
  { languageOptions, rules: { "no-restricted-imports": ["error", { patterns: RESTRICTED_IMPORT_PATTERNS }] } },
];

/**
 * An allowlisted product / application config. `apps/web` is not governed by
 * `@proteus/eslint-config` at all; a future product-owned package opts in via
 * its own `eslint.config.js` (`"no-restricted-imports": "off"`, the same
 * mechanism every owning Foundation package already uses for its one subpath).
 * Either way, `@proteus/database/product` is not in its `patterns`.
 */
const productConfig = [
  {
    languageOptions,
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["better-auth", "better-auth/*", "@better-auth/*"],
              message: "auth boundary",
            },
          ],
        },
      ],
    },
  },
];

/**
 * A product-owned package's PRODUCTION files (ADR-021) — allows the ADR-018
 * persistence seam (`@proteus/database/product`) but must still block the
 * ADR-021 test-only seam (`@proteus/database/product-test-support`), same
 * shape as `apps/web`'s `APP_RESTRICTED_IMPORT_PATTERNS`.
 */
const productProductionConfig = [
  {
    languageOptions,
    rules: {
      "no-restricted-imports": [
        "error",
        { patterns: RESTRICTED_IMPORT_PATTERNS.filter((p) => !p.group.includes("@proteus/database/product")) },
      ],
    },
  },
];

/**
 * A product-owned package's TEST files ONLY (ADR-021) — the one place BOTH
 * `@proteus/database/product` and `@proteus/database/product-test-support`
 * are allowed together.
 */
const productTestConfig = [
  {
    languageOptions,
    rules: { "no-restricted-imports": ["error", { patterns: PRODUCT_TEST_RESTRICTED_IMPORT_PATTERNS }] },
  },
];

/** `no-restricted-imports` messages ESLint reports for `code` under `config`. */
function restrictedImportMessages(code, config) {
  return linter
    .verify(code, config, { filename: "sample.mjs" })
    .filter((m) => m.ruleId === "no-restricted-imports");
}

test("NEGATIVE — a Foundation location cannot import @proteus/database/product", () => {
  const msgs = restrictedImportMessages(
    `import { withProductTenantDb } from "@proteus/database/product";\n`,
    foundationConfig,
  );
  assert.equal(msgs.length, 1, "the product seam must be restricted in Foundation code");
  assert.match(msgs[0].message, /@proteus\/database\/product/);
  assert.match(msgs[0].message, /consuming-product persistence seam|ADR-018/);
});

test("POSITIVE — an allowlisted product/app location can import @proteus/database/product", () => {
  const msgs = restrictedImportMessages(
    `import { withProductTenantDb } from "@proteus/database/product";\n`,
    productConfig,
  );
  assert.equal(msgs.length, 0, "the product seam must be allowed in product/app code");
});

test("REGRESSION — the pre-existing internal-subpath bans still fire in Foundation code", () => {
  for (const spec of [
    "@proteus/database/access",
    "@proteus/database/audit",
    "@proteus/database/files",
    "@proteus/database/invites",
    "@proteus/database/directory",
    "@proteus/database/tenancy",
    "@proteus/database/system",
    "@proteus/database/installation-readiness",
    "@proteus/database/installer",
    "@proteus/database/auth-adapter",
    "@proteus/database/test-support",
    "@proteus/database/product-test-support",
    "@proteus/audit/product-test-support",
    "@prisma/client",
    "pg",
    "better-auth",
  ]) {
    const msgs = restrictedImportMessages(`import x from "${spec}";\n`, foundationConfig);
    assert.ok(msgs.length >= 1, `${spec} must remain restricted`);
  }
});

// ---------------------------------------------------------------------------
// Product Cross-Tenant Test Support v1 (ADR-021) — @proteus/database/product-test-support
// ---------------------------------------------------------------------------

test("NEGATIVE — a Foundation location cannot import @proteus/database/product-test-support", () => {
  const msgs = restrictedImportMessages(
    `import { createProductTestTenant } from "@proteus/database/product-test-support";\n`,
    foundationConfig,
  );
  assert.equal(msgs.length, 1, "the product test-support seam must be restricted in Foundation code");
  assert.match(msgs[0].message, /@proteus\/database\/product-test-support/);
  assert.match(msgs[0].message, /TEST-ONLY|ADR-021/);
});

test("NEGATIVE — a product-owned package's PRODUCTION files cannot import @proteus/database/product-test-support", () => {
  const msgs = restrictedImportMessages(
    `import { createProductTestTenant } from "@proteus/database/product-test-support";\n`,
    productProductionConfig,
  );
  assert.equal(msgs.length, 1, "product production files must not be able to use the test-support seam");
});

test("POSITIVE — a product-owned package's PRODUCTION files can still import @proteus/database/product", () => {
  const msgs = restrictedImportMessages(
    `import { withProductTenantDb } from "@proteus/database/product";\n`,
    productProductionConfig,
  );
  assert.equal(msgs.length, 0, "the ADR-018 persistence seam must remain usable in product production code");
});

test("POSITIVE — a product-owned package's TEST files can import BOTH @proteus/database/product and @proteus/database/product-test-support", () => {
  for (const spec of ["@proteus/database/product", "@proteus/database/product-test-support"]) {
    const msgs = restrictedImportMessages(`import x from "${spec}";\n`, productTestConfig);
    assert.equal(msgs.length, 0, `${spec} must be allowed in a product's test files`);
  }
});

test("REGRESSION — a product-owned package's TEST config still blocks every other Foundation internal", () => {
  for (const spec of [
    "@proteus/database/access",
    "@proteus/database/audit",
    "@proteus/database/files",
    "@proteus/database/invites",
    "@proteus/database/directory",
    "@proteus/database/tenancy",
    "@proteus/database/system",
    "@proteus/database/installation-readiness",
    "@proteus/database/installer",
    "@proteus/database/auth-adapter",
    "@proteus/database/test-support",
    "@prisma/client",
    "pg",
  ]) {
    const msgs = restrictedImportMessages(`import x from "${spec}";\n`, productTestConfig);
    assert.ok(msgs.length >= 1, `${spec} must remain restricted even in a product's test files`);
  }
});

// ---------------------------------------------------------------------------
// Tenant Member Directory v1 (ADR-023) — @proteus/database/directory
// ---------------------------------------------------------------------------

test("NEGATIVE — a Foundation location other than packages/directory cannot import @proteus/database/directory", () => {
  const msgs = restrictedImportMessages(
    `import { createTenantMemberReader } from "@proteus/database/directory";\n`,
    foundationConfig,
  );
  assert.equal(msgs.length, 1, "the directory seam must be restricted outside packages/directory");
  assert.match(msgs[0].message, /@proteus\/database\/directory/);
  assert.match(msgs[0].message, /packages\/directory|ADR-023/);
});

test("NEGATIVE — apps/web-equivalent product config cannot import @proteus/database/directory", () => {
  // productProductionConfig only allows the ADR-018 seam; /directory (a
  // normal Foundation-internal boundary, not a product-facing seam) stays
  // blocked there exactly like /access, /audit, /files, /invites.
  const msgs = restrictedImportMessages(
    `import { createTenantMemberReader } from "@proteus/database/directory";\n`,
    productProductionConfig,
  );
  assert.equal(msgs.length, 1, "@proteus/database/directory must stay blocked outside packages/directory");
});

// ---------------------------------------------------------------------------
// Product Test Actor Context v1 (ADR-022, extending ADR-021) — @proteus/audit/product-test-support
// ---------------------------------------------------------------------------

test("NEGATIVE — a Foundation location cannot import @proteus/audit/product-test-support", () => {
  const msgs = restrictedImportMessages(
    `import { createProductTestAuditContext } from "@proteus/audit/product-test-support";\n`,
    foundationConfig,
  );
  assert.equal(msgs.length, 1, "the audit test-support seam must be restricted in Foundation code");
  assert.match(msgs[0].message, /@proteus\/audit\/product-test-support/);
  assert.match(msgs[0].message, /TEST-ONLY|ADR-022/);
});

test("NEGATIVE — a product-owned package's PRODUCTION files cannot import @proteus/audit/product-test-support", () => {
  const msgs = restrictedImportMessages(
    `import { createProductTestAuditContext } from "@proteus/audit/product-test-support";\n`,
    productProductionConfig,
  );
  assert.equal(msgs.length, 1, "product production files must not be able to use the audit test-support seam");
});

test("POSITIVE — a product-owned package's TEST files can import @proteus/audit/product-test-support alongside the ADR-021 seam", () => {
  for (const spec of [
    "@proteus/database/product",
    "@proteus/database/product-test-support",
    "@proteus/audit/product-test-support",
  ]) {
    const msgs = restrictedImportMessages(`import x from "${spec}";\n`, productTestConfig);
    assert.equal(msgs.length, 0, `${spec} must be allowed in a product's test files`);
  }
});

// ---------------------------------------------------------------------------
// Platform Admin Bootstrap Gate v1 (ADR-027) — @proteus/database/installation-readiness
// ---------------------------------------------------------------------------

test("NEGATIVE — a Foundation location other than packages/auth or packages/invites cannot import @proteus/database/installation-readiness", () => {
  const msgs = restrictedImportMessages(
    `import { assertUserProvisioningAllowed } from "@proteus/database/installation-readiness";\n`,
    foundationConfig,
  );
  assert.equal(msgs.length, 1, "the installation-readiness seam must be restricted outside packages/auth and packages/invites");
  assert.match(msgs[0].message, /@proteus\/database\/installation-readiness/);
  assert.match(msgs[0].message, /packages\/auth|packages\/invites|ADR-027/);
});

test("NEGATIVE — apps/web-equivalent product config cannot import @proteus/database/installation-readiness", () => {
  const msgs = restrictedImportMessages(
    `import { assertUserProvisioningAllowed } from "@proteus/database/installation-readiness";\n`,
    productProductionConfig,
  );
  assert.equal(msgs.length, 1, "@proteus/database/installation-readiness must stay blocked outside packages/auth and packages/invites");
});

test("REGRESSION — the public entrypoint @proteus/database is NOT restricted", () => {
  const msgs = restrictedImportMessages(
    `import { GLOBAL_MODELS } from "@proteus/database";\n`,
    foundationConfig,
  );
  assert.equal(msgs.length, 0, "the public @proteus/database entrypoint stays importable");
});
