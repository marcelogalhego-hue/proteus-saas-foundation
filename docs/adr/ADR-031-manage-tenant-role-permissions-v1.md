# ADR-031 — Manage Tenant Role Permissions v1

Status: ACCEPTED
Implementation: IMPLEMENTED (`packages/database/src/access-repositories.ts`
(`AccessRepository.listRolePermissions`; `grantPermission`/`revokePermission`
hardened); `packages/access/src/errors.ts` + `src/index.ts`
(`RolePermissionsNotEditableError`); `packages/access/src/server/admin.ts` +
`server/index.ts` (`listTenantRoles`, `TenantRoleWithPermissions`;
`grantPermissionToRole`/`revokePermissionFromRole` hardened);
`apps/web/lib/permissions.ts` (re-exports); `apps/web/app/workspace/roles/page.tsx`,
`app/actions/tenant-role-permissions.ts`, `components/workspace/role-permissions-sheet.tsx`
(new); `apps/web/messages/{en-US,pt-BR}.json` (`workspace.roles`). Gated by
`packages/access` (`test/manage-role-permissions.test.mjs`, 11 real-DB) and
`apps/web` (`test/workspace-role-permissions.test.mjs`, 13 source-level) —
see Validation.)
Refines: ADR-012 (Access/RBAC Foundation v1), ADR-024 (Product Permission
Registry Runtime Contract — the active registry this reads generically),
ADR-029 (Tenant Roles v1 — `assignRole`'s OWNER-protection precedent, and the
deferred Product-owned role-policy extension this ADR adds a constraint to),
ADR-030 (Manage Member Access v1 — the sibling screen and pattern this
mirrors)
Date: 2026-09-24
Implemented: 2026-09-24

## Context

A pilot product (the first real consumer) hit a genuine gap: an OWNER (or anyone
else with `proteus.access.role.write`) had a complete backend for editing a
role's permissions (`grantPermissionToRole`/`revokePermissionFromRole`,
ADR-012) but **no UI at all** to use it. ADMIN's own default permission set
(ADR-029) is fixed at provisioning; there was no way to add a Product
permission to it, remove one, or inspect what a role currently grants,
without a database console.

Auditing the existing mutation surface for reuse (per this task's explicit
instruction to inspect first and add only what's missing) surfaced two real
gaps, both closed here:

1. **No read seam existed for "what does role X currently grant."**
   `AccessRepository` had `grantPermission`/`revokePermission` but nothing to
   list a role's own `RolePermission` rows — every existing read
   (`readEffectiveAccess`) is keyed by *user*, not by *role*.
2. **`revokePermission` had no protection at all** against touching OWNER
   or a system role — only `grantPermission` did (an `isSystem`-only check,
   not even checking `grantsAllInTenant`). This mirrors the exact
   `assignRole`/`unassignRole` asymmetry ADR-030 closed for the assignment
   side; here it is the identical asymmetry on the permission-editing side.
   It was latent (nothing before this ADR let a non-owner reach either
   function against OWNER's roleId in practice), but exposing this surface
   in a UI is exactly the moment to close it, not defer it.

## Decision

### 1. `listRolePermissions` — the new database-layer read

`AccessRepository` (`packages/database`) gains
`listRolePermissions(roleId): Promise<string[]>` — the explicit
`RolePermission` ids for one role, tenant-scoped by the same ambient
`TenantScope` every other method on this repository uses. A
`grantsAllInTenant` role (OWNER) always returns `[]` here — it grants
everything through that flag, never through explicit rows; the UI must
render that case as "grants all," never as "has zero permissions."

### 2. `grantPermission`/`revokePermission` hardened symmetrically

Both now check `isSystem || grantsAllInTenant` before touching anything
(previously only `grantPermission` checked, and only `isSystem`). A role
that fails this check is refused before the FK/registry checks ever run.

### 3. `listTenantRoles` — the new admin-layer read

`packages/access/src/server/admin.ts` gains `listTenantRoles({ actor, tenant })`,
returning **every** role in the tenant (unlike `listAssignableRoles`, which
filters OWNER/system/grants-all out) as
`{ id, key, name, protected, grantsAllInTenant, permissionIds }[]`. Gated by
`proteus.access.role.write` — the same permission that gates the mutation
itself, and the only permission ADR-012's vocabulary has for role
administration (there is no separate "role read" permission). Tenant-scoped
by construction; no membership is fabricated for a Platform Admin override
caller.

### 4. `grantPermissionToRole`/`revokePermissionFromRole` — unconditional protection

Both now fetch the role fresh and check `roleIsAssignable(role)` — the exact
same predicate `assignRole`/`unassignRole` already use — before doing
anything else, throwing the new `RolePermissionsNotEditableError` if the
role is OWNER, any system role, or any grants-all role. This is
**unconditional**: it does not matter who the caller is or how they reached
`proteus.access.role.write`. The pre-existing registry/catalog validation
(`AccessError("UNREGISTERED_PERMISSION")`) is unchanged and still runs
after this check for `grantPermissionToRole`.

### 5. The Roles page — `/workspace/roles`

A new page lists every role in the tenant. The **entire page** — viewing
AND editing — is gated by one `requirePermission("proteus.access.role.write")`
call; a denial renders the same neutral "Access denied" notice the Members
page uses. There is no partial/optional view here (unlike Members' several
independently-gated affordances) because seeing a role's permission grants
is itself sensitive RBAC configuration, and there is no separate read
permission to gate it more finely with.

- A `protected` role (OWNER, or a system/grants-all role) renders as a
  plain badge — "Grants all permissions" for OWNER, "Protected" for any
  other system role — with no edit control.
- An ordinary role renders an "Edit permissions" button opening a sheet
  listing **every permission in the active registry**
  (`permissionRegistry.list()`, already composed by `apps/web/lib/permissions.ts`
  per ADR-024), grouped only by namespace string. Nothing here hardcodes a
  namespace, a permission id, or a Product domain — a namespace the page has
  never heard of (e.g. a future `pilotapp.*`) renders exactly the same way
  as `proteus.*`.
- Grant/Remove call two new server actions
  (`grantRolePermissionAction`/`revokeRolePermissionAction`,
  `apps/web/app/actions/tenant-role-permissions.ts`), which independently
  re-establish the actor/`TenantContext` and re-check
  `proteus.access.role.write` before calling
  `grantPermissionToRole`/`revokePermissionFromRole`, mapping
  `RolePermissionsNotEditableError` → `"ROLE_PERMISSIONS_NOT_EDITABLE"` and
  any other `AccessError` (e.g. an unsynced catalog entry) →
  `"UNREGISTERED_PERMISSION"` — no new error taxonomy invented.

No role is created, no tenant is provisioned, and no Platform Admin state is
touched anywhere in this slice — it only edits `RolePermission` rows for a
role that already exists, through the existing admin surface.

### 6. A constraint recorded on ADR-029's deferred extension

ADR-029 deferred "Products built on Proteus may define additional
Product-specific roles and permissions through a future canonical
Product-owned configuration/bootstrap mechanism" without specifying that
future mechanism's reconciliation behavior. Now that an administrator can
explicitly revoke a permission through this ADR's editor, that future
mechanism's contract needs a stated constraint: **it must not silently
restore a permission an authorized administrator has explicitly revoked.**
Recorded as an addendum in `docs/adr/ADR-029-tenant-roles-v1.md` (§5),
explicitly scoped to that still-deferred, not-yet-designed mechanism — it
does **not** change ADR-029's own, already-shipped, narrower
`ensureDefaultTenantRoles` reassertion behavior for ADMIN's Foundation
default grant, which remains a disclosed trade-off reachable only through an
explicit operator-run `tenant-roles:ensure`, never automatically.

## Consequences

- An OWNER (or anyone else granted `proteus.access.role.write`) can now
  actually use the backend ADR-012 always had: inspect and edit any ordinary
  role's permissions, Foundation or Product, without a database console.
- The `revokePermission` hardening closes a real, previously-latent gap the
  same way ADR-030 closed `unassignRole`'s: editing a role's permissions is
  now symmetrically safe on both the grant and revoke side.
- `listTenantRoles` fetches each role's permissions with one query per role
  (no bulk variant in v1) — acceptable for a tenant's typically small role
  count; a bulk read is a future optimization, not a correctness concern
  (same trade-off ADR-030 already accepted for `listMemberRoles`).
- A future Product-owned role/permission bootstrap mechanism now has one
  more concrete, binding design constraint recorded ahead of its own ADR.

## Agent Guidance

- Do not add role creation, a new roles-management slice beyond permission
  editing, a tenant-provisioning hook, or a Product-specific migration here
  — this ADR is permission editing on EXISTING roles only.
- Do not render a `protected` role with any control that could grant or
  revoke its permissions — the badge-only rendering IS the OWNER/system/
  grants-all protection at the UI layer; the admin-layer guard is the
  enforcement, never the only layer.
- Do not hardcode a namespace or permission id anywhere in this slice — the
  whole point is that Foundation and Product permissions render identically,
  generically, from the active registry.
- Do not implement the deferred Product-owned role/permission policy
  mechanism here or treat this ADR as having designed it — §6 only records a
  constraint for whenever that future ADR is written.

## Validation

- `packages/access` (63; +11 real-DB, `test/manage-role-permissions.test.mjs`):
  `listTenantRoles` returns every role including OWNER/system/default
  ADMIN+MEMBER; OWNER is `protected`+`grantsAllInTenant` with an empty
  explicit permission list; a system role is `protected` but not
  `grantsAllInTenant`; an ordinary role reflects its real grants; fails
  closed without `role.write`; `grantPermissionToRole`/`revokePermissionFromRole`
  refuse OWNER (even when the caller IS the owner) and a system role
  unconditionally and symmetrically; an ordinary role remains fully
  editable (regression guard); an unregistered permission still throws
  `UNREGISTERED_PERMISSION` on an otherwise-editable role.
- `apps/web` (100; +13 source-level, `test/workspace-role-permissions.test.mjs`):
  the page reads from the canonical `lib/permissions.ts` seam; the whole
  page is gated by one `proteus.access.role.write` check before any role
  data is read; permission grouping is built generically from
  `permissionRegistry.list()` with no hardcoded namespace/id/Product name; a
  protected role renders a badge, never the edit sheet; both actions
  re-establish actor/tenant and re-check the permission before mutating and
  map both new error types to stable reasons; both revalidate
  `/workspace/roles`; no hardcoded role/override check, no
  `@prisma/client`/`better-auth`/`@proteus/database/*` import; no role
  creation/assignment/tenant-provisioning call anywhere in this slice; the
  sheet toggles only via the two server actions and shows an explicit empty
  state when nothing is registered.
- **Real functional check** (test database, no mocks): provisioned a tenant
  (default ADMIN/MEMBER present per ADR-029), listed roles and confirmed
  ADMIN editable / OWNER protected+grants-all with an empty explicit list,
  assigned ADMIN to a role-less member, confirmed the member was denied a
  Product-namespaced permission (`manualcheck.report.export`, never
  referenced by Foundation code) beforehand, granted it to ADMIN (the exact
  call the UI's Grant button makes), confirmed `listTenantRoles` reflected
  it and the member's `authorize()` call now allowed it
  (`ROLE_PERMISSION`), revoked it (the exact call the UI's Remove button
  makes) and confirmed the member was denied again — not silently restored
  — and confirmed granting/revoking against OWNER's own roleId is refused
  even when the caller is the owner. All 9 checks passed.
- `packages/database` (214) and `packages/invites` (32): full suites
  unaffected — confirms the `grantPermission`/`revokePermission` hardening
  introduced no regression.
- Scoped `tsc --noEmit` + `eslint` clean for `packages/database`,
  `packages/access`, and `apps/web`.

## References

- ADR-012 (Access/RBAC Foundation v1 — `grantPermissionToRole`/
  `revokePermissionFromRole`, the backend this ADR finally exposes),
  ADR-024 (Product Permission Registry Runtime Contract — the active
  registry `permissionRegistry.list()` reads), ADR-029 (Tenant Roles v1 —
  `assignRole`'s guard this mirrors; the deferred extension this ADR adds a
  constraint to), ADR-030 (Manage Member Access v1 — `unassignRole`'s
  symmetric hardening precedent and the sibling page/pattern this ADR
  reuses)
