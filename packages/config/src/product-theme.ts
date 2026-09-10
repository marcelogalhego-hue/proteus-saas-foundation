/**
 * Product branding & theme configuration (client-safe, framework-agnostic).
 *
 * This is PRODUCT-OWNER configuration — the fixed visual identity a
 * Proteus-derived product ships with — and is deliberately separate from the
 * END-USER appearance preference (Light / Dark / System), which stays entirely
 * client-side in `apps/web`.
 *
 * Like `proxy-compat.ts`, this module is a pure parser: no `import "server-only"`,
 * no `process.env` read at module scope, no Next.js import. The caller (the
 * `apps/web` root layout, a Server Component) passes `process.env` in, so the
 * values are read at request time and are runtime-configurable — no rebuild,
 * no `NEXT_PUBLIC_` scatter. The resolved object is then handed to client
 * components as props.
 *
 * All four settings are OPTIONAL and never fail loudly — they are product
 * configuration, not required installation input, so a missing or malformed
 * value falls back to the documented default.
 */

/** The default product Theme Preset id when `PROTEUS_THEME_PRESET` is unset. */
export const DEFAULT_THEME_PRESET_ID = "slate";

/** The default "Powered by" target. Centrally configurable via `PROTEUS_POWERED_BY_URL`. */
export const DEFAULT_POWERED_BY_URL = "https://github.com/marcelogalhego-hue/proteus-saas-foundation";

export interface PoweredByConfig {
  /** Show the discreet "Powered by Proteus" footer signature. Default: true. */
  readonly enabled: boolean;
  /** Absolute http(s) URL the "Proteus" word links to. */
  readonly url: string;
}

export interface ProductThemeConfig {
  /**
   * The one product Theme Preset id (`PROTEUS_THEME_PRESET`). A raw, trimmed
   * string — `@proteus/config` does not own the preset catalogue, so the app
   * validates this against its own preset list and falls back to
   * `DEFAULT_THEME_PRESET_ID` for an unknown value.
   */
  readonly themePreset: string;
  /**
   * Whether the interactive Theme-Preset selector is shown
   * (`PROTEUS_THEME_PRESET_SELECTOR`). Default: false — a derived/customer
   * product ships ONE preset and hides the selector. The Proteus demo /
   * development environment sets this to `true`.
   */
  readonly presetSelector: boolean;
  readonly poweredBy: PoweredByConfig;
}

type EnvLike = Record<string, string | undefined> | undefined;

/** `true` for `"1" | "true" | "yes" | "on"` (case/space-insensitive). */
function isTruthy(raw: string | undefined): boolean {
  return ["1", "true", "yes", "on"].includes((raw ?? "").trim().toLowerCase());
}

/** `false` only for an explicit `"0" | "false" | "no" | "off"`; otherwise the default wins. */
function isFalsy(raw: string | undefined): boolean {
  return ["0", "false", "no", "off"].includes((raw ?? "").trim().toLowerCase());
}

function normalizePoweredByUrl(raw: string | undefined): string {
  const value = (raw ?? "").trim();
  if (!value) return DEFAULT_POWERED_BY_URL;
  try {
    const u = new URL(value);
    if (u.protocol === "http:" || u.protocol === "https:") return value;
  } catch {
    /* fall through */
  }
  return DEFAULT_POWERED_BY_URL;
}

/**
 * Parse the product branding/theme settings from an environment map.
 * Pass `process.env` (or a test fixture). Never throws.
 */
export function parseProductThemeConfig(env: EnvLike): ProductThemeConfig {
  const e = env ?? {};
  const preset = (e.PROTEUS_THEME_PRESET ?? "").trim();
  return {
    themePreset: preset || DEFAULT_THEME_PRESET_ID,
    presetSelector: isTruthy(e.PROTEUS_THEME_PRESET_SELECTOR),
    poweredBy: {
      // enabled by default — only an explicit false-ish value turns it off
      enabled: !isFalsy(e.PROTEUS_POWERED_BY),
      url: normalizePoweredByUrl(e.PROTEUS_POWERED_BY_URL),
    },
  };
}
