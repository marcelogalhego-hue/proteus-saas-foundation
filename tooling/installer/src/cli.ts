#!/usr/bin/env node
import {
  cmdDoctor,
  cmdInstall,
  cmdPermissionsSync,
  cmdPlatformAdminSet,
  cmdTenantBootstrap,
  cmdTenantRolesEnsure,
  cmdTestDbInit,
  commandHelp,
  type Env,
} from "./commands.js";
import { cmdCreate } from "./create.js";
import { parseCli } from "./config.js";
import { INSTALLER_VERSION } from "./version.js";

/**
 * `proteus` — the @proteus/installer CLI entrypoint (ADR-016 §2, §38).
 * Operator/dev tooling. NEVER a runtime dependency of apps/web.
 */

async function main(): Promise<number> {
  const cli = parseCli(process.argv.slice(2));

  if (cli.unknown.length > 0) {
    for (const u of cli.unknown) process.stderr.write(`${u}\n`);
    process.stderr.write(`\n${commandHelp()}\n`);
    return 2;
  }
  if (cli.flags.version) {
    process.stdout.write(`${INSTALLER_VERSION}\n`);
    return 0;
  }
  if (cli.flags.help || cli.command === "" || cli.command === "help") {
    process.stdout.write(`${commandHelp()}\n`);
    return cli.command === "" ? 2 : 0;
  }

  const env: Env = {
    repoRoot: process.cwd(),
    argv: process.argv,
    env: process.env,
    out: (l) => process.stdout.write(`${l}\n`),
    err: (l) => process.stderr.write(`${l}\n`),
    pnpmVersion: async () => {
      try {
        const { execFile } = await import("node:child_process");
        return await new Promise<string | null>((resolve) => {
          execFile("pnpm", ["--version"], { shell: false }, (e, out) => resolve(e ? null : String(out).trim()));
        });
      } catch {
        return null;
      }
    },
  };

  switch (cli.command) {
    case "create":
      return cmdCreate(env, cli);
    case "install":
      return cmdInstall(env, cli);
    case "doctor":
      return cmdDoctor(env, cli);
    case "permissions:sync":
      return cmdPermissionsSync(env, cli);
    case "tenant-roles:ensure":
      return cmdTenantRolesEnsure(env, cli);
    case "workspace:create":
    case "tenant:bootstrap":
      return cmdTenantBootstrap(env, cli);
    case "platform-admin:set":
      return cmdPlatformAdminSet(env, cli);
    case "test-db:init":
      return cmdTestDbInit(env, cli);
    default:
      process.stderr.write(`unknown command "${cli.command}"\n\n${commandHelp()}\n`);
      return 2;
  }
}

main()
  .then((code) => process.exit(code))
  .catch((e) => {
    process.stderr.write(`fatal: ${(e as Error).message}\n`);
    process.exit(1);
  });
