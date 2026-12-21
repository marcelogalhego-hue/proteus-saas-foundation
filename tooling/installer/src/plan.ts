import type { InstallConfig } from "./config.js";

/**
 * Step planner (ADR-016 §6, §26, §36). Given the config + the DETECTED real
 * system state, emit the ordered step list with an idempotency decision.
 * `.proteus/instance.json` is NOT consulted for decisions (real state wins).
 */

export type StepId =
  | "preflight"
  | "database"
  | "env"
  | "migrate"
  | "generate"
  | "permissions"
  | "storage"
  | "mail"
  | "tenant"
  | "provenance"
  | "doctor";

export type Decision = "run" | "noop" | "confirm" | "abort";

export interface Step {
  id: StepId;
  decision: Decision;
  /** Gate flag the operator must pass in non-interactive mode (if any). */
  gateFlag?: string;
  message: string;
}

export interface DetectedState {
  dbMode: "url" | "create";
  dbClassification?: "empty" | "proteus" | "foreign";
  dbRoleExists?: boolean;
  dbDatabaseExists?: boolean;
  envDbExists: boolean;
  envAppExists: boolean;
  migrateStatus?: "up-to-date" | "pending" | "not-initialized" | "drift-or-failed";
  storageRootExists: boolean;
  storageRootWritable: boolean;
  storageParentWritable: boolean;
  tenantExists?: boolean;
  tenantHasOwner?: boolean;
  /** An operator-facing, pre-mutation database problem (unreachable / auth / insufficient privilege). */
  dbError?: string;
}

export function buildPlan(config: InstallConfig, detected: DetectedState, update: boolean): Step[] {
  const steps: Step[] = [{ id: "preflight", decision: "run", message: "read-only environment checks" }];

  // database
  if (config.db.mode === "create") {
    if (detected.dbClassification === "foreign") {
      steps.push({ id: "database", decision: "abort", message: "target database is non-empty and not a recognized Proteus schema" });
      return steps;
    }
    const roleNote = detected.dbRoleExists ? "role exists (kept)" : "create app role (NOSUPERUSER/NOCREATEDB/NOCREATEROLE/NOBYPASSRLS)";
    const dbNote = detected.dbDatabaseExists ? "database exists (kept)" : "create app database owned by the app role";
    steps.push({
      id: "database",
      decision: detected.dbRoleExists && detected.dbDatabaseExists ? "noop" : "confirm",
      gateFlag: "--create-database",
      message: `${roleNote}; ${dbNote}`,
    });
  } else {
    if (detected.dbClassification === "foreign") {
      steps.push({ id: "database", decision: "abort", message: "supplied DATABASE_URL points at a non-empty, non-Proteus database" });
      return steps;
    }
    steps.push({ id: "database", decision: "run", message: "validate DATABASE_URL connectivity + privilege posture (no changes)" });
  }

  // env
  const envExists = detected.envDbExists || detected.envAppExists;
  if (envExists && !update) {
    steps.push({ id: "env", decision: "abort", message: "an .env file already exists — re-run with --update to merge missing keys" });
    return steps;
  }
  steps.push({
    id: "env",
    decision: "confirm",
    gateFlag: "--write-env",
    message: envExists ? "merge missing keys into packages/database/.env + apps/web/.env (existing keys preserved)" : "create packages/database/.env + apps/web/.env",
  });

  // migrate
  if (detected.migrateStatus === "drift-or-failed") {
    steps.push({ id: "migrate", decision: "abort", message: "prisma migrate status reports drift or a failed migration — resolve manually" });
    return steps;
  }
  steps.push({
    id: "migrate",
    decision: detected.migrateStatus === "up-to-date" ? "noop" : "confirm",
    gateFlag: "--run-migrations",
    message: detected.migrateStatus === "up-to-date" ? "schema already up to date" : "prisma migrate deploy",
  });

  // generate
  steps.push({ id: "generate", decision: "run", message: "prisma generate (use --skip-generate to skip)" });

  // permissions
  steps.push({ id: "permissions", decision: "run", message: "sync the Proteus core permission catalog (+ project registry if present)" });

  // storage
  if (!detected.storageRootExists) {
    steps.push({
      id: "storage",
      decision: detected.storageParentWritable ? "confirm" : "abort",
      gateFlag: "--create-storage-dir",
      message: detected.storageParentWritable ? `create ${config.storageRoot} (mode 0750)` : `parent of ${config.storageRoot} is not writable`,
    });
  } else {
    steps.push({
      id: "storage",
      decision: detected.storageRootWritable ? "noop" : "abort",
      message: detected.storageRootWritable ? "storage root exists and is writable" : "storage root exists but is not writable",
    });
  }

  // mail
  steps.push({ id: "mail", decision: "run", message: config.smtp.skip ? "mail skipped (dev-capture in non-prod, fail-loud in prod)" : "structural SMTP validation (no connection, no send)" });

  // first tenant
  if (config.bootstrapTenant) {
    if (detected.tenantExists && detected.tenantHasOwner) {
      steps.push({ id: "tenant", decision: "noop", message: `tenant "${config.bootstrapTenant.slug}" already has OWNER access` });
    } else if (detected.tenantExists) {
      steps.push({ id: "tenant", decision: "confirm", gateFlag: "--bootstrap-tenant", message: `tenant "${config.bootstrapTenant.slug}" exists without OWNER — bootstrap OWNER access` });
    } else {
      steps.push({ id: "tenant", decision: "confirm", gateFlag: "--bootstrap-tenant", message: `provision tenant "${config.bootstrapTenant.slug}" + OWNER for ${config.bootstrapTenant.ownerEmail}` });
    }
  }

  steps.push({ id: "provenance", decision: "run", message: "write .proteus/instance.json (no secrets)" });
  steps.push({ id: "doctor", decision: "run", message: "final read-only health summary" });
  return steps;
}

export function planAborts(steps: Step[]): Step | undefined {
  return steps.find((s) => s.decision === "abort");
}
