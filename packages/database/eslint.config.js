import shared from "@proteus/eslint-config";

// ADR-006 / ADR-011: `packages/database` is the exclusive owner of the Prisma
// client and the tenancy/system internal subpaths, so the shared
// `no-restricted-imports` guardrail (which bans `@prisma/client` and those
// subpaths everywhere else) is turned back off here, the one authorized place.
export default [
  ...shared,
  {
    rules: {
      "no-restricted-imports": "off",
    },
  },
  {
    // Isolation-layer tests run under plain Node (`node --test`).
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
