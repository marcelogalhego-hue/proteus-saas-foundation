// Final-adjustment focused tests (ADR-016 revision): friendly split-field
// existing-DB input; root/runtime-user storage warning; prisma generate
// fail-closed; README discoverability. All mocked — no real DB/Prisma.

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  assembleConfig,
  parseCli,
  resolveSslMode,
  collectInteractive,
  runningAsRoot,
  ROOT_STORAGE_WARNING,
  runDoctor,
  cmdInstall,
} from "../dist/index.js";

const REPO = "/repo/proteus";

// ---------------------------------------------------------------------------
// 1. Existing-DB friendly interactive input
// ---------------------------------------------------------------------------

test("resolveSslMode: auto -> disable (local) / require (remote); explicit passthrough; invalid throws", () => {
  // Local -> disable, NOT "prefer": node-postgres has no opportunistic-TLS
  // fallback — pg-connection-string maps "prefer" to the same truthy `ssl`
  // config as "require", so a local PostgreSQL with no TLS configured (the
  // common case) fails hard with "The server does not support SSL
  // connections" (Clean-room V1 finding). See config.ts's resolveSslMode doc.
  assert.equal(resolveSslMode("auto", "localhost"), "disable");
  assert.equal(resolveSslMode(undefined, "127.0.0.1"), "disable");
  assert.equal(resolveSslMode("", "/var/run/postgresql"), "disable");
  assert.equal(resolveSslMode("auto", "db.internal.example"), "require");
  assert.equal(resolveSslMode("disable", "anything"), "disable");
  assert.equal(resolveSslMode("verify-full", "db.example"), "verify-full");
  // explicit "prefer" still passes through unchanged for an operator who asks for it
  assert.equal(resolveSslMode("prefer", "localhost"), "prefer");
  assert.throws(() => resolveSslMode("nonsense", "h"));
});

test("assembleConfig: split fields build DATABASE_URL internally; host defaults localhost, port 5432, ssl auto", () => {
  const r = assembleConfig(
    { appUrl: "https://app.example.com", storageRoot: "/var/lib/app/storage", dbName: "acme", dbUser: "acme_app", dbPassword: "p@ss w/d" },
    {},
    REPO,
  );
  assert.equal(r.errors.length, 0, r.errors.join("; "));
  assert.equal(r.config.db.mode, "url");
  // localhost default -> sslmode=disable (no opportunistic TLS in `pg` — see
  // resolveSslMode), credentials URL-encoded, schema=public
  assert.equal(
    r.config.db.databaseUrl,
    "postgresql://acme_app:p%40ss%20w%2Fd@localhost:5432/acme?schema=public&sslmode=disable",
  );
});

test("assembleConfig: split fields honor an explicit host/port and remote -> sslmode=require", () => {
  const r = assembleConfig(
    { appUrl: "https://app.example.com", storageRoot: "/var/lib/app/storage", dbHost: "db.internal", dbPort: "6432", dbName: "acme", dbUser: "acme_app", dbPassword: "x" },
    {},
    REPO,
  );
  assert.equal(r.errors.length, 0, r.errors.join("; "));
  assert.match(r.config.db.databaseUrl, /@db\.internal:6432\/acme\?schema=public&sslmode=require/);
});

test("assembleConfig: split-field password comes from PROTEUS_DB_PASSWORD / PGPASSWORD (not a flag)", () => {
  const a = assembleConfig(
    { appUrl: "https://app.example.com", storageRoot: "/var/x", dbName: "acme", dbUser: "u" },
    { PROTEUS_DB_PASSWORD: "envpw1" },
    REPO,
  );
  assert.match(a.config.db.databaseUrl, /u:envpw1@/);
  const b = assembleConfig(
    { appUrl: "https://app.example.com", storageRoot: "/var/x", dbName: "acme", dbUser: "u" },
    { PGPASSWORD: "envpw2" },
    REPO,
  );
  assert.match(b.config.db.databaseUrl, /u:envpw2@/);
  // no --db-password flag exists
  const p = parseCli(["install", "--db-password", "leak"]);
  assert.ok(p.unknown.length > 0);
});

test("assembleConfig: a full DATABASE_URL still works unchanged (non-interactive / CI)", () => {
  const r = assembleConfig(
    { appUrl: "https://app.example.com", storageRoot: "/var/x", databaseUrl: "postgresql://u:p@h:5432/d?schema=public" },
    {},
    REPO,
  );
  assert.equal(r.errors.length, 0);
  assert.equal(r.config.db.databaseUrl, "postgresql://u:p@h:5432/d?schema=public");
});

test("collectInteractive: existing-DB path — semantic fields, [defaults] accepted with Enter, hidden password", async () => {
  const answers = [
    "https://app.example.com", // appUrl
    "Acme", // Display name
    "2", // DB mode -> use a database you already created
    "", // PostgreSQL host [localhost]
    "", // PostgreSQL port [5432]
    "acme", // Database name
    "acme_app", // Database login
    "/var/lib/acme/storage", // storage folder
  ];
  const secrets = [];
  let i = 0;
  const io = {
    question: async () => answers[i++] ?? "",
    secret: async (p) => {
      secrets.push(p);
      return "s3cr3t";
    },
    confirm: async () => false, // email? no ; first workspace? no
    close: () => {},
  };
  const raw = await collectInteractive(io, {}, { advanced: false });
  assert.equal(raw.appName, "Acme");
  assert.equal(raw.dbHost, "localhost"); // blank -> default applied at the prompt
  assert.equal(raw.dbPort, "5432");
  assert.equal(raw.dbName, "acme");
  assert.equal(raw.dbUser, "acme_app");
  assert.equal(raw.dbPassword, "s3cr3t");
  assert.ok(secrets.some((s) => /password/i.test(s)));
  assert.equal(raw.createDatabase, undefined);
  assert.equal(raw.sslmode, undefined); // SSL not asked outside --advanced

  const assembled = assembleConfig(raw, {}, REPO);
  assert.equal(assembled.errors.length, 0, assembled.errors.join("; "));
  assert.match(
    assembled.config.db.databaseUrl,
    /^postgresql:\/\/acme_app:s3cr3t@localhost:5432\/acme\?schema=public&sslmode=disable$/,
  );
});

test("collectInteractive: create-database path — semantic admin fields, NEVER asks for a URL", async () => {
  const answers = [
    "https://app.example.com", // appUrl
    "Acme", // Display name
    "", // DB mode -> default (1) create
    "", // host [localhost]
    "", // port [5432]
    "acme_installer", // Installer/admin login
    "acme", // Application database name
    "acme_app", // Application database login
    "/srv/acme-storage", // storage folder
  ];
  const secrets = [];
  const printed = [];
  let i = 0;
  const io = {
    question: async () => answers[i++] ?? "",
    secret: async (p) => {
      secrets.push(p);
      return "adminpw";
    },
    confirm: async () => false,
    print: (l) => printed.push(l),
    close: () => {},
  };
  const raw = await collectInteractive(io, {}, { advanced: false });
  assert.equal(raw.createDatabase, true);
  assert.equal(raw.adminUser, "acme_installer");
  assert.equal(raw.adminPassword, "adminpw");
  assert.equal(raw.dbName, "acme");
  assert.equal(raw.dbRole, "acme_app");
  assert.equal(raw.adminDatabaseUrl, undefined, "no URL is ever requested");
  assert.equal(raw.databaseUrl, undefined);
  assert.ok(secrets.some((s) => /admin password/i.test(s)));
  // Local Postgres Admin UX: the create-role instruction is shown BEFORE the
  // admin login/password prompt, not just after a failed connection.
  assert.ok(printed.some((l) => l.includes("sudo -u postgres psql -c")));
  assert.ok(printed.some((l) => l.includes("CREATE ROLE proteus_installer")));

  const assembled = assembleConfig(raw, {}, REPO);
  assert.equal(assembled.errors.length, 0, assembled.errors.join("; "));
  assert.equal(assembled.config.db.mode, "create");
  // admin URL built internally from the semantic parts
  assert.match(assembled.config.db.adminDatabaseUrl, /^postgresql:\/\/acme_installer:adminpw@localhost:5432\/postgres\?/);
});

test("collectInteractive: create-database path — the suggested role name in the create-role instruction follows the derived <slug>_installer default", async () => {
  const answers = [
    "https://app.example.com",
    "Acme",
    "",
    "",
    "",
    "acme_installer",
    "acme",
    "acme_app",
    "/srv/acme-storage",
  ];
  const printed = [];
  let i = 0;
  const io = {
    question: async () => answers[i++] ?? "",
    secret: async () => "adminpw",
    confirm: async () => false,
    print: (l) => printed.push(l),
    close: () => {},
  };
  const derived = { environmentName: "production", defaultLocale: "en-US", dbHost: "localhost", dbPort: "5432", bootstrapDatabaseRole: "acme_installer" };
  await collectInteractive(io, {}, { advanced: false, derived });
  assert.ok(printed.some((l) => l.includes("CREATE ROLE acme_installer")));
});

test("collectInteractive: create-database path — a REMOTE host prints no local admin-role instruction", async () => {
  const answers = [
    "https://app.example.com",
    "Acme",
    "",
    "db.internal.example", // host — not local
    "",
    "acme_installer",
    "acme",
    "acme_app",
    "/srv/acme-storage",
  ];
  const printed = [];
  let i = 0;
  const io = {
    question: async () => answers[i++] ?? "",
    secret: async () => "adminpw",
    confirm: async () => false,
    print: (l) => printed.push(l),
    close: () => {},
  };
  await collectInteractive(io, {}, { advanced: false });
  assert.ok(!printed.some((l) => l.includes("sudo -u postgres")));
});

test("collectInteractive: create-database path — an already-supplied admin login skips the instruction", async () => {
  const answers = [
    "https://app.example.com",
    "Acme",
    "",
    "",
    "",
    // adminUser already set below via base RawInput -> not asked, not re-instructed
    "acme",
    "acme_app",
    "/srv/acme-storage",
  ];
  const printed = [];
  let i = 0;
  const io = {
    question: async () => answers[i++] ?? "",
    secret: async () => "adminpw",
    confirm: async () => false,
    print: (l) => printed.push(l),
    close: () => {},
  };
  await collectInteractive(io, { adminUser: "acme_installer" }, { advanced: false });
  assert.ok(!printed.some((l) => l.includes("sudo -u postgres")));
});

test("collectInteractive: --advanced exposes SSL + environment + admin-database prompts", async () => {
  const answers = [
    "https://app.example.com",
    "Acme",
    "en-US", // language (advanced)
    "staging", // environment (advanced)
    "2", // use existing
    "db.internal", // host
    "5432", // port
    "acme",
    "acme_app",
    "require", // SSL mode (advanced)
    "/srv/x",
  ];
  let i = 0;
  const io = {
    question: async () => answers[i++] ?? "",
    secret: async () => "pw",
    confirm: async () => false,
    close: () => {},
  };
  const raw = await collectInteractive(io, {}, { advanced: true });
  assert.equal(raw.environmentName, "staging");
  assert.equal(raw.sslmode, "require");
});

// ---------------------------------------------------------------------------
// 2. Root / runtime-user storage ownership
// ---------------------------------------------------------------------------

test("runningAsRoot: injected getuid seam", () => {
  assert.equal(runningAsRoot(() => 0), true);
  assert.equal(runningAsRoot(() => 1000), false);
  assert.equal(runningAsRoot(undefined), typeof process.getuid === "function" && process.getuid() === 0);
});

test("no chown / privileged ownership mutation anywhere in the built installer", async () => {
  const src = new URL("../dist/", import.meta.url);
  const { readdir } = await import("node:fs/promises");
  async function* walk(dir) {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const p = new URL(`${e.name}${e.isDirectory() ? "/" : ""}`, dir);
      if (e.isDirectory()) yield* walk(p);
      else if (e.name.endsWith(".js")) yield p;
    }
  }
  for await (const f of walk(src)) {
    const t = await readFile(f, "utf8");
    assert.doesNotMatch(t, /chownSync?\s*\(|\.chown\s*\(/, `${f} must not call chown`);
    assert.doesNotMatch(t, /process\.set[ug]id|process\.seteuid|\bexeca?\b.*chown/, `${f} must not change identity or shell out to chown`);
  }
});

async function fixtureRepo() {
  const dir = await mkdtemp(join(tmpdir(), "adj-repo-"));
  await mkdir(join(dir, "packages/database/prisma/schema"), { recursive: true });
  await mkdir(join(dir, "apps/web"), { recursive: true });
  await writeFile(join(dir, "pnpm-workspace.yaml"), "packages:\n");
  await writeFile(join(dir, "pnpm-lock.yaml"), "lockfileVersion: 9\n");
  await writeFile(join(dir, "package.json"), '{ "name": "proteus-saas-foundation" }\n');
  // Prisma schema FOLDER layout (multi-file — ADR-018).
  await writeFile(join(dir, "packages/database/prisma/schema/datasource.prisma"), "// fixture\n");
  return dir;
}

test("runDoctor: an otherwise-PASS storage root is downgraded to WARN when running as root", async () => {
  const dir = await fixtureRepo();
  const storage = await mkdtemp(join(tmpdir(), "adj-storage-"));
  await writeFile(
    join(dir, "apps/web/.env"),
    [
      "BETTER_AUTH_SECRET=0123456789012345678901234567890123456789",
      "BETTER_AUTH_URL=https://app.example.com",
      "DATABASE_URL=postgresql://u:p@127.0.0.1:5432/app",
      `PROTEUS_STORAGE_LOCAL_ROOT=${storage}`,
    ].join("\n") + "\n",
  );
  await writeFile(join(dir, "packages/database/.env"), "DATABASE_URL=postgresql://u:p@127.0.0.1:5432/app\n");
  const runner = async () => ({ code: 0, stdout: "Database schema is up to date!", stderr: "" });

  const asUser = await runDoctor({ repoRoot: dir, runner, pnpmVersion: "10.0.0", getuid: () => 1000 });
  assert.equal(asUser.checks.find((c) => c.name === "storage").level, "PASS");

  const asRoot = await runDoctor({ repoRoot: dir, runner, pnpmVersion: "10.0.0", getuid: () => 0 });
  const s = asRoot.checks.find((c) => c.name === "storage");
  assert.equal(s.level, "WARN");
  assert.match(s.message, /does NOT prove/i);
});

test("cmdInstall: emits the root storage-ownership WARN when run as root", async () => {
  const dir = await fixtureRepo();
  const storageParent = await mkdtemp(join(tmpdir(), "adj-sp-"));
  const out = [];
  const env = {
    repoRoot: dir,
    argv: [],
    env: {},
    out: (l) => out.push(l),
    err: () => {},
    getuid: () => 0,
    pg: {
      connect: async () => ({
        query: async (t) =>
          t.includes("pg_tables") ? { rows: [] } : t.includes("is_superuser") ? { rows: [{ v: "off" }] } : t.includes("has_schema_privilege") ? { rows: [{ v: true }] } : { rows: [{}] },
        end: async () => {},
      }),
    },
    runner: async () => ({ code: 0, stdout: "Database schema is up to date!", stderr: "" }),
    installerDb: async () => ({
      findUserByEmail: async () => null,
      runPermissionRegistrySync: async () => ({ added: 0, reactivated: 0, deactivated: 0, unchanged: 5 }),
      runProvisionTenantWithOwner: async () => ({ id: "t", slug: "s", name: "n", status: "ACTIVE" }),
      runBootstrapOwnerAccess: async () => ({ roleId: "r", assignmentId: "a" }),
      readAllPermissionDefinitions: async () => [],
      readAppliedMigrations: async () => ({ count: 8, latest: "x" }),
      pingDatabase: async () => true,
    }),
    pnpmVersion: async () => "10.0.0",
  };
  const cli = parseCli([
    "install",
    "--non-interactive",
    "--yes",
    "--app-url",
    "https://app.example.com",
    "--database-url",
    "postgresql://u:p@127.0.0.1:5432/app?schema=public",
    "--storage-root",
    join(storageParent, "storage"),
    "--skip-generate",
  ]);
  await cmdInstall(env, cli);
  assert.ok(out.join("\n").includes(ROOT_STORAGE_WARNING.slice(0, 40)));
});

// ---------------------------------------------------------------------------
// 3. prisma generate — FAIL-CLOSED
// ---------------------------------------------------------------------------

function installEnv(dir, { generateCode, extra } = {}) {
  const out = [];
  const env = {
    repoRoot: dir,
    argv: [],
    env: {},
    out: (l) => out.push(l),
    err: () => {},
    getuid: () => 1000,
    pg: {
      connect: async () => ({
        query: async (t) =>
          t.includes("pg_tables") ? { rows: [] } : t.includes("is_superuser") ? { rows: [{ v: "off" }] } : t.includes("has_schema_privilege") ? { rows: [{ v: true }] } : { rows: [{}] },
        end: async () => {},
      }),
    },
    runner: async (file, args) => {
      if (args.includes("generate")) {
        return generateCode === 0
          ? { code: 0, stdout: "Generated Prisma Client", stderr: "" }
          : { code: 1, stdout: "", stderr: "Error: connect ECONNREFUSED using postgresql://u:sekret@h/d" };
      }
      return { code: 0, stdout: "Database schema is up to date!", stderr: "" };
    },
    installerDb: async () => ({
      findUserByEmail: async () => null,
      runPermissionRegistrySync: async () => ({ added: 0, reactivated: 0, deactivated: 0, unchanged: 5 }),
      runProvisionTenantWithOwner: async () => ({ id: "t", slug: "s", name: "n", status: "ACTIVE" }),
      runBootstrapOwnerAccess: async () => ({ roleId: "r", assignmentId: "a" }),
      readAllPermissionDefinitions: async () => [],
      readAppliedMigrations: async () => ({ count: 8, latest: "x" }),
      pingDatabase: async () => true,
    }),
    pnpmVersion: async () => "10.0.0",
    ...extra,
  };
  return { env, out };
}

test("cmdInstall: prisma generate FAILURE stops the install (fail-closed), redacted, no rollback", async () => {
  const dir = await fixtureRepo();
  const sp = await mkdtemp(join(tmpdir(), "adj-gen-"));
  const { env, out } = installEnv(dir, { generateCode: 1 });
  const code = await cmdInstall(
    env,
    parseCli([
      "install",
      "--non-interactive",
      "--yes",
      "--app-url",
      "https://app.example.com",
      "--database-url",
      "postgresql://u:p@127.0.0.1:5432/app?schema=public",
      "--storage-root",
      join(sp, "storage"),
    ]),
  );
  const text = out.join("\n");
  assert.equal(code, 1);
  assert.match(text, /Could not finish/);
  assert.match(text, /data layer could not be prepared/);
  assert.match(text, /Re-run .pnpm proteus install. to continue/);
  assert.doesNotMatch(text, /sekret/); // redacted
});

test("cmdInstall: --skip-generate skips generate without failing", async () => {
  const dir = await fixtureRepo();
  const sp = await mkdtemp(join(tmpdir(), "adj-skip-"));
  const { env, out } = installEnv(dir, { generateCode: 1 }); // would fail if run
  const code = await cmdInstall(
    env,
    parseCli([
      "install",
      "--non-interactive",
      "--yes",
      "--skip-generate",
      "--app-url",
      "https://app.example.com",
      "--database-url",
      "postgresql://u:p@127.0.0.1:5432/app?schema=public",
      "--storage-root",
      join(sp, "storage"),
    ]),
  );
  const text = out.join("\n");
  assert.match(text, /data layer step skipped/);
  assert.doesNotMatch(text, /Could not finish/);
  assert.equal(code, 0);
});

// ---------------------------------------------------------------------------
// 4. README discoverability
// ---------------------------------------------------------------------------

test("README.md points a new user to the installation guide", async () => {
  const readme = await readFile(new URL("../../../README.md", import.meta.url), "utf8");
  assert.match(readme, /docs\/INSTALL(ATION)?\.md/);
});
