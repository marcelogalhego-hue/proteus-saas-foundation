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
 * Thrown by `assignRole()` when `roleId` refers to the built-in OWNER role, a
 * system role, or a role with `grantsAllInTenant` (ADR-029). This is
 * UNCONDITIONAL — even the caller's own OWNER status does not bypass it: the
 * generic role-assignment admin surface can never create a second OWNER or
 * hand out a grants-all role. OWNER assignment/replacement only ever happens
 * through the dedicated, audited bootstrap/recovery path
 * (`insertOwnerAccessTx` / `restoreOwnerAccessTx`, reached only via
 * `SystemDataAccess`), never here — the exact same rule Invites already
 * enforces for invitation-time role grants (`roleIsAssignable`, shared from
 * `@proteus/database`).
 */
export class RoleNotAssignableError extends Error {
  constructor(readonly roleId: string) {
    super(
      `Role "${roleId}" cannot be assigned through this operation — the built-in OWNER, a system role, and a ` +
        `grants-all role are never assignable here.`,
    );
    this.name = "RoleNotAssignableError";
  }
}

/**
 * Thrown by `grantPermissionToRole()`/`revokePermissionFromRole()` when
 * `roleId` refers to the built-in OWNER role, a system role, or a role with
 * `grantsAllInTenant` (ADR-031). UNCONDITIONAL, same posture as
 * `RoleNotAssignableError`: OWNER (and any system/grants-all role) manages
 * its permissions implicitly via `grantsAllInTenant`, never through explicit
 * `RolePermission` rows, so this generic role-permission admin surface can
 * never edit it — regardless of the caller's own authority. Reuses the exact
 * same `roleIsAssignable` predicate `assignRole`/`unassignRole` already
 * enforce for a different operation on the same protected-role set.
 */
export class RolePermissionsNotEditableError extends Error {
  constructor(readonly roleId: string) {
    super(
      `Role "${roleId}"'s permissions cannot be edited through this operation — the built-in OWNER, a system ` +
        `role, and a grants-all role manage permissions implicitly and are never editable here.`,
    );
    this.name = "RolePermissionsNotEditableError";
  }
}

/**
 * Why `removeMember()` refused (ADR-035). Stable, safe to show:
 *  - `NOT_A_MEMBER` — the target holds no ACTIVE membership in this tenant;
 *  - `PROTECTED_ROLE` — the target holds OWNER, a system role or a grants-all
 *    role (this also covers the tenant's last OWNER);
 *  - `SELF_REMOVAL` — the actor tried to remove their own membership.
 */
export type MemberNotRemovableReason = "NOT_A_MEMBER" | "PROTECTED_ROLE" | "SELF_REMOVAL";

/**
 * Thrown by `removeMember()` when the removal is refused for a reason other
 * than a missing permission (ADR-035). UNCONDITIONAL, same posture as
 * `RoleNotAssignableError`: no caller authority lets this surface remove an
 * OWNER — OWNER changes go through the bootstrap/recovery path only.
 */
export class MemberNotRemovableError extends Error {
  constructor(readonly reason: MemberNotRemovableReason) {
    super(`This member cannot be removed through this operation (${reason}).`);
    this.name = "MemberNotRemovableError";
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
