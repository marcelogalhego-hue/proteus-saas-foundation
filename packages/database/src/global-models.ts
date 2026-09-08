/**
 * GLOBAL_MODELS classification (ADR-011 §20).
 *
 * A Prisma model is either:
 *
 *  - **GLOBAL** — listed here. Its rows are NOT partitioned by tenant; it is
 *    reached only through named entrypoints (the Better Auth adapter, the
 *    tenancy resolver's control-plane reads, `SystemDataAccess`), never a
 *    `TenantContext`-scoped repository. This set is Better-Auth-owned identity
 *    models plus Proteus's own tenancy control plane.
 *
 *  - **TENANT-OWNED** — everything else. Presumed tenant-owned; it MUST carry a
 *    non-null `tenantId` FK (native `uuid`) to `tenant(id)`, a `[tenantId, …]`
 *    index, tenant-inclusive uniqueness, and be reached only through a scoped
 *    repository or `SystemDataAccess`.
 *
 * The Prisma client extension (`prisma-extension.ts`) reads this set to decide
 * whether to require an ambient `TenantScope`. The schema-invariant test
 * (`test/schema-invariant.test.mjs`) parses `schema.prisma` and enforces that
 * every model is in exactly one of the two categories, structurally.
 *
 * Adding a model here is a deliberate act: it opts the model OUT of automatic
 * tenant isolation. Do it only for a genuinely global model and document why
 * in the model's schema doc-comment.
 */
export const GLOBAL_MODELS = Object.freeze([
  // Better-Auth-owned identity models (ADR-004).
  "User",
  "Session",
  "Account",
  "Verification",
  "TwoFactor",
  // Proteus tenancy control plane (ADR-002, ADR-003, ADR-011). These ARE the
  // index of tenancy; the resolver reads them by userId/id across tenants.
  "Tenant",
  "TenantMembership",
  // Access / RBAC vocabulary catalog (ADR-005, ADR-012). Product-wide, identical
  // for every tenant — a persisted mirror of the code permission registry. Role
  // / RolePermission / RoleAssignment are NOT here: they are tenant-owned.
  "PermissionDefinition",
  // Audit / Event Log (ADR-013). `SystemAuditEvent` is the GLOBAL, tenant-less
  // control-plane history. `AuditEvent` is NOT here: it is tenant-owned and
  // RLS-ready.
  "SystemAuditEvent",
] as const);

export type GlobalModelName = (typeof GLOBAL_MODELS)[number];

const GLOBAL_MODEL_SET: ReadonlySet<string> = new Set(GLOBAL_MODELS);

/** True iff `model` (Prisma PascalCase model name) is a GLOBAL model. */
export function isGlobalModel(model: string | undefined): boolean {
  return model !== undefined && GLOBAL_MODEL_SET.has(model);
}
