import shared from "@proteus/eslint-config";

// ADR-012: `@proteus/access` is the one authorized consumer of the internal
// `@proteus/database/access` subpath (and, alongside `@proteus/tenancy`, of
// `@proteus/database/system`), so the shared `no-restricted-imports` guardrail
// is turned back off here.
export default [
  ...shared,
  {
    rules: {
      "no-restricted-imports": "off",
    },
  },
  {
    // Access tests run under plain Node (`node --test`).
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
        setTimeout: "readonly",
        clearTimeout: "readonly",
      },
    },
  },
];
