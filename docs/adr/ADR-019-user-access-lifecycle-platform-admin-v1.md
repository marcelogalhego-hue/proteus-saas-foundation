# ADR-019 — User Access Lifecycle & Platform Admin Semantics v1

Status: ACCEPTED
Implementation: IMPLEMENTED (`UserAccessProfile` / `PlatformAdmin` models —
`packages/database/prisma/schema/foundation/platform.prisma`, migration
`20260912200000_add_platform_admin_and_user_access_scope`; the control plane —
`packages/database/src/user-access-control-plane.ts`; the runtime-gated
public surface — `packages/access/src/server/platform-admin.ts`; the central
SINGLE_TENANT activation gate wired into every membership-activation path —
`tenancy-control-plane.ts`, `access-control-plane.ts`, `invites-repositories.ts`;
the Platform Admin cross-tenant/RBAC superuser override —
`packages/tenancy/src/resolve.ts`, `packages/access/src/server/authorize.ts`;
mandatory 2FA enforced in `assignPlatformAdminTx`; the `platform-admin:set`
operator/bootstrap CLI command — `tooling/installer/src/commands.ts`. All
gated by focused `node:test` suites in `packages/database`, `packages/access`,
`packages/tenancy`, and `tooling/installer`.)
Date: 2026-09-13
Implemented: 2026-09-13
Superseded in part by: ADR-033 (ACCEPTED 2026-12-24; implementation PENDING) — §6, the
override at both call sites in §8, §9, and the override's Invariants and Agent
Guidance bullets. §1–§5, §7, and §10 stay in force. Until ADR-033 is
implemented, the code still behaves as described here.

## Context

The pilot product (`docs/BACKLOG_PILOT_DEPLOYMENT.md`) surfaced a Foundation
need unrelated to that pilot's own domain: Proteus has no installation-wide
identity above tenant RBAC. `Tenant` / `TenantMembership` / `RoleAssignment`
(ADR-011, ADR-012) are all **tenant-scoped** — nothing in the Foundation can
today act "for the installation" the way a database superuser acts across
every schema, and nothing bounds how many tenants a single `User` may hold an
ACTIVE membership in at once. Both gaps matter independently of any specific
consuming product:

1. **Operator oversight.** An operator/support identity for the whole
   installation — e.g. to inspect or fix a tenant without being enrolled as a
   member of every tenant that ever exists — has no representation. Making
   such an identity a tenant OWNER in every tenant would conflate two
   different things (installation-wide oversight vs. a tenant's own
   management) and would not scale as tenants are created.
2. **Tenant-access cardinality.** Nothing stops one `User` from being ACTIVE
   in an unbounded number of tenants, nor is there a place to decide whether
   that should ever be allowed for a given identity. Most installations want
   the conservative default — one person, one tenant — while still allowing
   specific identities (support staff, agencies) to legitimately hold several.

This ADR was implemented in two passes. The first pass (User Access Scope +
a Platform Admin **identity**) shipped `UserAccessProfile` / `PlatformAdmin`
and the `SINGLE_TENANT` activation gate, but deliberately kept Platform Admin
inert with respect to tenant RBAC — assigning it created no
`Role`/`RoleAssignment`/`TenantMembership`, and `authorize()` never consulted
it. That left the "operator oversight" need above still unmet: a Platform
Admin could not actually act inside a tenant without also being separately
granted a role there. The second pass — **Platform Admin Semantics v1** —
closes that gap: Platform Admin becomes a real, centrally-enforced global
superuser, with mandatory 2FA given the scope of that power.

## Decision

### 1. One global User identity

Better Auth's `User` (`packages/database/prisma/schema/foundation/auth.prisma`)
remains the single, global authentication identity (ADR-004). Everything below
is additional Proteus-owned state referencing `user(id)` by foreign key — the
same pattern `TenantMembership` and `RoleAssignment` already use — never a
column added to `user` itself.

### 2. UserAccessScope — SINGLE_TENANT | MULTI_TENANT

Every `User` has a global **access scope**, `UserAccessProfile.accessScope`:

- **`SINGLE_TENANT`** (the conservative default) — at most one ACTIVE
  `TenantMembership` at a time.
- **`MULTI_TENANT`** — no cardinality limit. This does **not** itself grant
  access to any tenant; `TenantMembership` still decides which tenants a
  MULTI_TENANT user can access. Scope only answers "how many," never "which."

Absence of a `UserAccessProfile` row means `SINGLE_TENANT` — the migration is
purely additive (no backfill, no `ALTER` on `user`); every pre-existing `User`
in an already-installed product (e.g. a pilot product) is `SINGLE_TENANT` by
omission until a Platform Admin explicitly changes it.

### 3. Only the Platform Admin may change a User's access scope

`setUserAccessScope` (`packages/access/src/server/platform-admin.ts`) is
RUNTIME-gated: it independently re-checks that the caller IS the current
Platform Admin (`PlatformAdminRequiredError` otherwise) rather than trusting
the caller — a tenant OWNER/Admin has no path to this function and cannot use
it even if invoked directly, since the check is in the function itself, not
left to callers.

### 4. Central, fail-closed SINGLE_TENANT enforcement

One gate, `assertMembershipActivationAllowedTx`
(`packages/database/src/user-access-control-plane.ts`), is called inside the
SAME transaction as every write that can make a `TenantMembership` ACTIVE,
BEFORE that write executes:

- Tenant provisioning / OWNER bootstrap (`tenancy-control-plane.ts`,
  `access-control-plane.ts`'s OWNER-recovery path).
- Invite acceptance (`invites-repositories.ts`).

A no-op for a MULTI_TENANT user, or for a SINGLE_TENANT user whose only
existing ACTIVE membership (if any) is already in the SAME tenant (idempotent
reactivation). Otherwise throws `SingleTenantScopeViolationError`. Read-your-
writes safe — always passed the transaction performing the activation, so a
concurrent activation cannot race past it.

Narrowing MULTI_TENANT → SINGLE_TENANT (`setUserAccessScopeTx`) fails closed
with `MultipleActiveMembershipsError` if more than one ACTIVE membership
currently exists. **Memberships are never auto-revoked** to make a narrowing
request fit — the caller must reduce membership count first.

### 5. Exactly one Platform Admin per installation

`PlatformAdmin` (`platform.prisma`) is a **fixed-id singleton row**
(`id = "platform-admin"`, enforced in application code, never guessed): a
second row can never be inserted — it would collide on that primary key — so
"at most one Platform Admin" is a database-enforced fact, not a convention.
Replacing the Platform Admin is an `UPDATE` of this one row's `userId`, never
a second `INSERT`.

### 6. Platform Admin Semantics v1 — global superuser, independent of tenant RBAC

The Platform Admin is the **true superuser of the installation**:

- May access and operate every ACTIVE tenant, **without** a
  `TenantMembership` in it.
- Tenant-scoped RBAC (`authorize()` / `requirePermission()`) **never blocks**
  an otherwise-valid administrative/product operation for the Platform Admin
  — checked independently of `Role`/`RoleAssignment`.
- **Not** "OWNER of every tenant." No synthetic `TenantMembership`,
  `Role`, or `RoleAssignment` is ever created for the override — it is a
  separate global authority layered ABOVE tenant RBAC, not a role inside it.
  `authorize()`'s decision returns `matchedRoleKeys: []` for this reason —
  there is, correctly, no role to point to.
- The same `User` may independently ALSO hold real tenant memberships/OWNER
  in one or more tenants; the two are unrelated. `packages/access/test/
  platform-admin.test.mjs` asserts both directions: being Platform Admin
  grants no tenant permission by itself, and being a tenant OWNER does not
  make you the Platform Admin.
- Still exactly one Platform Admin per installation (§5, unchanged).

### 7. Mandatory 2FA — not optional

A `User` without 2FA enabled can never become or remain an effective
Platform Admin:

- **At assignment**, `assignPlatformAdminTx`
  (`packages/database/src/user-access-control-plane.ts`) reads the target
  user's `twoFactorEnabled` inside the same transaction and throws
  `PlatformAdminRequiresTwoFactorError` if it is not `true`. This is the
  lowest layer, un-bypassable by any caller (CLI today; any future admin UI
  action) — the CLI additionally pre-checks it for a friendlier message, but
  correctness never depends on that pre-check.
- **Continuously, at every use of the override** — not only once at
  assignment. `getPlatformAdminEligibility()` /
  `isEligiblePlatformAdmin()` (`packages/database`, exposed through both the
  `@proteus/database/tenancy` and `@proteus/database/access` internal
  subpaths) read the Platform Admin's CURRENT `twoFactorEnabled` value live on
  every check. If a Platform Admin later disables 2FA (e.g. via the Better
  Auth account UI, outside this Foundation's control), the very next
  resolution/authorization check sees that immediately and the override
  simply stops applying — fail-closed by construction, with no separate
  mechanism needed to detect or react to the disable event. v1 does not hook
  the Better Auth 2FA-disable action itself to block it outright; making the
  override's own eligibility check live is the chosen enforcement mechanism
  (see Alternatives Considered).

### 8. The enforcement architecture — one shared predicate, two centralized call sites

Tracing an actual request: **Auth** resolves the actor → **Tenancy**
(`@proteus/tenancy`) resolves and validates a `TenantContext` → **Access**
(`@proteus/access`)'s `authorize()` makes the RBAC decision → the tenant-bound
repository performs the read/write. There is no single chokepoint that both
tenant-access and RBAC funnel through — they are two separate decisions — so
the Platform Admin override is centralized at **both**, sharing **one**
predicate rather than being reimplemented at either:

- **The shared predicate** — `getPlatformAdminEligibility()` /
  `isEligiblePlatformAdmin()` — lives once in
  `packages/database/src/user-access-control-plane.ts` (reading the singleton
  `PlatformAdmin` row joined with `User.twoFactorEnabled`), and is exposed to
  each consumer through its OWN existing internal subpath
  (`@proteus/database/tenancy` for `@proteus/tenancy`;
  `@proteus/database/access` for `@proteus/access`) — the same pattern those
  subpaths already use for their other plain, ungated reads (`findTenantById`,
  `findActiveMembership`, …). `packages/tenancy` and `packages/access` cannot
  depend on each other (acyclic, ADR-001), so the shared logic has to live in
  the lower layer both already depend on.
- **Tenancy side** (`resolve.ts`'s `resolveTenantContextForActor` /
  `validateTenantSelection`) — when no ACTIVE `TenantMembership` links the
  actor to the (existing, ACTIVE) tenant, an eligible Platform Admin is
  allowed through anyway. `TenantContext` gained `accessBasis:
  "TENANT_MEMBERSHIP" | "PLATFORM_ADMIN_OVERRIDE"` and a now-nullable
  `membership` (`null` exactly when the basis is the override — no fake
  membership is ever fabricated). `accessBasis` is informational (audit / a
  future "acting as Platform Admin" UI banner) — it is **not** itself
  consulted for the RBAC decision (next bullet), so it cannot be used to
  smuggle the override into a context it wasn't legitimately resolved for.
- **Access side** (`authorize()`) — re-verifies Platform Admin eligibility
  INDEPENDENTLY of `TenantContext.accessBasis`, before the ordinary
  `Role`/`RoleAssignment` lookup. This is deliberate, not redundant: a
  Platform Admin can also legitimately hold an ordinary, low-privilege
  `TenantMembership` in a tenant (§6), in which case `TenantContext` resolves
  via the normal membership path (`accessBasis: "TENANT_MEMBERSHIP"`) — the
  override must still apply there, so `authorize()` cannot rely solely on a
  flag set at resolution time. On a match, `authorize()` returns
  `{ allowed: true, reason: "PLATFORM_ADMIN_OVERRIDE", matchedRoleKeys: [] }`
  — a new, closed-set `ACCESS_ALLOW_REASONS` member alongside `OWNER_ROLE` /
  `ROLE_PERMISSION` (ADR-012 §3).
- **No ad-hoc bypass** exists, or may be added, anywhere else. Product/route
  code continues to call only `authorize()` / `requirePermission()`
  (ADR-012's "do not add an `if (role === ...)` check" rule extends
  unchanged to Platform Admin: do not special-case it in a route/action
  either).

### 9. v1 scope boundary: the override does not reach an INACTIVE tenant

Tenant existence and `status === "ACTIVE"` are still required even for the
Platform Admin — the override touches only the membership-requirement step,
not tenant-status. Administering a `PENDING` / `SUSPENDED` / `ARCHIVED`
tenant (e.g. to reactivate one) is a separate, not-yet-designed lifecycle
capability, deliberately deferred rather than folded into this change.

### 10. Bootstrap / `platform-admin:set` and existing installations

`platform-admin:set` (`tooling/installer/src/commands.ts`) is the narrow
operator/bootstrap mechanism, mirroring `tenant:bootstrap`'s shape
(ADR-016 §25): it NEVER creates a Better Auth user and NEVER auto-selects
one — `--email` must already belong to a real, `emailVerified` user who
ALREADY has 2FA enabled (§7 — the command refuses otherwise, with an
actionable message naming the missing precondition). It supports both a
fresh installation (no Platform Admin yet) and **promoting an existing
verified user on an already-installed product** — e.g. a pilot product — via
`--yes` to replace a different current Platform Admin non-interactively, or
an interactive confirmation prompt otherwise. Assigning a Platform Admin:

- Never creates, modifies, or removes any existing `User`, `Tenant`,
  `TenantMembership`, `Role`, or `RoleAssignment` — Platform Admin is purely
  an ADDITIONAL, separate global capability layered onto whatever already
  exists.
- Is idempotent for the same user (still updates `assignedAt`/`assignedBy` —
  a deliberate re-confirmation, not silently skipped) and requires
  confirmation (or `--yes`) to replace a DIFFERENT current Platform Admin.

For an installation with no Platform Admin assigned yet, Platform Admin
Semantics v1 (§6-§7) is simply inert — no override applies to anyone — until
an operator runs this command. Existing behavior for every User/Tenant is
therefore unchanged until that point.

## Rationale

Global superuser semantics enforced ONLY inside `authorize()`/`resolve.ts`
(rather than, say, a `role === "PLATFORM_ADMIN"` check sprinkled through
product code) keeps the invariant "product/route code only ever calls
`authorize()`" (ADR-012) intact, and keeps the override auditable and
revocable from exactly one place. Making 2FA a LIVE, continuously-checked
precondition of the override (rather than only a one-time assignment gate)
gets "mandatory, not optional" without requiring new plumbing at the Better
Auth 2FA-disable boundary — a smaller, more centralized change that still
fails closed the moment 2FA is off, for any reason.

## Alternatives Considered

- **Represent Platform Admin as a synthetic OWNER `RoleAssignment` in every
  tenant** (created on assignment, removed on replacement). Rejected: this
  is "OWNER of every tenant," explicitly not the intended semantics (§6);
  it would need a row per tenant, maintained on every tenant creation and
  every Platform Admin change, and would make Platform Admin
  indistinguishable from an ordinary OWNER in audit/UI.
- **Reuse the existing `SystemOperationContext` "service" actor** as the
  override mechanism. Rejected: that is a narrower, different mechanism —
  a trusted-internal-code marker for bootstrap/CLI/audit attribution
  (`packages/database/src/system-data-access.ts`), not a live end-user
  session bypass. Reusing it would let arbitrary code claim `kind: "service"`
  for a real request, defeating the opaque, tenancy-minted `TenantContext`
  invariant (ADR-011).
- **Enforce mandatory 2FA by hooking the Better Auth 2FA-disable action**
  to outright block disabling for the current Platform Admin. Deferred, not
  rejected outright: a real Better-Auth-boundary change, larger than this
  ADR's scope. The chosen live-eligibility-check design (§7) already
  achieves "mandatory, not optional" for the override's effect without it;
  revisiting the auth-boundary hook is a candidate future refinement, not a
  gap in the current guarantee.
- **Extend the override to INACTIVE tenants** (so Platform Admin could
  reactivate a `SUSPENDED` tenant directly). Deferred (§9) — "operate" for an
  inactive tenant is not yet a defined capability set; folding it in now
  would expand scope beyond what this ADR was asked to decide.

## Consequences

- Every `authorize()` call now does one extra, cheap, indexed read (the
  singleton `PlatformAdmin` row joined to `User.twoFactorEnabled`) before the
  ordinary `RoleAssignment` lookup — negligible (a 0-or-1-row table), traded
  for correctness of the superuser guarantee regardless of resolution path.
- `TenantContext.membership` is now nullable; the one production reader of
  that shape is `packages/tenancy/src/context.ts` itself. No other package or
  app reads `TenantContext.membership` (verified by repo-wide search) — the
  nullability change is contained.
- A Platform Admin who is NOT already `emailVerified` + `twoFactorEnabled`
  simply cannot be assigned — including via a fresh `proteus create` +
  `proteus install` flow with no users yet. An operator must complete normal
  sign-up + email verification + enabling 2FA in the running application
  BEFORE running `platform-admin:set`, exactly as `tenant:bootstrap` already
  requires for the first OWNER (ADR-016 §25).

## Invariants

- Exactly one `PlatformAdmin` row can ever exist (fixed primary key).
- Absence of a `UserAccessProfile` row means `SINGLE_TENANT`.
- `assertMembershipActivationAllowedTx` is called, in the SAME transaction as
  the activating write, on every path that can make a `TenantMembership`
  ACTIVE — no exceptions.
- `setUserAccessScopeTx` never auto-revokes a `TenantMembership` to satisfy a
  narrowing request; it fails closed instead.
- `assignPlatformAdminTx` never assigns/replaces the Platform Admin for a
  user without CURRENT `twoFactorEnabled = true`.
- `isEligiblePlatformAdmin` re-reads live state; no result is cached across
  requests.
- Platform Admin creates no `TenantMembership` / `Role` / `RoleAssignment` as
  a side effect of assignment or of the override being exercised.
- `authorize()`'s Platform Admin check is independent of
  `TenantContext.accessBasis` — the override holds regardless of which
  resolution path produced the context.
- The override never reaches a tenant whose status is not `ACTIVE`.
- `PlatformAdminRow`/`PlatformAdminEligibility` reads are exposed only through
  `@proteus/database/system` (CRUD/bootstrap), `@proteus/database/tenancy`
  (resolution override), and `@proteus/database/access` (RBAC override) — the
  public `@proteus/database` entrypoint never exposes them.

## Agent Guidance

- Do not create a synthetic `TenantMembership`, `Role`, or `RoleAssignment`
  to represent Platform Admin access — the override in `authorize()` /
  `resolve.ts` is the only sanctioned mechanism.
- Do not special-case Platform Admin (or any `role === ...` check) in a
  route/action to bypass Access — this extends ADR-012's existing rule
  unchanged.
- Do not reuse `SystemOperationContext` / the `"service"` actor kind as a
  stand-in for an end user's Platform Admin session.
- Do not cache `isEligiblePlatformAdmin`'s result across requests — the
  mandatory-2FA guarantee depends on it being read live.
- Do not extend the override to `PENDING` / `SUSPENDED` / `ARCHIVED` tenants
  without a dedicated ADR revisiting §9.
- Do not bypass `assignPlatformAdminTx`'s 2FA check from a new caller; if a
  future admin UI needs to assign a Platform Admin, it must go through the
  existing function, not a new write path.

## Validation

- Focused `node:test`, real dev Postgres, across four packages:
  - `packages/database`: `UserAccessProfile` default, SINGLE_TENANT
    enforcement across provisioning / OWNER-recovery, MULTI_TENANT widening
    and fail-closed narrowing, Platform Admin singleton assign/replace,
    independence from tenant OWNER, mandatory-2FA rejection and success, and
    `getPlatformAdminEligibility` reflecting live 2FA state (166 tests).
  - `packages/access`: `setUserAccessScope` RUNTIME gate, the RBAC override
    ALLOWing in a tenant with zero membership/role, no synthetic
    membership/role created, and the override NOT applying once 2FA is
    disabled (29 tests).
  - `packages/tenancy`: the cross-tenant override resolving a tenant with no
    membership, still requiring an explicit selector, still failing closed on
    an INACTIVE tenant, and not applying once 2FA is disabled — both
    `resolveTenantContextForActor` and `validateTenantSelection` (24 tests).
  - `tooling/installer`: `platform-admin:set`'s usage, not-found,
    unverified-email, missing-2FA, fresh-assign, no-op, and
    confirmed-replace paths, plus `--dry-run` (192 tests).
- Scoped `tsc --noEmit` + `eslint` clean for all four packages. A full
  repo-wide build/lint/test is **recommended and deferred**
  (resource-constrained host).

## References

- ADR-001 (acyclic package dependency graph)
- ADR-004 (Better-Auth boundary — `User` stays identity/session only)
- ADR-011 (Tenancy Foundation v1 — `TenantContext`, tenant isolation order)
- ADR-012 (Access RBAC Foundation v1 — `authorize()`, default deny, deny
  taxonomy, "do not bypass Access in a route/action")
- ADR-016 (Install/Bootstrap Foundation v1 §25 — the first-OWNER bootstrap
  shape `platform-admin:set` mirrors)
- `docs/BACKLOG_PILOT_DEPLOYMENT.md` (the pilot product context this
  Foundation need was identified from)
