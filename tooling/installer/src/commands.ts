import { readFile, stat } from "node:fs/promises";
import { join } from "node:path";

import {
  assembleConfig,
  type InstallConfig,
  type ParsedCli,
  type RawInput,
} from "./config.js";
import {
  applyModeA,
  buildDatabaseUrl,
  planModeA,
  probeConnectivity,
  realPgConnector,
  type PgConnector,
} from "./db.js";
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
import { ROOT_STORAGE_WARNING, runningAsRoot, type GetUid } from "./platform.js";
import { bootstrapFirstTenant } from "./tenant.js";
import { writeProvenance } from "./provenance.js";
import { generateBetterAuthSecret, generateDbPassword, newCorrelationId } from "./secrets.js";
import { maskEmail, redact } from "./redact.js";
import { runDoctor } from "./doctor.js";
import { INSTALLER_VERSION } from "./version.js";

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
  now?: () => Date;
  pnpmVersion?: () => Promise<string | null>;
  /** Injectable for tests; defaults to `process.getuid`. */
  getuid?: GetUid;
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
  const pg = env.pg ?? realPgConnector();
  const runner = env.runner ?? defaultRunner;

  // ---- phase 2/3: collect + assemble config -----------------------------
  let raw: RawInput = { ...cli.raw };
  if (!nonInteractive) {
    const { collectInteractive, realPromptIO } = await import("./prompts.js");
    const io = await realPromptIO();
    try {
      raw = await collectInteractive(io, raw);
    } finally {
      io.close();
    }
  }
  const assembled = assembleConfig(raw, env.env, env.repoRoot);
  if (!assembled.config) {
    log(env, "Configuration is incomplete or invalid:");
    for (const e of assembled.errors) log(env, `  - ${e}`);
    return FAIL;
  }
  const config = assembled.config;

  // ---- phase 1: preflight --------------------------------------------------
  const pnpmV = env.pnpmVersion ? await env.pnpmVersion() : "detected";
  const pf = await preflight({
    repoRoot: env.repoRoot,
    appUrl: config.appUrl,
    storageRootValidated: config.storageRoot,
    pnpmVersion: pnpmV,
  });
  printChecks(env, "Preflight", pf);
  if (hasFail(pf)) {
    log(env, "\nPreflight failed — fix the above and re-run. Nothing was changed.");
    return FAIL;
  }

  // ---- detect state -----------------------------------------------------
  const detected = await detectState(env, config, pg, runner);

  // ---- phase 4: plan --------------------------------------------------
  const plan = buildPlan(config, detected, cli.flags.update);
  log(env, "\nPlan:");
  for (const s of plan) log(env, `  [${s.decision.toUpperCase()}] ${s.id} — ${s.message}`);
  const abort = planAborts(plan);

  if (dryRun) {
    // A dry run reports EVERYTHING (including a would-be ABORT) and writes nothing.
    if (abort) log(env, `\n(the plan would ABORT at "${abort.id}": ${abort.message})`);
    await dryRunReport(env, config, detected, pg);
    log(env, "\nDRY RUN — nothing was changed.");
    return abort ? FAIL : OK;
  }

  if (abort) {
    log(env, `\nABORT at "${abort.id}": ${abort.message}\nNothing was changed.`);
    return FAIL;
  }

  // ---- gate check (non-interactive) ------------------------------------
  const missingGate = plan.find(
    (s) => s.decision === "confirm" && s.gateFlag && !gateGranted(cli, s.gateFlag),
  );
  if (missingGate && nonInteractive) {
    log(env, `\nStep "${missingGate.id}" needs confirmation: pass ${missingGate.gateFlag} (or --yes). Nothing was changed.`);
    return FAIL;
  }

  const correlationId = newCorrelationId();
  const completed: string[] = [];

  try {
    // ---- phase 5: database ------------------------------------------------
    let databaseUrl: string;
    if (config.db.mode === "create") {
      const modePlan = await planModeA(pg, config.db);
      for (const w of modePlan.warnings) log(env, `  WARN: ${w}`);
      const pw = modePlan.createRole ? generateDbPassword() : undefined;
      if (modePlan.createRole || modePlan.createDatabase) {
        if (!(await confirmGate(env, cli, nonInteractive, "--create-database", `Create role/database on ${config.db.host}?`))) {
          throw new StepError("database", "declined");
        }
        await applyModeA(pg, config.db, modePlan, pw ?? "");
        completed.push("database: created role/database");
      }
      if (!pw) {
        throw new StepError(
          "database",
          "the app role already exists and no password is known — supply a full DATABASE_URL instead of --create-database.",
        );
      }
      databaseUrl = buildDatabaseUrl({
        user: config.db.role,
        password: pw,
        host: config.db.host,
        port: config.db.port,
        name: config.db.name,
        sslmode: config.db.sslmode,
      });
    } else {
      const rep = await probeConnectivity(pg, config.db.databaseUrl);
      if (!rep.reachable) throw new StepError("database", `cannot connect: ${rep.error ?? "unknown"}`);
      if (rep.classification === "foreign") throw new StepError("database", "database is non-empty and not a recognized Proteus schema");
      if (rep.isSuperuser) log(env, "  WARN: the app DB role is a superuser — a least-privilege role is strongly recommended.");
      if (!rep.canCreateInPublic) log(env, "  WARN: the app role cannot CREATE in schema public — `migrate deploy` will fail unless it owns the database.");
      databaseUrl = config.db.databaseUrl;
      completed.push("database: validated existing DATABASE_URL");
    }

    // ---- phase 6: env write --------------------------------------------
    const secret = config.betterAuthSecret ?? generateBetterAuthSecret();
    const targets = envTargets(config, env.repoRoot, databaseUrl, secret);
    for (const t of targets) {
      const existed = await pathExists(t.path);
      const existing = existed ? await readFile(t.path, "utf8") : "";
      const preSecret = parseEnv(existing).get("BETTER_AUTH_SECRET");
      // never overwrite an existing secret
      if (preSecret && t.updates.BETTER_AUTH_SECRET) {
        t.updates = { ...t.updates, BETTER_AUTH_SECRET: preSecret };
      }
      const merge = mergeEnv(existing, t.updates);
      for (const line of describeEnvPlan(t, existed, merge)) log(env, `  ${line}`);
      if (merge.applied.length === 0) continue;
      if (!(await confirmGate(env, cli, nonInteractive, "--write-env", `Write ${t.path}?`))) {
        throw new StepError("env", "declined");
      }
      if (existed) await backupEnv(t.path);
      await writeEnvAtomic(t.path, merge.content);
      completed.push(`env: ${t.path} (+${merge.applied.length} keys)`);
    }

    // ---- phase 7: migrate ---------------------------------------------
    const runEnv = { ...env.env, DATABASE_URL: databaseUrl };
    const ms = await migrateStatus(runner, env.repoRoot, runEnv);
    if (ms.status === "drift-or-failed") throw new StepError("migrate", `migrate status: drift/failed —\n${ms.raw}`);
    if (ms.status === "up-to-date") {
      log(env, "  migrations: already up to date");
    } else {
      if (!(await confirmGate(env, cli, nonInteractive, "--run-migrations", "Run prisma migrate deploy?"))) {
        throw new StepError("migrate", "declined");
      }
      const dep = await migrateDeploy(runner, env.repoRoot, runEnv);
      if (!dep.ok) throw new StepError("migrate", `prisma migrate deploy failed —\n${dep.raw}`);
      completed.push("migrate: deployed");
    }

    // ---- phase 8: generate (FAIL-CLOSED unless --skip-generate) -------
    if (cli.flags.skipGenerate) {
      log(env, "  generate: skipped (--skip-generate)");
    } else {
      const gen = await prismaGenerate(runner, env.repoRoot, runEnv);
      if (!gen.ok) throw new StepError("generate", `prisma generate failed —\n${gen.raw}`);
      completed.push("generate: ok");
    }

    // ---- phase 9: permission sync --------------------------------
    const db = await (env.installerDb ?? realInstallerDb)();
    const productLists = [await loadProjectRegistry(config.registryPath ?? (await defaultRegistryPath(env.repoRoot)))];
    const entries = composeRegistryEntries(productLists);
    const sync = await db.runPermissionRegistrySync(entries, systemContext("install: permission registry sync", correlationId));
    log(env, `  permissions: +${sync.added} added, ${sync.reactivated} reactivated, ${sync.deactivated} deactivated, ${sync.unchanged} unchanged`);
    completed.push("permissions: synced");

    // ---- phase 10: storage -------------------------------------
    const st = await inspectStorageRoot(config.storageRoot);
    if (!st.exists) {
      if (!st.parentWritable) throw new StepError("storage", `parent of ${config.storageRoot} is not writable`);
      if (!(await confirmGate(env, cli, nonInteractive, "--create-storage-dir", `Create ${config.storageRoot} (0750)?`))) {
        throw new StepError("storage", "declined");
      }
      await createStorageRoot(config.storageRoot);
      completed.push(`storage: created ${config.storageRoot}`);
    } else if (!st.writable) {
      throw new StepError("storage", `${config.storageRoot} exists but is not writable`);
    } else {
      log(env, `  storage: ${config.storageRoot} exists and is writable`);
    }
    if (runningAsRoot(env.getuid)) {
      log(env, `  WARN: ${ROOT_STORAGE_WARNING}`);
    }

    // ---- phase 11: mail ------------------------------------
    log(env, config.smtp.skip ? "  mail: skipped (structural check only; nothing sent)" : "  mail: SMTP fields structurally valid (no connection, nothing sent)");

    // ---- phase 12: first tenant ----------------------------
    let firstTenantBootstrapped = false;
    if (config.bootstrapTenant) {
      if (!(await confirmGate(env, cli, nonInteractive, "--bootstrap-tenant", `Bootstrap tenant "${config.bootstrapTenant.slug}" + OWNER for ${maskEmail(config.bootstrapTenant.ownerEmail)}?`))) {
        log(env, "  tenant: skipped (not confirmed)");
      } else {
        const outcome = await bootstrapFirstTenant(config.bootstrapTenant, {
          db,
          ctx: systemContext("install: first tenant / OWNER bootstrap", correlationId),
        });
        if (outcome.kind === "failed") {
          log(env, `  tenant: NOT bootstrapped — ${outcome.reason}`);
        } else {
          firstTenantBootstrapped = outcome.kind !== "noop";
          log(env, `  tenant: ${outcome.kind} (${outcome.slug})`);
          completed.push(`tenant: ${outcome.kind}`);
        }
      }
    }

    // ---- phase 13: provenance -----------------------------
    // Runtime provenance (.proteus/instance.json) EMBEDS a copy of the product's
    // SOURCE provenance (proteus.source.json is authoritative) plus the installer
    // identity. It never substitutes installer build constants for source fields.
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
    if (prov.source.warning) log(env, `  WARN: ${prov.source.warning}`);
    log(
      env,
      `  provenance: source ${prov.source.origin}` +
        `${prov.source.proteusCommit ? ` @ ${prov.source.proteusCommit}` : ""}` +
        `${prov.source.proteusRelease ? ` (${prov.source.proteusRelease})` : ""}`,
    );
    completed.push(`provenance: ${prov.path}`);

    // ---- phase 14: doctor ------------------------------
    log(env, "\nHealth check:");
    const report = await runDoctor({ repoRoot: env.repoRoot, runner, installerDb: db, pnpmVersion: pnpmV, getuid: env.getuid });
    printChecks(env, "Doctor", report.checks);

    // ---- summary (allowlist, no secrets) --------------
    log(env, "\nInstall complete.");
    log(env, `  app URL:           ${config.appUrl}`);
    log(env, `  database:          ${config.db.mode === "create" ? `${config.db.name} @ ${config.db.host}:${config.db.port} (role ${config.db.role})` : hostOf(databaseUrl)}`);
    log(env, `  storage:           local @ ${config.storageRoot}`);
    log(env, `  migrations:        ${applied.latest ?? "(status unavailable)"}`);
    log(env, `  permissions:       +${sync.added}/${sync.reactivated}/${sync.deactivated}/${sync.unchanged} (add/reactivate/deactivate/unchanged)`);
    log(env, `  first tenant:      ${firstTenantBootstrapped ? config.bootstrapTenant?.slug : "not bootstrapped"}`);
    return report.ok ? OK : FAIL;
  } catch (e) {
    const se = e instanceof StepError ? e : new StepError("unknown", (e as Error).message);
    log(env, `\nFAILED at step "${se.step}": ${redact(se.message)}`);
    log(env, "Completed steps (nothing was rolled back — re-run `proteus install` to resume):");
    for (const c of completed) log(env, `  - ${c}`);
    return FAIL;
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

async function confirmGate(
  env: Env,
  cli: ParsedCli,
  nonInteractive: boolean,
  flag: string,
  prompt: string,
): Promise<boolean> {
  if (gateGranted(cli, flag)) return true;
  if (nonInteractive) return false;
  const { realPromptIO } = await import("./prompts.js");
  const io = await realPromptIO();
  try {
    return await io.confirm(prompt);
  } finally {
    io.close();
  }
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
      const mp = await planModeA(pg, config.db);
      d.dbRoleExists = mp.roleExists;
      d.dbDatabaseExists = mp.databaseExists;
      if (mp.databaseExists) {
        const rep = await probeConnectivity(pg, config.db.adminDatabaseUrl.replace(/\/[^/?]+(\?|$)/, `/${config.db.name}$1`));
        d.dbClassification = rep.classification;
      } else {
        d.dbClassification = "empty";
      }
    } else {
      const rep = await probeConnectivity(pg, config.db.databaseUrl);
      d.dbClassification = rep.reachable ? rep.classification : undefined;
      const ms = await migrateStatus(runner, env.repoRoot, { ...env.env, DATABASE_URL: config.db.databaseUrl });
      d.migrateStatus = ms.status;
    }
  } catch {
    /* detection best-effort; the steps re-check with authority */
  }
  return d;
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
    } catch (e) {
      log(env, `  [dry-run] could not preview DDL (admin connection unavailable): ${(e as Error).message}`);
    }
  }
  // permission catalog diff (real, read-only)
  try {
    const db = await (env.installerDb ?? realInstallerDb)();
    const productLists = [await loadProjectRegistry(config.registryPath ?? (await defaultRegistryPath(env.repoRoot)))];
    const desired = composeRegistryEntries(productLists);
    const existing = await db.readAllPermissionDefinitions();
    const diff = diffCatalog(desired, existing);
    log(env, "\n[dry-run] permission catalog diff (read-only):");
    log(env, `  would add:        ${diff.add.join(", ") || "(none)"}`);
    log(env, `  would reactivate: ${diff.reactivate.join(", ") || "(none)"}`);
    log(env, `  would deactivate: ${diff.deactivate.join(", ") || "(none)"}`);
    log(env, `  unchanged:        ${diff.unchanged.length}`);
  } catch (e) {
    log(env, `  [dry-run] permission diff unavailable (no DB client): ${(e as Error).message}`);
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
  const report = await runDoctor({
    repoRoot: env.repoRoot,
    runner,
    installerDb: db,
    pnpmVersion: env.pnpmVersion ? await env.pnpmVersion() : "detected",
    getuid: env.getuid,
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
  const assembled = assembleConfig(
    { appUrl: "https://placeholder.invalid", storageRoot: "/nonexistent-placeholder", databaseUrl: env.env.DATABASE_URL, bootstrapSlug: slug, bootstrapName: name, bootstrapOwnerEmail: ownerEmail },
    env.env,
    env.repoRoot,
  );
  const bt = assembled.config?.bootstrapTenant;
  if (!bt) {
    for (const e of assembled.errors.filter((x) => /slug|name|owner-email/i.test(x))) log(env, `  - ${e}`);
    return FAIL;
  }

  if (cli.flags.dryRun) {
    log(env, `[dry-run] would resolve user ${maskEmail(bt.ownerEmail)}, require emailVerified, then provisionTenantWithOwnerAccess("${bt.slug}").`);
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
        return io.confirm(`Tenant "${bt.slug}" exists without OWNER — bootstrap OWNER access?`);
      } finally {
        io.close();
      }
    },
  });
  if (outcome.kind === "failed") {
    log(env, `tenant:bootstrap failed — ${outcome.reason}`);
    return FAIL;
  }
  log(env, `tenant:bootstrap ${outcome.kind} for "${outcome.slug}".`);
  return OK;
}

export function commandHelp(): string {
  return [
    `@proteus/installer ${INSTALLER_VERSION}`,
    "",
    "Usage: proteus <command> [flags]",
    "",
    "Commands:",
    "  create <dest>         make a clean, independent Proteus-derived product source tree (ADR-017)",
    "  install               prepare this application instance (interactive unless --non-interactive)",
    "  doctor                read-only health check (PASS/WARN/FAIL; --json)",
    "  permissions:sync      reconcile the permission catalog (Proteus core [+ proteus.registry.mjs]); --dry-run",
    "  tenant:bootstrap      provision the first Tenant + OWNER for an existing verified --owner-email",
    "",
    "Key flags: --non-interactive --yes --dry-run --update --create-database --write-env",
    "           --run-migrations --create-storage-dir --bootstrap-tenant --skip-generate --json",
    "create flags: <dest> --name --slug --source --allow-dirty --dry-run --yes --json",
    "Secrets come from env (PROTEUS_INSTALL_ADMIN_DATABASE_URL, SMTP_PASSWORD, BETTER_AUTH_SECRET), not flags.",
  ].join("\n");
}
