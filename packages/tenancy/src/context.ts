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
 * `accessBasis` records which resolution path produced this context. Since
 * ADR-033 (Platform Admin Tenant-Data Boundary v1) there is exactly one path:
 * an ACTIVE `TenantMembership`. The ADR-019 Platform Admin override, which
 * produced membership-less contexts, was removed — the Platform Admin reaches a tenant only as an ordinary member.
 * The field is kept, narrowed to one value, so existing readers keep
 * compiling; it is informational and never an authorization input.
 */
export interface TenantContext extends TenantScope {
  /** The resolved tenant's globally-unique slug (for logs / URLs). */
  readonly tenantSlug: string;
  /** Always `"ACTIVE"` — resolution fails closed for any other status. */
  readonly tenantStatus: "ACTIVE";
  /** The authenticated user this context was resolved for. Binds it to an identity. */
  readonly actor: { readonly userId: string };
  /** Identity-level membership facts. NOT an authorization result. Always present (ADR-033). */
  readonly membership: { readonly status: "ACTIVE"; readonly joinedAt: Date };
  /** Which resolution path produced this context. Always an ACTIVE membership (ADR-033). */
  readonly accessBasis: "TENANT_MEMBERSHIP";
  /** When this context was resolved. */
  readonly resolvedAt: Date;
}

/**
 * Build an immutable, brand-carrying `TenantContext`. Internal to this package;
 * only ever called after the full fail-closed pipeline in `resolve.ts`
 * succeeds, which always includes a verified ACTIVE membership (ADR-033).
 */
export function buildTenantContext(input: {
  tenant: { id: string; slug: string };
  actor: { userId: string };
  membership: { createdAt: Date };
}): TenantContext {
  return mintTenantScope({
    tenantId: input.tenant.id,
    tenantSlug: input.tenant.slug,
    tenantStatus: "ACTIVE",
    actor: Object.freeze({ userId: input.actor.userId }),
    membership: Object.freeze({ status: "ACTIVE" as const, joinedAt: input.membership.createdAt }),
    accessBasis: "TENANT_MEMBERSHIP",
    resolvedAt: new Date(),
  }) satisfies TenantContext;
}
