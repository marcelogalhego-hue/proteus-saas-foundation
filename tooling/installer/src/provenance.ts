import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

import { INSTALLER_BUILD_COMMIT, INSTALLER_BUILD_RELEASE, INSTALLER_VERSION } from "./version.js";

/**
 * Provenance — three distinct concepts, never conflated (ADR-016 §29, ADR-017
 * §10-§11):
 *
 *   A. SOURCE provenance   — `proteus.source.json` at the product root, written
 *      by `proteus create`, committed with the product. **Authoritative** record
 *      of the Proteus baseline the source tree came from. The installer READS
 *      it; it is never derived from installer constants.
 *   B. INSTALLER identity  — `INSTALLER_VERSION` (what `proteus --version`
 *      prints) + `INSTALLER_BUILD_*` (the Proteus release the installer package
 *      was cut at). An attribute of the tool, not of any product's source.
 *   C. RUNTIME provenance  — `.proteus/instance.json`, written by
 *      `proteus install`: how/when THIS instance was installed, embedding a COPY
 *      of (A) under `source` plus (B). Advisory only, gitignored, no secrets.
 *      It references source provenance; it does not replace `proteus.source.json`.
 */

/** Bumped 1 -> 2 when the top-level `proteusRelease`/`proteusCommit` (which were
 *  installer constants, not source provenance) moved into a `source` block. */
export const INSTANCE_SCHEMA_VERSION = 2;

export const SOURCE_PROVENANCE_FILE = "proteus.source.json";

export type ProvenanceOrigin = "source-file" | "git" | "unknown";

export interface SourceProvenance {
  proteusCommit: string | null;
  proteusRelease: string | null;
  proteusRef: string | null;
  templateManifestVersion: string | null;
  origin: ProvenanceOrigin;
}

export interface Provenance {
  schemaVersion: number;
  /** Installer/tool identity — NOT source provenance. */
  installerVersion: string;
  installerBuild: { release: string; commit: string };
  /** A copy of the product's source provenance. Authoritative record: `proteus.source.json`. */
  source: SourceProvenance;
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

export function sourceProvenancePath(repoRoot: string): string {
  return join(repoRoot, SOURCE_PROVENANCE_FILE);
}

export async function readProvenance(repoRoot: string): Promise<Provenance | null> {
  try {
    return JSON.parse(await readFile(provenancePath(repoRoot), "utf8")) as Provenance;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// source provenance — read proteus.source.json defensively (metadata, not config)
// ---------------------------------------------------------------------------

const SECRET_KEY_HINT = /(SECRET|PASSWORD|PASSWD|TOKEN|_KEY\b|APIKEY|API_KEY|DATABASE_URL|PGPASSWORD)/i;
const CRED_URL = /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@/i;

/** Reject a source-provenance object that carries anything secret-shaped. */
function secretFree(value: unknown, key = ""): boolean {
  if (SECRET_KEY_HINT.test(key)) return false;
  if (typeof value === "string") return !CRED_URL.test(value);
  if (value && typeof value === "object") {
    return Object.entries(value as Record<string, unknown>).every(([k, v]) => secretFree(v, k));
  }
  return true;
}

export interface ReadSourceResult {
  present: boolean;
  malformed: boolean;
  value: SourceProvenance | null;
}

/**
 * Read + validate `proteus.source.json`. Treated as untrusted METADATA: parsed
 * defensively, rejected (malformed) on a bad shape or any secret-shaped content.
 * A malformed file never yields invented provenance (ADR-017 §4).
 */
export async function readSourceProvenanceFile(repoRoot: string): Promise<ReadSourceResult> {
  let text: string;
  try {
    text = await readFile(sourceProvenancePath(repoRoot), "utf8");
  } catch {
    return { present: false, malformed: false, value: null };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { present: true, malformed: true, value: null };
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { present: true, malformed: true, value: null };
  }
  const o = parsed as Record<string, unknown>;
  const str = (k: string): string | null =>
    typeof o[k] === "string" && (o[k] as string).length > 0 ? (o[k] as string) : null;

  const kindOk = o.kind === undefined || o.kind === "proteus-source-provenance";
  const commit = str("proteusCommit");
  const commitOk = commit === null || /^[0-9a-f]{7,64}$/i.test(commit);
  if (!kindOk || !commitOk || !secretFree(o)) {
    return { present: true, malformed: true, value: null };
  }
  const tmv = o.templateManifestVersion;
  return {
    present: true,
    malformed: false,
    value: {
      proteusCommit: commit,
      proteusRelease: str("proteusRelease"),
      proteusRef: str("proteusRef"),
      templateManifestVersion:
        typeof tmv === "string" ? tmv : typeof tmv === "number" ? String(tmv) : null,
      origin: "source-file",
    },
  };
}

const UNKNOWN_SOURCE: SourceProvenance = {
  proteusCommit: null,
  proteusRelease: null,
  proteusRef: null,
  templateManifestVersion: null,
  origin: "unknown",
};

/** Live read-only Git provenance, via the same detector `proteus create` uses. */
async function liveGitSourceProvenance(repoRoot: string): Promise<SourceProvenance> {
  try {
    const coreUrl = new URL("../create-core.mjs", import.meta.url).href;
    const core = (await import(coreUrl)) as {
      detectProvenance(
        source: string,
        opts?: unknown,
      ): {
        proteusCommit: string | null;
        proteusRelease: string | null;
        proteusRef: string | null;
        provenanceSource: "git" | "unknown";
      };
    };
    const p = core.detectProvenance(repoRoot);
    return {
      proteusCommit: p.proteusCommit,
      proteusRelease: p.proteusRelease,
      proteusRef: p.proteusRef,
      templateManifestVersion: null,
      origin: p.provenanceSource === "git" ? "git" : "unknown",
    };
  } catch {
    return { ...UNKNOWN_SOURCE };
  }
}

export interface ResolvedSource extends SourceProvenance {
  warning: string | null;
}

/**
 * Resolve the Proteus SOURCE provenance for the tree at `repoRoot`, in order:
 *
 *   1. a valid `proteus.source.json`               → origin "source-file"
 *   2. present-but-malformed `proteus.source.json` → origin "unknown" + warning
 *      (never fall through / invent)
 *   3. no file, and this IS a raw Proteus source   → live read-only Git
 *      (root `package.json` name still "proteus-saas-foundation")
 *   4. no file, derived / renamed tree             → origin "unknown" + warning
 *      (live Git here would be the PRODUCT's history, not Proteus's)
 *
 * Installer build constants are NEVER used as a substitute.
 */
export async function resolveSourceProvenance(repoRoot: string): Promise<ResolvedSource> {
  const f = await readSourceProvenanceFile(repoRoot);
  if (f.present && f.malformed) {
    return {
      ...UNKNOWN_SOURCE,
      warning: `${SOURCE_PROVENANCE_FILE} is present but malformed — source provenance recorded as "unknown"`,
    };
  }
  if (f.value) return { ...f.value, warning: null };

  let rootName: string | null = null;
  try {
    rootName = (JSON.parse(await readFile(join(repoRoot, "package.json"), "utf8")) as { name?: string }).name ?? null;
  } catch {
    /* no root package.json */
  }
  if (rootName === "proteus-saas-foundation") {
    const g = await liveGitSourceProvenance(repoRoot);
    return { ...g, warning: null };
  }
  return {
    ...UNKNOWN_SOURCE,
    warning: `no ${SOURCE_PROVENANCE_FILE} and not a raw Proteus source tree — source provenance recorded as "unknown"`,
  };
}

// ---------------------------------------------------------------------------
// runtime provenance — .proteus/instance.json
// ---------------------------------------------------------------------------

type RuntimeFields = Omit<
  Provenance,
  "schemaVersion" | "installerVersion" | "installerBuild" | "source" | "installedAt" | "lastRunAt" | "node"
>;

export interface WriteProvenanceResult {
  path: string;
  source: ResolvedSource;
}

export async function writeProvenance(repoRoot: string, fields: RuntimeFields): Promise<WriteProvenanceResult> {
  const path = provenancePath(repoRoot);
  const now = new Date().toISOString();
  const prior = await readProvenance(repoRoot);
  const src = await resolveSourceProvenance(repoRoot);
  const data: Provenance = {
    schemaVersion: INSTANCE_SCHEMA_VERSION,
    installerVersion: INSTALLER_VERSION,
    installerBuild: { release: INSTALLER_BUILD_RELEASE, commit: INSTALLER_BUILD_COMMIT },
    source: {
      proteusCommit: src.proteusCommit,
      proteusRelease: src.proteusRelease,
      proteusRef: src.proteusRef,
      templateManifestVersion: src.templateManifestVersion,
      origin: src.origin,
    },
    installedAt: prior?.installedAt ?? now,
    lastRunAt: now,
    node: process.version,
    ...fields,
  };
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o644 });
  return { path, source: src };
}

export interface MarkFirstTenantBootstrappedResult {
  path: string;
  /** `false` when nothing was written — no instance record yet, or already `true`. */
  changed: boolean;
}

/**
 * ADVISORY ONLY (ADR-016 §28/§26) — after the standalone `workspace:create` /
 * `tenant:bootstrap` command succeeds (new-tenant provisioning, owner
 * recovery, or a confirmed no-op that already had valid OWNER access), flip
 * `firstTenantBootstrapped` to `true` in `.proteus/instance.json` if it isn't
 * already. This flag is NEVER read back to decide a database mutation — the
 * real database state (via `findTenantBootstrapState`) is always authoritative
 * for that; this only keeps the advisory record honest for humans/`doctor`.
 *
 * Never rewrites `proteus.source.json` (source provenance) and never
 * recomputes it here — it preserves whatever `source` block the runtime file
 * already recorded. No-ops (no file write) when there is no instance record
 * yet (`install` has not run) or the flag is already `true`.
 */
export async function markFirstTenantBootstrapped(repoRoot: string): Promise<MarkFirstTenantBootstrappedResult> {
  const path = provenancePath(repoRoot);
  const prior = await readProvenance(repoRoot);
  if (!prior || prior.firstTenantBootstrapped) {
    return { path, changed: false };
  }
  const data: Provenance = { ...prior, lastRunAt: new Date().toISOString(), firstTenantBootstrapped: true };
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(data, null, 2)}\n`, { mode: 0o644 });
  return { path, changed: true };
}
