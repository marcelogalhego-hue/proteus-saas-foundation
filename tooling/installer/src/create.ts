import type { ParsedCli } from "./config.js";
import type { Env } from "./commands.js";
import { redact } from "./redact.js";

/**
 * `proteus create <destination>` (ADR-017) — the installed-CLI surface of
 * Project Initialization v1. It delegates ALL security / copy / provenance
 * behavior to the shared, zero-dependency core (`../create-core.mjs`), so this
 * file only adapts the installer's `Env` / `ParsedCli` conventions and reuses
 * the installer's `redact()` and interactive prompt.
 *
 * `create` touches the filesystem and read-only `git` only — no database, no
 * network, no `pnpm install`, no installer run, no Git writes.
 */

interface CreateCore {
  runCreate(opts: {
    sourceDir: string;
    destination: string | undefined;
    projectName?: string;
    projectSlug?: string;
    dryRun: boolean;
    json: boolean;
    yes: boolean;
    nonInteractive: boolean;
    allowDirty: boolean;
    stdout: (line: string) => void;
    stderr: (line: string) => void;
    confirm: (question: string) => Promise<boolean>;
  }): Promise<number>;
}

export async function cmdCreate(env: Env, cli: ParsedCli): Promise<number> {
  // Non-literal specifier: resolved next to the compiled file (dist/ -> package root).
  const coreUrl = new URL("../create-core.mjs", import.meta.url).href;
  const core = (await import(coreUrl)) as CreateCore;

  const destination = cli.positionals[0];
  const nonInteractive = cli.flags.nonInteractive;

  return core.runCreate({
    sourceDir: cli.raw.source ?? env.repoRoot,
    destination,
    projectName: cli.raw.bootstrapName,
    projectSlug: cli.raw.bootstrapSlug,
    dryRun: cli.flags.dryRun,
    json: cli.flags.json,
    yes: cli.flags.yes,
    nonInteractive,
    allowDirty: cli.flags.allowDirty,
    stdout: (line: string) => env.out(redact(line)),
    stderr: (line: string) => env.err(redact(line)),
    confirm: async (question: string): Promise<boolean> => {
      if (cli.flags.yes) return true;
      if (nonInteractive) return false;
      const { realPromptIO } = await import("./prompts.js");
      const io = await realPromptIO();
      try {
        return await io.confirm(question);
      } finally {
        io.close();
      }
    },
  });
}
