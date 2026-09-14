// MIGRATION orchestration (mocked runner) + PERMISSION registry composition
// (ADR-016 §20, §23, §24, §42). No real Prisma runs.

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  classifyMigrateStatus,
  migrateStatus,
  migrateDeploy,
  prismaGenerate,
  composeRegistryEntries,
  diffCatalog,
  loadProjectRegistry,
  PROTEUS_CORE_PERMISSION_IDS,
} from "../dist/index.js";

test("classifyMigrateStatus: each recognized shape", () => {
  assert.equal(classifyMigrateStatus({ code: 0, stdout: "Database schema is up to date!", stderr: "" }), "up-to-date");
  assert.equal(classifyMigrateStatus({ code: 1, stdout: "following migrations have not yet been applied:\n2026..._x", stderr: "" }), "pending");
  assert.equal(classifyMigrateStatus({ code: 1, stdout: "", stderr: "P3009 migrate found failed migration" }), "drift-or-failed");
  assert.equal(classifyMigrateStatus({ code: 1, stdout: "The database schema is not in sync with drift", stderr: "" }), "drift-or-failed");
  assert.equal(classifyMigrateStatus({ code: 1, stdout: "", stderr: 'relation "_prisma_migrations" does not exist' }), "not-initialized");
});

test("migrate*: the injected runner is called with an argv ARRAY, never a shell string", async () => {
  const calls = [];
  const runner = async (file, args, opts) => {
    calls.push({ file, args, opts });
    return { code: 0, stdout: "Database schema is up to date!", stderr: "" };
  };
  await migrateStatus(runner, "/repo", { DATABASE_URL: "postgresql://u:p@h/d" });
  await migrateDeploy(runner, "/repo", {});
  await prismaGenerate(runner, "/repo", {});
  for (const c of calls) {
    assert.equal(c.file, "pnpm");
    assert.ok(Array.isArray(c.args));
    assert.deepEqual(c.args.slice(0, 4), ["--filter", "@proteus/database", "exec", "prisma"]);
    assert.equal(typeof c.opts.cwd, "string");
  }
  assert.deepEqual(calls[0].args, ["--filter", "@proteus/database", "exec", "prisma", "migrate", "status"]);
  assert.deepEqual(calls[1].args, ["--filter", "@proteus/database", "exec", "prisma", "migrate", "deploy"]);
  assert.deepEqual(calls[2].args, ["--filter", "@proteus/database", "exec", "prisma", "generate"]);
});

test("migrateStatus: raw output is redacted", async () => {
  const runner = async () => ({ code: 1, stdout: "using postgresql://u:sekret@h/d", stderr: "" });
  const r = await migrateStatus(runner, "/repo", {});
  assert.doesNotMatch(r.raw, /sekret/);
});

test("composeRegistryEntries: Proteus core ids present, product list merged, no product hardcoding", () => {
  const entries = composeRegistryEntries([]);
  const ids = entries.map((e) => e.id).sort();
  for (const core of [
    "proteus.access.role.write",
    "proteus.access.assignment.write",
    "proteus.audit.read",
    "proteus.invite.write",
    "proteus.invite.read",
    "proteus.directory.read",
  ]) {
    assert.ok(ids.includes(core), core);
  }
  assert.deepEqual([...PROTEUS_CORE_PERMISSION_IDS].sort(), ids.filter((i) => i.startsWith("proteus.")).sort());
  // no product namespace baked in
  assert.ok(!ids.some((i) => i.startsWith("pilotapp.")));

  const withProduct = composeRegistryEntries([[{ id: "example.thing.read", namespace: "example", description: "x" }]]);
  assert.ok(withProduct.some((e) => e.id === "example.thing.read"));
});

test("composeRegistryEntries: duplicate / namespace mismatch rejected (via buildPermissionRegistry)", () => {
  assert.throws(() => composeRegistryEntries([[{ id: "example.a.read", namespace: "wrong", description: "x" }]]));
  assert.throws(() =>
    composeRegistryEntries([
      [{ id: "example.a.read", namespace: "example", description: "x" }],
      [{ id: "example.a.read", namespace: "example", description: "y" }],
    ]),
  );
});

test("loadProjectRegistry: valid module, reserved namespace rejected, malformed rejected", async () => {
  const dir = await mkdtemp(join(tmpdir(), "inst-reg-"));
  const ok = join(dir, "ok.mjs");
  await writeFile(ok, 'export const productPermissions = [{ id: "shop.order.read", namespace: "shop", description: "d" }];\n');
  const list = await loadProjectRegistry(ok);
  assert.equal(list.length, 1);
  assert.equal(list[0].id, "shop.order.read");

  const bad = join(dir, "bad.mjs");
  await writeFile(bad, 'export const productPermissions = [{ id: "proteus.x.read", namespace: "proteus", description: "d" }];\n');
  await assert.rejects(() => loadProjectRegistry(bad), /reserved "proteus" namespace/);

  const mal = join(dir, "mal.mjs");
  await writeFile(mal, 'export const productPermissions = [{ id: "shop.order.read" }];\n');
  await assert.rejects(() => loadProjectRegistry(mal), /malformed/);

  assert.deepEqual(await loadProjectRegistry(undefined), []);
});

test("diffCatalog: add / reactivate / deactivate / unchanged (read-only)", () => {
  const desired = [{ id: "a" }, { id: "b" }, { id: "c" }];
  const existing = [
    { id: "b", active: true },
    { id: "c", active: false },
    { id: "old", active: true },
    { id: "gone", active: false },
  ];
  const d = diffCatalog(desired, existing);
  assert.deepEqual(d.add, ["a"]);
  assert.deepEqual(d.reactivate, ["c"]);
  assert.deepEqual(d.deactivate, ["old"]);
  assert.deepEqual(d.unchanged, ["b"]);
});
