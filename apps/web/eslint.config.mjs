import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // ADR-004 guardrail: only packages/auth may import better-auth directly.
  {
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["better-auth", "better-auth/*", "@better-auth/*"],
              message:
                "Import from @proteus/auth (or @proteus/auth/server, @proteus/auth/client) instead of better-auth directly — see ADR-004.",
            },
          ],
        },
      ],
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
