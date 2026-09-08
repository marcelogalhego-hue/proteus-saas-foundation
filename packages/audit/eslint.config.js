import shared from "@proteus/eslint-config";

// ADR-013: `@proteus/audit` is the one authorized consumer of the internal
// `@proteus/database/audit` subpath (and, alongside `@proteus/tenancy` /
// `@proteus/access`, of `@proteus/database/system`), so the shared
// `no-restricted-imports` guardrail is turned back off here.
export default [
  ...shared,
  {
    rules: {
      "no-restricted-imports": "off",
    },
  },
  {
    // Audit tests run under plain Node (`node --test`).
    files: ["test/**/*.mjs"],
    languageOptions: {
      globals: {
        Request: "readonly",
        Response: "readonly",
        Headers: "readonly",
        URL: "readonly",
        TextEncoder: "readonly",
        Buffer: "readonly",
        console: "readonly",
        process: "readonly",
        setTimeout: "readonly",
        clearTimeout: "readonly",
      },
    },
  },
];
