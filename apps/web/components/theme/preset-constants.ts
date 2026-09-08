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

export const DEFAULT_THEME_PRESET: ThemePreset = "slate";

export const PRESET_STORAGE_KEY = "proteus-theme-preset";

export function isThemePreset(value: string | null): value is ThemePreset {
  return !!value && (THEME_PRESETS as readonly string[]).includes(value);
}

/**
 * Blocking inline script (rendered in app/layout.tsx, before children) that
 * applies the stored preset to `<html>` before first paint, avoiding a
 * preset flash on load. Mirrors next-themes' own no-flash approach.
 */
export function presetAntiFlashScript() {
  return `
    (function () {
      try {
        var stored = localStorage.getItem(${JSON.stringify(PRESET_STORAGE_KEY)});
        var valid = ${JSON.stringify(THEME_PRESETS)};
        var preset = valid.indexOf(stored) !== -1 ? stored : ${JSON.stringify(DEFAULT_THEME_PRESET)};
        document.documentElement.setAttribute("data-theme", preset);
      } catch (e) {
        document.documentElement.setAttribute("data-theme", ${JSON.stringify(DEFAULT_THEME_PRESET)});
      }
    })();
  `;
}
