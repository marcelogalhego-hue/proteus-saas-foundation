# packages/directory — Scoped Instructions

Read the root `AGENTS.md` first. This file only adds what is specific to this boundary. Full rationale: [ADR-023](../../docs/adr/ADR-023-tenant-member-directory-v1.md) (Tenant Member Directory v1 — the authoritative detail).

## What's built (Tenant Member Directory v1)

A generic, Foundation-owned read seam: given an already-resolved `TenantContext`, list the Users with ACTIVE membership in that tenant, or resolve one such member by userId — safe display identity only.

- `@proteus/directory` (safe barrel — pure types / permission descriptors, no `server-only`, no database): `PROTEUS_DIRECTORY_PERMISSIONS` (`proteus.directory.read` only), `TenantMemberSummary` / `TenantMemberPage` / `TenantMemberPageResult`.
- `@proteus/directory/server` (`import "server-only"` on the barrel only; `./query.js` avoids a transitive `server-only` import so `node:test` can load it — same split as `@proteus/tenancy` / `@proteus/access` / `@proteus/audit`): `listTenantMembers`, `getTenantMember`.

## Rules

- **Never query `User` / `TenantMembership` anywhere but here.** All persistence goes through `@proteus/database/directory` (allowlisted to this package only). No raw Prisma, no `@prisma/client` import.
- **`tenantId` comes from the `TenantContext`, never from a parameter.** Both functions take a `TenantContext`; there is no `tenantId` argument anywhere in the public contract. This is what makes cross-tenant enumeration structurally impossible, not just policy.
- **Only ACTIVE membership.** `REVOKED` rows never appear, in a list or a single lookup. `getTenantMember` returns `null` for a non-member, a REVOKED member, or an unknown userId — indistinguishable, by design.
- **Safe display fields only.** `TenantMemberSummary` is exactly `{ userId, name, email }`. Never add a Better Auth field (`emailVerified`, `twoFactorEnabled`, `image`, session/account/2FA data), a `TenantMembership` field (`status`, `createdAt`, membership `id`), or a role/permission/RBAC detail to this DTO. If a future need calls for more, that is a new, separate Foundation decision — not a quiet field addition here.
- **Reads are not self-gated.** Neither function calls `requirePermission`. Application code MUST call `requirePermission("proteus.directory.read")` first. This package has **no runtime dependency on `@proteus/access`**.
- **Platform Admin gets no special treatment inside this package.** A `TenantContext` resolved via the Platform Admin override still only yields real `TenantMembership` rows for the tenant — the override is never fabricated into a directory entry. (The override itself, and who may exercise it, is entirely `@proteus/access`/`@proteus/tenancy`'s concern — ADR-019/021/022 — not this package's. ADR-033, ACCEPTED with implementation pending, removes the override; this package's rule does not change.)
- **Cursor pagination only, no search/filter in v1.** Ordered by `name` then `userId` (the tiebreaker that makes the order — and therefore the cursor — deterministic even when two members share a name). Do not add a name/email search parameter without a new Foundation decision; nothing today demonstrates the need, and the cursor/sort-key coupling would need to be redesigned together with it.
- **Dependency direction (ADR-023, ADR-001):** `directory -> { database (runtime, via @proteus/database/directory), tenancy (type-only), server-only }`. `database` and `tenancy` never import `directory`. Never import `apps/*`.
- **Not this package:** installation-wide user search/people-picker, presence/online-status, profile editing, or anything RBAC/role-shaped — that stays `@proteus/access`'s.
