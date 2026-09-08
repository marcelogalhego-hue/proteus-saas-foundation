/**
 * Shared locale constants — safe anywhere, including client bundles (no
 * secret, no server-only concern). Lives here rather than in `apps/web`
 * because `packages/auth` needs the same cookie name/locale list to
 * localize transactional emails (see `packages/auth/AGENTS.md`'s
 * "Internationalization" section) and packages never depend on apps
 * (root `AGENTS.md`). This is the one place both sides read from.
 */

/** en-US is canonical/default; pt-BR is the initial secondary locale. */
export const SUPPORTED_LOCALES = ["en-US", "pt-BR"] as const;

export type Locale = (typeof SUPPORTED_LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en-US";

/** Cookie both apps/web's request-locale resolution and packages/auth's email-locale resolution read. */
export const LOCALE_COOKIE_NAME = "proteus_locale";

export function isSupportedLocale(value: string | null | undefined): value is Locale {
  return !!value && (SUPPORTED_LOCALES as readonly string[]).includes(value);
}

/**
 * Locale resolution order (see docs/I18N.md): a persisted user preference
 * (no such preference exists yet — no Tenant/account-preference model, see
 * root AGENTS.md — so this step is a deliberate no-op today, not an
 * omission) → the locale cookie → the browser's `Accept-Language` → the
 * default locale.
 *
 * Pure and framework-agnostic on purpose: callers (`apps/web`'s
 * `i18n/request.ts` via `next/headers`, `packages/auth`'s email-locale
 * resolver via the raw `Request` Better Auth hands its callbacks) each
 * extract the raw cookie/header *values* using whatever APIs they have
 * available, then hand them to this one shared function — so the matching
 * logic itself is never duplicated.
 */
export function resolveLocale(input: {
  /** A future persisted preference, once one exists. Always `undefined` today. */
  persistedPreference?: string | null;
  cookieValue?: string | null;
  acceptLanguageHeader?: string | null;
}): Locale {
  if (isSupportedLocale(input.persistedPreference)) return input.persistedPreference;
  if (isSupportedLocale(input.cookieValue)) return input.cookieValue;

  const header = input.acceptLanguageHeader;
  if (header) {
    // Minimal, dependency-free Accept-Language parsing: split on ",",
    // strip any ";q=" weight, and take the first supported match in the
    // browser's stated preference order. Two supported locales don't
    // justify pulling in a full BCP-47 negotiation library.
    const requested = header
      .split(",")
      .map((part) => part.split(";")[0]?.trim())
      .filter((tag): tag is string => !!tag);

    for (const tag of requested) {
      const exact = SUPPORTED_LOCALES.find((locale) => locale.toLowerCase() === tag.toLowerCase());
      if (exact) return exact;

      // "pt" (no region) should still match "pt-BR"; "en" should match "en-US".
      const language = tag.split("-")[0]?.toLowerCase();
      const languageMatch = SUPPORTED_LOCALES.find(
        (locale) => locale.split("-")[0]?.toLowerCase() === language,
      );
      if (languageMatch) return languageMatch;
    }
  }

  return DEFAULT_LOCALE;
}
