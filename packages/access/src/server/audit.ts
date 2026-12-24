import { emitAuditEvent } from "@proteus/database/access";

import type { AccessDenyReason } from "../reason-codes.js";

/**
 * Access security-decision logging (ADR-012 §6). Low noise by design:
 *
 *  - every DENY is logged;
 *  - every admin mutation (role created, permission granted/revoked, role
 *    assigned/unassigned) is logged;
 *  - OWNER bootstrap + registry sync are logged (emitted from SystemDataAccess);
 *  - ALLOW decisions are NOT logged.
 *
 * One JSON line via the shared structured sink (`{ proteusAudit: true, ... }`),
 * same format Tenancy uses. A durable Audit/Event Log database is a future
 * foundation, not this.
 */

export function logAccessDeny(input: {
  reason: AccessDenyReason;
  permission: string;
  actorUserId: string;
  tenantId: string;
  correlationId?: string;
  resourceType?: string;
  resourceId?: string;
}): void {
  emitAuditEvent({
    type: "access.decision.denied",
    outcome: "deny",
    reasonCode: input.reason,
    actor: { kind: "user", id: input.actorUserId },
    tenantId: input.tenantId,
    correlationId: input.correlationId,
    detail: {
      permission: input.permission,
      ...(input.resourceType ? { resourceType: input.resourceType } : {}),
      ...(input.resourceId ? { resourceId: input.resourceId } : {}),
    },
  });
}

export function logAccessMutation(input: {
  type:
    | "access.role.created"
    | "access.role.permission.granted"
    | "access.role.permission.revoked"
    | "access.role.assigned"
    | "access.role.unassigned"
    | "access.member.removed";
  actorUserId: string;
  tenantId: string;
  correlationId?: string;
  detail: Readonly<Record<string, string | number | boolean | null>>;
}): void {
  emitAuditEvent({
    type: input.type,
    outcome: "ok",
    actor: { kind: "user", id: input.actorUserId },
    tenantId: input.tenantId,
    correlationId: input.correlationId,
    detail: input.detail,
  });
}
