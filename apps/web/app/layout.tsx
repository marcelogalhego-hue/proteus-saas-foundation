import type { Metadata } from "next";
import type { ReactNode } from "react";
import localFont from "next/font/local";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getTranslations } from "next-intl/server";
import { parseProductThemeConfig } from "@proteus/config";
import "./globals.css";
import { cn } from "@/lib/utils";
import { ColorModeProvider } from "@/components/theme/color-mode-provider";
import { PresetProvider } from "@/components/theme/preset-provider";
import {
  canSelectPreset,
  presetAntiFlashScript,
  resolveThemePreset,
} from "@/components/theme/preset-constants";
import { themePresetCatalogue } from "@/lib/theme-presets";
import { Toaster, TooltipProvider } from "@proteus/ui";

/**
 * Typography is now a per-preset trait (docs/design/PROTEUS_DESIGN_SYSTEM.md,
 * Section 3/6/22): each Theme Preset may declare its own structural
 * typeface, matched to real research (docs/design/research/
 * TWEAKCN_PRESET_REFERENCE.md), not forced to Inter. All faces are loaded
 * upfront, self-hosted via next/font/local from the WOFF2 files committed in
 * ./fonts (no Google Fonts request at build time or at runtime, no FOUC on
 * preset switch — see globals.css's `--font-sans` indirection per
 * `[data-theme]` block), at the cost of preloading faces for presets that
 * aren't currently active. Acceptable trade-off for this evaluation build;
 * a future iteration could lazy-load per preset.
 *
 * The files are the Latin subset (which covers Portuguese accents) from the
 * Fontsource npm packages, SIL Open Font License 1.1 — see
 * THIRD_PARTY_NOTICES.md and docs/licenses/. Variable families keep their
 * full weight axis; static families keep exactly the weights listed below.
 * `display: "swap"` and preloading match the previous next/font/google
 * defaults; serif families fall back to Times New Roman metrics, the rest
 * to Arial, as next/font/google did.
 */
const inter = localFont({
  src: "./fonts/inter-latin-wght-normal.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  variable: "--font-sans",
});
const dmSans = localFont({
  src: "./fonts/dm-sans-latin-wght-normal.woff2",
  weight: "100 1000",
  style: "normal",
  display: "swap",
  variable: "--font-dm-sans",
});
const geistMono = localFont({
  src: "./fonts/geist-mono-latin-wght-normal.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  variable: "--font-geist-mono",
});
const libreBaskerville = localFont({
  src: [
    { path: "./fonts/libre-baskerville-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "./fonts/libre-baskerville-latin-700-normal.woff2", weight: "700", style: "normal" },
  ],
  display: "swap",
  adjustFontFallback: "Times New Roman",
  variable: "--font-libre-baskerville",
});
const outfit = localFont({
  src: "./fonts/outfit-latin-wght-normal.woff2",
  weight: "100 900",
  style: "normal",
  display: "swap",
  variable: "--font-outfit",
});
const plusJakartaSans = localFont({
  src: "./fonts/plus-jakarta-sans-latin-wght-normal.woff2",
  weight: "200 800",
  style: "normal",
  display: "swap",
  variable: "--font-plus-jakarta-sans",
});
const roboto = localFont({
  src: [
    { path: "./fonts/roboto-latin-400-normal.woff2", weight: "400", style: "normal" },
    { path: "./fonts/roboto-latin-500-normal.woff2", weight: "500", style: "normal" },
    { path: "./fonts/roboto-latin-700-normal.woff2", weight: "700", style: "normal" },
  ],
  display: "swap",
  variable: "--font-roboto",
});

export const metadata: Metadata = {
  title: "Proteus SaaS Foundation",
  description: "One foundation. Any product.",
};

export default async function RootLayout({ children }: { children: ReactNode }) {
  // Resolved by i18n/request.ts (docs/I18N.md) — cookie → Accept-Language →
  // default. Independent of Product Theme/Color Mode (data-theme/
  // suppressHydrationWarning below are untouched by this).
  const locale = await getLocale();

  // PRODUCT-OWNER theme configuration (runtime env read; see @proteus/config).
  // `themePreset` is this product's PREFERRED/default preset (Final Preset
  // Contract — never reduces the available catalogue); `presetSelector` is a
  // product opt-in for showing the interactive control. Independent of the
  // end-user Light/Dark/System preference (ColorModeProvider, unchanged).
  const productTheme = parseProductThemeConfig(process.env);
  // The MERGED catalogue — Foundation's own presets plus whatever this
  // product registered (apps/web/lib/theme-presets.ts). Every resolution/
  // validity check below is against this list, never Foundation's alone.
  const availablePresetIds = themePresetCatalogue.map((p) => p.id);
  const activePreset = resolveThemePreset(productTheme.themePreset, availablePresetIds);
  // A one-option selector is noise, never a real choice — same rule the
  // client PresetProvider applies, kept in sync via one shared helper so
  // the pre-hydration script and the interactive provider never disagree.
  const presetSelectorAvailable = canSelectPreset(productTheme.presetSelector, themePresetCatalogue.length);

  const tToast = await getTranslations("toast");

  return (
    <html
      lang={locale}
      data-theme={activePreset}
      className={cn(
        "font-sans",
        inter.variable,
        dmSans.variable,
        geistMono.variable,
        libreBaskerville.variable,
        outfit.variable,
        plusJakartaSans.variable,
        roboto.variable,
      )}
      suppressHydrationWarning
    >
      {/*
        Blocking, pre-hydration script: applies the stored Theme Preset to
        <html> before first paint (Section 18 — "avoid flash if a simple
        solution exists"). Color Mode's equivalent no-flash script is
        injected automatically by next-themes inside ColorModeProvider.
      */}
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: presetAntiFlashScript(activePreset, presetSelectorAvailable, availablePresetIds),
          }}
        />
      </head>
      <body>
        {/* No explicit locale/messages props — auto-received from i18n/request.ts because this file is a Server Component (see docs/I18N.md). */}
        <NextIntlClientProvider>
          <ColorModeProvider>
            <PresetProvider preset={activePreset} allowUserSelection={productTheme.presetSelector} catalogue={themePresetCatalogue}>
              <TooltipProvider>{children}</TooltipProvider>
              {/* The one transient-feedback outlet (Design System: mounted once at the root, never per page). */}
              <Toaster label={tToast("label")} regionLabel={tToast("regionLabel")} closeLabel={tToast("close")} />
            </PresetProvider>
          </ColorModeProvider>
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
