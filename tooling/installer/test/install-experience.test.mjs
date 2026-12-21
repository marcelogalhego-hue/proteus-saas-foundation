// Operator Installation Experience V1 — focused, fully mocked (no real DB/Prisma/pg).

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import {
  deriveDefaults,
  applyDerived,
  renderReview,
  classifyConnError,
  probeAdmin,
  cmdInstall,
  parseCli,
} from "../dist/index.js";

async function fixtureRepo({ withSource = true } = {}) {
  const parent = await mkdtemp(join(tmpdir(), "bx-parent-"));
  const dir = join(parent, "public_html");
  await mkdir(join(dir, "packages/database/prisma/schema"), { recursive: true });
  await mkdir(join(dir, "apps/web"), { recursive: true });
  await writeFile(join(dir, "pnpm-workspace.yaml"), "packages:\n");
  await writeFile(join(dir, "pnpm-lock.yaml"), "lockfileVersion: 9\n");
  await writeFile(join(dir, "package.json"), JSON.stringify({ name: "pilotapp" }, null, 2) + "\n");
  // Prisma schema FOLDER layout (multi-file — ADR-018).
  await writeFile(join(dir, "packages/database/prisma/schema/datasource.prisma"), "// fixture\n");
  if (withSource) {
    await writeFile(
      join(dir, "proteus.source.json"),
      JSON.stringify({ kind: "proteus-source-provenance", projectName: "PILOTAPP", projectSlug: "pilotapp", proteusCommit: "abc123", proteusRelease: null }, null, 2) + "\n",
    );
  }
  return dir;
}

/** A fake pg connector driven by a `handler(sqlText) -> rows | throws`. */
function fakePg(handler) {
  return {
    connect: async () => ({
      query: async (t) => {
        const r = handler(t);
        if (r instanceof Error) throw r;
        return { rows: r ?? [{}] };
      },
      end: async () => {},
    }),
  };
}

/** A pg that always fails to connect with the given message. */
function unreachablePg(message) {
  return {
    connect: async () => {
      throw new Error(message);
    },
  };
}

function fakeDb() {
  return {
    findUserByEmail: async () => null,
    findTenantBootstrapState: async () => null,
    runProvisionTenantWithOwner: async (i) => ({ id: "t1", slug: i.slug, name: i.name, status: "ACTIVE" }),
    runBootstrapOwnerAccess: async () => ({ roleId: "r", assignmentId: "a" }),
    runPermissionRegistrySync: async () => ({ added: 1, reactivated: 0, deactivated: 0, unchanged: 5 }),
    readAllPermissionDefinitions: async () => [],
    readAppliedMigrations: async () => ({ count: 8, latest: "20260101_init" }),
    pingDatabase: async () => true,
  };
}

function installEnv(dir, over = {}) {
  const out = [];
  return {
    out,
    env: {
      repoRoot: dir,
      argv: [],
      env: {},
      out: (l) => out.push(l),
      err: (l) => out.push(l),
      getuid: () => 1000,
      pg: over.pg ?? fakePg((t) => (t.includes("pg_tables") ? [] : t.includes("rolcreatedb") ? [{ rolcreatedb: true, rolcreaterole: true, rolsuper: false }] : t.includes("is_superuser") ? [{ v: "off" }] : t.includes("has_schema_privilege") ? [{ v: true }] : [{}])),
      runner: over.runner ?? (async () => ({ code: 0, stdout: "Database schema is up to date!", stderr: "" })),
      installerDb: async () => fakeDb(),
      pnpmVersion: async () => "10.0.0",
      ...over.env,
    },
  };
}

// ---------------------------------------------------------------------------
// deriveDefaults
// ---------------------------------------------------------------------------

test("deriveDefaults: reads project identity from proteus.source.json + package.json", async () => {
  const dir = await fixtureRepo();
  const d = await deriveDefaults(dir, { HOME: "/home/appuser" });
  assert.equal(d.projectName, "PILOTAPP");
  assert.equal(d.projectSlug, "pilotapp");
  assert.equal(d.appDatabaseName, "pilotapp");
  assert.equal(d.appDatabaseRole, "pilotapp_app");
  assert.equal(d.bootstrapDatabaseRole, "pilotapp_installer");
  assert.equal(d.workspaceName, "PILOTAPP");
  assert.equal(d.workspaceSlug, "pilotapp");
  assert.equal(d.environmentName, "production");
  assert.equal(d.defaultLocale, "en-US");
  assert.equal(d.dbHost, "localhost");
  assert.equal(d.dbPort, "5432");
  assert.equal(d.proteusCommit, "abc123");
  // a safe storage path outside the repo / web roots
  assert.ok(d.storageRoot && d.storageRoot.startsWith("/"));
  assert.ok(!d.storageRoot.startsWith(`${dir}/`));
  assert.equal(d.storageRoot, join(dirname(dir), "pilotapp-storage"));
});

test("deriveDefaults: no source file, reserved package name -> minimal defaults", async () => {
  const dir = await mkdtemp(join(tmpdir(), "bx-min-"));
  await writeFile(join(dir, "package.json"), JSON.stringify({ name: "proteus-saas-foundation" }));
  const d = await deriveDefaults(dir, {});
  assert.equal(d.projectSlug, undefined);
  assert.equal(d.appDatabaseName, undefined);
  assert.equal(d.environmentName, "production");
  assert.equal(d.dbHost, "localhost");
});

test("applyDerived: fills only undefined fields, never overrides an explicit value", async () => {
  const dir = await fixtureRepo();
  const d = await deriveDefaults(dir, { HOME: "/home/x" });
  const r = applyDerived({ createDatabase: true, dbName: "custom" }, d);
  assert.equal(r.dbName, "custom"); // kept
  assert.equal(r.dbRole, "pilotapp_app"); // filled
  assert.equal(r.adminUser, "pilotapp_installer"); // filled
  assert.equal(r.dbHost, "localhost");
  assert.equal(r.environmentName, "production");
});

// ---------------------------------------------------------------------------
// connection error classification + admin privilege probe
// ---------------------------------------------------------------------------

test("classifyConnError: unreachable vs auth vs role-missing vs missing-db", () => {
  assert.equal(classifyConnError("connect ECONNREFUSED 127.0.0.1:5432"), "unreachable");
  assert.equal(classifyConnError("getaddrinfo ENOTFOUND db.internal"), "unreachable");
  assert.equal(classifyConnError('password authentication failed for user "acme_installer"'), "auth");
  // "role ... does not exist" is its own kind — a missing bootstrap role is a
  // different, more actionable case than a wrong password (Local Postgres
  // Admin UX improvement).
  assert.equal(classifyConnError('role "nope" does not exist'), "role-missing");
  assert.equal(classifyConnError('database "acme" does not exist'), "missing-db");
});

test("probeAdmin: reports CREATEDB/CREATEROLE from pg_roles; redacts connection errors", async () => {
  const ok = await probeAdmin(
    fakePg((t) => (t.includes("rolcreatedb") ? [{ rolcreatedb: true, rolcreaterole: true, rolsuper: false }] : [{}])),
    "postgresql://admin:secretpw@localhost:5432/postgres",
  );
  assert.deepEqual([ok.reachable, ok.authOk, ok.canCreateDb, ok.canCreateRole], [true, true, true, true]);

  const noPriv = await probeAdmin(
    fakePg((t) => (t.includes("rolcreatedb") ? [{ rolcreatedb: false, rolcreaterole: false, rolsuper: false }] : [{}])),
    "postgresql://admin:secretpw@localhost:5432/postgres",
  );
  assert.equal(noPriv.canCreateDb, false);
  assert.equal(noPriv.canCreateRole, false);

  const bad = await probeAdmin(
    unreachablePg('connection to server failed: FATAL: password authentication failed for user "x"'),
    "postgresql://x:secretpw@h/d",
  );
  assert.equal(bad.reachable, false);
  assert.equal(bad.errorKind, "auth");

  // a credential URL appearing in an error is redacted
  const urly = await probeAdmin(unreachablePg("could not connect to postgresql://x:secretpw@h:5432/d"), "postgresql://x:secretpw@h/d");
  assert.doesNotMatch(urly.error ?? "", /secretpw/);
});

// ---------------------------------------------------------------------------
// review screen
// ---------------------------------------------------------------------------

function reviewFor(overrides = {}) {
  const config = {
    appUrl: "https://app.example.com",
    appName: "PILOTAPP",
    environmentName: "production",
    defaultLocale: "en-US",
    db: { mode: "create", host: "localhost", port: 5432, name: "pilotapp", role: "pilotapp_app", sslmode: "prefer", adminDatabaseUrl: "postgresql://pilotapp_installer:TOPSECRET@localhost:5432/postgres" },
    smtp: { skip: true },
    storageRoot: "/home/app.example.com/pilotapp-storage",
    ...overrides.config,
  };
  const detected = { dbMode: "create", dbRoleExists: false, dbDatabaseExists: false, storageRootExists: false, storageRootWritable: false, storageParentWritable: true, envDbExists: false, envAppExists: false, ...overrides.detected };
  const plan = overrides.plan ?? [
    { id: "database", decision: "confirm", message: "create role/db" },
    { id: "env", decision: "confirm", message: "write env" },
    { id: "migrate", decision: "confirm", message: "migrate" },
    { id: "generate", decision: "run", message: "generate" },
    { id: "permissions", decision: "run", message: "sync" },
    { id: "storage", decision: "confirm", message: "mkdir" },
    { id: "provenance", decision: "run", message: "write" },
    { id: "doctor", decision: "run", message: "check" },
  ];
  return renderReview({ appName: "PILOTAPP", config, detected, plan, dryRun: overrides.dryRun ?? false }).join("\n");
}

test("renderReview: shows the operator sections, contains NO secrets and NO internal vocabulary", () => {
  const text = reviewFor();
  assert.match(text, /Application\n\s+Name\s+PILOTAPP/);
  assert.match(text, /URL\s+https:\/\/app\.example\.com/);
  assert.match(text, /Database\n\s+Server\s+localhost:5432/);
  assert.match(text, /App login\s+pilotapp_app/);
  assert.match(text, /App password\s+generated securely/);
  assert.match(text, /File storage/);
  assert.match(text, /Proteus will:/);
  assert.match(text, /Proteus will NOT:/);
  assert.match(text, /send any email/);

  // no secrets, no internal terms
  assert.doesNotMatch(text, /TOPSECRET/);
  assert.doesNotMatch(text, /postgresql:\/\//);
  assert.doesNotMatch(text, /Prisma|Turbo|\btsc\b|packages\/database\/\.env|DATABASE_URL|BETTER_AUTH_SECRET|sslmode|permission registry/i);
});

test("renderReview: dry-run banner differs and existing objects are shown as kept", () => {
  const text = reviewFor({ dryRun: true, detected: { dbRoleExists: true, dbDatabaseExists: true } });
  assert.match(text, /Preview — nothing will be changed/);
  assert.match(text, /pilotapp.*exists — kept/);
});

test("renderReview: skipped email is NOT claimed to be stored/kept in production — dev-capture wording is scoped to outside production only", () => {
  const text = reviewFor(); // smtp.skip: true
  assert.match(text, /outside production, mail is captured locally for testing/);
  assert.match(text, /in production, anything that needs to send an email .* will fail until you configure it/);
  // the old, environment-blind claim must be gone
  assert.doesNotMatch(text, /the app stores outgoing mail locally until you configure it/);
  assert.doesNotMatch(text, /stored locally by the app/);
});

test("renderReview: configured email shows host:port, unaffected by the skipped-email wording change", () => {
  const text = reviewFor({ config: { smtp: { skip: false, host: "smtp.example.com", port: 2525 } } });
  assert.match(text, /smtp\.example\.com:2525/);
  assert.doesNotMatch(text, /captured locally|mail is captured/);
});

// ---------------------------------------------------------------------------
// cmdInstall: pre-mutation privilege failure (no mutation), one consent, resume
// ---------------------------------------------------------------------------

test("cmdInstall: Mode A — admin login without CREATEDB/CREATEROLE fails BEFORE any mutation, with operator guidance", async () => {
  const dir = await fixtureRepo();
  const applied = [];
  const { env, out } = installEnv(dir, {
    pg: fakePg((t) => {
      if (t.includes("rolcreatedb")) return [{ rolcreatedb: false, rolcreaterole: false, rolsuper: false }];
      if (/^\s*CREATE (ROLE|DATABASE)/i.test(t)) applied.push(t);
      return t.includes("pg_tables") ? [] : [{}];
    }),
  });
  const code = await cmdInstall(
    env,
    parseCli([
      "install", "--non-interactive", "--yes", "--create-database",
      "--app-url", "https://app.example.com",
      "--admin-user", "pilotapp_installer",
      "--db-name", "pilotapp", "--db-role", "pilotapp_app",
      "--storage-root", join(dirname(dir), "s"),
    ]),
    // admin password via env
  );
  env.env.PROTEUS_INSTALL_ADMIN_PASSWORD = "pw"; // (set for completeness; assembleConfig read it below)
  const text = out.join("\n");
  assert.equal(code, 1);
  assert.match(text, /cannot create databases and logins/i);
  assert.match(text, /ALTER ROLE .*CREATEDB CREATEROLE/);
  assert.match(text, /Safe to re-run:\s*yes/i);
  assert.equal(applied.length, 0, "no CREATE ROLE / CREATE DATABASE was issued");
});

test("cmdInstall: Mode A — admin login does not exist yet -> actionable CREATE ROLE guidance (Local Postgres Admin UX), not a generic 'wrong password' message", async () => {
  const dir = await fixtureRepo();
  const { env, out } = installEnv(dir, {
    pg: unreachablePg('role "pilotapp_installer" does not exist'),
  });
  const code = await cmdInstall(
    env,
    parseCli([
      "install", "--non-interactive", "--yes", "--create-database",
      "--app-url", "https://app.example.com",
      "--admin-user", "pilotapp_installer",
      "--db-name", "pilotapp", "--db-role", "pilotapp_app",
      "--storage-root", join(dirname(dir), "s"),
    ]),
  );
  const text = out.join("\n");
  assert.equal(code, 1);
  assert.match(text, /installer\/admin login "pilotapp_installer" does not exist yet in PostgreSQL/);
  assert.match(text, /sudo -u postgres psql -c/);
  assert.match(text, /CREATE ROLE pilotapp_installer LOGIN PASSWORD .* CREATEDB CREATEROLE NOSUPERUSER/);
  assert.match(text, /Safe to re-run:\s*yes/i);
  assert.doesNotMatch(text, /wrong username or password/i);
});

test("cmdInstall: unreachable PostgreSQL fails before mutation with 'not reachable' + safe-to-re-run", async () => {
  const dir = await fixtureRepo();
  const { env, out } = installEnv(dir, { pg: unreachablePg("connect ECONNREFUSED 127.0.0.1:5432") });
  const code = await cmdInstall(
    env,
    parseCli([
      "install", "--non-interactive", "--yes",
      "--app-url", "https://app.example.com",
      "--database-url", "postgresql://pilotapp_app:pw@127.0.0.1:5432/pilotapp?schema=public",
      "--storage-root", join(dirname(dir), "s"),
    ]),
  );
  assert.equal(code, 1);
  const text = out.join("\n");
  assert.match(text, /PostgreSQL is not reachable/);
  assert.match(text, /Safe to re-run:\s*yes/i);
});

test("cmdInstall: one consent — non-interactive --yes runs to completion with no per-step prompts", async () => {
  const dir = await fixtureRepo();
  const sp = await mkdtemp(join(tmpdir(), "bx-s-"));
  const { env, out } = installEnv(dir);
  const code = await cmdInstall(
    env,
    parseCli([
      "install", "--non-interactive", "--yes",
      "--app-url", "https://app.example.com",
      "--database-url", "postgresql://pilotapp_app:pw@127.0.0.1:5432/pilotapp?schema=public",
      "--storage-root", join(sp, "storage"),
      "--skip-generate",
    ]),
  );
  const text = out.join("\n");
  assert.equal(code, 0, text);
  assert.match(text, /Review — nothing has changed yet/);
  assert.match(text, /Installation complete/);
  // env files really written
  assert.ok(existsSync(join(dir, "packages/database/.env")));
  assert.ok(existsSync(join(dir, "apps/web/.env")));
  // storage dir really created
  assert.ok(existsSync(join(sp, "storage")));
  // skipped-email wording (Review screen + post-install summary) is scoped to
  // outside production, never claims production mail is stored/kept locally
  assert.match(text, /outside production, mail is captured locally for testing/);
  assert.match(text, /captured locally outside production; in production, email-dependent actions will fail/);
  assert.doesNotMatch(text, /stored locally by the app/);
  assert.doesNotMatch(text, /stores outgoing mail locally until you configure it/);
});

test("cmdInstall: dry-run makes ZERO changes (no env files, no storage dir)", async () => {
  const dir = await fixtureRepo();
  const sp = await mkdtemp(join(tmpdir(), "bx-dry-"));
  const { env, out } = installEnv(dir);
  const code = await cmdInstall(
    env,
    parseCli([
      "install", "--non-interactive", "--dry-run",
      "--app-url", "https://app.example.com",
      "--database-url", "postgresql://pilotapp_app:pw@127.0.0.1:5432/pilotapp?schema=public",
      "--storage-root", join(sp, "storage"),
    ]),
  );
  const text = out.join("\n");
  assert.equal(code, 0);
  assert.match(text, /Dry run — no changes will be made/);
  assert.ok(!existsSync(join(dir, "packages/database/.env")));
  assert.ok(!existsSync(join(dir, "apps/web/.env")));
  assert.ok(!existsSync(join(sp, "storage")));
  assert.doesNotMatch(text, /postgresql:\/\/pilotapp_app:pw@/); // credentials never printed
});

test("cmdInstall: Mode A partial-failure resume — generated password is persisted, re-run recovers", async () => {
  const dir = await fixtureRepo();
  const sp = await mkdtemp(join(tmpdir(), "bx-resume-"));
  let roleCreated = false;
  const pg = fakePg((t) => {
    if (t.includes("rolcreatedb")) return [{ rolcreatedb: true, rolcreaterole: true, rolsuper: false }];
    if (t.includes("pg_roles WHERE rolname")) return roleCreated ? [{ "?column?": 1 }] : [];
    if (t.includes("pg_database WHERE datname")) return roleCreated ? [{ "?column?": 1 }] : [];
    if (/^\s*CREATE ROLE/i.test(t)) {
      roleCreated = true;
      return [{}];
    }
    return t.includes("pg_tables") ? [] : [{}];
  });

  // run 1: role/db get created, then MIGRATION fails
  const run1 = installEnv(dir, {
    pg,
    runner: async (_f, args) =>
      args.includes("deploy")
        ? { code: 1, stdout: "", stderr: "relation \"user\" already exists" }
        : { code: 0, stdout: "Following migrations have not yet been applied:\n  20260101_init\n", stderr: "" },
    env: { PROTEUS_INSTALL_ADMIN_PASSWORD: "adminpw" },
  });
  const c1 = await cmdInstall(
    run1.env,
    parseCli([
      "install", "--non-interactive", "--yes", "--create-database",
      "--app-url", "https://app.example.com",
      "--admin-user", "pilotapp_installer",
      "--db-name", "pilotapp", "--db-role", "pilotapp_app",
      "--storage-root", join(sp, "storage"),
      "--skip-generate",
    ]),
  );
  assert.equal(c1, 1);
  // the generated app password was written to the DB env file BEFORE the failure
  const envDb = await readFile(join(dir, "packages/database/.env"), "utf8");
  assert.match(envDb, /DATABASE_URL=.*pilotapp_app:.+@localhost:5432\/pilotapp/);

  // run 2: role now "exists"; migration succeeds; must reuse the saved connection, not dead-end
  const run2 = installEnv(dir, { pg, env: { PROTEUS_INSTALL_ADMIN_PASSWORD: "adminpw" } });
  const c2 = await cmdInstall(
    run2.env,
    parseCli([
      "install", "--non-interactive", "--yes", "--update", "--create-database",
      "--app-url", "https://app.example.com",
      "--admin-user", "pilotapp_installer",
      "--db-name", "pilotapp", "--db-role", "pilotapp_app",
      "--storage-root", join(sp, "storage"),
      "--skip-generate",
    ]),
  );
  const t2 = run2.out.join("\n");
  assert.equal(c2, 0, t2);
  assert.match(t2, /reusing the connection saved by a previous run/i);
  assert.doesNotMatch(t2, /does not have (its|the) password/);
});

test("cmdInstall: Mode A dead-end (role exists, no saved password) — leads with password reset, DROP is only a marked advanced/destructive alternative, no auto ALTER/DROP", async () => {
  const dir = await fixtureRepo(); // fresh: no packages/database/.env
  const sp = await mkdtemp(join(tmpdir(), "bx-deadend-"));
  const issued = [];
  const pg = fakePg((t) => {
    if (t.includes("rolcreatedb")) return [{ rolcreatedb: true, rolcreaterole: true, rolsuper: false }];
    if (t.includes("pg_roles WHERE rolname")) return [{ "?column?": 1 }]; // role ALREADY exists
    if (t.includes("pg_database WHERE datname")) return [{ "?column?": 1 }]; // db already exists
    if (/^\s*(CREATE|ALTER|DROP)\s+(ROLE|DATABASE)/i.test(t)) issued.push(t.trim());
    return t.includes("pg_tables") ? [] : [{}];
  });
  const { env, out } = installEnv(dir, { pg, env: { PROTEUS_INSTALL_ADMIN_PASSWORD: "adminpw" } });
  const code = await cmdInstall(
    env,
    parseCli([
      "install", "--non-interactive", "--yes", "--create-database",
      "--app-url", "https://app.example.com",
      "--admin-user", "pilotapp_installer",
      "--db-name", "pilotapp", "--db-role", "pilotapp_app",
      "--storage-root", join(sp, "storage"),
      "--skip-generate",
    ]),
  );
  const text = out.join("\n");
  assert.equal(code, 1);

  // safe/default path is recover/reset the password
  assert.match(text, /Recover or reset the password/i);
  assert.match(text, /use a database you already created/i);

  // deletion is present ONLY as a marked advanced/destructive alternative, AFTER the reset guidance
  assert.match(text, /Advanced \/ destructive alternative/i);
  assert.match(text, /verified[\s\S]*disposable/i);
  assert.ok(
    text.search(/Recover or reset the password/i) < text.search(/disposable/i),
    "password-reset guidance must come before the destructive alternative",
  );
  assert.doesNotMatch(text, /\bDROP ROLE\b/); // no copy-paste DROP command in the operator message
  assert.match(text, /Proteus will NOT change or remove the login/i);
  assert.match(text, /Safe to re-run: yes/i);

  // the installer issued NO ALTER / DROP (and no CREATE, since everything pre-exists)
  assert.deepEqual(issued, [], "no role/database DDL of any kind");
});

// ---------------------------------------------------------------------------
// CLEAN-ROOM V1 regressions — real operator flow: localhost, port 5432, admin
// database "postgres", SSL mode auto — and dry-run / DATABASE_URL.
// ---------------------------------------------------------------------------

test("cmdInstall: Mode A — real operator scenario (localhost:5432, admin db postgres, SSL auto) never requests TLS from the admin connection (defect 1 regression)", async () => {
  const dir = await fixtureRepo();
  const sp = await mkdtemp(join(tmpdir(), "bx-ssl-"));
  const connectedUrls = [];
  const pg = {
    connect: async (url) => {
      connectedUrls.push(url);
      return {
        query: async (t) =>
          t.includes("pg_tables")
            ? { rows: [] }
            : t.includes("rolcreatedb")
              ? { rows: [{ rolcreatedb: true, rolcreaterole: true, rolsuper: false }] }
              : t.includes("is_superuser")
                ? { rows: [{ v: "off" }] }
                : t.includes("has_schema_privilege")
                  ? { rows: [{ v: true }] }
                  : { rows: [] },
        end: async () => {},
      };
    },
  };
  const { env, out } = installEnv(dir, { pg, env: { PROTEUS_INSTALL_ADMIN_PASSWORD: "adminpw" } });
  const code = await cmdInstall(
    env,
    parseCli([
      "install", "--non-interactive", "--yes", "--create-database",
      "--app-url", "https://app.example.com",
      "--db-host", "localhost", "--db-port", "5432",
      "--admin-user", "pilotapp_installer", "--admin-db", "postgres",
      "--db-name", "pilotapp", "--db-role", "pilotapp_app",
      "--storage-root", join(sp, "storage"),
      "--skip-generate",
    ]),
  );
  const text = out.join("\n");
  assert.equal(code, 0, text);
  assert.ok(connectedUrls.length > 0);
  // no --sslmode was passed (SSL auto) — the admin connection must resolve to
  // "disable" for a local host, never "require"/"prefer" (which `pg` treats
  // identically and errors hard against a plaintext-only local server).
  for (const url of connectedUrls) {
    assert.match(url, /sslmode=disable/, url);
    assert.doesNotMatch(url, /sslmode=(require|prefer)\b/, url);
  }
});

test("cmdInstall: real (non-dry-run) install sets env.env.DATABASE_URL before any in-process Prisma-backed call (defect 2 regression)", async () => {
  const dir = await fixtureRepo();
  const sp = await mkdtemp(join(tmpdir(), "bx-dburl-"));
  const { env, out } = installEnv(dir);
  const databaseUrl = "postgresql://pilotapp_app:pw@127.0.0.1:5432/pilotapp?schema=public";
  const seenAtSyncTime = [];
  env.installerDb = async () => ({
    ...fakeDb(),
    runPermissionRegistrySync: async () => {
      seenAtSyncTime.push(env.env.DATABASE_URL);
      return { added: 1, reactivated: 0, deactivated: 0, unchanged: 5 };
    },
  });
  const code = await cmdInstall(
    env,
    parseCli([
      "install", "--non-interactive", "--yes",
      "--app-url", "https://app.example.com",
      "--database-url", databaseUrl,
      "--storage-root", join(sp, "storage"),
      "--skip-generate",
    ]),
  );
  assert.equal(code, 0, out.join("\n"));
  // this is exactly what `@proteus/database`'s Prisma client needs present in
  // `process.env` (== `env.env` for the real CLI) before it is constructed.
  assert.deepEqual(seenAtSyncTime, [databaseUrl]);
});

test("cmdInstall: first-workspace bootstrap uses the REAL findTenantBootstrapState lookup, not the old test-only path (ADR-016 §26)", async () => {
  const dir = await fixtureRepo();
  const sp = await mkdtemp(join(tmpdir(), "bx-bootstrap-"));
  const { env, out } = installEnv(dir);
  const lookupCalls = [];
  const provisionCalls = [];
  env.installerDb = async () => ({
    ...fakeDb(),
    findUserByEmail: async () => ({ id: "u1", email: "owner@example.com", emailVerified: true }),
    findTenantBootstrapState: async (slug) => {
      lookupCalls.push(slug);
      return null; // absent — case A
    },
    runProvisionTenantWithOwner: async (i) => {
      provisionCalls.push(i);
      return { id: "t1", slug: i.slug, name: i.name, status: "ACTIVE" };
    },
  });
  const code = await cmdInstall(
    env,
    parseCli([
      "install", "--non-interactive", "--yes",
      "--app-url", "https://app.example.com",
      "--database-url", "postgresql://acme_app:pw@127.0.0.1:5432/acme?schema=public",
      "--storage-root", join(sp, "storage"),
      "--skip-generate",
      "--slug", "acme", "--name", "Acme", "--owner-email", "owner@example.com",
    ]),
  );
  assert.equal(code, 0, out.join("\n"));
  assert.deepEqual(lookupCalls, ["acme"], "cmdInstall's bootstrap step must consult the real lookup before deciding anything");
  assert.equal(provisionCalls.length, 1, "absent slug (case A) still provisions exactly once");
});

test("cmdInstall: repeated identical --bootstrap-tenant run against an already-owned workspace is a clean no-op (never a raw uniqueness error)", async () => {
  const dir = await fixtureRepo();
  const sp = await mkdtemp(join(tmpdir(), "bx-bootstrap-noop-"));
  const { env, out } = installEnv(dir);
  let provisionCalled = false;
  env.installerDb = async () => ({
    ...fakeDb(),
    findUserByEmail: async () => ({ id: "u1", email: "owner@example.com", emailVerified: true }),
    findTenantBootstrapState: async () => ({ tenantId: "t1", validOwnerUserIds: ["u1"] }), // already valid for u1
    runProvisionTenantWithOwner: async () => {
      provisionCalled = true;
      throw Object.assign(new Error("Unique constraint failed on the fields: (`slug`)"), { code: "P2002" });
    },
  });
  const code = await cmdInstall(
    env,
    parseCli([
      "install", "--non-interactive", "--yes",
      "--app-url", "https://app.example.com",
      "--database-url", "postgresql://acme_app:pw@127.0.0.1:5432/acme?schema=public",
      "--storage-root", join(sp, "storage"),
      "--skip-generate",
      "--slug", "acme", "--name", "Acme", "--owner-email", "owner@example.com",
    ]),
  );
  assert.equal(code, 0, out.join("\n"));
  assert.equal(provisionCalled, false, "must never reach the create path for an already-owned workspace");
  assert.ok(out.join("\n").includes("already set up"), "operator output says the workspace already has OWNER access");
  assert.ok(!out.join("\n").match(/P2002|Unique constraint/), "no raw Prisma error surfaced");
});

test("cmdInstall: dry-run --advanced, Mode A — permission diff reported 'not available yet', no DB call ever attempted (defect 2 regression)", async () => {
  const dir = await fixtureRepo();
  const sp = await mkdtemp(join(tmpdir(), "bx-dry-a-"));
  const { env, out } = installEnv(dir, { env: { PROTEUS_INSTALL_ADMIN_PASSWORD: "adminpw" } });
  let called = false;
  env.installerDb = async () => ({
    ...fakeDb(),
    readAllPermissionDefinitions: async () => {
      called = true;
      return [];
    },
  });
  const code = await cmdInstall(
    env,
    parseCli([
      "install", "--non-interactive", "--dry-run", "--advanced", "--create-database",
      "--app-url", "https://app.example.com",
      "--admin-user", "pilotapp_installer",
      "--db-name", "pilotapp", "--db-role", "pilotapp_app",
      "--storage-root", join(sp, "storage"),
    ]),
  );
  const text = out.join("\n");
  assert.equal(code, 0, text);
  assert.equal(called, false, "Mode A must not attempt a permission-diff connection — the app DB/login don't exist yet");
  assert.match(text, /not available yet/i);
  assert.doesNotMatch(text, /Environment variable not found/);
});

test("cmdInstall: dry-run --advanced, Mode B — permission diff uses a TRANSIENT env.env.DATABASE_URL, restored after (defect 2 regression)", async () => {
  const dir = await fixtureRepo();
  const sp = await mkdtemp(join(tmpdir(), "bx-dry-b-"));
  const { env, out } = installEnv(dir);
  const databaseUrl = "postgresql://pilotapp_app:pw@127.0.0.1:5432/pilotapp?schema=public";
  let seenDuringCall;
  env.installerDb = async () => ({
    ...fakeDb(),
    readAllPermissionDefinitions: async () => {
      seenDuringCall = env.env.DATABASE_URL;
      return [];
    },
  });
  const code = await cmdInstall(
    env,
    parseCli([
      "install", "--non-interactive", "--dry-run", "--advanced",
      "--app-url", "https://app.example.com",
      "--database-url", databaseUrl,
      "--storage-root", join(sp, "storage"),
    ]),
  );
  const text = out.join("\n");
  assert.equal(code, 0, text);
  assert.equal(seenDuringCall, databaseUrl, "the read-only diff must see the planned DATABASE_URL");
  assert.equal(env.env.DATABASE_URL, undefined, "dry-run must leave no residue in the process env");
  assert.match(text, /permission catalog diff/i);
  assert.match(text, /would add:/i);
});

test("cmdInstall: dry-run --advanced — a Prisma/permission-diff failure is reported cleanly, never the raw driver/ORM error (defect 2 regression)", async () => {
  const dir = await fixtureRepo();
  const sp = await mkdtemp(join(tmpdir(), "bx-dry-leak-"));
  const { env, out } = installEnv(dir);
  env.installerDb = async () => ({
    ...fakeDb(),
    readAllPermissionDefinitions: async () => {
      throw new Error("Environment variable not found: DATABASE_URL.");
    },
  });
  const code = await cmdInstall(
    env,
    parseCli([
      "install", "--non-interactive", "--dry-run", "--advanced",
      "--app-url", "https://app.example.com",
      "--database-url", "postgresql://pilotapp_app:pw@127.0.0.1:5432/pilotapp?schema=public",
      "--storage-root", join(sp, "storage"),
    ]),
  );
  const text = out.join("\n");
  assert.equal(code, 0, text);
  assert.doesNotMatch(text, /Environment variable not found/);
  assert.match(text, /not available/i);
});
