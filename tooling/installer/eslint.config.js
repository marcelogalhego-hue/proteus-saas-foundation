import shared from "@proteus/eslint-config";

// ADR-016: `@proteus/installer` is the one authorized consumer of the internal
// `@proteus/database/installer` subpath and of the `pg` driver, so the shared
// `no-restricted-imports` guardrail is turned back off here.
export default [
  ...shared,
  {
    rules: {
      "no-restricted-imports": "off",
    },
  },
  {
    files: ["test/**/*.mjs"],
    languageOptions: {
      globals: {
        Buffer: "readonly",
        URL: "readonly",
        console: "readonly",
        process: "readonly",
        setTimeout: "readonly",
        clearTimeout: "readonly",
        TextEncoder: "readonly",
      },
    },
  },
];
