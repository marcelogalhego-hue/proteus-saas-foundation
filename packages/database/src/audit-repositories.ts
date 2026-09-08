import type { Prisma } from "@prisma/client";

import { getScopedPrismaClient } from "./client.js";
import { newId } from "./id.js";
import { assertTenantScope, runWithTenantScope, type TenantScope } from "./tenant-scope.js";

/**
 * Durable tenant-scoped Audit persistence (ADR-013). The runtime side of
 * `@proteus/database/audit`, re-exported through `audit-store.ts` and
 * lint-allowlisted to `@proteus/audit` ONLY.
 *
 * This is the DURABLE PostgreSQL audit store. It is a different thing from
 * `src/audit.ts`, which is the operational structured stdout sink
 * (`emitAuditEvent`) — that file is unchanged and still used for security /
 * operational logging.
 *
 * PRIMARY isolation lives here: `assertTenantScope` rejects a forged scope; the
 * captured `scope.tenantId` is forced onto every insert; every read is
 * tenant-scoped and additionally runs under the client-extension backstop via
 * `runWithTenantScope`. NO update / delete method is exposed — append-only by
 * API contract (ADR-013 §11). Actor fields are provided by `@proteus/audit`
 * from a trusted context; this layer only persists what it is given.
 */

export type AuditOutcomeValue = "SUCCESS" | "FAILURE" | "DENIED";
export type AuditActorTypeValue = "USER" | "SERVICE";

/** Coarse belt: the full metadata sanitizer runs in `@proteus/audit`; this is a
 *  defense-in-depth guard on the sole storage path. */
const DB_METADATA_MAX_BYTES = 4096;

export function assertMetadataWithinDbLimits(metadata: unknown): void {
  if (metadata === undefined || metadata === null) return;
  let serialized: string;
  try {
    serialized = JSON.stringify(metadata);
  } catch {
    throw new Error("Audit metadata is not JSON-serializable.");
  }
  if (serialized === undefined) throw new Error("Audit metadata is not JSON-serializable.");
  if (Buffer.byteLength(serialized, "utf8") > DB_METADATA_MAX_BYTES) {
    throw new Error(`Audit metadata exceeds ${DB_METADATA_MAX_BYTES} bytes.`);
  }
}

/** The write shape this layer accepts. `@proteus/audit` fills actor fields from
 *  a `TenantContext`; callers of `@proteus/audit` never supply them. */
export interface AuditWriteInput {
  readonly event: string;
  readonly outcome: AuditOutcomeValue;
  readonly actorType: AuditActorTypeValue;
  readonly actorId?: string | null;
  readonly actorLabel?: string | null;
  readonly resourceType?: string | null;
  readonly resourceId?: string | null;
  readonly resourceLabel?: string | null;
  readonly metadata?: unknown;
  readonly correlationId?: string | null;
  /** Business occurrence time. Defaults to now(). Never trusted for chronology. */
  readonly occurredAt?: Date;
}

/** Read DTO — no Prisma type leaks into `@proteus/audit`'s public surface. */
export interface AuditEventView {
  readonly id: string;
  readonly tenantId: string;
  readonly event: string;
  readonly outcome: AuditOutcomeValue;
  readonly actorType: AuditActorTypeValue;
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

export interface AuditQueryFilter {
  readonly event?: string | readonly string[];
  readonly actorId?: string;
  readonly resourceType?: string;
  readonly resourceId?: string;
  readonly correlationId?: string;
  readonly outcome?: AuditOutcomeValue;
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

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

const VIEW_SELECT = {
  id: true,
  tenantId: true,
  event: true,
  outcome: true,
  actorType: true,
  actorId: true,
  actorLabel: true,
  resourceType: true,
  resourceId: true,
  resourceLabel: true,
  metadata: true,
  correlationId: true,
  occurredAt: true,
  createdAt: true,
} as const;

function toView(row: Record<string, unknown>): AuditEventView {
  return {
    id: row.id as string,
    tenantId: row.tenantId as string,
    event: row.event as string,
    outcome: row.outcome as AuditOutcomeValue,
    actorType: row.actorType as AuditActorTypeValue,
    actorId: (row.actorId as string | null) ?? null,
    actorLabel: (row.actorLabel as string | null) ?? null,
    resourceType: (row.resourceType as string | null) ?? null,
    resourceId: (row.resourceId as string | null) ?? null,
    resourceLabel: (row.resourceLabel as string | null) ?? null,
    metadata: row.metadata ?? null,
    correlationId: (row.correlationId as string | null) ?? null,
    occurredAt: row.occurredAt as Date,
    createdAt: row.createdAt as Date,
  };
}

function buildData(tenantId: string, input: AuditWriteInput) {
  assertMetadataWithinDbLimits(input.metadata);
  return {
    id: newId(),
    tenantId,
    event: input.event,
    outcome: input.outcome,
    actorType: input.actorType,
    actorId: input.actorId ?? null,
    actorLabel: input.actorLabel ?? null,
    resourceType: input.resourceType ?? null,
    resourceId: input.resourceId ?? null,
    resourceLabel: input.resourceLabel ?? null,
    metadata: (input.metadata ?? null) as Prisma.InputJsonValue | undefined,
    correlationId: input.correlationId ?? null,
    occurredAt: input.occurredAt ?? new Date(),
  };
}

// cursor = base64url of `${occurredAt ISO}|${id}`
export function encodeAuditCursor(view: AuditEventView): string {
  return Buffer.from(`${view.occurredAt.toISOString()}|${view.id}`, "utf8").toString("base64url");
}

function decodeAuditCursor(cursor: string): { occurredAt: Date; id: string } {
  const raw = Buffer.from(cursor, "base64url").toString("utf8");
  const sep = raw.lastIndexOf("|");
  if (sep <= 0) throw new Error("Invalid audit cursor.");
  const occurredAt = new Date(raw.slice(0, sep));
  const id = raw.slice(sep + 1);
  if (Number.isNaN(occurredAt.getTime()) || id.length === 0) throw new Error("Invalid audit cursor.");
  return { occurredAt, id };
}

function buildWhere(
  tenantId: string,
  filter: AuditQueryFilter,
  cursor: string | undefined,
): Record<string, unknown> {
  const and: Record<string, unknown>[] = [{ tenantId }];
  if (filter.event !== undefined) {
    and.push(Array.isArray(filter.event) ? { event: { in: filter.event } } : { event: filter.event });
  }
  if (filter.actorId !== undefined) and.push({ actorId: filter.actorId });
  if (filter.resourceType !== undefined) and.push({ resourceType: filter.resourceType });
  if (filter.resourceId !== undefined) and.push({ resourceId: filter.resourceId });
  if (filter.correlationId !== undefined) and.push({ correlationId: filter.correlationId });
  if (filter.outcome !== undefined) and.push({ outcome: filter.outcome });
  if (filter.occurredAfter !== undefined) and.push({ occurredAt: { gte: filter.occurredAfter } });
  if (filter.occurredBefore !== undefined) and.push({ occurredAt: { lte: filter.occurredBefore } });
  if (cursor !== undefined) {
    const c = decodeAuditCursor(cursor);
    and.push({
      OR: [
        { occurredAt: { lt: c.occurredAt } },
        { AND: [{ occurredAt: c.occurredAt }, { id: { lt: c.id } }] },
      ],
    });
  }
  return { AND: and };
}

export interface AuditWriter {
  /** Append one AuditEvent in its own scoped context. */
  record(input: AuditWriteInput): Promise<{ id: string }>;
  /**
   * Append one AuditEvent on an existing transaction client. `tenantId` is
   * written explicitly from the captured scope, so this works whether `tx` is
   * scoped or the plain client's transaction.
   */
  recordTx(tx: Prisma.TransactionClient, input: AuditWriteInput): Promise<{ id: string }>;
}

export function createAuditWriter(scope: TenantScope): AuditWriter {
  assertTenantScope(scope);
  const tenantId = scope.tenantId;
  const prisma = getScopedPrismaClient();
  const run = <T>(fn: () => Promise<T>): Promise<T> =>
    runWithTenantScope(scope, async () => await fn());

  return {
    async record(input) {
      const { id } = await run(() =>
        prisma.auditEvent.create({ data: buildData(tenantId, input), select: { id: true } }),
      );
      return { id };
    },
    async recordTx(tx, input) {
      const { id } = await (tx as unknown as {
        auditEvent: { create: (a: unknown) => Promise<{ id: string }> };
      }).auditEvent.create({ data: buildData(tenantId, input), select: { id: true } });
      return { id };
    },
  };
}

export interface AuditTxRecorder {
  record(input: AuditWriteInput): Promise<{ id: string }>;
}

/**
 * Open ONE database transaction for a required-durability business operation.
 * `cb(tx, audit)` performs the business mutation on `tx` AND appends its
 * AuditEvent via `audit.record(...)` on the SAME `tx`. Both commit or both roll
 * back (ADR-013 §9). Returns whatever `cb` returns.
 */
export function withAuditTransaction<T>(
  scope: TenantScope,
  cb: (tx: Prisma.TransactionClient, audit: AuditTxRecorder) => Promise<T>,
): Promise<T> {
  assertTenantScope(scope);
  const tenantId = scope.tenantId;
  const prisma = getScopedPrismaClient();
  return runWithTenantScope(scope, async () =>
    prisma.$transaction(async (tx) => {
      const audit: AuditTxRecorder = {
        async record(input) {
          const { id } = await (tx as unknown as {
            auditEvent: { create: (a: unknown) => Promise<{ id: string }> };
          }).auditEvent.create({ data: buildData(tenantId, input), select: { id: true } });
          return { id };
        },
      };
      return cb(tx, audit);
    }),
  );
}

export interface AuditReader {
  list(filter: AuditQueryFilter, page: AuditPage): Promise<AuditQueryResult>;
}

export function createAuditReader(scope: TenantScope): AuditReader {
  assertTenantScope(scope);
  const tenantId = scope.tenantId;
  const prisma = getScopedPrismaClient();
  const run = <T>(fn: () => Promise<T>): Promise<T> =>
    runWithTenantScope(scope, async () => await fn());

  return {
    list(filter, page) {
      const limit = Math.min(Math.max(1, page.limit ?? DEFAULT_LIMIT), MAX_LIMIT);
      return run(async () => {
        const rows = (await prisma.auditEvent.findMany({
          where: buildWhere(tenantId, filter, page.cursor),
          orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
          take: limit + 1,
          select: VIEW_SELECT,
        })) as Record<string, unknown>[];
        const hasMore = rows.length > limit;
        const events = rows.slice(0, limit).map(toView);
        const nextCursor =
          hasMore && events.length > 0 ? encodeAuditCursor(events[events.length - 1]!) : null;
        return { events, nextCursor };
      });
    },
  };
}
