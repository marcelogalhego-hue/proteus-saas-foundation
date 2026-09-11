/**
 * Validate that `value` is an absolute `http:`/`https:` URL and return its
 * normalized origin (`scheme://host[:port]`, no path, no trailing slash, no
 * query/hash). This is the EXACT form Better Auth's own `trustedOrigins`
 * matcher compares an `http(s)` entry against
 * (`pattern === new URL(candidate).origin` — see `better-auth`'s
 * `matchesOriginPattern`), so it is the correct value to put in
 * `trustedOrigins` — not the raw configured URL, which may carry a path.
 *
 * Client-safe (no `server-only`, no env read) so it can be unit-tested
 * directly and reused wherever the shape needs checking, mirroring
 * `parseProxyCompatMode` in `./proxy-compat.ts`. `@proteus/config/server`'s
 * `getAuthEnv()` is the only caller that reads `BETTER_AUTH_URL` itself.
 *
 * Rejects a relative value, a non-URL string, and any non-http(s) scheme
 * (`ftp:`, `mailto:`, a bare host with no scheme, …) — Better Auth's origin
 * check is meaningless for anything else, and a misconfigured `BETTER_AUTH_URL`
 * should fail loudly at startup rather than silently produce a `trustedOrigins`
 * entry that can never match a real browser `Origin` header. (A reverse proxy
 * that *duplicates* an otherwise well-formed `Origin` header is a separate,
 * already-solved failure mode — ADR-009's `PROTEUS_PROXY_COMPAT`, not this
 * validation; see `docs/PROXY_COMPATIBILITY.md`.)
 */
export function normalizeAuthOrigin(value: string, envVarName = "BETTER_AUTH_URL"): string {
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(
      `${envVarName} must be an absolute URL including its scheme (e.g. "https://app.example.com") — got "${value}".`,
    );
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`${envVarName} must use http:// or https:// — got "${value}".`);
  }
  return parsed.origin;
}
