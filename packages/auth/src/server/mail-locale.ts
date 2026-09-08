import "server-only";

import { LOCALE_COOKIE_NAME, resolveLocale, type Locale } from "@proteus/config";

/**
 * Resolves which locale a transactional email should be written in.
 * Deliberately reads the raw `Request` Better Auth hands every mail
 * callback (`{user, url, token}`, `request?: Request`) rather than
 * `next/headers` — `packages/auth` stays framework-agnostic this way, the
 * same reason `getAuthenticatedActor()` takes `Headers` as a parameter
 * instead of importing Next.js APIs itself (see packages/auth/AGENTS.md).
 * Uses the same cookie name and the same `resolveLocale()` order
 * (persisted preference → cookie → Accept-Language → default) apps/web's
 * `i18n/request.ts` uses, from `@proteus/config` — see docs/I18N.md.
 */
export function resolveMailLocale(request: Request | undefined): Locale {
  const cookieHeader = request?.headers.get("cookie");
  const cookieValue = cookieHeader ? parseCookie(cookieHeader, LOCALE_COOKIE_NAME) : undefined;

  return resolveLocale({
    cookieValue,
    acceptLanguageHeader: request?.headers.get("accept-language"),
  });
}

function parseCookie(cookieHeader: string, name: string): string | undefined {
  for (const part of cookieHeader.split(";")) {
    const [rawKey, ...rawValue] = part.trim().split("=");
    if (rawKey === name) return decodeURIComponent(rawValue.join("="));
  }
  return undefined;
}
