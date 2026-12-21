import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";

import {
  assembleConfig,
  validateEmail,
  type InstallConfig,
  type ParsedCli,
  type RawInput,
} from "./config.js";
import {
  applyModeA,
  applyTestDatabaseCreate,
  buildDatabaseUrl,
  planModeA,
  planTestDatabaseCreate,
  probeAdmin,
  probeConnectivity,
  realPgConnector,
  type ConnErrorKind,
  type PgConnector,
} from "./db.js";
import { deriveDefaults, type DerivedDefaults } from "./derive.js";
import { renderReview } from "./review.js";
import { realInstallerDb, systemContext, type InstallerDb } from "./db-installer.js";
import {
  backupEnv,
  describeEnvPlan,
  envTargets,
  mergeEnv,
  parseEnv,
  writeEnvAtomic,
} from "./env.js";
import { hasFail, preflight, type Check } from "./preflight.js";
import { buildPlan, planAborts, type DetectedState } from "./plan.js";
import {
  composeRegistryEntries,
  diffCatalog,
  loadProjectRegistry,
} from "./permissions.js";
import {
  defaultRunner,
  migrateDeploy,
  migrateStatus,
  prismaGenerate,
  type SubprocessRunner,
} from "./prisma.js";
import { createStorageRoot, inspectStorageRoot } from "./storage.js";
import { detectCyberPanel, ROOT_STORAGE_WARNING, runningAsRoot, type GetUid, type PathExists } from "./platform.js";
import { bootstrapFirstTenant } from "./tenant.js";
import { writeProvenance, markFirstTenantBootstrapped } from "./provenance.js";
import { generateBetterAuthSecret, generateDbPassword, newCorrelationId } from "./secrets.js";
import { maskEmail, redact } from "./redact.js";
import { runDoctor } from "./doctor.js";
import { INSTALLER_VERSION } from "./version.js";

/** Proteus Test Database Safety / Isolation v1 (ADR-026) — injectable seam over `@proteus/database/test-database-safety`, mirroring `InstallerDb`'s shape so `test-db:init` never runs real DB work in unit tests. */
export interface TestDbSafety {
  parseDatabaseIdentity(url: string, label: string): { host: string; port: string; database: string };
  databaseIdentitiesOverlap(a: string, b: string): boolean;
  readTestDatabaseMarker(url: string): Promise<{ present: boolean; label?: string; stampedAt?: string }>;
  readConnectedIdentity(url: string): Promise<{ server: string | null; port: number | null; database: string }>;
  assertTestDatabaseVerified(testUrl: string, runtimeUrl?: string): Promise<void>;
  stampTestDatabaseMarker(url: string): Promise<void>;
}

/** Lazily bind to the real `@proteus/database/test-database-safety` (same lazy-import discipline as `realInstallerDb`). */
export async function realTestDbSafety(): Promise<TestDbSafety> {
  return (await import("@proteus/database/test-database-safety")) as unknown as TestDbSafety;
}

export interface Env {
  repoRoot: string;
  argv: string[];
  env: NodeJS.ProcessEnv;
  out: (line: string) => void;
  err: (line: string) => void;
  // injectable seams (defaults = real)
  pg?: PgConnector;
  runner?: SubprocessRunner;
  installerDb?: () => Promise<InstallerDb>;
  testDbSafety?: () => Promise<TestDbSafety>;
  now?: () => Date;
  pnpmVersion?: () => Promise<string | null>;
  /** Injectable for tests; defaults to `process.getuid`. */
  getuid?: GetUid;
  /** Injectable for tests; defaults to a real `fs.stat` check. */
  pathExists?: PathExists;
}

const OK = 0;
const FAIL = 1;

function log(env: Env, line = ""): void {
  env.out(redact(line));
}

async function pathExists(p: string): Promise<boolean> {
  try {
    await stat(p);
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// install
// ---------------------------------------------------------------------------

export async function cmdInstall(env: Env, cli: ParsedCli): Promise<number> {
  const dryRun = cli.flags.dryRun;
  const nonInteractive = cli.flags.nonInteractive;
  const advanced = cli.flags.advanced;
  const pg = env.pg ?? realPgConnector();
  const runner = env.runner ?? defaultRunner;

  // ---- defaults from `proteus create` --------------------------------
  const derived = await deriveDefaults(env.repoRoot, env.env);
  const cyberPanelDetected = await detectCyberPanel(env.pathExists);

  // ---- collect --------------------------------------------------------
  let raw: RawInput = { ...cli.raw };
  if (dryRun) raw = applyDerived(raw, derived); // a preview should not interrogate
  if (!nonInteractive) {
    const { collectInteractive, realPromptIO } = await import("./prompts.js");
    const io = await realPromptIO();
    try {
      raw = await collectInteractive(io, raw, { advanced, derived, cyberPanelDetected });
    } finally {
      io.close();
    }
  } else if (cyberPanelDetected && !raw.enableCyberPanelCompat) {
    // No prompt is possible here — ADR-009 stays opt-in (never silently
    // enabled). `proteus doctor` also WARNs on this after install.
    log(
      env,
      "note: CyberPanel detected (/usr/local/CyberCP). Pass --enable-cyberpanel-compat to enable Proteus's " +
        "duplicate-Origin compatibility fix (PROTEUS_PROXY_COMPAT=cyberpanel-ols), or see `proteus doctor`.",
    );
  }
  raw = applyDerived(raw, derived);

  const assembled = assembleConfig(raw, env.env, env.repoRoot);
  if (!assembled.config) {
    log(env, "\nSome settings are missing or not valid:\n");
    for (const e of assembled.errors) log(env, `  • ${e}`);
    log(env, "\nSafe to re-run: yes — nothing was changed.");
    return FAIL;
  }
  const config = assembled.config;
  const appName = config.appName ?? derived.projectName ?? safeHost(config.appUrl);

  // ---- checks (read-only) -------------------------------------------
  const pnpmV = env.pnpmVersion ? await env.pnpmVersion() : "detected";
  const pf = await preflight({
    repoRoot: env.repoRoot,
    appUrl: config.appUrl,
    storageRootValidated: config.storageRoot,
    pnpmVersion: pnpmV,
  });
  printChecks(env, "Checks", pf);
  if (hasFail(pf)) {
    log(env, "\nSome checks failed. Fix the items marked FAIL above, then re-run.");
    log(env, "Safe to re-run: yes — nothing was changed.");
    return FAIL;
  }

  // ---- detect state + pre-mutation database checks -----------------
  const detected = await detectState(env, config, pg, runner);
  if (detected.dbError && !dryRun) {
    // A real run stops before any mutation. A dry run keeps going so the
    // operator still gets the preview (the database may not be up yet).
    log(env, `\n${detected.dbError}`);
    return FAIL;
  }

  // ---- plan + Review ------------------------------------------------
  const plan = buildPlan(config, detected, cli.flags.update);
  const abort = planAborts(plan);
  for (const l of renderReview({ appName, config, detected, plan, dryRun })) log(env, l);
  if (detected.dbError && dryRun) {
    log(env, `\nNote — the database check did not pass:\n${detected.dbError}`);
  }
  if (abort) {
    log(env, `\nThis cannot proceed: ${humanAbort(abort, config)}`);
    log(env, "Safe to re-run: yes, after you fix the above. Nothing was changed.");
  }

  if (dryRun) {
    log(env, "\nDry run — no changes will be made.");
    log(
      env,
      "(A dry run may compile the installer once and read your database read-only. It never creates, migrates, writes, or sends anything.)",
    );
    if (advanced) await dryRunReport(env, config, detected, pg);
    return abort ? FAIL : OK;
  }
  if (abort) return FAIL;

  // ---- single consent --------------------------------------------
  let consent = cli.flags.yes;
  if (!consent) {
    if (nonInteractive) {
      const missingGate = plan.find(
        (s) => s.decision === "confirm" && s.gateFlag && !gateGranted(cli, s.gateFlag),
      );
      if (missingGate) {
        log(env, `\nThis needs approval in non-interactive mode: pass ${missingGate.gateFlag} (or --yes).`);
        log(env, "Nothing was changed.");
        return FAIL;
      }
      consent = true;
    } else {
      const { realPromptIO } = await import("./prompts.js");
      const io = await realPromptIO();
      try {
        consent = await io.confirm("\nProceed?");
      } finally {
        io.close();
      }
      if (!consent) {
        log(env, "Cancelled — nothing was changed.");
        return OK;
      }
    }
  }

  const correlationId = newCorrelationId();
  const completed: string[] = [];
  const secret = config.betterAuthSecret ?? generateBetterAuthSecret();

  try {
    log(env, "");
    // ---- database + application configuration --------------------
    let databaseUrl: string;
    if (config.db.mode === "create") {
      const modePlan = await planModeA(pg, config.db);
      for (const w of modePlan.warnings) log(env, `  note: ${w}`);
      const pw = modePlan.createRole ? generateDbPassword() : undefined;
      if (modePlan.createRole || modePlan.createDatabase) {
        await applyModeA(pg, config.db, modePlan, pw ?? "");
        completed.push("created the application database / login");
        log(env, "  ✓ application database and login ready");
      }
      if (pw) {
        databaseUrl = buildDatabaseUrl({
          user: config.db.role,
          password: pw,
          host: config.db.host,
          port: config.db.port,
          name: config.db.name,
          sslmode: config.db.sslmode,
        });
        // Persist the generated password IMMEDIATELY (0600 env files) so a
        // failure in a later step never loses it — a re-run reads it back.
        await writeEnvFiles(env, config, databaseUrl, secret, completed);
      } else {
        // Role pre-exists (a previous run created it, or the operator did).
        const known = await readDatabaseUrlFromEnv(env.repoRoot);
        if (known && known.includes(`/${config.db.name}`)) {
          databaseUrl = known;
          log(env, "  ✓ reusing the connection saved by a previous run");
        } else {
          throw new StepError(
            "database",
            `the PostgreSQL application login "${config.db.role}" already exists, but Proteus does not have ` +
              "the password it needs to continue (a previous attempt created the login, then stopped before " +
              "the password was saved).\n" +
              "  What to do next:\n" +
              `    1. Recover or reset the password for the existing "${config.db.role}" login\n` +
              "       (your PostgreSQL admin can set a new one), then run install again and choose\n" +
              "       \"use a database you already created\", entering that login and password.\n" +
              "    2. Or, if you have another way to reach this database with a known login,\n" +
              "       use that with \"use a database you already created\".\n" +
              `  Advanced / destructive alternative: if you have verified that the "${config.db.role}" login is\n` +
              "  disposable and nothing depends on it, a PostgreSQL admin may remove it and re-run install.\n" +
              "  Proteus will NOT change or remove the login itself.\n" +
              "  Safe to re-run: yes, once the login's password is known (or the login has been removed by an admin).",
          );
        }
      }
    } else {
      const rep = await probeConnectivity(pg, config.db.databaseUrl);
      if (!rep.reachable) {
        throw new StepError("database", connErrorMessageFor(rep.errorKind ?? "unknown", "your database", "database"));
      }
      if (rep.classification === "foreign") {
        throw new StepError("database", "the database you pointed at already contains data that is not a Proteus install.");
      }
      if (rep.isSuperuser) log(env, "  note: the application login is a PostgreSQL superuser — a least-privilege login is safer.");
      if (!rep.canCreateInPublic) log(env, "  note: the application login may not be able to change the database structure unless it owns the database.");
      databaseUrl = config.db.databaseUrl;
      completed.push("checked the database connection");
    }

    // env write (idempotent; Mode A above already wrote DATABASE_URL)
    await writeEnvFiles(env, config, databaseUrl, secret, completed);
    log(env, "  ✓ application configuration written");

    // Make DATABASE_URL available to THIS process, not just to the .env file
    // and subprocess `runEnv` below. `@proteus/database`'s Prisma client is
    // instantiated lazily from `process.env.DATABASE_URL` with no explicit
    // datasource override, so every in-process, Prisma-backed call the rest
    // of this command makes (permission registry sync, `readAppliedMigrations`,
    // `bootstrapFirstTenant`'s owner lookup — all reached via `installerDb`)
    // needs it set here. `env.env` IS `process.env` by reference in the real
    // CLI (see `cli.ts`), so this assignment actually takes effect for a real
    // run; in tests `env.env` is an isolated mock object, so it has no
    // observable side effect outside the test.
    env.env.DATABASE_URL = databaseUrl;

    // ---- database structure --------------------------------------
    const runEnv = { ...env.env, DATABASE_URL: databaseUrl };
    const ms = await migrateStatus(runner, env.repoRoot, runEnv);
    if (ms.status === "drift-or-failed") {
      throw new StepError(
        "migrate",
        "the database structure is in an inconsistent state from a previous attempt and needs to be resolved by hand before Proteus can continue.\n" +
          "  What to do next: inspect the database, or start from an empty one, then re-run.\n" +
          "  Safe to re-run: yes, once the database is consistent.",
      );
    }
    if (ms.status === "up-to-date") {
      log(env, "  ✓ database structure already current");
    } else {
      const dep = await migrateDeploy(runner, env.repoRoot, runEnv);
      if (!dep.ok) {
        throw new StepError(
          "migrate",
          `the database structure could not be set up.\n${indentRedact(dep.raw)}\n` +
            "  What to do next: fix the cause shown above, then re-run. Nothing partial was left behind.\n" +
            "  Safe to re-run: yes.",
        );
      }
      completed.push("set up the database structure");
      log(env, "  ✓ database structure set up");
    }

    // ---- data layer ------------------------------------------------
    if (cli.flags.skipGenerate) {
      log(env, "  · data layer step skipped (--skip-generate)");
    } else {
      const gen = await prismaGenerate(runner, env.repoRoot, runEnv);
      if (!gen.ok) {
        throw new StepError(
          "generate",
          `the application's data layer could not be prepared.\n${indentRedact(gen.raw)}\n` +
            "  What to do next: fix the cause shown above, then re-run.\n" +
            "  Safe to re-run: yes.",
        );
      }
      completed.push("prepared the data layer");
      log(env, "  ✓ data layer prepared");
    }

    // ---- permission catalogue -----------------------------------
    const db = await (env.installerDb ?? realInstallerDb)();
    const productLists = [await loadProjectRegistry(config.registryPath ?? (await defaultRegistryPath(env.repoRoot)))];
    const entries = composeRegistryEntries(productLists);
    const sync = await db.runPermissionRegistrySync(entries, systemContext("install: permission registry sync", correlationId));
    completed.push("loaded the permission catalogue");
    log(env, `  ✓ permission catalogue loaded (+${sync.added}/${sync.reactivated}/${sync.deactivated}/${sync.unchanged})`);

    // ---- file storage -----------------------------------------
    const st = await inspectStorageRoot(config.storageRoot);
    if (!st.exists) {
      if (!st.parentWritable) {
        throw new StepError(
          "storage",
          `the folder for uploaded files could not be created because its parent folder is not writable:\n      ${config.storageRoot}\n` +
            "  What to do next: choose a writable location (or fix folder ownership), then re-run.\n" +
            "  Safe to re-run: yes.",
        );
      }
      await createStorageRoot(config.storageRoot);
      completed.push("created the file-storage folder");
      log(env, `  ✓ file-storage folder created`);
    } else if (!st.writable) {
      throw new StepError(
        "storage",
        `the file-storage folder exists but Proteus cannot write to it:\n      ${config.storageRoot}\n` +
          "  What to do next: fix its ownership/permissions so this user (and later the app's runtime user) can write, then re-run.\n" +
          "  Safe to re-run: yes.",
      );
    } else {
      log(env, `  ✓ file-storage folder ready`);
    }
    if (runningAsRoot(env.getuid)) {
      log(env, `  note: ${ROOT_STORAGE_WARNING}`);
    }

    // ---- mail ------------------------------------------------
    log(
      env,
      config.smtp.skip
        ? "  · email not configured (captured locally outside production; in production, email-dependent actions will fail until you set it up)"
        : "  ✓ email settings look consistent (not tested — send a message from the running app)",
    );

    // ---- first workspace / owner --------------------------
    // No `confirmOwnerBootstrap` here: ADR-016 §31 is ONE consent for the
    // whole run (the Review screen's "Proceed?", or the non-interactive gate
    // flags / `--yes`) — case C (an ownerless tenant) proceeds on that same
    // consent, never a second mid-run prompt.
    let firstTenantBootstrapped = false;
    if (config.bootstrapTenant) {
      const outcome = await bootstrapFirstTenant(config.bootstrapTenant, {
        db,
        ctx: systemContext("install: first tenant / OWNER bootstrap", correlationId),
      });
      if (outcome.kind === "failed" || outcome.kind === "conflict") {
        log(env, `  · first workspace not created — ${outcome.reason}`);
        if (outcome.kind === "failed") {
          log(env, "    (run `pnpm proteus workspace:create` once that person has signed up and verified their email)");
        }
      } else {
        // provisioned / owner-bootstrapped / noop — a no-op still CONFIRMS the
        // workspace already has valid OWNER access, so the advisory flag
        // reflects reality either way (ADR-016 §26/§28).
        firstTenantBootstrapped = true;
        completed.push(`first workspace: ${outcome.kind}`);
        log(
          env,
          `  ✓ first workspace ${outcome.kind === "noop" ? "already set up (OWNER access confirmed, nothing changed)" : "created"}`,
        );
      }
    }

    // ---- record installation details --------------------
    const applied = await db.readAppliedMigrations().catch(() => ({ latest: null }));
    const prov = await writeProvenance(env.repoRoot, {
      environmentName: config.environmentName,
      appUrl: config.appUrl,
      databaseName: config.db.mode === "create" ? config.db.name : null,
      databaseHost: config.db.mode === "create" ? `${config.db.host}:${config.db.port}` : hostOf(databaseUrl),
      storageProvider: "local",
      storageRoot: config.storageRoot,
      migrationsAppliedThrough: applied.latest,
      firstTenantBootstrapped,
    });
    if (prov.source.warning) log(env, `  note: ${prov.source.warning}`);
    completed.push("recorded installation details");

    // ---- health check ---------------------------
    const report = await runDoctor({ repoRoot: env.repoRoot, runner, installerDb: db, pnpmVersion: pnpmV, getuid: env.getuid, pathExists: env.pathExists });

    // ---- summary (no secrets) --------------
    log(env, "\n✓ Installation complete.\n");
    log(env, `  Application   ${appName} — ${config.appUrl}`);
    log(env, `  Database      ${config.db.mode === "create" ? `${config.db.name} at ${config.db.host}:${config.db.port}` : safeHost(hostOf(databaseUrl))}`);
    log(env, `  File storage  ${config.storageRoot}`);
    log(env, `  Workspace     ${firstTenantBootstrapped ? config.bootstrapTenant?.slug : "not created yet — `pnpm proteus workspace:create`"}`);
    log(env, "");
    log(env, "  Next: start / deploy the application (see docs/INSTALL.md), then `pnpm proteus doctor`.");
    if (config.db.mode === "create") {
      log(env, "  You may now remove the temporary PostgreSQL admin login if you no longer need it.");
    }
    if (!report.ok) {
      log(env, "\n  `proteus doctor` reports issues — run it to see details.");
    }
    return report.ok ? OK : FAIL;
  } catch (e) {
    const se = e instanceof StepError ? e : new StepError("unknown", (e as Error).message);
    log(env, `\n✗ Could not finish: ${redact(se.message)}`);
    if (completed.length) {
      log(env, "\nWhat was done before this point (nothing was rolled back):");
      for (const c of completed) log(env, `  • ${c}`);
      log(env, "\nRe-run `pnpm proteus install` to continue from here.");
    }
    return FAIL;
  }
}

// ---------------------------------------------------------------------------
// install helpers
// ---------------------------------------------------------------------------

function safeHost(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return url;
  }
}

function indentRedact(raw: string): string {
  return redact(raw)
    .split("\n")
    .map((l) => `      ${l}`)
    .join("\n");
}

/** Fill in still-undefined RawInput fields from derived project defaults. */
export function applyDerived(raw: RawInput, d: DerivedDefaults): RawInput {
  const r: RawInput = { ...raw };
  r.appName ??= d.projectName;
  r.environmentName ??= d.environmentName;
  r.defaultLocale ??= d.defaultLocale;
  r.storageRoot ??= d.storageRoot;
  r.dbHost ??= d.dbHost;
  r.dbPort ??= d.dbPort;
  if (r.createDatabase) {
    r.dbName ??= d.appDatabaseName;
    r.dbRole ??= d.appDatabaseRole;
    r.adminUser ??= d.bootstrapDatabaseRole;
  } else if (r.dbUser || r.dbName || r.dbPassword) {
    // only when the operator is clearly using the split-field form
    r.dbName ??= d.appDatabaseName;
    r.dbUser ??= d.appDatabaseRole;
  }
  if (r.bootstrapOwnerEmail) {
    r.bootstrapName ??= d.workspaceName;
    r.bootstrapSlug ??= d.workspaceSlug;
  }
  return r;
}

function humanAbort(step: { id: string; message: string }, config: InstallConfig): string {
  switch (step.id) {
    case "database":
      return "the database Proteus was pointed at already contains data that is not a Proteus install. Point Proteus at an empty database, or one it set up before.";
    case "env":
      return "this project is already configured. Re-run with `--update` to fill in only missing settings.";
    case "migrate":
      return "the database structure is in an inconsistent state from a previous attempt and needs to be resolved by hand first.";
    case "storage":
      return `the folder for uploaded files cannot be created because its parent is not writable: ${config.storageRoot}`;
    default:
      return step.message;
  }
}

async function readDatabaseUrlFromEnv(repoRoot: string): Promise<string | undefined> {
  try {
    const text = await readFile(join(repoRoot, "packages/database/.env"), "utf8");
    return parseEnv(text).get("DATABASE_URL") || undefined;
  } catch {
    return undefined;
  }
}

async function readTestDatabaseUrlFromEnv(repoRoot: string): Promise<string | undefined> {
  try {
    const text = await readFile(join(repoRoot, "packages/database/.env"), "utf8");
    return parseEnv(text).get("TEST_DATABASE_URL") || undefined;
  } catch {
    return undefined;
  }
}

/**
 * Write the canonical env files (merge-missing-only, atomic, 0600, backup first).
 * Idempotent: keys already present are left as-is. Never overwrites an existing
 * `BETTER_AUTH_SECRET`.
 */
async function writeEnvFiles(
  env: Env,
  config: InstallConfig,
  databaseUrl: string,
  secret: string,
  completed: string[],
): Promise<void> {
  const targets = envTargets(config, env.repoRoot, databaseUrl, secret);
  for (const t of targets) {
    const existed = await pathExists(t.path);
    const existing = existed ? await readFile(t.path, "utf8") : "";
    const preSecret = parseEnv(existing).get("BETTER_AUTH_SECRET");
    if (preSecret && t.updates.BETTER_AUTH_SECRET) {
      t.updates = { ...t.updates, BETTER_AUTH_SECRET: preSecret };
    }
    const merge = mergeEnv(existing, t.updates);
    if (merge.applied.length === 0) continue;
    if (existed) await backupEnv(t.path);
    await writeEnvAtomic(t.path, merge.content);
    completed.push(`wrote configuration (${merge.applied.length} settings)`);
  }
}

class StepError extends Error {
  constructor(readonly step: string, message: string) {
    super(message);
    this.name = "StepError";
  }
}

function gateGranted(cli: ParsedCli, flag: string): boolean {
  if (cli.flags.yes) return true;
  const map: Record<string, boolean> = {
    "--create-database": cli.flags.createDatabase,
    "--write-env": cli.flags.writeEnv,
    "--run-migrations": cli.flags.runMigrations,
    "--create-storage-dir": cli.flags.createStorageDir,
    "--bootstrap-tenant": cli.flags.bootstrapTenant,
  };
  return map[flag] ?? false;
}

async function detectState(
  env: Env,
  config: InstallConfig,
  pg: PgConnector,
  runner: SubprocessRunner,
): Promise<DetectedState> {
  const d: DetectedState = {
    dbMode: config.db.mode,
    envDbExists: await pathExists(join(env.repoRoot, "packages/database/.env")),
    envAppExists: await pathExists(join(env.repoRoot, "apps/web/.env")),
    storageRootExists: false,
    storageRootWritable: false,
    storageParentWritable: false,
  };
  const st = await inspectStorageRoot(config.storageRoot);
  d.storageRootExists = st.exists;
  d.storageRootWritable = st.writable;
  d.storageParentWritable = st.parentWritable;

  try {
    if (config.db.mode === "create") {
      // pre-mutation: is the admin/bootstrap login usable, and can it create?
      const priv = await probeAdmin(pg, config.db.adminDatabaseUrl);
      if (!priv.reachable) {
        if (priv.errorKind === "role-missing") {
          const adminUser = adminUserOf(config.db.adminDatabaseUrl);
          d.dbError =
            `The installer/admin login "${adminUser}" does not exist yet in PostgreSQL.\n` +
            `  What to do next: create it once, as a PostgreSQL superuser:\n` +
            `      sudo -u postgres psql -c \\\n` +
            `        "CREATE ROLE ${adminUser} LOGIN PASSWORD '<choose a password>' CREATEDB CREATEROLE NOSUPERUSER;"\n` +
            `  Then re-run and give that login + password to Proteus.\n` +
            `  Safe to re-run: yes — nothing was changed.`;
          return d;
        }
        d.dbError = connErrorMessageFor(priv.errorKind ?? "unknown", "the database", "installer/admin");
        return d;
      }
      if (!priv.canCreateDb || !priv.canCreateRole) {
        const adminUser = adminUserOf(config.db.adminDatabaseUrl);
        d.dbError =
          `The installer/admin login "${adminUser}" cannot create databases and logins in PostgreSQL.\n` +
          `  What to do next: as a PostgreSQL superuser, either grant it:\n` +
          `      ALTER ROLE "${adminUser}" CREATEDB CREATEROLE;\n` +
          `  or create a dedicated one:\n` +
          `      CREATE ROLE "${config.db.role.replace(/_app$/, "")}_installer" LOGIN PASSWORD '<choose a password>' CREATEDB CREATEROLE NOSUPERUSER;\n` +
          `  Then re-run and use that login.\n` +
          `  Safe to re-run: yes — nothing was changed.`;
        return d;
      }
      const mp = await planModeA(pg, config.db);
      d.dbRoleExists = mp.roleExists;
      d.dbDatabaseExists = mp.databaseExists;
      if (mp.databaseExists) {
        const rep = await probeConnectivity(
          pg,
          config.db.adminDatabaseUrl.replace(/\/[^/?]+(\?|$)/, `/${config.db.name}$1`),
        );
        d.dbClassification = rep.classification;
      } else {
        d.dbClassification = "empty";
      }
    } else {
      const rep = await probeConnectivity(pg, config.db.databaseUrl);
      if (!rep.reachable) {
        d.dbError = connErrorMessageFor(rep.errorKind ?? "unknown", "your database", "database");
        return d;
      }
      d.dbClassification = rep.classification;
      const ms = await migrateStatus(runner, env.repoRoot, { ...env.env, DATABASE_URL: config.db.databaseUrl });
      d.migrateStatus = ms.status;
    }
  } catch {
    /* detection best-effort; the steps re-check with authority */
  }
  return d;
}

function connErrorMessageFor(kind: ConnErrorKind, who: string, credWord: string): string {
  switch (kind) {
    case "unreachable":
      return (
        `PostgreSQL is not reachable.\n` +
        `  What to do next: make sure PostgreSQL is running and this machine can reach it (host, port, firewall), then re-run.\n` +
        `  Safe to re-run: yes — nothing was changed.`
      );
    case "auth":
      return (
        `PostgreSQL refused the ${credWord} login (wrong username or password, or that login is not allowed from here).\n` +
        `  What to do next: check the ${credWord} username and password, then re-run.\n` +
        `  Safe to re-run: yes — nothing was changed.`
      );
    case "role-missing":
      return (
        `The ${credWord} login does not exist yet in PostgreSQL.\n` +
        `  What to do next: check the ${credWord} username, or create that login, then re-run.\n` +
        `  Safe to re-run: yes — nothing was changed.`
      );
    case "missing-db":
      return (
        `${who} does not exist yet.\n` +
        `  What to do next: choose "create a new database", or point Proteus at one that already exists.\n` +
        `  Safe to re-run: yes — nothing was changed.`
      );
    default:
      return `Proteus could not use the database connection.\n  What to do next: check the connection details, then re-run. Safe to re-run: yes.`;
  }
}

function adminUserOf(url: string): string {
  try {
    return decodeURIComponent(new URL(url).username) || "the admin login";
  } catch {
    return "the admin login";
  }
}

async function dryRunReport(env: Env, config: InstallConfig, detected: DetectedState, pg: PgConnector): Promise<void> {
  log(env, "\n[dry-run] env changes (redacted):");
  const targets = envTargets(config, env.repoRoot, "<DATABASE_URL>", "<BETTER_AUTH_SECRET>");
  for (const t of targets) {
    const existed = await pathExists(t.path);
    const existing = existed ? await readFile(t.path, "utf8") : "";
    for (const line of describeEnvPlan(t, existed, mergeEnv(existing, t.updates))) log(env, `  ${line}`);
  }
  if (config.db.mode === "create") {
    try {
      const mp = await planModeA(pg, config.db);
      log(env, "\n[dry-run] database DDL that WOULD run:");
      for (const s of mp.statements) log(env, `  ${s}`);
      for (const w of mp.warnings) log(env, `  WARN: ${w}`);
    } catch {
      log(env, "  [dry-run] could not preview DDL — the installer/admin connection is not available.");
    }
  }

  // Permission catalog diff (real, read-only where it is safe to attempt).
  //
  // `@proteus/database`'s Prisma client (`getBasePrismaClient`) reads
  // `process.env.DATABASE_URL` once, at construction time, with no explicit
  // datasource override and no dotenv loading of its own — dry-run must
  // never write that to disk (that would defeat the point of a dry run), so
  // when this check is possible at all, `DATABASE_URL` is set on the process
  // env only for the duration of this read-only call and restored
  // immediately after, success or failure.
  log(env, "\n[dry-run] permission catalog diff (read-only):");
  if (config.db.mode === "create") {
    // The application database and login do not exist yet in "create" mode
    // — they are created during a real run — so there is nothing yet to
    // connect to, and no connection should be attempted.
    log(env, "  not available yet — the application database and login do not exist until a real install runs.");
  } else {
    const previousDatabaseUrl = env.env.DATABASE_URL;
    env.env.DATABASE_URL = config.db.databaseUrl;
    try {
      const db = await (env.installerDb ?? realInstallerDb)();
      const productLists = [await loadProjectRegistry(config.registryPath ?? (await defaultRegistryPath(env.repoRoot)))];
      const desired = composeRegistryEntries(productLists);
      const existing = await db.readAllPermissionDefinitions();
      const diff = diffCatalog(desired, existing);
      log(env, `  would add:        ${diff.add.join(", ") || "(none)"}`);
      log(env, `  would reactivate: ${diff.reactivate.join(", ") || "(none)"}`);
      log(env, `  would deactivate: ${diff.deactivate.join(", ") || "(none)"}`);
      log(env, `  unchanged:        ${diff.unchanged.length}`);
    } catch {
      log(env, "  not available — could not read the permission catalog (the database structure may not be set up yet).");
    } finally {
      if (previousDatabaseUrl === undefined) delete env.env.DATABASE_URL;
      else env.env.DATABASE_URL = previousDatabaseUrl;
    }
  }
  log(env, "\n[dry-run] SKIPPED (cannot be simulated): prisma migrate deploy, prisma generate, CREATE ROLE/DATABASE effects, first-tenant provisioning, provenance write.");
}

async function defaultRegistryPath(repoRoot: string): Promise<string | undefined> {
  for (const name of ["proteus.registry.mjs", "proteus.registry.js"]) {
    if (await pathExists(join(repoRoot, name))) return join(repoRoot, name);
  }
  return undefined;
}

function hostOf(url: string): string {
  try {
    const u = new URL(url);
    return `${u.hostname}:${u.port || "5432"}/${u.pathname.replace(/^\//, "")}`;
  } catch {
    return "(database)";
  }
}

function printChecks(env: Env, title: string, checks: Check[]): void {
  log(env, `${title}:`);
  for (const c of checks) log(env, `  ${c.level.padEnd(4)} ${c.name} — ${c.message}`);
}

// ---------------------------------------------------------------------------
// doctor
// ---------------------------------------------------------------------------

export async function cmdDoctor(env: Env, cli: ParsedCli): Promise<number> {
  const runner = env.runner ?? defaultRunner;
  let db: InstallerDb | undefined;
  try {
    db = await (env.installerDb ?? realInstallerDb)();
  } catch {
    db = undefined;
  }
  let testDbSafety: TestDbSafety | undefined;
  try {
    testDbSafety = await (env.testDbSafety ?? realTestDbSafety)();
  } catch {
    testDbSafety = undefined;
  }
  const report = await runDoctor({
    repoRoot: env.repoRoot,
    runner,
    installerDb: db,
    testDbSafety,
    pnpmVersion: env.pnpmVersion ? await env.pnpmVersion() : "detected",
    getuid: env.getuid,
    pathExists: env.pathExists,
  });
  if (cli.flags.json) {
    env.out(JSON.stringify({ ok: report.ok, checks: report.checks }, null, 2));
  } else {
    printChecks(env, "proteus doctor", report.checks);
    log(env, report.ok ? "\nAll checks passed (WARN allowed)." : "\nDoctor found FAIL(s) above.");
  }
  return report.ok ? OK : FAIL;
}

// ---------------------------------------------------------------------------
// permissions:sync
// ---------------------------------------------------------------------------

export async function cmdPermissionsSync(env: Env, cli: ParsedCli): Promise<number> {
  const registryPath = cli.raw.registryPath ?? (await defaultRegistryPath(env.repoRoot));
  const productLists = [await loadProjectRegistry(registryPath)];
  const entries = composeRegistryEntries(productLists);
  const db = await (env.installerDb ?? realInstallerDb)();

  if (cli.flags.dryRun) {
    const existing = await db.readAllPermissionDefinitions();
    const diff = diffCatalog(entries, existing);
    if (cli.flags.json) env.out(JSON.stringify(diff, null, 2));
    else {
      log(env, `[dry-run] permission catalog diff (${entries.length} desired entries):`);
      log(env, `  would add:        ${diff.add.join(", ") || "(none)"}`);
      log(env, `  would reactivate: ${diff.reactivate.join(", ") || "(none)"}`);
      log(env, `  would deactivate: ${diff.deactivate.join(", ") || "(none)"}`);
      log(env, `  unchanged:        ${diff.unchanged.length}`);
      log(env, "\nDRY RUN — nothing was changed.");
    }
    return OK;
  }

  const sum = await db.runPermissionRegistrySync(entries, systemContext("permissions:sync", newCorrelationId()));
  log(env, `permissions synced: +${sum.added} added, ${sum.reactivated} reactivated, ${sum.deactivated} deactivated, ${sum.unchanged} unchanged.`);
  return OK;
}

// ---------------------------------------------------------------------------
// tenant-roles:ensure
// ---------------------------------------------------------------------------

/**
 * Tenant Roles v1 (ADR-029) — the sanctioned, no-SQL backfill: idempotently
 * ensure every EXISTING tenant has the default ADMIN/MEMBER roles (with
 * ADMIN's default permission grant). A brand-new tenant already gets this
 * automatically at provisioning; this command is only for tenants created
 * before ADR-029 (or via the bare, access-less `provisionTenant`). It never
 * creates, changes, or removes a `TenantMembership` or `RoleAssignment` —
 * safe to re-run any number of times, including on tenants it already fixed.
 */
export async function cmdTenantRolesEnsure(env: Env, cli: ParsedCli): Promise<number> {
  const db = await (env.installerDb ?? realInstallerDb)();
  const ctx = systemContext("tenant-roles:ensure", newCorrelationId());
  const tenants = await db.runListAllTenants(ctx);

  if (cli.flags.dryRun) {
    log(env, `[dry-run] would ensure default roles (admin/member) for ${tenants.length} tenant(s).`);
    log(env, "DRY RUN — nothing was changed.");
    return OK;
  }

  let created = 0;
  for (const tenant of tenants) {
    const result = await db.runEnsureDefaultTenantRoles({ tenantId: tenant.id }, ctx);
    if (result.adminPermissionsGranted > 0) created++;
    log(
      env,
      `  ✓ ${tenant.slug}: admin role ${result.adminRoleId}, member role ${result.memberRoleId}` +
        (result.adminPermissionsGranted > 0 ? ` (+${result.adminPermissionsGranted} admin permission grant(s))` : " (already up to date)"),
    );
  }
  log(env, `
tenant-roles:ensure: ${tenants.length} tenant(s) checked, ${created} updated.`);
  return OK;
}

// ---------------------------------------------------------------------------
// tenant:bootstrap
// ---------------------------------------------------------------------------

export async function cmdTenantBootstrap(env: Env, cli: ParsedCli): Promise<number> {
  const slug = cli.raw.bootstrapSlug;
  const name = cli.raw.bootstrapName;
  const ownerEmail = cli.raw.bootstrapOwnerEmail;
  if (!slug || !name || !ownerEmail) {
    log(env, "usage: proteus tenant:bootstrap --slug <slug> --name <name> --owner-email <email>");
    return FAIL;
  }
  // `workspace:create` needs no DATABASE_URL of its own — the real DB
  // connection (`realInstallerDb()`, Prisma) already resolves it from
  // `packages/database/.env` on its own. This is here only so
  // `assembleConfig` (shared with `install`) can validate the `db` shape it
  // always requires. Resolve it from the SAME canonical installed source
  // `doctor`/`install`'s resume path use — an explicit flag or env var still
  // wins, but the operator must never need to `export DATABASE_URL` by hand
  // after a successful install.
  const databaseUrl =
    cli.raw.databaseUrl ?? env.env.DATABASE_URL ?? (await readDatabaseUrlFromEnv(env.repoRoot));
  const assembled = assembleConfig(
    { appUrl: "https://placeholder.invalid", storageRoot: "/nonexistent-placeholder", databaseUrl, bootstrapSlug: slug, bootstrapName: name, bootstrapOwnerEmail: ownerEmail },
    env.env,
    env.repoRoot,
  );
  const bt = assembled.config?.bootstrapTenant;
  if (!bt) {
    for (const e of assembled.errors.filter((x) => /slug|name|owner-email/i.test(x))) log(env, `  - ${e}`);
    return FAIL;
  }

  if (cli.flags.dryRun) {
    log(
      env,
      `[dry-run] would check workspace "${bt.slug}"'s bootstrap state for ${maskEmail(bt.ownerEmail)}, then ` +
        "provision it if absent, restore OWNER access if it exists without one (with confirmation unless --yes), " +
        "leave it unchanged if that OWNER access already exists, or fail with a conflict if a different user already owns it.",
    );
    log(env, "DRY RUN — nothing was changed.");
    return OK;
  }

  const db = await (env.installerDb ?? realInstallerDb)();
  const outcome = await bootstrapFirstTenant(bt, {
    db,
    ctx: systemContext("tenant:bootstrap", newCorrelationId()),
    confirmOwnerBootstrap: async () => {
      if (cli.flags.yes) return true;
      const { realPromptIO } = await import("./prompts.js");
      const io = await realPromptIO();
      try {
        return io.confirm(`Workspace "${bt.slug}" exists without OWNER — restore OWNER access?`);
      } finally {
        io.close();
      }
    },
  });

  if (outcome.kind === "failed" || outcome.kind === "conflict") {
    log(env, `tenant:bootstrap ${outcome.kind === "conflict" ? "conflict" : "failed"} — ${outcome.reason}`);
    return FAIL;
  }
  if (outcome.kind === "provisioned" || outcome.kind === "owner-bootstrapped" || outcome.kind === "noop") {
    // ADVISORY ONLY (ADR-016 §28) — never consulted to decide any mutation
    // above; this just keeps the local record honest for humans / `doctor`.
    await markFirstTenantBootstrapped(env.repoRoot);
  }
  log(env, `tenant:bootstrap ${outcome.kind} for "${outcome.slug}".`);
  if (outcome.kind === "noop" || outcome.kind === "declined") {
    log(env, `  ${outcome.reason}`);
  }
  return OK;
}

// ---------------------------------------------------------------------------
// platform-admin:set
// ---------------------------------------------------------------------------

/**
 * Narrow Foundation/operator mechanism to assign the installation's SINGLE
 * Platform Admin (User Access Lifecycle v1 / Platform Admin Semantics v1).
 * Like `tenant:bootstrap`, this NEVER creates a Better Auth user and never
 * auto-selects one — `--email` must already belong to a real, `emailVerified`
 * user with 2FA ALREADY enabled (mandatory, not optional — Platform Admin is
 * a global superuser; this command refuses to create one without 2FA, and the
 * underlying `assignPlatformAdmin` fails closed the same way even if this
 * precheck were bypassed). Supports both a fresh bootstrap (no Platform Admin
 * yet) and promoting an existing verified user on an already-installed
 * product (e.g. a pilot product) without touching any existing User/Tenant/OWNER
 * data — Platform Admin is purely an additional, separate global capability
 * (contract rule 3).
 */
export async function cmdPlatformAdminSet(env: Env, cli: ParsedCli): Promise<number> {
  const emailRaw = cli.raw.platformAdminEmail;
  if (!emailRaw) {
    log(env, "usage: proteus platform-admin:set --email <verified-user-email>");
    return FAIL;
  }
  let email: string;
  try {
    email = validateEmail(emailRaw);
  } catch (e) {
    log(env, (e as Error).message);
    return FAIL;
  }

  const db = await (env.installerDb ?? realInstallerDb)();
  const user = await db.findUserByEmail(email);
  if (!user) {
    log(
      env,
      `no Better Auth user for ${maskEmail(email)} — they must sign up in the running application ` +
        `and verify their email first, then re-run \`proteus platform-admin:set --email ${email}\`.`,
    );
    return FAIL;
  }
  if (!user.emailVerified) {
    log(env, `user ${maskEmail(email)} exists but has not verified their email — verify it, then re-run.`);
    return FAIL;
  }
  if (!user.twoFactorEnabled) {
    log(
      env,
      `user ${maskEmail(email)} does not have 2FA enabled — mandatory for the Platform Admin ` +
        `(Platform Admin Semantics v1). Enable 2FA for this account, then re-run \`proteus platform-admin:set --email ${email}\`.`,
    );
    return FAIL;
  }

  const ctx = systemContext("platform-admin:set", newCorrelationId());
  const current = await db.runGetPlatformAdmin(ctx);

  if (cli.flags.dryRun) {
    if (!current) log(env, `[dry-run] would assign ${maskEmail(email)} as the Platform Admin (none exists yet).`);
    else if (current.userId === user.id) log(env, `[dry-run] ${maskEmail(email)} is already the Platform Admin — no change.`);
    else log(env, `[dry-run] would REPLACE the current Platform Admin with ${maskEmail(email)}.`);
    log(env, "DRY RUN — nothing was changed.");
    return OK;
  }

  if (current && current.userId === user.id) {
    log(env, `${maskEmail(email)} is already the Platform Admin — nothing changed.`);
    return OK;
  }

  if (current && current.userId !== user.id) {
    let confirmed = cli.flags.yes;
    if (!confirmed) {
      const { realPromptIO } = await import("./prompts.js");
      const io = await realPromptIO();
      try {
        confirmed = await io.confirm(
          `A Platform Admin is already assigned to a different user. Replace it with ${maskEmail(email)}?`,
        );
      } finally {
        io.close();
      }
    }
    if (!confirmed) {
      log(env, "Cancelled — nothing was changed.");
      return OK;
    }
  }

  // `assignedBy: null` — this is an operator/CLI action, not a Better Auth
  // user acting through the running application.
  await db.runAssignPlatformAdmin({ userId: user.id, assignedBy: null }, ctx);
  log(env, `platform-admin:set — ${maskEmail(email)} is now the Platform Admin.`);
  return OK;
}

// ---------------------------------------------------------------------------
// test-db:init
// ---------------------------------------------------------------------------

/** Build an admin connection URL for creating the test database, from `--admin-database-url` / `PROTEUS_INSTALL_ADMIN_*` (the SAME Mode A env vars `install` already documents) — never from a fallback to `DATABASE_URL`'s own credentials. */
function resolveTestDbAdminUrl(env: Env, cli: ParsedCli, testDatabaseUrl: string): string | undefined {
  if (cli.raw.adminDatabaseUrl) return cli.raw.adminDatabaseUrl;
  if (env.env.PROTEUS_INSTALL_ADMIN_DATABASE_URL) return env.env.PROTEUS_INSTALL_ADMIN_DATABASE_URL;
  const user = cli.raw.adminUser ?? env.env.PROTEUS_INSTALL_ADMIN_USER;
  const password = env.env.PROTEUS_INSTALL_ADMIN_PASSWORD;
  if (!user || !password) return undefined;
  let host = env.env.PROTEUS_INSTALL_ADMIN_HOST;
  let port = env.env.PROTEUS_INSTALL_ADMIN_PORT ? Number(env.env.PROTEUS_INSTALL_ADMIN_PORT) : undefined;
  try {
    const u = new URL(testDatabaseUrl);
    host ??= u.hostname;
    port ??= u.port ? Number(u.port) : 5432;
  } catch {
    // testDatabaseUrl is validated separately before this is called; fall through with whatever we have.
  }
  return buildDatabaseUrl({
    user,
    password,
    host: host ?? "localhost",
    port: port ?? 5432,
    name: cli.raw.adminDbName ?? env.env.PROTEUS_INSTALL_ADMIN_DB ?? "postgres",
    sslmode: "disable",
  });
}

/**
 * Proteus Test Database Safety / Isolation v1 (ADR-026). Provisions the ONE
 * dedicated test database a derived installation's Foundation + Product
 * database-writing test suites share:
 *
 *   1. require an explicit `TEST_DATABASE_URL` (no fallback to `DATABASE_URL`);
 *   2. refuse a parsed-identity overlap with `DATABASE_URL` immediately;
 *   3. create the database when it does not exist and installer PostgreSQL
 *      privileges permit (owned by the role `TEST_DATABASE_URL` already
 *      names — the same role `DATABASE_URL` normally uses; this command
 *      never creates a new role), else instruct the operator to create an
 *      empty database by hand and re-run this SAME command — never a
 *      standalone manual stamping procedure;
 *   4. apply the integrated Foundation + Product migration history (the one
 *      shared history ADR-018 already establishes) to it;
 *   5. stamp the Proteus test-database marker — ONLY after every safety
 *      check above (including the CONNECTED identity comparison) passed.
 */
export async function cmdTestDbInit(env: Env, cli: ParsedCli): Promise<number> {
  const pg = env.pg ?? realPgConnector();
  const runner = env.runner ?? defaultRunner;
  const safety = await (env.testDbSafety ?? realTestDbSafety)();

  const testDatabaseUrl =
    cli.raw.testDatabaseUrl ?? env.env.TEST_DATABASE_URL ?? (await readTestDatabaseUrlFromEnv(env.repoRoot));
  if (!testDatabaseUrl) {
    log(env, "TEST_DATABASE_URL is not set. Proteus Test Database Safety (ADR-026) requires an explicitly");
    log(env, "configured, dedicated test database — there is no fallback to DATABASE_URL.");
    log(env, "Set TEST_DATABASE_URL (e.g. in packages/database/.env) to a database used for nothing else,");
    log(env, "then re-run `pnpm proteus test-db:init`.");
    return FAIL;
  }

  const databaseUrl = cli.raw.databaseUrl ?? env.env.DATABASE_URL ?? (await readDatabaseUrlFromEnv(env.repoRoot));

  // ---- layer 1: parsed configuration identity — fail fast, before any I/O ----
  if (databaseUrl && safety.databaseIdentitiesOverlap(testDatabaseUrl, databaseUrl)) {
    log(env, "TEST_DATABASE_URL resolves to the same database as DATABASE_URL (host/port/database match).");
    log(env, "Proteus refuses to turn the runtime database into a test database.");
    return FAIL;
  }

  // ---- does the target database already exist / is it reachable? ----------
  const conn = await probeConnectivity(pg, testDatabaseUrl);
  if (!conn.reachable && conn.errorKind === "missing-db") {
    const adminUrl = resolveTestDbAdminUrl(env, cli, testDatabaseUrl);
    const testUrlParts = new URL(testDatabaseUrl);
    const dbName = decodeURIComponent(testUrlParts.pathname.replace(/^\//, ""));
    const ownerRole = decodeURIComponent(testUrlParts.username);
    let created = false;
    if (adminUrl) {
      const plan = await planTestDatabaseCreate(pg, adminUrl, dbName, ownerRole);
      for (const w of plan.warnings) log(env, `  note: ${w}`);
      if (plan.willCreateDatabase) {
        log(env, `Creating test database "${dbName}"...`);
        await applyTestDatabaseCreate(pg, adminUrl, dbName, ownerRole);
        created = true;
      }
    }
    if (!created) {
      log(env, `The test database "${dbName}" does not exist and Proteus could not create it automatically`);
      log(env, "(no PostgreSQL admin credentials — PROTEUS_INSTALL_ADMIN_* — were available, or the owner");
      log(env, "role does not exist yet).");
      log(env, "Create it manually — an EMPTY database, owned by the role TEST_DATABASE_URL already names —");
      log(env, `e.g.:\n    sudo -u postgres createdb "${dbName}" -O "${ownerRole}"`);
      log(env, "then re-run `pnpm proteus test-db:init`. Do not stamp it by any other means.");
      return FAIL;
    }
  } else if (!conn.reachable) {
    log(env, `TEST_DATABASE_URL is not reachable: ${conn.error ?? "unknown error"}`);
    return FAIL;
  }

  // ---- apply the integrated Foundation + Product migration history --------
  log(env, "Applying the Foundation + Product migration history to the test database...");
  const dep = await migrateDeploy(runner, env.repoRoot, { ...env.env, DATABASE_URL: testDatabaseUrl });
  if (!dep.ok) {
    log(env, "Migration failed:");
    log(env, dep.raw);
    return FAIL;
  }

  // ---- stamp — ONLY after every safety check (incl. connected identity) ---
  try {
    await safety.stampTestDatabaseMarker(testDatabaseUrl);
    await safety.assertTestDatabaseVerified(testDatabaseUrl, databaseUrl);
  } catch (e) {
    log(env, (e as Error).message);
    return FAIL;
  }

  log(env, "✓ Test database ready: migrated and stamped as a Proteus test database.");
  log(env, "  Set TEST_DATABASE_URL in packages/database/.env, then run tests with NODE_ENV=test.");
  return OK;
}

export function commandHelp(): string {
  return [
    `proteus ${INSTALLER_VERSION} — set up and run a Proteus-derived application`,
    "",
    "Usage: pnpm proteus <command>",
    "",
    "Commands:",
    "  create <folder>       create a new independent Proteus-derived project",
    "  install              set up this application (interactive; add --dry-run to preview)",
    "  workspace:create     create the first workspace + owner later",
    "  platform-admin:set   assign/replace the installation's Platform Admin (--email)",
    "  doctor               check the health of this installation (--json for CI)",
    "  permissions:sync     reload the permission catalogue (--dry-run to preview)",
    "  tenant-roles:ensure  backfill default ADMIN/MEMBER roles on existing tenants (--dry-run to preview)",
    "  test-db:init         provision the dedicated test database (ADR-026; required for DB-writing tests)",
    "  prepare              compile the installer once, up front (optional)",
    "",
    "Common flags:  --dry-run   preview without changing anything",
    "               --advanced  show technical settings in the interactive flow",
    "               --non-interactive --yes   for automation / CI",
    "               --verbose   full build/diagnostic output",
    "",
    "Passwords are never command-line flags — you are prompted, or use environment",
    "variables (PROTEUS_INSTALL_ADMIN_PASSWORD, PROTEUS_DB_PASSWORD, SMTP_PASSWORD).",
    "",
    "Full guide: docs/INSTALL.md",
  ].join("\n");
}
