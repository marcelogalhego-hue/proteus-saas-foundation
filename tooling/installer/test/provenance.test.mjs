import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  readSourceProvenanceFile,
  resolveSourceProvenance,
  writeProvenance,
  markFirstTenantBootstrapped,
  provenancePath,
  INSTANCE_SCHEMA_VERSION,
} from "../dist/provenance.js";
import { INSTALLER_VERSION, INSTALLER_BUILD_COMMIT, INSTALLER_BUILD_RELEASE } from "../dist/version.js";

const CLI = fileURLToPath(new URL("../dist/cli.js", import.meta.url));

const RUNTIME = {
  environmentName: "production",
  appUrl: "https://app.example.com",
  databaseName: null,
  databaseHost: "db.internal:5432",
  storageProvider: "local",
  storageRoot: "/var/lib/app/storage",
  migrationsAppliedThrough: "20260101000000_init",
  firstTenantBootstrapped: false,
};

function tmp(t, name = "prov-") {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), name));
  t.after(() => fs.rmSync(d, { recursive: true, force: true }));
  return d;
}

function writePkg(dir, name) {
  fs.writeFileSync(path.join(dir, "package.json"), `${JSON.stringify({ name, private: true }, null, 2)}\n`);
}

function writeSourceFile(dir, obj) {
  fs.writeFileSync(path.join(dir, "proteus.source.json"), `${JSON.stringify(obj, null, 2)}\n`);
}

function readInstance(dir) {
  return JSON.parse(fs.readFileSync(provenancePath(dir), "utf8"));
}

function gitInit(dir) {
  const g = (args) =>
    execFileSync("git", args, {
      cwd: dir,
      stdio: ["ignore", "pipe", "ignore"],
      env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" },
    })
      .toString()
      .trim();
  g(["init", "-q", "-b", "main"]);
  g(["config", "user.email", "t@example.test"]);
  g(["config", "user.name", "Test"]);
  g(["add", "-A"]);
  g(["commit", "-q", "-m", "init"]);
  return g;
}

// ---------------------------------------------------------------------------
// A. derived project — source values preserved, installer build NOT substituted
// ---------------------------------------------------------------------------

test("A: derived project with proteus.source.json — source preserved, no 3951a53 substitution", async (t) => {
  const dir = tmp(t);
  writePkg(dir, "my-product");
  const commit = "abc1234def5678abc1234def5678abc1234def56";
  writeSourceFile(dir, {
    kind: "proteus-source-provenance",
    schemaVersion: 1,
    proteusCommit: commit,
    proteusRelease: null,
    proteusRef: "abc1234",
    templateManifestVersion: "1",
    projectSlug: "my-product",
  });

  const res = await writeProvenance(dir, RUNTIME);
  assert.equal(res.source.origin, "source-file");
  assert.equal(res.source.warning, null);

  const inst = readInstance(dir);
  assert.equal(inst.schemaVersion, INSTANCE_SCHEMA_VERSION);
  assert.equal(inst.source.proteusCommit, commit);
  assert.equal(inst.source.proteusRelease, null);
  assert.equal(inst.source.proteusRef, "abc1234");
  assert.equal(inst.source.templateManifestVersion, "1");
  assert.equal(inst.source.origin, "source-file");

  // installer identity is recorded INDEPENDENTLY and never as source provenance
  assert.equal(inst.installerVersion, INSTALLER_VERSION);
  assert.equal(inst.installerBuild.commit, INSTALLER_BUILD_COMMIT);
  assert.equal(inst.installerBuild.release, INSTALLER_BUILD_RELEASE);
  assert.notEqual(inst.source.proteusCommit, INSTALLER_BUILD_COMMIT);
  assert.notEqual(inst.source.proteusRelease, INSTALLER_BUILD_RELEASE);
});

// ---------------------------------------------------------------------------
// B. exact release source — preserved verbatim
// ---------------------------------------------------------------------------

test("B: exact release in proteus.source.json is preserved", async (t) => {
  const dir = tmp(t);
  writePkg(dir, "my-product");
  writeSourceFile(dir, {
    kind: "proteus-source-provenance",
    proteusCommit: "0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f0f",
    proteusRelease: "proteus-v9.9.9",
    proteusRef: "proteus-v9.9.9",
    templateManifestVersion: "1",
  });
  await writeProvenance(dir, RUNTIME);
  const inst = readInstance(dir);
  assert.equal(inst.source.proteusRelease, "proteus-v9.9.9");
  assert.equal(inst.source.origin, "source-file");
});

// ---------------------------------------------------------------------------
// C. no source file + live Git (raw Proteus source tree)
// ---------------------------------------------------------------------------

test("C: no source file, raw Proteus source + live Git — HEAD used, tag only when exact", async (t) => {
  const dir = tmp(t);
  writePkg(dir, "proteus-saas-foundation");
  fs.writeFileSync(path.join(dir, "pnpm-workspace.yaml"), "packages: []\n");
  const g = gitInit(dir);
  const head = g(["rev-parse", "HEAD"]);

  let res = await resolveSourceProvenance(dir);
  assert.equal(res.origin, "git");
  assert.equal(res.proteusCommit, head);
  assert.equal(res.proteusRelease, null);

  g(["tag", "proteus-v1.2.3"]);
  res = await resolveSourceProvenance(dir);
  assert.equal(res.proteusRelease, "proteus-v1.2.3");

  await writeProvenance(dir, RUNTIME);
  const inst = readInstance(dir);
  assert.equal(inst.source.origin, "git");
  assert.equal(inst.source.proteusCommit, head);
  assert.notEqual(inst.source.proteusCommit, INSTALLER_BUILD_COMMIT);
});

// ---------------------------------------------------------------------------
// D. no source file + no Git — unknown, never the installer build commit
// ---------------------------------------------------------------------------

test("D: no source file, no Git — source provenance is unknown/null", async (t) => {
  const dir = tmp(t);
  writePkg(dir, "my-product");
  const res = await resolveSourceProvenance(dir);
  assert.equal(res.origin, "unknown");
  assert.equal(res.proteusCommit, null);
  assert.equal(res.proteusRelease, null);
  assert.match(res.warning ?? "", /not a raw Proteus source tree/);

  await writeProvenance(dir, RUNTIME);
  const inst = readInstance(dir);
  assert.equal(inst.source.origin, "unknown");
  assert.equal(inst.source.proteusCommit, null);
  assert.notEqual(inst.source.proteusCommit, INSTALLER_BUILD_COMMIT);
});

test("D2: raw-source name but Git unavailable — still unknown, not invented", async (t) => {
  const dir = tmp(t);
  writePkg(dir, "proteus-saas-foundation"); // no .git
  const res = await resolveSourceProvenance(dir);
  assert.equal(res.origin, "unknown");
  assert.equal(res.proteusCommit, null);
});

// ---------------------------------------------------------------------------
// E. malformed source file — no invented provenance, no secret exposure
// ---------------------------------------------------------------------------

test("E: malformed proteus.source.json — unknown provenance + warning, never invented", async (t) => {
  const dir = tmp(t);
  writePkg(dir, "my-product");
  fs.writeFileSync(path.join(dir, "proteus.source.json"), "{ this is not json");

  const r = await readSourceProvenanceFile(dir);
  assert.equal(r.present, true);
  assert.equal(r.malformed, true);
  assert.equal(r.value, null);

  const res = await resolveSourceProvenance(dir);
  assert.equal(res.origin, "unknown");
  assert.equal(res.proteusCommit, null);
  assert.match(res.warning ?? "", /malformed/);

  await writeProvenance(dir, RUNTIME);
  const inst = readInstance(dir);
  assert.equal(inst.source.origin, "unknown");
  assert.equal(inst.source.proteusCommit, null);
  assert.notEqual(inst.source.proteusCommit, INSTALLER_BUILD_COMMIT);
});

test("E2: a source file carrying secret-shaped content is rejected as malformed", async (t) => {
  const dir = tmp(t);
  writePkg(dir, "my-product");
  writeSourceFile(dir, {
    kind: "proteus-source-provenance",
    proteusCommit: "abc1234def5678abc1234def5678abc1234def56",
    DATABASE_URL: "postgresql://user:hunter2@db.internal:5432/app",
  });
  const r = await readSourceProvenanceFile(dir);
  assert.equal(r.malformed, true);
  assert.equal(r.value, null);
});

test("E3: a bogus proteusCommit shape is rejected", async (t) => {
  const dir = tmp(t);
  writePkg(dir, "my-product");
  writeSourceFile(dir, { kind: "proteus-source-provenance", proteusCommit: "not-a-sha; DROP TABLE" });
  const r = await readSourceProvenanceFile(dir);
  assert.equal(r.malformed, true);
});

// ---------------------------------------------------------------------------
// F. proteus --version answers the TOOL version
// ---------------------------------------------------------------------------

test("F: `proteus --version` reports the installer/tool version", () => {
  const out = execFileSync("node", [CLI, "--version"], { encoding: "utf8" }).trim();
  assert.equal(out, INSTALLER_VERSION);
  assert.equal(out, "0.1.0");
});

// ---------------------------------------------------------------------------
// G. neither source nor instance provenance contains a secret
// ---------------------------------------------------------------------------

test("G: .proteus/instance.json contains no secret-shaped content", async (t) => {
  const dir = tmp(t);
  writePkg(dir, "my-product");
  writeSourceFile(dir, {
    kind: "proteus-source-provenance",
    proteusCommit: "abc1234def5678abc1234def5678abc1234def56",
    proteusRelease: null,
    templateManifestVersion: "1",
  });
  await writeProvenance(dir, {
    ...RUNTIME,
    databaseName: "app_db",
    databaseHost: "db.internal:5432", // host:port only — never a credential URL
  });
  const text = fs.readFileSync(provenancePath(dir), "utf8");
  assert.doesNotMatch(text, /DATABASE_URL|PGPASSWORD/i);
  assert.doesNotMatch(text, /BETTER_AUTH_SECRET/i);
  assert.doesNotMatch(text, /\bpassword\b/i);
  assert.doesNotMatch(text, /\btoken\b/i);
  assert.doesNotMatch(text, /[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@/i); // scheme://user:pass@
});

// ---------------------------------------------------------------------------
// installedAt is preserved across re-runs; lastRunAt advances
// ---------------------------------------------------------------------------

test("re-run preserves installedAt, advances lastRunAt, keeps source", async (t) => {
  const dir = tmp(t);
  writePkg(dir, "my-product");
  writeSourceFile(dir, { kind: "proteus-source-provenance", proteusCommit: "abc1234def5678abc1234def5678abc1234def56" });
  await writeProvenance(dir, RUNTIME);
  const first = readInstance(dir);
  await new Promise((r) => setTimeout(r, 5));
  await writeProvenance(dir, RUNTIME);
  const second = readInstance(dir);
  assert.equal(second.installedAt, first.installedAt);
  assert.notEqual(second.lastRunAt, first.lastRunAt);
  assert.equal(second.source.proteusCommit, "abc1234def5678abc1234def5678abc1234def56");
});

// --- markFirstTenantBootstrapped (ADR-016 §26, §28) -------------------------

test("markFirstTenantBootstrapped: no instance.json yet -> no-op, nothing written", async (t) => {
  const dir = tmp(t);
  writePkg(dir, "my-product");
  const result = await markFirstTenantBootstrapped(dir);
  assert.equal(result.changed, false);
  assert.equal(fs.existsSync(provenancePath(dir)), false);
});

test("markFirstTenantBootstrapped: flips false -> true, preserves every other field including source", async (t) => {
  const dir = tmp(t);
  writePkg(dir, "my-product");
  writeSourceFile(dir, { kind: "proteus-source-provenance", proteusCommit: "abc1234def5678abc1234def5678abc1234def56" });
  await writeProvenance(dir, { ...RUNTIME, firstTenantBootstrapped: false });
  const before = readInstance(dir);

  const result = await markFirstTenantBootstrapped(dir);
  assert.equal(result.changed, true);
  const after = readInstance(dir);
  assert.equal(after.firstTenantBootstrapped, true);
  // everything else, including source provenance, is untouched
  assert.deepEqual({ ...after, firstTenantBootstrapped: undefined, lastRunAt: undefined }, { ...before, firstTenantBootstrapped: undefined, lastRunAt: undefined });
  assert.equal(after.source.proteusCommit, before.source.proteusCommit, "source provenance is never rewritten by this call");
});

test("markFirstTenantBootstrapped: already true -> no-op, file untouched (avoid unnecessary rewrite)", async (t) => {
  const dir = tmp(t);
  writePkg(dir, "my-product");
  await writeProvenance(dir, { ...RUNTIME, firstTenantBootstrapped: true });
  const before = fs.readFileSync(provenancePath(dir), "utf8");

  const result = await markFirstTenantBootstrapped(dir);
  assert.equal(result.changed, false);
  const after = fs.readFileSync(provenancePath(dir), "utf8");
  assert.equal(after, before, "the file is byte-identical — no rewrite happened");
});

test("firstTenantBootstrapped is ADVISORY ONLY: it is never read to decide whether workspace:create mutates anything", async (t) => {
  const dir = tmp(t);
  writePkg(dir, "my-product");
  // A misleading/stale advisory flag (true) must have ZERO bearing on the real
  // decision — that always comes from `findTenantBootstrapState` against the
  // live database, never from this file. `markFirstTenantBootstrapped` itself
  // only ever WRITES this flag in response to an already-decided outcome; nothing
  // in this module reads it back to gate a mutation.
  await writeProvenance(dir, { ...RUNTIME, firstTenantBootstrapped: true });
  const src = fs.readFileSync(new URL("../dist/tenant.js", import.meta.url), "utf8");
  assert.ok(!/readProvenance|firstTenantBootstrapped/.test(src), "bootstrapFirstTenant must not reference provenance at all");
});
