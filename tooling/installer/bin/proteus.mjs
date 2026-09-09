#!/usr/bin/env node
/**
 * `proteus` — the build-free BOOTSTRAP that is the package `bin` target
 * (ADR-016 §35, ADR-017). Node built-ins only; no `@proteus/*` imports; never
 * connects to PostgreSQL.
 *
 * WHY THE BIN POINTS HERE, NOT AT `dist/cli.js`:
 *   `tooling/installer/dist/**` is git-ignored and excluded by `proteus create`,
 *   so a freshly created product tree has installer SOURCE but no compiled CLI.
 *   If `bin` pointed at `dist/cli.js`, `pnpm install` would fail to link the
 *   `proteus` executable ("Failed to create bin … ENOENT … dist/cli.js") and the
 *   command would be broken on arrival. This committed script always exists, so
 *   the bin always links and always runs.
 *
 * WHAT IT DOES:
 *   - `create`, `--version`, `--help`, `prepare`  → answered build-free.
 *   - any other command → if the compiled installer and its `@proteus` package
 *     closure are absent, compile them ONCE via Turbo (topological order derived
 *     from the workspace graph — no duplicated dependency list), transparently,
 *     then dispatch to `dist/cli.js`.
 *
 * The `prisma generate` that runs as part of `@proteus/database`'s build here is
 * schema-only codegen REQUIRED for TypeScript compilation — it reads the schema
 * file, never the database. `proteus install`'s own fail-closed `prisma generate`
 * step (ADR-016 §22) is unchanged and remains the explicit instance step.
 */

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
export const INSTALLER_DIR = resolve(HERE, ".."); // tooling/installer
export const REPO_ROOT = resolve(INSTALLER_DIR, "..", ".."); // repo root
const CLI_JS = join(INSTALLER_DIR, "dist", "cli.js");
const CREATE_MJS = join(INSTALLER_DIR, "create.mjs");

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
    return { tool: turbo, args: ["run", "build", "--filter=@proteus/installer..."], cwd: repoRoot, source: "turbo" };
  }
  return { tool: "pnpm", args: ["--filter", "@proteus/installer...", "run", "build"], cwd: repoRoot, source: "pnpm" };
}

function pkgVersion() {
  try {
    return JSON.parse(readFileSync(join(INSTALLER_DIR, "package.json"), "utf8")).version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
}

const BOOTSTRAP_HELP = `proteus — Proteus lifecycle CLI

  proteus create <destination>   create a new independent Proteus-derived product source tree
  proteus prepare                compile the installer and its @proteus packages (one-time)
  proteus install [--dry-run]    prepare this application instance
  proteus doctor [--json]        read-only health check
  proteus permissions:sync       reconcile the permission catalog
  proteus tenant:bootstrap       provision the first Tenant + OWNER
  proteus --version | --help

The first non-\`create\` command after \`pnpm install\` compiles the installer and
its Proteus package closure automatically (one time). \`proteus prepare\` does it
explicitly.`;

function runNode(script, args) {
  try {
    execFileSync(process.execPath, [script, ...args], { stdio: "inherit", env: process.env });
    return 0;
  } catch (e) {
    return typeof e.status === "number" ? e.status : 1;
  }
}

export async function main(argv = process.argv.slice(2)) {
  const cmd = argv.find((a) => !a.startsWith("-")) ?? "";

  // ---- build-free fast paths -------------------------------------------
  if (cmd === "create") {
    return runNode(CREATE_MJS, argv.filter((a) => a !== "create"));
  }
  if (argv.includes("--version") || argv.includes("-v")) {
    process.stdout.write(`${pkgVersion()}\n`);
    return 0;
  }
  const explicitHelp = cmd === "help" || argv.includes("--help") || argv.includes("-h");
  if ((explicitHelp || cmd === "") && !existsSync(CLI_JS)) {
    process.stdout.write(`${BOOTSTRAP_HELP}\n`);
    return explicitHelp ? 0 : 2; // bare `proteus` is a usage error; `--help` is not
  }

  // ---- ensure the compiled CLI + its @proteus closure exist -----------
  const explicitPrepare = cmd === "prepare";
  if (explicitPrepare || !isPrepared()) {
    if (!explicitPrepare) {
      process.stderr.write(
        "proteus: first run — compiling the installer and its Proteus packages (one-time)…\n",
      );
    }
    const plan = preparationPlan();
    try {
      execFileSync(plan.tool, plan.args, { cwd: plan.cwd, stdio: "inherit", env: process.env });
    } catch {
      process.stderr.write(
        `\nproteus: preparation failed — \`${plan.tool} ${plan.args.join(" ")}\` (run from ${plan.cwd}).\n` +
          "Run that command manually from the project root, then re-run your command.\n",
      );
      return 1;
    }
    if (!isPrepared()) {
      process.stderr.write(
        "proteus: preparation finished but the compiled CLI is still missing — see the build output above.\n",
      );
      return 1;
    }
    if (explicitPrepare) {
      process.stdout.write("proteus: ready. Next: `pnpm proteus install --dry-run`.\n");
      return 0;
    }
  }

  // ---- dispatch to the compiled CLI ----------------------------------
  return runNode(CLI_JS, argv);
}

// Run only when executed directly (not when a test imports the helpers).
if (process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  main()
    .then((code) => process.exit(code))
    .catch((e) => {
      process.stderr.write(`proteus: fatal: ${e && e.message ? e.message : e}\n`);
      process.exit(1);
    });
}
