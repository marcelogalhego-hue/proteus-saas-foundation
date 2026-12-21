// Self-hosted typography invariants (source-level).
// Node's built-in `node:test` only, reading files like the other app tests.
// Guards that the root layout loads every typeface from WOFF2 files committed
// in app/fonts via next/font/local (no Google Fonts request at build time or
// at runtime), that every font variable a Theme Preset uses is declared, and
// that every committed font file carries its license attribution.

import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, relative } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const repoRoot = fileURLToPath(new URL("../../../", import.meta.url));
const read = (rel) => readFileSync(root + rel, "utf8");

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === "node_modules" || name.startsWith(".next") ? [] : sourceFiles(p);
    return /\.(tsx|ts|mjs|css)$/.test(name) ? [relative(root, p)] : [];
  });
}

const layout = read("app/layout.tsx");
const fontPaths = [...layout.matchAll(/"\.\/fonts\/([^"]+)"/g)].map((m) => m[1]);
const declaredVariables = [...layout.matchAll(/variable: "(--font-[a-z-]+)"/g)].map((m) => m[1]);

test("no application source loads fonts from Google Fonts", () => {
  const offenders = [...sourceFiles(root + "app"), ...sourceFiles(root + "components"), ...sourceFiles(root + "lib")]
    .filter((rel) => /from\s+["']next\/font\/google["']|fonts\.googleapis\.com|fonts\.gstatic\.com/.test(read(rel)));
  assert.deepEqual(offenders, []);
});

test("the root layout loads the seven preset typefaces with next/font/local", () => {
  assert.match(layout, /^import localFont from "next\/font\/local";$/m);
  assert.equal([...layout.matchAll(/= localFont\(\{/g)].length, 7);
  assert.deepEqual(declaredVariables.slice().sort(), [
    "--font-dm-sans",
    "--font-geist-mono",
    "--font-libre-baskerville",
    "--font-outfit",
    "--font-plus-jakarta-sans",
    "--font-roboto",
    "--font-sans",
  ]);
  // every declared variable is applied to <html>
  for (const name of ["inter", "dmSans", "geistMono", "libreBaskerville", "outfit", "plusJakartaSans", "roboto"])
    assert.match(layout, new RegExp(`\\b${name}\\.variable,`), `${name}.variable must be applied on <html>`);
});

test("every referenced font file is a committed WOFF2 file, and every committed file is referenced", () => {
  assert.ok(fontPaths.length > 0);
  for (const f of fontPaths) {
    const p = join(root, "app/fonts", f);
    assert.ok(existsSync(p), `app/fonts/${f} must exist`);
    assert.equal(readFileSync(p).subarray(0, 4).toString("latin1"), "wOF2", `app/fonts/${f} must be WOFF2`);
  }
  const committed = readdirSync(join(root, "app/fonts")).filter((n) => n.endsWith(".woff2")).sort();
  assert.deepEqual(committed, [...new Set(fontPaths)].sort());
});

test("every font variable a Theme Preset points --font-sans at is declared by the root layout", () => {
  const css = read("app/globals.css");
  const used = new Set([...css.matchAll(/--font-sans:\s*var\((--font-[a-z-]+)\)/g)].map((m) => m[1]));
  assert.ok(used.size > 0);
  for (const v of used) assert.ok(declaredVariables.includes(v), `${v} is used in globals.css but not declared in layout.tsx`);
});

test("every committed font file has a license attribution and a license text", () => {
  const notices = readFileSync(join(repoRoot, "THIRD_PARTY_NOTICES.md"), "utf8");
  for (const f of fontPaths) assert.ok(notices.includes(`\`${f}\``), `THIRD_PARTY_NOTICES.md must list ${f}`);
  const licenseLinks = [...notices.matchAll(/\(docs\/licenses\/(OFL-1\.1-[a-z-]+\.txt)\)/g)].map((m) => m[1]);
  assert.equal(new Set(licenseLinks).size, 7);
  for (const l of licenseLinks) {
    const text = readFileSync(join(repoRoot, "docs/licenses", l), "utf8");
    assert.match(text, /^Copyright /, `${l} must start with the font's copyright notice`);
    assert.match(text, /SIL OPEN FONT LICENSE Version 1\.1/, `${l} must contain the OFL 1.1 text`);
  }
});
