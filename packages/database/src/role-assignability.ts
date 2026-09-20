/**
 * The ONE rule for "may this role be handed out through a normal invitation"
 * (ADR-015 §10): never the built-in OWNER, never a system role, never a
 * grants-everything role. Shared by the Invites persistence layer (which
 * enforces it at invite creation AND acceptance) and by `@proteus/access`'s
 * `listAssignableRoles` (which offers only roles that would pass) — so what a
 * selector shows and what the invite contract accepts can never drift.
 */
export function roleIsAssignable(
  role: { key: string; isSystem: boolean; grantsAllInTenant: boolean } | null,
): boolean {
  if (!role) return false;
  return role.key !== "owner" && !role.isSystem && !role.grantsAllInTenant;
}
