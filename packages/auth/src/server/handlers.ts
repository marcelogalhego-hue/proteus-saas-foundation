import "server-only";

import { toNextJsHandler } from "better-auth/next-js";
import { getProxyCompatEnv } from "@proteus/config/server";
import { auth } from "./auth.js";
import { normalizeProxyCompatRequest } from "./proxy-compat.js";

/**
 * Next.js route handler adapter, re-exported so `apps/web` never imports
 * `better-auth/next-js` (or `better-auth` at all) itself. The app mounts
 * these at `app/api/auth/[...all]/route.ts` by re-exporting from
 * `@proteus/auth/server` — see that file for the one-line proof.
 *
 * This adapter is also the one place a Proteus-owned reverse-proxy
 * compatibility layer runs (ADR-009), BEFORE Better Auth sees the request.
 * It is opt-in (`PROTEUS_PROXY_COMPAT`, read once here, cached per process
 * like every other `getXEnv()`), disabled by default, and — when enabled —
 * only ever collapses an exact byte-identical duplicate of the genuine
 * `Origin` header that an affected proxy produced. It never touches Better
 * Auth's config, internals, `trustedOrigins`, or CSRF handling; Better Auth
 * still performs its normal origin validation on whatever it receives. See
 * `proxy-compat.ts` and `docs/PROXY_COMPATIBILITY.md`.
 */
const proxyCompatMode = getProxyCompatEnv().mode;

const baseHandler = toNextJsHandler(auth);

/**
 * GET /api/auth/* — Better Auth never runs its origin/CSRF check for GET, so
 * this is a straight pass-through to the underlying handler.
 */
export const GET = baseHandler.GET;

/**
 * POST /api/auth/* — every state-changing auth request. With no compatibility
 * mode configured, `normalizeProxyCompatRequest` returns the request
 * unchanged (identity) and behavior is byte-for-byte what it is today.
 */
export const POST = (request: Request): Promise<Response> =>
  baseHandler.POST(normalizeProxyCompatRequest(request, proxyCompatMode));
