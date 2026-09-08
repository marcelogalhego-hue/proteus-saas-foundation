import "server-only";

/**
 * Tenant resolution and `TenantContext` boundary (ADR-002, ADR-003, ADR-011).
 *
 * Public surface:
 *  - `resolveTenantContext(headers)` / `resolveTenantContextForActor(actor, selector)`
 *    — the fail-closed resolution pipeline; returns `{ ok, context }` or
 *    `{ ok: false, reason }`, never a partial or best-effort context.
 *  - `validateTenantSelection({ actor, tenantId })` — the check the server-side
 *    tenant-selection operation runs before writing the active-tenant cookie.
 *  - `provisionTenant(...)` — minimal tenant + owner-membership provisioning
 *    (via `SystemDataAccess`).
 *  - `TenantContext` (type) — opaque, immutable; only this package can mint one.
 *  - `TenantDenyReason` / `TENANT_DENY_REASONS` — stable deny codes.
 *  - `ACTIVE_TENANT_COOKIE_NAME` — the first-party candidate carrier.
 *
 * Dependency direction (ADR-011 §11): `tenancy -> { database, auth }`, one-way.
 * `@proteus/auth` and `@proteus/database` never import `@proteus/tenancy`.
 * Membership is association only — authorization is future `@proteus/access` work.
 */

export type { TenantContext } from "./context.js";

export { resolveTenantContext } from "./http.js";

export {
  resolveTenantContextForActor,
  resolveTenantContextForRequest,
  readActiveTenantCandidate,
  validateTenantSelection,
  ACTIVE_TENANT_COOKIE_NAME,
  type TenantResolution,
  type TenantSelector,
} from "./resolve.js";

export {
  provisionTenant,
  InvalidTenantSlugError,
  type ProvisionTenantInput,
  type ProvisionedTenant,
} from "./provision.js";

export { TENANT_DENY_REASONS, type TenantDenyReason } from "./reason-codes.js";

export type { SystemOperationContext } from "@proteus/database/system";
