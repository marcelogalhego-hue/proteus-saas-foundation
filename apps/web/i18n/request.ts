import { cookies, headers } from "next/headers";
import { getRequestConfig } from "next-intl/server";
import { LOCALE_COOKIE_NAME, resolveLocale } from "@proteus/config";

/**
 * next-intl's "without i18n routing" setup (see docs/I18N.md) — no
 * `[locale]` segment, no middleware, existing routes (`/login`,
 * `/account/security`, …) stay exactly as they are. This file is the one
 * seam next-intl requires: it resolves the current request's locale and
 * loads that locale's message catalog. Resolution order is
 * `resolveLocale()`'s (packages/config) — persisted preference (not
 * available yet) → cookie → `Accept-Language` → default.
 */
export default getRequestConfig(async () => {
  const [cookieStore, headerList] = await Promise.all([cookies(), headers()]);

  const locale = resolveLocale({
    cookieValue: cookieStore.get(LOCALE_COOKIE_NAME)?.value,
    acceptLanguageHeader: headerList.get("accept-language"),
  });

  const messages = (await import(`../messages/${locale}.json`)).default;

  return { locale, messages };
});
