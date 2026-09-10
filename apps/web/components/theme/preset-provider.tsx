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
  THEME_PRESETS,
  isThemePreset,
  type ThemePreset,
} from "@/components/theme/preset-constants";

export { THEME_PRESETS, DEFAULT_THEME_PRESET };
export type { ThemePreset };

/**
 * Theme Preset axis — independent from Color Mode (color-mode-provider.tsx).
 * Five official Proteus presets (docs/design/PROTEUS_DESIGN_SYSTEM.md,
 * Section 5). `slate` is the default. This is a small, purpose-built
 * context rather than next-themes: presets have no "system" resolution
 * concept, so the extra machinery next-themes provides isn't needed here —
 * nesting a second next-themes provider would also shadow the first one's
 * `useTheme()` context, which is why the two axes use two different,
 * independent mechanisms instead of one library twice.
 */

type PresetContextValue = {
  preset: ThemePreset;
  setPreset: (preset: ThemePreset) => void;
  /**
   * Whether the end user may change the preset (i.e. the interactive selector is
   * shown). False in a derived/customer product — it ships ONE configured
   * preset. The Appearance Selector reads this to hide the Theme control.
   */
  allowUserSelection: boolean;
};

const PresetContext = createContext<PresetContextValue | null>(null);

export function PresetProvider({
  preset: configuredPreset = DEFAULT_THEME_PRESET,
  allowUserSelection = false,
  children,
}: {
  /** The product's configured preset (`PROTEUS_THEME_PRESET`, already validated). */
  preset?: ThemePreset;
  allowUserSelection?: boolean;
  children: ReactNode;
}) {
  const [preset, setPresetState] = useState<ThemePreset>(configuredPreset);

  useEffect(() => {
    // Only a product that shows the selector reads a client-stored choice.
    // A customer product ignores localStorage entirely and stays on its one
    // configured preset (the blocking script in app/layout.tsx does the same).
    if (!allowUserSelection) return;
    const stored = window.localStorage.getItem(PRESET_STORAGE_KEY);
    if (isThemePreset(stored)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPresetState(stored);
    }
  }, [allowUserSelection]);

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
    <PresetContext.Provider value={{ preset, setPreset, allowUserSelection }}>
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
