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
};

const PresetContext = createContext<PresetContextValue | null>(null);

export function PresetProvider({ children }: { children: ReactNode }) {
  const [preset, setPresetState] = useState<ThemePreset>(DEFAULT_THEME_PRESET);

  useEffect(() => {
    // One-time, hydration-safe sync from a client-only source
    // (localStorage) into React state, mirroring next-themes' own
    // `useTheme()` pattern. The document's `data-theme` attribute is
    // already correct pre-hydration via the blocking script in
    // app/layout.tsx; this only corrects the value this context exposes to
    // consumers (e.g. the appearance selector's displayed selection) after
    // mount.
    const stored = window.localStorage.getItem(PRESET_STORAGE_KEY);
    if (isThemePreset(stored)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setPresetState(stored);
    }
  }, []);

  const setPreset = useCallback((next: ThemePreset) => {
    setPresetState(next);
    window.localStorage.setItem(PRESET_STORAGE_KEY, next);
    document.documentElement.setAttribute("data-theme", next);
  }, []);

  return (
    <PresetContext.Provider value={{ preset, setPreset }}>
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
