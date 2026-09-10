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

import { RESTRICTED_IMPORT_PATTERNS } from "../index.js";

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
    "@proteus/database/tenancy",
    "@proteus/database/system",
    "@proteus/database/installer",
    "@proteus/database/auth-adapter",
    "@proteus/database/test-support",
    "@prisma/client",
    "pg",
    "better-auth",
  ]) {
    const msgs = restrictedImportMessages(`import x from "${spec}";\n`, foundationConfig);
    assert.ok(msgs.length >= 1, `${spec} must remain restricted`);
  }
});

test("REGRESSION — the public entrypoint @proteus/database is NOT restricted", () => {
  const msgs = restrictedImportMessages(
    `import { GLOBAL_MODELS } from "@proteus/database";\n`,
    foundationConfig,
  );
  assert.equal(msgs.length, 0, "the public @proteus/database entrypoint stays importable");
});
