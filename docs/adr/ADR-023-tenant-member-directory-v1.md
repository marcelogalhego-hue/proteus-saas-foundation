# ADR-023 — Tenant Member Directory v1

Status: ACCEPTED
Implementation: IMPLEMENTED (new package `@proteus/directory` —
`src/index.ts`, `src/server/query.ts` (`listTenantMembers`,
`getTenantMember`), `src/permissions.ts` (`proteus.directory.read`); new
`@proteus/database/directory` subpath (`directory-store.ts` +
`directory-repositories.ts`, `createTenantMemberReader`); the lint boundary
in `tooling/eslint/index.js` and `apps/web/eslint.restricted-imports.mjs`;
permission-registry composition in `tooling/installer/src/permissions.ts`;
boundary tests in `tooling/eslint/test/import-boundary.test.mjs` and
`apps/web/test/database-import-boundary.test.mjs`; functional tests in
`packages/directory/test/query.test.mjs`.)
Date: 2026-09-14
Implemented: 2026-09-14

## Context

A pilot product implemented optional Pilot ↔ User linking using only public
Foundation contracts, and can correctly validate whether a known User has
ACTIVE access to the resolved Tenant. But nothing in Foundation lets a
product (a) list the Users with ACTIVE access to the resolved Tenant, or (b)
resolve one active member by userId into safe display information — so a
product can enforce the relationship but cannot offer a proper member
selector without asking for and displaying raw User IDs. This is a generic
Foundation gap, not an pilot-specific one: any multi-tenant product
eventually needs a member picker.

## Decision

### 1. A new, small package: `@proteus/directory`

Mirrors `@proteus/audit`/`@proteus/invites`'s exact existing shape (a safe
barrel + a `/server` entrypoint + its own permission descriptor list), not an
addition to `@proteus/tenancy` (which exposes only context *resolution*, no
data read beyond it) or `@proteus/access` (which owns the authorization
*decision*, never a DTO/read of its own).

### 2. The public contract

```ts
// @proteus/directory
export interface TenantMemberSummary {
  readonly userId: string;
  readonly name: string;
  readonly email: string;
}
export interface TenantMemberPage {
  readonly cursor?: string;
  readonly limit?: number; // default 50, max 200 — same clamp @proteus/audit's queryAuditEvents uses
}
export interface TenantMemberPageResult {
  readonly members: readonly TenantMemberSummary[];
  readonly nextCursor: string | null;
}
export const PROTEUS_DIRECTORY_PERMISSIONS; // [{ id: "proteus.directory.read", ... }]

// @proteus/directory/server
export function listTenantMembers(tenantContext: TenantContext, page?: TenantMemberPage): Promise<TenantMemberPageResult>;
export function getTenantMember(tenantContext: TenantContext, userId: string): Promise<TenantMemberSummary | null>;
```

`name` and `email` are **not** nullable in the DTO because they are not
nullable in the schema (`User.name String`, `User.email String` — Better
Auth requires both at sign-up, `packages/database/prisma/schema/foundation/
auth.prisma`). No fallback/placeholder value is invented anywhere in this
seam; if either were ever absent that would be a schema violation to fix at
the source, not a display-layer concern to paper over.

### 3. `tenantId` comes from `TenantContext` only

Neither function accepts a `tenantId` parameter — it is derived exclusively
from the passed `TenantContext`. This is what makes cross-tenant enumeration
and global-User enumeration structurally impossible, not merely a policy
choice: there is no argument through which a caller could ask for a
different tenant's members or the whole installation's Users.

### 4. Data boundary — ACTIVE membership only, safe fields only

`getTenantMemberReader` (database layer) reads `User` (a GLOBAL model)
filtered by a real `TenantMembership` row: `tenantMemberships: { some: {
tenantId, status: "ACTIVE" } }`. A `REVOKED` membership, a membership in a
different tenant, or no membership at all all produce the same outcome —
absence from the list, and `null` from `getTenantMember` — indistinguishable
by design, so a caller can never learn "this user exists but belongs
elsewhere" versus "this user doesn't exist." The selected fields are exactly
`{ id, name, email }` — no `emailVerified`, `twoFactorEnabled`, `image`,
session/account/2FA data, and no `TenantMembership` field (`status`,
`createdAt`, membership `id`) or RBAC/role/permission detail ever leaves the
seam.

### 5. Authorization — caller-enforced `requirePermission`, no self-gating

Following `@proteus/audit`/`@proteus/invites`'s exact existing pattern:
`@proteus/directory` declares `proteus.directory.read`, but neither
`listTenantMembers` nor `getTenantMember` calls it — the application composes
`requirePermission("proteus.directory.read")` first. `@proteus/directory` has
**no runtime dependency on `@proteus/access`** — the same "no
self-gating, no `@proteus/access` import" discipline every existing
tenant-scoped Foundation read already follows, so this package cannot ever
accidentally diverge from the installation's actual RBAC configuration.

### 6. Platform Admin — comes entirely from existing Access/Tenancy semantics, never fabricated here

This package does not know or care how its `TenantContext` argument was
resolved. A context resolved via the Platform Admin cross-tenant override
(`accessBasis: "PLATFORM_ADMIN_OVERRIDE"`, ADR-019/021/022) works identically
to one resolved via a real membership — `listTenantMembers`/`getTenantMember`
read real `TenantMembership` rows for the tenant either way, never the
caller's own membership. Consequently: **the Platform Admin is listed as a
tenant member if and only if a genuine ACTIVE `TenantMembership` row exists
for them in that tenant** — the override itself is never fabricated into a
directory entry. Verified by a dedicated test (§Validation).

### 7. Restricted database seam: `@proteus/database/directory`

New subpath, allowlisted to `@proteus/directory` ONLY (mirroring `/audit`,
`/invites`, `/files`) — normal application code must not query
`User`/`TenantMembership` directly and bypass the safe-field boundary this
seam enforces. `packages/database` never imports `@proteus/directory`
(acyclic, ADR-001).

### 8. Pagination — cursor only, reusing `@proteus/audit`'s exact convention

`DEFAULT_LIMIT = 50`, `MAX_LIMIT = 200`, `Math.min(Math.max(1, limit ??
DEFAULT), MAX)` — identical to `queryAuditEvents`. No search/filter in v1;
nothing today demonstrates a need for it, and adding one later is a new,
separable decision (it would need its own cursor/sort-key redesign, not a
quiet parameter addition).

**Cursor/sort-key coupling, made explicit and tested:** ordered by `(name
ASC, id ASC)`; the cursor encodes exactly that pair
(`base64url("<name>|<userId>")`, splitting on the LAST `|` so a name
containing that character still isolates `userId` correctly) and the
"next page" `WHERE` clause compares the SAME pair with the SAME direction
(`OR: [{ name: { gt } }, { AND: [{ name: eq }, { id: { gt } }] }]`) — mirrors
`@proteus/database/audit`'s `${occurredAt}|${id}` cursor exactly, including
the reason it exists: `name` is not unique, so `userId` is the tiebreaker
that keeps the order (and therefore the cursor) deterministic even when two
members share a display name. The sort key and the cursor key are computed
in the same two functions in `directory-repositories.ts`, deliberately kept
next to each other, specifically to prevent the class of bug where a sort
column and a cursor column drift apart and pagination silently skips or
repeats rows.

## Rationale

Every design choice here is "reuse the existing pattern," not "invent a new
one": the package shape mirrors audit/invites, the pagination contract
mirrors audit's numbers and cursor technique exactly, the authorization
posture mirrors audit/invites' caller-enforced `requirePermission`, and the
database-subpath restriction mirrors every other package-owned internal
seam. The only genuinely new mechanism is the `User`-filtered-by-
`TenantMembership` relation query itself (§7), because that read direction —
"which Users belong to this tenant," as opposed to "which tenants does this
User belong to" — did not exist anywhere in Foundation before this ADR.

## Alternatives Considered

- **Add this to `@proteus/tenancy`.** Rejected — tenancy's entire public
  surface today is context *resolution*; it has no data-read capability
  beyond identity, and adding one would blur that boundary for a concern
  (safe display DTOs) tenancy has no other reason to own.
- **Add this to `@proteus/access`.** Rejected — access owns the authorization
  *decision* engine and its own admin operations; it does not own a DTO or
  read capability of its own even for its own admin needs (those live in
  `apps/web`). A directory read is not an authorization decision.
- **Gate on a bare resolved `TenantContext` alone, no permission.** Rejected
  — every existing Foundation read beyond raw tenant identity (`queryAuditEvents`,
  `listInvites`/`getInvite`) requires an explicit `requirePermission` call;
  member email addresses are at least as sensitive as invite metadata, so
  this seam is held to the same standard, not a weaker one.
- **Ship search/filter in v1.** Deferred, not rejected — no demonstrated
  need yet, and building it now would be speculative design against a
  cursor/sort-key contract that would need to change to accommodate it
  anyway.

## Consequences

- A new workspace package (`packages/directory`) and a new `@proteus/database`
  subpath exist; `pnpm-workspace.yaml` already covers `packages/*`, so no
  workspace-config change was needed, only `pnpm install` to link it.
- `tooling/installer`'s permission-registry composition
  (`PROTEUS_CORE_PERMISSION_LISTS`) now composes four Proteus-core lists
  instead of three; `proteus permissions:sync` picks up `proteus.directory.read`
  automatically on next run, same as any other core permission.
- `apps/web` (and any product) must add `@proteus/directory` as a dependency
  and call `requirePermission("proteus.directory.read")` before either
  function to actually use this capability — no application wiring is done
  by this ADR (no pilot-specific code, per scope).

## Invariants

- Neither `listTenantMembers` nor `getTenantMember` accepts a `tenantId`
  parameter — it is derived solely from `TenantContext`.
- `TenantMemberSummary` is exactly `{ userId, name, email }` — never a Better
  Auth field, a `TenantMembership` field, or an RBAC/role/permission detail.
- A `REVOKED` membership, a different tenant's membership, and "no such
  user" are all indistinguishable from the caller's side (absence / `null`).
- The Platform Admin appears in a tenant's directory if and only if a real
  ACTIVE `TenantMembership` row exists for them there.
- `@proteus/directory` has no runtime dependency on `@proteus/access`.
- `@proteus/database/directory` is importable only from `packages/directory`.
- The `ORDER BY` pair and the cursor-encoded pair are always the same two
  columns, in the same direction, computed in the same module.

## Agent Guidance

- Do not add a `tenantId` parameter to either function "for convenience" —
  it must always come from `TenantContext`.
- Do not add a field to `TenantMemberSummary` without a new Foundation
  decision — especially not a Better Auth field, a membership-metadata
  field, or anything role/permission-shaped.
- Do not add search/filter to v1's cursor contract without redesigning the
  sort-key/cursor coupling together with it (§8) — do not bolt a filter onto
  the existing pagination without re-verifying determinism.
- Do not special-case the Platform Admin inside `packages/directory` — its
  cross-tenant override is entirely `@proteus/access`/`@proteus/tenancy`'s
  concern (ADR-019/021/022); this package only ever reads real
  `TenantMembership` rows.
- Do not wire this into any product from this ADR — that
  is separate, product-side work.

## Validation

- `packages/directory/test/query.test.mjs`: ACTIVE members listed with exactly
  the safe DTO shape; a `REVOKED` membership excluded from both the list and
  a direct lookup; a different tenant's member excluded from both; a
  single-member lookup returns the exact expected identity; an unknown
  userId resolves to `null`; the Platform Admin does NOT appear in a tenant's
  list or lookup without a real ACTIVE membership; cursor pagination visits
  every member exactly once, in the exact expected `(name, userId)` order,
  across page boundaries, with an explicit termination safety bound.
- `tooling/eslint/test/import-boundary.test.mjs` / `apps/web/test/
  database-import-boundary.test.mjs`: `@proteus/database/directory` is
  blocked everywhere outside `packages/directory`, including in `apps/web`
  and in a simulated product-production config.
- Scoped `tsc --noEmit` + `eslint` clean for `packages/database`,
  `packages/directory`, and `tooling/installer`. A full repo-wide
  build/lint/test is **recommended and deferred** (resource-constrained
  host).

## References

- ADR-011 (Tenancy Foundation v1 — `Tenant` / `TenantMembership`, the models this reads)
- ADR-012 (Access RBAC Foundation v1 — `requirePermission`, the caller-enforced pattern this mirrors)
- ADR-013 (Audit / Event Log Foundation v1 — `queryAuditEvents`'s cursor-pagination contract, mirrored exactly)
- ADR-015 (Invites Foundation v1 — the sibling package shape this also mirrors)
- ADR-019 / ADR-021 / ADR-022 (Platform Admin semantics and the `TenantContext.accessBasis` this package deliberately never reads)
- ADR-001 (acyclic package dependency graph)
