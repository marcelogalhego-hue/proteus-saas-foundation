import shared from "@proteus/eslint-config";

// ADR-023: `@proteus/directory` is the one authorized consumer of the internal
// `@proteus/database/directory` subpath, so the shared `no-restricted-imports`
// guardrail is turned back off here — the same mechanism every owning package
// (`@proteus/access`, `@proteus/audit`, `@proteus/database`, `@proteus/tenancy`)
// already uses for its one internal subpath.
export default [
  ...shared,
  {
    rules: {
      "no-restricted-imports": "off",
    },
  },
  {
    // Directory tests run under plain Node (`node --test`).
    files: ["test/**/*.mjs"],
    languageOptions: {
      globals: {
        console: "readonly",
        process: "readonly",
        setTimeout: "readonly",
        clearTimeout: "readonly",
      },
    },
  },
];
