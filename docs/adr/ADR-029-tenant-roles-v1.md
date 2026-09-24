# ADR-029 — Tenant Roles v1 (default ADMIN / MEMBER)

Status: ACCEPTED
Implementation: IMPLEMENTED (`packages/database/src/access-control-plane.ts`
(`ADMIN_ROLE_KEY`, `MEMBER_ROLE_KEY`, `DEFAULT_ADMIN_PERMISSION_IDS`,
`insertDefaultTenantRolesTx`, `ensureDefaultTenantRoles`, re-exported from the
public `@proteus/database/access` subpath); `packages/database/src/tenancy-control-plane.ts`
(wired into `insertTenantWithOwnerAndAccess`); `packages/database/src/system-data-access.ts`
(`SystemDataAccess.ensureDefaultTenantRoles`); `packages/database/src/installer-support.ts`
+ `installer.ts` (`runListAllTenants`, `runEnsureDefaultTenantRoles`);
`tooling/installer/src/db-installer.ts` + `commands.ts` + `cli.ts`
(`proteus tenant-roles:ensure`); `packages/access/src/errors.ts`
(`RoleNotAssignableError`) + `src/server/admin.ts` (`assignRole` hardening).
Gated by `packages/database` (`test/default-tenant-roles.test.mjs`, 8) and
`packages/access` (`test/tenant-roles-v1.test.mjs`, 8) — see Validation.)
Refines: ADR-012 (Access/RBAC Foundation v1 — the OWNER-only built-in role
model this ADR extends; ADR-012's mechanisms — `authorize()`, default-deny,
tenant-scoped `Role`/`RolePermission`/`RoleAssignment` — are unchanged)
Date: 2026-09-23
Implemented: 2026-09-23

## Context

ADR-012 gave every tenant exactly one built-in role, OWNER
(`isSystem: true`, `grantsAllInTenant: true`, undeletable, key frozen), and
left every other role to be hand-created by that OWNER through
`createRole`/`grantPermissionToRole`/`assignRole`. That was sufficient while
OWNER was the only privileged actor in a tenant, but it means a brand-new
tenant has no delegable administrative role at all: the owner cannot hand a
colleague day-to-day tenant administration (managing members, sending
invitations, assigning non-owner roles) without either sharing OWNER itself
(defeating the "protected superadministrator" semantics ADR-012 built) or
manually reconstructing an admin role, permission-by-permission, in every
tenant.

Platform Admin (ADR-027) is a separate, global authority (installation
bootstrap / cross-tenant operations) and must stay that way — it is not a
tenant role and must never gain a `TenantMembership`.

A prior audit of `assignRole` (`packages/access/src/server/admin.ts`), done
while implementing this ADR, found it had **no protection at all** against
assigning the OWNER role — or any other `isSystem`/`grantsAllInTenant`
role — to an arbitrary user. This was harmless while only OWNER itself held
`proteus.access.assignment.write` (nothing else could reach `assignRole`),
but this ADR requires granting that exact permission to a non-owner (ADMIN),
turning the gap into a live privilege-escalation path: an ADMIN could assign
themselves (or anyone) the OWNER role. This had to be closed as part of this
change, not deferred.

## Decision

### 1. Every tenant gets two default, ordinary roles: ADMIN and MEMBER

Provisioning a tenant (`insertTenantWithOwnerAndAccess`, ADR-012 §4) now also
creates, in the SAME transaction as the Tenant + owner membership + OWNER
role/assignment:

- **`admin`** (`ADMIN_ROLE_KEY`) — delegated tenant administrator. Ordinary
  role: `isSystem: false`, `grantsAllInTenant: false`. Granted exactly
  `DEFAULT_ADMIN_PERMISSION_IDS`:
  - `proteus.directory.read` — see the member directory
  - `proteus.invite.read` — see pending/past invitations
  - `proteus.invite.write` — send/revoke/resend invitations
  - `proteus.access.assignment.write` — assign/unassign a role (subject to
    §3 below — never OWNER)

  Deliberately **excluded**: `proteus.access.role.write` (creating roles /
  granting or revoking a role's permissions is OWNER-only authority — ADMIN
  administers people, not the permission model itself) and every
  `grantsAllInTenant`/global/Platform Admin authority. ADMIN never
  automatically receives any Product-namespaced permission.
- **`member`** (`MEMBER_ROLE_KEY`) — ordinary tenant member. Also
  `isSystem: false`, `grantsAllInTenant: false`. Granted **no** permissions
  by default.

Neither role is assigned to anyone at creation — the owner's own OWNER
assignment is the only `RoleAssignment` provisioning still creates. ADMIN and
MEMBER exist so they are immediately assignable, through the same
invitation mechanism (ADR-028's `listAssignableRoles`/`roleIsAssignable`,
unchanged) or through `assignRole` directly, by the tenant's owner (or anyone
later granted `proteus.access.assignment.write`).

Unlike OWNER, ADMIN and MEMBER are **not protected** — they are ordinary
roles an owner can rename, re-permission, or (if ever unassigned) delete
through the existing generic role-admin surface, exactly like any
owner-created role. Only their *existence and starting grant* are a
Foundation default.

### 2. Existing tenants: idempotent backfill, no manual SQL

`ensureDefaultTenantRoles({ tenantId })` (`packages/database`) is the same
logic (`insertDefaultTenantRolesTx`) run standalone, outside provisioning:

- Creates ADMIN/MEMBER if either is missing (matched by `key`); otherwise
  reuses the existing row unchanged (name/description are creation-only —
  never rewritten).
- Grants any `DEFAULT_ADMIN_PERMISSION_IDS` id to ADMIN that is both
  **currently active in the global permission catalog** and **not already
  granted**. An id not yet active (e.g. `permissions:sync` hasn't run for it
  on this deployment) is silently skipped, never thrown on — the function is
  safe to run before the catalog is fully caught up, and safe to re-run
  after.
- Never touches `TenantMembership` or `RoleAssignment` — this is a rule
  addition, not a membership change.
- This re-assertion is a **standing baseline**, not a one-time seed: calling
  it again will restore a default ADMIN permission an operator manually
  revoked (there is no role editor yet to make "deliberate revocation" a
  distinguishable, trackable state from "not yet backfilled" — both are
  just an absent `RolePermission` row). It is still purely **additive** — it
  never revokes an extra permission an operator granted beyond the default
  set, and never re-creates or renames an existing role.

`proteus tenant-roles:ensure` (new CLI command, `tooling/installer`) iterates
every tenant (`SystemDataAccess.listAllTenants()`) and calls
`ensureDefaultTenantRoles` for each — an explicit, operator-run deploy step,
the same posture ADR-012 §13 already established for `permissions:sync`
("explicit deploy step, never on app boot"). Supports `--dry-run`. This is
the sanctioned backfill path — no hand-written SQL migration or manual
console session is needed or supported.

### 3. `assignRole` unconditionally refuses a non-assignable role

`packages/access/src/server/admin.ts`'s `assignRole` now checks
`roleIsAssignable(role)` (the same rule `packages/database`'s
`role-assignability.ts` already defines and Invites already enforces at
invitation creation/acceptance) before creating the assignment, and throws
the new `RoleNotAssignableError` if the target role is OWNER, any other
`isSystem` role, or any `grantsAllInTenant` role.

This check is **unconditional** — it does not matter who the caller is or
what permission let them reach `assignRole`. Even the tenant's own OWNER
cannot use this generic admin surface to hand OWNER (or a second
grants-all role) to someone else; OWNER assignment/recovery only ever
happens through the dedicated bootstrap/recovery path
(`SystemDataAccess.provisionTenantWithOwnerAccess` /
`bootstrapTenantOwnerAccess`, ADR-012/ADR-016). This closes the escalation
path described in Context: granting ADMIN `proteus.access.assignment.write`
can now never be used to mint a second OWNER.

### 4. Platform Admin stays separate

No part of this change creates a `TenantMembership` or a `RoleAssignment`
for a Platform Admin. ADMIN/MEMBER are ordinary per-tenant roles;
provisioning and backfill never look up or interact with
`PlatformAdmin`/`getInstallationReadiness()` (ADR-027). The two authority
models remain structurally independent, as ADR-027 established.

### 5. Product roles are explicitly out of scope — deferred

This ADR defines Foundation's own default tenant roles only. It does not
define, and this task does not implement, any Product-specific role, a role
editor, or a Platform Administration UI.

> Products built on Proteus may define additional Product-specific roles and
> permissions through a future canonical Product-owned configuration/bootstrap
> mechanism. Foundation supplies the RBAC infrastructure but does not define
> Product operational roles. This extension is deferred and must not be
> implemented in this task.

**Addendum (ADR-031, 2026-09-24) — a constraint on this deferred extension's
future contract:** a real permission editor for ordinary tenant roles now
exists (`/workspace/roles`, ADR-031 — Manage Tenant Role Permissions v1).
Whatever future canonical Product-owned configuration/bootstrap mechanism
eventually reconciles a Product's initial role/permission policy against a
tenant, **it must not silently restore a permission an authorized
administrator has explicitly revoked** through that editor (or any other
sanctioned admin surface). It must distinguish "never yet applied" from
"deliberately revoked" — e.g. a tombstone/exception record, a strictly
one-time bootstrap scope, or a version/generation marker consulted before
reconciling — never blind reassertion of a default set on every pass. This
is a hard requirement on that future mechanism's design, not a preference,
and is unaffected by the still-deferred status of the mechanism itself.

This is a DIFFERENT, narrower concern from §2's own default-permission
reassertion for ADMIN's FOUNDATION-defined starting grant
(`ensureDefaultTenantRoles`): that behavior is unchanged by ADR-031, remains
a disclosed trade-off (§"Consequences" below), and is reachable only through
an explicit, operator-run `tenant-roles:ensure` re-invocation — never
continuous, never triggered by viewing or editing a role in
`/workspace/roles`. Do not conflate the two; do not use this addendum to
justify changing §2's behavior without a dedicated ADR that solves the
underlying "was this revoked on purpose?" tracking problem for Foundation's
own defaults too.

## Consequences

- A new tenant is administratively usable from the moment it is created: the
  owner can immediately delegate day-to-day administration to a colleague by
  assigning ADMIN, without sharing OWNER.
- `assignRole` is now safe to expose behind a permission (ADMIN's
  `proteus.access.assignment.write`) other than OWNER's own
  `grantsAllInTenant` shortcut — a real hardening, not just a feature
  enabler.
- The default-permission reassertion behavior (§2) is a disclosed trade-off:
  until a role editor exists, "operator revoked this default on purpose" and
  "catalog caught up late" are indistinguishable, so the backfill always
  restores the default set. Extras are always preserved.
- `tenant-roles:ensure` joins `permissions:sync` as a required step in any
  deployment sequence for a tenant created before this ADR shipped.

## Agent Guidance

- Do not add a role editor, a Platform Administration UI, or any
  Product-specific role/permission in this area — deferred per §5, verbatim.
- Do not grant ADMIN `proteus.access.role.write` or any `grantsAllInTenant`
  authority "for convenience" — that is exactly the OWNER-only boundary this
  ADR preserves.
- Do not bypass `ensureDefaultTenantRoles`/`insertDefaultTenantRolesTx` with
  a hand-written SQL script for an existing tenant — use
  `proteus tenant-roles:ensure`.
- Do not weaken or special-case `assignRole`'s `roleIsAssignable` check for
  any caller, including OWNER itself.

## Validation

- `packages/database` (214; +8 real-DB): provisioning creates ADMIN + MEMBER
  alongside OWNER, neither `isSystem` nor `grantsAllInTenant`; ADMIN receives
  exactly `DEFAULT_ADMIN_PERMISSION_IDS` (never `role.write`, never a Product
  permission); MEMBER receives none; provisioning creates no extra
  membership/assignment; grants are skipped (never thrown) for a
  not-yet-active permission id and backfilled once the catalog catches up;
  `ensureDefaultTenantRoles` is idempotent (a second call grants nothing new,
  touches no membership/assignment, never duplicates a role); it never
  renames/re-creates an existing role and is additive-only for permissions
  (restores a revoked default, never revokes an operator-added extra);
  tenant-isolated (running it for tenant A never touches tenant B).
- `packages/access` (45; +8 real-DB, `test/tenant-roles-v1.test.mjs`): ADMIN
  is `ALLOWED`/`ROLE_PERMISSION` for every default permission and `DENIED`/
  `PERMISSION_NOT_GRANTED` for `proteus.access.role.write` and an unrelated
  permission; MEMBER is `DENIED`/`PERMISSION_NOT_GRANTED` (never
  `NO_ROLE_ASSIGNMENT` — MEMBER does hold a role, just zero permissions) for
  every default permission and for `role.write`/unrelated; `assignRole`
  rejects assigning OWNER with `RoleNotAssignableError` both when the caller
  is ADMIN and when the caller is the tenant's own OWNER, with no assignment
  created as a side effect; ADMIN/MEMBER remain normally assignable
  (regression guard).
- `packages/invites` (32) and `tooling/installer` (209): full suites
  unaffected — confirms the `@proteus/database/access` export addition and
  the `assignRole` hardening introduced no regression.
- Scoped `tsc --noEmit` (build) + `eslint` clean for every touched package
  (`packages/database`, `packages/access`, `packages/invites`,
  `tooling/installer`).

## References

- ADR-012 (Access/RBAC Foundation v1 — OWNER model, `authorize()`,
  default-deny), ADR-015/ADR-028 (Invites — `roleIsAssignable`, shared
  invariant this ADR reuses for `assignRole`), ADR-016 (`bootstrapTenantOwnerAccess`
  — the sanctioned OWNER-recovery path, unaffected by §3), ADR-027 (Platform
  Admin Bootstrap Gate — the separate global authority this ADR does not
  touch)
