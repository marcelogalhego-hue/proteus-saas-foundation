import { withAuditTransaction as dbWithAuditTransaction } from "@proteus/database/audit";
import type { TenantContext } from "@proteus/tenancy";

import { assertValidEventName } from "../event-names.js";
import { assertSafeAuditMetadata } from "../metadata.js";
import type { TransactionAuditEventInput } from "../types.js";

/**
 * Recorder handed to a `withAuditTransaction` callback. `record(...)` appends an
 * AuditEvent on the SAME transaction as the callback's business mutation
 * (ADR-013 §9A). Actor identity comes from the `TenantContext`.
 */
export interface TransactionAuditRecorder {
  record(input: TransactionAuditEventInput): Promise<{ id: string }>;
}

/**
 * Required-durability path (ADR-013 §9A). Opens ONE database transaction;
 * `cb(tx, audit)` performs the business mutation on `tx` AND appends its audit
 * record via `audit.record(...)` on the SAME `tx`. Both commit or both roll
 * back — if the audit insert fails, the business mutation is rolled back.
 *
 * `tx` is `unknown` at this boundary: the caller (a `packages/database`-level or
 * product data-access module) casts it to the transaction-client type it needs.
 */
export async function withAuditTransaction<T>(
  tenantContext: TenantContext,
  cb: (tx: unknown, audit: TransactionAuditRecorder) => Promise<T>,
): Promise<T> {
  return dbWithAuditTransaction(tenantContext, async (tx, dbAudit) => {
    const audit: TransactionAuditRecorder = {
      record(input) {
        assertValidEventName(input.event);
        assertSafeAuditMetadata(input.metadata ?? undefined);
        return dbAudit.record({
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
      },
    };
    return cb(tx, audit);
  });
}
