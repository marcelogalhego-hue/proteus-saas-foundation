import { createAuditWriter, emitAuditEvent } from "@proteus/database/audit";
import type { TenantContext } from "@proteus/tenancy";

import { AuditError } from "../errors.js";
import { assertValidEventName } from "../event-names.js";
import { assertSafeAuditMetadata } from "../metadata.js";
import type {
  RecordAuditEventInput,
  RecordAuditEventResult,
  TxAuditEventInput,
} from "../types.js";

/**
 * Standalone tenant-scoped audit append (ADR-013 §9B, §10). Its own single
 * insert. `durability` is REQUIRED and explicit:
 *
 *  - `"required"`     — a persistence failure THROWS (the caller must handle);
 *  - `"best_effort"`  — a persistence failure is caught, logged as
 *                       `audit.persist.failed` (event name + error class only,
 *                       no metadata), and swallowed; `{ id: null }` is returned.
 *
 * `required` is NEVER silently downgraded to `best_effort`. Actor identity is
 * taken from `tenantContext` — the input has no actor field (anti-spoofing).
 */
export async function recordAuditEvent(
  input: RecordAuditEventInput,
  tenantContext: TenantContext,
): Promise<RecordAuditEventResult> {
  if (input.durability !== "required" && input.durability !== "best_effort") {
    throw new AuditError(
      "recordAuditEvent requires an explicit durability: 'required' | 'best_effort'.",
    );
  }
  assertValidEventName(input.event);
  assertSafeAuditMetadata(input.metadata ?? undefined);

  const writer = createAuditWriter(tenantContext);
  const payload = {
    event: input.event,
    outcome: input.outcome,
    actorType: "USER" as const,
    actorId: tenantContext.actor.userId,
    actorLabel: input.actorLabel ?? null,
    resourceType: input.resourceType ?? null,
    resourceId: input.resourceId ?? null,
    resourceLabel: input.resourceLabel ?? null,
    metadata: input.metadata ?? null,
    correlationId: input.correlationId ?? null,
    occurredAt: input.occurredAt,
  };

  if (input.durability === "required") {
    const { id } = await writer.record(payload);
    return { id };
  }

  try {
    const { id } = await writer.record(payload);
    return { id };
  } catch (err) {
    emitAuditEvent({
      type: "audit.persist.failed",
      outcome: "error",
      reasonCode: err instanceof Error ? err.name : "UNKNOWN",
      tenantId: tenantContext.tenantId,
      correlationId: input.correlationId ?? undefined,
      detail: { event: input.event, durability: "best_effort" },
    });
    return { id: null };
  }
}

/**
 * Append a tenant-scoped AuditEvent on a transaction opened by
 * `packages/database` (or `withAuditTransaction`). Always durable — the caller
 * owns the transaction's atomicity. `tx` is `unknown` at this boundary; the
 * caller already holds a real transaction client.
 */
export async function recordAuditEventTx(
  tx: unknown,
  input: TxAuditEventInput,
  tenantContext: TenantContext,
): Promise<{ id: string }> {
  assertValidEventName(input.event);
  assertSafeAuditMetadata(input.metadata ?? undefined);
  const writer = createAuditWriter(tenantContext);
  return writer.recordTx(tx as never, {
    event: input.event,
    outcome: input.outcome,
    actorType: "USER",
    actorId: tenantContext.actor.userId,
    actorLabel: input.actorLabel ?? null,
    resourceType: input.resourceType ?? null,
    resourceId: input.resourceId ?? null,
    resourceLabel: input.resourceLabel ?? null,
    metadata: input.metadata ?? null,
    correlationId: input.correlationId ?? null,
    occurredAt: input.occurredAt,
  });
}
