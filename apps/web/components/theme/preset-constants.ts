// Shared between the client PresetProvider (preset-provider.tsx) and the
// server-rendered root layout (app/layout.tsx). No "use client" directive
// here on purpose: a Server Component cannot call a function exported from
// a client module directly, only render it as a component.

/** The metadata the selector actually needs for one preset option — nothing more. */
export interface ThemePresetDescriptor {
  readonly id: string;
  readonly label: string;
  /** Illustrative preview swatch (not read live from CSS variables) — a simple visual hint of the preset's neutral/accent character. */
  readonly swatch: { readonly neutral: string; readonly accent: string };
}

/**
 * Foundation's own Theme Preset collection (docs/design/
 * PROTEUS_DESIGN_SYSTEM.md, Section 5) — versioned, ten official options.
 * `graphite`, `minimal`, `midnight-bloom`, and `emerald` were part of
 * earlier collections and are no longer official — removing them from this
 * array is what makes any preference stored for them fall back safely to
 * `slate` (see `isThemePreset()`/`presetAntiFlashScript()` below), with no
 * extra fallback logic required. `modern-minimal` is a distinct, unrelated
 * preset (based on TweakCN's "Modern Minimal") — not a revival of the old
 * `minimal`.
 *
 * A derived product MAY register additional presets of its own (Final
 * Preset Contract — see `apps/web/lib/theme-presets.ts`, the canonical
 * Foundation + Product composition point). Registering a preset never
 * reduces or replaces this Foundation list — the available catalogue a
 * product ships is always Foundation's presets plus whatever it registers.
 */
export const FOUNDATION_THEME_PRESETS: readonly ThemePresetDescriptor[] = [
  { id: "slate", label: "Slate", swatch: { neutral: "#e4e7ee", accent: "#5578c9" } },
  { id: "modern-minimal", label: "Modern Minimal", swatch: { neutral: "#eef2f6", accent: "#3b82f6" } },
  { id: "mono", label: "Mono", swatch: { neutral: "#e6e6e6", accent: "#737373" } },
  { id: "starry-night", label: "Starry Night", swatch: { neutral: "#dbe2f0", accent: "#3a5ba0" } },
  { id: "bold-tech", label: "Bold Tech", swatch: { neutral: "#e7e5ef", accent: "#8b5cf6" } },
  { id: "neo-brutalism", label: "Neo Brutalism", swatch: { neutral: "#f0f0f0", accent: "#0066ff" } },
  { id: "violet-bloom", label: "Violet Bloom", swatch: { neutral: "#eee7ef", accent: "#7033ff" } },
  { id: "cosmic-night", label: "Cosmic Night", swatch: { neutral: "#e2e1ee", accent: "#6e56cf" } },
  { id: "northern-lights", label: "Northern Lights", swatch: { neutral: "#dcefec", accent: "#2e8b52" } },
  { id: "supabase", label: "Supabase", swatch: { neutral: "#e8ece9", accent: "#72e3ad" } },
];

/** Foundation preset ids only — used to tell a Foundation entry apart from a Product-registered one when grouping the selector, and for the "must include every Foundation preset" invariant. */
export const FOUNDATION_THEME_PRESET_IDS: readonly string[] = FOUNDATION_THEME_PRESETS.map((p) => p.id);

/**
 * An opaque, validated preset id — Foundation's own, or a Product-registered
 * one (Final Preset Contract). No longer a closed string-literal union: once
 * a product can register presets at runtime, TypeScript cannot enumerate the
 * full set at compile time. Validity is a runtime property, checked against
 * whichever merged catalogue (`apps/web/lib/theme-presets.ts`) is in play —
 * see `isThemePreset()`.
 */
export type ThemePreset = string;

/**
 * Fallback preset id — Foundation's own default, always present regardless
 * of what a product registers. The ACTIVE product preset is
 * `PROTEUS_THEME_PRESET` (resolved in `app/layout.tsx` via `@proteus/config`'s
 * `parseProductThemeConfig` and validated with `resolveThemePreset` below);
 * this constant is only the last-resort default for an unset/unknown value.
 */
export const DEFAULT_THEME_PRESET: ThemePreset = "slate";

export const PRESET_STORAGE_KEY = "proteus-theme-preset";

/**
 * Whether choosing a preset is actually meaningful — the product enables the
 * selector affordance (`PROTEUS_THEME_PRESET_SELECTOR`) AND the MERGED
 * (Foundation + Product) catalogue has more than one entry. A one-option
 * selector is noise, never a real choice. Registering a Product default
 * preference never hides this by itself — only the actual available COUNT
 * does. Shared by the client `PresetProvider` and the server-rendered
 * anti-flash script (`app/layout.tsx`) so both agree on the same answer.
 */
export function canSelectPreset(selectorEnabled: boolean, availableCount: number): boolean {
  return selectorEnabled && availableCount > 1;
}

/** `value` is a member of the given (already-merged) available id list. */
export function isThemePreset(value: string | null | undefined, availableIds: readonly string[]): value is ThemePreset {
  return !!value && availableIds.includes(value);
}

/** A raw preset id (e.g. `PROTEUS_THEME_PRESET`, or a stored preference) → itself if it's in the available catalogue, else the Foundation default. */
export function resolveThemePreset(raw: string | null | undefined, availableIds: readonly string[]): ThemePreset {
  return isThemePreset(raw, availableIds) ? raw : DEFAULT_THEME_PRESET;
}

/**
 * Blocking inline script (rendered in app/layout.tsx, before children) that
 * applies the active preset to `<html>` before first paint, avoiding a preset
 * flash on load. Mirrors next-themes' own no-flash approach.
 *
 * - `configuredPreset` is the already-resolved active preset (Section:
 *   persisted user preset > Product default > Foundation default — this
 *   script only re-applies the CLIENT half of that, the persisted check).
 * - `availableIds` is the SAME merged (Foundation + Product) catalogue the
 *   server resolved `configuredPreset` against, serialized inline — so a
 *   still-valid `localStorage` choice (Foundation OR Product preset) wins;
 *   an unknown/legacy/no-longer-registered stored value falls back to
 *   `configuredPreset`.
 * - When `allowUserSelection` is false (a derived/customer product with the
 *   selector hidden, or a merged catalogue of exactly one preset), any
 *   `localStorage` value is IGNORED — the product always renders its one
 *   active preset, even if a previous run stored something.
 */
export function presetAntiFlashScript(
  configuredPreset: ThemePreset,
  allowUserSelection: boolean,
  availableIds: readonly string[],
) {
  const configured = JSON.stringify(configuredPreset);
  if (!allowUserSelection) {
    return `document.documentElement.setAttribute("data-theme", ${configured});`;
  }
  return `
    (function () {
      try {
        var stored = localStorage.getItem(${JSON.stringify(PRESET_STORAGE_KEY)});
        var valid = ${JSON.stringify(availableIds)};
        var preset = valid.indexOf(stored) !== -1 ? stored : ${configured};
        document.documentElement.setAttribute("data-theme", preset);
      } catch (e) {
        document.documentElement.setAttribute("data-theme", ${configured});
      }
    })();
  `;
}
