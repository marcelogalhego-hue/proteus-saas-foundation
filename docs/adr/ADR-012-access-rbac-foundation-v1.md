# ADR-012 — Access / RBAC Foundation v1

Status: ACCEPTED
Date: 2026-09-07

## Context

ADR-005 (Proteus Access V1) established that `packages/access` is its own
boundary: a decision over `{ actor, tenant, action, resource, context }` →
`{ allowed, reasonCode }`, default-deny, with Permission / Policy / Entitlement
kept distinct and no DSL / custom-role builder / generic ABAC engine.

Two things in ADR-005 were written before ADR-011 made Organizations optional,
and need the same kind of sequencing refinement ADR-011 applied to ADR-002/003:

1. ADR-005's pipeline step 4 reads "system/**organization** role applicable".
   Organizations are now OPTIONAL / PLANNED (ADR-011) — Access v1 must resolve
   **tenant-scoped roles only**, with no Organization entity in the pipeline.
2. ADR-005's pipeline step 7 (entitlement) presupposes a commercial-capability
   layer that does not exist. Access v1 has **no entitlement step**.

This ADR also pins the concrete v1 surface: the schema, the resolver, the deny
taxonomy, the OWNER bootstrap, the database boundary, the permission-registry
model, and the logging posture.

ADR-012 is a **sequencing refinement of ADR-005**, not a replacement. Every
ADR-005 invariant still holds unless this document explicitly supersedes it.

## Decision

### 1. Tenant-scoped RBAC, fail-closed, server-only

The order is **Auth → TenantContext (Tenancy) → Access decision → tenant-bound
data access** (ADR-012 §14). Access consumes an already-resolved
`AuthenticatedActor` and an opaque `TenantContext`; it never calls Auth and
never re-resolves Tenancy. The engine starts at `deny(PERMISSION_NOT_GRANTED)`
and only an explicitly matched grant flips it to ALLOW. The only two v1 ALLOW
paths:

- an assigned role has `grantsAllInTenant = true` (the built-in OWNER) →
  `ALLOW / OWNER_ROLE`;
- the requested permission id is in the **union** of `RolePermission`s across
  the actor's `RoleAssignment`s in this tenant → `ALLOW / ROLE_PERMISSION`.

Everything else, and every unexpected error, denies.

### 2. Role model — one built-in

`Role` is TENANT-OWNED (UUIDv7, native `uuid`). `key` is an immutable machine
identifier unique per tenant; `name`/`description` are the mutable display.
`isSystem` and `grantsAllInTenant` are `true` **only** for the built-in
**`owner`** role. Proteus ships **exactly one** built-in role — `owner`,
created per tenant at provisioning, undeletable, key frozen. Proteus ships **no**
generic `admin` / `member` roles (they carry no universal semantics Proteus
could honor). Product-specific roles belong to the consuming product.

`owner` receives the `proteus.access.*` management permissions (and every other
permission) through `grantsAllInTenant`, **never** through explicit
`RolePermission` fan-out rows.

### 3. Permission representation

The canonical identity of a permission is a single namespaced dotted string:
`<namespace>.<resource...>.<action>` — lowercase, `[a-z0-9_]` segments, at
least three, first segment the namespace. `proteus` is reserved; every
consuming product owns its own namespace. `authorize()` accepts the string or
`{ namespace, resource, action }` and normalizes to the string.

### 4. PermissionDefinition identity — a deliberate ADR-007 exception

`PermissionDefinition` is a GLOBAL vocabulary catalog. Its `id` **is** the
canonical dotted string (`proteus.access.role.write`, `pilotapp.mission.close`).
This is a deliberate, documented exception to ADR-007's UUIDv7 rule, justified
by (a) it being a global catalog keyed by a stable canonical identifier and
(b) audit readability — `role_permission` rows and audit lines carry the
permission verbatim. **It is NOT a precedent for tenant-owned entity ids**,
which stay UUIDv7 (`Role`, `RolePermission`, `RoleAssignment` all use UUIDv7).

### 5. Built-in vs product-defined permissions — hybrid

- **Code registry = source of truth.** Proteus ships `PROTEUS_ACCESS_PERMISSIONS`;
  each consuming product ships its own `PermissionDescriptor[]`; the application
  composes them with `buildPermissionRegistry([...])` (rejects malformed ids,
  duplicates, namespace mismatches) and activates it with
  `ensureActivePermissionRegistry(...)` — idempotent, module-graph-local
  activation, called from the SAME server module graph that authorizes (see
  [ADR-024](ADR-024-product-permission-registry-runtime-contract-v1.md) —
  Product Permission Registry Runtime Contract v1; "once at startup" via a
  single hook is not sufficient under a bundler/runtime that can create
  several independent server module graphs). `setActivePermissionRegistry(...)`
  remains the lower-level, unconditional primitive (tests use it to swap
  registries freely between cases).
- **`PermissionDefinition` (GLOBAL) = synchronized catalog.** A persisted mirror
  so `RolePermission.permissionId` is a real FK and audits/queries have a stable
  catalog. Reconciled by an **explicit, idempotent maintenance operation**
  `SystemDataAccess.syncPermissionRegistry(entries)` — **not** run automatically
  on app boot (ADR-012 §13). It inserts new entries, reactivates + refreshes
  existing ones, and **deactivates (never deletes)** entries no longer
  registered, so historical `RolePermission` links stay valid; it returns
  `{ added, reactivated, deactivated, unchanged }`, requires a
  `SystemOperationContext`, and emits a structured audit line.

### 6. RoleAssignment — a separate table

`RoleAssignment` is TENANT-OWNED (UUIDv7), linking a tenant's `Role` to a
Better Auth `user.id` (TEXT). It is **not** a field on `TenantMembership` —
membership is association only (ADR-011), and one member may hold several roles
(union). `@@unique([tenantId, userId, roleId])`. No `expiresAt` / assigner /
principal-type columns in v1 (all additive later).

### 7. Direct permission grants — DEFERRED

Roles only in v1. No `UserPermission` / direct-grant table. The engine is
shaped so a `DirectGrant` permission source can be added later as one more
input to the same union, without a contract change.

### 8. OWNER bootstrap

At provisioning, in ONE transaction (`SystemDataAccess.provisionTenantWithOwnerAccess`
→ `insertTenantWithOwnerAndAccess`): `Tenant` → owner ACTIVE `TenantMembership`
→ `owner` `Role` (`isSystem`, `grantsAllInTenant`) → owner `RoleAssignment`.
For a tenant provisioned before Access existed:
`SystemDataAccess.bootstrapTenantOwnerAccess({ tenantId, ownerUserId })`
(role + assignment, one transaction). "OWNER has everything" is the explicit
`grantsAllInTenant` column the engine reads and reports as `OWNER_ROLE` — never
an implicit "first member = everything". Removing the last OWNER assignment is
refused (`LastOwnerRemovalError`).

### 9. AccessDecision contract

`authorize(input): Promise<AccessDecision>` — pure decision, returns a value.
Input: `actor` (`{ userId }` or `AuthenticatedActor` — already resolved),
`tenant: TenantContext` (REQUIRED), `permission` (string or parts), optional
`resource: { type, id? }` (v1: type-consistency check + audit only), optional
`context` (threaded to audit; not used for the v1 decision), optional
`correlationId`. Output:
`{ allowed: true, reason: "OWNER_ROLE" | "ROLE_PERMISSION", matchedRoleKeys }`
or `{ allowed: false, reason: <deny code> }`.

`authorize` throws `AccessError` only for a caller/deployment fault (malformed
permission, missing/forged `TenantContext`, actor/context mismatch, unregistered
permission in dev/test). A normal deny is never a throw.

`requirePermission(input): Promise<void>` — the enforcement helper: returns on
ALLOW, throws `AccessDeniedError` (`.reason`, `.permission`) on DENY. Both
shipped; no framework coupling (usable from Server Components, Server Actions,
Route Handlers, future jobs).

### 10. Resource model & RBAC/ABAC boundary

V1 makes **type-level (permission-string) decisions only**. `resource.id` does
not affect the outcome; `resource.type` is checked for consistency with the
permission and logged. Instance policies, ownership/attribute/relationship
conditions, a policy language, and explicit deny rules are **deferred to a
future ABAC/policy ADR**. The conceptual future rule: a contextual policy may
**restrict** an RBAC ALLOW (ALLOW → DENY) but must **never manufacture** an
ALLOW that RBAC did not grant — so default-deny and RBAC remain the floor.
**No speculative no-op policy machinery is built in v1** (ADR-012 §14); the
`resource` / `context` fields in the signature are the only forward
accommodation.

### 11. Deny taxonomy

Access owns ONLY its own codes; Auth/Tenancy failures are never Access reasons.
Client-safe, closed:

- `NO_ROLE_ASSIGNMENT` — the actor holds no role assignment in this tenant;
- `PERMISSION_NOT_GRANTED` — has role(s), none grants the permission;
- `UNREGISTERED_PERMISSION` — the permission id is not in the active
  registry/catalog (production DENY path; dev/test throws `AccessError`);
- `ACCESS_EVALUATION_ERROR` — unexpected error → fail closed.

Thrown `AccessError` codes (faults, not client-facing deny reasons):
`MALFORMED_PERMISSION`, `UNREGISTERED_PERMISSION`, `NO_TENANT_CONTEXT`,
`ACTOR_CONTEXT_MISMATCH`, and the `REGISTRY_*` codes. `POLICY_DENIED` /
`RESOURCE_SCOPE_DENIED` are reserved for the future policy layer — never
emitted in v1.

### 12. Proteus Access management permissions

`proteus.access.role.write` (create roles; grant/revoke role permissions) and
`proteus.access.assignment.write` (assign/unassign roles to users). OWNER holds
both via `grantsAllInTenant`. A product may grant them explicitly to a non-owner
role.

### 13. Database boundary — `@proteus/database/access`

Access persistence is exposed ONLY through the internal subpath
`@proteus/database/access`, lint-allowlisted to `@proteus/access`. It is **not**
on the general public `@proteus/database` entrypoint — so feature/application
code cannot create a `RoleAssignment` / `RolePermission` directly and thereby
bypass `@proteus/access`'s administrative permission checks. `SystemDataAccess`
(`@proteus/database/system`, allowlisted to `@proteus/tenancy` **and**
`@proteus/access`) remains the sole system/bootstrap path. Every tenant-owned
Access operation goes through the single `TenantContext`-bound
`createAccessRepository(scope)` aggregate repo (reads + admin writes; **no**
method accepts a `tenantId` override; `assertTenantScope` rejects a forged
scope). No `GenericRepository<T>`; no raw Prisma in `packages/access`.

### 14. Package dependency direction

`access → { auth (type-only: AuthenticatedActor), tenancy (type-only:
TenantContext), database (runtime: @proteus/database/access + /system),
server-only }`. `auth`, `tenancy`, and `database` **never** import `access`
(acyclic — ADR-001). `apps/web` gains `@proteus/access`.

### 15. Provisioning orchestration

Application composition + ONE atomic `SystemDataAccess` operation (§8). No
`@proteus/provisioning` package yet; extract one when a second consumer or
growth justifies it. Tenancy does not depend on Access — the tenant + membership
+ OWNER role + assignment transaction lives in `packages/database` (which owns
every model and the transaction primitive — ADR-006).

### 16. Tenant isolation interaction

`authorize` requires the opaque `TenantContext`; a forged one is rejected by
`assertTenantScope` inside the repo factory. Access data is read scoped to that
context, and the DB composite FK `(tenant_id, role_id) → role(tenant_id, id)`
makes a cross-tenant role link impossible even with a code bug. A wrong ALLOW
never crosses tenants — the caller's tenant-bound repository still filters by
the same context. Tenancy membership alone never yields an action (ADR-011).

### 17. Logging posture

Every DENY is logged; every admin mutation is logged; OWNER bootstrap and
registry sync are logged (from `SystemDataAccess`). **ALLOW decisions are NOT
logged** by default — low noise, low I/O (ADR-012 §6). One JSON line via the
shared structured sink (`{ proteusAudit: true, ... }`). A durable Audit/Event
Log **database** is a future foundation, not this.

### 18. RLS readiness

Every tenant-owned Access model (`Role`, `RolePermission`, `RoleAssignment`) is
RLS-ready per ADR-011: non-null `tenant_id uuid` FK → `tenant`, index,
tenant-inclusive uniqueness, tenant-inclusive composite relations.
`PermissionDefinition` is GLOBAL (no RLS, like `User`). **RLS is NOT enabled.**
Under the future *"PostgreSQL RLS and Tenant Transaction Context"* ADR, the
Access tenant-owned tables get `ENABLE`/`FORCE ROW LEVEL SECURITY` with the same
`tenant_id`-keyed policy as every other tenant-owned table, beneath the
repository layer, which remains.

## Supersession

ADR-012 supersedes: ADR-005's pipeline step 4 wording ("system/organization
role") — Access v1 resolves **tenant-scoped roles only, no Organization**; and
step 7 (entitlement) — **absent** in v1. Preserved unchanged: ADR-005's
default-deny, the distinctness of Permission / Policy / Entitlement, "no DSL /
custom-role builder / ABAC engine", "UI hiding never substitutes server
enforcement", "a reason code never leaks sensitive detail". Preserved from
ADR-011: `Tenant` ≠ `Organization`; `TenantMembership` is association only;
Organizations remain OPTIONAL / PLANNED; RLS PLANNED / not enabled.

## Rationale

One built-in role (OWNER) plus a product-agnostic permission string is the
smallest model that answers "may this actor do X here?" for a single-operator
micro-SaaS and a multi-role product alike, without forcing organizational
structure on the former. Keeping Access persistence behind an allowlisted
subpath — rather than the public `@proteus/database` entrypoint — is what makes
"you cannot grant yourself a role without going through a permission check"
true by construction, not by convention. The hybrid registry keeps the
permission vocabulary in version-controlled code (agent-reviewable) while a
persisted catalog gives referential integrity and an audit surface.

## Alternatives Considered

- **`TenantMembership.roleId`** — rejected: collapses the Tenancy↔Access
  boundary, forces one role per member, pushes an Access FK into the tenancy
  model.
- **Access repositories on the public `@proteus/database` entrypoint** —
  rejected in Phase 2 (was the Phase 1 recommendation): feature code could then
  write `RoleAssignment`s directly and bypass `@proteus/access`.
- **Auto-sync the permission registry on every boot** — rejected: a boot-time
  write with surprising side effects; an explicit idempotent deploy step is
  clearer and safer.
- **Log every ALLOW** — rejected for v1: noise and I/O; a future verbosity
  switch can add it when a consumer needs the full decision trail.
- **A reserved no-op policy slot in the engine** — rejected: speculative
  machinery with no requirement; the `resource`/`context` fields are enough
  forward accommodation.
- **Generic ABAC / policy DSL now** — rejected (ADR-005): cost and risk with no
  concrete requirement.

## Consequences

### Positive

- One authorization code path, default-deny, with a small closed deny taxonomy
  that is exhaustively testable.
- Application code physically cannot bypass Access admin checks to grant roles.
- Single-operator products carry one role and one assignment — no setup.
- RLS can be switched on later for the Access tables with no schema migration.

### Negative / Trade-offs

- A third allowlisted `@proteus/database/*` internal subpath to govern.
- `syncPermissionRegistry` is a deployment step teams must remember to run when
  the registry changes (documented).
- No client permission summary yet — permission-driven UI visibility waits for
  a concrete consumer requirement.

## Invariants

- Access consumes a resolved `AuthenticatedActor` + opaque `TenantContext`; it
  never calls Auth, never re-resolves Tenancy, never mints a `TenantScope`.
- Default is deny; the only ALLOW paths are `OWNER_ROLE` and `ROLE_PERMISSION`.
- Environment never changes an ALLOW outcome (only whether an unregistered
  permission throws or fails closed to DENY).
- `TenantMembership` is not an authorization decision.
- No tenant-scoped Access repository method accepts a `tenantId` override; a
  forged `TenantContext` is rejected.
- A cross-tenant `Role` link is impossible at the DB constraint level.
- `PermissionDefinition` id is the canonical string (GLOBAL catalog only) —
  tenant-owned Access entities use UUIDv7.
- Every tenant-owned Access model is RLS-ready; RLS is not enabled.
- `@proteus/database/access` is imported only by `@proteus/access`;
  `@proteus/database/system` only by `@proteus/tenancy` + `@proteus/access`.
- `access` is imported by no other package; the dependency graph stays acyclic.
- ALLOW decisions are not logged; DENY and admin mutations are.
- Organizations are not required and not implemented.

## Agent Guidance

- Do not authorize on `session.user.role` or `TenantMembership` — call
  `@proteus/access/server`'s `authorize` / `requirePermission`.
- Do not add an `if (role === ...)` check in a route/action to bypass Access.
- Do not expose Access repositories on the public `@proteus/database`
  entrypoint, and do not import `@proteus/database/access` from anywhere but
  `@proteus/access`.
- Do not run `syncPermissionRegistry` on app boot; it is a deploy step.
- Do not add an `Organization` model / step, a direct-grant table, a policy
  DSL, a client permission summary, or a durable audit table as part of Access
  v1 — each is a separate future decision.
- Do not enable RLS or add RLS policies before the dedicated future ADR.

## Validation

- Focused `node:test`: default deny; no role assignment; valid role permission
  → ALLOW; missing permission → deny; OWNER explicit ALLOW; multi-role union;
  cross-tenant `RoleAssignment` / `RolePermission` rejected by the composite FK;
  tenant A never sees tenant B roles/assignments; forged `TenantContext`
  rejected; unregistered permission fail-closed (throw in dev, DENY in prod,
  never ALLOW); admin ops permission-gated; registry duplicate/namespace/format
  validation; `SystemDataAccess` requires `SystemOperationContext`; provisioning
  atomicity; `syncPermissionRegistry` idempotency + deactivate/reactivate;
  concurrency / no ambient leakage; DENY logged, ALLOW not.
- One additive migration (`add_access_foundation`) produced with the host
  procedure, applied with `prisma migrate deploy`; `prisma migrate status`
  reports up to date; **no `ALTER` on any Better-Auth or tenancy table**.
- Scoped `tsc --noEmit` + `eslint` for `@proteus/database` and `@proteus/access`
  clean; `@proteus/tenancy` unchanged. A full repo-wide build/lint/test is
  **recommended and deferred** (resource-constrained host).

## References

- [ADR-005](ADR-005-proteus-access-v1.md) — Proteus Access V1 (refined here).
- [ADR-004](ADR-004-better-auth-boundary.md) — Better Auth Boundary.
- [ADR-011](ADR-011-tenancy-foundation-v1.md) — Tenancy Foundation v1.
- [ADR-006](ADR-006-prisma-data-access.md) — Prisma Data-Access Strategy.
- [ADR-007](ADR-007-migration-id-strategy.md) — Migration and ID Strategy.
- Future ADR (not written): *PostgreSQL RLS and Tenant Transaction Context*.
- Future ADR (not written): *Contextual Policy / ABAC for Proteus Access*.
- `packages/access/AGENTS.md`, `packages/database/AGENTS.md`,
  `docs/PRODUCT_CAPABILITIES.md`.
