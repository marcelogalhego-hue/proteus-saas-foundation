// Foundation UI ownership invariants (ADR-025) — source-level, mirroring the
// file-reading style of `permissions-registry.test.mjs` / `messages-parity.test.mjs`
// (no compiled dist, no TS loader for `node --test` in this app).
//
// `apps/web/components/ui/**` (shadcn primitives) moved to `packages/ui`
// (`@proteus/ui`) so `product/<product-name>/` can consume them as a peer of
// `apps/web`, never by depending on `"web"`. This must never regress: no
// primitive copy left behind, no source file reaching into a deleted local
// path, and `package.json` reflecting the single-owner dependency shape.

import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === "node_modules" || entry.name === ".next" || entry.name === ".next-staging") continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else if (/\.(tsx?|mts)$/.test(entry.name)) out.push(full);
  }
  return out;
}

test("apps/web/components/ui/ no longer exists", () => {
  assert.ok(!existsSync(`${root}components/ui`), "the migrated shadcn primitives must not leave a duplicate copy in apps/web");
});

test("no apps/web source file imports the deleted @/components/ui/* local path", () => {
  const offenders = [];
  for (const file of walk(root)) {
    const src = readFileSync(file, "utf8");
    if (/@\/components\/ui\//.test(src)) offenders.push(path.relative(root, file));
  }
  assert.deepEqual(offenders, [], `expected no source file to import @/components/ui/* directly:\n${offenders.join("\n")}`);
});

test("apps/web/package.json depends on @proteus/ui and no longer directly on class-variance-authority or radix-ui", () => {
  const pkg = JSON.parse(readFileSync(`${root}package.json`, "utf8"));
  assert.ok(pkg.dependencies["@proteus/ui"], "expected apps/web to depend on @proteus/ui");
  assert.ok(!("class-variance-authority" in pkg.dependencies), "class-variance-authority's only use moved to @proteus/ui");
  assert.ok(!("radix-ui" in pkg.dependencies), "radix-ui's only use moved to @proteus/ui");
});

test("globals.css tells Tailwind to scan @proteus/ui's real source, not just apps/web's own tree", () => {
  // Regression guard: Tailwind v4's automatic content detection never scans
  // node_modules, and apps/web only reaches @proteus/ui's source through the
  // node_modules/@proteus/ui pnpm symlink. Without this @source line, every
  // utility class used ONLY inside packages/ui/src/** (bg-popover, z-50,
  // shadow-md, the data-[side=…] animation variants, …) is silently never
  // generated — the confirmed cause of transparent/unstyled Popover,
  // DropdownMenu, and Select overlays (language selector, appearance
  // control, account menu) after the ADR-025 primitive migration.
  const css = readFileSync(`${root}app/globals.css`, "utf8");
  assert.match(
    css,
    /@source\s+["']\.\.\/\.\.\/\.\.\/packages\/ui\/src["'];/,
    "expected an @source directive pointing Tailwind at packages/ui/src",
  );
  // must appear before any @theme block, so the scanned utilities are
  // available to every rule that follows (ordering does not change
  // Tailwind's actual behavior here, but keeps the file's own comment about
  // the token cascade order accurate).
  const sourceIndex = css.indexOf("@source");
  const themeIndex = css.indexOf("@theme");
  assert.ok(sourceIndex >= 0 && themeIndex > sourceIndex, "@source should precede @theme in globals.css");
});
