"use server";

import { cookies } from "next/headers";
import { isSupportedLocale, LOCALE_COOKIE_NAME, type Locale } from "@proteus/config";

const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

/**
 * The one place `apps/web` writes the locale cookie — called by
 * `components/shell/language-switcher.tsx`. Validates against
 * `SUPPORTED_LOCALES` server-side rather than trusting the client value
 * outright, even though it's not a security boundary (worst case of a bad
 * value is falling back to the default locale, not a privilege issue).
 */
export async function setLocale(locale: Locale): Promise<void> {
  if (!isSupportedLocale(locale)) return;

  const cookieStore = await cookies();
  cookieStore.set(LOCALE_COOKIE_NAME, locale, {
    maxAge: ONE_YEAR_SECONDS,
    path: "/",
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
  });
}
