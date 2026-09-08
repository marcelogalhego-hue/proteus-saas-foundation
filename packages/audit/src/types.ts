import type { AuditActorType, AuditDurability, AuditOutcome } from "./constants.js";

/**
 * Public Audit types (ADR-013). The event INPUT deliberately has NO
 * `actorId` / `actorType` / `tenantId` field — the actor comes from the
 * trusted context (`TenantContext` / `SystemOperationContext`), never caller
 * input (ADR-013 §3, §7). `actorLabel` IS accepted: it is a caller-supplied
 * historical DISPLAY snapshot only, never an authority source.
 */

/** Optional `{ changes: { field: { from, to } } }` convention (scalars only). */
export type AuditMetadata = Record<string, unknown>;

/** Shared shape for a tenant-scoped event. */
export interface AuditEventFields {
  /** Canonical dotted event name (validated). */
  readonly event: string;
  readonly outcome: AuditOutcome;
  /** Historical display snapshot of the actor. Display-only. */
  readonly actorLabel?: string | null;
  readonly resourceType?: string | null;
  readonly resourceId?: string | null;
  readonly resourceLabel?: string | null;
  readonly metadata?: AuditMetadata | null;
  readonly correlationId?: string | null;
  /** Business occurrence time. Defaults to now(); set only for a deliberate import. */
  readonly occurredAt?: Date;
}

/** Input to `recordAuditEvent` — durability is REQUIRED and explicit (ADR-013 §10). */
export interface RecordAuditEventInput extends AuditEventFields {
  readonly durability: AuditDurability;
}

/** Input to `audit.record(...)` inside `withAuditTransaction` — always atomic. */
export type TransactionAuditEventInput = AuditEventFields;

/** Input to `recordAuditEvent` inside an existing packages/database transaction. */
export type TxAuditEventInput = AuditEventFields;

/** Input to `recordSystemAuditEvent` — actor comes from `SystemOperationContext`. */
export interface RecordSystemAuditEventInput extends AuditEventFields {
  /** The tenant this system event acted ON (traceability only, not isolation). */
  readonly targetTenantId?: string | null;
}

export interface AuditEventView {
  readonly id: string;
  readonly tenantId: string;
  readonly event: string;
  readonly outcome: AuditOutcome;
  readonly actorType: AuditActorType;
  readonly actorId: string | null;
  readonly actorLabel: string | null;
  readonly resourceType: string | null;
  readonly resourceId: string | null;
  readonly resourceLabel: string | null;
  readonly metadata: unknown;
  readonly correlationId: string | null;
  readonly occurredAt: Date;
  readonly createdAt: Date;
}

export interface SystemAuditEventView {
  readonly id: string;
  readonly event: string;
  readonly outcome: AuditOutcome;
  readonly actorType: AuditActorType;
  readonly actorId: string | null;
  readonly actorLabel: string | null;
  readonly targetTenantId: string | null;
  readonly resourceType: string | null;
  readonly resourceId: string | null;
  readonly resourceLabel: string | null;
  readonly metadata: unknown;
  readonly reason: string | null;
  readonly correlationId: string | null;
  readonly occurredAt: Date;
  readonly createdAt: Date;
}

export interface AuditQueryFilter {
  readonly event?: string | readonly string[];
  readonly actorId?: string;
  readonly resourceType?: string;
  readonly resourceId?: string;
  readonly correlationId?: string;
  readonly outcome?: AuditOutcome;
  readonly occurredAfter?: Date;
  readonly occurredBefore?: Date;
}

export interface AuditPage {
  readonly cursor?: string;
  readonly limit?: number;
}

export interface AuditQueryResult {
  readonly events: AuditEventView[];
  readonly nextCursor: string | null;
}

export interface SystemAuditQueryFilter extends AuditQueryFilter {
  readonly targetTenantId?: string;
}

export interface SystemAuditQueryResult {
  readonly events: SystemAuditEventView[];
  readonly nextCursor: string | null;
}

/** `recordAuditEvent` result: `{ id }` on persist; `{ id: null }` when a
 *  `best_effort` write was swallowed after logging `audit.persist.failed`. */
export interface RecordAuditEventResult {
  readonly id: string | null;
}
