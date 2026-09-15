"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";

import {
  DEFAULT_THEME_PRESET,
  PRESET_STORAGE_KEY,
  canSelectPreset,
  isThemePreset,
  type ThemePreset,
  type ThemePresetDescriptor,
} from "@/components/theme/preset-constants";

export { DEFAULT_THEME_PRESET };
export type { ThemePreset, ThemePresetDescriptor };

/**
 * Theme Preset axis — independent from Color Mode (color-mode-provider.tsx).
 * The Final Preset Contract: the available catalogue is Foundation's own
 * presets PLUS whatever a product registers (`apps/web/lib/theme-presets.ts`)
 * — `catalogue` below is that already-merged list, computed server-side and
 * handed down as a prop so the client never needs its own composition logic.
 * This is a small, purpose-built context rather than next-themes: presets
 * have no "system" resolution concept, so the extra machinery next-themes
 * provides isn't needed here — nesting a second next-themes provider would
 * also shadow the first one's `useTheme()` context, which is why the two
 * axes use two different, independent mechanisms instead of one library
 * twice.
 */

type PresetContextValue = {
  preset: ThemePreset;
  setPreset: (preset: ThemePreset) => void;
  /** The merged (Foundation + Product) catalogue — every selectable preset, in order. */
  catalogue: readonly ThemePresetDescriptor[];
  /**
   * Whether choosing a preset is actually meaningful right now — the product
   * enables the interactive selector affordance (`PROTEUS_THEME_PRESET_SELECTOR`)
   * AND the merged catalogue has more than one entry. False in a derived/
   * customer product (it ships ONE configured preset) OR whenever the
   * available catalogue itself has only one entry — showing a one-option
   * selector is pure noise, never a real choice. A Product registering a
   * PREFERRED/default preset never affects this flag by itself — only the
   * actual available COUNT does. The Appearance Selector reads this single
   * flag to decide whether to render the Theme control at all.
   */
  allowUserSelection: boolean;
};

const PresetContext = createContext<PresetContextValue | null>(null);

export function PresetProvider({
  preset: configuredPreset = DEFAULT_THEME_PRESET,
  allowUserSelection: presetSelectorEnabled = false,
  catalogue,
  children,
}: {
  /** The already-resolved active preset (persisted > Product default > Foundation default — `app/layout.tsx` resolves this server-side). */
  preset?: ThemePreset;
  /** `PROTEUS_THEME_PRESET_SELECTOR` — the product's own opt-in for showing the affordance at all. Combined below with the actual catalogue size to produce the context's `allowUserSelection`. */
  allowUserSelection?: boolean;
  /** The merged Foundation + Product catalogue (`apps/web/lib/theme-presets.ts`). */
  catalogue: readonly ThemePresetDescriptor[];
  children: ReactNode;
}) {
  const [preset, setPresetState] = useState<ThemePreset>(configuredPreset);
  const allowUserSelection = canSelectPreset(presetSelectorEnabled, catalogue.length);

  useEffect(() => {
    // Only when choosing is actually meaningful do we read a client-stored
    // choice. Otherwise localStorage is ignored entirely and the product
    // stays on its active preset (the blocking script in app/layout.tsx
    // does the same). A stored id that is no longer in the catalogue (a
    // retired Foundation preset, or a Product preset that was un-registered)
    // falls back safely — isThemePreset() simply rejects it.
    if (!allowUserSelection) return;
    const stored = window.localStorage.getItem(PRESET_STORAGE_KEY);
    if (isThemePreset(stored, catalogue.map((p) => p.id))) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPresetState(stored);
    }
  }, [allowUserSelection, catalogue]);

  const setPreset = useCallback(
    (next: ThemePreset) => {
      if (!allowUserSelection) return;
      setPresetState(next);
      window.localStorage.setItem(PRESET_STORAGE_KEY, next);
      document.documentElement.setAttribute("data-theme", next);
    },
    [allowUserSelection],
  );

  return (
    <PresetContext.Provider value={{ preset, setPreset, catalogue, allowUserSelection }}>
      {children}
    </PresetContext.Provider>
  );
}

export function usePreset() {
  const ctx = useContext(PresetContext);
  if (!ctx) {
    throw new Error("usePreset must be used within a PresetProvider");
  }
  return ctx;
}
