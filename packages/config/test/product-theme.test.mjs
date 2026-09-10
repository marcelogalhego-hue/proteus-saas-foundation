// Focused tests for product branding/theme configuration parsing.
// Node's built-in `node:test` + `node:assert` only. Imports the client-safe
// built output (`dist/index.js` — no `server-only`).
// Run: `pnpm --filter @proteus/config test`.

import test from "node:test";
import assert from "node:assert/strict";

import {
  parseProductThemeConfig,
  DEFAULT_THEME_PRESET_ID,
  DEFAULT_POWERED_BY_URL,
} from "@proteus/config";

test("defaults: unset env -> slate preset, selector hidden, powered-by enabled at the default URL", () => {
  const c = parseProductThemeConfig({});
  assert.equal(c.themePreset, DEFAULT_THEME_PRESET_ID);
  assert.equal(c.themePreset, "slate");
  assert.equal(c.presetSelector, false);
  assert.equal(c.poweredBy.enabled, true);
  assert.equal(c.poweredBy.url, DEFAULT_POWERED_BY_URL);
  assert.equal(c.poweredBy.url, "https://github.com/marcelogalhego-hue/proteus-saas-foundation");
});

test("undefined env map is tolerated", () => {
  const c = parseProductThemeConfig(undefined);
  assert.equal(c.themePreset, "slate");
  assert.equal(c.presetSelector, false);
  assert.equal(c.poweredBy.enabled, true);
});

test("PROTEUS_THEME_PRESET: trimmed raw string passthrough (app validates the catalogue)", () => {
  assert.equal(parseProductThemeConfig({ PROTEUS_THEME_PRESET: "supabase" }).themePreset, "supabase");
  assert.equal(parseProductThemeConfig({ PROTEUS_THEME_PRESET: "  modern-minimal  " }).themePreset, "modern-minimal");
  assert.equal(parseProductThemeConfig({ PROTEUS_THEME_PRESET: "" }).themePreset, "slate");
  assert.equal(parseProductThemeConfig({ PROTEUS_THEME_PRESET: "   " }).themePreset, "slate");
  // an unknown value is passed through unchanged — normalization is the app's job
  assert.equal(parseProductThemeConfig({ PROTEUS_THEME_PRESET: "not-a-preset" }).themePreset, "not-a-preset");
});

test("PROTEUS_THEME_PRESET_SELECTOR: only explicit truthy enables it (default hidden)", () => {
  for (const v of ["true", "TRUE", " 1 ", "yes", "on"]) {
    assert.equal(parseProductThemeConfig({ PROTEUS_THEME_PRESET_SELECTOR: v }).presetSelector, true, v);
  }
  for (const v of ["", "false", "0", "no", "off", "maybe", undefined]) {
    assert.equal(parseProductThemeConfig({ PROTEUS_THEME_PRESET_SELECTOR: v }).presetSelector, false, String(v));
  }
});

test("PROTEUS_POWERED_BY: enabled by default; only an explicit false-ish value disables it", () => {
  for (const v of [undefined, "", "true", "1", "anything"]) {
    assert.equal(parseProductThemeConfig({ PROTEUS_POWERED_BY: v }).poweredBy.enabled, true, String(v));
  }
  for (const v of ["false", "FALSE", "0", " no ", "off"]) {
    assert.equal(parseProductThemeConfig({ PROTEUS_POWERED_BY: v }).poweredBy.enabled, false, v);
  }
});

test("PROTEUS_POWERED_BY_URL: valid http(s) passes; anything else falls back to the default (no throw)", () => {
  assert.equal(
    parseProductThemeConfig({ PROTEUS_POWERED_BY_URL: "https://acme.example/proteus" }).poweredBy.url,
    "https://acme.example/proteus",
  );
  assert.equal(
    parseProductThemeConfig({ PROTEUS_POWERED_BY_URL: "http://localhost:3000" }).poweredBy.url,
    "http://localhost:3000",
  );
  for (const bad of ["", "   ", "not a url", "ftp://x", "javascript:alert(1)", "//evil"]) {
    assert.equal(parseProductThemeConfig({ PROTEUS_POWERED_BY_URL: bad }).poweredBy.url, DEFAULT_POWERED_BY_URL, bad);
  }
});

test("a customer product config: fixed preset, no selector, keep powered-by", () => {
  const c = parseProductThemeConfig({ PROTEUS_THEME_PRESET: "supabase" });
  assert.deepEqual(c, {
    themePreset: "supabase",
    presetSelector: false,
    poweredBy: { enabled: true, url: DEFAULT_POWERED_BY_URL },
  });
});

test("the Proteus demo config: selector on, powered-by on", () => {
  const c = parseProductThemeConfig({ PROTEUS_THEME_PRESET_SELECTOR: "true" });
  assert.equal(c.presetSelector, true);
  assert.equal(c.poweredBy.enabled, true);
});
