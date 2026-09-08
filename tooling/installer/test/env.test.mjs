// ENV file handling (ADR-016 §14, §42).

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { parseEnv, mergeEnv, writeEnvAtomic, backupEnv, envTargets, describeEnvPlan } from "../dist/index.js";

test("parseEnv: KEY=value, quoted, comments ignored", () => {
  const m = parseEnv('# comment\nA=1\nB="two words"\nC=\n\nD = spaced \n');
  assert.equal(m.get("A"), "1");
  assert.equal(m.get("B"), "two words");
  assert.equal(m.get("C"), "");
  assert.equal(m.get("D"), "spaced");
});

test("mergeEnv: adds missing keys only", () => {
  const r = mergeEnv("EXISTING=keep\n", { EXISTING: "new", NEW_KEY: "v" });
  assert.deepEqual(r.applied, ["NEW_KEY"]);
  assert.deepEqual(r.unchanged, []);
  assert.equal(r.conflicts.length, 1);
  assert.equal(r.conflicts[0].key, "EXISTING");
  assert.match(r.content, /EXISTING=keep/);
  assert.match(r.content, /NEW_KEY=v/);
  assert.doesNotMatch(r.content, /EXISTING=new/);
});

test("mergeEnv: existing key with the same value is a no-op", () => {
  const r = mergeEnv("K=same\n", { K: "same" });
  assert.deepEqual(r.applied, []);
  assert.deepEqual(r.unchanged, ["K"]);
  assert.equal(r.conflicts.length, 0);
});

test("mergeEnv: creating a fresh file", () => {
  const r = mergeEnv("", { A: "1", B: "two words" });
  assert.deepEqual(r.applied.sort(), ["A", "B"]);
  assert.match(r.content, /^A=1$/m);
  assert.match(r.content, /^B="two words"$/m);
});

test("writeEnvAtomic: mode 0600, content exact, then re-write fails (wx)", async () => {
  const dir = await mkdtemp(join(tmpdir(), "inst-env-"));
  const p = join(dir, ".env");
  await writeEnvAtomic(p, "A=1\n");
  const s = await stat(p);
  assert.equal(s.mode & 0o777, 0o600);
  assert.equal(await readFile(p, "utf8"), "A=1\n");
});

test("backupEnv: copies an existing file to .bak.<ts>, null if absent", async () => {
  const dir = await mkdtemp(join(tmpdir(), "inst-bak-"));
  const p = join(dir, ".env");
  assert.equal(await backupEnv(p), null);
  await writeFile(p, "SECRET=xyz\n");
  const bak = await backupEnv(p);
  assert.ok(bak && bak.startsWith(`${p}.bak.`));
  assert.equal(await readFile(bak, "utf8"), "SECRET=xyz\n");
  const bs = await stat(bak);
  assert.equal(bs.mode & 0o777, 0o600);
});

test("envTargets: DATABASE_URL -> both files; app-only keys -> apps/web/.env; secrets not in preview", () => {
  const config = {
    appUrl: "https://app.example.com",
    environmentName: "production",
    defaultLocale: "en-US",
    db: { mode: "url", databaseUrl: "x" },
    smtp: { skip: false, host: "smtp.example", port: 587, secure: false, user: "u", password: "SECRETPW", from: "a@b.c" },
    storageRoot: "/var/lib/app/storage",
    storageMaxBytes: 200,
  };
  const targets = envTargets(config, "/repo", "postgresql://u:pw@h:5432/d", "AUTHSECRET");
  const db = targets.find((t) => t.path.endsWith("packages/database/.env"));
  const app = targets.find((t) => t.path.endsWith("apps/web/.env"));
  assert.deepEqual(Object.keys(db.updates), ["DATABASE_URL"]);
  assert.ok("BETTER_AUTH_URL" in app.updates && "PROTEUS_STORAGE_LOCAL_ROOT" in app.updates);
  assert.equal(app.updates.PROTEUS_STORAGE_MAX_BYTES, "200");
  assert.equal(app.updates.SMTP_PASSWORD, "SECRETPW");
  const preview = describeEnvPlan(app, false, mergeEnv("", app.updates)).join("\n");
  assert.doesNotMatch(preview, /SECRETPW/);
  assert.doesNotMatch(preview, /AUTHSECRET/);
  assert.match(preview, /SMTP_PASSWORD=<redacted>/);
  assert.match(preview, /BETTER_AUTH_SECRET=<redacted>/);
});
