import { createTenantMemberReader } from "@proteus/database/directory";
import type { TenantContext } from "@proteus/tenancy";

import type { TenantMemberPage, TenantMemberPageResult, TenantMemberSummary } from "../types.js";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

/**
 * List Users with ACTIVE membership in `tenantContext`'s tenant (ADR-023).
 * `tenantId` is derived from `tenantContext` — NEVER a caller parameter, so
 * this can never enumerate another tenant's members or every User in the
 * installation. Ordered by `name` then `userId` (stable tiebreaker), cursor
 * pagination only, no filters, no search.
 *
 * This reads real ACTIVE `TenantMembership` rows for the tenant, so a Platform
 * Admin is listed here only if they hold a genuine ACTIVE membership in it
 * (ADR-033: the Platform Admin has no other path into a tenant).
 *
 * This function does NOT self-gate. Application code MUST call
 * `requirePermission("proteus.directory.read")` before calling this —
 * `@proteus/directory` has no runtime dependency on `@proteus/access`.
 */
export async function listTenantMembers(
  tenantContext: TenantContext,
  page: TenantMemberPage = {},
): Promise<TenantMemberPageResult> {
  const reader = createTenantMemberReader(tenantContext);
  const limit = Math.min(Math.max(1, page.limit ?? DEFAULT_LIMIT), MAX_LIMIT);
  const { members, nextCursor } = await reader.list({ cursor: page.cursor, limit });
  return { members, nextCursor };
}

/**
 * Resolve one ACTIVE member of `tenantContext`'s tenant by `userId`. Returns
 * `null` if `userId` does not exist, is not a member of THIS tenant, or holds
 * only a non-ACTIVE (e.g. REVOKED) membership here — a caller cannot
 * distinguish "belongs to a different tenant" from "unknown user" from this
 * result, by design (ADR-023: never enumerate global Users or cross-tenant
 * membership).
 *
 * This function does NOT self-gate — same `requirePermission("proteus.directory.read")`
 * caller obligation as {@link listTenantMembers}.
 */
export async function getTenantMember(
  tenantContext: TenantContext,
  userId: string,
): Promise<TenantMemberSummary | null> {
  const reader = createTenantMemberReader(tenantContext);
  return reader.get(userId);
}
