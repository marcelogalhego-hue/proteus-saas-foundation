import type { AccessDenyReason } from "./reason-codes.js";

/**
 * A programming / deployment fault in an authorization call — NOT a normal
 * "not allowed" outcome. `authorize()` throws this (it does not silently deny)
 * so the bug surfaces (ADR-012 §7). A normal deny is an `AccessDecision` with
 * `allowed: false`, never a throw.
 */
export type AccessErrorCode =
  | "MALFORMED_PERMISSION"
  | "UNREGISTERED_PERMISSION"
  | "NO_TENANT_CONTEXT"
  | "ACTOR_CONTEXT_MISMATCH"
  | "REGISTRY_DUPLICATE_ID"
  | "REGISTRY_NAMESPACE_MISMATCH"
  | "REGISTRY_MALFORMED_ID"
  | "REGISTRY_CONFLICT"
  | "NO_ACTIVE_REGISTRY";

export class AccessError extends Error {
  constructor(
    readonly code: AccessErrorCode,
    message: string,
  ) {
    super(message);
    this.name = "AccessError";
  }
}

/**
 * Thrown by `requirePermission()` on a normal deny. Carries the stable
 * `reason` code and the permission that was checked — nothing sensitive.
 */
export class AccessDeniedError extends Error {
  constructor(
    readonly reason: AccessDenyReason,
    readonly permission: string,
  ) {
    super(`Access denied (${reason}) for permission "${permission}".`);
    this.name = "AccessDeniedError";
  }
}
