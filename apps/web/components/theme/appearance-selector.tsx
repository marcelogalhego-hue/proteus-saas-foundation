"use client";

import { useTheme } from "next-themes";
import { useTranslations } from "next-intl";
import { Palette } from "lucide-react";

import {
  Button,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
  Separator,
} from "@proteus/ui";
import {
  FOUNDATION_THEME_PRESET_IDS,
  type ThemePresetDescriptor,
} from "@/components/theme/preset-constants";
import { usePreset, type ThemePreset } from "@/components/theme/preset-provider";

/**
 * Appearance control (docs/design/PROTEUS_DESIGN_SYSTEM.md, Section 18):
 * exposes exactly two independent axes — Theme Preset and Color Mode — as
 * two separate selects in one popover, never a single combined picker.
 * Theme Preset lists the merged Foundation + Product catalogue (Final
 * Preset Contract, `apps/web/lib/theme-presets.ts`) — never Foundation's
 * alone — visually grouped by origin only when a Product has actually
 * registered at least one preset, so the common (Foundation-only) case
 * stays a flat, ungrouped list.
 */

function PresetSwatch({ swatch }: { swatch: ThemePresetDescriptor["swatch"] }) {
  return (
    <span className="inline-flex items-center gap-1" aria-hidden="true">
      <span
        className="size-2.5 rounded-full border border-foreground/15"
        style={{ backgroundColor: swatch.neutral }}
      />
      <span
        className="size-2.5 rounded-full border border-foreground/15"
        style={{ backgroundColor: swatch.accent }}
      />
    </span>
  );
}

function PresetOption({ descriptor }: { descriptor: ThemePresetDescriptor }) {
  return (
    <SelectItem value={descriptor.id}>
      <span className="flex items-center gap-2">
        <PresetSwatch swatch={descriptor.swatch} />
        {descriptor.label}
      </span>
    </SelectItem>
  );
}

export function AppearanceSelector() {
  const { preset, setPreset, allowUserSelection, catalogue } = usePreset();
  const { theme, setTheme } = useTheme();
  const t = useTranslations("appearance");

  const foundationPresets = catalogue.filter((p) => FOUNDATION_THEME_PRESET_IDS.includes(p.id));
  const productPresets = catalogue.filter((p) => !FOUNDATION_THEME_PRESET_IDS.includes(p.id));

  return (
    <Popover>
      <PopoverTrigger asChild>
        <Button
          variant="ghost"
          size="icon"
          className="size-11 text-muted-foreground hover:text-foreground aria-expanded:text-foreground md:size-9"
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
          The Theme Preset control is shown whenever choosing is actually
          meaningful — the product enables the selector affordance
          (PROTEUS_THEME_PRESET_SELECTOR) AND the merged catalogue has more
          than one entry (see usePreset()'s allowUserSelection). A derived/
          customer product that ships exactly one preset (its own, or
          Foundation's single default) never shows this — end users still
          get the independent Light / Dark / System control below.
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
                {productPresets.length > 0 ? (
                  <>
                    <SelectGroup>
                      <SelectLabel>{t("presetGroups.foundation")}</SelectLabel>
                      {foundationPresets.map((p) => (
                        <PresetOption key={p.id} descriptor={p} />
                      ))}
                    </SelectGroup>
                    <SelectGroup>
                      <SelectLabel>{t("presetGroups.product")}</SelectLabel>
                      {productPresets.map((p) => (
                        <PresetOption key={p.id} descriptor={p} />
                      ))}
                    </SelectGroup>
                  </>
                ) : (
                  foundationPresets.map((p) => <PresetOption key={p.id} descriptor={p} />)
                )}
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
