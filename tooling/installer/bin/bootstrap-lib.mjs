/**
 * Bootstrap helpers for the `proteus` bin (ADR-016 §35). Pure, `node:*`-only,
 * unit-testable. `bin/proteus.mjs` is a thin executable that imports these; it
 * carries NO logic that depends on argv-path equality (that footgun caused the
 * "`pnpm proteus …` silently does nothing" bug — pnpm's `.bin` shim runs the
 * file through the `node_modules/@proteus/installer -> tooling/installer`
 * symlink, so `process.argv[1]` never string-equals the realpath'd
 * `import.meta.url`).
 *
 * Paths are computed relative to THIS file (which lives in `tooling/installer/bin/`).
 * `import.meta.url` is already realpath'd by Node, so this is symlink-safe.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const INSTALLER_DIR = resolve(HERE, ".."); // tooling/installer
export const REPO_ROOT = resolve(INSTALLER_DIR, "..", ".."); // repo root
export const CLI_JS = join(INSTALLER_DIR, "dist", "cli.js");
export const CREATE_MJS = join(INSTALLER_DIR, "create.mjs");

/** Compiled-output markers whose presence means the installer + its dependency
 *  closure are built. Derived from `@proteus/installer`'s dependency graph
 *  (`{access,audit,config,invites}` → `{auth,tenancy}` → `{database,mail}`). */
export function closureMarkers(repoRoot = REPO_ROOT, installerDir = INSTALLER_DIR) {
  const pkg = (name, file) => join(repoRoot, "packages", name, "dist", file);
  return [
    join(installerDir, "dist", "cli.js"),
    pkg("config", "index.js"),
    pkg("mail", "index.js"),
    pkg("database", "installer.js"),
    pkg("auth", "index.js"),
    pkg("tenancy", "index.js"),
    pkg("access", "index.js"),
    pkg("audit", "index.js"),
    pkg("invites", "index.js"),
  ];
}

export function isPrepared(repoRoot = REPO_ROOT, installerDir = INSTALLER_DIR) {
  return closureMarkers(repoRoot, installerDir).every((p) => existsSync(p));
}

/** The single command that compiles the closure. Turbo/pnpm derive the order
 *  from the workspace graph — this file hard-codes no build ordering. */
export function preparationPlan(repoRoot = REPO_ROOT, env = process.env) {
  const override = env.PROTEUS_PREPARE_CMD;
  if (override && override.trim()) {
    const [tool, ...args] = override.trim().split(/\s+/);
    return { tool, args, cwd: repoRoot, source: "env" };
  }
  const turbo = join(repoRoot, "node_modules", ".bin", "turbo");
  if (existsSync(turbo)) {
    return { tool: turbo, args: ["run", "build", "--filter=@proteus/installer...", "--output-logs=errors-only"], cwd: repoRoot, source: "turbo" };
  }
  return { tool: "pnpm", args: ["--filter", "@proteus/installer...", "run", "build"], cwd: repoRoot, source: "pnpm" };
}

export function installerVersion(installerDir = INSTALLER_DIR) {
  try {
    return JSON.parse(readFileSync(join(installerDir, "package.json"), "utf8")).version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
}

export const BOOTSTRAP_HELP = `proteus — set up and run a Proteus-derived application

  proteus create <folder>        create a new independent Proteus-derived project
  proteus install                set up this application (interactive)
  proteus install --dry-run      preview the setup without changing anything
  proteus doctor                 check the health of this installation
  proteus workspace:create       create the first workspace + owner later
  proteus prepare                compile the installer once, up front (optional)
  proteus --version | --help

Add --verbose to see full build/diagnostic output.
Full guide: docs/INSTALL.md`;

/**
 * Compile the installer's package closure. Quiet on success (two lines);
 * on failure prints operator-facing guidance and — only when verbose — the raw
 * build output. Returns `{ ok, output }`.
 */
export function runPreparation({
  repoRoot = REPO_ROOT,
  env = process.env,
  verbose = false,
  stderr = (s) => process.stderr.write(s),
} = {}) {
  const plan = preparationPlan(repoRoot, env);
  const isVerbose = verbose || env.PROTEUS_VERBOSE === "1";
  stderr("Preparing the Proteus installer (first run, one time)…\n");
  const started = Date.now();
  try {
    execFileSync(plan.tool, plan.args, {
      cwd: plan.cwd,
      stdio: isVerbose ? "inherit" : ["ignore", "pipe", "pipe"],
      env: { ...env, TURBO_UI: "false", FORCE_COLOR: "0", CI: "1" },
      maxBuffer: 64 * 1024 * 1024,
    });
    const secs = Math.max(1, Math.round((Date.now() - started) / 1000));
    stderr(`✓ Installer ready (${secs}s)\n\n`);
    return { ok: true, output: "" };
  } catch (e) {
    const output = `${e && e.stdout ? e.stdout.toString() : ""}${e && e.stderr ? e.stderr.toString() : ""}`;
    stderr("\n✗ Could not prepare the Proteus installer.\n\n");
    stderr("  What failed:  compiling the installer's own code.\n");
    stderr("  What to do next:\n");
    stderr("    1. Make sure `pnpm install` finished with no errors in this project.\n");
    stderr("    2. Check your Node version matches the one in docs/INSTALL.md.\n");
    stderr("    3. Make sure there is free disk space, then run your command again.\n");
    stderr("  Safe to re-run:  yes — nothing was changed.\n");
    if (isVerbose) {
      stderr(`\n  --- build output ---\n${output}\n`);
    } else {
      stderr("\n  Re-run with --verbose (or set PROTEUS_VERBOSE=1) to see the full build output.\n");
    }
    return { ok: false, output };
  }
}
