import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

import { APP_RESTRICTED_IMPORT_PATTERNS } from "./eslint.restricted-imports.mjs";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Database import boundary (ADR-006 / ADR-018) + ADR-004 auth boundary.
  //
  // `apps/web` is NOT governed by `@proteus/eslint-config`, so it does not
  // inherit the shared Foundation `no-restricted-imports` bans. This rule is
  // the apps/web-appropriate equivalent (`./eslint.restricted-imports.mjs`):
  // every `@proteus/database/*` INTERNAL subpath, plus `@prisma/client` / `pg`
  // / `better-auth`, is blocked. The PUBLIC consuming-product persistence seam
  // `@proteus/database/product` (ADR-018) and the public `@proteus/database`
  // entrypoint are deliberately NOT blocked — application composition owns
  // those. `apps/web/test/database-import-boundary.test.mjs` guards this.
  {
    rules: {
      "no-restricted-imports": ["error", { patterns: APP_RESTRICTED_IMPORT_PATTERNS }],
    },
  },
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Generated production-like/staging build output (NEXT_DIST_DIR=.next-staging);
    // not source, must not be linted.
    ".next-staging/**",
  ]),
]);

export default eslintConfig;
