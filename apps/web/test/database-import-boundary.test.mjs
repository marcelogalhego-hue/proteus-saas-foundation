// apps/web database import boundary (ADR-006 / ADR-018).
//
// Proves apps/web's `no-restricted-imports` rule: the PUBLIC product
// persistence seam `@proteus/database/product` is allowed for application
// composition, and every `@proteus/database/*` INTERNAL subpath (+
// `@prisma/client` / `pg` / `better-auth`) is rejected.

import test from "node:test";
import assert from "node:assert/strict";
import { Linter } from "eslint";

import { APP_RESTRICTED_IMPORT_PATTERNS } from "../eslint.restricted-imports.mjs";

const linter = new Linter({ configType: "flat" });
const config = [
  {
    languageOptions: { sourceType: "module", ecmaVersion: "latest" },
    rules: { "no-restricted-imports": ["error", { patterns: APP_RESTRICTED_IMPORT_PATTERNS }] },
  },
];

function restrictedMessages(spec) {
  return linter
    .verify(`import x from "${spec}";\n`, config, { filename: "sample.mjs" })
    .filter((m) => m.ruleId === "no-restricted-imports");
}

test("ALLOWED — apps/web may import @proteus/database/product (the ADR-018 seam)", () => {
  assert.equal(restrictedMessages("@proteus/database/product").length, 0);
});

test("ALLOWED — apps/web may import the public @proteus/database entrypoint", () => {
  assert.equal(restrictedMessages("@proteus/database").length, 0);
});

test("ALLOWED — apps/web keeps its legitimate public composition imports", () => {
  for (const ok of [
    "@proteus/auth/server",
    "@proteus/auth/client",
    "@proteus/tenancy",
    "@proteus/config",
    "@proteus/access/server",
    "@proteus/audit/server",
    "@proteus/files/server",
    "@proteus/invites/server",
    "@proteus/directory/server",
  ]) {
    assert.equal(restrictedMessages(ok).length, 0, `${ok} must stay importable`);
  }
});

test("REJECTED — apps/web cannot import any @proteus/database/* internal, @prisma/client, pg, or better-auth", () => {
  for (const bad of [
    "@proteus/database/access",
    "@proteus/database/audit",
    "@proteus/database/files",
    "@proteus/database/invites",
    "@proteus/database/directory",
    "@proteus/database/tenancy",
    "@proteus/database/system",
    "@proteus/database/installation-readiness",
    "@proteus/database/installer",
    "@proteus/database/auth-adapter",
    "@proteus/database/test-support",
    "@proteus/database/product-test-support",
    "@proteus/audit/product-test-support",
    "@prisma/client",
    "pg",
    "better-auth",
  ]) {
    assert.ok(restrictedMessages(bad).length >= 1, `${bad} must be blocked in apps/web`);
  }
});

test("parity — apps/web blocks every internal the shared Foundation config does, EXCEPT @proteus/database/product", () => {
  const groups = APP_RESTRICTED_IMPORT_PATTERNS.flatMap((p) => p.group);
  for (const internal of [
    "@proteus/database/access",
    "@proteus/database/audit",
    "@proteus/database/files",
    "@proteus/database/invites",
    "@proteus/database/directory",
    "@proteus/database/tenancy",
    "@proteus/database/system",
    "@proteus/database/installation-readiness",
    "@proteus/database/installer",
    "@proteus/database/auth-adapter",
    "@proteus/database/test-support",
    "@proteus/database/product-test-support",
    "@proteus/audit/product-test-support",
  ]) {
    assert.ok(groups.includes(internal), `apps/web must ban ${internal}`);
  }
  assert.ok(
    !groups.includes("@proteus/database/product"),
    "apps/web must NOT ban the public product seam",
  );
});
