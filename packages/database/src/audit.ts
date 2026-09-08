/**
 * Structured audit sink for tenancy resolution / security / SystemDataAccess
 * events (ADR-011 §9 — human decision: structured server logging for v1, no
 * dedicated table yet).
 *
 * Events are SAFE by construction: no secrets, no session tokens, no request
 * bodies, no PII beyond an opaque user/tenant id. The shape is deliberately
 * flat and stable so a future durable Proteus Audit subsystem (PLANNED) can
 * ingest it unchanged.
 */

export type AuditOutcome = "ok" | "deny" | "error";

export interface AuditActor {
  /** "user" for an authenticated end user; "service" for a system principal. */
  readonly kind: "user" | "service";
  /** Opaque id — a Better Auth user id, or a named service principal id. */
  readonly id: string;
}

export interface AuditEvent {
  /** Dotted event name, e.g. "tenant.resolution", "system.tenant.provisioned". */
  readonly type: string;
  readonly outcome: AuditOutcome;
  /** Stable machine reason code (deny/error only), never a raw error message. */
  readonly reasonCode?: string;
  readonly actor?: AuditActor;
  readonly tenantId?: string;
  /** For SystemDataAccess events. */
  readonly reason?: string;
  readonly correlationId?: string;
  /** Small bag of SAFE scalar detail (ids, counts, enum values). No secrets. */
  readonly detail?: Readonly<Record<string, string | number | boolean | null>>;
}

/** ISO-8601 timestamp; overridable for deterministic tests. */
let clock: () => string = () => new Date().toISOString();

/** Test hook — restore with `setAuditClock(null)`. */
export function setAuditClock(fn: (() => string) | null): void {
  clock = fn ?? (() => new Date().toISOString());
}

/**
 * Emit one audit event as a single structured JSON line on stdout. The
 * `proteusAudit: true` marker lets log processors select these deterministically.
 */
export function emitAuditEvent(event: AuditEvent): void {
  const line = {
    proteusAudit: true,
    at: clock(),
    ...event,
  };
  console.log(JSON.stringify(line));
}
