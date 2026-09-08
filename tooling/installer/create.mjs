#!/usr/bin/env node
/**
 * Project Initialization Foundation v1 (ADR-017) — the ZERO-DEPENDENCY bootstrap
 * entrypoint for `proteus create`.
 *
 *   node tooling/installer/create.mjs <destination> [flags]
 *
 * Runs on a pristine authorized Proteus checkout with NO `pnpm install`, NO
 * build, NO workspace dependencies — Node built-ins only. It shares 100% of its
 * security / copy / provenance logic with the installed `proteus create`
 * subcommand via `./create-core.mjs`; this file only parses argv and wires
 * stdin/stdout.
 *
 * It performs NO Git writes, opens NO network / database connection, and never
 * runs `pnpm install` or the installer.
 */

import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import * as path from "node:path";

import { runCreate } from "./create-core.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DEFAULT_SOURCE = path.resolve(HERE, "..", ".."); // tooling/installer -> repo root

const USAGE = `proteus create — make a clean, independent Proteus-derived product source tree (ADR-017)

Usage:
  node tooling/installer/create.mjs <destination> [flags]
  pnpm create-project <destination> [flags]
  pnpm proteus create <destination> [flags]        # once the workspace is installed

Flags:
  --name "<Display Name>"   human project name (sets package.json "description")
  --slug <slug>             package slug for package.json "name" (default: from --name / destination)
  --source <path>           Proteus source tree to copy from (default: this checkout)
  --dry-run                 show the full plan; write nothing
  --yes                     skip the confirmation prompt
  --non-interactive         never prompt (requires --yes to actually create)
  --allow-dirty             proceed even though the source working tree is dirty
                            (uncommitted changes are still NOT copied — HEAD only)
  --json                    machine-readable output
  -h, --help                this help

Never: copies .git / .env / node_modules / build output / .claude / secrets;
follows symlinks; runs pnpm install / the installer; writes to Git.`;

function parse(argv) {
  const opt = {
    name: { type: "string" },
    slug: { type: "string" },
    source: { type: "string" },
    "dry-run": { type: "boolean" },
    yes: { type: "boolean" },
    "non-interactive": { type: "boolean" },
    "allow-dirty": { type: "boolean" },
    json: { type: "boolean" },
    help: { type: "boolean", short: "h" },
  };
  return parseArgs({ args: argv, options: opt, allowPositionals: true, strict: true });
}

function confirm(question) {
  return new Promise((resolve) => {
    const rl = createInterface({ input: process.stdin, output: process.stdout });
    rl.question(`${question} [y/N]: `, (a) => {
      rl.close();
      resolve(/^y(es)?$/i.test(String(a).trim()));
    });
  });
}

async function main() {
  let parsed;
  try {
    parsed = parse(process.argv.slice(2));
  } catch (e) {
    process.stderr.write(`${e.message}\n\n${USAGE}\n`);
    return 2;
  }
  const { values, positionals } = parsed;
  if (values.help) {
    process.stdout.write(`${USAGE}\n`);
    return 0;
  }
  if (positionals.length === 0) {
    process.stderr.write(`error: a <destination> is required\n\n${USAGE}\n`);
    return 2;
  }
  if (positionals.length > 1) {
    process.stderr.write(`error: unexpected extra arguments: ${positionals.slice(1).join(" ")}\n`);
    return 2;
  }

  return runCreate({
    sourceDir: values.source ? path.resolve(values.source) : DEFAULT_SOURCE,
    destination: positionals[0],
    projectName: values.name,
    projectSlug: values.slug,
    dryRun: Boolean(values["dry-run"]),
    json: Boolean(values.json),
    yes: Boolean(values.yes),
    nonInteractive: Boolean(values["non-interactive"]),
    allowDirty: Boolean(values["allow-dirty"]),
    stdout: (l) => process.stdout.write(`${l}\n`),
    stderr: (l) => process.stderr.write(`${l}\n`),
    confirm: values.yes || values["non-interactive"] ? async () => Boolean(values.yes) : confirm,
  });
}

main()
  .then((code) => process.exit(code))
  .catch((e) => {
    process.stderr.write(`fatal: ${e && e.message ? e.message : e}\n`);
    process.exit(1);
  });
