/**
 * Invite-management permission vocabulary (ADR-015 §11).
 *
 * Proteus defines EXACTLY TWO invite permissions in v1. They are OWNED BY
 * `@proteus/invites`, NOT added to `@proteus/access`'s own `PROTEUS_ACCESS_PERMISSIONS`
 * list — the application composes them into the product registry with
 * `buildPermissionRegistry([...])` and reconciles the catalog with
 * `syncPermissionRegistry(...)`, exactly like `@proteus/audit`'s
 * `proteus.audit.read`.
 *
 *  - `proteus.invite.write` — create, revoke, resend invites.
 *  - `proteus.invite.read`  — list and view invites.
 *
 * OWNER holds both via `grantsAllInTenant`. A product may grant them explicitly
 * to a non-owner role.
 *
 * Acceptance and decline are NOT permission-gated: the recipient has no
 * `TenantContext` yet. They are gated by the single-use token plus a verified
 * matching email (ADR-015 §7, §12).
 */

export interface InvitePermissionDescriptor {
  readonly id: string;
  readonly namespace: string;
  readonly description: string;
}

export const PROTEUS_INVITE_PERMISSIONS: readonly InvitePermissionDescriptor[] = Object.freeze([
  {
    id: "proteus.invite.write",
    namespace: "proteus",
    description: "Create, revoke, and resend tenant invitations.",
  },
  {
    id: "proteus.invite.read",
    namespace: "proteus",
    description: "List and view tenant invitations.",
  },
]);

export const PROTEUS_INVITE_PERMISSION_IDS = Object.freeze(
  PROTEUS_INVITE_PERMISSIONS.map((d) => d.id),
) as readonly string[];

export const PROTEUS_INVITE_WRITE = "proteus.invite.write";
export const PROTEUS_INVITE_READ = "proteus.invite.read";
