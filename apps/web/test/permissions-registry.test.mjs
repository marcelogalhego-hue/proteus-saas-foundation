// Canonical permission-registry composition point (ADR-024) — source-level
// invariants, mirroring the file-reading style of `messages-parity.test.mjs` /
// `product-theme-wiring.test.mjs` (no compiled dist, no TS loader for
// `node --test` in this app).

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, relative } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const src = readFileSync(`${root}lib/permissions.ts`, "utf8");

test("apps/web/lib/permissions.ts is server-only", () => {
  assert.match(src, /^import "server-only";/m);
});

test("apps/web/lib/permissions.ts uses the idempotent ensureActivePermissionRegistry seam, never the raw setter", () => {
  assert.match(src, /import\s*\{[^}]*\bensureActivePermissionRegistry\b[^}]*\}\s*from\s*"@proteus\/access\/server"/s);
  assert.doesNotMatch(src, /\bsetActivePermissionRegistry\b/, "the canonical composition module must not use the unconditional/raw setter");
});

test("apps/web/lib/permissions.ts composes all four Foundation permission lists", () => {
  for (const [pkg, name] of [
    ["@proteus/access", "PROTEUS_ACCESS_PERMISSIONS"],
    ["@proteus/audit", "PROTEUS_AUDIT_PERMISSIONS"],
    ["@proteus/invites", "PROTEUS_INVITE_PERMISSIONS"],
    ["@proteus/directory", "PROTEUS_DIRECTORY_PERMISSIONS"],
  ]) {
    assert.match(
      src,
      new RegExp(`import\\s*\\{[^}]*\\b${name}\\b[^}]*\\}\\s*from\\s*"${pkg.replace("/", "\\/")}"`, "s"),
      `expected ${name} to be imported from ${pkg}`,
    );
    assert.match(src, new RegExp(`\\b${name}\\b[\\s\\S]*?ensureActivePermissionRegistry|ensureActivePermissionRegistry[\\s\\S]*?\\b${name}\\b`));
  }
});

test("apps/web/lib/permissions.ts re-exports requirePermission and authorize — the canonical import point for authorization", () => {
  assert.match(src, /export const requirePermission = baseRequirePermission;/);
  assert.match(src, /export const authorize = baseAuthorize;/);
});

test("apps/web/lib/permissions.ts's commented registry import resolves to the ACTUAL repository root — computed from real directory topology, not hardcoded, so a future file move can't silently re-break it", () => {
  const repoRoot = join(root, "../../"); // apps/web/ -> apps/ -> repo root
  const fileDir = join(root, "lib");
  const expectedPrefix = relative(fileDir, repoRoot).replace(/\\/g, "/"); // e.g. "../../.."
  assert.equal(expectedPrefix, "../../..", "sanity check: repo root must be exactly 3 levels above apps/web/lib");
  const expectedImportPath = `${expectedPrefix}/proteus.registry.mjs`;
  assert.match(
    src,
    new RegExp(`// import productPermissions from "${expectedImportPath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}";`),
    `expected the commented import to target "${expectedImportPath}" (computed from real repo topology)`,
  );
});

test("apps/web/lib/permissions.ts has an explicit, commented place to add a Product permission list, with no product hardcoded", () => {
  assert.match(src, /add this product's own permissions here/i);
  // no product namespace baked in (this repo ships no consuming-product permissions)
  assert.ok(
    !/pilotapp\./i.test(src),
    "the canonical scaffold must not hardcode any consuming-product permission or namespace",
  );
});
