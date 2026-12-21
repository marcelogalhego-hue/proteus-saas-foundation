import { createHash, randomBytes } from "node:crypto";
import { closeSync, fsyncSync, openSync, writeSync } from "node:fs";
import { readFile, rename, stat } from "node:fs/promises";
import { dirname, join } from "node:path";

import type { InstallConfig } from "./config.js";
import { redact, redactEnvValue } from "./redact.js";

/**
 * `.env` handling (ADR-016 §14). Canonical split is KEPT — `packages/database/.env`
 * for Prisma's `DATABASE_URL`, `apps/web/.env` for the application. No new root
 * `.env` architecture. Writes are: refuse-if-exists (unless `--update`),
 * merge-missing-only (never overwrite an existing key), atomic
 * (temp -> fsync -> rename), mode `0o600`, with a timestamped `.bak` of any
 * pre-existing file. Secret values are never printed.
 */

const ENV_LINE = /^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/;

export function parseEnv(text: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const line of text.split(/\r?\n/)) {
    if (!line || line.trimStart().startsWith("#")) continue;
    const m = ENV_LINE.exec(line);
    if (!m) continue;
    let val = m[2] ?? "";
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    out.set(m[1]!, val);
  }
  return out;
}

function quote(value: string): string {
  return /[\s"'#$`\\]/.test(value) ? `"${value.replace(/(["\\])/g, "\\$1")}"` : value;
}

export interface EnvMergeResult {
  /** The full file content to write (existing preserved + missing keys appended). */
  content: string;
  applied: string[]; // keys newly added
  unchanged: string[]; // keys present with the same value
  conflicts: Array<{ key: string; note: string }>; // present with a different value — LEFT AS-IS
}

/**
 * Merge `updates` into `existingText` WITHOUT overwriting any existing key.
 * A key already present with a different value is a conflict (left untouched).
 */
export function mergeEnv(existingText: string, updates: Record<string, string>): EnvMergeResult {
  const existing = parseEnv(existingText);
  const applied: string[] = [];
  const unchanged: string[] = [];
  const conflicts: Array<{ key: string; note: string }> = [];
  const appendLines: string[] = [];

  for (const [key, value] of Object.entries(updates)) {
    if (!existing.has(key)) {
      applied.push(key);
      appendLines.push(`${key}=${quote(value)}`);
    } else if (existing.get(key) === value) {
      unchanged.push(key);
    } else {
      conflicts.push({ key, note: "present with a different value — left as-is (use --force-key to override)" });
    }
  }

  let content = existingText;
  if (appendLines.length > 0) {
    const sep = content.length === 0 || content.endsWith("\n") ? "" : "\n";
    const header = content.length === 0 ? "" : "\n# --- added by @proteus/installer ---\n";
    content = `${content}${sep}${header}${appendLines.join("\n")}\n`;
  }
  return { content, applied, unchanged, conflicts };
}

/** Atomic write: temp in the same dir -> fsync -> rename. Mode 0o600. */
export async function writeEnvAtomic(path: string, content: string): Promise<void> {
  const tmp = join(dirname(path), `.env.tmp.${randomBytes(6).toString("hex")}`);
  const fd = openSync(tmp, "wx", 0o600);
  try {
    writeSync(fd, content, null, "utf8");
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  await rename(tmp, path);
}

export async function backupEnv(path: string): Promise<string | null> {
  try {
    await stat(path);
  } catch {
    return null;
  }
  const bak = `${path}.bak.${new Date().toISOString().replace(/[:.]/g, "-")}`;
  const body = await readFile(path);
  const fd = openSync(bak, "wx", 0o600);
  try {
    writeSync(fd, body);
    fsyncSync(fd);
  } finally {
    closeSync(fd);
  }
  return bak;
}

export interface EnvTargetPlan {
  path: string;
  updates: Record<string, string>;
}

/**
 * Which env keys go to which file. `DATABASE_URL` -> BOTH `packages/database/.env`
 * (Prisma) and `apps/web/.env` (the app). Everything else -> `apps/web/.env`.
 */
export function envTargets(
  config: InstallConfig,
  repoRoot: string,
  databaseUrl: string,
  betterAuthSecret: string,
): EnvTargetPlan[] {
  const app: Record<string, string> = {
    DATABASE_URL: databaseUrl,
    BETTER_AUTH_URL: config.appUrl,
    BETTER_AUTH_SECRET: betterAuthSecret,
    PROTEUS_STORAGE_PROVIDER: "local",
    PROTEUS_STORAGE_LOCAL_ROOT: config.storageRoot,
  };
  if (config.storageMaxBytes !== undefined) app.PROTEUS_STORAGE_MAX_BYTES = String(config.storageMaxBytes);
  if (config.inviteTtlHours !== undefined) app.PROTEUS_INVITE_TTL_HOURS = String(config.inviteTtlHours);
  if (config.inviteResendCooldownSeconds !== undefined) {
    app.PROTEUS_INVITE_RESEND_COOLDOWN_SECONDS = String(config.inviteResendCooldownSeconds);
  }
  // ADR-009, opt-in only — set only on the operator's explicit confirmation
  // (see config.proxyCompat's doc comment). Never written otherwise, so an
  // unset/blank PROTEUS_PROXY_COMPAT (e.g. from a copied .env.example) is
  // left exactly as ADR-009 already defines it: disabled by default.
  if (config.proxyCompat) app.PROTEUS_PROXY_COMPAT = config.proxyCompat;
  if (!config.smtp.skip) {
    if (config.smtp.host) app.SMTP_HOST = config.smtp.host;
    if (config.smtp.port !== undefined) app.SMTP_PORT = String(config.smtp.port);
    if (config.smtp.secure !== undefined) app.SMTP_SECURE = String(config.smtp.secure);
    if (config.smtp.user) app.SMTP_USER = config.smtp.user;
    if (config.smtp.password) app.SMTP_PASSWORD = config.smtp.password;
    if (config.smtp.from) app.SMTP_FROM = config.smtp.from;
  }

  return [
    { path: join(repoRoot, "packages/database/.env"), updates: { DATABASE_URL: databaseUrl } },
    { path: join(repoRoot, "apps/web/.env"), updates: app },
  ];
}

/** Redacted, human-readable preview of what an env write WOULD do. */
export function describeEnvPlan(plan: EnvTargetPlan, existed: boolean, merge: EnvMergeResult): string[] {
  const lines: string[] = [`${plan.path} ${existed ? "(exists)" : "(new)"}`];
  for (const k of merge.applied) lines.push(`  + ${k}=${redactEnvValue(k, plan.updates[k] ?? "")}`);
  for (const k of merge.unchanged) lines.push(`  = ${k} (unchanged)`);
  for (const c of merge.conflicts) lines.push(`  ! ${c.key} ${c.note}`);
  return lines.map((l) => redact(l));
}

/** SHA-256 of a file's content (provenance / doctor diagnostics — not a secret). */
export function contentHash(text: string): string {
  return createHash("sha256").update(text, "utf8").digest("hex").slice(0, 12);
}
