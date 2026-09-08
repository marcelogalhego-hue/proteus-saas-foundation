import "server-only";

import { parseProxyCompatMode, type ProxyCompatMode } from "../proxy-compat.js";

/**
 * Server-side reader for the reverse-proxy compatibility mode (ADR-009).
 *
 * OPT-IN and DISABLED BY DEFAULT. Proteus's normal, strict behavior is that
 * the browser `Origin` header reaches the downstream framework untouched. A
 * deployment behind an affected reverse proxy opts in with
 * `PROTEUS_PROXY_COMPAT`; see `packages/config/src/proxy-compat.ts` (the
 * shared rule), `docs/PROXY_COMPATIBILITY.md`, and ADR-009.
 *
 * The accepted-value logic lives in `parseProxyCompatMode` so it is defined
 * once and reused by `apps/web/proxy.ts` too. Validated on first read and
 * cached per process, mirroring `getOAuthEnv()` / `getMailEnv()`.
 */

export type { ProxyCompatMode };

export interface ProxyCompatEnv {
  /** The active compatibility mode, or `null` when none is configured (default). */
  mode: ProxyCompatMode | null;
}

let cached: ProxyCompatEnv | undefined;

export function getProxyCompatEnv(): ProxyCompatEnv {
  if (cached) return cached;
  cached = { mode: parseProxyCompatMode(process.env.PROTEUS_PROXY_COMPAT) };
  return cached;
}
