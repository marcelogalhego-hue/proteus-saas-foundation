/**
 * Closed, client-safe reason codes for the Invites boundary (ADR-015 §30).
 *
 * These carry NO sensitive detail and NEVER reveal whether an email already has
 * a Proteus account. `INVITE_NOT_FOUND_OR_EXPIRED` deliberately collapses
 * not-found / expired / revoked / declined / already-accepted / raced into ONE
 * public code so the acceptance path cannot be used to probe invite state.
 */
export const INVITE_REASONS = Object.freeze([
  // public / acceptance path
  "INVITE_NOT_FOUND_OR_EXPIRED",
  "AUTH_REQUIRED",
  "EMAIL_NOT_VERIFIED",
  "INVITE_EMAIL_MISMATCH",
  "TENANT_NOT_AVAILABLE",
  "INVITE_ROLE_NOT_ASSIGNABLE",
  "SINGLE_TENANT_SCOPE_VIOLATION",
  "ACCEPTANCE_ERROR",
  // admin path (caller is already authorized inside the tenant)
  "ALREADY_ACTIVE_MEMBER",
  "INVITE_RESEND_TOO_SOON",
  "INVITE_NOT_FOUND",
  "INVITE_NOT_REVOCABLE",
  // Platform Admin Bootstrap Gate v1 (ADR-027): the installation has no
  // Platform Admin yet, so no invitation may introduce another User.
  "PLATFORM_ADMIN_SETUP_REQUIRED",
] as const);

export type InviteReason = (typeof INVITE_REASONS)[number];

/** The one error type the Invites boundary throws for an expected, safe failure. */
export class InviteError extends Error {
  readonly reason: InviteReason;
  constructor(reason: InviteReason, options?: { cause?: unknown }) {
    super(reason, options);
    this.name = "InviteError";
    this.reason = reason;
  }
}

export function isInviteReason(value: unknown): value is InviteReason {
  return typeof value === "string" && (INVITE_REASONS as readonly string[]).includes(value);
}
