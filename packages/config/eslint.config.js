import shared from "@proteus/eslint-config";

export default [
  ...shared,
  {
    // ADR-009 focused tests run under plain Node (`node --test`), not a
    // bundler, so give them the Web/Node runtime globals they use. Scoped to
    // the test directory only; sets no repo-wide test tooling.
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
