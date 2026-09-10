#!/usr/bin/env node
/**
 * `proteus` — the build-free bin target (ADR-016 §35, ADR-017).
 *
 * This file is ONLY ever an executable entry point. It has no argv/main-module
 * detection (that footgun made `pnpm proteus …` silently no-op: pnpm's `.bin`
 * shim runs this file through the `node_modules/@proteus/installer ->
 * tooling/installer` symlink, so `process.argv[1]` never string-equalled the
 * realpath'd `import.meta.url`). All testable logic lives in `./bootstrap-lib.mjs`.
 *
 * WHY THE BIN POINTS HERE, NOT AT `dist/cli.js`: `tooling/installer/dist/**` is
 * git-ignored and excluded by `proteus create`, so a fresh product tree has
 * installer SOURCE but no compiled CLI. This committed script always exists, so
 * `pnpm install` always links the `proteus` command. On the first real command
 * it compiles the installer's `@proteus` package closure once (quietly), then
 * dispatches to `dist/cli.js`. That compile is schema-only codegen — it never
 * touches PostgreSQL; `proteus install`'s own `prisma generate` step is
 * unchanged.
 */

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";

import {
  BOOTSTRAP_HELP,
  CLI_JS,
  CREATE_MJS,
  installerVersion,
  isPrepared,
  runPreparation,
} from "./bootstrap-lib.mjs";

function runNode(script, args) {
  try {
    execFileSync(process.execPath, [script, ...args], { stdio: "inherit", env: process.env });
    return 0;
  } catch (e) {
    return typeof e.status === "number" ? e.status : 1;
  }
}

async function main(rawArgv) {
  const verbose = rawArgv.includes("--verbose") || process.env.PROTEUS_VERBOSE === "1";
  // `--verbose` is a bootstrap-only flag; the compiled CLI (strict parseArgs)
  // and create.mjs must not see it.
  const argv = rawArgv.filter((a) => a !== "--verbose");
  const cmd = argv.find((a) => !a.startsWith("-")) ?? "";

  // ---- build-free fast paths -----------------------------------------------
  if (cmd === "create") {
    return runNode(CREATE_MJS, argv.filter((a) => a !== "create"));
  }
  if (argv.includes("--version") || argv.includes("-v")) {
    process.stdout.write(`${installerVersion()}\n`);
    return 0;
  }
  const explicitHelp = cmd === "help" || argv.includes("--help") || argv.includes("-h");
  if ((explicitHelp || cmd === "") && !existsSync(CLI_JS)) {
    process.stdout.write(`${BOOTSTRAP_HELP}\n`);
    return explicitHelp ? 0 : 2; // bare `proteus` is a usage error; `--help` is not
  }

  // ---- ensure the compiled CLI + its @proteus closure exist --------------
  const explicitPrepare = cmd === "prepare";
  if (explicitPrepare || !isPrepared()) {
    const res = runPreparation({ verbose });
    if (!res.ok) return 1;
    if (!isPrepared()) {
      process.stderr.write(
        "\n✗ Preparation finished but the installer is still missing.\n" +
          "  Re-run with --verbose to see why. Safe to re-run: yes.\n",
      );
      return 1;
    }
    if (explicitPrepare) {
      process.stdout.write("The Proteus installer is ready. Next: `pnpm proteus install --dry-run`.\n");
      return 0;
    }
  }

  // ---- dispatch to the compiled CLI ------------------------------------
  return runNode(CLI_JS, argv);
}

main(process.argv.slice(2))
  .then((code) => process.exit(code))
  .catch((e) => {
    process.stderr.write(`proteus: unexpected error: ${e && e.message ? e.message : e}\n`);
    process.exit(1);
  });
