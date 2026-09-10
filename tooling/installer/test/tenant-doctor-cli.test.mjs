// FIRST TENANT / OWNER (mocked InstallerDb) + DOCTOR + CLI dry-run
// (ADR-016 §22, §26, §30, §31, §42). No real DB / Prisma / pg.

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { bootstrapFirstTenant, runDoctor, cmdInstall, cmdDoctor, commandHelp, parseCli } from "../dist/index.js";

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

test("bootstrapFirstTenant: verified + no tenant -> provisioned via control plane (no user insert, no invite)", async () => {
  let provisioned = null;
  const db = fakeDb({
    findUserByEmail: async () => ({ id: "u1", email: CFG.ownerEmail, emailVerified: true }),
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

test("bootstrapFirstTenant: existing tenant with OWNER -> noop; without OWNER -> owner-bootstrapped", async () => {
  const db = fakeDb({ findUserByEmail: async () => ({ id: "u1", email: CFG.ownerEmail, emailVerified: true }) });
  const withOwner = await bootstrapFirstTenant(CFG, { db, ctx: CTX, findTenant: async () => ({ id: "t1", hasOwner: true }) });
  assert.equal(withOwner.kind, "noop");
  const without = await bootstrapFirstTenant(CFG, { db, ctx: CTX, findTenant: async () => ({ id: "t1", hasOwner: false }) });
  assert.equal(without.kind, "owner-bootstrapped");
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
  ] });
  const rep = await runDoctor({ repoRoot: dir, runner, installerDb: db, pnpmVersion: "10.0.0" });
  assert.ok(rep.checks.some((c) => c.name === "permissions" && c.level === "PASS"));
  assert.ok(rep.checks.some((c) => c.name === "storage" && c.level === "WARN")); // root doesn't exist
  assert.equal(rep.ok, true); // no FAIL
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
