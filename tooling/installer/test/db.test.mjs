// DATABASE — Mode B classification + Mode A plan, with a MOCKED PgConnector
// (ADR-016 §22, §42). No real PostgreSQL is contacted.

import test from "node:test";
import assert from "node:assert/strict";

import { probeConnectivity, planModeA, applyModeA, buildDatabaseUrl } from "../dist/index.js";

/** A fake pg connector driven by a per-URL query script. */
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

test("probeConnectivity: empty database", async () => {
  const conn = fakeConnector({
    "*": {
      "SELECT 1": [{ "?column?": 1 }],
      "is_superuser": [{ v: "off" }],
      "has_schema_privilege": [{ v: true }],
      "pg_tables": [],
    },
  });
  const r = await probeConnectivity(conn, "postgresql://u:p@h/d");
  assert.equal(r.reachable, true);
  assert.equal(r.classification, "empty");
  assert.equal(r.isSuperuser, false);
  assert.equal(r.canCreateInPublic, true);
});

test("probeConnectivity: recognized Proteus schema", async () => {
  const conn = fakeConnector({
    "*": {
      "SELECT 1": [{}],
      "is_superuser": [{ v: "off" }],
      "has_schema_privilege": [{ v: true }],
      "pg_tables": [{ tablename: "_prisma_migrations" }, { tablename: "tenant" }, { tablename: "tenant_invite" }],
    },
  });
  assert.equal((await probeConnectivity(conn, "u")).classification, "proteus");
});

test("probeConnectivity: foreign non-empty schema", async () => {
  const conn = fakeConnector({
    "*": {
      "SELECT 1": [{}],
      "is_superuser": [{ v: "on" }],
      "has_schema_privilege": [{ v: false }],
      "pg_tables": [{ tablename: "tenant" }, { tablename: "orders" }],
    },
  });
  const r = await probeConnectivity(conn, "u");
  assert.equal(r.classification, "foreign");
  assert.equal(r.isSuperuser, true);
});

test("probeConnectivity: unreachable -> reachable:false, error redacted", async () => {
  const conn = { connect: () => Promise.reject(new Error("password authentication failed for postgresql://u:sekret@h/d")) };
  const r = await probeConnectivity(conn, "postgresql://u:sekret@h/d");
  assert.equal(r.reachable, false);
  assert.doesNotMatch(r.error ?? "", /sekret/);
});

test("planModeA: both absent -> CREATE ROLE (redacted pw) + CREATE DATABASE + REVOKE + GRANT, NO DROP/TRUNCATE", async () => {
  const conn = fakeConnector({ "postgresql://admin:pw@127.0.0.1:5432/postgres": { "pg_roles": [], "pg_database": [] } });
  const plan = await planModeA(conn, {
    mode: "create",
    host: "127.0.0.1",
    port: 5432,
    name: "pilotapp",
    role: "pilotapp_app",
    sslmode: "prefer",
    adminDatabaseUrl: "postgresql://admin:pw@127.0.0.1:5432/postgres",
  });
  assert.equal(plan.createRole, true);
  assert.equal(plan.createDatabase, true);
  const sql = plan.statements.join("\n");
  assert.match(sql, /CREATE ROLE "pilotapp_app" LOGIN PASSWORD '<redacted>' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS/);
  assert.match(sql, /CREATE DATABASE "pilotapp" OWNER "pilotapp_app"/);
  assert.match(sql, /REVOKE ALL ON DATABASE "pilotapp" FROM PUBLIC/);
  assert.match(sql, /GRANT CONNECT, TEMPORARY ON DATABASE "pilotapp" TO "pilotapp_app"/);
  assert.doesNotMatch(sql, /DROP|TRUNCATE|ALTER ROLE|DELETE/i);
});

test("planModeA: existing role + database are preserved (no create, warnings)", async () => {
  const conn = fakeConnector({ "*": { "pg_roles": [{ "?column?": 1 }], "pg_database": [{ "?column?": 1 }] } });
  const plan = await planModeA(conn, {
    mode: "create", host: "h", port: 5432, name: "app", role: "app_role", sslmode: "require",
    adminDatabaseUrl: "postgresql://admin:pw@h:5432/postgres",
  });
  assert.equal(plan.createRole, false);
  assert.equal(plan.createDatabase, false);
  assert.equal(plan.statements.length, 0);
  assert.equal(plan.warnings.length, 2);
});

test("applyModeA: emits only CREATE/REVOKE/GRANT; the redacted plan never carries the password", async () => {
  const conn = fakeConnector({ "*": { "pg_roles": [], "pg_database": [] } });
  const cfg = { mode: "create", host: "h", port: 5432, name: "app", role: "app_role", sslmode: "prefer", adminDatabaseUrl: "postgresql://admin:pw@h:5432/postgres" };
  const plan = await planModeA(conn, cfg);
  // the preview the installer keeps / prints must never contain the real pw
  assert.doesNotMatch(plan.statements.join("\n"), /S3CR3TPW/);
  assert.match(plan.statements.join("\n"), /PASSWORD '<redacted>'/);
  // capture what applyModeA actually sends to pg
  let session;
  const capturing = { connect: async (u) => (session = await conn.connect(u)) };
  await applyModeA(capturing, cfg, plan, "S3CR3TPW");
  const texts = session._applied.map((a) => a.text).join("\n");
  assert.match(texts, /CREATE ROLE .* NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS/);
  assert.match(texts, /CREATE DATABASE/);
  assert.match(texts, /REVOKE ALL ON DATABASE/);
  assert.doesNotMatch(texts, /\bDROP\b|\bTRUNCATE\b|\bALTER ROLE\b|\bDELETE\b/i);
});

test("buildDatabaseUrl: encodes credentials, adds schema + sslmode; empty password omits ':'", () => {
  const url = buildDatabaseUrl({ user: "app_role", password: "a-b_c", host: "127.0.0.1", port: 5432, name: "app", sslmode: "require" });
  assert.equal(url, "postgresql://app_role:a-b_c@127.0.0.1:5432/app?schema=public&sslmode=require");
  const weird = buildDatabaseUrl({ user: "r", password: "p@ss/w:d", host: "h", port: 5432, name: "n", sslmode: "disable" });
  assert.match(weird, /:p%40ss%2Fw%3Ad@/);
  const noPw = buildDatabaseUrl({ user: "peeruser", password: "", host: "localhost", port: 5432, name: "app", sslmode: "prefer" });
  assert.equal(noPw, "postgresql://peeruser@localhost:5432/app?schema=public&sslmode=prefer");
});
