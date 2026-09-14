// test-db:init (ADR-026) — Proteus Test Database Safety / Isolation v1.
// Fully mocked pg / subprocess runner / test-database-safety module — no
// real PostgreSQL or Prisma is contacted.

import test from "node:test";
import assert from "node:assert/strict";

import { cmdTestDbInit, parseCli } from "../dist/index.js";

/** A fake pg connector driven by a per-URL query script (mirrors db.test.mjs). */
function fakeConnector(script) {
  return {
    connect(url) {
      const rows = script[url] ?? script["*"] ?? {};
      const applied = [];
      return Promise.resolve({
        async query(text, params) {
          applied.push({ text, params });
          for (const [pat, out] of Object.entries(rows)) {
            if (text.includes(pat)) return { rows: typeof out === "function" ? out(params) : out };
          }
          return { rows: [] };
        },
        end: () => Promise.resolve(),
        _applied: applied,
      });
    },
  };
}

function fakeTestDbSafety(over = {}) {
  const calls = [];
  return {
    _calls: calls,
    parseDatabaseIdentity: (url) => {
      const u = new URL(url);
      return { host: u.hostname, port: u.port || "5432", database: u.pathname.replace(/^\//, "") };
    },
    databaseIdentitiesOverlap:
      over.databaseIdentitiesOverlap ??
      ((a, b) => {
        const pa = new URL(a);
        const pb = new URL(b);
        return pa.hostname === pb.hostname && (pa.port || "5432") === (pb.port || "5432") && pa.pathname === pb.pathname;
      }),
    readTestDatabaseMarker: over.readTestDatabaseMarker ?? (async () => ({ present: true, label: "proteus-test-database" })),
    readConnectedIdentity: over.readConnectedIdentity ?? (async (url) => ({ server: "loopback", port: 5432, database: new URL(url).pathname.replace(/^\//, "") })),
    assertTestDatabaseVerified:
      over.assertTestDatabaseVerified ??
      (async () => {
        calls.push("assertTestDatabaseVerified");
      }),
    stampTestDatabaseMarker:
      over.stampTestDatabaseMarker ??
      (async () => {
        calls.push("stampTestDatabaseMarker");
      }),
  };
}

/** `overrides.env` merges into the process-env-like map; other keys override the `Env`'s injectable seams. */
function baseEnv(overrides = {}) {
  const out = [];
  return {
    out,
    env: {
      repoRoot: "/repo",
      argv: [],
      env: { DATABASE_URL: "postgresql://u:p@127.0.0.1:5432/proteus_dev", ...overrides.env },
      out: (l) => out.push(l),
      err: (l) => out.push(l),
      pg: overrides.pg ?? fakeConnector({ "*": { pg_roles: [], pg_database: [] } }),
      runner: overrides.runner ?? (async () => ({ code: 0, stdout: "", stderr: "" })),
      testDbSafety: overrides.testDbSafety ?? (async () => fakeTestDbSafety()),
    },
  };
}

test("cmdTestDbInit: fails closed when TEST_DATABASE_URL is not set — no fallback to DATABASE_URL", async () => {
  const { out, env } = baseEnv();
  const cli = parseCli(["test-db:init"]);
  const code = await cmdTestDbInit(env, cli);
  assert.equal(code, 1);
  assert.match(out.join("\n"), /TEST_DATABASE_URL is not set/);
  assert.match(out.join("\n"), /no fallback to DATABASE_URL/);
});

test("cmdTestDbInit: refuses a parsed-identity overlap with DATABASE_URL before any I/O", async () => {
  const { out, env } = baseEnv({
    env: { TEST_DATABASE_URL: "postgresql://u:p@127.0.0.1:5432/proteus_dev" },
  });
  const cli = parseCli(["test-db:init"]);
  const code = await cmdTestDbInit(env, cli);
  assert.equal(code, 1);
  assert.match(out.join("\n"), /same database as DATABASE_URL/);
});

test("cmdTestDbInit: database already reachable -> migrates + stamps + verifies (no CREATE DATABASE attempted)", async () => {
  const pg = fakeConnector({ "*": { "SELECT 1": [{}], is_superuser: [{ v: "off" }], has_schema_privilege: [{ v: true }], pg_tables: [{ tablename: "tenant" }, { tablename: "_prisma_migrations" }] } });
  let safety;
  const { out, env } = baseEnv({
    pg,
    env: { TEST_DATABASE_URL: "postgresql://u:p@127.0.0.1:5432/proteus_test" },
    testDbSafety: async () => (safety = fakeTestDbSafety()),
  });
  const cli = parseCli(["test-db:init"]);
  const code = await cmdTestDbInit(env, cli);
  assert.equal(code, 0);
  assert.deepEqual(safety._calls, ["stampTestDatabaseMarker", "assertTestDatabaseVerified"]);
  assert.match(out.join("\n"), /Applying the Foundation \+ Product migration history/);
  assert.match(out.join("\n"), /ready: migrated and stamped/);
});

test("cmdTestDbInit: missing database + no admin credentials -> instructs manual creation, never stamps", async () => {
  const pg = { connect: () => Promise.reject(new Error('database "proteus_test" does not exist')) };
  let stamped = false;
  const { out, env } = baseEnv({
    pg,
    env: { TEST_DATABASE_URL: "postgresql://proteus_dev:p@127.0.0.1:5432/proteus_test" },
    testDbSafety: async () => fakeTestDbSafety({ stampTestDatabaseMarker: async () => { stamped = true; } }),
  });
  const cli = parseCli(["test-db:init"]);
  const code = await cmdTestDbInit(env, cli);
  assert.equal(code, 1);
  assert.equal(stamped, false);
  assert.match(out.join("\n"), /could not create it automatically/);
  assert.match(out.join("\n"), /createdb "proteus_test" -O "proteus_dev"/);
  assert.match(out.join("\n"), /re-run `pnpm proteus test-db:init`/);
  assert.doesNotMatch(out.join("\n"), /CREATE TABLE|INSERT INTO|psql -c/i, "must never document a standalone manual stamping procedure");
});

test("cmdTestDbInit: missing database + admin credentials available -> creates it, then migrates + stamps", async () => {
  let createdDbCalls = 0;
  const pg = {
    connect: async (url) => {
      if (url === "postgresql://proteus_dev:p@127.0.0.1:5432/proteus_test") {
        throw new Error('database "proteus_test" does not exist');
      }
      // admin connection
      const applied = [];
      return {
        query: async (text) => {
          applied.push(text);
          if (text.includes("pg_roles")) return { rows: [{ rolname: "proteus_dev" }] };
          if (text.includes("pg_database")) return { rows: [] };
          if (text.includes("CREATE DATABASE")) createdDbCalls += 1;
          return { rows: [] };
        },
        end: async () => {},
        _applied: applied,
      };
    },
  };
  const { out, env } = baseEnv({
    pg,
    env: {
      TEST_DATABASE_URL: "postgresql://proteus_dev:p@127.0.0.1:5432/proteus_test",
      PROTEUS_INSTALL_ADMIN_USER: "admin",
      PROTEUS_INSTALL_ADMIN_PASSWORD: "adminpw",
    },
  });
  const cli = parseCli(["test-db:init"]);
  const code = await cmdTestDbInit(env, cli);
  assert.equal(code, 0);
  assert.equal(createdDbCalls, 1);
  assert.match(out.join("\n"), /Creating test database "proteus_test"/);
  assert.match(out.join("\n"), /ready: migrated and stamped/);
});

test("cmdTestDbInit: migration failure -> FAIL, never stamps", async () => {
  const pg = fakeConnector({ "*": { "SELECT 1": [{}], is_superuser: [{ v: "off" }], has_schema_privilege: [{ v: true }], pg_tables: [] } });
  let stamped = false;
  const { out, env } = baseEnv({
    pg,
    env: { TEST_DATABASE_URL: "postgresql://u:p@127.0.0.1:5432/proteus_test" },
    runner: async () => ({ code: 1, stdout: "", stderr: "migration failed: P3009" }),
    testDbSafety: async () => fakeTestDbSafety({ stampTestDatabaseMarker: async () => { stamped = true; } }),
  });
  const cli = parseCli(["test-db:init"]);
  const code = await cmdTestDbInit(env, cli);
  assert.equal(code, 1);
  assert.equal(stamped, false);
  assert.match(out.join("\n"), /Migration failed/);
});

test("cmdTestDbInit: final verification failure (e.g. connected-identity overlap) still fails the command even after a successful migration", async () => {
  const pg = fakeConnector({ "*": { "SELECT 1": [{}], is_superuser: [{ v: "off" }], has_schema_privilege: [{ v: true }], pg_tables: [] } });
  const { out, env } = baseEnv({
    pg,
    env: { TEST_DATABASE_URL: "postgresql://u:p@127.0.0.1:5432/proteus_test" },
    testDbSafety: async () =>
      fakeTestDbSafety({
        assertTestDatabaseVerified: async () => {
          throw new Error("Proteus Test Database Safety (ADR-026): connected identity overlap");
        },
      }),
  });
  const cli = parseCli(["test-db:init"]);
  const code = await cmdTestDbInit(env, cli);
  assert.equal(code, 1);
  assert.match(out.join("\n"), /connected identity overlap/);
});
