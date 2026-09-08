import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

import { parseProxyCompatMode, resolveCompatOrigin } from "@proteus/config";

/**
 * ADR-009 reverse-proxy Origin compatibility — the SECOND ingress path.
 *
 * `packages/auth`'s route-handler adapter already normalizes a duplicated
 * `Origin` header for `/api/auth/*` before Better Auth's own trusted-origin
 * check. Every OTHER app-route request — in particular Next.js Server Actions,
 * which POST to their own page URL, never to `/api/*` — is validated by
 * Next.js itself in `next/dist/server/app-render/action-handler.js`, which
 * does `new URL(req.headers.origin)`. When an affected proxy (CyberPanel's
 * custom OpenLiteSpeed build) has duplicated the header, that value is
 * `"https://host, https://host"`, `new URL()` throws `ERR_INVALID_URL`, and
 * the action fails with a generic HTTP 500 error screen.
 *
 * This Proxy collapses an exact byte-identical duplicate of the genuine
 * `Origin` back to one value BEFORE Next.js's Server Action CSRF/origin check
 * runs — using the SAME shared rule as the Better Auth path
 * (`@proteus/config`'s `resolveCompatOrigin`), with no second algorithm.
 *
 * Security invariants (identical to the Better Auth path, ADR-009):
 * - Opt-in via `PROTEUS_PROXY_COMPAT=cyberpanel-ols`; disabled by default —
 *   with no value, this Proxy is a pure pass-through (`NextResponse.next()`).
 * - Only N >= 2 byte-identical, individually valid serialized http(s) origins
 *   collapse. Mixed / malformed / empty / non-http(s) / single values are
 *   forwarded UNCHANGED, so Next.js still rejects them normally.
 * - No trust decision here: Next.js remains solely responsible for Server
 *   Action CSRF/origin validation (and `serverActions.allowedOrigins`). No
 *   hostname is hardcoded; `Origin` is never removed; no other header
 *   (`X-Forwarded-Proto`, `Referer`, ...) is touched.
 *
 * Runtime: Next 16 Proxy files default to the Node.js runtime and cannot set
 * `runtime`, so `process.env.PROTEUS_PROXY_COMPAT` is a normal runtime read.
 * It is read once at module load, matching `packages/auth`'s handler adapter.
 */
const proxyCompatMode = parseProxyCompatMode(process.env.PROTEUS_PROXY_COMPAT);

export function proxy(request: NextRequest): NextResponse {
  const replacement = resolveCompatOrigin(request.headers.get("origin"), proxyCompatMode);
  if (replacement === null) {
    return NextResponse.next();
  }

  const headers = new Headers(request.headers);
  headers.set("origin", replacement);
  return NextResponse.next({ request: { headers } });
}

export const config = {
  // App routes only. Server Actions POST to their own page URL, never under
  // `/api`, so `/api/*` (incl. `/api/auth/*`, which keeps its own ADR-009
  // guard in `packages/auth`) is excluded, as are static assets and image
  // optimization. Matcher values must be static string literals.
  matcher: ["/((?!api|_next/static|_next/image|favicon.ico).*)"],
};
