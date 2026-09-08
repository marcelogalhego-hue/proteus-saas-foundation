import { createAuditReader } from "@proteus/database/audit";
import type { TenantContext } from "@proteus/tenancy";

import type { AuditPage, AuditQueryFilter, AuditQueryResult } from "../types.js";

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

/**
 * Minimal tenant-scoped audit read (ADR-013 §14). `tenantId` is derived from
 * `tenantContext` — NEVER a caller parameter. Newest-first (`occurredAt DESC,
 * id DESC`), cursor pagination only, a fixed filter set. No analytics, no query
 * language, no offset pagination.
 *
 * This function does NOT self-gate. Application code MUST call
 * `requirePermission("proteus.audit.read")` before calling this (ADR-013 §15) —
 * `@proteus/audit` has no runtime dependency on `@proteus/access`.
 */
export async function queryAuditEvents(
  filter: AuditQueryFilter,
  tenantContext: TenantContext,
  page: AuditPage = {},
): Promise<AuditQueryResult> {
  const reader = createAuditReader(tenantContext);
  const limit = Math.min(Math.max(1, page.limit ?? DEFAULT_LIMIT), MAX_LIMIT);
  return reader.list(
    {
      event: filter.event,
      actorId: filter.actorId,
      resourceType: filter.resourceType,
      resourceId: filter.resourceId,
      correlationId: filter.correlationId,
      outcome: filter.outcome,
      occurredAfter: filter.occurredAfter,
      occurredBefore: filter.occurredBefore,
    },
    { cursor: page.cursor, limit },
  );
}
