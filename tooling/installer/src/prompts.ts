import { isLocalHost, type RawInput } from "./config.js";
import type { DerivedDefaults } from "./derive.js";

/**
 * Thin interactive prompt layer (ADR-016 §5, Operator Installation Experience V1).
 * It ONLY gathers a `RawInput` — no validation or business logic here (that
 * lives in `config.assembleConfig`, the one shared path). Injectable IO so tests
 * never touch a real TTY.
 *
 * The default flow asks SEMANTIC questions about the operator's application and
 * infrastructure — never a `postgresql://…` URL, never SSL-mode jargon, never
 * internal file paths. Technical controls live behind `--advanced`.
 */

const CH_ETX = String.fromCharCode(3); // Ctrl-C
const CH_DEL = String.fromCharCode(127); // backspace
const CH_BS = String.fromCharCode(8);

export interface PromptIO {
  question(prompt: string): Promise<string>;
  /** Read a secret with terminal echo disabled. */
  secret(prompt: string): Promise<string>;
  /** `defaultYes` controls what a blank answer (Enter) resolves to; the
   *  prompt's own `[y/N]`/`[Y/n]` suffix reflects it. Default: no. */
  confirm(prompt: string, defaultYes?: boolean): Promise<boolean>;
  /** Optional: print a non-prompt line (section headers). No-op if absent. */
  print?(line: string): void;
  close(): void;
}

/** Real IO backed by `node:readline/promises`, with echo-off for secrets. */
export async function realPromptIO(): Promise<PromptIO> {
  const { createInterface } = await import("node:readline/promises");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return {
    question: (p) => rl.question(p),
    print: (line) => process.stdout.write(`${line}\n`),
    async secret(p) {
      process.stdout.write(p);
      const stdin = process.stdin;
      const wasRaw = Boolean(stdin.isRaw);
      if (stdin.isTTY) stdin.setRawMode(true);
      let buf = "";
      return await new Promise<string>((resolve) => {
        const onData = (d: Buffer): void => {
          const s = d.toString("utf8");
          if (s === "\r" || s === "\n" || s === "\r\n") {
            stdin.removeListener("data", onData);
            if (stdin.isTTY) stdin.setRawMode(wasRaw);
            process.stdout.write("\n");
            resolve(buf);
          } else if (s === CH_ETX) {
            process.stdout.write("\n");
            process.exit(130);
          } else if (s === CH_DEL || s === CH_BS) {
            buf = buf.slice(0, -1);
          } else {
            buf += s;
          }
        };
        stdin.on("data", onData);
      });
    },
    async confirm(p, defaultYes = false) {
      const a = (await rl.question(`${p} ${defaultYes ? "[Y/n]" : "[y/N]"} `)).trim().toLowerCase();
      if (a === "") return defaultYes;
      return a === "y" || a === "yes";
    },
    close: () => rl.close(),
  };
}

export interface CollectOptions {
  advanced?: boolean;
  derived?: DerivedDefaults;
  /** True when `/usr/local/CyberCP` was detected on this host (ADR-009 operator UX). */
  cyberPanelDetected?: boolean;
}

export async function collectInteractive(
  io: PromptIO,
  base: RawInput,
  opts: CollectOptions = {},
): Promise<RawInput> {
  const r: RawInput = { ...base };
  const d = opts.derived;
  const advanced = Boolean(opts.advanced);

  /** Prompt with an optional `[default]`. Returns `cur` if already set, the
   *  default on a blank line, or the typed value. */
  const ask = async (cur: string | undefined, label: string, def?: string): Promise<string | undefined> => {
    if (cur !== undefined && cur !== "") return cur;
    const suffix = def ? ` [${def}]` : "";
    const v = (await io.question(`${label}${suffix}: `)).trim();
    if (v === "") return def ?? undefined;
    return v;
  };

  // ── 1/5 · Application ──────────────────────────────────────────────
  io.print?.("\n── 1/5 · Application ──────────────────────────────");
  r.appUrl = await ask(r.appUrl, "Public URL of this application (e.g. https://app.example.com)");
  r.appName = await ask(r.appName, "Display name", d?.projectName);
  if (advanced) {
    r.defaultLocale = await ask(r.defaultLocale, "Language code", d?.defaultLocale ?? "en-US");
    r.environmentName = await ask(r.environmentName, "Environment name", d?.environmentName ?? "production");
  } else {
    r.defaultLocale = r.defaultLocale ?? d?.defaultLocale ?? "en-US";
    r.environmentName = r.environmentName ?? d?.environmentName ?? "production";
  }

  // ── 2/5 · Database ────────────────────────────────────────────────
  if (!r.createDatabase && !r.databaseUrl && !(r.dbName && r.dbUser)) {
    io.print?.("\n── 2/5 · Database ─────────────────────────────────");
    const mode = (
      await io.question(
        "How should Proteus set up the database?\n" +
          "  1) Create a new database and login   (needs a temporary PostgreSQL admin login)\n" +
          "  2) Use a database you already created\n" +
          "  [1]: ",
      )
    ).trim();

    if (mode === "2") {
      // Existing database — semantic fields; the installer builds the
      // connection string internally.
      r.dbHost = await ask(r.dbHost, "  PostgreSQL host", d?.dbHost ?? "localhost");
      r.dbPort = await ask(r.dbPort, "  PostgreSQL port", d?.dbPort ?? "5432");
      r.dbName = await ask(r.dbName, "  Database name", d?.appDatabaseName);
      r.dbUser = await ask(r.dbUser, "  Database login (user)", d?.appDatabaseRole);
      r.dbPassword = r.dbPassword ?? (await io.secret("  Database password: "));
      if (advanced) r.sslmode = await ask(r.sslmode, "  SSL mode", "auto");
    } else {
      // Create — semantic admin + application fields. NEVER asks for a URL.
      r.createDatabase = true;
      r.dbHost = await ask(r.dbHost, "  PostgreSQL host", d?.dbHost ?? "localhost");
      r.dbPort = await ask(r.dbPort, "  PostgreSQL port", d?.dbPort ?? "5432");
      if (isLocalHost(r.dbHost ?? "") && !r.adminUser) {
        const suggested = d?.bootstrapDatabaseRole ?? "proteus_installer";
        io.print?.(
          "\n  Proteus needs a temporary PostgreSQL admin login that can create databases and logins.\n" +
            "  If you haven't created one yet, run this once as a PostgreSQL superuser:\n" +
            "    sudo -u postgres psql -c \\\n" +
            `      "CREATE ROLE ${suggested} LOGIN PASSWORD '<choose a password>' CREATEDB CREATEROLE NOSUPERUSER;"`,
        );
      }
      r.adminUser = await ask(r.adminUser, "  Installer/admin login", d?.bootstrapDatabaseRole);
      r.adminPassword = r.adminPassword ?? (await io.secret("  Installer/admin password: "));
      r.dbName = await ask(r.dbName, "  Application database name", d?.appDatabaseName);
      r.dbRole = await ask(r.dbRole, "  Application database login", d?.appDatabaseRole);
      if (advanced) {
        r.adminDbName = await ask(r.adminDbName, "  Admin database", "postgres");
        r.sslmode = await ask(r.sslmode, "  SSL mode", "auto");
      }
      // The application login's password is generated by Proteus.
    }
  }

  // ── 3/5 · File storage ────────────────────────────────────────────
  io.print?.("\n── 3/5 · File storage ─────────────────────────────");
  r.storageRoot = await ask(
    r.storageRoot,
    "Folder for uploaded files (on disk, outside the app)",
    d?.storageRoot,
  );

  // ── 4/5 · Email ──────────────────────────────────────────────────
  if (!r.smtpSkip && !r.smtpHost) {
    io.print?.("\n── 4/5 · Email ────────────────────────────────────");
    const withMail = await io.confirm("Set up outbound email now?");
    if (withMail) {
      r.smtpHost = await ask(r.smtpHost, "  SMTP host");
      r.smtpPort = await ask(r.smtpPort, "  SMTP port", "587");
      r.smtpUser = await ask(r.smtpUser, "  SMTP username");
      r.smtpPassword = r.smtpPassword ?? (await io.secret("  SMTP password: "));
      r.smtpFrom = await ask(r.smtpFrom, "  From address");
    } else {
      r.smtpSkip = true;
    }
  }

  // ── 5/5 · First workspace & owner ────────────────────────────────
  if (!r.bootstrapOwnerEmail) {
    io.print?.("\n── 5/5 · First workspace & owner ──────────────────");
    const withWorkspace = await io.confirm(
      "Create the first workspace and owner now?\n" +
        "  (needs a person who has already signed up and verified their email in the app)",
    );
    if (withWorkspace) {
      r.bootstrapName = await ask(r.bootstrapName, "  Workspace name", d?.workspaceName);
      r.bootstrapSlug = await ask(r.bootstrapSlug, "  Workspace short name (slug)", d?.workspaceSlug);
      r.bootstrapOwnerEmail = await ask(r.bootstrapOwnerEmail, "  Owner email");
    }
  }

  // ── Reverse proxy (only when CyberPanel is present) ────────────────
  if (opts.cyberPanelDetected && !r.enableCyberPanelCompat) {
    io.print?.("\n── Reverse proxy ───────────────────────────────────");
    io.print?.("CyberPanel was detected on this server (/usr/local/CyberCP).");
    r.enableCyberPanelCompat = await io.confirm(
      "CyberPanel's OpenLiteSpeed integration is known to duplicate the browser's Origin header, " +
        "which can break sign-in behind it. Enable Proteus's compatibility fix for this?",
      true,
    );
  }

  return r;
}
