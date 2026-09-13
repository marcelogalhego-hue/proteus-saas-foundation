import { mintTenantScope, type TenantScope } from "@proteus/database/tenancy";

/**
 * `TenantContext` (ADR-003, ADR-011 §5) — the immutable, opaque value that
 * proves "this operation runs inside exactly one explicitly-resolved Tenant".
 *
 * It extends `@proteus/database`'s branded `TenantScope`, so it can be handed
 * directly to any tenant-bound repository factory. Feature/app code holds and
 * passes it but cannot construct a trusted one: it is minted ONLY by this
 * package's resolver, via the module-private brand inside `@proteus/database`.
 *
 * It carries only trusted facts denormalized from the SAME validated
 * resolution — never a role, permission, entitlement, plan, organization id,
 * raw request, or Prisma client. Membership here is IDENTITY-LEVEL only
 * ("active association since when"); it is not an authorization decision —
 * that is `@proteus/access`'s job.
 *
 * `accessBasis` (Platform Admin Semantics v1) records WHICH resolution path
 * produced this context: an ordinary `TenantMembership` row, or the Platform
 * Admin cross-tenant override (no `TenantMembership` exists at all — the
 * installation's single, 2FA-verified Platform Admin never needs one, per
 * their own ADR). `membership` is `null` exactly when the basis is the
 * override — there is no real membership row to describe, and none is
 * fabricated. This field is informational (logs / UI "acting as Platform
 * Admin" banners); it is never itself consulted for an authorization
 * decision — `@proteus/access`'s `authorize()` independently re-verifies
 * Platform Admin eligibility rather than trusting this flag alone, so the
 * override holds regardless of which resolution path produced the context.
 */
export interface TenantContext extends TenantScope {
  /** The resolved tenant's globally-unique slug (for logs / URLs). */
  readonly tenantSlug: string;
  /** Always `"ACTIVE"` — resolution fails closed for any other status. */
  readonly tenantStatus: "ACTIVE";
  /** The authenticated user this context was resolved for. Binds it to an identity. */
  readonly actor: { readonly userId: string };
  /** Identity-level membership facts. NOT an authorization result. `null` iff `accessBasis` is `"PLATFORM_ADMIN_OVERRIDE"`. */
  readonly membership: { readonly status: "ACTIVE"; readonly joinedAt: Date } | null;
  /** Which resolution path produced this context (Platform Admin Semantics v1). */
  readonly accessBasis: "TENANT_MEMBERSHIP" | "PLATFORM_ADMIN_OVERRIDE";
  /** When this context was resolved. */
  readonly resolvedAt: Date;
}

/**
 * Build an immutable, brand-carrying `TenantContext`. Internal to this package;
 * only ever called after the full fail-closed pipeline in `resolve.ts`
 * succeeds. `membership: null` mints an `accessBasis: "PLATFORM_ADMIN_OVERRIDE"`
 * context — callers pass `null` only after their own eligibility check passed.
 */
export function buildTenantContext(input: {
  tenant: { id: string; slug: string };
  actor: { userId: string };
  membership: { createdAt: Date } | null;
}): TenantContext {
  return mintTenantScope({
    tenantId: input.tenant.id,
    tenantSlug: input.tenant.slug,
    tenantStatus: "ACTIVE",
    actor: Object.freeze({ userId: input.actor.userId }),
    membership: input.membership
      ? Object.freeze({ status: "ACTIVE" as const, joinedAt: input.membership.createdAt })
      : null,
    accessBasis: input.membership ? "TENANT_MEMBERSHIP" : "PLATFORM_ADMIN_OVERRIDE",
    resolvedAt: new Date(),
  }) satisfies TenantContext;
}
