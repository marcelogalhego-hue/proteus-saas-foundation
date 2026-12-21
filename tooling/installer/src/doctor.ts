import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";

import { parseProxyCompatMode } from "@proteus/config";

import { MIN_SECRET_LENGTH, validateAppUrl, validateInviteCooldownSeconds, validateInviteTtlHours } from "./config.js";
import type { InstallerDb } from "./db-installer.js";
import { parseEnv } from "./env.js";
import { type Check, type CheckLevel, isSupportedNodeVersion, NODE_MAJOR_MAX, NODE_MAJOR_MIN } from "./preflight.js";
import { PROTEUS_CORE_PERMISSION_IDS } from "./permissions.js";
import { inspectStorageRoot } from "./storage.js";
import {
  CYBERPANEL_MARKER_PATH,
  detectCyberPanel,
  ROOT_DOCTOR_STORAGE_NOTE,
  runningAsRoot,
  type GetUid,
  type PathExists,
} from "./platform.js";
import { migrateStatus, type SubprocessRunner } from "./prisma.js";
import { readProvenance, readSourceProvenanceFile, SOURCE_PROVENANCE_FILE } from "./provenance.js";

/**
 * `proteus doctor` (ADR-016 §30). READ-ONLY: never migrates, generates, writes
 * env, changes the DB, syncs permissions, creates dirs, sends mail, or restarts
 * anything. Every check yields PASS / WARN / FAIL + an actionable message.
 * Exit non-zero only when a FAIL exists. `--json` supported by the caller.
 */

/** Proteus Test Database Safety / Isolation v1 (ADR-026) — the read-only subset `doctor` needs. Structurally identical to `commands.ts`'s `TestDbSafety` (not imported, to avoid a cycle with `cmdDoctor`). */
export interface TestDbSafety {
  databaseIdentitiesOverlap(a: string, b: string): boolean;
  readTestDatabaseMarker(url: string): Promise<{ present: boolean; label?: string; stampedAt?: string }>;
  readConnectedIdentity(url: string): Promise<{ server: string | null; port: number | null; database: string }>;
}

export interface DoctorDeps {
  repoRoot: string;
  runner: SubprocessRunner;
  installerDb?: InstallerDb; // omitted => DB checks are SKIP/WARN only
  /** Omitted => test-database checks are skipped entirely (used only when the caller could not even load the module — never happens for the real CLI). */
  testDbSafety?: TestDbSafety;
  nodeVersion?: string;
  pnpmVersion?: string | null;
  now?: () => Date;
  /** Injectable for tests; defaults to `process.getuid`. */
  getuid?: GetUid;
  /** Injectable for tests; defaults to a real `fs.stat` check. */
  pathExists?: PathExists;
}

export interface DoctorReport {
  checks: Check[];
  ok: boolean; // no FAIL
}

function worst(a: CheckLevel, b: CheckLevel): CheckLevel {
  const rank = { PASS: 0, WARN: 1, FAIL: 2 } as const;
  return rank[a] >= rank[b] ? a : b;
}

export async function runDoctor(deps: DoctorDeps): Promise<DoctorReport> {
  const checks: Check[] = [];
  const add = (name: string, level: CheckLevel, message: string): void => {
    checks.push({ name, level, message });
  };

  // node / pnpm
  const nv = (deps.nodeVersion ?? process.version).replace(/^v/, "");
  add("node", isSupportedNodeVersion(nv) ? "PASS" : "FAIL", `Node ${nv} (need ${NODE_MAJOR_MIN} to ${NODE_MAJOR_MAX})`);
  add("pnpm", deps.pnpmVersion === null ? "FAIL" : "PASS", deps.pnpmVersion ? `pnpm ${deps.pnpmVersion}` : "pnpm detected");

  // workspace
  for (const rel of ["pnpm-workspace.yaml", "pnpm-lock.yaml"]) {
    try {
      await stat(join(deps.repoRoot, rel));
      add(`workspace:${rel}`, "PASS", `found ${rel}`);
    } catch {
      add(`workspace:${rel}`, "FAIL", `missing ${rel}`);
    }
  }

  // env files + parsed values
  const dbEnvPath = join(deps.repoRoot, "packages/database/.env");
  const appEnvPath = join(deps.repoRoot, "apps/web/.env");
  let appEnv = new Map<string, string>();
  let dbEnv = new Map<string, string>();
  try {
    appEnv = parseEnv(await readFile(appEnvPath, "utf8"));
    add("env:app", "PASS", "apps/web/.env present");
  } catch {
    add("env:app", "FAIL", "apps/web/.env missing — run `proteus install`.");
  }
  try {
    dbEnv = parseEnv(await readFile(dbEnvPath, "utf8"));
    add("env:db", dbEnv.has("DATABASE_URL") ? "PASS" : "FAIL", dbEnv.has("DATABASE_URL") ? "packages/database/.env has DATABASE_URL" : "packages/database/.env missing DATABASE_URL");
  } catch {
    add("env:db", "FAIL", "packages/database/.env missing.");
  }

  const secret = appEnv.get("BETTER_AUTH_SECRET") ?? "";
  add("BETTER_AUTH_SECRET", secret.length >= MIN_SECRET_LENGTH ? "PASS" : "FAIL", secret.length >= MIN_SECRET_LENGTH ? "length OK" : `set and >= ${MIN_SECRET_LENGTH} chars required`);

  const authUrl = appEnv.get("BETTER_AUTH_URL") ?? "";
  const urlRes = authUrl ? validateAppUrl(authUrl) : { ok: false as const, error: "BETTER_AUTH_URL not set" };
  add("BETTER_AUTH_URL", urlRes.ok ? "PASS" : "FAIL", urlRes.ok ? urlRes.value : urlRes.error);

  add("DATABASE_URL", (appEnv.get("DATABASE_URL") ?? "").startsWith("postgres") ? "PASS" : "FAIL", "app env DATABASE_URL");

  // storage
  const storageRoot = appEnv.get("PROTEUS_STORAGE_LOCAL_ROOT") ?? "";
  if (!storageRoot) add("storage", "FAIL", "PROTEUS_STORAGE_LOCAL_ROOT not set");
  else if (!storageRoot.startsWith("/")) add("storage", "FAIL", "PROTEUS_STORAGE_LOCAL_ROOT must be absolute");
  else {
    const st = await inspectStorageRoot(storageRoot);
    const asRoot = runningAsRoot(deps.getuid);
    if (!st.exists) add("storage", "WARN", `${storageRoot} does not exist yet`);
    else if (!st.writable) add("storage", "FAIL", `${storageRoot} is not writable`);
    else if (st.worldWritable) add("storage", "WARN", `${storageRoot} is world-writable`);
    else if (asRoot) add("storage", "WARN", `${storageRoot} — ${ROOT_DOCTOR_STORAGE_NOTE}`);
    else add("storage", "PASS", `${storageRoot} OK`);
  }

  // mail structural
  if (appEnv.has("SMTP_HOST")) {
    add("mail", appEnv.get("SMTP_FROM") ? "PASS" : "FAIL", appEnv.get("SMTP_FROM") ? "SMTP_HOST + SMTP_FROM set" : "SMTP_HOST set but SMTP_FROM missing");
  } else {
    add("mail", "WARN", "no SMTP configured (dev-capture in non-prod, fail-loud in production)");
  }

  // reverse-proxy compatibility (ADR-009) — CyberPanel-specific and silent
  // otherwise: an operator on any other proxy must see no check and no noise.
  if (await detectCyberPanel(deps.pathExists)) {
    let mode: ReturnType<typeof parseProxyCompatMode> = null;
    try {
      mode = parseProxyCompatMode(appEnv.get("PROTEUS_PROXY_COMPAT"));
    } catch {
      mode = null; // an unrecognized value fails loudly at app startup already; here it just isn't the expected mode
    }
    if (mode === "cyberpanel-ols") {
      add("proxy-compat", "PASS", `CyberPanel detected (${CYBERPANEL_MARKER_PATH}) and PROTEUS_PROXY_COMPAT=cyberpanel-ols is set`);
    } else {
      add(
        "proxy-compat",
        "WARN",
        `CyberPanel detected (${CYBERPANEL_MARKER_PATH}) but PROTEUS_PROXY_COMPAT is not set to "cyberpanel-ols". ` +
          "CyberPanel's OpenLiteSpeed integration duplicates the browser's Origin header, which can break sign-in. " +
          "Set PROTEUS_PROXY_COMPAT=cyberpanel-ols in apps/web/.env (see docs/PROXY_COMPATIBILITY.md).",
      );
    }
  }

  // invites config
  try {
    if (appEnv.has("PROTEUS_INVITE_TTL_HOURS")) validateInviteTtlHours(Number(appEnv.get("PROTEUS_INVITE_TTL_HOURS")));
    if (appEnv.has("PROTEUS_INVITE_RESEND_COOLDOWN_SECONDS")) validateInviteCooldownSeconds(Number(appEnv.get("PROTEUS_INVITE_RESEND_COOLDOWN_SECONDS")));
    add("invites", "PASS", "invite config in range (or defaulted)");
  } catch (e) {
    add("invites", "FAIL", (e as Error).message);
  }

  // migrations (read-only)
  const ms = await migrateStatus(deps.runner, deps.repoRoot, { ...process.env });
  add(
    "migrations",
    ms.status === "up-to-date" ? "PASS" : ms.status === "pending" ? "WARN" : "FAIL",
    ms.status === "up-to-date" ? "schema up to date" : ms.status === "pending" ? "pending migrations — run `proteus install`" : `migrate status: ${ms.status}`,
  );

  // DB-backed checks (only if a client is available)
  if (deps.installerDb) {
    try {
      add("db:ping", (await deps.installerDb.pingDatabase()) ? "PASS" : "FAIL", "SELECT 1 round-trip");
      const cat = await deps.installerDb.readAllPermissionDefinitions();
      const active = new Set(cat.filter((r) => r.active).map((r) => r.id));
      const missing = PROTEUS_CORE_PERMISSION_IDS.filter((id) => !active.has(id));
      add("permissions", missing.length === 0 ? "PASS" : "WARN", missing.length === 0 ? "Proteus core permissions active" : `missing/inactive: ${missing.join(", ")} — run \`proteus permissions:sync\``);
      const mg = await deps.installerDb.readAppliedMigrations();
      add("prisma-client", "PASS", `client usable — latest migration ${mg.latest ?? "(none)"}`);
    } catch (e) {
      add("db:ping", "FAIL", `database check failed: ${(e as Error).message}`);
    }
  } else {
    add("db:ping", "WARN", "skipped (no Prisma client available in this context)");
  }

  // Test database readiness (ADR-026). Absent TEST_DATABASE_URL is a WARN
  // (optional infrastructure not yet configured — a healthy runtime
  // installation is not otherwise degraded by it); a CONFIGURED test target
  // that overlaps the runtime database, or that is missing/invalid its
  // marker, is a hard FAIL for test readiness — an active misconfiguration,
  // not merely "not configured".
  const testDatabaseUrl = dbEnv.get("TEST_DATABASE_URL") || undefined;
  const runtimeDatabaseUrl = dbEnv.get("DATABASE_URL") || undefined;
  if (!testDatabaseUrl) {
    add("test-db", "WARN", "TEST_DATABASE_URL not configured — database-writing tests are unavailable. Run `proteus test-db:init`.");
  } else if (!deps.testDbSafety) {
    add("test-db", "WARN", "skipped (test-database safety module unavailable in this context)");
  } else {
    try {
      if (runtimeDatabaseUrl && deps.testDbSafety.databaseIdentitiesOverlap(testDatabaseUrl, runtimeDatabaseUrl)) {
        add("test-db", "FAIL", "TEST_DATABASE_URL resolves to the same database as DATABASE_URL (host/port/database match) — refusing to treat the runtime database as a test database.");
      } else {
        const marker = await deps.testDbSafety.readTestDatabaseMarker(testDatabaseUrl);
        if (!marker.present) {
          add("test-db", "FAIL", "TEST_DATABASE_URL's database is not stamped as a Proteus test database — run `proteus test-db:init`.");
        } else {
          let connectedOverlap = false;
          if (runtimeDatabaseUrl) {
            const [t, r] = await Promise.all([
              deps.testDbSafety.readConnectedIdentity(testDatabaseUrl),
              deps.testDbSafety.readConnectedIdentity(runtimeDatabaseUrl),
            ]);
            connectedOverlap = t.server !== null && t.server === r.server && t.port === r.port && t.database === r.database;
          }
          if (connectedOverlap) {
            add("test-db", "FAIL", "TEST_DATABASE_URL and DATABASE_URL connect to the SAME physical PostgreSQL database (confirmed at the connection level, e.g. `localhost` vs `127.0.0.1`).");
          } else {
            add("test-db", "PASS", `isolated and marked test database (stamped ${marker.stampedAt ?? "unknown time"})`);
          }
        }
      }
    } catch (e) {
      add("test-db", "FAIL", `test database check failed: ${(e as Error).message}`);
    }
  }

  // provenance — READ-ONLY. Distinguishes: source provenance (proteus.source.json,
  // authoritative), installer identity, and runtime provenance (.proteus/instance.json).
  const prov = await readProvenance(deps.repoRoot);
  const srcFile = await readSourceProvenanceFile(deps.repoRoot);
  if (!prov) {
    add("provenance", "WARN", "no .proteus/instance.json (advisory only) — run `proteus install`");
  } else if (!prov.source) {
    add("provenance", "WARN", `legacy .proteus/instance.json (schemaVersion ${prov.schemaVersion ?? 1}) — re-run \`proteus install\` to refresh`);
  } else {
    const s = prov.source;
    const desc =
      `installer ${prov.installerVersion ?? "?"}; source ${s.origin} ` +
      `${s.proteusCommit ?? "(unknown)"}${s.proteusRelease ? ` (${s.proteusRelease})` : ""}` +
      ` — installed ${prov.installedAt}`;
    if (srcFile.present && srcFile.malformed) {
      add("provenance", "WARN", `${SOURCE_PROVENANCE_FILE} is malformed; ${desc}`);
    } else if (
      srcFile.value?.proteusCommit &&
      s.proteusCommit &&
      srcFile.value.proteusCommit !== s.proteusCommit
    ) {
      add(
        "provenance",
        "WARN",
        `runtime source provenance (${s.proteusCommit}) differs from ${SOURCE_PROVENANCE_FILE} (${srcFile.value.proteusCommit}) — re-run \`proteus install\``,
      );
    } else {
      add("provenance", "PASS", desc);
    }
  }

  const ok = !checks.some((c) => c.level === "FAIL");
  void worst;
  return { checks, ok };
}
