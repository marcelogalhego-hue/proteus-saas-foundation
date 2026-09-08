// Locale message key-parity invariant (docs/I18N.md): every message key must
// exist in en-US.json (canonical) AND pt-BR.json, with the exact same key set.
// This test fails if either locale gains or loses a key relative to the other.
//
// Node's built-in `node:test` + `node:assert` only — no framework, no new
// dependency, no repo-wide test setup. Run: `pnpm --filter web test`.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const messagesDir = fileURLToPath(new URL("../messages/", import.meta.url));

function load(locale) {
  return JSON.parse(readFileSync(`${messagesDir}${locale}.json`, "utf8"));
}

/** Every leaf key path in a nested message object, as sorted dotted strings. */
function keyPaths(value, prefix = "") {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    return [prefix];
  }
  const out = [];
  for (const key of Object.keys(value)) {
    out.push(...keyPaths(value[key], prefix ? `${prefix}.${key}` : key));
  }
  return out;
}

const SUPPORTED = ["en-US", "pt-BR"];

test("en-US and pt-BR message files have byte-identical key sets", () => {
  const [enKeys, ptKeys] = SUPPORTED.map((locale) => keyPaths(load(locale)).sort());

  const missingInPt = enKeys.filter((k) => !ptKeys.includes(k));
  const missingInEn = ptKeys.filter((k) => !enKeys.includes(k));

  assert.deepEqual(
    { missingInPt, missingInEn },
    { missingInPt: [], missingInEn: [] },
    "message key sets diverged between en-US.json and pt-BR.json",
  );
});

test("no message value is empty in either locale", () => {
  for (const locale of SUPPORTED) {
    const data = load(locale);
    for (const path of keyPaths(data)) {
      const value = path.split(".").reduce((acc, k) => acc[k], data);
      assert.ok(
        typeof value === "string" && value.trim().length > 0,
        `${locale}: "${path}" is empty or not a string`,
      );
    }
  }
});
