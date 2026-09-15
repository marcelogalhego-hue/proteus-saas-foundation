import shared from "@proteus/eslint-config";

// ADR-015: `@proteus/invites` is the one authorized consumer of the internal
// `@proteus/database/invites` subpath, so the shared `no-restricted-imports`
// guardrail is turned back off here. `@proteus/invites` also consumes
// `@proteus/database/installation-readiness` (ADR-027, shared with
// `@proteus/auth`) under this same off switch.
export default [
  ...shared,
  {
    rules: {
      "no-restricted-imports": "off",
    },
  },
  {
    // Invites tests run under plain Node (`node --test`).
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
