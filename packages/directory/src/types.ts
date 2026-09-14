/**
 * Public DTO contracts for `@proteus/directory` (ADR-023). Every field here is
 * SAFE display identity only — see `packages/database/src/directory-repositories.ts`
 * for the exact `User` fields selected. None of these ever carries a Better
 * Auth session/credential/2FA field, a `TenantMembership` row, or a role/
 * permission/control-plane detail.
 */

/**
 * One Tenant member's safe display identity. `name` and `email` are both
 * NON-NULL at the database level (`User.name String`, `User.email String` —
 * Better Auth requires both at sign-up), so no fallback/placeholder value is
 * ever invented here — if a field were ever absent this would be a schema
 * violation, not a display-layer concern.
 */
export interface TenantMemberSummary {
  readonly userId: string;
  readonly name: string;
  readonly email: string;
}

/** Cursor-pagination input (ADR-013's `AuditPage` shape — no offset pagination, no filters in v1). */
export interface TenantMemberPage {
  readonly cursor?: string;
  readonly limit?: number;
}

/** One page of `listTenantMembers`. `nextCursor` is `null` on the last page. */
export interface TenantMemberPageResult {
  readonly members: readonly TenantMemberSummary[];
  readonly nextCursor: string | null;
}
