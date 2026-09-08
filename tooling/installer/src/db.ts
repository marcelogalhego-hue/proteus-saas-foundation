import type { DbCreateConfig } from "./config.js";
import { buildDatabaseUrl, IDENTIFIER_RE } from "./config.js";
import { redact } from "./redact.js";

/** Re-exported from `./config.js` (kept importable from `./db.js` for callers). */
export { buildDatabaseUrl };

/**
 * PostgreSQL work for the installer (ADR-016 §10, §34). All admin DDL lives HERE
 * (in `@proteus/installer`), never in `@proteus/database`. `pg` is loaded
 * dynamically (optional dependency) so the package builds/tests without it;
 * tests inject a fake `PgConnector`. No `psql`/`createdb`/`createuser`
 * subprocess. Reads use bind params; the two `CREATE` DDLs use validated,
 * double-quoted identifiers and a base64url password (no escaping hazard).
 */

export interface PgSession {
  query(text: string, params?: unknown[]): Promise<{ rows: Array<Record<string, unknown>> }>;
  end(): Promise<void>;
}

export interface PgConnector {
  connect(connectionUrl: string): Promise<PgSession>;
}

/** The real connector — dynamic `import("pg")` (defeats TS module resolution). */
export function realPgConnector(): PgConnector {
  return {
    async connect(connectionUrl: string): Promise<PgSession> {
      const modName = "pg";
      let pg: { Client: new (c: { connectionString: string }) => unknown };
      try {
        pg = (await import(modName)) as never;
      } catch {
        throw new Error(
          "The `pg` package is not installed. It is required for --create-database and database " +
            "connectivity probes. Install it in the installer workspace: `pnpm --filter @proteus/installer add pg`.",
        );
      }
      const client = new pg.Client({ connectionString: connectionUrl }) as {
        connect(): Promise<void>;
        query(t: string, p?: unknown[]): Promise<{ rows: Array<Record<string, unknown>> }>;
        end(): Promise<void>;
      };
      await client.connect();
      return {
        query: (t, p) => client.query(t, p),
        end: () => client.end(),
      };
    },
  };
}

function quoteIdent(id: string): string {
  if (!IDENTIFIER_RE.test(id)) throw new Error(`unsafe SQL identifier: "${id}"`);
  return `"${id}"`;
}

// ---------------------------------------------------------------------------
// Mode B — bring-your-own DATABASE_URL: validate only
// ---------------------------------------------------------------------------

export type DbClassification = "empty" | "proteus" | "foreign";

export interface ConnectivityReport {
  reachable: boolean;
  isSuperuser: boolean;
  canCreateInPublic: boolean;
  classification: DbClassification;
  error?: string;
}

const PROTEUS_TABLES = new Set([
  "_prisma_migrations",
  "user",
  "session",
  "account",
  "verification",
  "twoFactor",
  "tenant",
  "tenant_membership",
  "permission_definition",
  "role",
  "role_permission",
  "role_assignment",
  "audit_event",
  "system_audit_event",
  "stored_file",
  "tenant_invite",
]);

export async function probeConnectivity(conn: PgConnector, url: string): Promise<ConnectivityReport> {
  let session: PgSession | undefined;
  try {
    session = await conn.connect(url);
    await session.query("SELECT 1");
    const su = await session.query("SELECT current_setting('is_superuser') AS v");
    const isSuperuser = String(su.rows[0]?.v).toLowerCase() === "on";
    const cc = await session.query(
      "SELECT has_schema_privilege(current_user, 'public', 'CREATE') AS v",
    );
    const canCreateInPublic = cc.rows[0]?.v === true;
    const tbl = await session.query(
      "SELECT tablename FROM pg_tables WHERE schemaname = 'public'",
    );
    const names = tbl.rows.map((r) => String(r.tablename));
    let classification: DbClassification;
    if (names.length === 0) classification = "empty";
    else if (names.every((n) => PROTEUS_TABLES.has(n))) classification = "proteus";
    else classification = "foreign";
    return { reachable: true, isSuperuser, canCreateInPublic, classification };
  } catch (e) {
    return {
      reachable: false,
      isSuperuser: false,
      canCreateInPublic: false,
      classification: "foreign",
      error: redact((e as Error).message),
    };
  } finally {
    await session?.end().catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Mode A — opt-in create app role + app db (NON-destructive)
// ---------------------------------------------------------------------------

export interface ModeAPlan {
  createRole: boolean;
  createDatabase: boolean;
  roleExists: boolean;
  databaseExists: boolean;
  statements: string[]; // for --dry-run preview (password already redacted)
  warnings: string[];
}

/** Compute what Mode A WOULD do. Read-only. Never emits DROP/ALTER/TRUNCATE. */
export async function planModeA(conn: PgConnector, cfg: DbCreateConfig): Promise<ModeAPlan> {
  const role = quoteIdent(cfg.role);
  const db = quoteIdent(cfg.name);
  const session = await conn.connect(cfg.adminDatabaseUrl);
  try {
    const r = await session.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [cfg.role]);
    const d = await session.query("SELECT 1 FROM pg_database WHERE datname = $1", [cfg.name]);
    const roleExists = r.rows.length > 0;
    const databaseExists = d.rows.length > 0;
    const statements: string[] = [];
    const warnings: string[] = [];
    if (!roleExists) {
      statements.push(
        `CREATE ROLE ${role} LOGIN PASSWORD '<redacted>' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;`,
      );
    } else {
      warnings.push(`role "${cfg.role}" already exists — NOT modified; ensure DATABASE_URL uses its real password.`);
    }
    if (!databaseExists) {
      statements.push(`CREATE DATABASE ${db} OWNER ${role} ENCODING 'UTF8' TEMPLATE template0;`);
      statements.push(`REVOKE ALL ON DATABASE ${db} FROM PUBLIC;`);
      statements.push(`GRANT CONNECT, TEMPORARY ON DATABASE ${db} TO ${role};`);
    } else {
      warnings.push(`database "${cfg.name}" already exists — NOT recreated.`);
    }
    return { createRole: !roleExists, createDatabase: !databaseExists, roleExists, databaseExists, statements, warnings };
  } finally {
    await session.end().catch(() => {});
  }
}

/**
 * Apply the Mode A plan. `password` is the freshly generated app-role password
 * (only used if the role is being created). NEVER logs the password. Emits ONLY
 * CREATE ROLE / CREATE DATABASE / REVOKE / GRANT — no DROP/ALTER/TRUNCATE.
 */
export async function applyModeA(
  conn: PgConnector,
  cfg: DbCreateConfig,
  plan: ModeAPlan,
  password: string,
): Promise<void> {
  const role = quoteIdent(cfg.role);
  const db = quoteIdent(cfg.name);
  const pwLiteral = `'${password.replace(/'/g, "''")}'`; // base64url has no quotes; still defensive
  const session = await conn.connect(cfg.adminDatabaseUrl);
  try {
    if (plan.createRole) {
      await session.query(
        `CREATE ROLE ${role} LOGIN PASSWORD ${pwLiteral} NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS`,
      );
    }
    if (plan.createDatabase) {
      await session.query(`CREATE DATABASE ${db} OWNER ${role} ENCODING 'UTF8' TEMPLATE template0`);
      await session.query(`REVOKE ALL ON DATABASE ${db} FROM PUBLIC`);
      await session.query(`GRANT CONNECT, TEMPORARY ON DATABASE ${db} TO ${role}`);
    }
  } finally {
    await session.end().catch(() => {});
  }
}

