# ADR-015 — Invites / Tenant Invitations Foundation v1

Status: ACCEPTED
Amended by: ADR-028 (§F below — the reference acceptance UI — is now implemented; the
domain contract of this ADR is unchanged)
Date: 2026-09-08

## Context

Proteus has Auth, Tenancy, Access, Audit, and Files. A multi-user `Tenant`
needs a safe way for an authorized existing member to bring another person in:

> authorized tenant user → invites an email address → recipient receives a
> transactional email → opens a secure link → authenticates / creates an
> account → accepts → `TenantMembership` exists / becomes `ACTIVE` → the initial
> RBAC `RoleAssignment` is applied → durable audit is recorded.

The pilot product (the first validation scenario) needs two or more pilots/users
sharing one `Tenant`. Proteus must provide the **generic** invite mechanism and
must contain **zero** pilot-product roles, terms, or rules.

## Decision

### 1. This is a Proteus-owned capability, not a Better Auth concern — refines ADR-004

ADR-004 and `packages/auth/AGENTS.md` list *"organization lifecycle,
memberships, and invitations"* under the Better Auth boundary. That refers to
the **Better Auth Organization-plugin** invitation concept, which is PLANNED and
unbuilt. **ADR-015 refines/supersedes that one line of ADR-004:**

- **Better Auth Organization-plugin invitations**, *if* Organizations are ever
  built, remain an Auth/Organization concern with their own future ADR.
- **Proteus `Tenant` invitations are a separate, Proteus-owned capability** in a
  new `packages/invites`. A tenant invitation creates **Proteus-owned**
  `TenantMembership` and `RoleAssignment` state — which Better Auth explicitly
  does **not** own (ADR-004: *"not responsible for Tenant, permissions…"*) — so
  it cannot live in `packages/auth`.

**Preserved unchanged:** `Tenant` ≠ `Organization`; *Better Auth authenticates,
Proteus authorizes*; session/cookie data carries no authority; `TenantMembership`
is not an authorization decision (ADR-011). This is a sequencing refinement of
the same kind ADR-011 applied to ADR-002/003 and ADR-012 to ADR-005 — **no ADR
invariant is violated.** ADR history is not rewritten.

### 2. `TenantInvite` — tenant-owned, RLS-ready

Non-null `tenant_id uuid` FK → `tenant` (`ON DELETE CASCADE`), tenant-leading
indexes, `@@unique([tenantId, id])`, tenant-inclusive composite relation to
`role`. Satisfies the ADR-011 schema invariant unchanged. Added to the
schema-invariant test's tenant-owned list. Organizations are **not involved**.

Final schema (see also `packages/database/prisma/schema/foundation/invites.prisma`):

```prisma
enum TenantInviteStatus { PENDING ACCEPTED DECLINED REVOKED  @@map("tenant_invite_status") }
// NO persisted EXPIRED — expiry is DERIVED.

model TenantInvite {
  id               String   @id @db.Uuid                       // UUIDv7
  tenantId         String   @map("tenant_id") @db.Uuid
  email            String   @map("email")                      // trim -> NFC -> lowercase (authoritative)
  emailOriginal    String   @map("email_original")             // as typed — display only
  tokenHash        String?  @map("token_hash")                 // sha256(rawToken) hex; NULL on terminal state
  status           TenantInviteStatus @default(PENDING)
  roleId           String?  @map("role_id") @db.Uuid           // optional single initial non-OWNER role
  roleKeySnapshot  String?  @map("role_key_snapshot")          // role.key at creation — list/audit readability
  expiresAt        DateTime @map("expires_at")
  invitedByUserId  String   @map("invited_by_user_id")         // Better Auth user.id (TEXT); NOT a FK
  acceptedByUserId String?  @map("accepted_by_user_id")        // TEXT; NOT a FK
  acceptedAt       DateTime? @map("accepted_at")
  declinedAt       DateTime? @map("declined_at")
  revokedByUserId  String?  @map("revoked_by_user_id")         // TEXT; NOT a FK
  revokedAt        DateTime? @map("revoked_at")
  createdAt        DateTime @default(now()) @map("created_at")
  updatedAt        DateTime @updatedAt @map("updated_at")
  tenant Tenant @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  role   Role?  @relation(fields: [tenantId, roleId], references: [tenantId, id], onDelete: Restrict)
  @@unique([tenantId, id])
  @@unique([tokenHash])                                        // multiple NULLs OK (Postgres)
  @@index([tenantId, status, createdAt(sort: Desc)])
  @@index([tenantId, email])
  @@map("tenant_invite")
}
```

Migration `20260908130000_add_invites_foundation` — additive only: the enum, the
`tenant_invite` table, its indexes, the tenant FK (`ON DELETE CASCADE`), the
tenant-inclusive composite role FK (`ON DELETE RESTRICT`), and a **hand-written
partial unique index** `(tenant_id, email) WHERE status = 'PENDING'` (Prisma
cannot express a partial index). **No `ALTER` on any pre-existing table** —
`Tenant.tenantInvites` / `Role.tenantInvites` are virtual back-relations.

### 3. Status model — `EXPIRED` is derived, not persisted

Enum = `PENDING | ACCEPTED | DECLINED | REVOKED`. An invite is **usable** iff
`status == PENDING && expiresAt > now() && tenant.status == 'ACTIVE'`. There is
**no scheduler** and **no `@proteus/jobs` dependency** — nothing flips a status
on a timer. Admin DTOs carry a computed `isExpired` flag and the list accepts
`activeOnly`. `expireStaleInviteTokensTx(scope)` is an OPTIONAL callable that
NULLs `tokenHash` on past-due PENDING rows; correctness never depends on it.

### 4. Token security

- Raw token = `crypto.randomBytes(32)` → base64url (43 chars, **256 bits**).
  Returned **once, in memory**, from `createInvite` / `resendInvite`. **Never**
  stored, logged, or put in audit metadata.
- Persisted: `sha256(rawToken)` lowercase hex only, in `TenantInvite.tokenHash`.
  Sufficient for a high-entropy random secret (mirrors Better Auth's
  `storeOTP: "hashed"` and the Files SHA-256 precedent) — no bcrypt/argon2.
- `tokenHash` is `@@unique` while non-null and **cleared to NULL on every
  terminal state** (ACCEPTED / DECLINED / REVOKED, and by the optional lazy
  sweep). A terminal invite is therefore never resolvable by token.
- **No JWT** — Proteus prefers revocable server-side state.
- The acceptance link carries the raw token only (not the invite id).

### 5. Email normalization / matching

Stored `email` = `trim → NFC → toLowerCase`. **No** provider-specific
canonicalization (no Gmail dot stripping, no plus-address removal). `emailOriginal`
= the trimmed raw input, **display only**, never used for uniqueness or identity.
IDN / UTS-46 domain handling is **not** done in v1 (backlog). Acceptance requires
`normalize(authenticatedUser.email) === invite.email`.

### 6. Verified-email acceptance gate

`acceptInvite` / `declineInvite` require **all** of: an authenticated
`AuthenticatedActor`, `actor.user.emailVerified === true`, and the normalized
verified email equal to `invite.email`. Possession of the URL is **never**
sufficient. Cases: verified match → proceed; unverified → `EMAIL_NOT_VERIFIED`
(invite stays PENDING); no account → invite stays PENDING until the recipient
signs up + verifies, then accepts; different logged-in email →
`INVITE_EMAIL_MISMATCH`; verified matching OAuth account → proceed.

### 7. One optional initial role

Exactly one nullable `roleId`. `roleId == null` is valid (membership only). No
`TenantInviteRole` join table in v1; multiple initial roles are a documented
additive backlog.

### 8. OWNER protection

A normal invite may **never** grant OWNER. `roleId` is rejected at **BOTH invite
creation AND acceptance** if `role.key == "owner"` OR `role.isSystem` OR
`role.grantsAllInTenant` (or the role is missing / cross-tenant) →
`INVITE_ROLE_NOT_ASSIGNABLE`. Owner / co-owner transfer is a separate future
high-risk capability.

### 9. Role-at-acceptance is FAIL-CLOSED (human decision, changed from Phase 1)

If `invite.roleId` is set, acceptance re-validates the role **inside the
transaction**: it must still exist, belong to `invite.tenantId`, be non-OWNER,
non-system, and not `grantsAllInTenant`. **If any check fails the whole
transaction aborts** — no membership create/reactivate, no role assignment, no
`ACCEPTED`, no acceptance audit — and `INVITE_ROLE_NOT_ASSIGNABLE` is returned.
Acceptance does **not** proceed-and-skip the role. The composite FK
`(tenant_id, role_id) → role(tenant_id, id)` additionally makes a cross-tenant
`RoleAssignment` impossible. `Role` has no delete API in Access v1, and
`onDelete: Restrict` blocks deleting a role a PENDING invite still references.

### 10. Invite-management permissions — owned by `@proteus/invites`

Exactly two: `proteus.invite.write` (create / revoke / resend) and
`proteus.invite.read` (list / get). Shipped as `PROTEUS_INVITE_PERMISSIONS` in
the `@proteus/invites` safe barrel; the **application** composes them into
`buildPermissionRegistry([...])` and runs `syncPermissionRegistry` — they are
**not** added to `@proteus/access`'s `PROTEUS_ACCESS_PERMISSIONS`, exactly like
`@proteus/audit`'s `proteus.audit.read`. OWNER holds both via `grantsAllInTenant`.
Acceptance / decline are **not** RBAC-gated (the recipient has no `TenantContext`
yet) — they are gated by the single-use token + a verified matching email.

### 11. Acceptance authorization boundary + atomic transaction

Acceptance is a **pre-membership control-plane** operation. The service runs the
gate (§6, §8, tenant `ACTIVE`), then calls the ONE `@proteus/database/invites`
transaction `acceptTenantInviteTx(...)` on the un-extended base client:

1. FAIL-CLOSED role re-validation (§9);
2. single-use / not-expired guard — `updateMany WHERE {id, tenantId, status:'PENDING', expiresAt: {gt: now}}` → 0 rows ⇒ abort (`INVITE_NOT_FOUND_OR_EXPIRED`);
3. `TenantMembership`: none → create `ACTIVE` (`membershipCreated`); `REVOKED` → reactivate (`membershipReactivated`); `ACTIVE` → no-op (`membershipAlreadyActive`);
4. `RoleAssignment` create if absent (idempotent, composite-FK-safe);
5. mark `ACCEPTED`, set `acceptedByUserId` / `acceptedAt`, clear `tokenHash`;
6. tenant-owned `AuditEvent` `proteus.invite.accepted` **in the same transaction**.

All commit or all roll back. No partial membership; no role without an accepted
invite; no accepted invite without membership; no success without durable audit.

### 12. Acceptance audit — a `packages/database`-internal helper (ADR-013 §17 precedent)

The `proteus.invite.accepted` `AuditEvent` is written by a narrow
`packages/database`-internal helper inside the acceptance transaction — there is
**no `database → @proteus/audit` dependency**. Metadata is Proteus-authored
scalars only (`{ inviteId, roleId?, membershipCreated | membershipReactivated |
membershipAlreadyActive }`), passed through the coarse DB belt
(`assertMetadataWithinDbLimits`). `created` / `revoked` / `declined` events are
also written in their respective DB transactions the same way. The raw token /
`tokenHash` never appear in any audit row. **No `proteus.invite.expired`
event** (expiry is the absence of an action).

### 13. Duplicate invites — one live PENDING per `(tenant, email)`

`createInvite` (and `resendInvite`) supersede any prior live PENDING invite for
the same `(tenantId, email)` (→ `REVOKED`, `tokenHash` NULLed, audited
`reason: "superseded"`) then insert the new row, in one transaction. The
hand-written **partial unique index** `WHERE status = 'PENDING'` is the
concurrency backstop — a racing double-insert fails instead of creating two live
invites. Historical `ACCEPTED` / `DECLINED` / `REVOKED` rows for the same email
may coexist.

### 14. Resend = revoke-and-replace

`resendInvite(inviteId)` revokes the target PENDING invite (token NULLed → the
old raw token dies immediately) and creates a fresh row with a **new** token and
a **new** `expiresAt`. The original raw token is never resent (it is not stored).

### 15. Decline

`declineInvite({ rawToken, actor })` runs the same identity gate as accept minus
the tenant-`ACTIVE` check: `PENDING → DECLINED`, set `declinedAt`, clear
`tokenHash`, write `proteus.invite.declined`. A later fresh invite to the same
address is allowed.

### 16. Expiration default + config

`PROTEUS_INVITE_TTL_HOURS` — default **72**, accepted range 1–720; the invite's
absolute `expiresAt` is computed at creation. `PROTEUS_INVITE_RESEND_COOLDOWN_SECONDS`
— default **60**, range 0–3600; the ONLY abuse control in v1. Both via
`@proteus/config/server`'s `getInviteEnv()` (server-only, cached, fail-loud on
an out-of-range / non-integer value), mirroring `getStorageEnv()`, dynamically
imported by `@proteus/invites` so `node:test` never trips `server-only`. No
secrets.

### 17. Existing membership

At **creation**, an email that maps to an `ACTIVE` member of this tenant is
rejected (`ALREADY_ACTIVE_MEMBER`) — invites are not a role-management shortcut.
At **acceptance**: no membership → create; `ACTIVE` → no-op (still apply the role
idempotently, still mark `ACCEPTED`); `REVOKED` → **reactivate**.

**Security note (documented prominently):** a deliberately-revoked user CAN
re-enter a tenant — but **only** through a fresh invite created by a holder of
`proteus.invite.write`, accepted with a **verified matching email**, and
recorded in a durable `proteus.invite.accepted` audit event with
`membershipReactivated: true`. It is never silent. A "permanent ban beyond
REVOKED" is a documented backlog item.

### 18. Public link contract + mail composition

Proteus does **not** build the public URL and hardcodes **no** product domain.
`createInvite` / `resendInvite` return `{ invite, rawToken }`; the application
builds `<publicBase>/invite/<rawToken>` (path segment, not query string; the
future route should send `Referrer-Policy: no-referrer`). `@proteus/invites`
does **not** depend on `@proteus/mail` — it exposes a **pure**
`buildInviteEmailContent({ locale, tenantName, inviterName?, acceptUrl, expiresAt })`
(generic en-US + pt-BR copy, no product wording); the application renders it via
`@proteus/mail` and sends, or substitutes its own branded copy. **No reference
`apps/web` route or UI is added in this phase** (same deferral as ADR-014 §35).

### 19. SMTP failure is not atomic with the DB

The application commits the invite row, then sends the email. If the send fails,
the invite **remains PENDING and valid**; the caller receives a mail-delivery
failure (referencing `inviteId`, never a raw token in logs) and can call
`resendInvite`. The invite is **never** deleted because SMTP failed. No retry
queue, no background job.

### 20. Global token resolution — an explicit control-plane exception

`resolveInviteByTokenHash(tokenHash)` (`@proteus/database/invites`) is the ONE
pre-membership lookup: exact `tokenHash` match on the unique index, at most one
row, a **minimal candidate projection** (JOINs `tenant` + `role` for the fields
acceptance needs). It accepts **no** filter, returns **no** collection, and never
returns `tokenHash` / the raw token / arbitrary tenant internals. It is
analogous to the tenancy resolver's own `findActiveMembership(tenantId, userId)`
pre-context read. Documented in `packages/database/AGENTS.md` and here as a
**control-plane exception** to "tenant data is only reached via a scoped repo",
for the future RLS ADR.

### 21. Package + database boundaries

New **`packages/invites`**: `@proteus/invites` (safe barrel — types, errors +
closed reason set, `normalizeInviteEmail` / `emailsMatch`,
`PROTEUS_INVITE_PERMISSIONS`, `INVITE_MAIL_MESSAGES` / `buildInviteEmailContent`)
and `@proteus/invites/server` (`import "server-only"` barrel; `src/server/*`
avoid a transitive `server-only` import so `node:test` loads them):
`createInviteService(deps?)` → `{ createInvite, listInvites, getInvite,
revokeInvite, resendInvite, resolveInvite, acceptInvite, declineInvite }`, plus
`generateInviteToken` / `hashInviteToken`.

New internal subpath **`@proteus/database/invites`**, lint-allowlisted to
`@proteus/invites` ONLY (7th such subpath): `createTenantInviteRepository(scope)`
(TenantContext-bound: `create` / `list` / `getById` / `revoke` /
`findLivePendingForEmail` / `findRecentForEmail` / `emailIsActiveMember`, no
`tenantId` override, forged scope rejected), `resolveInviteByTokenHash`,
`acceptTenantInviteTx`, `declineTenantInviteTx`, `expireStaleInviteTokensTx`.
Not on the public `@proteus/database` entrypoint; not routed through
`SystemDataAccess`.

**Dependency direction:** `invites → { database (runtime, via
@proteus/database/invites), config (runtime, dynamically imported —
server-only), auth (TYPE-ONLY — `AuthenticatedActor`), tenancy (TYPE-ONLY —
`TenantContext`), server-only }`. `@proteus/invites` imports **neither
`@proteus/access` nor `@proteus/audit` nor `@proteus/mail`**. `database`,
`config`, `auth`, `tenancy`, `access`, `audit`, `mail` **never** import
`invites`. Acyclic (ADR-001). `apps/web → @proteus/invites` only when a real
consumer needs it.

### 22. Public errors / enumeration

Closed, client-safe reason set: `INVITE_NOT_FOUND_OR_EXPIRED` (collapses
not-found / expired / revoked / declined / already-accepted / raced — one code),
`AUTH_REQUIRED`, `EMAIL_NOT_VERIFIED`, `INVITE_EMAIL_MISMATCH`,
`TENANT_NOT_AVAILABLE`, `INVITE_ROLE_NOT_ASSIGNABLE`, `ALREADY_ACTIVE_MEMBER`,
`INVITE_RESEND_TOO_SOON`, `INVITE_NOT_FOUND`, `INVITE_NOT_REVOCABLE`,
`ACCEPTANCE_ERROR`. Public resolution never reveals whether an email has a
Proteus account. `ALREADY_ACTIVE_MEMBER` is only ever shown to an authorized
admin about their own tenant's membership.

### 23. Rate limiting

No rate-limit platform. V1 has ONLY the per-`(tenant, email)` create/resend
cooldown (§16). Per-tenant volume caps, IP-based limits on the public acceptance
endpoint, and broader anti-spam controls are PLANNED (future Rate Limit
foundation).

### 24. RLS

`TenantInvite` is RLS-ready under ADR-011. **RLS is NOT enabled** — no policies,
no `SET LOCAL`, no DB role change. The `resolveInviteByTokenHash` +
`acceptTenantInviteTx` path is documented (§20) as a control-plane exception for
the future *PostgreSQL RLS and Tenant Transaction Context* ADR.

### 25. Jobs / Queues

Not implemented, not depended on. No async email worker, no delayed-expiration
worker, no retry worker, no scheduler. Explicit `resendInvite` is sufficient
for v1.

## Risks / backlog (must remain discoverable)

- **A. Multi-role invites.** One optional role in v1; a `TenantInviteRole` join
  table with the same composite-FK safety is additive later.
- **B. Tenant Lifecycle / retention.** `tenant_id` FK `ON DELETE CASCADE`
  removes `TenantInvite` rows with the tenant. Retention / legal-hold /
  export-before-delete / anonymization are a future **Tenant Lifecycle** ADR
  (shared backlog with ADR-013 §12 / ADR-014 Risk A). Accepted-invite rows are
  kept permanently otherwise (admin history).
- **C. Rate Limit foundation.** Per-tenant invite volume caps, IP limits on the
  public acceptance endpoint, anti-spam — PLANNED.
- **D. Async / queued mail delivery + retries.** Future Jobs foundation.
- **E. Member ban / permanent block beyond `REVOKED`.** §17 allows re-entry via
  a fresh authorized invite; a hard-ban flag is future work.
- **F. Reference acceptance UI / routes in `apps/web`.** Deferred to the first
  real consumer (a pilot product). **Implemented by ADR-028** (`/invite/[token]`).
- **G. Organizations.** Remain OPTIONAL / PLANNED; if ever justified, their
  relationship to invitations is a future ADR.
- **H. RLS control-plane treatment.** The pre-membership token path must be
  handled by the future RLS ADR as a control-plane exception.
- **I. IDN / UTS-46 email normalization hardening** if a real consumer needs it.
- **J. Acceptance audit uses the coarse DB metadata belt**, not the full
  `@proteus/audit` sanitizer (metadata is Proteus constants only — ADR-013 §17
  precedent).
- **K. DB + SMTP are not atomic** — compensation is the explicit `resendInvite`.

## Rationale

A Proteus-owned `TenantInvite` plus the atomic `acceptTenantInviteTx` keeps
membership + RBAC + audit consistent by construction, while the allowlisted
`@proteus/database/invites` subpath makes "you cannot forge a membership by
writing rows directly" true by construction, not convention. Hashed single-use
tokens with a derived expiry avoid a scheduler entirely. The verified-email gate
binds acceptance to a real inbox, so a leaked link is not a takeover. Keeping the
permissions in `@proteus/invites` and the mail composition in the application
keeps the dependency graph acyclic and matches the Files / Audit precedents.

## Alternatives Considered

- **Build on the Better Auth Organization plugin** — rejected: it does not own
  `Tenant` / `TenantMembership` / `Role`; the plugin is unbuilt; ADR-004 already
  separates auth from tenancy/authorization.
- **Persist an `EXPIRED` status + a sweeper** — rejected: needs a scheduler for
  no correctness gain; derived expiry + an optional callable is enough.
- **Proceed-and-skip the role when it is invalid at acceptance** — rejected by
  human decision (§9): it silently weakens the inviter's explicit intent.
- **`@proteus/invites → @proteus/audit`** for created/revoked/declined —
  rejected: the tenant-owned `AuditEvent` is written in the same DB transaction
  by a `packages/database` helper (ADR-013 §17 precedent), keeping the graph
  acyclic and the acceptance audit atomic.
- **`@proteus/invites → @proteus/mail`; Proteus sends the invite email** —
  rejected: the app owns the public base URL, branding, and locale; Proteus
  returns `{ invite, rawToken }` + a pure content helper.
- **A generic `proteus.tenant.member.invite` under `@proteus/access`** —
  rejected: couples Access to Invites; `@proteus/audit`'s `proteus.audit.read`
  set the "capability owns its permissions, app composes the registry" pattern.
- **Store the raw token / a JWT** — rejected: only a revocable SHA-256 hash is
  stored; JWTs can't be revoked without defeating the point.

## Consequences

### Positive

- One tenant-isolated invite capability; membership + role + audit are atomic.
- Application code cannot bypass token hashing, the identity gate, OWNER
  protection, or the lifecycle.
- No scheduler, no queue, no `apps/web` surface — small and self-contained.
- A future multi-role invite / async delivery / rate-limit layer is additive.

### Negative / Trade-offs

- A 7th allowlisted `@proteus/database/*` internal subpath.
- DB + SMTP are not atomic (explicit `resendInvite` is the compensation).
- Acceptance audit uses the coarse metadata belt, not the full sanitizer.
- A deliberately-revoked user can re-enter via a fresh authorized invite
  (documented; a hard ban is backlog).
- One line of ADR-004 is refined (recorded here, not rewritten in place).

## Invariants

- `TenantInvite` is tenant-owned and RLS-ready; RLS is PLANNED, not enabled.
- The raw token is never stored / logged / audited; only `sha256` hex, cleared
  to NULL on every terminal state.
- A normal invite never grants OWNER (`key == "owner"` / `isSystem` /
  `grantsAllInTenant` rejected at creation AND acceptance).
- Role validity is re-checked at acceptance and is **fail-closed** — an invalid
  role aborts the whole acceptance transaction.
- Acceptance is ONE transaction: membership create/reactivate + role assignment
  + `ACCEPTED` + tokenHash NULL + `proteus.invite.accepted` audit — all or
  nothing.
- `expiresAt` is derived (`status == PENDING && expiresAt <= now`); there is no
  persisted `EXPIRED` and no scheduler.
- Acceptance / decline require an authenticated actor whose **verified** email
  equals the normalized invited email.
- At most one live PENDING invite per `(tenantId, email)` — application
  transaction + a partial unique index.
- `@proteus/invites` imports neither `@proteus/access` nor `@proteus/audit` nor
  `@proteus/mail`; `proteus.invite.*` is not in `@proteus/access`'s list; no
  `invites → audit` edge; `@proteus/database/invites` is imported only by
  `@proteus/invites`; the graph is acyclic.
- `resolveInviteByTokenHash` is exact-match, minimal-projection,
  non-enumerable — a documented control-plane exception.
- Organizations are not involved; Jobs/Queues are not depended on; no `apps/web`
  route or UI is added.

## Agent Guidance

- Create / resolve / accept / decline invites only through
  `@proteus/invites/server`'s `createInviteService()` — never write
  `TenantInvite` / `TenantMembership` / `RoleAssignment` rows directly for an
  invite, never import `@proteus/database/invites` outside `packages/invites`.
- The application composes `requirePermission("proteus.invite.write" | ".read")`
  before the admin calls, resolves the `AuthenticatedActor` via
  `@proteus/auth/server` and passes it to `acceptInvite` / `declineInvite`,
  builds the `/invite/<rawToken>` URL, and renders + sends the email (or its own
  branded copy) — `@proteus/invites` does none of that.
- Never derive an invite from a role that is OWNER / system / grantsAll. Never
  proceed with acceptance when the role is invalid — fail closed.
- Do not add multi-role invites, a scheduler / worker, a rate-limit platform, an
  `apps/web` acceptance route, an `invites → audit` / `invites → mail`
  dependency, or `proteus.invite.*` to `@proteus/access` as part of Invites v1
  — each is a separate future decision.
- Do not enable RLS or claim async delivery / queued retries / SCIM / directory
  sync / seat billing / invitation analytics.

## Validation

- Focused `node:test`: `@proteus/invites` pure (token entropy / hash-only /
  no-leak, email normalization, verified-match, mail content en-US + pt-BR with
  no product wording, closed reason set, permission descriptors) — 9/9; the
  `@proteus/invites` service end-to-end against real dev Postgres (create / list
  / get / revoke / resend / resolve / accept / decline, the verified-email gate,
  OWNER rejection, cooldown, derived expiry, token rotation, tenant isolation,
  forged context, no token in DTO/logs) — 17/17; `@proteus/database`
  `tenant-invite-isolation` (forged scope, tenant isolation, OWNER + cross-tenant
  role rejection at creation, FK RESTRICT, one-live-invite + partial unique
  index, minimal control-plane projection, atomic acceptance, replay,
  **fail-closed role at acceptance with full rollback**, forced-audit-failure
  rollback, REVOKED reactivation, already-ACTIVE no-op, derived expiry,
  wrong-tenant guard, concurrent one-winner, decline + token-hash cleanup,
  `expireStaleInviteTokensTx`) — 20/20.
- One additive migration, applied with `prisma migrate deploy`; `prisma migrate
  status` up to date (9 migrations); the partial unique index verified in
  `pg_indexes`; **no `ALTER` on any existing table**.
- Scoped `tsc --noEmit` + `eslint` for `@proteus/database`, `@proteus/config`,
  `@proteus/invites` clean. Regression: `@proteus/config` 25/25, `@proteus/tenancy`
  19/19, `@proteus/access` 21/21, `@proteus/audit` 16/16, `@proteus/files` 31/31,
  `@proteus/database` 95/95.
- A full repo-wide build / lint / test is **recommended and deferred**
  (resource-constrained host — root `AGENTS.md`).

## References

- [ADR-004](ADR-004-better-auth-boundary.md) — Better Auth Boundary (refined here).
- [ADR-011](ADR-011-tenancy-foundation-v1.md) — Tenancy Foundation v1.
- [ADR-012](ADR-012-access-rbac-foundation-v1.md) — Access / RBAC Foundation v1.
- [ADR-013](ADR-013-audit-event-log-foundation-v1.md) — Audit / Event Log
  Foundation v1 (§17 in-transaction control-plane audit precedent).
- [ADR-014](ADR-014-files-storage-foundation-v1.md) — Files / Storage Foundation
  v1 (allowlisted subpath, deps-injection, deferred `apps/web` routes precedent).
- [ADR-006](ADR-006-prisma-data-access.md), [ADR-007](ADR-007-migration-id-strategy.md).
- Future ADR (not written): *Tenant Lifecycle / Tenant Deletion*.
- Future ADR (not written): *Rate Limit Foundation*.
- Future ADR (not written): *PostgreSQL RLS and Tenant Transaction Context*.
- `packages/invites/AGENTS.md`, `packages/database/AGENTS.md`,
  `docs/PRODUCT_CAPABILITIES.md`.
