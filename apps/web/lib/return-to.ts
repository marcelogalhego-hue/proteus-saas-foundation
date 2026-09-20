/**
 * Canonical post-authentication continuation (`?returnTo=`). A `returnTo`
 * value is a SAME-ORIGIN, app-relative path — never a URL — so the
 * continuation can never become an open redirect. It is the only state that
 * carries a user through login → signup → email verification → 2FA → OAuth
 * back to where they were going (e.g. `/invite/<token>`); there is no
 * Product-owned temporary state, cookie, or session field.
 *
 * Pure (no imports) so it is loadable from Server Components, Client
 * Components, and `node:test`.
 */

export const RETURN_TO_PARAM = "returnTo";

const MAX_LENGTH = 512;
const FORBIDDEN = /[\u0000-\u001f\u007f\\]/;

/**
 * `value` if (and only if) it is a safe app-relative path, else `null`.
 * Rejects: non-strings/arrays, anything not starting with a single `/`
 * (`//host`, `/\host`, `https://…`, `javascript:…`), control characters,
 * backslashes, and anything the URL parser resolves off-origin.
 */
export function safeReturnTo(value: unknown): string | null {
  if (typeof value !== "string") return null;
  if (value.length === 0 || value.length > MAX_LENGTH) return null;
  if (value[0] !== "/" || value[1] === "/") return null;
  if (FORBIDDEN.test(value)) return null;
  try {
    const probe = new URL(value, "http://proteus.invalid");
    if (probe.origin !== "http://proteus.invalid") return null;
  } catch {
    return null;
  }
  return value;
}

/** `path` with `returnTo` (when safe) and any extra params appended as a query string. */
export function withReturnTo(
  path: string,
  returnTo: string | null | undefined,
  extra: Record<string, string | null | undefined> = {},
): string {
  const params = new URLSearchParams();
  const safe = safeReturnTo(returnTo);
  if (safe) params.set(RETURN_TO_PARAM, safe);
  for (const [key, value] of Object.entries(extra)) {
    if (value) params.set(key, value);
  }
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

/** Where to send a user who has just finished authenticating. */
export function postAuthDestination(returnTo: string | null | undefined): string {
  return safeReturnTo(returnTo) ?? "/";
}
