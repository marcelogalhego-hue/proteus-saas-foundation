import {
  FOUNDATION_THEME_PRESETS,
  type ThemePresetDescriptor,
} from "@/components/theme/preset-constants";
// import { productThemePresets } from "../../../proteus.registry.mjs"; // add this product's own presets here — none yet.

/**
 * The canonical Foundation + Product theme-preset composition point (Final
 * Preset Contract). `proteus create` scaffolds this file so every derived
 * product has ONE explicit place to compose its presets, valid with
 * Foundation's own ten presets alone from day one.
 *
 * The available preset catalogue is always Foundation's presets PLUS
 * whatever a product registers here — registering a preset never reduces or
 * replaces `FOUNDATION_THEME_PRESETS`. A product may separately declare a
 * PREFERRED/default preset (`PROTEUS_THEME_PRESET`, resolved in
 * `app/layout.tsx`) — that only changes which entry is active by default,
 * never which entries are available.
 *
 * `app/layout.tsx` and `PresetProvider` both read the catalogue from HERE,
 * not from `FOUNDATION_THEME_PRESETS` directly, so the selector, the
 * anti-flash script, and the persisted-preference validation all agree on
 * the exact same merged list.
 *
 * When this product registers its own preset(s): declare them in
 * `proteus.registry.mjs` at the repo root (the same file `productPermissions`
 * already lives in — ADR-016 §23 / ADR-024) as `export const
 * productThemePresets = [{ id, label, swatch: { neutral, accent } }, ...]`,
 * import it here, and add it to the array below. Do not invent a second,
 * divergent way to declare product presets, and do not hardcode a product's
 * name/identity anywhere in this file — the descriptors are the only
 * product-specific content, supplied by the product itself.
 *
 * This two-file shape (declare in the registry, wire in here) is the
 * sanctioned contract, not an interim step to collapse later: Foundation's
 * own source has no real `proteus.registry.mjs` (only the `.example`
 * `proteus create` copies into place), so this file cannot unconditionally
 * import from it — that would fail Foundation's own standalone build. A
 * dynamic `import()` doesn't sidestep this: Next.js resolves a literal
 * dynamic-import path at build time exactly like a static one, so there is
 * no build-time-safe way to "import if present." Identical tradeoff to
 * `lib/permissions.ts`'s ADR-024 seam, applied the same way on purpose.
 *
 * A Product-registered preset's `id` is only a selector value — Foundation
 * never defines or ships its `html[data-theme="<id>"]` token block; the
 * product supplies that CSS itself (e.g. appended to `app/globals.css`
 * after `proteus create`, or its own imported stylesheet). Foundation's
 * contract ends at "this id is a real, selectable option."
 */
export const themePresetCatalogue: readonly ThemePresetDescriptor[] = [
  ...FOUNDATION_THEME_PRESETS,
  // ...productThemePresets,
];
