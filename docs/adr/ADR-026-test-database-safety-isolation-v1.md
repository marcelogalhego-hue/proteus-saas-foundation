# ADR-026 — Test Database Safety / Isolation v1

Status: ACCEPTED
Implementation: IMPLEMENTED (`packages/database/src/test-database-safety.ts`
— the central chokepoint, wired into `getBasePrismaClient()`
(`client.ts`) and defense-in-depth into `test-support.ts` /
`product-test-support.ts`; `packages/audit/src/product-test-support.ts`'s
duplicated NODE_ENV-only check folded into the shared contract; a new
installer command `pnpm proteus test-db:init`
(`tooling/installer/src/commands.ts`, `db.ts`); new `proteus doctor`
`test-db` readiness checks (`doctor.ts`); every DB-writing Foundation
package's `test` script now runs under `NODE_ENV=test`. Tests in
`packages/database/test/test-database-safety.test.mjs`,
`tooling/installer/test/db.test.mjs`, `test-db-init.test.mjs`,
`tenant-doctor-cli.test.mjs`, and the full existing suites of every affected
package, run against a real, isolated, provisioned test database.)
Date: 2026-09-14
Implemented: 2026-09-14

## Context

A Foundation database-writing test suite was able to run against a live
derived-product database because no dedicated test database was configured
— nothing in the codebase distinguished "a test process" from "a normal
process," and every Foundation/Product data-access path ultimately reads
`DATABASE_URL` the same way regardless of who is calling it. Concretely:
`packages/database/src/client.ts`'s `getBasePrismaClient()` does
`new PrismaClient()` with no override, relying entirely on Prisma's own
`env("DATABASE_URL")` datasource binding; `NODE_ENV` was never set to
`"test"` by any package's `test` script (`"pnpm run build && node --test
test/"`, confirmed across all 7 DB-writing packages); and the confirmed
flagship risk is `packages/database/test/user-access-lifecycle.test.mjs`,
which calls `assignPlatformAdmin(...)` — an `upsert` on the **singleton**
`PlatformAdmin` row (fixed id, cascade-deletes with its user) — meaning a
test run against a real installation's database would silently overwrite
that installation's actual Platform Admin for the duration of the run, an
incident no amount of after-the-fact test cleanup can undo (the damage is
done the moment the write lands, not at teardown).

Investigation confirmed every Foundation package's DB-writing tests already
funnel through `packages/database` (`getBasePrismaClient`,
`test-support.ts`, `system.ts`) — nothing constructs its own `PrismaClient`
— and that `apps/web` (no DB access in tests) and `tooling/installer` (fully
mocked `pg`/subprocess sessions, confirmed by inspection) were already safe.
This meant the fix could be structural and narrow: one chokepoint, not
dozens of call-site changes.

## Decision

### 1. The core invariant

No Foundation or Product database mutation executed under `NODE_ENV ===
"test"` may reach a database until Proteus has proven the target:

1. is being used under `NODE_ENV === "test"` exactly;
2. comes from an explicitly configured `TEST_DATABASE_URL`;
3. is distinct from the runtime `DATABASE_URL` — both by **parsed**
   configuration identity and, where practical, by **connected** PostgreSQL
   identity (never raw string inequality alone);
4. has been explicitly provisioned/stamped as a Proteus test database.

There is no fallback from `TEST_DATABASE_URL` to `DATABASE_URL`, ever, at
any layer.

### 2. `getBasePrismaClient()` — the central, structural chokepoint

`packages/database/src/client.ts`'s `getBasePrismaClient()` — already the
one function every repository, `SystemDataAccess`, `test-support.ts`, and
`product-test-support.ts` call — now branches on `NODE_ENV`:

```ts
export function getBasePrismaClient(): PrismaClient {
  if (base) return base;
  if (process.env.NODE_ENV === "test") {
    const testUrl = requireTestDatabaseUrl();
    base = withTestDatabaseSafetyGuard(new PrismaClient({ datasourceUrl: testUrl }), testUrl, process.env.DATABASE_URL);
  } else {
    base = new PrismaClient();
  }
  return base;
}
```

`requireTestDatabaseUrl()` is synchronous and enforces invariants 1–3
(NODE_ENV, presence, parsed-identity distinctness) immediately, before any
`PrismaClient` is even constructed — a caller cannot obtain a client at all
under an unsafe test configuration.

Invariant 4 (the marker) requires an actual database round-trip, which is
inherently asynchronous — a mismatch with `getBasePrismaClient()`'s
synchronous signature. The resolution: `withTestDatabaseSafetyGuard` wraps
the client in a Prisma Client Extension using the **top-level**
`$allOperations` hook (not `$allModels`, which would miss `$queryRaw` /
`$executeRaw` / `$transaction` — several existing fixtures, e.g. the
clean-room suite's raw fixture table, go through exactly those). Every
operation issued through the guarded client — model methods, raw queries,
interactive transactions, all of them — awaits a memoized
`ensureTestDatabaseVerifiedOnce(testUrl, runtimeUrl)` before the real query
is allowed to proceed. The memoization means the actual DB round-trip
happens once per process; every later query just awaits the already-settled
promise (or re-throws the same cached rejection). This closes the
async/sync gap without changing the signature or any of the ~15 existing
call sites, and without depending on any caller remembering to invoke a
separate guard function.

`test-support.ts` additionally re-asserts the synchronous half
(`requireTestDatabaseUrl()`) via a local wrapper that shadows the imported
`getBasePrismaClient`, as explicit defense in depth — so a future change to
`client.ts` cannot silently remove this file's own guarantee. This is
optional redundancy, not the primary mechanism.

### 2a. Non-test-mode behavior is exactly unchanged — and `NODE_ENV` is the *only* signal, not a detector

The `if (process.env.NODE_ENV === "test")` branch in `getBasePrismaClient()`
is the entire test-mode entry point. Stated precisely, because the two
directions are not symmetric and the guarantee must not be overstated:

- **`NODE_ENV !== "test"`** (unset, `"development"`, `"production"`, or
  anything else) → the `else` branch runs: `new PrismaClient()`, no
  extension, reading `DATABASE_URL` exactly as before this ADR. Normal
  development and production runtime is **completely unaffected** — this
  ADR adds a branch, it does not touch the pre-existing one.
- **`NODE_ENV === "test"`** → every invariant in this ADR applies, with no
  fallback to `DATABASE_URL` under any circumstance.

Proteus has no way to determine "this process is a legitimate Foundation/
Product test run" other than reading that one environment variable. It
cannot inspect *why* a process was started, whether the code path came from
a `*.test.mjs` file, or whether a human intended to run a test — `NODE_ENV`
is the entire signal, by design (the same way Node's own ecosystem has
never had a built-in way to detect "this is a test" other than a convention
like this). Consequently:

- A `node --test some-file.mjs` invocation that is **not** launched through
  a sanctioned `NODE_ENV=test`-prefixed script runs with whatever `NODE_ENV`
  the shell already had — almost always **not** `"test"` in this repository,
  since nothing here sets it globally. Such a run is treated as ordinary
  runtime and reaches the real `DATABASE_URL`, unguarded — **identically to
  any other ad hoc script**, because from the database layer's point of
  view, that is indistinguishable from one. This is not a gap in the
  guard's logic; it is the necessary consequence of `NODE_ENV` being the
  only available signal, and it is why invariant 1 requires the sanctioned
  test **commands** (section 7 / the Product test-script contract below) to
  set it themselves rather than relying on any form of automatic detection.
- This ADR therefore protects every **sanctioned** Foundation test command
  (every DB-writing package's own `pnpm test`, all seven confirmed to set
  `NODE_ENV=test` — section 7) and, by the same required pattern, every
  correctly-written Product test command. It does not, and cannot, retroactively
  protect an arbitrary manual invocation that skips that prefix — documentation
  must not claim otherwise, and none of this ADR's text should be read as
  promising it.

### 3. Database identity — three layers, never string equality alone

- **Parsed configuration identity** (`parseDatabaseIdentity`,
  `databaseIdentitiesOverlap`) — normalizes host/port/database from each
  URL and compares them structurally, not textually.
- **Connected PostgreSQL identity** (`readConnectedIdentity`) — queries
  `inet_server_addr()`, `inet_server_port()`, `current_database()` on the
  actual connection. A real, confirmed finding during implementation:
  `localhost` resolved to the **IPv6** loopback address (`::1`) on the
  development host, not `127.0.0.1` — so a naive comparison of the two
  addresses as strings would have missed exactly the alias case this layer
  exists to catch. The fix normalizes `::1` and `127.0.0.1` (with or
  without `inet_server_addr()::text`'s CIDR suffix) to one `"loopback"`
  sentinel before comparing — safe because a genuinely different remote
  server always reports its own real routable address, never a loopback
  one, regardless of what hostname string reached it. This was caught and
  fixed by the ADR's own regression test before shipping (see Validation).
- **The Proteus test-database marker** (invariant 4, below) — the
  authoritative proof, since even a connected-identity match only tells you
  the two URLs reach the same server, not that the target was ever
  *deliberately* set aside for test use.

### 3a. The marker/identity proof never re-enters the guard it is part of

`readConnectedIdentity`, `readTestDatabaseMarker`, and `stampTestDatabaseMarker`
all route through one internal helper, `withProbeClient(url, fn)`, which
constructs a **brand-new, unextended** `new PrismaClient({ datasourceUrl: url
})` for that single call and disconnects it afterward. This is a completely
separate client object from `getBasePrismaClient()`'s guarded singleton
(`base`) — `$extends()` attaches an extension to one specific client
instance, not globally to every `PrismaClient` a process creates, so a probe
client's queries never pass through `withTestDatabaseSafetyGuard`'s
`$allOperations` hook. Concretely, the call chain when the guard fires is:

```
query on the GUARDED client (base)
  -> $allOperations intercepts it
    -> ensureTestDatabaseVerifiedOnce(...)
      -> assertTestDatabaseVerified(...)
        -> readTestDatabaseMarker(url)      // via a FRESH, unextended probe client
        -> readConnectedIdentity(url) x2    // via FRESH, unextended probe clients
    -> (guard resolves) -> query(args) runs on `base` as normal
```

None of the three inner calls can recurse back into `$allOperations`,
because none of them touch `base`. This was true from the first
implementation (the probe-client pattern was chosen specifically to avoid
this), verified again on inspection while investigating this question, and
is now recorded here as an explicit invariant rather than left implicit in
a code comment. The cost is one extra short-lived connection per distinct
probe URL the first time `ensureTestDatabaseVerifiedOnce` runs in a
process (memoization means this happens once, not per query).

### 4. The marker — minimal new storage, never self-created

No existing Foundation metadata mechanism could serve this purpose — it
must be verifiable via the live DB *connection* itself (not a file like
`proteus.source.json`/`.proteus/instance.json`), and it must exist
independent of the Prisma schema/migration history (stamping a database is
an operational, not a modeling, act). A new table,
`_proteus_test_database` (one row: `id smallint primary key default 1`,
`label`, `stamped_at`), lives entirely outside `prisma/schema/**` — created
and upserted only by `stampTestDatabaseMarker`, called only by `pnpm proteus
test-db:init`. `assertTestDatabaseVerified` / `ensureTestDatabaseVerifiedOnce`
(the runtime guard) and `readTestDatabaseMarker` (the read-only probe
`doctor` uses) never call it — a missing marker is always reported, never
silently fixed.

### 5. `pnpm proteus test-db:init` — the canonical provisioning command

Named consistently with the existing `noun:verb` CLI convention
(`permissions:sync`, `workspace:create`, `platform-admin:set`). Given
`TEST_DATABASE_URL` (flag, env, or `packages/database/.env`):

1. Refuses a parsed-identity overlap with `DATABASE_URL` immediately (no
   I/O yet).
2. If the target database doesn't exist and `PROTEUS_INSTALL_ADMIN_*`
   credentials are available (the same ADR-016 Mode A env vars, reused —
   no new admin-credential concept), creates **only the database**, owned
   by the role `TEST_DATABASE_URL` already names (normally the same role
   `DATABASE_URL` uses) — this command never creates a role, unlike Mode A.
   Emits only `GRANT`/`CREATE DATABASE`/`REVOKE` (the same PG16+
   self-grant-then-revoke bracket Mode A already established), never
   `DROP`/`ALTER`/`TRUNCATE`.
3. If it cannot create the database (no admin credentials, or the owner
   role doesn't exist yet), it prints the exact manual step — `createdb
   "<name>" -O "<role>"` — and instructs re-running this SAME command
   afterward. There is no separate, standalone stamping procedure to
   document or run by hand.
4. Applies the integrated Foundation + Product migration history —
   literally `migrateDeploy` (already used by `install`) with `DATABASE_URL`
   transiently overridden to `TEST_DATABASE_URL` for that one subprocess
   call, the same shared history ADR-018 already establishes.
5. Stamps the marker, then immediately re-verifies (parsed + connected +
   marker) — only after every prior step succeeded.

### 6. `proteus doctor` — scoped readiness, not global degradation

- `TEST_DATABASE_URL` absent → **WARN** ("database-writing tests
  unavailable") — optional infrastructure not yet configured does not
  degrade an otherwise healthy runtime installation's overall `ok`.
- Configured but overlapping `DATABASE_URL` (parsed or connected) → **hard
  FAIL** — an active misconfiguration, not merely "not configured."
- Configured, no overlap, but the marker is missing/invalid → **FAIL**.
- Isolated and correctly marked → **PASS**.

Doctor stays fully read-only per its existing contract (`pingDatabase`-style
probes only — `readTestDatabaseMarker` / `readConnectedIdentity`, never
`stampTestDatabaseMarker`).

### 7. Test scripts and the ADR-021/022 fold-in

Every DB-writing Foundation package's `test` script
(`database`, `access`, `tenancy`, `audit`, `invites`, `directory`, `files` —
confirmed by direct inspection of all seven `package.json` files, no other
DB-writing test command exists anywhere in the repository, and there is no
root-level `turbo run test` or CI workflow that could invoke tests through a
different, unguarded path) changed from `"pnpm run build && node --test
test/"` to `"pnpm run build && NODE_ENV=test node --test test/"` —
`NODE_ENV=test` on the test *process* only, not the build step, which needs
no such thing. `apps/web` and `tooling/installer` are unchanged — confirmed
DB-free in tests.

**The same pattern is REQUIRED of every `product/<product-name>/` package's
own `test` script** — documented in `product/README.md` as an explicit
contract, not left to be inferred: `"test": "NODE_ENV=test node --test
test/"` (or `"<build> && NODE_ENV=test node --test test/"` if the product
compiles first). Per §2a, Proteus cannot detect a Product test's intent any
other way; a product that omits this prefix gets no protection and no
warning at the database layer — its test simply runs as ordinary runtime
against its own real `DATABASE_URL`.

The two duplicated `assertTestOnlyEnv` (NODE_ENV-only) checks from ADR-021
(`packages/database/src/product-test-support.ts`) and ADR-022
(`packages/audit/src/product-test-support.ts`) are both replaced by calls to
the shared `requireTestDatabaseUrl()` — strictly stronger (NODE_ENV +
configured, non-overlapping `TEST_DATABASE_URL`, not NODE_ENV alone) and no
longer duplicated. `packages/audit`'s function performs no database access
itself, but every realistic caller immediately hands its result to
`withAuditTransaction`, which does — failing here fails fast, at the same
point the guard would fail a moment later anyway.

### 8. PlatformAdmin and other global-state fixtures — audited, not specially handled

The `PlatformAdmin` singleton-row risk described in Context is the
confirmed motivating incident, but this ADR does **not** add
PlatformAdmin-specific safety logic — database isolation (sections 2–6) is
the actual fix; once every test process is guaranteed to be talking to a
dedicated, verified test database, the specific fixture it happens to
mutate is no longer a distinct risk category. No blanket `deleteMany({})`
or table-truncation pattern was found anywhere in the existing test suites
(confirmed by search) — the existing per-test targeted cleanup style
(delete the specific users/tenants a test created) remains valid defense in
depth and needed no change.

### 9. Derived-product workflow

One derived installation provisions ONE dedicated test database via
`test-db:init`, carrying the same integrated Foundation + Product migration
history ADR-018 already establishes as the single shared history — both
Foundation's own suites and any Product test suite run against that same
database, with no product-specific behavior anywhere in this contract.

## Rationale

A single structural chokepoint (`getBasePrismaClient()`) rather than
per-call-site discipline is what makes this correct without depending on
every current and future test file remembering to opt in — confirmed
feasible specifically because investigation showed literally every
Foundation/Product data-access path already goes through it. A Prisma
Client Extension's `$allOperations` hook is the narrowest mechanism that
reconciles an inherently-async proof with an existing synchronous client
getter, without changing that getter's signature or touching any of its
~15 existing call sites. Layering parsed + connected + marker checks (never
string equality alone) is what the "no PlatformAdmin-specific logic, avoid
scattered checks" instructions load-bear on: each layer catches a distinct
failure mode (misconfiguration, hostname aliasing, an unprovisioned
target) that the others cannot.

## Alternatives Considered

- **Check "is this NODE_ENV=test" inside each individual test-support
  function only**, without touching `client.ts`. Rejected — this is exactly
  the "scattered ad-hoc checks" pattern the decision explicitly rejects,
  and would miss any current or future code path that reaches
  `getBasePrismaClient()` without going through `test-support.ts` (e.g. a
  repository under `packages/database/src/*-repositories.ts` called
  directly in a test).
- **A single global `beforeEach`/setup hook per test file that asserts
  safety once.** Rejected — depends on every test file remembering to add
  it (the same class of problem as scattered checks), and Node's `--test`
  runner has no repo-wide hook mechanism that would apply automatically to
  every current and future `*.test.mjs` file.
- **Compare only the raw URL strings for identity.** Rejected explicitly —
  demonstrated insufficient by this ADR's own investigation (`localhost`
  vs `127.0.0.1`, and more generally any two syntactically different URLs
  reaching the same server).
- **Let the safety guard auto-create the marker if missing.** Rejected — a
  guard that can produce its own proof isn't a proof; it would let a
  misdirected `TEST_DATABASE_URL` (e.g., accidentally pointed at a real
  database) get silently "blessed" as a test database on first use instead
  of failing loudly.
- **PlatformAdmin-specific safety logic** (e.g., refuse to mutate the
  `PlatformAdmin` table outside a designated test context). Rejected per
  explicit instruction — database isolation is the correct, general fix;
  a model-specific guard would be exactly the kind of narrow patch that
  leaves every OTHER global-state model (e.g., the `PermissionDefinition`
  catalog) equally exposed.
- **A brand-new admin-credential concept for `test-db:init`.** Rejected —
  reused ADR-016's existing `PROTEUS_INSTALL_ADMIN_*` variables and Mode A's
  self-grant/revoke bracket verbatim, since the trust model (a temporary
  PostgreSQL admin login) is identical.

## Consequences

- `packages/database/.env.example` and the root `.env.example` document
  `TEST_DATABASE_URL`; every DB-writing package's `.env` needs it before its
  tests can run at all (a deliberate, intended breaking change — this is a
  safety fail-closed, not a regression).
- `packages/database/src/client.ts`, `test-support.ts`,
  `product-test-support.ts`, and `packages/audit/src/product-test-support.ts`
  changed as described; a new `packages/database/src/test-database-safety.ts`
  module and its `@proteus/database/test-database-safety` subpath (public,
  unrestricted — a safety utility, not a production data-access boundary).
- `tooling/installer` gains one new command (`test-db:init`), two new
  functions in `db.ts` (`planTestDatabaseCreate`/`applyTestDatabaseCreate`),
  and new `doctor` checks; no new dependency.
- Every DB-writing Foundation package's `test` script changed by one
  env-var prefix; `apps/web`/`tooling/installer` unchanged.

## Invariants

- `getBasePrismaClient()` never constructs a client against `DATABASE_URL`
  when `NODE_ENV === "test"`, and never falls back to `DATABASE_URL` when
  `TEST_DATABASE_URL` is absent or invalid under that condition.
- No query — model operation, raw SQL, or an interactive transaction's
  inner queries — executes through the guarded client before
  `ensureTestDatabaseVerifiedOnce` has resolved.
- `assertTestDatabaseVerified` / `ensureTestDatabaseVerifiedOnce` /
  `readTestDatabaseMarker` never write the marker; only
  `stampTestDatabaseMarker` does, and only `pnpm proteus test-db:init` calls
  it.
- Database identity is never decided by raw string comparison alone —
  parsed identity and, where practical, connected identity are both
  consulted.
- `proteus doctor`'s `test-db` check WARNs (never FAILs) solely because
  `TEST_DATABASE_URL` is unset; it FAILs whenever it IS set and is either
  overlapping or unstamped.
- `test-db:init` never emits `DROP`/`ALTER`/`TRUNCATE`, never creates a new
  role, and never stamps the marker before its own safety checks
  (including the connected-identity comparison) pass.
- `NODE_ENV !== "test"` is always ordinary, unguarded runtime against
  `DATABASE_URL` — identical to this repository's behavior before this ADR
  — for both Foundation and Product code; this ADR never narrows or adds a
  check to that path.
- `readConnectedIdentity` / `readTestDatabaseMarker` / `stampTestDatabaseMarker`
  always run on a freshly constructed, unextended `PrismaClient`
  (`withProbeClient`) — never on `getBasePrismaClient()`'s guarded
  singleton — so the marker/identity proof can never recurse into the
  `$allOperations` guard it is part of implementing.

## Agent Guidance

- Do not add a NODE_ENV-only or ad hoc safety check to a new test-support
  function — call the shared `requireTestDatabaseUrl()` /
  `ensureTestDatabaseVerifiedOnce` from `@proteus/database/test-database-safety`,
  or rely on `getBasePrismaClient()`'s own guard (every write path already
  goes through it).
- Do not add model-specific ("PlatformAdmin-safe", etc.) mutation guards —
  database isolation is the fix; a model-specific patch would leave every
  other global-state model unprotected.
- Do not claim or imply, in documentation or code comments, that this ADR
  can detect an unsanctioned test invocation that omits `NODE_ENV=test` —
  it cannot, by design; only state the guarantee for processes that
  actually set it. When writing or reviewing a new package's `test` script
  (Foundation or Product), verify it sets `NODE_ENV=test` on the test
  process itself — this is the ONLY enforcement point, there is no
  fallback detection.
- Do not route the marker/connected-identity proof through
  `getBasePrismaClient()`'s guarded singleton — always use a fresh,
  unextended client (`withProbeClient`), to avoid recursing into the guard.
- Do not compare database URLs by string equality alone when identity
  matters — use `databaseIdentitiesOverlap` (parsed) and, where a live
  connection is available, `readConnectedIdentity` (connected).
- Do not add a standalone/manual SQL procedure for marking a database as
  test-safe, in documentation or otherwise — `pnpm proteus test-db:init` is
  the only sanctioned path.
- Do not set `NODE_ENV=test` on a package's build step or on a DB-free
  package's test script "for uniformity" — only on the test *process* of a
  package whose tests actually reach `getBasePrismaClient()`.

## Validation

- `packages/database/test/test-database-safety.test.mjs` (new, 18 tests,
  against the real, provisioned `proteus_test` database): parsed identity
  parsing/overlap; `requireTestDatabaseUrl`'s NODE_ENV/presence/overlap
  checks; connected identity — including the `localhost` vs `127.0.0.1`
  case that surfaced and was fixed as a real IPv4/IPv6 loopback gap during
  this work (verified by reverting the fix locally and confirming the test
  fails, then confirming it passes after); the marker's read-only
  semantics and idempotent stamping; the composed assertion, including
  proof it never creates the marker; and memoization (a cached
  rejection is not re-evaluated after underlying state changes, until an
  explicit reset).
- `tooling/installer/test/db.test.mjs` (+4 tests) and
  `test-db-init.test.mjs` (new, 7 tests, fully mocked `pg`/runner/safety
  module — no real Postgres): the create-database-only plan (no role
  creation), the manual-instruction path, the admin-credential
  auto-creation path, migration-failure and final-verification-failure
  handling.
- `tooling/installer/test/tenant-doctor-cli.test.mjs` (+5 tests): all four
  `doctor` `test-db` semantics (WARN/FAIL/FAIL/PASS) plus confirmation that
  an absent `TEST_DATABASE_URL` never flips `report.ok` to `false`.
- End-to-end manual verification: `pnpm proteus test-db:init` was run for
  real against a fresh PostgreSQL database on the development host —
  created the database via a temporary admin role, applied the full
  Foundation migration history, stamped the marker, and the marker was
  independently confirmed present via `psql`. The full test suites of
  `packages/database` (196 tests), `access` (33), `tenancy` (24), `audit`
  (24), `invites` (28), `directory` (9), and `files` (31) — 345 tests total
  — were run for real against that database with `NODE_ENV=test`, all
  passing, while the runtime `proteus_dev` database was independently
  confirmed to have zero `PlatformAdmin` rows and no marker table
  afterward (untouched). A fail-closed run without `NODE_ENV=test`, and
  another with `TEST_DATABASE_URL` genuinely absent from
  `packages/database/.env`, were both confirmed to fail loudly with the
  expected `TestDatabaseSafetyError` rather than silently connecting to
  the runtime database.
- Scoped `tsc --noEmit` + `eslint` clean for `packages/database`,
  `packages/audit`, and `tooling/installer`.

## References

- ADR-006 (Prisma Data-Access Strategy — `getBasePrismaClient()`'s
  ownership, the chokepoint this ADR extends)
- ADR-016 (Install / Bootstrap Foundation v1 — `PROTEUS_INSTALL_ADMIN_*`,
  Mode A's self-grant/revoke bracket, and `proteus doctor`'s read-only
  contract, all reused verbatim here)
- ADR-018 (Product Persistence Foundation v1 — the one shared Foundation +
  Product migration history `test-db:init` applies to the test database)
- ADR-021 / ADR-022 (Product Cross-Tenant Test Support v1 / Product Test
  Actor Context v1 — the two `assertTestOnlyEnv` duplicates folded into
  this ADR's shared contract)
