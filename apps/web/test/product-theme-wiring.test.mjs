// Product branding & theme wiring invariants (source-level).
// Node's built-in `node:test` only — no framework, no React renderer, mirrors
// the file-reading style of `messages-parity.test.mjs`.
// The parsing/defaults themselves are unit-tested in `@proteus/config`
// (`parseProductThemeConfig`); this file guards the app-side wiring:
//   - product-owner config is read once, centrally, from @proteus/config;
//   - no hard-coded URL / visibility flag is scattered through components;
//   - the preset selector is gated;
//   - Light/Dark/System stays independent and always available.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = (rel) => readFileSync(root + rel, "utf8");

test("root layout resolves the product theme centrally via @proteus/config", () => {
  const src = read("app/layout.tsx");
  assert.match(src, /import \{ parseProductThemeConfig \} from "@proteus\/config"/);
  assert.match(src, /parseProductThemeConfig\(process\.env\)/);
  // the resolved preset drives <html data-theme> and the anti-flash script
  assert.match(src, /data-theme=\{activePreset\}/);
  assert.match(src, /presetAntiFlashScript\(activePreset, productTheme\.presetSelector\)/);
  assert.match(src, /<PresetProvider preset=\{activePreset\} allowUserSelection=\{productTheme\.presetSelector\}/);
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
  assert.match(src, /const \{ preset, setPreset, allowUserSelection \} = usePreset\(\)/);
  // preset select only renders under the gate
  assert.match(src, /\{allowUserSelection \? \(\s*<div[\s\S]*?theme-preset-select[\s\S]*?\) : null\}/);
  // the color-mode select is NOT wrapped in that gate
  const afterColorMode = src.slice(src.indexOf("color-mode-select"));
  assert.doesNotMatch(afterColorMode.slice(0, 400), /allowUserSelection/);
  assert.match(src, /SelectItem value="light"[\s\S]*value="dark"[\s\S]*value="system"/);
});

test("PresetProvider only touches localStorage when the user may select", () => {
  const src = read("components/theme/preset-provider.tsx");
  assert.match(src, /if \(!allowUserSelection\) return;\s*\n\s*const stored = window\.localStorage/);
  assert.match(src, /if \(!allowUserSelection\) return;\s*\n\s*setPresetState\(next\)/);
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
  assert.deepEqual(offenders, [], `product-theme values must come only from @proteus/config, not: ${offenders.join(", ")}`);
});
