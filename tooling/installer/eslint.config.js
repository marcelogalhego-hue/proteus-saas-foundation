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
    // Zero-dependency `proteus create` bootstrap + shared core + manifest
    // (ADR-017) — plain ESM run on a pristine checkout, Node built-ins only.
    files: ["*.mjs", "test/**/*.mjs"],
    languageOptions: {
      sourceType: "module",
      globals: {
        Buffer: "readonly",
        URL: "readonly",
        console: "readonly",
        process: "readonly",
        setTimeout: "readonly",
        clearTimeout: "readonly",
        TextEncoder: "readonly",
        structuredClone: "readonly",
      },
    },
  },
];
