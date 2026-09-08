import {
  listSystemAuditEvents,
  recordSystemAuditEvent as dbRecordSystemAuditEvent,
} from "@proteus/database/audit";
import { assertSystemOperationContext, type SystemOperationContext } from "@proteus/database/system";

import { assertValidEventName } from "../event-names.js";
import { assertSafeAuditMetadata } from "../metadata.js";
import type {
  AuditPage,
  RecordSystemAuditEventInput,
  SystemAuditEventView,
  SystemAuditQueryFilter,
  SystemAuditQueryResult,
} from "../types.js";

/**
 * GLOBAL, tenant-less audit history (ADR-013 §2, §17). Every call requires a
 * valid `SystemOperationContext` (actor/service identity, reason, correlation
 * id) — that is the only gate; there is no per-tenant permission for system
 * audit. Actor identity and `reason` come from the context, never caller input.
 */
export async function recordSystemAuditEvent(
  input: RecordSystemAuditEventInput,
  ctx: SystemOperationContext,
): Promise<{ id: string }> {
  assertSystemOperationContext(ctx);
  assertValidEventName(input.event);
  assertSafeAuditMetadata(input.metadata ?? undefined);
  return dbRecordSystemAuditEvent({
    event: input.event,
    outcome: input.outcome,
    actorType: ctx.actor.kind === "service" ? "SERVICE" : "USER",
    actorId: ctx.actor.id,
    actorLabel: input.actorLabel ?? null,
    targetTenantId: input.targetTenantId ?? null,
    resourceType: input.resourceType ?? null,
    resourceId: input.resourceId ?? null,
    resourceLabel: input.resourceLabel ?? null,
    metadata: input.metadata ?? null,
    reason: ctx.reason,
    correlationId: ctx.correlationId,
    occurredAt: input.occurredAt,
  });
}

/** Admin/support read of the GLOBAL system audit history. */
export async function querySystemAuditEvents(
  filter: SystemAuditQueryFilter,
  ctx: SystemOperationContext,
  page: AuditPage = {},
): Promise<SystemAuditQueryResult> {
  assertSystemOperationContext(ctx);
  const limit = Math.min(Math.max(1, page.limit ?? 50), 200);
  const result = await listSystemAuditEvents(
    {
      event: filter.event,
      actorId: filter.actorId,
      targetTenantId: filter.targetTenantId,
      resourceType: filter.resourceType,
      resourceId: filter.resourceId,
      correlationId: filter.correlationId,
      outcome: filter.outcome,
      occurredAfter: filter.occurredAfter,
      occurredBefore: filter.occurredBefore,
    },
    { cursor: page.cursor, limit },
  );
  return result as SystemAuditQueryResult;
}

export type { SystemAuditEventView };
