import type { RawInput } from "./config.js";

/**
 * Thin interactive prompt layer (ADR-016 §5). It ONLY gathers a `RawInput` — no
 * validation or business logic here (that lives in `config.assembleConfig`, the
 * one shared path). Injectable IO so tests never touch a real TTY.
 */

const CH_ETX = String.fromCharCode(3); // Ctrl-C
const CH_DEL = String.fromCharCode(127); // backspace
const CH_BS = String.fromCharCode(8);

export interface PromptIO {
  question(prompt: string): Promise<string>;
  /** Read a secret with terminal echo disabled. */
  secret(prompt: string): Promise<string>;
  confirm(prompt: string): Promise<boolean>;
  close(): void;
}

/** Real IO backed by `node:readline/promises`, with echo-off for secrets. */
export async function realPromptIO(): Promise<PromptIO> {
  const { createInterface } = await import("node:readline/promises");
  const rl = createInterface({ input: process.stdin, output: process.stdout });
  return {
    question: (p) => rl.question(p),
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
    async confirm(p) {
      const a = (await rl.question(`${p} [y/N] `)).trim().toLowerCase();
      return a === "y" || a === "yes";
    },
    close: () => rl.close(),
  };
}

export async function collectInteractive(io: PromptIO, base: RawInput): Promise<RawInput> {
  const r: RawInput = { ...base };
  const ask = async (cur: string | undefined, prompt: string): Promise<string | undefined> => {
    if (cur !== undefined && cur !== "") return cur;
    const v = (await io.question(prompt)).trim();
    return v === "" ? undefined : v;
  };

  r.appUrl = await ask(r.appUrl, "Public application URL (e.g. https://app.example.com): ");
  r.environmentName = await ask(r.environmentName, "Environment name [production]: ");

  if (!r.createDatabase && !r.databaseUrl && !(r.dbName && r.dbUser)) {
    const mode = (
      await io.question(
        "Database:\n" +
          "  (1) Use an existing PostgreSQL database (enter connection details)\n" +
          "  (2) Let Proteus create a dedicated role + database\n" +
          "  (3) Paste a full DATABASE_URL\n" +
          "  [1]: ",
      )
    ).trim();
    if (mode === "2") {
      r.createDatabase = true;
      r.dbHost = await ask(r.dbHost, "  DB host [localhost]: ");
      r.dbPort = await ask(r.dbPort, "  DB port [5432]: ");
      r.dbName = await ask(r.dbName, "  App database name to create (^[a-z][a-z0-9_]*$): ");
      r.dbRole = await ask(r.dbRole, "  App role name to create (^[a-z][a-z0-9_]*$): ");
      r.sslmode = await ask(r.sslmode, "  SSL [auto]: ");
      r.adminDatabaseUrl = r.adminDatabaseUrl ?? (await io.secret("  Admin connection URL (memory-only, not stored): "));
    } else if (mode === "3") {
      r.databaseUrl = r.databaseUrl ?? (await io.secret("  DATABASE_URL (memory-only until written): "));
    } else {
      // Case 1 — an EXISTING database. The installer builds DATABASE_URL from
      // these fields; the operator never composes it. The database may have
      // been created by anything.
      r.dbHost = await ask(r.dbHost, "  Host [localhost]: ");
      r.dbPort = await ask(r.dbPort, "  Port [5432]: ");
      r.dbName = await ask(r.dbName, "  Database name: ");
      r.dbUser = await ask(r.dbUser, "  Database user: ");
      r.dbPassword = r.dbPassword ?? (await io.secret("  Database password: "));
      r.sslmode = await ask(r.sslmode, "  SSL [auto]: ");
    }
  }

  r.storageRoot = await ask(r.storageRoot, "Local storage root — absolute path OUTSIDE the repo and any web root: ");

  if (!r.smtpSkip && !r.smtpHost) {
    const withMail = await io.confirm("Configure SMTP mail now?");
    if (withMail) {
      r.smtpHost = await ask(r.smtpHost, "  SMTP host: ");
      r.smtpPort = await ask(r.smtpPort, "  SMTP port [587]: ");
      r.smtpUser = await ask(r.smtpUser, "  SMTP user: ");
      r.smtpPassword = r.smtpPassword ?? (await io.secret("  SMTP password: "));
      r.smtpFrom = await ask(r.smtpFrom, "  SMTP from address: ");
    } else {
      r.smtpSkip = true;
    }
  }
  return r;
}
