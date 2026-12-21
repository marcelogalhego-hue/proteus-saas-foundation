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
          "Proteus could not load its PostgreSQL driver. This usually means `pnpm install` did not " +
            "finish. Run `pnpm install` again in this project, then re-run. Safe to re-run: yes.",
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

/** Operator-facing failure category for a failed connection attempt. */
export type ConnErrorKind = "unreachable" | "auth" | "role-missing" | "missing-db" | "unknown";

export interface ConnectivityReport {
  reachable: boolean;
  isSuperuser: boolean;
  canCreateInPublic: boolean;
  classification: DbClassification;
  error?: string;
  errorKind?: ConnErrorKind;
}

/** Classify a raw pg/libpq connection error into an operator-facing category. */
export function classifyConnError(message: string): ConnErrorKind {
  const m = message.toLowerCase();
  // Checked BEFORE the generic auth bucket: "role ... does not exist" means the
  // login was never created (e.g. the suggested Mode A bootstrap role) — a
  // fundamentally different, more actionable case than a wrong password.
  if (/role .* does not exist/.test(m)) return "role-missing";
  if (/password authentication failed|no password supplied|authentication failed|pg_hba/.test(m)) {
    return "auth";
  }
  if (/database .* does not exist/.test(m)) return "missing-db";
  if (/econnrefused|enotfound|etimedout|timeout|could not connect|connection refused|no such host|ehostunreach|network is unreachable|server closed the connection/.test(m)) {
    return "unreachable";
  }
  return "unknown";
}

export interface AdminPrivReport {
  reachable: boolean;
  authOk: boolean;
  canCreateDb: boolean;
  canCreateRole: boolean;
  isSuperuser: boolean;
  error?: string;
  errorKind?: ConnErrorKind;
}

/**
 * Read-only check of the admin/bootstrap connection: can it be reached, does it
 * authenticate, and does `current_user` have CREATEDB + CREATEROLE? No mutation.
 */
export async function probeAdmin(conn: PgConnector, adminUrl: string): Promise<AdminPrivReport> {
  let session: PgSession | undefined;
  try {
    session = await conn.connect(adminUrl);
    const r = await session.query(
      "SELECT rolcreatedb, rolcreaterole, rolsuper FROM pg_roles WHERE rolname = current_user",
    );
    const row = r.rows[0] ?? {};
    const isSuperuser = row.rolsuper === true;
    return {
      reachable: true,
      authOk: true,
      canCreateDb: isSuperuser || row.rolcreatedb === true,
      canCreateRole: isSuperuser || row.rolcreaterole === true,
      isSuperuser,
    };
  } catch (e) {
    const msg = redact((e as Error).message);
    return {
      reachable: false,
      authOk: false,
      canCreateDb: false,
      canCreateRole: false,
      isSuperuser: false,
      error: msg,
      errorKind: classifyConnError((e as Error).message),
    };
  } finally {
    await session?.end().catch(() => {});
  }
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
      errorKind: classifyConnError((e as Error).message),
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
      // PostgreSQL 16+ requires the connected role to hold SET privilege on
      // the target owner role before `CREATE DATABASE ... OWNER` will
      // succeed (`must be able to SET ROLE "<role>"`) — CREATEROLE alone
      // does not confer this, and creating a role never makes the creator a
      // member of it. Self-grant that membership only for the duration of
      // the CREATE DATABASE statement, then revoke it immediately — see
      // `applyModeA` for the bracketing.
      statements.push(`GRANT ${role} TO CURRENT_USER;`);
      statements.push(`CREATE DATABASE ${db} OWNER ${role} ENCODING 'UTF8' TEMPLATE template0;`);
      statements.push(`REVOKE ALL ON DATABASE ${db} FROM PUBLIC;`);
      statements.push(`GRANT CONNECT, TEMPORARY ON DATABASE ${db} TO ${role};`);
      statements.push(`REVOKE ${role} FROM CURRENT_USER;`);
    } else {
      warnings.push(`database "${cfg.name}" already exists — NOT recreated.`);
    }
    return { createRole: !roleExists, createDatabase: !databaseExists, roleExists, databaseExists, statements, warnings };
  } finally {
    await session.end().catch(() => {});
  }
}

// ---------------------------------------------------------------------------
// Test database (ADR-026) — create the DATABASE only, for a role that
// already exists (the same app role `DATABASE_URL` already uses). Narrower
// than Mode A: no role creation, no generated password — `TEST_DATABASE_URL`
// already carries real credentials for an existing login.
// ---------------------------------------------------------------------------

export interface TestDbCreatePlan {
  roleExists: boolean;
  databaseExists: boolean;
  willCreateDatabase: boolean;
  statements: string[];
  warnings: string[];
}

/** Read-only. Never emits DROP/ALTER/TRUNCATE. */
export async function planTestDatabaseCreate(
  conn: PgConnector,
  adminDatabaseUrl: string,
  dbName: string,
  ownerRole: string,
): Promise<TestDbCreatePlan> {
  const role = quoteIdent(ownerRole);
  const db = quoteIdent(dbName);
  const session = await conn.connect(adminDatabaseUrl);
  try {
    const r = await session.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [ownerRole]);
    const d = await session.query("SELECT 1 FROM pg_database WHERE datname = $1", [dbName]);
    const roleExists = r.rows.length > 0;
    const databaseExists = d.rows.length > 0;
    const statements: string[] = [];
    const warnings: string[] = [];
    if (!roleExists) {
      warnings.push(
        `the role "${ownerRole}" (from TEST_DATABASE_URL) does not exist — create it first (it is normally the same role DATABASE_URL already uses), then re-run.`,
      );
    } else if (!databaseExists) {
      statements.push(`GRANT ${role} TO CURRENT_USER;`);
      statements.push(`CREATE DATABASE ${db} OWNER ${role} ENCODING 'UTF8' TEMPLATE template0;`);
      statements.push(`REVOKE ALL ON DATABASE ${db} FROM PUBLIC;`);
      statements.push(`GRANT CONNECT, TEMPORARY ON DATABASE ${db} TO ${role};`);
      statements.push(`REVOKE ${role} FROM CURRENT_USER;`);
    } else {
      warnings.push(`database "${dbName}" already exists — not recreated.`);
    }
    return { roleExists, databaseExists, willCreateDatabase: roleExists && !databaseExists, statements, warnings };
  } finally {
    await session.end().catch(() => {});
  }
}

/** Apply the plan. Emits ONLY CREATE DATABASE / REVOKE / GRANT — no DROP/ALTER/TRUNCATE, no role creation. */
export async function applyTestDatabaseCreate(
  conn: PgConnector,
  adminDatabaseUrl: string,
  dbName: string,
  ownerRole: string,
): Promise<void> {
  const role = quoteIdent(ownerRole);
  const db = quoteIdent(dbName);
  const session = await conn.connect(adminDatabaseUrl);
  try {
    // See the matching comment in `applyModeA`: PostgreSQL 16+ requires
    // SET-ROLE privilege on the target owner for `CREATE DATABASE ... OWNER`
    // to succeed. Self-grant only around this one statement, never standing.
    await session.query(`GRANT ${role} TO CURRENT_USER`);
    try {
      await session.query(`CREATE DATABASE ${db} OWNER ${role} ENCODING 'UTF8' TEMPLATE template0`);
      await session.query(`REVOKE ALL ON DATABASE ${db} FROM PUBLIC`);
      await session.query(`GRANT CONNECT, TEMPORARY ON DATABASE ${db} TO ${role}`);
    } finally {
      await session.query(`REVOKE ${role} FROM CURRENT_USER`).catch(() => {});
    }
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
      // See the matching comment in `planModeA`: PostgreSQL 16+ (including
      // 18) requires SET-ROLE privilege on the target owner for `CREATE
      // DATABASE ... OWNER` to succeed, which a bare CREATEROLE bootstrap
      // role does not have — not even for a role it just created itself.
      // Grant ourselves that membership only around the one statement that
      // needs it (never SUPERUSER, no standing privilege), and revoke it
      // again even if CREATE DATABASE fails, so a failed/partial attempt
      // never leaves the bootstrap role holding it. This runs whenever the
      // database still needs creating — including a re-run after a partial
      // state where the role already exists but the database does not.
      await session.query(`GRANT ${role} TO CURRENT_USER`);
      try {
        await session.query(`CREATE DATABASE ${db} OWNER ${role} ENCODING 'UTF8' TEMPLATE template0`);
        await session.query(`REVOKE ALL ON DATABASE ${db} FROM PUBLIC`);
        await session.query(`GRANT CONNECT, TEMPORARY ON DATABASE ${db} TO ${role}`);
      } finally {
        await session.query(`REVOKE ${role} FROM CURRENT_USER`).catch(() => {});
      }
    }
  } finally {
    await session.end().catch(() => {});
  }
}

