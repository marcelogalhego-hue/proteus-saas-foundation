import { getAuthenticatedActor } from "@proteus/auth/server";

import {
  resolveTenantContextForRequest,
  type TenantResolution,
  type TenantSelector,
} from "./resolve.js";

/**
 * HTTP entrypoint (ADR-011 §18). The only place tenancy touches
 * `@proteus/auth` — a one-way `tenancy -> auth` dependency, through the neutral
 * `getAuthenticatedActor` facade (ADR-004). It establishes the authenticated
 * actor from the request `Headers`, then delegates to the pure core in
 * `./resolve.ts`, which reads the `proteus_active_tenant` cookie as the
 * CANDIDATE and revalidates it every request (a forged/stale cookie fails
 * closed).
 *
 * An explicit `selector` overrides the cookie. Route-, subdomain- and
 * API-header-based selection are NOT implemented in v1 (ADR-011 §3 — documented
 * as future selector mechanisms).
 */
export async function resolveTenantContext(
  headers: Headers,
  selector?: TenantSelector,
): Promise<TenantResolution> {
  const result = await getAuthenticatedActor(headers);
  return resolveTenantContextForRequest({
    actor: result ? { userId: result.user.id } : null,
    cookieHeader: headers.get("cookie"),
    selector,
  });
}
