/**
 * Stable machine reason codes for a denied tenant resolution (ADR-003, ADR-011
 * §18). Every failure in the pipeline returns exactly one of these — never a
 * partial context, never a raw error, never a fallback to another tenant.
 *
 * These are safe to return to a client (they carry no sensitive detail); the
 * full context goes to the structured audit log.
 */
export const TENANT_DENY_REASONS = Object.freeze([
  /** No authenticated session on the request. */
  "NOT_AUTHENTICATED",
  /** The candidate tenant selector was syntactically invalid (not a UUID). */
  "INVALID_TENANT_SELECTOR",
  /** The authenticated actor has zero ACTIVE memberships and gave no selector. */
  "NO_TENANT_MEMBERSHIP",
  /** The actor has 2+ ACTIVE memberships and gave no selector — never guessed. */
  "TENANT_SELECTION_REQUIRED",
  /** The selected/candidate tenant does not exist. */
  "TENANT_NOT_FOUND",
  /** The tenant exists but is not ACTIVE (PENDING / SUSPENDED / ARCHIVED). */
  "TENANT_INACTIVE",
  /** No ACTIVE membership links this actor to the (valid, active) tenant. */
  "NOT_A_TENANT_MEMBER",
  /** An unexpected error occurred during resolution — fail closed + audit. */
  "RESOLUTION_ERROR",
] as const);

export type TenantDenyReason = (typeof TENANT_DENY_REASONS)[number];
