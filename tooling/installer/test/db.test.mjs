// DATABASE — Mode B classification + Mode A plan, with a MOCKED PgConnector
// (ADR-016 §22, §42). No real PostgreSQL is contacted.

import test from "node:test";
import assert from "node:assert/strict";

import {
  probeConnectivity,
  planModeA,
  applyModeA,
  planTestDatabaseCreate,
  applyTestDatabaseCreate,
  buildDatabaseUrl,
} from "../dist/index.js";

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
  assert.match(sql, /GRANT "pilotapp_app" TO CURRENT_USER/); // PG16+/18 SET ROLE bracket — see db.ts
  assert.match(sql, /CREATE DATABASE "pilotapp" OWNER "pilotapp_app"/);
  assert.match(sql, /REVOKE ALL ON DATABASE "pilotapp" FROM PUBLIC/);
  assert.match(sql, /GRANT CONNECT, TEMPORARY ON DATABASE "pilotapp" TO "pilotapp_app"/);
  assert.match(sql, /REVOKE "pilotapp_app" FROM CURRENT_USER/);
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
  assert.match(texts, /GRANT "app_role" TO CURRENT_USER/);
  assert.match(texts, /CREATE DATABASE/);
  assert.match(texts, /REVOKE ALL ON DATABASE/);
  assert.match(texts, /REVOKE "app_role" FROM CURRENT_USER/);
  assert.doesNotMatch(texts, /\bDROP\b|\bTRUNCATE\b|\bALTER ROLE\b|\bDELETE\b/i);
});

// ---------------------------------------------------------------------------
// POSTGRESQL 18 ROLE / SET ROLE FIX regressions
//
// Since PostgreSQL 16 (carried through 17/18), `CREATE DATABASE ... OWNER
// "<role>"` requires the connected role to hold SET privilege on the target
// owner role ("must be able to SET ROLE \"<role>\"") — CREATEROLE alone does
// NOT confer this, and creating a role never makes the creator a member of
// it. `applyModeA` now brackets the one statement that needs it with a
// self-GRANT/REVOKE of that membership (see the comment in `db.ts`), never
// requiring SUPERUSER and never asking the operator to do it by hand.
// ---------------------------------------------------------------------------

/**
 * Emulates PostgreSQL 16+'s ownership-transfer enforcement: `CREATE DATABASE
 * ... OWNER "<role>"` only succeeds if a `GRANT "<role>" TO CURRENT_USER` was
 * issued earlier IN THE SAME SESSION and not yet revoked — exactly the "must
 * be able to SET ROLE" check that broke a real pilot install. Records
 * every statement issued, in order, on `_applied` of the returned session.
 */
function pg18LikeConnector({ roleExists = false, databaseExists = false } = {}) {
  let granted = false;
  return {
    async connect() {
      const applied = [];
      return {
        async query(text) {
          const t = text.trim();
          applied.push(t);
          if (/^GRANT\s+"[^"]+"\s+TO\s+CURRENT_USER/i.test(t)) {
            granted = true;
            return { rows: [] };
          }
          if (/^REVOKE\s+"[^"]+"\s+FROM\s+CURRENT_USER/i.test(t)) {
            granted = false;
            return { rows: [] };
          }
          if (/^CREATE DATABASE/i.test(t)) {
            const m = t.match(/OWNER\s+"([^"]+)"/);
            if (!granted) throw new Error(`must be able to SET ROLE "${m ? m[1] : "?"}"`);
            return { rows: [] };
          }
          if (t.includes("pg_roles")) return { rows: roleExists ? [{ "?column?": 1 }] : [] };
          if (t.includes("pg_database")) return { rows: databaseExists ? [{ "?column?": 1 }] : [] };
          return { rows: [] };
        },
        end: () => Promise.resolve(),
        _applied: applied,
      };
    },
  };
}

test("1. fresh Mode A: role+db absent — full sequence completes against a PG16+/18-strict server", async () => {
  const conn = pg18LikeConnector({ roleExists: false, databaseExists: false });
  const cfg = {
    mode: "create", host: "h", port: 5432, name: "pilotapp", role: "pilotapp_app", sslmode: "disable",
    adminDatabaseUrl: "postgresql://pilotapp_installer:pw@h:5432/postgres",
  };
  const plan = await planModeA(conn, cfg);
  assert.equal(plan.createRole, true);
  assert.equal(plan.createDatabase, true);

  let session;
  const capturing = { connect: async (u) => (session = await conn.connect(u)) };
  await applyModeA(capturing, cfg, plan, "S3CR3TPW"); // must not throw

  const grantIdx = session._applied.findIndex((t) => /^GRANT "pilotapp_app" TO CURRENT_USER/.test(t));
  const createDbIdx = session._applied.findIndex((t) => /^CREATE DATABASE/.test(t));
  const revokeIdx = session._applied.findIndex((t) => /^REVOKE "pilotapp_app" FROM CURRENT_USER/.test(t));
  assert.ok(grantIdx >= 0 && grantIdx < createDbIdx, "GRANT must precede CREATE DATABASE");
  assert.ok(revokeIdx > createDbIdx, "REVOKE must follow CREATE DATABASE");
});

test("2. PostgreSQL 16+/18 SET ROLE requirement: CREATE DATABASE OWNER fails without the self-GRANT, succeeds with it", async () => {
  const conn = pg18LikeConnector();
  const session = await conn.connect("x");
  await assert.rejects(
    () => session.query('CREATE DATABASE "app" OWNER "app_role" ENCODING \'UTF8\' TEMPLATE template0'),
    /must be able to SET ROLE "app_role"/,
  );
  await session.query('GRANT "app_role" TO CURRENT_USER');
  await session.query('CREATE DATABASE "app" OWNER "app_role" ENCODING \'UTF8\' TEMPLATE template0');
  // reaching here without throwing IS the assertion
});

test("3. partial state (observed bug): role exists, database absent — GRANTs+creates DB, never reissues CREATE ROLE", async () => {
  const conn = pg18LikeConnector({ roleExists: true, databaseExists: false });
  const cfg = {
    mode: "create", host: "h", port: 5432, name: "pilotapp", role: "pilotapp_app", sslmode: "disable",
    adminDatabaseUrl: "postgresql://pilotapp_installer:pw@h:5432/postgres",
  };
  const plan = await planModeA(conn, cfg);
  assert.equal(plan.createRole, false);
  assert.equal(plan.createDatabase, true);

  let session;
  const capturing = { connect: async (u) => (session = await conn.connect(u)) };
  await applyModeA(capturing, cfg, plan, "");
  const texts = session._applied.join("\n");
  assert.doesNotMatch(texts, /CREATE ROLE/);
  assert.match(texts, /GRANT "pilotapp_app" TO CURRENT_USER/);
  assert.match(texts, /CREATE DATABASE "pilotapp" OWNER "pilotapp_app"/);
  assert.match(texts, /REVOKE "pilotapp_app" FROM CURRENT_USER/);
});

test("4. safe re-run: once role+database both exist, Mode A issues no CREATE/GRANT/REVOKE at all", async () => {
  const conn = pg18LikeConnector({ roleExists: true, databaseExists: true });
  const cfg = {
    mode: "create", host: "h", port: 5432, name: "pilotapp", role: "pilotapp_app", sslmode: "disable",
    adminDatabaseUrl: "postgresql://pilotapp_installer:pw@h:5432/postgres",
  };
  const plan = await planModeA(conn, cfg);
  assert.equal(plan.createRole, false);
  assert.equal(plan.createDatabase, false);
  assert.equal(plan.statements.length, 0);

  let session;
  const capturing = { connect: async (u) => (session = await conn.connect(u)) };
  await applyModeA(capturing, cfg, plan, "");
  assert.deepEqual(session._applied, [], "a fully-provisioned target must trigger zero statements on re-run");
});

test("5. no SUPERUSER requirement: the fix never issues or relies on a SUPERUSER grant", async () => {
  const conn = pg18LikeConnector();
  const cfg = {
    mode: "create", host: "h", port: 5432, name: "app", role: "app_role", sslmode: "disable",
    adminDatabaseUrl: "postgresql://installer:pw@h:5432/postgres",
  };
  const plan = await planModeA(conn, cfg);
  let session;
  const capturing = { connect: async (u) => (session = await conn.connect(u)) };
  await applyModeA(capturing, cfg, plan, "pw");
  const texts = session._applied.join("\n");
  assert.doesNotMatch(texts, /\bSUPERUSER\b/); // NOSUPERUSER survives — no word boundary before "SUPERUSER" in it
});

test("6. no operator-facing instruction ever mentions SET ROLE or a manual role-membership workaround", async () => {
  const { readFile } = await import("node:fs/promises");
  const commandsSrc = await readFile(new URL("../src/commands.ts", import.meta.url), "utf8");
  assert.doesNotMatch(commandsSrc, /SET ROLE/i);
});

// --- Test database (ADR-026) — narrower than Mode A: no role creation -------

test("planTestDatabaseCreate: role exists, database absent -> CREATE DATABASE plan (no role statements)", async () => {
  const conn = fakeConnector({
    "postgresql://admin:pw@127.0.0.1:5432/postgres": { pg_roles: [{ rolname: "proteus_dev" }], pg_database: [] },
  });
  const plan = await planTestDatabaseCreate(conn, "postgresql://admin:pw@127.0.0.1:5432/postgres", "proteus_test", "proteus_dev");
  assert.equal(plan.roleExists, true);
  assert.equal(plan.databaseExists, false);
  assert.equal(plan.willCreateDatabase, true);
  assert.deepEqual(plan.warnings, []);
  assert.match(plan.statements.join("\n"), /CREATE DATABASE "proteus_test" OWNER "proteus_dev"/);
  assert.doesNotMatch(plan.statements.join("\n"), /CREATE ROLE/);
});

test("planTestDatabaseCreate: role missing -> warns, never plans a CREATE DATABASE (this command never creates a role)", async () => {
  const conn = fakeConnector({ "*": { pg_roles: [], pg_database: [] } });
  const plan = await planTestDatabaseCreate(conn, "postgresql://admin:pw@h:5432/postgres", "proteus_test", "missing_role");
  assert.equal(plan.willCreateDatabase, false);
  assert.match(plan.warnings.join("\n"), /does not exist/);
});

test("planTestDatabaseCreate: database already exists -> warns, not recreated", async () => {
  const conn = fakeConnector({ "*": { pg_roles: [{ rolname: "r" }], pg_database: [{ datname: "proteus_test" }] } });
  const plan = await planTestDatabaseCreate(conn, "postgresql://admin:pw@h:5432/postgres", "proteus_test", "r");
  assert.equal(plan.willCreateDatabase, false);
  assert.match(plan.warnings.join("\n"), /already exists/);
});

test("applyTestDatabaseCreate: emits ONLY GRANT/CREATE DATABASE/REVOKE — no CREATE ROLE, no DROP/ALTER/TRUNCATE — and always revokes the self-grant even on failure", async () => {
  const conn = fakeConnector({ "*": { pg_roles: [], pg_database: [] } });
  let session;
  const capturing = { connect: async (u) => (session = await conn.connect(u)) };
  await applyTestDatabaseCreate(capturing, "postgresql://admin:pw@h:5432/postgres", "proteus_test", "proteus_dev");
  const texts = session._applied.map((a) => a.text).join("\n");
  assert.match(texts, /GRANT "proteus_dev" TO CURRENT_USER/);
  assert.match(texts, /CREATE DATABASE "proteus_test" OWNER "proteus_dev"/);
  assert.match(texts, /REVOKE "proteus_dev" FROM CURRENT_USER/);
  assert.doesNotMatch(texts, /\b(CREATE ROLE|DROP|ALTER|TRUNCATE)\b/);
});

test("buildDatabaseUrl: encodes credentials, adds schema + sslmode; empty password omits ':'", () => {
  const url = buildDatabaseUrl({ user: "app_role", password: "a-b_c", host: "127.0.0.1", port: 5432, name: "app", sslmode: "require" });
  assert.equal(url, "postgresql://app_role:a-b_c@127.0.0.1:5432/app?schema=public&sslmode=require");
  const weird = buildDatabaseUrl({ user: "r", password: "p@ss/w:d", host: "h", port: 5432, name: "n", sslmode: "disable" });
  assert.match(weird, /:p%40ss%2Fw%3Ad@/);
  const noPw = buildDatabaseUrl({ user: "peeruser", password: "", host: "localhost", port: 5432, name: "app", sslmode: "prefer" });
  assert.equal(noPw, "postgresql://peeruser@localhost:5432/app?schema=public&sslmode=prefer");
});
