import shared from "@proteus/eslint-config";

// ADR-011: `@proteus/tenancy` is the one authorized consumer of the internal
// `@proteus/database/tenancy` and `@proteus/database/system` subpaths, so the
// shared `no-restricted-imports` guardrail is turned back off here.
export default [
  ...shared,
  {
    rules: {
      "no-restricted-imports": "off",
    },
  },
  {
    // Tenancy tests run under plain Node (`node --test`).
    files: ["test/**/*.mjs"],
    languageOptions: {
      globals: {
        Request: "readonly",
        Response: "readonly",
        Headers: "readonly",
        URL: "readonly",
        TextEncoder: "readonly",
        console: "readonly",
        process: "readonly",
      },
    },
  },
];
