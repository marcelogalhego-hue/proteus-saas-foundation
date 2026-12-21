// FIRST TENANT / OWNER (mocked InstallerDb) + DOCTOR + CLI dry-run
// (ADR-016 §22, §26, §30, §31, §42). No real DB / Prisma / pg.

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  bootstrapFirstTenant,
  runDoctor,
  cmdInstall,
  cmdDoctor,
  cmdTenantBootstrap,
  commandHelp,
  parseCli,
  realInstallerDb,
  readProvenance,
  writeProvenance,
} from "../dist/index.js";

/** A fake InstallerDb — deliberately has ONLY the sanctioned methods. */
function fakeDb(over = {}) {
  const calls = [];
  const rec = (name) => (...a) => {
    calls.push({ name, a });
    return over[name] ? over[name](...a) : undefined;
  };
  return {
    _calls: calls,
    findUserByEmail: over.findUserByEmail ?? (async () => null),
    // ADR-016 §26 — real lookup, no longer test-only/optional. Default: absent.
    findTenantBootstrapState: over.findTenantBootstrapState ?? (async () => null),
    runProvisionTenantWithOwner: over.runProvisionTenantWithOwner ?? (async (i) => ({ id: "t_1", slug: i.slug, name: i.name, status: "ACTIVE" })),
    runBootstrapOwnerAccess: over.runBootstrapOwnerAccess ?? (async () => ({ roleId: "r", assignmentId: "a" })),
    runPermissionRegistrySync: over.runPermissionRegistrySync ?? (async () => ({ added: 0, reactivated: 0, deactivated: 0, unchanged: 5 })),
    readAllPermissionDefinitions: over.readAllPermissionDefinitions ?? (async () => []),
    readAppliedMigrations: over.readAppliedMigrations ?? (async () => ({ count: 8, latest: "20260908130000_add_invites_foundation" })),
    pingDatabase: over.pingDatabase ?? (async () => true),
    _spy: rec,
  };
}

const CFG = { slug: "acme", name: "Acme", ownerEmail: "owner@example.com" };
const CTX = { actor: { kind: "service", id: "proteus-installer" }, reason: "test", correlationId: "c1" };
const OWNER = { id: "u1", email: CFG.ownerEmail, emailVerified: true };

test("bootstrapFirstTenant: user missing -> failed, no provision call", async () => {
  const db = fakeDb({ findUserByEmail: async () => null });
  const out = await bootstrapFirstTenant(CFG, { db, ctx: CTX });
  assert.equal(out.kind, "failed");
  assert.match(out.reason, /sign up .* verify/i);
});

test("bootstrapFirstTenant: unverified user -> failed", async () => {
  const db = fakeDb({ findUserByEmail: async () => ({ id: "u1", email: CFG.ownerEmail, emailVerified: false }) });
  const out = await bootstrapFirstTenant(CFG, { db, ctx: CTX });
  assert.equal(out.kind, "failed");
  assert.match(out.reason, /not verified/i);
});

// --- case A -----------------------------------------------------------

test("case A — absent slug -> provisioned via control plane (no user insert, no invite)", async () => {
  let provisioned = null;
  const db = fakeDb({
    findUserByEmail: async () => OWNER,
    findTenantBootstrapState: async () => null,
    runProvisionTenantWithOwner: async (i) => {
      provisioned = i;
      return { id: "t1", slug: i.slug, name: i.name, status: "ACTIVE" };
    },
  });
  const out = await bootstrapFirstTenant(CFG, { db, ctx: CTX });
  assert.equal(out.kind, "provisioned");
  assert.deepEqual(provisioned, { slug: "acme", name: "Acme", ownerUserId: "u1" });
  // the fake db exposes no user-create / no invite method at all
  assert.equal(db.createUser, undefined);
  assert.equal(db.createInvite, undefined);
});

// --- case B -------------------------------------------------------------

test("case B — repeated same slug + same verified owner -> clean no-op, no mutation call", async () => {
  let provisionCalled = false;
  let bootstrapCalled = false;
  const db = fakeDb({
    findUserByEmail: async () => OWNER,
    findTenantBootstrapState: async () => ({ tenantId: "t1", validOwnerUserIds: ["u1"] }),
    runProvisionTenantWithOwner: async () => {
      provisionCalled = true;
      throw new Error("must not be called");
    },
    runBootstrapOwnerAccess: async () => {
      bootstrapCalled = true;
      throw new Error("must not be called");
    },
  });
  const out = await bootstrapFirstTenant(CFG, { db, ctx: CTX });
  assert.equal(out.kind, "noop");
  assert.match(out.reason, /already has the requested OWNER access/i);
  assert.equal(provisionCalled, false, "no-op must never provision");
  assert.equal(bootstrapCalled, false, "no-op must never call owner recovery");
});

test("case B repeated: identical invocation twice makes the SAME zero mutation calls both times", async () => {
  const calls = [];
  const db = fakeDb({
    findUserByEmail: async () => OWNER,
    findTenantBootstrapState: async () => ({ tenantId: "t1", validOwnerUserIds: ["u1"] }),
    runProvisionTenantWithOwner: async () => calls.push("provision"),
    runBootstrapOwnerAccess: async () => calls.push("bootstrap"),
  });
  await bootstrapFirstTenant(CFG, { db, ctx: CTX });
  await bootstrapFirstTenant(CFG, { db, ctx: CTX });
  assert.deepEqual(calls, [], "repeated successful invocation never mutates");
});

// --- case C ---------------------------------------------------------------

test("case C — tenant ownerless + confirmed -> owner-bootstrapped via the real lookup's tenantId", async () => {
  let recovered = null;
  const db = fakeDb({
    findUserByEmail: async () => OWNER,
    findTenantBootstrapState: async () => ({ tenantId: "t1", validOwnerUserIds: [] }),
    runBootstrapOwnerAccess: async (i) => {
      recovered = i;
      return { roleId: "r", assignmentId: "a" };
    },
  });
  const out = await bootstrapFirstTenant(CFG, { db, ctx: CTX, confirmOwnerBootstrap: async () => true });
  assert.equal(out.kind, "owner-bootstrapped");
  assert.deepEqual(recovered, { tenantId: "t1", ownerUserId: "u1" });
});

test("case C — ownerless WITHOUT confirmation -> declined, no mutation call at all", async () => {
  let bootstrapCalled = false;
  const db = fakeDb({
    findUserByEmail: async () => OWNER,
    findTenantBootstrapState: async () => ({ tenantId: "t1", validOwnerUserIds: [] }),
    runBootstrapOwnerAccess: async () => {
      bootstrapCalled = true;
    },
  });
  const out = await bootstrapFirstTenant(CFG, { db, ctx: CTX, confirmOwnerBootstrap: async () => false });
  assert.equal(out.kind, "declined");
  assert.equal(bootstrapCalled, false);
});

test("case C — no confirm gate supplied at all (cmdInstall's single up-front consent) -> proceeds without asking", async () => {
  const db = fakeDb({
    findUserByEmail: async () => OWNER,
    findTenantBootstrapState: async () => ({ tenantId: "t1", validOwnerUserIds: [] }),
  });
  const out = await bootstrapFirstTenant(CFG, { db, ctx: CTX }); // no confirmOwnerBootstrap
  assert.equal(out.kind, "owner-bootstrapped");
});

test("case C — the recovery primitive's fail-closed diagnostic becomes a clean `failed` outcome, never an uncaught throw", async () => {
  const db = fakeDb({
    findUserByEmail: async () => OWNER,
    findTenantBootstrapState: async () => ({ tenantId: "t1", validOwnerUserIds: [] }),
    runBootstrapOwnerAccess: async () => {
      throw new Error('user u1 has a REVOKED membership in tenant t1 — owner recovery will not silently reactivate it.');
    },
  });
  const out = await bootstrapFirstTenant(CFG, { db, ctx: CTX, confirmOwnerBootstrap: async () => true });
  assert.equal(out.kind, "failed");
  assert.match(out.reason, /REVOKED membership/);
});

// --- case D -----------------------------------------------------------------

test("case D — valid OWNER belongs to a different user -> explicit conflict, no mutation call", async () => {
  let provisionCalled = false;
  let bootstrapCalled = false;
  const db = fakeDb({
    findUserByEmail: async () => OWNER,
    findTenantBootstrapState: async () => ({ tenantId: "t1", validOwnerUserIds: ["someone-else"] }),
    runProvisionTenantWithOwner: async () => {
      provisionCalled = true;
    },
    runBootstrapOwnerAccess: async () => {
      bootstrapCalled = true;
    },
  });
  const out = await bootstrapFirstTenant(CFG, { db, ctx: CTX });
  assert.equal(out.kind, "conflict");
  assert.match(out.reason, /already has OWNER access for a different user/i);
  assert.equal(provisionCalled, false);
  assert.equal(bootstrapCalled, false);
});

async function fixtureRepo() {
  const dir = await mkdtemp(join(tmpdir(), "inst-repo-"));
  const { mkdir } = await import("node:fs/promises");
  await mkdir(join(dir, "packages/database/prisma/schema"), { recursive: true });
  await mkdir(join(dir, "apps/web"), { recursive: true });
  await writeFile(join(dir, "pnpm-workspace.yaml"), "packages:\n");
  await writeFile(join(dir, "pnpm-lock.yaml"), "lockfileVersion: 9\n");
  await writeFile(join(dir, "package.json"), '{ "name": "proteus-saas-foundation" }\n');
  // Prisma schema FOLDER layout (multi-file — ADR-018).
  await writeFile(join(dir, "packages/database/prisma/schema/datasource.prisma"), "// fixture\n");
  return dir;
}

test("runDoctor: FAIL when env files missing; never mutates (fake runner sees only migrate status)", async () => {
  const dir = await fixtureRepo();
  const runnerCalls = [];
  const runner = async (file, args) => {
    runnerCalls.push(args.join(" "));
    return { code: 0, stdout: "Database schema is up to date!", stderr: "" };
  };
  const rep = await runDoctor({ repoRoot: dir, runner, pnpmVersion: "10.0.0" });
  assert.equal(rep.ok, false); // env:app FAIL
  assert.ok(rep.checks.some((c) => c.name === "env:app" && c.level === "FAIL"));
  // the ONLY subprocess doctor may run is `migrate status`
  assert.deepEqual([...new Set(runnerCalls)], ["--filter @proteus/database exec prisma migrate status"]);
});

test("runDoctor: PASS/WARN with fixture env + fake db, no FAIL", async () => {
  const dir = await fixtureRepo();
  await writeFile(
    join(dir, "apps/web/.env"),
    [
      "BETTER_AUTH_SECRET=0123456789012345678901234567890123456789",
      "BETTER_AUTH_URL=https://app.example.com",
      "DATABASE_URL=postgresql://u:p@127.0.0.1:5432/app",
      "PROTEUS_STORAGE_LOCAL_ROOT=/nonexistent-abs-root-xyz",
    ].join("\n") + "\n",
  );
  await writeFile(join(dir, "packages/database/.env"), "DATABASE_URL=postgresql://u:p@127.0.0.1:5432/app\n");
  const runner = async () => ({ code: 0, stdout: "Database schema is up to date!", stderr: "" });
  const db = fakeDb({ readAllPermissionDefinitions: async () => [
    { id: "proteus.access.role.write", active: true },
    { id: "proteus.access.assignment.write", active: true },
    { id: "proteus.audit.read", active: true },
    { id: "proteus.invite.write", active: true },
    { id: "proteus.invite.read", active: true },
    { id: "proteus.directory.read", active: true },
  ] });
  const rep = await runDoctor({ repoRoot: dir, runner, installerDb: db, pnpmVersion: "10.0.0" });
  assert.ok(rep.checks.some((c) => c.name === "permissions" && c.level === "PASS"));
  assert.ok(rep.checks.some((c) => c.name === "storage" && c.level === "WARN")); // root doesn't exist
  assert.ok(rep.checks.some((c) => c.name === "test-db" && c.level === "WARN")); // TEST_DATABASE_URL not configured above
  assert.equal(rep.ok, true); // no FAIL — optional test infra being unconfigured never degrades an otherwise healthy runtime install
});

// ---------------------------------------------------------------------------
// test-db (ADR-026) — doctor readiness semantics
// ---------------------------------------------------------------------------

function fakeTestDbSafety(over = {}) {
  return {
    databaseIdentitiesOverlap: over.databaseIdentitiesOverlap ?? (() => false),
    readTestDatabaseMarker: over.readTestDatabaseMarker ?? (async () => ({ present: true, label: "proteus-test-database", stampedAt: "2026-01-01T00:00:00.000Z" })),
    readConnectedIdentity: over.readConnectedIdentity ?? (async (url) => ({ server: "loopback", port: 5432, database: url.includes("proteus_test") ? "proteus_test" : "app" })),
  };
}

async function fixtureRepoWithTestDb(testDatabaseUrlLine) {
  const dir = await fixtureRepo();
  await writeFile(
    join(dir, "apps/web/.env"),
    [
      "BETTER_AUTH_SECRET=0123456789012345678901234567890123456789",
      "BETTER_AUTH_URL=https://app.example.com",
      "DATABASE_URL=postgresql://u:p@127.0.0.1:5432/app",
      "PROTEUS_STORAGE_LOCAL_ROOT=/nonexistent-abs-root-xyz",
    ].join("\n") + "\n",
  );
  await writeFile(
    join(dir, "packages/database/.env"),
    `DATABASE_URL=postgresql://u:p@127.0.0.1:5432/app\n${testDatabaseUrlLine ? `TEST_DATABASE_URL=${testDatabaseUrlLine}\n` : ""}`,
  );
  return dir;
}

test("runDoctor test-db: absent TEST_DATABASE_URL -> WARN, never FAILs an otherwise healthy install", async () => {
  const dir = await fixtureRepoWithTestDb(null);
  const runner = async () => ({ code: 0, stdout: "Database schema is up to date!", stderr: "" });
  const rep = await runDoctor({ repoRoot: dir, runner, testDbSafety: fakeTestDbSafety(), pnpmVersion: "10.0.0" });
  const check = rep.checks.find((c) => c.name === "test-db");
  assert.equal(check.level, "WARN");
  assert.match(check.message, /not configured/);
  assert.equal(rep.ok, true);
});

test("runDoctor test-db: configured but overlapping DATABASE_URL -> hard FAIL", async () => {
  const dir = await fixtureRepoWithTestDb("postgresql://u:p@127.0.0.1:5432/app");
  const runner = async () => ({ code: 0, stdout: "Database schema is up to date!", stderr: "" });
  const rep = await runDoctor({
    repoRoot: dir,
    runner,
    testDbSafety: fakeTestDbSafety({ databaseIdentitiesOverlap: () => true }),
    pnpmVersion: "10.0.0",
  });
  const check = rep.checks.find((c) => c.name === "test-db");
  assert.equal(check.level, "FAIL");
  assert.match(check.message, /same database as DATABASE_URL/);
  assert.equal(rep.ok, false);
});

test("runDoctor test-db: configured, no overlap, but marker missing/invalid -> FAIL", async () => {
  const dir = await fixtureRepoWithTestDb("postgresql://u:p@127.0.0.1:5432/proteus_test");
  const runner = async () => ({ code: 0, stdout: "Database schema is up to date!", stderr: "" });
  const rep = await runDoctor({
    repoRoot: dir,
    runner,
    testDbSafety: fakeTestDbSafety({ readTestDatabaseMarker: async () => ({ present: false }) }),
    pnpmVersion: "10.0.0",
  });
  const check = rep.checks.find((c) => c.name === "test-db");
  assert.equal(check.level, "FAIL");
  assert.match(check.message, /not stamped/);
  assert.equal(rep.ok, false);
});

test("runDoctor test-db: configured, marker present, but CONNECTED identity overlaps DATABASE_URL (parsed URLs differ) -> FAIL", async () => {
  const dir = await fixtureRepoWithTestDb("postgresql://u:p@localhost:5432/proteus_test");
  const runner = async () => ({ code: 0, stdout: "Database schema is up to date!", stderr: "" });
  const rep = await runDoctor({
    repoRoot: dir,
    runner,
    testDbSafety: fakeTestDbSafety({ readConnectedIdentity: async () => ({ server: "loopback", port: 5432, database: "app" }) }),
    pnpmVersion: "10.0.0",
  });
  const check = rep.checks.find((c) => c.name === "test-db");
  assert.equal(check.level, "FAIL");
  assert.match(check.message, /connection level/);
  assert.equal(rep.ok, false);
});

test("runDoctor test-db: isolated, marked, no overlap -> PASS", async () => {
  const dir = await fixtureRepoWithTestDb("postgresql://u:p@127.0.0.1:5432/proteus_test");
  const runner = async () => ({ code: 0, stdout: "Database schema is up to date!", stderr: "" });
  const rep = await runDoctor({ repoRoot: dir, runner, testDbSafety: fakeTestDbSafety(), pnpmVersion: "10.0.0" });
  const check = rep.checks.find((c) => c.name === "test-db");
  assert.equal(check.level, "PASS");
  assert.match(check.message, /isolated and marked/);
});

test("cmdDoctor --json: shape, no mutation", async () => {
  const dir = await fixtureRepo();
  const out = [];
  const code = await cmdDoctor(
    { repoRoot: dir, argv: [], env: {}, out: (l) => out.push(l), err: () => {}, runner: async () => ({ code: 0, stdout: "up to date", stderr: "" }), installerDb: async () => fakeDb(), pnpmVersion: async () => "10.0.0" },
    parseCli(["doctor", "--json"]),
  );
  const parsed = JSON.parse(out.join("\n"));
  assert.ok(Array.isArray(parsed.checks));
  assert.equal(typeof parsed.ok, "boolean");
  assert.ok([0, 1].includes(code));
});

test("cmdInstall --dry-run --non-interactive: NO writes, prints DRY RUN banner", async () => {
  const dir = await fixtureRepo();
  const storageParent = await mkdtemp(join(tmpdir(), "inst-store-parent-"));
  const out = [];
  const env = {
    repoRoot: dir,
    argv: [],
    env: {},
    out: (l) => out.push(l),
    err: () => {},
    pg: {
      connect: async () => ({
        query: async (t) =>
          t.includes("pg_tables")
            ? { rows: [] }
            : t.includes("is_superuser")
              ? { rows: [{ v: "off" }] }
              : t.includes("has_schema_privilege")
                ? { rows: [{ v: true }] }
                : { rows: [{}] },
        end: async () => {},
      }),
    },
    runner: async () => ({ code: 0, stdout: "Database schema is up to date!", stderr: "" }),
    installerDb: async () => fakeDb(),
    pnpmVersion: async () => "10.0.0",
  };
  const cli = parseCli([
    "install",
    "--non-interactive",
    "--dry-run",
    "--advanced",
    "--app-url",
    "https://app.example.com",
    "--database-url",
    "postgresql://u:p@127.0.0.1:5432/app?schema=public",
    "--storage-root",
    join(storageParent, "storage"),
  ]);
  const code = await cmdInstall(env, cli);
  const text = out.join("\n");
  assert.match(text, /Dry run — no changes will be made/);
  assert.doesNotMatch(text, /\bp@127/); // credentials never printed raw
  assert.doesNotMatch(text, /postgresql:\/\/u:p@/);
  assert.match(text, /\[dry-run\] SKIPPED/);
  assert.match(text, /permission catalog diff/);
  assert.equal(code, 0);
});

test("commandHelp lists the four commands and warns about env-only secrets", () => {
  const h = commandHelp();
  for (const c of ["create", "install", "doctor", "permissions:sync", "workspace:create"]) assert.ok(h.includes(c), c);
  assert.match(h, /Passwords are never command-line flags/i);
});

test("parseCli: non-interactive install missing required -> assembled errors surface via cmdInstall", async () => {
  const dir = await fixtureRepo();
  const out = [];
  const code = await cmdInstall(
    { repoRoot: dir, argv: [], env: {}, out: (l) => out.push(l), err: () => {}, installerDb: async () => fakeDb(), pnpmVersion: async () => "10.0.0" },
    parseCli(["install", "--non-interactive", "--app-url", "https://x.example"]),
  );
  assert.equal(code, 1);
  assert.match(out.join("\n"), /missing or not valid/i);
});

// ---------------------------------------------------------------------------
// ADR-016 §26 — real production wiring: `realInstallerDb()`, `workspace:create`
// / `tenant:bootstrap`, and the advisory `firstTenantBootstrapped` flag.
// ---------------------------------------------------------------------------

test("realInstallerDb(): the REAL @proteus/database/installer binding exposes findTenantBootstrapState (no longer test-only)", async () => {
  const db = await realInstallerDb();
  assert.equal(typeof db.findTenantBootstrapState, "function");
  assert.equal(typeof db.runBootstrapOwnerAccess, "function");
  assert.equal(typeof db.findUserByEmail, "function");
});

function tenantBootstrapEnv(dir, over = {}) {
  const out = [];
  return {
    out,
    env: {
      repoRoot: dir,
      argv: [],
      env: { DATABASE_URL: "postgresql://acme_app:pw@127.0.0.1:5432/acme?schema=public" },
      out: (l) => out.push(l),
      err: (l) => out.push(l),
      installerDb: async () => fakeDb(over.db ?? {}),
      ...over.env,
    },
  };
}

test("workspace:create / tenant:bootstrap: real wiring supplies the lookup (case A -> provisioned)", async () => {
  const dir = await fixtureRepo();
  const lookupCalls = [];
  const { env, out } = tenantBootstrapEnv(dir, {
    db: {
      findUserByEmail: async () => ({ id: "u1", email: "owner@example.com", emailVerified: true }),
      findTenantBootstrapState: async (slug) => {
        lookupCalls.push(slug);
        return null;
      },
    },
  });
  const code = await cmdTenantBootstrap(env, parseCli(["workspace:create", "--slug", "acme", "--name", "Acme", "--owner-email", "owner@example.com", "--yes"]));
  assert.equal(code, 0, out.join("\n"));
  assert.deepEqual(lookupCalls, ["acme"]);
  assert.match(out.join("\n"), /provisioned/);
});

test("workspace:create: resolves DATABASE_URL from the installed packages/database/.env automatically — the operator never needs to export it (UX defect fix)", async () => {
  const dir = await fixtureRepo();
  // Exactly what a successful `proteus install` leaves behind — no process
  // env var set at all, mirroring the real post-install shell.
  await writeFile(join(dir, "packages/database/.env"), "DATABASE_URL=postgresql://acme_app:pw@127.0.0.1:5432/acme?schema=public\n");
  const out = [];
  const lookupCalls = [];
  const env = {
    repoRoot: dir,
    argv: [],
    env: {}, // no DATABASE_URL in the process environment
    out: (l) => out.push(l),
    err: (l) => out.push(l),
    installerDb: async () =>
      fakeDb({
        findUserByEmail: async () => ({ id: "u1", email: "owner@example.com", emailVerified: true }),
        findTenantBootstrapState: async (slug) => {
          lookupCalls.push(slug);
          return null;
        },
      }),
  };
  const code = await cmdTenantBootstrap(env, parseCli(["workspace:create", "--slug", "acme", "--name", "Acme", "--owner-email", "owner@example.com", "--yes"]));
  assert.equal(code, 0, out.join("\n"));
  assert.deepEqual(lookupCalls, ["acme"]);
  assert.match(out.join("\n"), /provisioned/);
  assert.doesNotMatch(out.join("\n"), /missing required value/i);
});

test("workspace:create: an explicit --database-url flag still wins over the installed config", async () => {
  const dir = await fixtureRepo();
  await writeFile(join(dir, "packages/database/.env"), "DATABASE_URL=postgresql://installed:pw@127.0.0.1:5432/installed?schema=public\n");
  const out = [];
  const env = {
    repoRoot: dir,
    argv: [],
    env: {},
    out: (l) => out.push(l),
    err: (l) => out.push(l),
    installerDb: async () =>
      fakeDb({
        findUserByEmail: async () => ({ id: "u1", email: "owner@example.com", emailVerified: true }),
        findTenantBootstrapState: async () => null,
      }),
  };
  const code = await cmdTenantBootstrap(
    env,
    parseCli(["workspace:create", "--slug", "acme", "--name", "Acme", "--owner-email", "owner@example.com", "--yes", "--database-url", "postgresql://explicit:pw@127.0.0.1:5432/explicit?schema=public"]),
  );
  assert.equal(code, 0, out.join("\n"));
});

test("workspace:create: a process-env DATABASE_URL still wins over the installed config file", async () => {
  const dir = await fixtureRepo();
  await writeFile(join(dir, "packages/database/.env"), "DATABASE_URL=postgresql://installed:pw@127.0.0.1:5432/installed?schema=public\n");
  const out = [];
  const env = {
    repoRoot: dir,
    argv: [],
    env: { DATABASE_URL: "postgresql://fromenv:pw@127.0.0.1:5432/fromenv?schema=public" },
    out: (l) => out.push(l),
    err: (l) => out.push(l),
    installerDb: async () =>
      fakeDb({
        findUserByEmail: async () => ({ id: "u1", email: "owner@example.com", emailVerified: true }),
        findTenantBootstrapState: async () => null,
      }),
  };
  const code = await cmdTenantBootstrap(env, parseCli(["workspace:create", "--slug", "acme", "--name", "Acme", "--owner-email", "owner@example.com", "--yes"]));
  assert.equal(code, 0, out.join("\n"));
});

test("workspace:create: still fails with the original, actionable message when NEITHER an env var NOR an installed packages/database/.env exists", async () => {
  const dir = await fixtureRepo(); // no packages/database/.env written
  const out = [];
  const env = {
    repoRoot: dir,
    argv: [],
    env: {},
    out: (l) => out.push(l),
    err: (l) => out.push(l),
    installerDb: async () => fakeDb(),
  };
  const code = await cmdTenantBootstrap(env, parseCli(["workspace:create", "--slug", "acme", "--name", "Acme", "--owner-email", "owner@example.com", "--yes"]));
  assert.equal(code, 1);
  assert.match(out.join("\n"), /missing required value: an existing database/);
});

test("workspace:create: successful new-tenant provisioning (case A) also sets the advisory provenance flag", async () => {
  const dir = await fixtureRepo();
  await writeProvenance(dir, { environmentName: "production", appUrl: "https://a.example", databaseName: null, databaseHost: "h:5432", storageProvider: "local", storageRoot: "/x", migrationsAppliedThrough: null, firstTenantBootstrapped: false });
  const { env, out } = tenantBootstrapEnv(dir, {
    db: {
      findUserByEmail: async () => ({ id: "u1", email: "owner@example.com", emailVerified: true }),
      findTenantBootstrapState: async () => null,
    },
  });
  const code = await cmdTenantBootstrap(env, parseCli(["workspace:create", "--slug", "acme", "--name", "Acme", "--owner-email", "owner@example.com", "--yes"]));
  assert.equal(code, 0, out.join("\n"));
  assert.equal((await readProvenance(dir)).firstTenantBootstrapped, true);
});

test("workspace:create: repeated identical invocation -> clean no-op, no raw P2002, provenance flag set", async () => {
  const dir = await fixtureRepo();
  await writeProvenance(dir, { environmentName: "production", appUrl: "https://a.example", databaseName: null, databaseHost: "h:5432", storageProvider: "local", storageRoot: "/x", migrationsAppliedThrough: null, firstTenantBootstrapped: false });
  const { env, out } = tenantBootstrapEnv(dir, {
    db: {
      findUserByEmail: async () => ({ id: "u1", email: "owner@example.com", emailVerified: true }),
      findTenantBootstrapState: async () => ({ tenantId: "t1", validOwnerUserIds: ["u1"] }),
      runProvisionTenantWithOwner: async () => {
        throw Object.assign(new Error("Unique constraint failed on the fields: (`slug`)"), { code: "P2002" });
      },
    },
  });
  const code1 = await cmdTenantBootstrap(env, parseCli(["workspace:create", "--slug", "acme", "--name", "Acme", "--owner-email", "owner@example.com", "--yes"]));
  const code2 = await cmdTenantBootstrap(env, parseCli(["workspace:create", "--slug", "acme", "--name", "Acme", "--owner-email", "owner@example.com", "--yes"]));
  assert.equal(code1, 0);
  assert.equal(code2, 0, "a second identical run is still a clean success");
  assert.ok(!out.join("\n").match(/P2002|Unique constraint/), "no raw Prisma error ever surfaced");
  assert.equal((await readProvenance(dir)).firstTenantBootstrapped, true);
});

test("workspace:create: a DIFFERENT-owner conflict exits FAIL, makes no mutation call, and does NOT set the provenance flag", async () => {
  const dir = await fixtureRepo();
  await writeProvenance(dir, { environmentName: "production", appUrl: "https://a.example", databaseName: null, databaseHost: "h:5432", storageProvider: "local", storageRoot: "/x", migrationsAppliedThrough: null, firstTenantBootstrapped: false });
  let mutated = false;
  const { env, out } = tenantBootstrapEnv(dir, {
    db: {
      findUserByEmail: async () => ({ id: "u1", email: "owner@example.com", emailVerified: true }),
      findTenantBootstrapState: async () => ({ tenantId: "t1", validOwnerUserIds: ["someone-else"] }),
      runProvisionTenantWithOwner: async () => { mutated = true; },
      runBootstrapOwnerAccess: async () => { mutated = true; },
    },
  });
  const code = await cmdTenantBootstrap(env, parseCli(["workspace:create", "--slug", "acme", "--name", "Acme", "--owner-email", "owner@example.com", "--yes"]));
  assert.equal(code, 1);
  assert.match(out.join("\n"), /conflict.*different user/i);
  assert.equal(mutated, false);
  assert.equal((await readProvenance(dir)).firstTenantBootstrapped, false, "a rejected conflict never marks the workspace bootstrapped");
});

test("workspace:create: an ownerless tenant with --yes (pre-authorized confirmation) restores OWNER access and sets the provenance flag", async () => {
  const dir = await fixtureRepo();
  await writeProvenance(dir, { environmentName: "production", appUrl: "https://a.example", databaseName: null, databaseHost: "h:5432", storageProvider: "local", storageRoot: "/x", migrationsAppliedThrough: null, firstTenantBootstrapped: false });
  let recovered = null;
  const { env, out } = tenantBootstrapEnv(dir, {
    db: {
      findUserByEmail: async () => ({ id: "u1", email: "owner@example.com", emailVerified: true }),
      findTenantBootstrapState: async () => ({ tenantId: "t1", validOwnerUserIds: [] }),
      runBootstrapOwnerAccess: async (i) => { recovered = i; return { roleId: "r", assignmentId: "a" }; },
    },
  });
  // `--yes` satisfies the confirmation gate without a real prompt (the
  // DECLINED path itself is unit-tested directly against `bootstrapFirstTenant`
  // above, where injecting a `confirmOwnerBootstrap` that resolves `false` is
  // straightforward; here we confirm the CLI wires case C end-to-end).
  const code = await cmdTenantBootstrap(env, parseCli(["workspace:create", "--slug", "acme", "--name", "Acme", "--owner-email", "owner@example.com", "--yes"]));
  assert.equal(code, 0, out.join("\n"));
  assert.deepEqual(recovered, { tenantId: "t1", ownerUserId: "u1" });
  assert.equal((await readProvenance(dir)).firstTenantBootstrapped, true);
});
