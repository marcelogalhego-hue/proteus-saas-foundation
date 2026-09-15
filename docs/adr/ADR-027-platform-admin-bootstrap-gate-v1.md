# ADR-027 — Platform Admin Bootstrap Gate v1

Status: ACCEPTED
Implementation: IMPLEMENTED (the readiness predicate —
`packages/database/src/user-access-control-plane.ts`'s `InstallationReadiness`
/ `getInstallationReadiness` / `canProvisionUser` / `assertUserProvisioningAllowed`
/ `PlatformAdminSetupRequiredError`, exposed through a new internal subpath,
`@proteus/database/installation-readiness`, lint-allowlisted to
`packages/auth` and `packages/invites` only; the concurrency-safe claim —
`claimBootstrapUserSlot` / `BOOTSTRAP_USER_CLAIM_ID`, backed by a new GLOBAL
`BootstrapUserClaim` table (migration `20260915010000_add_bootstrap_user_claim`,
applied to the dedicated test database; **not yet applied to `proteus_dev`**
— see "Rollout" below); the signup/OAuth enforcement point —
`packages/auth/src/server/bootstrap-gate.ts`'s
`bootstrapGateDatabaseHooks`, wired into `packages/auth/src/server/auth.ts`'s
`databaseHooks`; the invitation enforcement point —
`packages/invites/src/server/service.ts`'s `createInvite`. Gated by
`node:test` suites in `packages/database`, `packages/auth`, and
`packages/invites`, plus the shared `tooling/eslint` / `apps/web` import-
boundary tests.)
Date: 2026-09-15
Implemented: 2026-09-15 (readiness gate); 2026-09-15 (concurrency fix, same day)

## Context

ADR-019 (User Access Lifecycle & Platform Admin Semantics v1) gives every
installation exactly one Platform Admin, requires mandatory 2FA for it, and
ships `platform-admin:set` as the sanctioned assignment mechanism — but it
never constrained WHEN that assignment must happen relative to other
installation activity. A fresh Proteus installation, before its first
operator has completed bootstrap, has:

- no Platform Admin (`getPlatformAdminRow()` returns `null`);
- normal public signup (`/sign-up/email`, OAuth) fully open;
- tenant invitations fully available to whoever can reach that admin surface
  once a tenant exists.

Nothing stopped a second, third, or Nth `User` from being created, or a
tenant invitation from being issued, before an installation's first bootstrap
User had verified their email, enabled 2FA, and been assigned as the unique
Platform Admin. That window is a real security gap: an installation that
never completes bootstrap (operator distracted, script partially run,
compromised network position during setup) has an open signup surface with
NO installation-wide superuser accountable for it, and no CENTRAL place ever
decided whether the installation was ready for ordinary user growth.

This ADR closes that gap with a narrow, reusable Foundation gate — not the
larger Platform/Tenant Administration UI (deliberately out of scope; a
future ADR).

## Decision

### 1. Installation readiness — an explicit two-state predicate

```ts
type InstallationReadiness = "PLATFORM_ADMIN_SETUP_REQUIRED" | "READY";

async function getInstallationReadiness(): Promise<InstallationReadiness>;
```

`READY` once a Platform Admin has ever been assigned — which, per ADR-019
§7, is impossible without the target User's `twoFactorEnabled` being `true`
AT assignment time — and stays `READY` forever after, even if that Platform
Admin's 2FA is later disabled.

**`READY` means exactly one thing: the installation's one-time bootstrap
milestone has been reached — a Platform Admin exists.** It is a fact about
the INSTALLATION's history, not a live fact about the current Platform
Admin's account state. It is a DIFFERENT question from "is the Platform
Admin currently eligible for the RBAC/tenancy override"
(`getPlatformAdminEligibility` / `isEligiblePlatformAdmin`, ADR-019 §7,
live-checked on EVERY use of the override): readiness is a one-time
milestone, set once and never re-evaluated; eligibility is continuously
re-checked and can flip back to ineligible the moment 2FA is disabled.
Concretely:

- If the Platform Admin later disables 2FA, `getInstallationReadiness()`
  still returns `READY` (bootstrap already happened; public signup/invites
  stay open) — but `isEligiblePlatformAdmin()` immediately returns `false`
  for them (ADR-019 §7's existing, unmodified, continuously-enforced
  guarantee: the RBAC/tenancy superuser override stops applying to them on
  the very next check).
- This ADR does not touch, weaken, or duplicate ADR-019 §7's mandatory-2FA
  enforcement in any way. The two mechanisms compose: this ADR decides
  "can ordinary User growth happen at all", ADR-019 §7 decides "does the
  CURRENT Platform Admin get the superuser override right now" — orthogonal
  questions, each with its own single source of truth.

Conflating the two would either make a Platform Admin who disables 2FA
re-open the installation to public signup (wrong — that is ADR-019 §7's
concern, not this one) or make eligibility sticky (wrong — ADR-019 §7
requires it live).

Implemented once, in `packages/database/src/user-access-control-plane.ts` —
the same module ADR-019's Platform Admin state already lives in — since
readiness is derived entirely from the same `PlatformAdmin` singleton row
`getPlatformAdminRow()` already reads.

### 2. The provisioning gate — one shared predicate, two centralized call sites

```ts
function canProvisionUser(readiness: InstallationReadiness, currentUserCount: number): boolean;
async function claimBootstrapUserSlot(): Promise<boolean>; // true iff THIS call won the slot
async function assertUserProvisioningAllowed(): Promise<void>; // throws PlatformAdminSetupRequiredError
```

`canProvisionUser` is pure: `true` once `READY` regardless of count; before
that, `true` only for the very first `User` (`currentUserCount === 0`) — a
fresh installation has zero `User` rows, so this lets exactly that one
bootstrap signup through. `assertUserProvisioningAllowed` is the real-world
wrapper: reads `getInstallationReadiness()`; returns immediately if `READY`;
otherwise reads `User.count()` and denies outright if `canProvisionUser`
says no (deterministic — a nonzero count can only become MORE true under
concurrency, never less); otherwise — the one case two concurrent callers
could BOTH reach — calls `claimBootstrapUserSlot()` and denies unless THIS
call is the one that atomically won it (§2a). This mirrors ADR-019 §8's own
"one shared predicate, `isEligiblePlatformAdmin`, consulted from two
independent call sites" shape exactly — here the two call sites are:

- **`@proteus/auth`** (`packages/auth/src/server/bootstrap-gate.ts`) — gates
  `User` creation via public signup and OAuth registration.
- **`@proteus/invites`** (`packages/invites/src/server/service.ts`'s
  `createInvite`) — gates issuing a tenant invitation.

Both consume the predicate through a new, narrow internal subpath,
`@proteus/database/installation-readiness`, lint-allowlisted to exactly
these two packages (`tooling/eslint/index.js`, `apps/web/eslint.restricted-
imports.mjs`) — never `@proteus/database/system` (that subpath's own
consumers, `@proteus/tenancy` / `@proteus/access` / `@proteus/audit`, have no
reason to check installation readiness), and never the public
`@proteus/database` entrypoint.

Deliberately identity-agnostic: never "the first User ID may always
provision more Users." Once a Platform Admin is assigned, the gate never
runs again for anyone (readiness is permanent); before that, it blocks a
second User regardless of who is attempting to create it — including the
bootstrap User themselves trying to create a second account. Lowest-User-ID
/ creation-order is never consulted as a standing authorization rule; the
only privileged actor after bootstrap is the assigned Platform Admin
(ADR-019), determined by explicit assignment, not by having signed up first.

### 2a. Concurrency — closing the TOCTOU race with a database-enforced claim

**The invariant this closes:** can two simultaneous first-User registrations
both observe `currentUserCount === 0` before either `User` INSERT commits,
and both be let through? **Yes, with a plain count read alone** — Better
Auth's `User` INSERT runs on its own Prisma Client/connection, never inside
the same transaction as this module's `getBasePrismaClient()` read (verified:
the plain email/password signup path performs NO surrounding transaction at
all around `internalAdapter.createUser`), so nothing links "the count I just
read" to "the row I'm about to insert." A `SELECT ... FOR UPDATE` or advisory
lock taken from THIS module's connection cannot block an INSERT statement
issued from a completely different connection that never contends for it.

**The fix:** `claimBootstrapUserSlot()` inserts a fixed-id row
(`BOOTSTRAP_USER_CLAIM_ID = "bootstrap-user-claim"`) into a new GLOBAL
table, `BootstrapUserClaim` (migration `20260915010000_add_bootstrap_user_claim`).
Two concurrent callers racing this insert can never both succeed — Postgres's
primary-key constraint resolves the collision deterministically, exactly the
same singleton-row technique `PlatformAdmin` itself already relies on for
"at most one Platform Admin" (ADR-019 §5). `assertUserProvisioningAllowed`
only reaches this call in the one branch where the count read is ambiguous
(`currentUserCount === 0`, not yet `READY`); the common, unambiguous "count
≥ 1" deny path never touches the claim table at all. The result: **at most
one caller can ever pass `assertUserProvisioningAllowed()` while
`PLATFORM_ADMIN_SETUP_REQUIRED`, under true concurrency, full stop** — no
longer a documented accepted race.

**One narrow, documented residual:** a caller that wins the claim but whose
OWN subsequent `User` creation then fails for an unrelated reason (a DB
connection error, an adapter bug — NOT ordinary input validation, which
Better Auth already performs, including its own email-uniqueness check,
BEFORE this function is ever reached) leaves the claim row in place with no
`User` ever created, blocking any future legitimate bootstrap attempt.
Recovery is a manual `DELETE FROM bootstrap_user_claim` by an operator — no
automated self-heal/expiry is implemented; a trigger-based design (a
`BEFORE INSERT` trigger on `user` taking a transaction-scoped advisory lock,
naturally self-healing since Postgres releases the lock on rollback too) was
considered and rejected for this exact reason it would otherwise avoid — see
"Alternatives Considered."

### 3. Enforcement point — signup and OAuth registration (`@proteus/auth`)

`packages/auth/src/server/bootstrap-gate.ts` wires
`databaseHooks.user.create.before` (Better Auth's own documented,
path-agnostic hook for "a `User` row is about to be inserted") to
`assertUserProvisioningAllowed()`, converting a caught
`PlatformAdminSetupRequiredError` into a real `APIError("FORBIDDEN", {code:
"PLATFORM_ADMIN_SETUP_REQUIRED"})`. This ONE hook covers BOTH ways Proteus
can create a `User` today — `/sign-up/email` and OAuth registration
(`/callback/:id`'s "no existing account" branch) — without duplicating the
check per endpoint, and will cover any future User-creation path
automatically. Email OTP never creates a `User` (`disableSignUp: true`,
pre-existing), so it needs no additional gating.

Confirmed against the installed `better-auth@1.7.2` source that both
creation paths re-throw an `APIError` unchanged around their `createUser`
call (`dist/api/routes/sign-up.mjs`, `dist/oauth2/link-account.mjs`, both
`if (isAPIError(e)) throw e;`) — this is a documented, stable Better Auth
extension point, not an internal-wire-format coupling like
`two-factor-gate.ts`'s cookie/identifier literals.

Every OTHER flow the bootstrap User needs is untouched by construction: this
hook only fires on `User` creation, never on sign-in, email verification (or
resending it), enabling 2FA, sign-out, or `platform-admin:set`'s assignment
— none of those create a `User` row.

### 4. Enforcement point — tenant invitations (`@proteus/invites`)

`createInvite` calls `assertUserProvisioningAllowed()` as its first
statement, before any tenant-scoped read or write, converting
`PlatformAdminSetupRequiredError` into
`InviteError("PLATFORM_ADMIN_SETUP_REQUIRED")` — the same closed,
client-safe reason-code contract every other Invites failure already uses
(ADR-015 §30). A not-ready installation issues no invite token at all,
rather than issuing one that would later fail at acceptance.

### 5. Server/domain boundary, not UI

Both enforcement points are server-side, at the exact write boundary each
package already owns — never a client-side/UI-only check. Hiding a "Sign up"
button or an "Invite" control remains legitimate UX, but is not, and never
was, the enforcement mechanism.

## Rationale

A database-hook-level gate (`databaseHooks.user.create.before`) is the
narrowest mechanism that covers every current AND future User-creation path
without per-endpoint duplication — the same reasoning ADR-019 §8 already
used to centralize the Platform Admin RBAC override at exactly the two real
decision points (tenancy resolution, RBAC authorization) rather than
scattering an `if` check through routes. Reusing ADR-019's existing
`PlatformAdmin` singleton row as readiness's sole source of truth, instead of
inventing a separate "installation state" table/flag, keeps the invariant
anchored to a fact that already has a single writer (`assignPlatformAdminTx`)
and an existing mandatory-2FA precondition — there is no new place 2FA could
be bypassed.

## Alternatives Considered

- **A dedicated `InstallationState` table/flag, set explicitly at the end of
  bootstrap.** Rejected: a second source of truth that could drift from the
  `PlatformAdmin` row it would exist to describe (e.g. a bug setting the flag
  without ever assigning a Platform Admin, or vice versa). Deriving readiness
  from `PlatformAdmin`'s existence keeps exactly one fact to maintain.
- **Gate `/sign-up/email` and `/callback/:id` as two separate endpoint hooks**
  (mirroring `two-factor-gate.ts`'s `hooks.after` matcher-set approach).
  Rejected: `databaseHooks.user.create.before` already covers both (and any
  future path) from one place, with no per-endpoint matcher list to keep in
  sync as new signup methods are added.
- **A `SELECT ... FOR UPDATE` or advisory lock taken from
  `assertUserProvisioningAllowed`'s own connection, around the count check.**
  Rejected as structurally incapable of closing the race: Better Auth's
  actual `User` INSERT executes on its own Prisma Client/connection,
  outside any transaction this module could open — a lock this module holds
  cannot block an INSERT statement that never attempts to acquire it. Only a
  real, independent database constraint (the fixed-PK claim, §2a) or a
  trigger on `user` itself (next bullet) can actually serialize the two
  connections.
- **A `BEFORE INSERT` trigger on `user`** taking a transaction-scoped
  advisory lock (`pg_advisory_xact_lock`), re-checking the count from inside
  the trigger, naturally in the SAME transaction as the triggering INSERT.
  This would be self-healing (a rolled-back INSERT releases the lock and
  never counts, so a legitimate retry is never blocked) — strictly more
  robust than §2a's claim-row approach. Rejected for v1 on "narrowest
  mechanism" grounds: this codebase has zero existing Postgres
  triggers/functions (every invariant so far is either a Prisma-level
  constraint or application code), and a trigger-raised exception surfaces
  to Prisma as a generic wrapped error rather than a typed, catchable
  `PrismaClientKnownRequestError` (unlike the claim row's `P2002`), which
  would need fragile message/SQLSTATE string-matching to convert back into
  `PlatformAdminSetupRequiredError`. The claim-row approach reuses an
  idiom this codebase already trusts (`PlatformAdmin`'s own fixed-PK
  singleton) and Prisma's own first-class unique-constraint error handling,
  at the cost of the one narrow residual documented in §2a. Revisit this if
  that residual ever proves to matter in practice.
- **Only hide the signup/invite UI controls while not ready.** Rejected —
  explicitly disallowed by this ADR's own charge: UI hiding is not a
  substitute for a server/domain-boundary check, and a direct API call must
  be blocked identically to a UI-driven one.
- **Treat "lowest User ID" as a standing bootstrap-admin rule** (i.e. the
  first user is always special). Rejected — explicitly out of scope: the
  first User is special ONLY while readiness is
  `PLATFORM_ADMIN_SETUP_REQUIRED`; the moment a Platform Admin is assigned
  (who need not be, though normally is, that same first User), the gate
  never consults creation order again.

## Consequences

- `packages/auth` and `packages/invites` each gain one new dependency edge on
  `@proteus/database/installation-readiness` — both packages already turn
  the shared `no-restricted-imports` guardrail off entirely for their own
  ADR-004 / ADR-015 reasons, so no new lint carve-out was needed for either;
  the shared `tooling/eslint` config (and `apps/web`'s own boundary list)
  blocks the new subpath everywhere else by default.
- `packages/invites`' existing `service.test.mjs` fixture now explicitly
  assigns a Platform Admin during setup (its `before()` hook) — realistic,
  since invites presuppose a tenant + OWNER already exist, which itself only
  happens after bootstrap; this also makes that whole suite a concrete
  instance of validation item 7 below ("an existing ready installation is
  unaffected").
- One extra, cheap read (`getPlatformAdminRow()`, a 0-or-1-row table) before
  every `User` creation and every `createInvite` call, for the life of the
  installation — negligible, and `assertUserProvisioningAllowed` short-
  circuits the additional `User.count()` read (and the claim attempt) once
  `READY`.
- A new GLOBAL Prisma model (`BootstrapUserClaim`), migration, and
  `GLOBAL_MODELS` entry — purely additive, one row for the life of an
  installation, no FK, no relation to `user`.
- Does not implement the larger Platform/Tenant Administration UI — that
  remains a separate, future body of work.

### Rollout

The migration (`20260915010000_add_bootstrap_user_claim`) has been applied
to the dedicated test database used by this repo's `node:test` suites. It
has **not** been applied to `proteus_dev` (or any staging/production
deployment) as part of this change — schema changes against a real,
non-test database are a deploy action, out of scope for landing this code.
Before this fix is live anywhere beyond tests, run the normal migration path
(`proteus install`'s migrate step, or `prisma migrate deploy` against that
environment's `DATABASE_URL`) there.

## Invariants

- `getInstallationReadiness()` returns `READY` if and only if a `PlatformAdmin`
  row exists; it is never independently tracked or cached. `READY` reflects
  ONLY that bootstrap has completed — never the Platform Admin's current
  2FA/eligibility state, which stays exclusively ADR-019 §7's concern.
- Readiness, once `READY`, is never re-evaluated to `PLATFORM_ADMIN_SETUP_
  REQUIRED` again for the life of the installation.
- `canProvisionUser` allows the very first `User` unconditionally, and no
  `User` beyond it, while not `READY` — regardless of caller identity.
- **At most one `User` may ever be created while not `READY`, even under
  true concurrency.** Enforced by `claimBootstrapUserSlot`'s fixed-PK
  database constraint (`BootstrapUserClaim`), not by the `User.count()` read
  alone — two callers racing the not-`READY`/count-zero branch can never
  both pass.
- `assertUserProvisioningAllowed()` is the ONLY function `@proteus/auth` and
  `@proteus/invites` call to decide this; neither reimplements the count/
  readiness/claim check independently.
- `@proteus/database/installation-readiness` never exposes Platform Admin
  ASSIGNMENT — only the readiness READ. Assignment remains exclusively
  `@proteus/database/system`'s `assignPlatformAdmin` / the
  `platform-admin:set` CLI (ADR-019 §10).
- Email verification, 2FA setup, sign-in, sign-out, and Platform Admin
  assignment are never gated by this mechanism — it fires only on `User`
  creation.
- "Lowest User ID" / creation order is never consulted as a standing
  authorization rule anywhere in this mechanism.
- A `BootstrapUserClaim` row, once written, is never automatically deleted
  or updated by application code — only a manual operator action clears it
  (§2a's documented residual).

## Agent Guidance

- Do not add a second "is the installation ready" check anywhere — always
  call `assertUserProvisioningAllowed()` (or read `getInstallationReadiness()`
  for a non-throwing check) from `@proteus/database/installation-readiness`.
- Do not gate a new User-creation path by adding another endpoint-specific
  hook — `databaseHooks.user.create.before` already covers every path;
  verify a new signup method still routes through Better Auth's normal
  `internalAdapter.createUser`.
- Do not treat installation readiness as reflecting current Platform Admin
  2FA eligibility — that is `getPlatformAdminEligibility` /
  `isEligiblePlatformAdmin` (ADR-019 §7), a separate, live-checked concern.
  `READY` never flips back once reached; eligibility can, continuously.
- Do not special-case the first User's id/creation-order as a permanent
  authorization rule anywhere in the codebase.
- Do not widen `@proteus/database/installation-readiness`'s lint allowlist
  beyond `packages/auth` and `packages/invites` without a new ADR.
- Do not call `claimBootstrapUserSlot()` to "check" whether the slot is
  taken — it mutates on success. A caller that gets `false` must deny, not
  retry (retrying cannot un-claim someone else's already-committed row).
- Do not add a second lock/constraint mechanism alongside the claim table
  for this invariant — if the documented residual (§2a) ever needs closing,
  revisit this ADR's "Alternatives Considered" (the trigger design) rather
  than layering a second, independent safeguard.

## Validation

- `packages/database`: pure `canProvisionUser` decision-table tests (no DB);
  `getInstallationReadiness` / `assertUserProvisioningAllowed` reflecting
  `READY` once a Platform Admin is assigned; mandatory-2FA rejection leaving
  readiness unchanged; **`claimBootstrapUserSlot` raced 10-way concurrently
  via `Promise.all` — exactly 1 winner, 9 losers, exactly 1 row ever
  persisted — plus a sequential second-claim-fails check** (21 tests total
  in `user-access-lifecycle.test.mjs`; 203 across the package including the
  updated `GLOBAL_MODELS` schema-invariant assertion).
- `packages/auth`: static source-level regression guards on the exact
  `databaseHooks` wiring and the `APIError` conversion contract, plus a
  behavioral proof — an equivalent `betterAuth` instance with a
  `memoryAdapter` and a stand-in `before` hook — that a throwing hook
  genuinely blocks `/sign-up/email` with no `User` row left behind, that an
  allowing hook lets sign-up through, and that the gate re-opens per-attempt
  (9 new tests in `bootstrap-gate.test.mjs`; 34 total in the package).
- `packages/invites`: a pure wiring-order test (the gate runs before any
  other `createInvite` work); the new `PLATFORM_ADMIN_SETUP_REQUIRED` reason
  code in the closed `INVITE_REASONS` set; a real-Postgres test proving an
  already-ready installation's `createInvite` is unaffected (30 tests total
  in the package, zero regressions against the pre-existing suite).
- `tooling/eslint` / `apps/web`: import-boundary tests confirming
  `@proteus/database/installation-readiness` is blocked everywhere except
  `packages/auth` and `packages/invites` (16 + 5 tests).
- Scoped `tsc --noEmit` + `eslint` clean for `packages/database`,
  `packages/auth`, `packages/invites`. A full repo-wide build/lint/test is
  **recommended and deferred** (resource-constrained host).

## References

- ADR-004 (Better-Auth boundary)
- ADR-006 (Prisma data-access boundary — internal subpath convention)
- ADR-015 (Invites Foundation v1 — `InviteError` reason-code contract)
- ADR-019 (User Access Lifecycle & Platform Admin Semantics v1 — the
  `PlatformAdmin` singleton, mandatory 2FA, and the "one shared predicate,
  centralized call sites" precedent this ADR extends)
