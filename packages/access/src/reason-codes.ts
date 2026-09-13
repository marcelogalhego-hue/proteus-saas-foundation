/**
 * Stable machine reason codes for an Access decision (ADR-005, ADR-012 §3).
 * Access owns ONLY these — Auth and Tenancy failures (`NOT_AUTHENTICATED`,
 * `NOT_A_TENANT_MEMBER`, `TENANT_INACTIVE`, …) are never Access reasons;
 * Access receives an already-validated `AuthenticatedActor` + `TenantContext`.
 *
 * Codes are safe to return to a client (no sensitive detail). Full detail
 * (matched roles, tenant, correlation id) goes to the structured audit log.
 */

export const ACCESS_ALLOW_REASONS = Object.freeze([
  /** An assigned role has `grantsAllInTenant` (the built-in OWNER). */
  "OWNER_ROLE",
  /** The requested permission is in the union of the actor's role permissions. */
  "ROLE_PERMISSION",
  /**
   * The actor is the installation's Platform Admin, currently 2FA-verified
   * (Platform Admin Semantics v1) — a global superuser override, independent
   * of any Role/RoleAssignment/TenantMembership in this tenant. Never a
   * "matched role" — `matchedRoleKeys` is always empty for this reason.
   */
  "PLATFORM_ADMIN_OVERRIDE",
] as const);

export const ACCESS_DENY_REASONS = Object.freeze([
  /** The actor holds no role assignment in this tenant at all. */
  "NO_ROLE_ASSIGNMENT",
  /** The actor has role(s), but none grants the requested permission. */
  "PERMISSION_NOT_GRANTED",
  /**
   * The requested permission id is not in the active registry/catalog. In
   * development/test `authorize()` throws `AccessError` instead; in production
   * it fails closed to this deny + a loud audit line (ADR-012 §7).
   */
  "UNREGISTERED_PERMISSION",
  /** An unexpected error occurred while evaluating — fail closed + audit. */
  "ACCESS_EVALUATION_ERROR",
] as const);

/**
 * Reserved for the FUTURE contextual-policy / ABAC stage (ADR-012 §14). Never
 * emitted in v1. A policy may only downgrade an RBAC ALLOW to one of these —
 * it can never manufacture an ALLOW.
 */
export const ACCESS_RESERVED_POLICY_DENY_REASONS = Object.freeze([
  "POLICY_DENIED",
  "RESOURCE_SCOPE_DENIED",
] as const);

export type AccessAllowReason = (typeof ACCESS_ALLOW_REASONS)[number];
export type AccessDenyReason = (typeof ACCESS_DENY_REASONS)[number];

export type AccessDecision =
  | { readonly allowed: true; readonly reason: AccessAllowReason; readonly matchedRoleKeys: readonly string[] }
  | { readonly allowed: false; readonly reason: AccessDenyReason };
