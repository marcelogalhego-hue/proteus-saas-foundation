/**
 * Reverse-proxy Origin compatibility primitives (ADR-009) — the single,
 * shared, framework-agnostic implementation.
 *
 * This module is client-safe: no `import "server-only"`, no `process.env`, no
 * Next.js import. It lives in `@proteus/config` (alongside `resolveLocale`)
 * precisely so that BOTH ingress guards reuse the exact same normalization
 * rule, with no second copy:
 *
 * - `packages/auth`'s route-handler adapter (`handlers.ts`) — the Better Auth
 *   API path (`/api/auth/*`); wraps the request before Better Auth's own
 *   trusted-origin check runs.
 * - `apps/web`'s `proxy.ts` (Next.js Proxy, formerly "middleware") — every
 *   other app-route request, including Next.js Server Actions, before Next's
 *   own Server Action CSRF/origin check runs.
 *
 * WHAT IT DOES. When (and only when) `mode === "cyberpanel-ols"`, and only for
 * a request whose `Origin` header value is N >= 2 members that are all
 * byte-identical AND each a valid serialized http(s) origin, it collapses that
 * to the single genuine value. The downstream framework then runs its NORMAL
 * origin validation on that value.
 *
 * WHAT IT IS NOT. It makes no trust decision: it never reads, adds to, or
 * bypasses any trusted-origin / allowed-origin list; never rewrites one origin
 * to a different one; never removes `Origin`; never invents a value; never
 * hardcodes a hostname; never touches CSRF handling, `Referer`,
 * `X-Forwarded-Proto`, or any other header. Every input that is not an exact
 * identical-duplicate of one valid origin is passed through UNMODIFIED, so the
 * downstream check rejects it exactly as it does today. Trusted-origin
 * validation stays entirely with Better Auth (API path) and Next.js (Server
 * Action path).
 *
 * SCOPE. The parser is `Origin`-specific: a serialized origin contains no
 * comma and no whitespace, so splitting the `Origin` header value on "," is
 * unambiguous FOR THIS HEADER ONLY. This is not, and must not become, a
 * generic HTTP-header de-duplicator. A different proxy defect gets a new named
 * `PROTEUS_PROXY_COMPAT` mode with its own analysis and tests.
 */

/** The set of recognized compatibility modes. */
export type ProxyCompatMode = "cyberpanel-ols";

const KNOWN_MODES: readonly ProxyCompatMode[] = ["cyberpanel-ols"];

/**
 * Parses the raw `PROTEUS_PROXY_COMPAT` value. Unset/empty (after trimming) ->
 * `null` (disabled, the default). A recognized mode -> that mode. Any other
 * non-empty value -> throws, so a real misconfiguration fails loudly instead
 * of silently doing nothing. Both `getProxyCompatEnv()` (server) and
 * `apps/web`'s `proxy.ts` call this so the accepted-value logic is defined
 * once.
 */
export function parseProxyCompatMode(raw: string | null | undefined): ProxyCompatMode | null {
  const value = raw?.trim();
  if (!value) return null;

  if (!(KNOWN_MODES as readonly string[]).includes(value)) {
    throw new Error(
      `PROTEUS_PROXY_COMPAT is set to "${value}", which is not a recognized proxy compatibility mode. ` +
        `Leave it unset to disable (the default), or set it to one of: ${KNOWN_MODES.join(", ")}. ` +
        `See docs/PROXY_COMPATIBILITY.md.`,
    );
  }

  return value as ProxyCompatMode;
}

/**
 * True if `value` contains any ASCII whitespace/C0 control (code point <=
 * 0x20) or DEL/C1 control (0x7F..0x9F). A serialized origin has none of these;
 * their presence means the value is not one we can safely collapse.
 */
function hasControlOrWhitespace(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x20 || (code >= 0x7f && code <= 0x9f)) return true;
  }
  return false;
}

/**
 * Strict RFC 6454 serialized-origin check: an ASCII, absolute http(s) URL
 * that is nothing more than scheme + host + optional non-default port. Any
 * drift (trailing "/", explicit default port, case, userinfo, path, query,
 * fragment, IDN/punycode canonicalization, control chars, "null") fails, so a
 * value we cannot be certain about is left for the downstream check to reject.
 */
export function isValidSerializedOrigin(value: string): boolean {
  if (value.length === 0 || value.length > 4096) return false;
  if (hasControlOrWhitespace(value)) return false;

  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") return false;
  if (url.username !== "" || url.password !== "") return false;
  if (url.pathname !== "" && url.pathname !== "/") return false;
  if (url.search !== "" || url.hash !== "") return false;

  // `new URL("https://h").origin` re-serializes to "https://h" (no trailing
  // slash, default ports dropped, host lower-cased/punycoded). If that is not
  // byte-identical to the input, the input was not a clean serialized origin.
  return url.origin === value;
}

/**
 * The pure normalization rule. Returns the single genuine origin ONLY when
 * `value` is N >= 2 members that, after trimming optional whitespace around
 * the "," separators, are all byte-identical AND each is a valid serialized
 * http(s) origin. Returns `null` for every other case (single value, mixed
 * values, an empty member, a malformed member, a non-http(s) scheme).
 */
export function normalizeDuplicatedOrigin(value: string): string | null {
  if (!value.includes(",")) return null;

  const members = value.split(",").map((member) => member.trim());
  if (members.length < 2) return null;
  if (members.some((member) => member === "")) return null;

  const first = members[0] as string;
  if (!members.every((member) => member === first)) return null;
  if (!isValidSerializedOrigin(first)) return null;

  return first;
}

/**
 * The shared decision used by both ingress guards. Given the raw `Origin`
 * header value a request arrived with and the active mode, returns:
 *
 * - the single genuine origin the header should be replaced with, or
 * - `null` when the header must be left exactly as-is: mode disabled, no
 *   `Origin`, a single value, or any fail-closed case (mixed / malformed /
 *   empty member / non-http(s)).
 */
export function resolveCompatOrigin(
  rawOrigin: string | null,
  mode: ProxyCompatMode | null,
): string | null {
  if (mode !== "cyberpanel-ols") return null;
  if (rawOrigin === null) return null;

  const normalized = normalizeDuplicatedOrigin(rawOrigin);
  if (normalized === null || normalized === rawOrigin) return null;

  return normalized;
}

/**
 * Applies the compatibility layer to an inbound `Request` (the Better Auth API
 * path). Returns the same `request` reference unless the `Origin` header is a
 * clean identical duplicate, in which case it returns a new `Request`
 * identical to `request` except its `Origin` header is the single genuine
 * value.
 *
 * The wrapped request is rebuilt from `request.url` plus an explicit init
 * (method, headers, body stream, signal, redirect) rather than with
 * `new Request(request, { headers })`. Passing the Request object itself as
 * input only works when it is an instance of this realm's global `Request`
 * class. Under `next start` on Node 24 the inbound request comes from a
 * different fetch implementation, and the global constructor then throws
 * ("Cannot read private member #state ..."), which turned every
 * compat-normalized POST into an HTTP 500. Reading the public accessors
 * (`url`, `method`, `headers`, `body`, `signal`, `redirect`) works for any
 * spec-shaped Request. The body stream is transferred without being read, and
 * the method, URL and all other headers are preserved.
 */
export function normalizeProxyCompatRequest(
  request: Request,
  mode: ProxyCompatMode | null,
): Request {
  const replacement = resolveCompatOrigin(request.headers.get("origin"), mode);
  if (replacement === null) return request;

  const headers = new Headers(request.headers);
  headers.set("origin", replacement);
  const hasBody = request.method !== "GET" && request.method !== "HEAD";
  return new Request(request.url, {
    method: request.method,
    headers,
    body: hasBody ? request.body : null,
    // Required by undici whenever `body` is a ReadableStream.
    ...(hasBody && request.body ? { duplex: "half" } : {}),
    signal: request.signal,
    redirect: request.redirect,
  } as RequestInit);
}
