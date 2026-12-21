import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import { closureMarkers, isPrepared, preparationPlan } from "../bin/bootstrap-lib.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(HERE, ".."); // tooling/installer
const REPO_ROOT = path.resolve(HERE, "..", "..", "..");

const BOOTSTRAP_FILES = ["bin/proteus.mjs", "bin/bootstrap-lib.mjs", "create.mjs", "create-core.mjs", "template-manifest.mjs"];

// ---------------------------------------------------------------------------
// the bin target must exist and must NOT be dist/cli.js (regression guard)
// ---------------------------------------------------------------------------

test("package.json bin.proteus points at a committed, build-free file (never dist/cli.js)", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(PKG_ROOT, "package.json"), "utf8"));
  assert.equal(pkg.bin.proteus, "./bin/proteus.mjs");
  assert.doesNotMatch(pkg.bin.proteus, /dist\//, "bin must not depend on compiled output");
  const target = path.join(PKG_ROOT, pkg.bin.proteus);
  assert.ok(fs.existsSync(target), `${pkg.bin.proteus} must exist in a pristine tree`);
  assert.ok(!target.split(path.sep).includes("dist"));
});

test("bin/proteus.mjs is a pure entry point — main() runs unconditionally", () => {
  const src = fs.readFileSync(path.join(PKG_ROOT, "bin", "proteus.mjs"), "utf8");
  const code = src.replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, ""); // strip comments
  assert.doesNotMatch(code, /process\.argv\[1\]/, "no argv-path equality guard (breaks under pnpm's symlinked .bin shim)");
  assert.match(code, /\nmain\(process\.argv\.slice\(2\)\)\s*\n\s*\.then\(/, "main() must run at top level");
});

test("@proteus/database build runs `prisma generate` before `tsc` (cold-build order)", () => {
  const db = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "packages", "database", "package.json"), "utf8"));
  const build = db.scripts.build;
  assert.match(build, /prisma generate/);
  assert.match(build, /tsc /);
  assert.ok(
    build.indexOf("prisma generate") < build.indexOf("tsc "),
    `expected "prisma generate" before "tsc" — got: ${build}`,
  );
});

// ---------------------------------------------------------------------------
// isPrepared / closureMarkers / preparationPlan
// ---------------------------------------------------------------------------

function markerRepo(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "proteus-mk-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const installerDir = path.join(root, "tooling", "installer");
  for (const m of closureMarkers(root, installerDir)) {
    fs.mkdirSync(path.dirname(m), { recursive: true });
    fs.writeFileSync(m, "export default 1;\n");
  }
  return { root, installerDir };
}

test("isPrepared: true only when every closure marker exists", (t) => {
  const { root, installerDir } = markerRepo(t);
  assert.equal(isPrepared(root, installerDir), true);
  const markers = closureMarkers(root, installerDir);
  fs.rmSync(markers[3]);
  assert.equal(isPrepared(root, installerDir), false);
});

test("closureMarkers covers the installer's full @proteus closure, not apps/web or ui", () => {
  const rels = closureMarkers("/r", "/r/tooling/installer").map((m) => m.replace(/^\/r\//, ""));
  for (const need of ["config", "mail", "database", "auth", "tenancy", "access", "audit", "invites"]) {
    assert.ok(rels.some((r) => r.includes(`packages/${need}/dist/`)), `missing marker for ${need}`);
  }
  assert.ok(rels.some((r) => r === "tooling/installer/dist/cli.js"));
  assert.ok(!rels.some((r) => r.includes("packages/ui/")));
  assert.ok(!rels.some((r) => r.includes("apps/")));
});

test("preparationPlan: env override wins; else turbo when present; else pnpm; never a hard-coded package list", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "proteus-plan-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  const noTurbo = preparationPlan(root, {});
  assert.equal(noTurbo.tool, "pnpm");
  assert.deepEqual(noTurbo.args, ["--filter", "@proteus/installer...", "run", "build"]);

  fs.mkdirSync(path.join(root, "node_modules", ".bin"), { recursive: true });
  fs.writeFileSync(path.join(root, "node_modules", ".bin", "turbo"), "#!/bin/sh\n");
  const withTurbo = preparationPlan(root, {});
  assert.match(withTurbo.tool, /node_modules\/\.bin\/turbo$/);
  assert.ok(withTurbo.args.includes("--filter=@proteus/installer..."));
  assert.ok(withTurbo.args.includes("run") && withTurbo.args.includes("build"));

  const override = preparationPlan(root, { PROTEUS_PREPARE_CMD: "make build-installer" });
  assert.deepEqual([override.tool, ...override.args], ["make", "build-installer"]);

  assert.doesNotMatch(
    JSON.stringify([noTurbo, withTurbo]),
    /@proteus\/(config|auth|tenancy|mail|access|audit|invites)\b(?!\.\.\.)/,
  );
});

// ---------------------------------------------------------------------------
// end-to-end against a simulated FRESH derived tree (no dist, no compiled CLI)
// ---------------------------------------------------------------------------

function freshTree(t, { withShim = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "proteus-fresh-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const installerDir = path.join(root, "tooling", "installer");
  fs.mkdirSync(path.join(installerDir, "bin"), { recursive: true });
  for (const f of BOOTSTRAP_FILES) {
    fs.copyFileSync(path.join(PKG_ROOT, f), path.join(installerDir, f));
  }
  fs.writeFileSync(
    path.join(installerDir, "package.json"),
    `${JSON.stringify({ name: "@proteus/installer", version: "0.1.0", type: "module" }, null, 2)}\n`,
  );
  fs.writeFileSync(path.join(root, "package.json"), `${JSON.stringify({ name: "proteus-saas-foundation" }, null, 2)}\n`);
  fs.writeFileSync(path.join(root, "pnpm-workspace.yaml"), "packages: []\n");

  const direct = path.join(installerDir, "bin", "proteus.mjs");
  if (!withShim) return { root, bin: direct, installerDir };

  // Reproduce the exact real-world pnpm workspace layout:
  //   node_modules/@proteus/installer  -> tooling/installer   (symlink)
  //   node_modules/.bin/proteus        -> a shell shim that execs node on it
  fs.mkdirSync(path.join(root, "node_modules", "@proteus"), { recursive: true });
  fs.mkdirSync(path.join(root, "node_modules", ".bin"), { recursive: true });
  fs.symlinkSync(path.join("..", "..", "tooling", "installer"), path.join(root, "node_modules", "@proteus", "installer"));
  const shim = path.join(root, "node_modules", ".bin", "proteus");
  fs.writeFileSync(
    shim,
    '#!/bin/sh\nbasedir=$(dirname "$(echo "$0" | sed -e "s,\\\\\\\\,/,g")")\nexec node  "$basedir/../@proteus/installer/bin/proteus.mjs" "$@"\n',
  );
  fs.chmodSync(shim, 0o755);
  return { root, bin: shim, installerDir };
}

function runBin(bin, args, env = {}) {
  const r = spawnSync(bin.endsWith(".mjs") ? process.execPath : bin, bin.endsWith(".mjs") ? [bin, ...args] : args, {
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
  return { code: r.status ?? 1, stdout: r.stdout ?? "", stderr: r.stderr ?? "" };
}

// ── the pnpm-shim regression (the "silent `pnpm proteus`" bug) ────────────

test("REGRESSION: `proteus` works when run through pnpm's symlinked .bin shim", (t) => {
  const { bin } = freshTree(t, { withShim: true });

  const v = runBin(bin, ["--version"]);
  assert.equal(v.code, 0, v.stderr);
  assert.equal(v.stdout.trim(), "0.1.0", "must produce output through the shim (not a silent exit 0)");

  const help = runBin(bin, ["--help"]);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /set up and run a Proteus-derived application/);

  // a real command through the shim reaches the preparation path (not silence)
  const doc = runBin(bin, ["install", "--dry-run"], { PROTEUS_PREPARE_CMD: "node -e process.exit(2)" });
  assert.match(doc.stderr + doc.stdout, /Preparing the Proteus installer/, "must actually run main()");
});

test("fresh tree: `--version` works with no compiled CLI", (t) => {
  const { bin } = freshTree(t);
  const r = runBin(bin, ["--version"]);
  assert.equal(r.code, 0);
  assert.equal(r.stdout.trim(), "0.1.0");
});

test("fresh tree: bare / `--help` print bootstrap help build-free", (t) => {
  const { bin } = freshTree(t);
  const bare = runBin(bin, []);
  assert.equal(bare.code, 2);
  assert.match(bare.stdout, /set up and run a Proteus-derived application/);
  assert.match(bare.stdout, /proteus install/);

  const help = runBin(bin, ["--help"]);
  assert.equal(help.code, 0);
  assert.match(help.stdout, /proteus create <folder>/);
});

test("fresh tree: `create --help` routed to the zero-dependency bootstrap, no build", (t) => {
  const { bin, root } = freshTree(t);
  const r = runBin(bin, ["create", "--help"], { PROTEUS_PREPARE_CMD: "node -e process.exit(99)" });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /proteus create — /);
  assert.ok(!fs.existsSync(path.join(root, "tooling", "installer", "dist")));
});

test("fresh tree: a real command compiles the closure once (quietly), then dispatches", (t) => {
  const { bin, root, installerDir } = freshTree(t);
  const stub = path.join(root, "stub-build.mjs");
  fs.writeFileSync(
    stub,
    [
      `import * as fs from "node:fs";`,
      `import * as path from "node:path";`,
      `for (const p of ${JSON.stringify(closureMarkers(root, installerDir))}) {`,
      `  fs.mkdirSync(path.dirname(p), { recursive: true });`,
      `  fs.writeFileSync(p, "export default 1;\\n");`,
      `}`,
      `console.log("VERBOSE BUILD LINE THAT SHOULD BE HIDDEN");`,
      `fs.mkdirSync(path.join(${JSON.stringify(installerDir)}, "dist"), { recursive: true });`,
      `fs.writeFileSync(path.join(${JSON.stringify(installerDir)}, "dist", "cli.js"), 'process.stdout.write("CLI:"+JSON.stringify(process.argv.slice(2))+"\\\\n");');`,
    ].join("\n"),
  );
  const r = runBin(bin, ["doctor", "--json"], { PROTEUS_PREPARE_CMD: `${process.execPath} ${stub}` });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stderr, /Preparing the Proteus installer \(first run/);
  assert.match(r.stderr, /✓ Installer ready/);
  assert.doesNotMatch(r.stderr, /VERBOSE BUILD LINE THAT SHOULD BE HIDDEN/, "build output must be quiet by default");
  assert.match(r.stdout, /CLI:\["doctor","--json"\]/);

  // --verbose surfaces the build output and is stripped before dispatch
  fs.rmSync(path.join(installerDir, "dist"), { recursive: true, force: true });
  for (const p of closureMarkers(root, installerDir)) fs.rmSync(p, { force: true });
  const rv = runBin(bin, ["doctor", "--verbose"], { PROTEUS_PREPARE_CMD: `${process.execPath} ${stub}` });
  assert.match(rv.stdout + rv.stderr, /VERBOSE BUILD LINE THAT SHOULD BE HIDDEN/);
  assert.match(rv.stdout, /CLI:\["doctor"\]/, "--verbose must not reach the compiled CLI");

  // already prepared: no "first run" message
  const r2 = runBin(bin, ["doctor"], { PROTEUS_PREPARE_CMD: "node -e process.exit(99)" });
  assert.equal(r2.code, 0, r2.stderr);
  assert.doesNotMatch(r2.stderr, /Preparing the Proteus installer/);
});

test("fresh tree: preparation failure exits non-zero with operator-facing guidance (no maintainer commands by default)", (t) => {
  const { bin } = freshTree(t);
  const r = runBin(bin, ["doctor"], { PROTEUS_PREPARE_CMD: "node -e process.exit(2)" });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /Could not prepare the Proteus installer/i);
  assert.match(r.stderr, /pnpm install/i);
  assert.match(r.stderr, /Safe to re-run:\s*yes/i);
  assert.doesNotMatch(r.stderr, /turbo run build|--filter=@proteus/, "no maintainer build command in the default message");

  const rv = runBin(bin, ["doctor", "--verbose"], { PROTEUS_PREPARE_CMD: "node -e process.exit(2)" });
  assert.match(rv.stderr, /--- build output ---/);
});

test("fresh tree: preparation that leaves the CLI missing exits non-zero", (t) => {
  const { bin } = freshTree(t);
  const r = runBin(bin, ["doctor"], { PROTEUS_PREPARE_CMD: "node -e 0" });
  assert.equal(r.code, 1);
  assert.match(r.stderr, /still missing/i);
});

test("fresh tree: `proteus prepare` runs the build explicitly and reports readiness", (t) => {
  const { bin, root, installerDir } = freshTree(t);
  const stub = path.join(root, "stub.mjs");
  fs.writeFileSync(
    stub,
    [
      `import * as fs from "node:fs";`,
      `import * as path from "node:path";`,
      `for (const p of ${JSON.stringify(closureMarkers(root, installerDir))}) {`,
      `  fs.mkdirSync(path.dirname(p), { recursive: true }); fs.writeFileSync(p, "1");`,
      `}`,
    ].join("\n"),
  );
  const r = runBin(bin, ["prepare"], { PROTEUS_PREPARE_CMD: `${process.execPath} ${stub}` });
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /ready/i);
});
