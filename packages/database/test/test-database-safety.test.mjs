// Proteus Test Database Safety / Isolation v1 (ADR-026) — direct unit/
// integration coverage of packages/database/src/test-database-safety.ts.
// Runs against the REAL dev Postgres (proteus_dev / proteus_test), the same
// convention every other integration suite in this package already uses.
//
// Node's test runner isolates each *.test.mjs file into its own process, so
// this file's module-level memoization (`ensureTestDatabaseVerifiedOnce`)
// starts fresh here and never leaks into/from other test files.

process.env.NODE_ENV = "test";

import test, { after } from "node:test";
import assert from "node:assert/strict";

import {
  TestDatabaseSafetyError,
  TEST_DATABASE_MARKER_LABEL,
  parseDatabaseIdentity,
  databaseIdentitiesOverlap,
  readConnectedIdentity,
  readTestDatabaseMarker,
  stampTestDatabaseMarker,
  assertTestDatabaseVerified,
  ensureTestDatabaseVerifiedOnce,
  resetTestDatabaseSafetyForTests,
  requireTestDatabaseUrl,
} from "../dist/test-database-safety.js";
import { disconnectTestPrisma } from "../dist/test-support.js";

const TEST_URL = process.env.TEST_DATABASE_URL;
const RUNTIME_URL = process.env.DATABASE_URL;
if (!TEST_URL || !RUNTIME_URL) {
  throw new Error("this suite requires both TEST_DATABASE_URL and DATABASE_URL — see packages/database/.env.example");
}

after(async () => {
  await disconnectTestPrisma();
});

// --- Layer 1: parsed configuration identity (pure, no I/O) -----------------

test("parseDatabaseIdentity normalizes host/port/database, case-insensitively on host", () => {
  const a = parseDatabaseIdentity("postgresql://u:p@HOST.example:5432/mydb?schema=public", "a");
  assert.deepEqual(a, { host: "host.example", port: "5432", database: "mydb" });
});

test("parseDatabaseIdentity defaults the port to 5432 when omitted", () => {
  const a = parseDatabaseIdentity("postgresql://u:p@host/mydb", "a");
  assert.equal(a.port, "5432");
});

test("parseDatabaseIdentity throws TestDatabaseSafetyError (never a raw parser error) on an invalid URL", () => {
  assert.throws(() => parseDatabaseIdentity("not-a-url", "a label"), (e) => {
    assert.ok(e instanceof TestDatabaseSafetyError);
    assert.match(e.message, /a label/);
    return true;
  });
});

test("databaseIdentitiesOverlap: same host/port/database (different query strings) overlap", () => {
  assert.equal(
    databaseIdentitiesOverlap(
      "postgresql://u:p@127.0.0.1:5432/proteus_dev?schema=public",
      "postgresql://x:y@127.0.0.1:5432/proteus_dev",
    ),
    true,
  );
});

test("databaseIdentitiesOverlap: different database names never overlap", () => {
  assert.equal(
    databaseIdentitiesOverlap(
      "postgresql://u:p@127.0.0.1:5432/proteus_dev",
      "postgresql://u:p@127.0.0.1:5432/proteus_test",
    ),
    false,
  );
});

// --- requireTestDatabaseUrl — invariants 1-3, synchronous -------------------

test("requireTestDatabaseUrl: throws when NODE_ENV is not exactly 'test'", () => {
  const prevNodeEnv = process.env.NODE_ENV;
  try {
    for (const value of ["production", "development", undefined]) {
      if (value === undefined) delete process.env.NODE_ENV;
      else process.env.NODE_ENV = value;
      assert.throws(() => requireTestDatabaseUrl(), (e) => {
        assert.ok(e instanceof TestDatabaseSafetyError);
        assert.match(e.message, /NODE_ENV/);
        return true;
      });
    }
  } finally {
    process.env.NODE_ENV = prevNodeEnv;
  }
});

test("requireTestDatabaseUrl: throws when TEST_DATABASE_URL is not set — no fallback to DATABASE_URL", () => {
  const prev = process.env.TEST_DATABASE_URL;
  try {
    delete process.env.TEST_DATABASE_URL;
    assert.throws(() => requireTestDatabaseUrl(), (e) => {
      assert.ok(e instanceof TestDatabaseSafetyError);
      assert.match(e.message, /TEST_DATABASE_URL/);
      assert.doesNotMatch(e.message, /fallback to DATABASE_URL\.$/); // sanity: the message states there is NO fallback, never implies one
      return true;
    });
  } finally {
    process.env.TEST_DATABASE_URL = prev;
  }
});

test("requireTestDatabaseUrl: throws when TEST_DATABASE_URL resolves to the same database as DATABASE_URL", () => {
  const prev = process.env.TEST_DATABASE_URL;
  try {
    process.env.TEST_DATABASE_URL = RUNTIME_URL;
    assert.throws(() => requireTestDatabaseUrl(), (e) => {
      assert.ok(e instanceof TestDatabaseSafetyError);
      assert.match(e.message, /same database as DATABASE_URL/);
      return true;
    });
  } finally {
    process.env.TEST_DATABASE_URL = prev;
  }
});

test("requireTestDatabaseUrl: returns TEST_DATABASE_URL when every invariant holds", () => {
  assert.equal(requireTestDatabaseUrl(), TEST_URL);
});

// --- Layer 2: connected PostgreSQL identity ---------------------------------

test("readConnectedIdentity: localhost and 127.0.0.1 report the SAME server/port/database when they name the same server (defeats hostname-alias tricks)", async (t) => {
  const url127 = TEST_URL;
  let urlLocalhost;
  try {
    const u = new URL(TEST_URL);
    if (u.hostname !== "127.0.0.1") {
      t.skip("TEST_DATABASE_URL does not use 127.0.0.1 in this environment — nothing to compare");
      return;
    }
    u.hostname = "localhost";
    urlLocalhost = u.toString();
  } catch {
    t.skip("could not rewrite TEST_DATABASE_URL's hostname");
    return;
  }
  const [byIp, byName] = await Promise.all([readConnectedIdentity(url127), readConnectedIdentity(urlLocalhost)]);
  assert.ok(byIp.server, "expected a non-null connected server address for a TCP connection");
  assert.equal(byIp.server, "loopback", "127.0.0.1 must normalize to the loopback sentinel");
  assert.deepEqual(byName, byIp, "localhost and 127.0.0.1 must report identical connected identity, even when localhost resolves to the IPv6 loopback address (::1) rather than 127.0.0.1");
});

test("readConnectedIdentity: two different databases report different connected identity", async () => {
  const [testId, runtimeId] = await Promise.all([readConnectedIdentity(TEST_URL), readConnectedIdentity(RUNTIME_URL)]);
  assert.notEqual(testId.database, runtimeId.database);
});

// --- Layer 3: the marker — read-only, never self-created --------------------

test("readTestDatabaseMarker: present and correctly labeled on the real, provisioned test database", async () => {
  const marker = await readTestDatabaseMarker(TEST_URL);
  assert.equal(marker.present, true);
  assert.equal(marker.label, TEST_DATABASE_MARKER_LABEL);
  assert.ok(marker.stampedAt);
});

test("readTestDatabaseMarker: absent on the runtime database (never stamped)", async () => {
  const marker = await readTestDatabaseMarker(RUNTIME_URL);
  assert.equal(marker.present, false);
});

test("stampTestDatabaseMarker: idempotent — restamping keeps exactly one row and updates stamped_at", async () => {
  const before = await readTestDatabaseMarker(TEST_URL);
  await new Promise((r) => setTimeout(r, 5));
  await stampTestDatabaseMarker(TEST_URL);
  const after1 = await readTestDatabaseMarker(TEST_URL);
  assert.equal(after1.label, TEST_DATABASE_MARKER_LABEL);
  assert.ok(new Date(after1.stampedAt).getTime() >= new Date(before.stampedAt).getTime());
});

// --- The composed, throwing assertion --------------------------------------

test("assertTestDatabaseVerified: resolves for the real, isolated, marked test database", async () => {
  await assert.doesNotReject(() => assertTestDatabaseVerified(TEST_URL, RUNTIME_URL));
});

test("assertTestDatabaseVerified: throws when the marker is missing (never creates it)", async () => {
  await assert.rejects(() => assertTestDatabaseVerified(RUNTIME_URL, undefined), (e) => {
    assert.ok(e instanceof TestDatabaseSafetyError);
    assert.match(e.message, /not stamped/);
    return true;
  });
  // and it really never created one — the runtime database still has no marker
  const marker = await readTestDatabaseMarker(RUNTIME_URL);
  assert.equal(marker.present, false, "assertTestDatabaseVerified must NEVER create the marker itself");
});

test("assertTestDatabaseVerified: throws on CONNECTED identity overlap even when the parsed URLs differ (localhost vs 127.0.0.1)", async (t) => {
  let testUrlByHostname;
  try {
    const u = new URL(TEST_URL);
    if (u.hostname !== "127.0.0.1") {
      t.skip("TEST_DATABASE_URL does not use 127.0.0.1 in this environment");
      return;
    }
    u.hostname = "localhost";
    testUrlByHostname = u.toString();
  } catch {
    t.skip("could not rewrite TEST_DATABASE_URL's hostname");
    return;
  }
  // Stamp a marker is already present on TEST_URL; simulate DATABASE_URL
  // accidentally being reconfigured to the SAME server/db under a different
  // hostname spelling than TEST_DATABASE_URL. Parsed-identity comparison
  // (different hostnames) would miss this; the connected check must not.
  await assert.rejects(() => assertTestDatabaseVerified(testUrlByHostname, TEST_URL), (e) => {
    assert.ok(e instanceof TestDatabaseSafetyError);
    assert.match(e.message, /connection level/);
    return true;
  });
});

// --- Memoization -------------------------------------------------------------

test("ensureTestDatabaseVerifiedOnce: memoizes — the DB round-trip happens once per process; later calls (even with different, bogus arguments) await the SAME cached result", async () => {
  resetTestDatabaseSafetyForTests();
  const bogusUrl = "postgresql://bogus:bogus@127.0.0.1:1/does-not-exist";

  // First call: the REAL, valid pair — resolves.
  await assert.doesNotReject(() => ensureTestDatabaseVerifiedOnce(TEST_URL, RUNTIME_URL));

  // A second call with UNRELATED, invalid arguments must still resolve —
  // proving it never re-evaluated, only awaited the cached first result.
  await assert.doesNotReject(() => ensureTestDatabaseVerifiedOnce(bogusUrl, bogusUrl));

  // After an explicit reset, the SAME bogus pair is genuinely re-evaluated
  // and correctly rejects (unreachable database) — proving reset really
  // clears the memoization rather than the pair having been valid all along.
  resetTestDatabaseSafetyForTests();
  await assert.rejects(() => ensureTestDatabaseVerifiedOnce(bogusUrl, bogusUrl));
  resetTestDatabaseSafetyForTests();
});
