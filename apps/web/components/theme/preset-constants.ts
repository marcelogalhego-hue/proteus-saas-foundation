// Shared between the client PresetProvider (preset-provider.tsx) and the
// server-rendered root layout (app/layout.tsx). No "use client" directive
// here on purpose: a Server Component cannot call a function exported from
// a client module directly, only render it as a component.

// Official Proteus Theme Preset collection (docs/design/
// PROTEUS_DESIGN_SYSTEM.md, Section 5). `graphite`, `minimal`,
// `midnight-bloom`, and `emerald` were part of earlier collections and are
// no longer official — removing them from this array is what makes any
// preference stored for them fall back safely to `slate` (see
// isThemePreset()/presetAntiFlashScript() below), with no extra fallback
// logic required. `modern-minimal` is a distinct, unrelated preset (based
// on TweakCN's "Modern Minimal") — not a revival of the old `minimal`.
export const THEME_PRESETS = [
  "slate",
  "modern-minimal",
  "mono",
  "starry-night",
  "bold-tech",
  "neo-brutalism",
  "violet-bloom",
  "cosmic-night",
  "northern-lights",
  "supabase",
] as const;

export type ThemePreset = (typeof THEME_PRESETS)[number];

/**
 * Fallback preset id. The ACTIVE product preset is `PROTEUS_THEME_PRESET`
 * (resolved in `app/layout.tsx` via `@proteus/config`'s `parseProductThemeConfig`
 * and validated with `resolveThemePreset` below); this constant is only the
 * last-resort default for an unset/unknown value.
 */
export const DEFAULT_THEME_PRESET: ThemePreset = "slate";

export const PRESET_STORAGE_KEY = "proteus-theme-preset";

export function isThemePreset(value: string | null | undefined): value is ThemePreset {
  return !!value && (THEME_PRESETS as readonly string[]).includes(value);
}

/** A raw `PROTEUS_THEME_PRESET` string → a known preset id, else the default. */
export function resolveThemePreset(raw: string | null | undefined): ThemePreset {
  return isThemePreset(raw) ? raw : DEFAULT_THEME_PRESET;
}

/**
 * Blocking inline script (rendered in app/layout.tsx, before children) that
 * applies the active preset to `<html>` before first paint, avoiding a preset
 * flash on load. Mirrors next-themes' own no-flash approach.
 *
 * - `configuredPreset` is the product's `PROTEUS_THEME_PRESET` (already validated).
 * - When `allowUserSelection` is true (Proteus demo/dev, selector shown), a
 *   still-valid `localStorage` choice wins; an unknown/legacy stored value falls
 *   back to the configured preset.
 * - When `allowUserSelection` is false (a derived/customer product with the
 *   selector hidden), any `localStorage` value is IGNORED — the product always
 *   renders its one configured preset, even if a previous run stored something.
 */
export function presetAntiFlashScript(
  configuredPreset: ThemePreset,
  allowUserSelection: boolean,
) {
  const configured = JSON.stringify(configuredPreset);
  if (!allowUserSelection) {
    return `document.documentElement.setAttribute("data-theme", ${configured});`;
  }
  return `
    (function () {
      try {
        var stored = localStorage.getItem(${JSON.stringify(PRESET_STORAGE_KEY)});
        var valid = ${JSON.stringify(THEME_PRESETS)};
        var preset = valid.indexOf(stored) !== -1 ? stored : ${configured};
        document.documentElement.setAttribute("data-theme", preset);
      } catch (e) {
        document.documentElement.setAttribute("data-theme", ${configured});
      }
    })();
  `;
}
