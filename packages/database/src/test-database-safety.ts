import { PrismaClient } from "@prisma/client";

/**
 * Proteus Test Database Safety / Isolation v1 (ADR-026).
 *
 * The canonical, central enforcement of the invariant: no Foundation or
 * Product database mutation executed under `NODE_ENV === "test"` may reach a
 * database until Proteus has proven that the target
 *
 *   1. is being used under `NODE_ENV === "test"`;
 *   2. comes from an explicitly configured `TEST_DATABASE_URL`;
 *   3. is distinct from the runtime `DATABASE_URL` (parsed AND connected
 *      identity — never raw string inequality alone);
 *   4. has been explicitly provisioned/stamped as a Proteus test database
 *      (`stampTestDatabaseMarker`, called ONLY by `pnpm proteus test-db:init`
 *      — this module NEVER creates its own marker).
 *
 * There is no fallback from `TEST_DATABASE_URL` to `DATABASE_URL`, ever.
 *
 * `packages/database/src/client.ts`'s `getBasePrismaClient()` is the ONE
 * chokepoint every Foundation/Product data-access path already goes through
 * (repositories, `SystemDataAccess`, `test-support.ts`,
 * `product-test-support.ts` — confirmed by inspection: nothing constructs its
 * own `PrismaClient`). Wiring this guard there, rather than into individual
 * call sites, means correctness does not depend on any caller remembering to
 * invoke it.
 */

export class TestDatabaseSafetyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TestDatabaseSafetyError";
  }
}

/** The Foundation-owned marker table proving a database was deliberately provisioned for test use. Never part of the Prisma schema/migration history — stamped only by `stampTestDatabaseMarker`. */
export const TEST_DATABASE_MARKER_TABLE = "_proteus_test_database";
export const TEST_DATABASE_MARKER_LABEL = "proteus-test-database";

// ---------------------------------------------------------------------------
// Layer 1 — parsed configuration identity (sync, no I/O)
// ---------------------------------------------------------------------------

export interface DatabaseIdentity {
  host: string;
  port: string;
  database: string;
}

/** Parses a Postgres connection URL into a normalized identity. Throws `TestDatabaseSafetyError` (never a raw parser error) on an invalid URL. */
export function parseDatabaseIdentity(rawUrl: string, label: string): DatabaseIdentity {
  let u: URL;
  try {
    u = new URL(rawUrl);
  } catch {
    throw new TestDatabaseSafetyError(`${label} is not a valid connection URL.`);
  }
  return {
    host: u.hostname.toLowerCase(),
    port: u.port || "5432",
    database: u.pathname.replace(/^\//, ""),
  };
}

/** True iff the two URLs' PARSED identity (host/port/database) match. This alone never proves distinctness — see `readConnectedIdentity` for the stronger, connection-level check (`localhost` vs `127.0.0.1` etc.). */
export function databaseIdentitiesOverlap(urlA: string, urlB: string): boolean {
  const a = parseDatabaseIdentity(urlA, "the first URL");
  const b = parseDatabaseIdentity(urlB, "the second URL");
  return a.host === b.host && a.port === b.port && a.database === b.database;
}

/**
 * Synchronous — invariants 1–3. Throws immediately, before any `PrismaClient`
 * is constructed, if unsafe. Never falls back to `DATABASE_URL`.
 */
export function requireTestDatabaseUrl(): string {
  if (process.env.NODE_ENV !== "test") {
    const current = process.env.NODE_ENV === undefined ? "undefined" : JSON.stringify(process.env.NODE_ENV);
    throw new TestDatabaseSafetyError(
      `Proteus Test Database Safety (ADR-026): refused — NODE_ENV must be exactly "test" (current: ${current}). ` +
        `Run this test process with NODE_ENV=test.`,
    );
  }
  const testUrl = process.env.TEST_DATABASE_URL;
  if (!testUrl) {
    throw new TestDatabaseSafetyError(
      "Proteus Test Database Safety (ADR-026): TEST_DATABASE_URL is not set. Proteus refuses to run a " +
        "database-writing test without an explicitly configured, dedicated test database — there is no " +
        "fallback to DATABASE_URL. Run `pnpm proteus test-db:init` to provision one, then set " +
        "TEST_DATABASE_URL (e.g. in packages/database/.env).",
    );
  }
  const runtimeUrl = process.env.DATABASE_URL;
  if (runtimeUrl && databaseIdentitiesOverlap(testUrl, runtimeUrl)) {
    throw new TestDatabaseSafetyError(
      "Proteus Test Database Safety (ADR-026): TEST_DATABASE_URL resolves to the same database as " +
        "DATABASE_URL (host/port/database match). Proteus refuses to run database-writing tests against " +
        "the runtime database.",
    );
  }
  return testUrl;
}

// ---------------------------------------------------------------------------
// Layer 2 — connected PostgreSQL identity (async; defeats host-alias tricks
// like `localhost` vs `127.0.0.1` that a parsed-URL comparison cannot)
// ---------------------------------------------------------------------------

export interface ConnectedIdentity {
  /** `inet_server_addr()`, or `null` when the driver connected over a local Unix socket (no TCP peer address to compare) — see the doc comment on `readConnectedIdentity`. */
  server: string | null;
  port: number | null;
  database: string;
}

/** A throwaway, UNEXTENDED client for a one-off probe query — never `getBasePrismaClient()`'s guarded singleton, to avoid recursing into the guard it is part of implementing. */
async function withProbeClient<T>(url: string, fn: (client: PrismaClient) => Promise<T>): Promise<T> {
  const probe = new PrismaClient({ datasourceUrl: url });
  try {
    return await fn(probe);
  } finally {
    await probe.$disconnect();
  }
}

/**
 * `::1` and `127.0.0.1` (with or without `inet_server_addr()::text`'s CIDR
 * suffix, e.g. `/128` / `/32`) are BOTH "this machine's loopback interface" —
 * which hostname resolves to which one depends on OS/DNS resolution order
 * (confirmed on this host: `localhost` resolves to `::1`, not `127.0.0.1`),
 * not on which physical server is being reached. Normalizing them to one
 * sentinel is what actually lets `localhost` vs `127.0.0.1` be caught as the
 * SAME server: two connections from THIS process only ever see a loopback
 * peer address when they both terminate on this same machine — a genuinely
 * different remote server always reports its own real routable address,
 * never a loopback one, regardless of what hostname string reached it.
 */
function normalizeServerAddress(raw: string | null): string | null {
  if (!raw) return null;
  const withoutCidr = raw.split("/")[0]!;
  return withoutCidr === "::1" || withoutCidr === "127.0.0.1" ? "loopback" : withoutCidr;
}

/**
 * Reads what PostgreSQL itself reports for the connection — not what the URL
 * says. When the driver connects over TCP (the normal case for a URL with an
 * explicit host, which every Proteus `DATABASE_URL`/`TEST_DATABASE_URL` is),
 * this returns the actual peer address/port (loopback-normalized — see
 * `normalizeServerAddress`), so `localhost` and `127.0.0.1` report the SAME
 * `server`/`port` even though their URLs differ textually and even though
 * `localhost` may resolve to the IPv6 loopback address. If the driver ever
 * connects over a local Unix socket instead, PostgreSQL's `inet_server_addr()`
 * is `NULL` — `server` is then `null` and the connected comparison in
 * `assertTestDatabaseVerified` is skipped for that pair (the parsed-identity
 * check in `requireTestDatabaseUrl` and the marker check still apply).
 */
export async function readConnectedIdentity(url: string): Promise<ConnectedIdentity> {
  return withProbeClient(url, async (probe) => {
    const rows = await probe.$queryRawUnsafe<Array<{ server: string | null; port: number | null; database: string }>>(
      `SELECT inet_server_addr()::text AS server, inet_server_port() AS port, current_database() AS database`,
    );
    const row = rows[0];
    return { server: normalizeServerAddress(row?.server ?? null), port: row?.port ?? null, database: row?.database ?? "" };
  });
}

// ---------------------------------------------------------------------------
// Layer 3 — the explicit Proteus test-database marker (never self-created)
// ---------------------------------------------------------------------------

export interface TestDatabaseMarkerInfo {
  present: boolean;
  label?: string;
  stampedAt?: string;
}

/** Read-only. Never creates the marker — a missing marker is reported as `{ present: false }`, never silently fixed. */
export async function readTestDatabaseMarker(url: string): Promise<TestDatabaseMarkerInfo> {
  return withProbeClient(url, async (probe) => {
    try {
      const rows = await probe.$queryRawUnsafe<Array<{ label: string; stamped_at: Date }>>(
        `SELECT label, stamped_at FROM "${TEST_DATABASE_MARKER_TABLE}" WHERE id = 1`,
      );
      const row = rows[0];
      if (!row) return { present: false };
      return { present: true, label: row.label, stampedAt: new Date(row.stamped_at).toISOString() };
    } catch {
      // Table doesn't exist (or is unreadable) — never provisioned.
      return { present: false };
    }
  });
}

/**
 * Writes the marker. The ONLY function in Proteus that stamps a database as
 * test-safe — called exclusively by `pnpm proteus test-db:init`, and only
 * AFTER that command's own safety checks (parsed + connected identity vs.
 * `DATABASE_URL`) already passed. `assertTestDatabaseVerified` /
 * `ensureTestDatabaseVerifiedOnce` below never call this.
 */
export async function stampTestDatabaseMarker(url: string): Promise<void> {
  return withProbeClient(url, async (probe) => {
    await probe.$executeRawUnsafe(
      `CREATE TABLE IF NOT EXISTS "${TEST_DATABASE_MARKER_TABLE}" (
         id SMALLINT PRIMARY KEY DEFAULT 1,
         label TEXT NOT NULL,
         stamped_at TIMESTAMPTZ NOT NULL DEFAULT now(),
         CONSTRAINT ${TEST_DATABASE_MARKER_TABLE}_singleton CHECK (id = 1)
       )`,
    );
    await probe.$executeRawUnsafe(
      `INSERT INTO "${TEST_DATABASE_MARKER_TABLE}" (id, label) VALUES (1, $1)
       ON CONFLICT (id) DO UPDATE SET label = EXCLUDED.label, stamped_at = now()`,
      TEST_DATABASE_MARKER_LABEL,
    );
  });
}

// ---------------------------------------------------------------------------
// Composed assertion (invariants 3b + 4) — throws, never creates the marker
// ---------------------------------------------------------------------------

/**
 * The authoritative async proof. Composes: the marker (invariant 4) and,
 * when `runtimeUrl` is known, the CONNECTED identity comparison (the
 * stronger half of invariant 3). Never creates the marker. Used directly by
 * `pnpm proteus test-db:init` (a fresh, non-memoized call, as the final
 * end-to-end verification after stamping) and by `doctor`'s readiness check
 * (via the non-throwing `readTestDatabaseMarker`/`readConnectedIdentity`
 * primitives above); wrapped by the memoized `ensureTestDatabaseVerifiedOnce`
 * for the runtime guard.
 */
export async function assertTestDatabaseVerified(testUrl: string, runtimeUrl?: string): Promise<void> {
  const marker = await readTestDatabaseMarker(testUrl);
  if (!marker.present || marker.label !== TEST_DATABASE_MARKER_LABEL) {
    throw new TestDatabaseSafetyError(
      "Proteus Test Database Safety (ADR-026): TEST_DATABASE_URL's database is not stamped as a Proteus " +
        `test database (marker table "${TEST_DATABASE_MARKER_TABLE}" missing or invalid). Run ` +
        "`pnpm proteus test-db:init` to provision it. Proteus never stamps a database automatically.",
    );
  }
  if (runtimeUrl) {
    const [testId, runtimeId] = await Promise.all([readConnectedIdentity(testUrl), readConnectedIdentity(runtimeUrl)]);
    if (testId.server !== null && testId.server === runtimeId.server && testId.port === runtimeId.port && testId.database === runtimeId.database) {
      throw new TestDatabaseSafetyError(
        "Proteus Test Database Safety (ADR-026): TEST_DATABASE_URL and DATABASE_URL connect to the SAME " +
          "physical PostgreSQL database (confirmed at the connection level — e.g. `localhost` vs " +
          "`127.0.0.1` naming the same server), not merely the same URL text. Refusing to proceed.",
      );
    }
  }
}

let verifyOnce: Promise<void> | undefined;

/** Memoized for the process — the DB round-trip happens once; every later call awaits the same result (or the same cached rejection). Reset only by tests (`resetTestDatabaseSafetyForTests`). */
export function ensureTestDatabaseVerifiedOnce(testUrl: string, runtimeUrl: string | undefined): Promise<void> {
  verifyOnce ??= assertTestDatabaseVerified(testUrl, runtimeUrl);
  return verifyOnce;
}

/** Test-only: clears the process-memoized verification so a test of THIS module can exercise it from a clean state. */
export function resetTestDatabaseSafetyForTests(): void {
  verifyOnce = undefined;
}

// ---------------------------------------------------------------------------
// The client-level guard `getBasePrismaClient()` applies under NODE_ENV=test
// ---------------------------------------------------------------------------

/**
 * Wraps `client` so its VERY FIRST query (model operation, `$queryRaw`,
 * `$executeRaw`, or an interactive `$transaction`'s inner queries — all of
 * them, via Prisma's client-level `$allOperations` extension hook, not just
 * `$allModels`) awaits `ensureTestDatabaseVerifiedOnce` before it is allowed
 * to reach PostgreSQL. Every subsequent query just awaits the already-settled
 * promise. Because `getBasePrismaClient()` is synchronous but this proof is
 * inherently async (it requires a database round-trip), this extension is
 * the mechanism that closes the gap: no caller can obtain a client and issue
 * a query without the guard running first, without needing to change any of
 * the ~15 call sites that already do `await getBasePrismaClient().foo(...)`.
 */
export function withTestDatabaseSafetyGuard(client: PrismaClient, testUrl: string, runtimeUrl: string | undefined): PrismaClient {
  return client.$extends({
    name: "proteus-test-database-safety-guard",
    query: {
      async $allOperations({ args, query }) {
        await ensureTestDatabaseVerifiedOnce(testUrl, runtimeUrl);
        return query(args);
      },
    },
  }) as unknown as PrismaClient;
}
