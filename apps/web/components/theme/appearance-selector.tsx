"use client";

import { useTheme } from "next-themes";
import { useTranslations } from "next-intl";
import { Palette } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import {
  THEME_PRESETS,
  usePreset,
  type ThemePreset,
} from "@/components/theme/preset-provider";

/**
 * Temporary evaluation-only appearance selector (docs/design/
 * PROTEUS_DESIGN_SYSTEM.md, Section 18). Exposes exactly the two
 * independent axes — Theme preset and Color mode — as two separate
 * controls, never a single combined picker. Not a final UX decision;
 * no per-user persistence beyond localStorage for this evaluation build.
 */

const PRESET_LABELS: Record<ThemePreset, string> = {
  slate: "Slate",
  "modern-minimal": "Modern Minimal",
  mono: "Mono",
  "starry-night": "Starry Night",
  "bold-tech": "Bold Tech",
  "neo-brutalism": "Neo Brutalism",
  "violet-bloom": "Violet Bloom",
  "cosmic-night": "Cosmic Night",
  "northern-lights": "Northern Lights",
  supabase: "Supabase",
};

// Illustrative, hardcoded preview swatches (not read live from CSS
// variables) — a simple visual hint of each preset's neutral/accent
// character for this evaluation build's picker, per Section 18's
// "supports a visual preview" requirement.
const PRESET_SWATCHES: Record<ThemePreset, { neutral: string; accent: string }> = {
  slate: { neutral: "#e4e7ee", accent: "#5578c9" },
  "modern-minimal": { neutral: "#eef2f6", accent: "#3b82f6" },
  mono: { neutral: "#e6e6e6", accent: "#737373" },
  "starry-night": { neutral: "#dbe2f0", accent: "#3a5ba0" },
  "bold-tech": { neutral: "#e7e5ef", accent: "#8b5cf6" },
  "neo-brutalism": { neutral: "#f0f0f0", accent: "#0066ff" },
  "violet-bloom": { neutral: "#eee7ef", accent: "#7033ff" },
  "cosmic-night": { neutral: "#e2e1ee", accent: "#6e56cf" },
  "northern-lights": { neutral: "#dcefec", accent: "#2e8b52" },
  supabase: { neutral: "#e8ece9", accent: "#72e3ad" },
};

function PresetSwatch({ preset }: { preset: ThemePreset }) {
  const swatch = PRESET_SWATCHES[preset];
  return (
    <span className="inline-flex items-center gap-1" aria-hidden="true">
      <span
        className="size-2.5 rounded-full border border-black/10"
        style={{ backgroundColor: swatch.neutral }}
      />
      <span
        className="size-2.5 rounded-full border border-black/10"
        style={{ backgroundColor: swatch.accent }}
      />
    </span>
  );
}

export function AppearanceSelector() {
  const { preset, setPreset, allowUserSelection } = usePreset();
  const { theme, setTheme } = useTheme();
  const t = useTranslations("appearance");

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="outline"
          size="icon"
          className="size-11"
          aria-label={t("triggerAria")}
        >
          <Palette aria-hidden="true" />
        </Button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-72 space-y-4">
        <div className="space-y-1">
          <p className="text-sm font-medium">{t("title")}</p>
          <p className="text-xs text-muted-foreground">
            {allowUserSelection ? t("description") : t("colorModeOnlyDescription")}
          </p>
        </div>
        <Separator />
        {/*
          The Theme Preset control is a Proteus demo/development affordance
          (PROTEUS_THEME_PRESET_SELECTOR). A derived/customer product ships one
          configured preset and never shows this — end users still get the
          independent Light / Dark / System control below.
        */}
        {allowUserSelection ? (
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-muted-foreground" htmlFor="theme-preset-select">
              {t("themeLabel")}
            </label>
            <Select
              value={preset}
              onValueChange={(value) => setPreset(value as ThemePreset)}
            >
              <SelectTrigger id="theme-preset-select" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {THEME_PRESETS.map((p) => (
                  <SelectItem key={p} value={p}>
                    <span className="flex items-center gap-2">
                      <PresetSwatch preset={p} />
                      {PRESET_LABELS[p]}
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        ) : null}
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-muted-foreground" htmlFor="color-mode-select">
            {t("colorModeLabel")}
          </label>
          <Select value={theme} onValueChange={setTheme}>
            <SelectTrigger id="color-mode-select" className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="light">{t("colorMode.light")}</SelectItem>
              <SelectItem value="dark">{t("colorMode.dark")}</SelectItem>
              <SelectItem value="system">{t("colorMode.system")}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </PopoverContent>
    </Popover>
  );
}
