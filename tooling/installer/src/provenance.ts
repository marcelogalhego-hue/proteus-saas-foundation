import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { INSTALLER_VERSION, PROTEUS_COMMIT, PROTEUS_RELEASE } from "./version.js";

/**
 * Provenance file (ADR-016 §29). `.proteus/instance.json` — advisory ONLY, never
 * trusted for idempotency decisions, NEVER contains a secret. `.proteus/` is
 * gitignored.
 */

export interface Provenance {
  proteusRelease: string;
  proteusCommit: string;
  installerVersion: string;
  installedAt: string;
  lastRunAt: string;
  node: string;
  environmentName: string;
  appUrl: string;
  databaseName: string | null;
  databaseHost: string | null;
  storageProvider: string;
  storageRoot: string;
  migrationsAppliedThrough: string | null;
  firstTenantBootstrapped: boolean;
}

export function provenancePath(repoRoot: string): string {
  return join(repoRoot, ".proteus", "instance.json");
}

export async function readProvenance(repoRoot: string): Promise<Provenance | null> {
  try {
    return JSON.parse(await readFile(provenancePath(repoRoot), "utf8")) as Provenance;
  } catch {
    return null;
  }
}

export async function writeProvenance(
  repoRoot: string,
  fields: Omit<Provenance, "proteusRelease" | "proteusCommit" | "installerVersion" | "installedAt" | "lastRunAt" | "node">,
): Promise<string> {
  const path = provenancePath(repoRoot);
  const now = new Date().toISOString();
  const prior = await readProvenance(repoRoot);
  const data: Provenance = {
    proteusRelease: PROTEUS_RELEASE,
    proteusCommit: PROTEUS_COMMIT,
    installerVersion: INSTALLER_VERSION,
    installedAt: prior?.installedAt ?? now,
    lastRunAt: now,
    node: process.version,
    ...fields,
  };
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o644 });
  return path;
}
