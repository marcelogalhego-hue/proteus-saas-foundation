// Product branding & theme wiring invariants (source-level).
// Node's built-in `node:test` only — no framework, no React renderer, mirrors
// the file-reading style of `messages-parity.test.mjs`.
// The parsing/defaults themselves are unit-tested in `@proteus/config`
// (`parseProductThemeConfig`); this file guards the app-side wiring:
//   - product-owner config is read once, centrally, from @proteus/config;
//   - no hard-coded URL / visibility flag is scattered through components;
//   - the Final Preset Contract's Foundation + Product composition and
//     resolution order (persisted > Product default > Foundation default);
//   - the preset selector is gated on the MERGED catalogue's size;
//   - Light/Dark/System stays independent and always available;
//   - no product-specific (e.g. a pilot product) code exists anywhere in this.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, relative } from "node:path";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (rel) => readFileSync(root + rel, "utf8");

test("root layout resolves the product theme centrally via @proteus/config, against the MERGED catalogue", () => {
  const src = read("app/layout.tsx");
  assert.match(src, /import \{ parseProductThemeConfig \} from "@proteus\/config"/);
  assert.match(src, /parseProductThemeConfig\(process\.env\)/);
  assert.match(src, /import \{ themePresetCatalogue \} from "@\/lib\/theme-presets"/);
  // resolution/gating both read the merged catalogue, never Foundation's own list directly
  assert.match(src, /const availablePresetIds = themePresetCatalogue\.map\(\(p\) => p\.id\)/);
  assert.match(src, /resolveThemePreset\(productTheme\.themePreset, availablePresetIds\)/);
  assert.match(src, /canSelectPreset\(productTheme\.presetSelector, themePresetCatalogue\.length\)/);
  // the resolved preset drives <html data-theme> and the anti-flash script
  assert.match(src, /data-theme=\{activePreset\}/);
  assert.match(src, /presetAntiFlashScript\(activePreset, presetSelectorAvailable, availablePresetIds\)/);
  assert.match(
    src,
    /<PresetProvider preset=\{activePreset\} allowUserSelection=\{productTheme\.presetSelector\} catalogue=\{themePresetCatalogue\}/,
  );
});

test("lib/theme-presets.ts composes Foundation + Product presets, Foundation first, with a commented Product slot (mirrors lib/permissions.ts's ADR-024 pattern)", () => {
  const src = read("lib/theme-presets.ts");
  assert.match(src, /import \{\s*\n\s*FOUNDATION_THEME_PRESETS,/);
  assert.match(src, /\/\/ import \{ productThemePresets \} from "\.\.\/\.\.\/\.\.\/proteus\.registry\.mjs";/);
  assert.match(src, /export const themePresetCatalogue: readonly ThemePresetDescriptor\[\] = \[/);
  assert.match(src, /\.\.\.FOUNDATION_THEME_PRESETS,/);
  assert.match(src, /\/\/ \.\.\.productThemePresets,/);
});

test("lib/theme-presets.ts's commented registry import resolves to the ACTUAL repository root — computed from real directory topology, not hardcoded, so a future file move can't silently re-break it (a pilot product found this one level short)", () => {
  const src = read("lib/theme-presets.ts");
  const repoRoot = join(root, "../../"); // apps/web/ -> apps/ -> repo root
  const fileDir = join(root, "lib");
  const expectedPrefix = relative(fileDir, repoRoot).replace(/\\/g, "/"); // e.g. "../../.."
  assert.equal(expectedPrefix, "../../..", "sanity check: repo root must be exactly 3 levels above apps/web/lib");
  const expectedImportPath = `${expectedPrefix}/proteus.registry.mjs`;
  assert.match(
    src,
    new RegExp(`// import \\{ productThemePresets \\} from "${expectedImportPath.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}";`),
    `expected the commented import to target "${expectedImportPath}" (computed from real repo topology)`,
  );
});

test("registering a Product preset never reduces or replaces the Foundation catalogue (documented invariant, checked at the composition site)", () => {
  const src = read("lib/theme-presets.ts");
  assert.match(src, /never reduces or\s*\n?\s*\*?\s*replaces/);
  // the spread order is additive (Foundation entries always present) — a
  // Product list is appended, never used to replace or filter the array
  assert.doesNotMatch(src, /FOUNDATION_THEME_PRESETS\.filter/);
  assert.doesNotMatch(src, /FOUNDATION_THEME_PRESETS\s*=\s*productThemePresets/);
});

test("no product name (e.g. a pilot product) is hardcoded anywhere in the theme wiring", () => {
  for (const rel of [
    "app/layout.tsx",
    "lib/theme-presets.ts",
    "components/theme/preset-constants.ts",
    "components/theme/preset-provider.tsx",
    "components/theme/appearance-selector.tsx",
  ]) {
    assert.doesNotMatch(read(rel), /pilotapp/i, `${rel} must not hardcode a product name`);
  }
});

test("PoweredBy reads config centrally and renders nothing when disabled", () => {
  const src = read("components/shell/powered-by.tsx");
  assert.match(src, /parseProductThemeConfig\(process\.env\)/);
  assert.match(src, /if \(!poweredBy\.enabled\) return null;/);
  assert.match(src, /href=\{poweredBy\.url\}/);
  // no hard-coded target in the component
  assert.doesNotMatch(src, /github\.com\/marcelogalhego-hue\/proteus-saas-foundation/);
});

test("the 'Powered by' footer is rendered in the app shell AND the auth layout", () => {
  assert.match(read("components/shell/app-shell.tsx"), /<PoweredBy \/>/);
  assert.match(read("app/(auth)/layout.tsx"), /<PoweredBy \/>/);
});

test("the Theme Preset control is gated by allowUserSelection; Color Mode is not", () => {
  const src = read("components/theme/appearance-selector.tsx");
  assert.match(src, /const \{ preset, setPreset, allowUserSelection, catalogue \} = usePreset\(\)/);
  // preset select only renders under the gate
  assert.match(src, /\{allowUserSelection \? \(\s*<div[\s\S]*?theme-preset-select[\s\S]*?\) : null\}/);
  // the color-mode select is NOT wrapped in that gate
  const afterColorMode = src.slice(src.indexOf("color-mode-select"));
  assert.doesNotMatch(afterColorMode.slice(0, 400), /allowUserSelection/);
  assert.match(src, /SelectItem value="light"[\s\S]*value="dark"[\s\S]*value="system"/);
});

test("the preset list renders from the merged catalogue (context), never a static Foundation-only array", () => {
  const src = read("components/theme/appearance-selector.tsx");
  assert.doesNotMatch(src, /THEME_PRESETS\.map/, "must not iterate the Foundation-only list directly");
  assert.match(src, /catalogue\.filter\(\(p\) => FOUNDATION_THEME_PRESET_IDS\.includes\(p\.id\)\)/);
  assert.match(src, /catalogue\.filter\(\(p\) => !FOUNDATION_THEME_PRESET_IDS\.includes\(p\.id\)\)/);
});

test("Foundation and Product presets are visually grouped only when a Product preset actually exists — the common case stays a flat list", () => {
  const src = read("components/theme/appearance-selector.tsx");
  assert.match(src, /productPresets\.length > 0 \? \(/);
  assert.match(src, /<SelectLabel>\{t\("presetGroups\.foundation"\)\}<\/SelectLabel>/);
  assert.match(src, /<SelectLabel>\{t\("presetGroups\.product"\)\}<\/SelectLabel>/);
});

test("PresetProvider only touches localStorage when the user may select, and validates against the merged catalogue (not a fixed Foundation list)", () => {
  const src = read("components/theme/preset-provider.tsx");
  assert.match(src, /if \(!allowUserSelection\) return;\s*\n\s*const stored = window\.localStorage/);
  assert.match(src, /isThemePreset\(stored, catalogue\.map\(\(p\) => p\.id\)\)/);
  assert.match(src, /if \(!allowUserSelection\) return;\s*\n\s*setPresetState\(next\)/);
});

test("a merged catalogue of exactly one preset is never shown as a selector — avoids selector noise; a Product default preference never hides it by itself", () => {
  const constants = read("components/theme/preset-constants.ts");
  assert.match(
    constants,
    /export function canSelectPreset\(selectorEnabled: boolean, availableCount: number\): boolean \{\s*\n\s*return selectorEnabled && availableCount > 1;/,
  );
  // the client provider derives its exposed `allowUserSelection` from that
  // ONE shared helper, keyed off the ACTUAL merged catalogue length — not a
  // re-implemented/inlined length check and not Foundation's count alone
  const provider = read("components/theme/preset-provider.tsx");
  assert.match(provider, /import \{[\s\S]*canSelectPreset[\s\S]*\} from "@\/components\/theme\/preset-constants"/);
  assert.match(provider, /const allowUserSelection = canSelectPreset\(presetSelectorEnabled, catalogue\.length\)/);
});

test("resolveThemePreset / isThemePreset validate against a caller-supplied catalogue, never a hardcoded Foundation-only list — this is what lets a persisted or Product-preferred id from EITHER origin resolve correctly, and lets an unavailable one fall back safely", () => {
  const src = read("components/theme/preset-constants.ts");
  assert.match(
    src,
    /export function isThemePreset\(value: string \| null \| undefined, availableIds: readonly string\[\]\): value is ThemePreset \{\s*\n\s*return !!value && availableIds\.includes\(value\);/,
  );
  assert.match(
    src,
    /export function resolveThemePreset\(raw: string \| null \| undefined, availableIds: readonly string\[\]\): ThemePreset \{\s*\n\s*return isThemePreset\(raw, availableIds\) \? raw : DEFAULT_THEME_PRESET;/,
  );
  // ThemePreset can no longer be a closed Foundation-only union — a Product
  // can register an id Foundation never enumerated at compile time.
  assert.match(src, /export type ThemePreset = string;/);
});

test("no component hard-codes the powered-by URL or a boolean env flag — only @proteus/config does", () => {
  const offenders = [];
  const walk = (dir) => {
    for (const ent of readdirSync(root + dir, { withFileTypes: true })) {
      const rel = `${dir}/${ent.name}`;
      if (ent.isDirectory()) {
        if (ent.name === "node_modules" || ent.name === ".next") continue;
        walk(rel);
      } else if (/\.(ts|tsx)$/.test(ent.name)) {
        const txt = readFileSync(root + rel, "utf8");
        if (/github\.com\/marcelogalhego-hue\/proteus-saas-foundation/.test(txt)) offenders.push(rel);
        if (/process\.env\.PROTEUS_(THEME_PRESET|POWERED_BY)/.test(txt)) offenders.push(rel);
      }
    }
  };
  walk("app");
  walk("components");
  walk("lib");
  assert.deepEqual(offenders, [], `product-theme values must come only from @proteus/config, not: ${offenders.join(", ")}`);
});
