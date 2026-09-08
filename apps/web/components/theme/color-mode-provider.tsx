"use client";

import { ThemeProvider as NextThemesProvider } from "next-themes";
import type { ReactNode } from "react";

/**
 * Color Mode axis (light/dark/system) — independent from Theme Preset
 * (see preset-provider.tsx). Uses next-themes for the well-tested
 * system-preference + no-flash handling; sets the `dark` class on <html>,
 * matching shadcn's `@custom-variant dark` selector in globals.css.
 */
export function ColorModeProvider({ children }: { children: ReactNode }) {
  return (
    <NextThemesProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      storageKey="proteus-color-mode"
      disableTransitionOnChange
    >
      {children}
    </NextThemesProvider>
  );
}
