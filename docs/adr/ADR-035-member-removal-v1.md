# ADR-035 — Member Removal v1

Status: ACCEPTED
Implementation: IMPLEMENTED (Unreleased — see `CHANGELOG.md`).
`packages/database/src/access-repositories.ts` (`removeTenantMember`,
`MemberRemovalRefusedError`, `MEMBER_REMOVED_EVENT`, re-exported from
`@proteus/database/access`); `packages/access/src/server/admin.ts`
(`removeMember`) and `src/errors.ts` (`MemberNotRemovableError`,
`MemberNotRemovableReason`); `packages/audit/src/event-names.ts`
(`ACCESS_MEMBER_REMOVED`); `apps/web/lib/permissions.ts` (`removeMember`
re-exported); `apps/web/app/actions/tenant-members.ts`
(`removeMemberAction`); `apps/web/components/workspace/remove-member-button.tsx`;
`apps/web/app/workspace/members/page.tsx` (wired in);
`apps/web/messages/{en-US,pt-BR}.json` (`workspace.members.removeMember`).
Tests: `packages/access/test/member-removal.test.mjs` (real database) and
`apps/web/test/workspace-member-removal.test.mjs` (source-level). See
Validation.
Extends: ADR-030 (Manage Member Access v1)
Relates to: ADR-011 (tenant isolation), ADR-012 (RBAC), ADR-013 (audit),
ADR-015 (invitations — reactivation of a revoked membership), ADR-029
(tenant roles), ADR-033 (Platform Admin tenant-data boundary)
Date: 2026-12-24

## Context

`TenantMembershipStatus.REVOKED` exists in the schema, and tenant resolution
already refuses any membership that is not `ACTIVE`, but no operation set it.
ADR-030 lets an administrator remove a member's roles, which leaves a
role-less member who still resolves the tenant. A member could not be removed
from a tenant, so access granted through an invitation (including support
access, ADR-033 §3) could not be fully withdrawn.

## Decision

### 1. One transactional operation

`removeTenantMember(scope, { targetUserId, actorUserId, correlationId? })` in
`@proteus/database/access` runs ONE transaction that:

1. refuses self-removal;
2. loads the target's `ACTIVE` membership in the scope's tenant (refuses if
   there is none);
3. refuses if the target holds any protected role;
4. sets the membership to `REVOKED`, guarded on `status: ACTIVE` so a
   concurrent removal cannot apply twice;
5. deletes every role assignment the target holds in that tenant;
6. writes a tenant-owned `AuditEvent` `proteus.access.member.removed`
   (`resourceType: "tenant_membership"`, `resourceId` = membership id,
   metadata: `targetUserId`, `removedRoleCount`, `removedRoleKeys`).

Any failure rolls everything back. The tenant comes only from the branded
`TenantScope`, and every query filters on it. The membership row is kept,
not deleted: a later invitation reactivates it (ADR-015).

### 2. Service surface and permission

`removeMember({ actor, tenant, targetUserId, correlationId? })` in
`@proteus/access/server` is gated by `proteus.access.assignment.write`. That
permission already lets an administrator withdraw every non-protected role a
member holds (ADR-030), so removing the member adds no new authority, and no
new permission is introduced: no registry sync and no new grant for derived
products. A refusal is thrown as `MemberNotRemovableError` with a stable
`reason`.

### 3. Protections (unconditional)

The caller's own authority never overrides these:

- `PROTECTED_ROLE`: a member holding OWNER, a system role or a grants-all
  role cannot be removed here. This uses the same `roleIsAssignable` rule as
  the role surfaces (ADR-029/030/031). It covers the tenant's last OWNER and
  also any co-owner. OWNER changes stay on the bootstrap/recovery path.
- `SELF_REMOVAL`: the actor cannot remove their own membership. Leaving a
  tenant is a separate capability that is not designed yet.
- `NOT_A_MEMBER`: the target has no `ACTIVE` membership in this tenant. This
  includes a member of another tenant and a member already removed.

### 4. Effect on access

Tenant resolution checks the membership on every request (ADR-011), so the
removed member is refused (`NOT_A_TENANT_MEMBER`) from their next request on.
No session is revoked; the session stays valid for the user's other tenants.

### 5. The Members page — "Remove"

`/workspace/members` shows a "Remove" action next to "Manage access", in the
same column gated by `authorize()` for `proteus.access.assignment.write`. It
is hidden on the viewer's own row and for members holding a protected role.
Confirmation uses the canonical `AlertDialog`. `removeMemberAction`
re-resolves the actor and the tenant and re-checks the permission; hiding the
button is never the enforcement.

## Consequences

- An administrator can fully withdraw a member's access, including
  invitation-based support access.
- The removal is a durable entry in the tenant audit log, written in the same
  transaction as the change.
- Pending invitations addressed to the removed user are not revoked; they are
  managed separately (ADR-015).
- Not included: removing an OWNER, leaving a tenant yourself, bulk removal,
  and ending other sessions or caches. The effect on sessions opened before
  the removal is verified separately (backlog SEC-ID-03).

## Agent Guidance

- Remove a member only through `removeMember` (via `apps/web/lib/permissions.ts`).
  Never set `TenantMembership.status` or delete `RoleAssignment` rows directly.
- Do not add a path that removes an OWNER through this surface.

## Validation

- `packages/access/test/member-removal.test.mjs` (real database): a removal
  sets `REVOKED`, removes roles and records the audit event, and the next
  resolution is refused; a role-less member can be removed; an OWNER (last or
  co-owner) cannot be removed by an ADMIN or another OWNER; self-removal is
  refused; an actor without the permission is denied; a non-member, a second
  removal and a member of another tenant are refused with `NOT_A_MEMBER`.
- `apps/web/test/workspace-member-removal.test.mjs` (source-level): wiring,
  permission re-check order, hidden-row rules and en-US/pt-BR messages.

## References

- `docs/adr/ADR-030-manage-member-access-v1.md`
- `docs/adr/ADR-033-platform-admin-tenant-data-boundary-v1.md`
- `docs/BACKLOG_FOUNDATION.md` (SEC-ID-02)
