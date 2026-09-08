import { redact } from "./redact.js";

/**
 * Prisma orchestration (ADR-016 §20, §21). The installer runs ONLY
 * `prisma migrate status` (read-only), `prisma migrate deploy`, and
 * `prisma generate` — NEVER `migrate dev`, `db push`, `migrate reset`, or
 * `migrate resolve --force`. Every invocation is `execFile`-style with an
 * argv ARRAY (never a shell string). The runner is injectable so tests never
 * execute real Prisma.
 */

export interface SubprocessResult {
  code: number;
  stdout: string;
  stderr: string;
}

export type SubprocessRunner = (
  file: string,
  args: string[],
  opts: { cwd: string; env: NodeJS.ProcessEnv },
) => Promise<SubprocessResult>;

/** Default runner — `child_process.execFile` with an argv array, no shell. */
export async function defaultRunner(
  file: string,
  args: string[],
  opts: { cwd: string; env: NodeJS.ProcessEnv },
): Promise<SubprocessResult> {
  const { execFile } = await import("node:child_process");
  return new Promise((resolve) => {
    const child = execFile(
      file,
      args,
      { cwd: opts.cwd, env: opts.env, maxBuffer: 8 * 1024 * 1024, shell: false },
      (err, stdout, stderr) => {
        resolve({
          code: err && typeof (err as { code?: unknown }).code === "number" ? (err as { code: number }).code : err ? 1 : 0,
          stdout: String(stdout),
          stderr: String(stderr),
        });
      },
    );
    child.on("error", () => resolve({ code: 127, stdout: "", stderr: `failed to spawn ${file}` }));
  });
}

const PRISMA_ARGS_BASE = ["--filter", "@proteus/database", "exec", "prisma"];

export type MigrateStatus = "up-to-date" | "pending" | "not-initialized" | "drift-or-failed";

/** Classify `prisma migrate status` output into a safe decision. */
export function classifyMigrateStatus(res: SubprocessResult): MigrateStatus {
  const out = `${res.stdout}\n${res.stderr}`;
  if (/Database schema is up to date/i.test(out)) return "up-to-date";
  if (/have not yet been applied|following migrations? have not been applied/i.test(out)) return "pending";
  if (/No migration found|Database schema is not empty|not managed by Prisma Migrate|is not in sync|failed migration|P3009|P3005|drift/i.test(out)) {
    return "drift-or-failed";
  }
  if (res.code === 0) return "up-to-date";
  if (/relation "_prisma_migrations" does not exist|P1010|database .* does not exist/i.test(out)) return "not-initialized";
  return "drift-or-failed";
}

export async function migrateStatus(
  run: SubprocessRunner,
  cwd: string,
  env: NodeJS.ProcessEnv,
): Promise<{ status: MigrateStatus; raw: string }> {
  const res = await run("pnpm", [...PRISMA_ARGS_BASE, "migrate", "status"], { cwd, env });
  return { status: classifyMigrateStatus(res), raw: redact(`${res.stdout}\n${res.stderr}`.trim()) };
}

export async function migrateDeploy(
  run: SubprocessRunner,
  cwd: string,
  env: NodeJS.ProcessEnv,
): Promise<{ ok: boolean; raw: string }> {
  const res = await run("pnpm", [...PRISMA_ARGS_BASE, "migrate", "deploy"], { cwd, env });
  return { ok: res.code === 0, raw: redact(`${res.stdout}\n${res.stderr}`.trim()) };
}

export async function prismaGenerate(
  run: SubprocessRunner,
  cwd: string,
  env: NodeJS.ProcessEnv,
): Promise<{ ok: boolean; raw: string }> {
  const res = await run("pnpm", [...PRISMA_ARGS_BASE, "generate"], { cwd, env });
  return { ok: res.code === 0, raw: redact(`${res.stdout}\n${res.stderr}`.trim()) };
}
