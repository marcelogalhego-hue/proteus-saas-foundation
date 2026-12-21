import type { InstallConfig } from "./config.js";
import type { DetectedState, Step } from "./plan.js";

/**
 * The Review screen (Operator Installation Experience V1). Rendered from the actual
 * config + detected state + plan, BEFORE any mutation. No secrets. No internal
 * implementation vocabulary (Prisma, Turbo, package paths, DATABASE_URL, env-file
 * names). Ends with a single consent handled by the caller.
 */

const LOCALE_NAMES: Record<string, string> = {
  "en-US": "English",
  "pt-BR": "Portuguese (Brazil)",
};

function localeLabel(code: string): string {
  return LOCALE_NAMES[code] ?? code;
}

/** Map a plan step to an operator-facing action line, or null to omit it. */
function actionFor(step: Step, config: InstallConfig): string | null {
  switch (step.id) {
    case "database":
      if (step.decision === "noop") return null;
      return config.db.mode === "create"
        ? "create the application database and its login where needed"
        : "check the database connection you provided";
    case "env":
      if (step.decision === "noop") return null;
      return "write the application configuration";
    case "migrate":
      if (step.decision === "noop") return null;
      return "set up the database structure";
    case "generate":
      return "prepare the application's data layer";
    case "permissions":
      return "load the permission catalogue";
    case "storage":
      return step.decision === "run" || step.decision === "confirm" ? "create the file-storage folder" : null;
    case "tenant":
      if (step.decision === "noop") return null;
      return "create the first workspace and its owner";
    case "provenance":
      return "record installation details (no secrets)";
    default:
      return null;
  }
}

export interface ReviewInput {
  appName: string;
  config: InstallConfig;
  detected: DetectedState;
  plan: Step[];
  dryRun: boolean;
}

export function renderReview(input: ReviewInput): string[] {
  const { config: c, plan, dryRun } = input;
  const L: string[] = [];
  const line = (s = ""): void => {
    L.push(s);
  };

  line("────────────────────────────────────────────────");
  line(dryRun ? "Preview — nothing will be changed" : "Review — nothing has changed yet");
  line("");

  line("Application");
  line(`  Name          ${input.appName}`);
  line(`  URL           ${c.appUrl}`);
  line(`  Language      ${localeLabel(c.defaultLocale)}`);
  line("");

  line("Database");
  if (c.db.mode === "create") {
    line(`  Server        ${c.db.host}:${c.db.port}`);
    line(`  Admin login   provided (used once, never stored)`);
    line(`  Database      ${c.db.name}${input.detected.dbDatabaseExists ? "  (exists — kept)" : "  (will be created)"}`);
    line(`  App login     ${c.db.role}${input.detected.dbRoleExists ? "  (exists — kept)" : "  (will be created)"}`);
    if (!input.detected.dbRoleExists) line(`  App password  generated securely`);
  } else {
    line(`  Connection    provided (checked, not changed)`);
    line(`  State         ${input.detected.dbClassification ?? "unknown"}`);
  }
  line("");

  line("File storage");
  line(`  Folder        ${c.storageRoot}${input.detected.storageRootExists ? "  (exists)" : "  (will be created)"}`);
  line("");

  line("Email");
  line(
    `  ${
      c.smtp.skip
        ? "not set up now — outside production, mail is captured locally for testing; in production, anything that needs to send an email (e.g. verifying a new sign-up) will fail until you configure it"
        : `${c.smtp.host}:${c.smtp.port ?? 587}`
    }`,
  );
  line("");

  if (c.proxyCompat) {
    line("Reverse proxy compatibility");
    line(`  CyberPanel/OpenLiteSpeed duplicate-Origin fix   will be enabled (PROTEUS_PROXY_COMPAT=${c.proxyCompat})`);
    line("");
  }

  line("First workspace");
  if (c.bootstrapTenant) {
    line(`  Workspace     ${c.bootstrapTenant.name || c.bootstrapTenant.slug}  (${c.bootstrapTenant.slug})`);
    line(`  Owner         ${c.bootstrapTenant.ownerEmail}`);
  } else {
    line("  not now — run `pnpm proteus workspace:create` after the app is running");
  }
  line("");

  const actions = plan
    .map((s) => actionFor(s, c))
    .filter((a): a is string => a !== null);
  // one non-plan action: secrets are always generated
  actions.splice(1, 0, "generate the application's secret keys");

  line("Proteus will:");
  for (const a of actions) line(`  • ${a}`);
  line("");
  line("Proteus will NOT:");
  line("  • send any email");
  line("  • restart or deploy anything");
  line("  • change DNS, TLS certificates, or your web server");
  line("  • modify or delete existing data");
  line("────────────────────────────────────────────────");

  return L;
}
