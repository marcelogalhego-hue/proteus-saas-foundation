import shared from "@proteus/eslint-config";

// ADR-004: this is the one package authorized to import `better-auth`
// directly, so the shared restriction is turned back off here.
export default [
  ...shared,
  {
    rules: {
      "no-restricted-imports": "off",
    },
  },
  {
    // Focused ADR-009 tests run under plain Node (`node --test`), not a
    // bundler, so give them the Web/Node runtime globals they use. Scoped to
    // the test directory only; this does not set any repo-wide test tooling
    // (a future testing ADR does that).
    files: ["test/**/*.mjs"],
    languageOptions: {
      globals: {
        Request: "readonly",
        Response: "readonly",
        Headers: "readonly",
        URL: "readonly",
        ReadableStream: "readonly",
        TextEncoder: "readonly",
        console: "readonly",
        process: "readonly",
      },
    },
  },
];
