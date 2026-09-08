import type { Prisma } from "@prisma/client";

import {
  assertMetadataWithinDbLimits,
  type AuditActorTypeValue,
  type AuditOutcomeValue,
} from "./audit-repositories.js";
import { getBasePrismaClient } from "./client.js";
import { newId } from "./id.js";

/**
 * GLOBAL `SystemAuditEvent` persistence (ADR-013 §2, §17). Same-package
 * control-plane helper — `packages/database` writes its own audit model without
 * ever importing `@proteus/audit` (no `database -> audit` dependency). Reached
 * by:
 *  - `SystemDataAccess` / tenancy / access control-plane, in the SAME
 *    transaction as the operation they audit (tenant provisioning, registry
 *    sync, OWNER bootstrap);
 *  - `@proteus/audit`'s `SystemOperationContext`-gated system path, re-exported
 *    through `audit-store.ts`.
 *
 * GLOBAL: no `tenantId`. `targetTenantId` is plain traceability text, NOT a FK.
 * Not subject to per-tenant RLS.
 */

export interface SystemAuditWriteInput {
  readonly event: string;
  readonly outcome: AuditOutcomeValue;
  readonly actorType: AuditActorTypeValue;
  readonly actorId?: string | null;
  readonly actorLabel?: string | null;
  readonly targetTenantId?: string | null;
  readonly resourceType?: string | null;
  readonly resourceId?: string | null;
  readonly resourceLabel?: string | null;
  readonly metadata?: unknown;
  readonly reason?: string | null;
  readonly correlationId?: string | null;
  readonly occurredAt?: Date;
}

export interface SystemAuditEventView {
  readonly id: string;
  readonly event: string;
  readonly outcome: AuditOutcomeValue;
  readonly actorType: AuditActorTypeValue;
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

export interface SystemAuditQueryFilter {
  readonly event?: string | readonly string[];
  readonly actorId?: string;
  readonly targetTenantId?: string;
  readonly resourceType?: string;
  readonly resourceId?: string;
  readonly correlationId?: string;
  readonly outcome?: AuditOutcomeValue;
  readonly occurredAfter?: Date;
  readonly occurredBefore?: Date;
}

export interface SystemAuditPage {
  readonly cursor?: string;
  readonly limit?: number;
}

export interface SystemAuditQueryResult {
  readonly events: SystemAuditEventView[];
  readonly nextCursor: string | null;
}

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

const VIEW_SELECT = {
  id: true,
  event: true,
  outcome: true,
  actorType: true,
  actorId: true,
  actorLabel: true,
  targetTenantId: true,
  resourceType: true,
  resourceId: true,
  resourceLabel: true,
  metadata: true,
  reason: true,
  correlationId: true,
  occurredAt: true,
  createdAt: true,
} as const;

function buildData(input: SystemAuditWriteInput) {
  assertMetadataWithinDbLimits(input.metadata);
  return {
    id: newId(),
    event: input.event,
    outcome: input.outcome,
    actorType: input.actorType,
    actorId: input.actorId ?? null,
    actorLabel: input.actorLabel ?? null,
    targetTenantId: input.targetTenantId ?? null,
    resourceType: input.resourceType ?? null,
    resourceId: input.resourceId ?? null,
    resourceLabel: input.resourceLabel ?? null,
    metadata: (input.metadata ?? null) as Prisma.InputJsonValue | undefined,
    reason: input.reason ?? null,
    correlationId: input.correlationId ?? null,
    occurredAt: input.occurredAt ?? new Date(),
  };
}

function toView(row: Record<string, unknown>): SystemAuditEventView {
  return {
    id: row.id as string,
    event: row.event as string,
    outcome: row.outcome as AuditOutcomeValue,
    actorType: row.actorType as AuditActorTypeValue,
    actorId: (row.actorId as string | null) ?? null,
    actorLabel: (row.actorLabel as string | null) ?? null,
    targetTenantId: (row.targetTenantId as string | null) ?? null,
    resourceType: (row.resourceType as string | null) ?? null,
    resourceId: (row.resourceId as string | null) ?? null,
    resourceLabel: (row.resourceLabel as string | null) ?? null,
    metadata: row.metadata ?? null,
    reason: (row.reason as string | null) ?? null,
    correlationId: (row.correlationId as string | null) ?? null,
    occurredAt: row.occurredAt as Date,
    createdAt: row.createdAt as Date,
  };
}

export function encodeSystemAuditCursor(view: SystemAuditEventView): string {
  return Buffer.from(`${view.occurredAt.toISOString()}|${view.id}`, "utf8").toString("base64url");
}

function decodeSystemAuditCursor(cursor: string): { occurredAt: Date; id: string } {
  const raw = Buffer.from(cursor, "base64url").toString("utf8");
  const sep = raw.lastIndexOf("|");
  if (sep <= 0) throw new Error("Invalid system audit cursor.");
  const occurredAt = new Date(raw.slice(0, sep));
  const id = raw.slice(sep + 1);
  if (Number.isNaN(occurredAt.getTime()) || id.length === 0) throw new Error("Invalid system audit cursor.");
  return { occurredAt, id };
}

function buildWhere(
  filter: SystemAuditQueryFilter,
  cursor: string | undefined,
): Record<string, unknown> {
  const and: Record<string, unknown>[] = [];
  if (filter.event !== undefined) {
    and.push(Array.isArray(filter.event) ? { event: { in: filter.event } } : { event: filter.event });
  }
  if (filter.actorId !== undefined) and.push({ actorId: filter.actorId });
  if (filter.targetTenantId !== undefined) and.push({ targetTenantId: filter.targetTenantId });
  if (filter.resourceType !== undefined) and.push({ resourceType: filter.resourceType });
  if (filter.resourceId !== undefined) and.push({ resourceId: filter.resourceId });
  if (filter.correlationId !== undefined) and.push({ correlationId: filter.correlationId });
  if (filter.outcome !== undefined) and.push({ outcome: filter.outcome });
  if (filter.occurredAfter !== undefined) and.push({ occurredAt: { gte: filter.occurredAfter } });
  if (filter.occurredBefore !== undefined) and.push({ occurredAt: { lte: filter.occurredBefore } });
  if (cursor !== undefined) {
    const c = decodeSystemAuditCursor(cursor);
    and.push({
      OR: [
        { occurredAt: { lt: c.occurredAt } },
        { AND: [{ occurredAt: c.occurredAt }, { id: { lt: c.id } }] },
      ],
    });
  }
  return and.length > 0 ? { AND: and } : {};
}

/** Append a SystemAuditEvent on an existing transaction. */
export async function recordSystemAuditEventTx(
  tx: Prisma.TransactionClient,
  input: SystemAuditWriteInput,
): Promise<{ id: string }> {
  const { id } = await (tx as unknown as {
    systemAuditEvent: { create: (a: unknown) => Promise<{ id: string }> };
  }).systemAuditEvent.create({ data: buildData(input), select: { id: true } });
  return { id };
}

/** Append a SystemAuditEvent in its own transaction. */
export async function recordSystemAuditEvent(
  input: SystemAuditWriteInput,
): Promise<{ id: string }> {
  return getBasePrismaClient().$transaction((tx) => recordSystemAuditEventTx(tx, input));
}

export async function listSystemAuditEvents(
  filter: SystemAuditQueryFilter,
  page: SystemAuditPage,
): Promise<SystemAuditQueryResult> {
  const limit = Math.min(Math.max(1, page.limit ?? DEFAULT_LIMIT), MAX_LIMIT);
  const rows = (await getBasePrismaClient().systemAuditEvent.findMany({
    where: buildWhere(filter, page.cursor),
    orderBy: [{ occurredAt: "desc" }, { id: "desc" }],
    take: limit + 1,
    select: VIEW_SELECT,
  })) as Record<string, unknown>[];
  const hasMore = rows.length > limit;
  const events = rows.slice(0, limit).map(toView);
  const nextCursor =
    hasMore && events.length > 0 ? encodeSystemAuditCursor(events[events.length - 1]!) : null;
  return { events, nextCursor };
}
