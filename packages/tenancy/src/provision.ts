import { createSystemDataAccess, type SystemOperationContext } from "@proteus/database/system";

/**
 * Tenant provisioning orchestration (ADR-011 §4 "@proteus/tenancy owns …
 * provisioning orchestration", §14). The SMALLEST provisioning the foundation
 * needs: create a Tenant (default `ACTIVE`) and its owner's `ACTIVE`
 * `TenantMembership`, transactionally. Nothing else — no organization, no
 * billing, no roles.
 *
 * It runs through `SystemDataAccess` (a Tenant is created before any
 * `TenantContext` for it can exist), so the caller must supply a complete
 * `SystemOperationContext` (actor/service identity, reason, correlation id);
 * the operation is audited.
 *
 * There is no admin UI / CLI / self-serve signup flow in v1 — those are later
 * work. This function is the seam they will call.
 */

const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])$/;

export class InvalidTenantSlugError extends Error {
  constructor(slug: string) {
    super(
      `Invalid tenant slug "${slug}". Must be 3-63 chars, lowercase, ` +
        `[a-z0-9-], not starting or ending with "-".`,
    );
    this.name = "InvalidTenantSlugError";
  }
}

export interface ProvisionTenantInput {
  readonly slug: string;
  readonly name: string;
  readonly ownerUserId: string;
  readonly system: SystemOperationContext;
  /** Defaults to `ACTIVE`. Use `PENDING` for a multi-step provisioning flow. */
  readonly status?: "ACTIVE" | "PENDING";
}

export interface ProvisionedTenant {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  readonly status: string;
}

export async function provisionTenant(input: ProvisionTenantInput): Promise<ProvisionedTenant> {
  if (!SLUG_PATTERN.test(input.slug)) {
    throw new InvalidTenantSlugError(input.slug);
  }
  const system = createSystemDataAccess(input.system);
  return system.provisionTenant({
    slug: input.slug,
    name: input.name,
    ownerUserId: input.ownerUserId,
    status: input.status ?? "ACTIVE",
  });
}
