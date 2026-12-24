# ADR-030 — Manage Member Access v1

Status: ACCEPTED
Implementation: IMPLEMENTED (`packages/access/src/server/admin.ts`
(`listMemberRoles`, `type MemberRole`; `unassignRole` hardened) + `src/server/index.ts`
re-export; `apps/web/lib/permissions.ts` (`assignRole`/`unassignRole`/`listMemberRoles`
re-exported); `apps/web/app/actions/tenant-members.ts` (`assignMemberRoleAction`,
`unassignMemberRoleAction`); `apps/web/components/workspace/manage-access-sheet.tsx`
(`ManageAccessSheet`); `apps/web/app/workspace/members/page.tsx` (wired in);
`apps/web/messages/{en-US,pt-BR}.json` (`workspace.members.manageAccess`).
Gated by `packages/access` (`test/manage-member-access.test.mjs`, 7 real-DB)
and `apps/web` (`test/workspace-manage-access.test.mjs`, 15 source-level) —
see Validation.)
Refines: ADR-012 (Access/RBAC Foundation v1), ADR-023 (Tenant Member
Directory v1 — the Members page this extends), ADR-028 (Tenant
Administration first slice — `/workspace/members`, `listAssignableRoles`),
ADR-029 (Tenant Roles v1 — the `assignRole` OWNER-protection precedent this
applies symmetrically to `unassignRole`)
Date: 2026-09-23
Implemented: 2026-09-23
Extended by: ADR-035 (Member Removal v1). References below to the Platform
Admin override describe ADR-019 behavior removed by ADR-033.

## Context

ADR-028 shipped `/workspace/members` with member/invite listing and an
optional role at invite time, but gave a tenant administrator no way to
change a role AFTER a member has joined — the only mutation surface was
`createInvite`'s one-time role grant. ADR-029 then gave every tenant real,
day-to-day-usable ADMIN/MEMBER roles, but ADMIN's own defining permission
(`proteus.access.assignment.write`) had nowhere to be exercised in the UI.
This ADR closes that gap: a small, focused screen for an authorized tenant
administrator (or an eligible Platform Admin, via the existing cross-tenant
override) to assign or remove a member's roles.

Auditing the existing mutation surface for reuse surfaced one asymmetry:
ADR-029 hardened `assignRole` to unconditionally refuse OWNER/system/
grants-all (`RoleNotAssignableError`), closing a self-escalation path once
ADMIN holds `assignment.write` — but `unassignRole` had no equivalent guard,
only the pre-existing "don't remove the LAST owner" check
(`LastOwnerRemovalError`). With ADMIN now holding `assignment.write`, an
ADMIN could call `unassignRole` on a CO-owner's OWNER assignment whenever a
tenant has more than one OWNER, stripping a legitimate owner's authority
without ever becoming one. This had to close before exposing `unassignRole`
through this UI, not be deferred.

## Decision

### 1. `listMemberRoles` — the new read half

`packages/access/src/server/admin.ts` gains `listMemberRoles({ actor, tenant,
targetUserId })`, returning that user's current role assignments in this
tenant as `{ id, key, name, protected }[]` — `protected: true` for OWNER, any
`isSystem` role, or any `grantsAllInTenant` role (the same `roleIsAssignable`
predicate, inverted). Gated by `proteus.access.assignment.write` — the same
permission that gates `listAssignableRoles` and the assign/unassign mutation
itself: whoever may change a member's roles may see what they currently
are. Tenant-scoped by construction (`createAccessRepository(tenant)`); no
membership is fabricated for a Platform Admin override target. A role-less
member (accepted an invitation with no role selected) simply returns `[]`,
not an error.

### 2. `unassignRole` hardened symmetrically with `assignRole`

`unassignRole` now also calls `roleIsAssignable` before touching anything,
throwing the SAME `RoleNotAssignableError` `assignRole` throws for OWNER, any
system role, or any grants-all role — unconditionally, regardless of the
caller's own authority (even the tenant's own OWNER cannot use this generic
surface to strip another OWNER). This is additive safety only: unassigning
an ordinary role (ADMIN, MEMBER, or any custom role) is completely
unaffected, and the pre-existing last-owner check remains for the one case
this new guard doesn't need to reach (a role is refused before the
last-owner count is ever read).

### 3. The Members page — "Manage access"

`/workspace/members` gains a "Manage access" action per ACTIVE member row
(all rows, by construction — `listTenantMembers` never returns anything but
ACTIVE membership), visible only when the viewer's own, INDEPENDENT
`authorize()` check for `proteus.access.assignment.write` allows it — this
check does **not** depend on `proteus.invite.write` (unlike the existing
invite-time role selector, which legitimately does, since it is offered
inside the invite flow). Opening it shows:

- **Current roles** — any `protected` role (OWNER) as a plain, non-removable
  badge; this is the only representation of a protected role anywhere in
  this screen, so OWNER can never be assigned, removed, or transferred
  through it.
- **Assignable roles** — the same tenant-scoped `listAssignableRoles` set
  Invites already offers, each with an Assign/Remove toggle reflecting
  whether the member currently holds it.

Clicking Assign/Remove calls one of two new server actions
(`apps/web/app/actions/tenant-members.ts`): `assignMemberRoleAction` /
`unassignMemberRoleAction`. Both independently re-establish the actor and
`TenantContext` and re-check `proteus.access.assignment.write` themselves
before calling `assignRole`/`unassignRole` — the sheet's own visibility is
UX only, never the enforcement, exactly like every other control on this
page. `RoleNotAssignableError` maps to a stable `"ROLE_NOT_ASSIGNABLE"`
reason string; nothing new is invented for `AccessDeniedError`/tenant-deny
reasons, which pass straight through.

No role or permission is created, edited, or deleted anywhere in this
slice — only existing `RoleAssignment` rows change, through the existing
Foundation admin surface.

### 4. Audit and tenant isolation — nothing new

Both mutations flow through the existing `createAccessRepository(tenant)` +
`logAccessMutation` path `assignRole`/`unassignRole` already used before this
ADR — no new audit mechanism, no new isolation primitive. Cross-tenant
safety is the same DB composite FK + tenant-scoped repository ADR-012
already established.

## Consequences

- A tenant administrator (or an eligible Platform Admin) can now complete
  the whole membership lifecycle from the UI: invite (with or without a
  role), and afterward assign/change/remove roles — including recovering a
  member who accepted without one.
- `unassignRole`'s hardening closes a real, previously-latent risk the same
  way ADR-029 closed `assignRole`'s: granting ADMIN `assignment.write` is now
  safe on BOTH sides of the role-assignment surface, not just one.
- `listMemberRoles` duplicates one `listRoles()` + `listAssignmentsForUser()`
  pair of reads per member row rendered (no bulk variant in v1) — acceptable
  for a first slice with no pagination yet; a bulk read is a future
  optimization, not a correctness concern.

## Agent Guidance

- Do not add a role editor, a Product-specific role, or a Platform
  Administration UI here — this screen only assigns/removes EXISTING
  assignable roles.
- Do not render a `protected` role with any control that could remove or
  reassign it — the badge-only rendering IS the OWNER protection at the UI
  layer; `unassignRole`'s guard is the enforcement layer, never the only
  layer.
- Do not gate "Manage access" behind `proteus.invite.write` — the two
  screens' permissions are independent by design (§3).
- Do not add a new error taxonomy for `RoleNotAssignableError` in
  `apps/web` — map it to a stable reason string exactly once, as done here.

## Validation

- `packages/access` (52; +7 real-DB, `test/manage-member-access.test.mjs`):
  `listMemberRoles` returns the owner's OWNER role marked `protected`,
  ADMIN's own role unprotected, and `[]` for a role-less member; fails
  closed without `assignment.write`; `unassignRole` refuses OWNER both when
  the caller is ADMIN and when the caller is the OWNER themselves, with no
  side effect; ADMIN/MEMBER remain normally removable (regression guard).
- `apps/web` (87; +15 source-level, `test/workspace-manage-access.test.mjs`):
  the page imports `listMemberRoles` from the canonical `lib/permissions.ts`
  seam (never `@proteus/access/server` directly); Manage Access is gated by
  its own, independent `authorize()` call; the column/sheet render only when
  allowed; each row passes its own member/current-roles/assignable-roles;
  both actions re-establish actor+tenant and re-check the permission before
  mutating and map `RoleNotAssignableError` to `"ROLE_NOT_ASSIGNABLE"`; both
  revalidate `/workspace/members`; no hardcoded role/override check, no
  `@prisma/client`/`better-auth`/`@proteus/database/*` import, no
  Product-specific naming, no role/permission-definition editing anywhere in
  this slice; the sheet renders a protected role as a plain badge with no
  click handler, computes `assignedIds` only from non-protected roles, and
  shows an explicit empty state for a role-less member.
- **Real functional check** (test database, no mocks): provisioned a tenant,
  created a member with an ACTIVE membership and NO role assignment
  (mirroring "accepted an invitation without a role"), confirmed
  `listMemberRoles` returned `[]`, confirmed the member was denied
  `proteus.invite.write` beforehand (`NO_ROLE_ASSIGNMENT`), read the
  assignable-roles list and located ADMIN (OWNER absent from it), called
  `assignRole` with it (the exact call `assignMemberRoleAction` makes),
  confirmed `listMemberRoles` now returned exactly ADMIN unprotected, and
  confirmed the RBAC effect was real: the member could now
  `proteus.invite.write` (`ROLE_PERMISSION` via `admin`) while still denied
  `proteus.access.role.write` (OWNER-only). All 8 checks passed.
- `packages/database` (214) and `packages/invites` (32): full suites
  unaffected — confirms the `unassignRole` hardening introduced no
  regression.
- Scoped `tsc --noEmit` + `eslint` clean for `packages/access` and
  `apps/web`.

## References

- ADR-012 (Access/RBAC Foundation v1), ADR-023 (Tenant Member Directory v1),
  ADR-025 (Foundation UI Ownership — `Sheet`/`Button`/`Badge`/`FormContainer`/
  `FormActions` reused unchanged), ADR-028 (Tenant Administration first
  slice, `listAssignableRoles`/`roleIsAssignable`), ADR-029 (Tenant Roles v1
  — the `assignRole` guard this ADR mirrors in `unassignRole`)
