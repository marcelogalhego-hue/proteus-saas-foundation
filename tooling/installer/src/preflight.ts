import { access, stat } from "node:fs/promises";
import { constants as FS } from "node:fs";
import { join } from "node:path";

import { validateAppUrl } from "./config.js";

/**
 * Read-only preflight checks (ADR-016 §7). No system-package installation, no
 * remediation. Fails with actionable messages BEFORE any mutation.
 */

export type CheckLevel = "PASS" | "WARN" | "FAIL";

export interface Check {
  name: string;
  level: CheckLevel;
  message: string;
}

const NODE_MAJOR_MIN = 20;
const NODE_MAJOR_MAX = 20;

export interface PreflightInput {
  repoRoot: string;
  appUrl?: string;
  storageRootValidated?: string; // already shape-validated by config
  nodeVersion?: string;
  pnpmVersion?: string | null;
}

export async function preflight(input: PreflightInput): Promise<Check[]> {
  const checks: Check[] = [];
  const add = (name: string, level: CheckLevel, message: string): void => {
    checks.push({ name, level, message });
  };

  // Node
  const nv = (input.nodeVersion ?? process.version).replace(/^v/, "");
  const major = Number(nv.split(".")[0]);
  if (!Number.isInteger(major) || major < NODE_MAJOR_MIN || major > NODE_MAJOR_MAX) {
    add(
      "node",
      "FAIL",
      `Node ${nv} is not supported. This Proteus version needs Node ${NODE_MAJOR_MIN}.x. ` +
        `Install it (e.g. with nvm: \`nvm install ${NODE_MAJOR_MIN} && nvm use ${NODE_MAJOR_MIN}\`, or from https://nodejs.org/), ` +
        `then re-run. Nothing was changed.`,
    );
  } else {
    add("node", "PASS", `Node ${nv}`);
  }

  // pnpm
  if (input.pnpmVersion === null) {
    add("pnpm", "FAIL", "pnpm was not found. Install it with `npm install -g pnpm@10` (or enable corepack), then re-run.");
  } else {
    add("pnpm", "PASS", `pnpm ${input.pnpmVersion ?? "detected"}`);
  }

  // repo shape. `packages/database/prisma/schema` is the Prisma schema FOLDER
  // (multi-file layout — ADR-018); a `stat` on the directory is the equivalent
  // of the old single-file check.
  const mustExist: Array<[string, string]> = [
    ["pnpm-workspace.yaml", "repo root has no pnpm-workspace.yaml — run from a Proteus-derived repository."],
    ["package.json", "repo root has no package.json."],
    ["packages/database/prisma/schema", "packages/database Prisma schema not found."],
  ];
  for (const [rel, msg] of mustExist) {
    try {
      await stat(join(input.repoRoot, rel));
      add(`repo:${rel}`, "PASS", `found ${rel}`);
    } catch {
      add(`repo:${rel}`, "FAIL", msg);
    }
  }

  // env dirs writable
  for (const rel of ["packages/database", "apps/web"]) {
    try {
      await access(join(input.repoRoot, rel), FS.W_OK);
      add(`writable:${rel}`, "PASS", `${rel} is writable`);
    } catch {
      add(`writable:${rel}`, "FAIL", `${rel} is not writable — cannot write its .env.`);
    }
  }

  // app URL
  if (input.appUrl) {
    const r = validateAppUrl(input.appUrl);
    add("appUrl", r.ok ? "PASS" : "FAIL", r.ok ? `appUrl ${r.value}` : r.error);
  }

  // storage root parent
  if (input.storageRootValidated) {
    add("storageRoot", "PASS", `storageRoot shape OK: ${input.storageRootValidated}`);
  }

  return checks;
}

export function hasFail(checks: Check[]): boolean {
  return checks.some((c) => c.level === "FAIL");
}
