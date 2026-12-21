import { parseArgs } from "node:util";

import { isSupportedLocale, type ProxyCompatMode } from "@proteus/config";

/**
 * The single normalized `InstallConfig` (ADR-016 §5, §8). Interactive prompts
 * and non-interactive flags/env both produce a `RawInput`; `assembleConfig`
 * normalizes + validates it into `InstallConfig`. NOTHING product-specific.
 */

export type DbMode = "url" | "create";

export interface DbUrlConfig {
  readonly mode: "url";
  /**
   * The app role's connection URL (validated, never logged). It may have been
   * supplied directly, or built INTERNALLY from friendly split fields
   * (host/port/name/user/password/ssl) — the operator never has to compose it.
   */
  readonly databaseUrl: string;
}

export type SslMode = "prefer" | "require" | "disable" | "allow" | "verify-ca" | "verify-full";

/**
 * Resolve an SSL choice for a `pg`-driven connection (Clean-room V1 fix).
 *
 * `"auto"` / empty → `disable` for a local connection, `require` for a remote
 * host.
 *
 * WHY LOCAL RESOLVES TO `disable`, NOT `prefer`: `node-postgres` ("pg", this
 * installer's driver — see `db.ts`) has NO opportunistic-TLS behavior. Its
 * connection-string parser (`pg-connection-string`) maps `sslmode=prefer` (and
 * `require`/`verify-ca`/`verify-full`) to the SAME truthy `ssl` config as
 * `require` — there is no "try TLS, fall back to plaintext" step. When the
 * driver then receives the server's plaintext-only 'N' response to its TLS
 * negotiation, it errors hard: `"The server does not support SSL
 * connections"` (`pg/lib/connection.js`) — REGARDLESS of which of
 * prefer/require/verify-* was requested. `prefer` is therefore not a safe
 * "auto-detect" value in this driver stack; it behaves exactly like `require`.
 * Most local/self-hosted PostgreSQL installs do not have TLS configured at
 * all, so treating local `auto` as `require`-equivalent broke the single most
 * common installation (a plain local PostgreSQL). `disable` is the coherent
 * default for `auto` + local: it matches how `psql` and most local tooling
 * behave by default, and TLS adds no confidentiality benefit for traffic that
 * never leaves the machine (a Unix-socket host, matched by `isLocalHost`,
 * never negotiates TLS at all).
 *
 * A REMOTE host still resolves `auto` to `require` — encryption is the
 * security-conscious default for a connection leaving the machine, and a
 * remote PostgreSQL that genuinely has no TLS is a real thing to surface, not
 * paper over.
 *
 * Advanced/explicit values (`--sslmode`) are NEVER touched by this function —
 * an operator who explicitly asks for `prefer`/`require`/`verify-full`/etc.
 * still gets exactly that value, including its `require`-like behavior in
 * `pg` for a local host, should they choose it deliberately.
 */
export function resolveSslMode(raw: string | undefined, host: string): SslMode {
  const v = (raw ?? "auto").trim().toLowerCase();
  if (v === "" || v === "auto") return isLocalHost(host) ? "disable" : "require";
  if (["prefer", "require", "disable", "allow", "verify-ca", "verify-full"].includes(v)) return v as SslMode;
  throw new Error(`SSL mode "${raw}" is not valid (use auto | prefer | require | disable | allow | verify-ca | verify-full).`);
}

/**
 * Build a `postgresql://` URL from parts. Credentials are `encodeURIComponent`d;
 * an empty password omits the `:` entirely (peer / trust auth). Generic
 * PostgreSQL — no provider/tool assumptions.
 */
export function buildDatabaseUrl(parts: {
  user: string;
  password: string;
  host: string;
  port: number;
  name: string;
  sslmode: string;
}): string {
  const host = parts.host || "localhost";
  const auth = parts.password
    ? `${encodeURIComponent(parts.user)}:${encodeURIComponent(parts.password)}`
    : encodeURIComponent(parts.user);
  return `postgresql://${auth}@${host}:${parts.port}/${encodeURIComponent(parts.name)}?schema=public&sslmode=${parts.sslmode}`;
}

export interface DbCreateConfig {
  readonly mode: "create";
  readonly host: string;
  readonly port: number;
  readonly name: string; // ^[a-z][a-z0-9_]{0,62}$
  readonly role: string; // ^[a-z][a-z0-9_]{0,62}$
  readonly sslmode: SslMode;
  /** Admin connection URL — MEMORY ONLY, never persisted, never logged. */
  readonly adminDatabaseUrl: string;
}

export type DbConfig = DbUrlConfig | DbCreateConfig;

export interface SmtpConfig {
  readonly skip: boolean;
  readonly host?: string;
  readonly port?: number;
  readonly secure?: boolean;
  readonly user?: string;
  readonly password?: string;
  readonly from?: string;
}

export interface BootstrapTenantConfig {
  readonly slug: string;
  readonly name: string;
  readonly ownerEmail: string;
}

export interface InstallConfig {
  readonly appUrl: string; // -> BETTER_AUTH_URL
  /** Display name only (Review screen, provenance) — not persisted to app env. */
  readonly appName?: string;
  readonly environmentName: string;
  readonly defaultLocale: string;
  readonly db: DbConfig;
  /** Provided only if the operator pre-set one; else the installer generates. */
  readonly betterAuthSecret?: string;
  readonly smtp: SmtpConfig;
  readonly storageRoot: string;
  readonly storageMaxBytes?: number;
  readonly inviteTtlHours?: number;
  readonly inviteResendCooldownSeconds?: number;
  readonly bootstrapTenant?: BootstrapTenantConfig;
  readonly registryPath?: string;
  /** ADR-009, opt-in only. Set only when the operator explicitly confirmed it
   *  (interactively, after CyberPanel was detected) or passed
   *  `--enable-cyberpanel-compat`. Never inferred or auto-enabled. */
  readonly proxyCompat?: ProxyCompatMode;
}

export interface RawInput {
  appUrl?: string;
  environmentName?: string;
  defaultLocale?: string;
  databaseUrl?: string;
  /** `test-db:init` (ADR-026) — the dedicated test database URL. Never a fallback source for `databaseUrl` or vice versa. */
  testDatabaseUrl?: string;
  createDatabase?: boolean;
  dbHost?: string;
  dbPort?: string;
  dbName?: string;
  dbRole?: string;
  /** Mode B (existing DB) split field — the existing database USER. */
  dbUser?: string;
  /** Mode B split field — the existing user's password (interactive/env only, never a flag). */
  dbPassword?: string;
  sslmode?: string;
  adminDatabaseUrl?: string;
  /** Mode A — semantic admin/bootstrap-role fields (the operator never composes a URL). */
  adminUser?: string;
  /** Mode A admin password — interactive/env only, NEVER a command-line flag. */
  adminPassword?: string;
  adminDbName?: string;
  /** Display name for the application (Review screen + provenance). */
  appName?: string;
  betterAuthSecret?: string;
  smtpSkip?: boolean;
  smtpHost?: string;
  smtpPort?: string;
  smtpSecure?: boolean;
  smtpUser?: string;
  smtpPassword?: string;
  smtpFrom?: string;
  storageRoot?: string;
  storageMaxBytes?: string;
  inviteTtlHours?: string;
  inviteResendCooldownSeconds?: string;
  bootstrapSlug?: string;
  bootstrapName?: string;
  bootstrapOwnerEmail?: string;
  /** `platform-admin:set` — the email of the (already verified) user to
   *  assign/replace as the installation's SINGLE Platform Admin. */
  platformAdminEmail?: string;
  registryPath?: string;
  /** `proteus create` — the Proteus source tree to copy from (default: cwd / this checkout). */
  source?: string;
  /** Explicit operator consent (interactive confirm, or `--enable-cyberpanel-compat`)
   *  to enable ADR-009's `PROTEUS_PROXY_COMPAT=cyberpanel-ols`. `undefined`/`false`
   *  -> not enabled (the opt-in default). */
  enableCyberPanelCompat?: boolean;
}

// ---------------------------------------------------------------------------
// Pure validators (replicated here — @proteus/config's server validators are
// `import "server-only"` and cannot be loaded by a plain-Node CLI). Kept in
// sync with getAuthEnv / getStorageEnv / getMailEnv / getInviteEnv.
// ---------------------------------------------------------------------------

export const IDENTIFIER_RE = /^[a-z][a-z0-9_]{0,62}$/;
export const MIN_SECRET_LENGTH = 32;
export const DEFAULT_INVITE_TTL_HOURS = 72;
export const DEFAULT_INVITE_RESEND_COOLDOWN_SECONDS = 60;
export const DEFAULT_STORAGE_MAX_BYTES = 100 * 1024 * 1024;
const WEB_ROOT_SEGMENTS = new Set(["public", "public_html", "www", "htdocs", "static", "dist", "build"]);

export function validateAppUrl(raw: string): { ok: true; value: string } | { ok: false; error: string } {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return { ok: false, error: `appUrl "${raw}" is not a valid absolute URL.` };
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") {
    return { ok: false, error: `appUrl must be http(s), got "${u.protocol}".` };
  }
  const isLocal = u.hostname === "localhost" || u.hostname === "127.0.0.1" || u.hostname === "[::1]";
  if (u.protocol === "http:" && !isLocal) {
    return { ok: false, error: "appUrl must be https:// (http:// is only allowed for localhost)." };
  }
  if ((u.pathname && u.pathname !== "/") || u.search || u.hash) {
    return { ok: false, error: "appUrl must have no path, query, or fragment (just scheme://host[:port])." };
  }
  return { ok: true, value: `${u.protocol}//${u.host}` };
}

export function validateIdentifier(kind: string, raw: string): string {
  if (!IDENTIFIER_RE.test(raw)) {
    throw new Error(`${kind} "${raw}" is invalid — must match ${IDENTIFIER_RE} (lowercase, start with a letter).`);
  }
  return raw;
}

export function validateStorageRoot(
  raw: string,
  repoRoot: string,
): { ok: true; value: string } | { ok: false; error: string } {
  const trimmed = raw.trim();
  if (!trimmed.startsWith("/")) {
    return { ok: false, error: `storageRoot "${raw}" must be an absolute path.` };
  }
  const resolved = trimmed.replace(/\/+$/, "");
  const norm = resolved.replace(/\/{2,}/g, "/");
  if (norm.includes("/../") || norm.endsWith("/..")) {
    return { ok: false, error: "storageRoot must not contain a `..` segment." };
  }
  if (norm === repoRoot || norm.startsWith(`${repoRoot}/`)) {
    return { ok: false, error: "storageRoot must be OUTSIDE the repository directory." };
  }
  for (const seg of norm.split("/")) {
    if (WEB_ROOT_SEGMENTS.has(seg)) {
      return { ok: false, error: `storageRoot must be outside any web-served directory (contains "/${seg}/").` };
    }
  }
  return { ok: true, value: norm };
}

export function validateSmtpStructural(s: SmtpConfig): string[] {
  const errs: string[] = [];
  if (s.skip) return errs;
  if (!s.host) return ["smtp.host is required unless smtp.skip is true."];
  if (!s.from) errs.push("SMTP_HOST is set but SMTP_FROM is missing (Mail Foundation requires it).");
  if (s.port !== undefined && (!Number.isInteger(s.port) || s.port <= 0 || s.port > 65535)) {
    errs.push(`SMTP_PORT "${s.port}" is not a valid port.`);
  }
  return errs;
}

export function validateInviteTtlHours(n: number): void {
  if (!Number.isInteger(n) || n < 1 || n > 720) {
    throw new Error(`PROTEUS_INVITE_TTL_HOURS must be an integer in 1..720 (got ${n}).`);
  }
}
export function validateInviteCooldownSeconds(n: number): void {
  if (!Number.isInteger(n) || n < 0 || n > 3600) {
    throw new Error(`PROTEUS_INVITE_RESEND_COOLDOWN_SECONDS must be an integer in 0..3600 (got ${n}).`);
  }
}
export function validateStorageMaxBytes(n: number): void {
  if (!Number.isInteger(n) || n <= 0) {
    throw new Error(`PROTEUS_STORAGE_MAX_BYTES must be a positive integer (got ${n}).`);
  }
}

const SLUG_RE = /^[a-z0-9](?:[a-z0-9-]{1,61}[a-z0-9])$/;
export function validateTenantSlug(raw: string): string {
  if (!SLUG_RE.test(raw)) {
    throw new Error(`tenant slug "${raw}" is invalid — 3..63 chars, lowercase [a-z0-9-], no leading/trailing "-".`);
  }
  return raw;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export function validateEmail(raw: string): string {
  if (!EMAIL_RE.test(raw.trim())) throw new Error(`"${raw}" does not look like an email address.`);
  return raw.trim();
}

// ---------------------------------------------------------------------------
// Assembly
// ---------------------------------------------------------------------------

export interface AssembleResult {
  config?: InstallConfig;
  errors: string[];
}

export function assembleConfig(raw: RawInput, env: NodeJS.ProcessEnv, repoRoot: string): AssembleResult {
  const errors: string[] = [];
  const need = <T>(v: T | undefined, name: string): T | undefined => {
    if (v === undefined || v === "") {
      errors.push(`missing required value: ${name}`);
      return undefined;
    }
    return v;
  };

  // app url
  let appUrl = "";
  const rawUrl = need(raw.appUrl, "appUrl (--app-url)");
  if (rawUrl) {
    const r = validateAppUrl(rawUrl);
    if (r.ok) appUrl = r.value;
    else errors.push(r.error);
  }

  const environmentName = (raw.environmentName ?? "production").trim() || "production";
  const defaultLocale = (raw.defaultLocale ?? "en-US").trim();
  if (!isSupportedLocale(defaultLocale)) errors.push(`defaultLocale "${defaultLocale}" is not a supported locale.`);

  // database
  let db: DbConfig | undefined;
  if (raw.createDatabase) {
    const host = raw.dbHost && raw.dbHost.trim() ? raw.dbHost.trim() : "localhost";
    const name = need(raw.dbName, "the application database name") ?? "";
    const role = need(raw.dbRole, "the application database user") ?? "";
    const port = raw.dbPort ? Number(raw.dbPort) : 5432;
    let sslmode: SslMode = "prefer";
    try {
      sslmode = resolveSslMode(raw.sslmode, host);
    } catch (e) {
      errors.push((e as Error).message);
    }
    try {
      if (name) validateIdentifier("application database name", name);
      if (role) validateIdentifier("application database user", role);
    } catch (e) {
      errors.push((e as Error).message);
    }
    if (!Number.isInteger(port) || port <= 0 || port > 65535) errors.push(`PostgreSQL port "${raw.dbPort}" is not valid.`);

    // Admin/bootstrap connection: a full URL (advanced/CI) OR semantic parts.
    // The password is NEVER a flag — interactive prompt or PROTEUS_INSTALL_ADMIN_PASSWORD.
    let adminUrl = raw.adminDatabaseUrl ?? env.PROTEUS_INSTALL_ADMIN_DATABASE_URL;
    if (!adminUrl) {
      const adminUser = raw.adminUser ?? env.PROTEUS_INSTALL_ADMIN_USER;
      const adminPassword = raw.adminPassword ?? env.PROTEUS_INSTALL_ADMIN_PASSWORD ?? "";
      const adminHost = env.PROTEUS_INSTALL_ADMIN_HOST ?? host;
      const adminPort = env.PROTEUS_INSTALL_ADMIN_PORT ? Number(env.PROTEUS_INSTALL_ADMIN_PORT) : port;
      const adminDb = raw.adminDbName ?? env.PROTEUS_INSTALL_ADMIN_DB ?? "postgres";
      if (adminUser && Number.isInteger(adminPort) && adminPort > 0) {
        adminUrl = buildDatabaseUrl({
          user: adminUser,
          password: adminPassword,
          host: adminHost,
          port: adminPort,
          name: adminDb,
          sslmode,
        });
      }
    }
    if (!adminUrl) {
      errors.push(
        "To create the database and role, Proteus needs a temporary PostgreSQL admin login. " +
          "Provide the installer/admin user and password (interactively, or via PROTEUS_INSTALL_ADMIN_USER + " +
          "PROTEUS_INSTALL_ADMIN_PASSWORD), or choose an existing database instead.",
      );
    }
    if (adminUrl && name && role && errors.length === 0) {
      db = { mode: "create", host, port, name, role, sslmode, adminDatabaseUrl: adminUrl };
    }
  } else {
    // Mode B — an EXISTING database. Either a full DATABASE_URL, or friendly
    // split fields the installer assembles internally (host/port/name/user/
    // password/ssl). Split-field password comes from the interactive secret
    // prompt or PROTEUS_DB_PASSWORD / PGPASSWORD — NEVER a command-line flag.
    let url = raw.databaseUrl ?? env.DATABASE_URL;
    const hasSplit = Boolean((raw.dbName && raw.dbUser) || (raw.dbHost && raw.dbUser));
    if (!url && hasSplit) {
      const host = raw.dbHost && raw.dbHost.trim() ? raw.dbHost.trim() : "localhost";
      const port = raw.dbPort ? Number(raw.dbPort) : 5432;
      const dbName = need(raw.dbName, "database name (--db-name)") ?? "";
      const dbUser = need(raw.dbUser, "database user (--db-user)") ?? "";
      const password = raw.dbPassword ?? env.PROTEUS_DB_PASSWORD ?? env.PGPASSWORD ?? "";
      if (!Number.isInteger(port) || port <= 0 || port > 65535) errors.push(`database port "${raw.dbPort}" is invalid.`);
      let sslmode: SslMode = "prefer";
      try {
        sslmode = resolveSslMode(raw.sslmode, host);
      } catch (e) {
        errors.push((e as Error).message);
      }
      if (dbName && dbUser && errors.length === 0) {
        url = buildDatabaseUrl({ user: dbUser, password, host, port, name: dbName, sslmode });
      }
    }
    const u = need(url, "an existing database — supply DATABASE_URL, the split fields (--db-name + --db-user), or use --create-database");
    if (u) {
      try {
        const parsed = new URL(u);
        if (!/^postgres(ql)?:$/.test(parsed.protocol)) errors.push("the database URL must be a postgresql:// URL.");
        else db = { mode: "url", databaseUrl: u };
      } catch {
        errors.push("the database URL is not valid.");
      }
    }
  }

  // secret (pre-set only; else generated later)
  const preSecret = raw.betterAuthSecret ?? env.BETTER_AUTH_SECRET;
  if (preSecret !== undefined && preSecret.length > 0 && preSecret.length < MIN_SECRET_LENGTH) {
    errors.push(`BETTER_AUTH_SECRET is shorter than ${MIN_SECRET_LENGTH} characters.`);
  }

  // smtp
  const smtp: SmtpConfig = raw.smtpSkip || (!raw.smtpHost && !env.SMTP_HOST)
    ? { skip: true }
    : {
        skip: false,
        host: raw.smtpHost ?? env.SMTP_HOST,
        port: (raw.smtpPort ?? env.SMTP_PORT) ? Number(raw.smtpPort ?? env.SMTP_PORT) : 587,
        secure: raw.smtpSecure ?? env.SMTP_SECURE === "true",
        user: raw.smtpUser ?? env.SMTP_USER,
        password: raw.smtpPassword ?? env.SMTP_PASSWORD,
        from: raw.smtpFrom ?? env.SMTP_FROM,
      };
  for (const e of validateSmtpStructural(smtp)) errors.push(e);

  // storage
  let storageRoot = "";
  const rawRoot = need(raw.storageRoot, "storageRoot (--storage-root)");
  if (rawRoot) {
    const r = validateStorageRoot(rawRoot, repoRoot);
    if (r.ok) storageRoot = r.value;
    else errors.push(r.error);
  }
  let storageMaxBytes: number | undefined;
  if (raw.storageMaxBytes) {
    storageMaxBytes = Number(raw.storageMaxBytes);
    try {
      validateStorageMaxBytes(storageMaxBytes);
    } catch (e) {
      errors.push((e as Error).message);
    }
  }

  // invites (optional)
  let inviteTtlHours: number | undefined;
  if (raw.inviteTtlHours) {
    inviteTtlHours = Number(raw.inviteTtlHours);
    try {
      validateInviteTtlHours(inviteTtlHours);
    } catch (e) {
      errors.push((e as Error).message);
    }
  }
  let inviteResendCooldownSeconds: number | undefined;
  if (raw.inviteResendCooldownSeconds) {
    inviteResendCooldownSeconds = Number(raw.inviteResendCooldownSeconds);
    try {
      validateInviteCooldownSeconds(inviteResendCooldownSeconds);
    } catch (e) {
      errors.push((e as Error).message);
    }
  }

  // bootstrap tenant (optional)
  let bootstrapTenant: BootstrapTenantConfig | undefined;
  if (raw.bootstrapSlug || raw.bootstrapName || raw.bootstrapOwnerEmail) {
    try {
      bootstrapTenant = {
        slug: validateTenantSlug(need(raw.bootstrapSlug, "--slug") ?? ""),
        name: (need(raw.bootstrapName, "--name") ?? "").trim(),
        ownerEmail: validateEmail(need(raw.bootstrapOwnerEmail, "--owner-email") ?? ""),
      };
    } catch (e) {
      errors.push((e as Error).message);
    }
  }

  if (errors.length > 0 || !db || !appUrl || !storageRoot) return { errors };

  return {
    errors: [],
    config: {
      appUrl,
      appName: raw.appName?.trim() || undefined,
      environmentName,
      defaultLocale,
      db,
      betterAuthSecret: preSecret && preSecret.length > 0 ? preSecret : undefined,
      smtp,
      storageRoot,
      storageMaxBytes,
      inviteTtlHours,
      inviteResendCooldownSeconds,
      bootstrapTenant,
      registryPath: raw.registryPath,
      proxyCompat: raw.enableCyberPanelCompat ? "cyberpanel-ols" : undefined,
    },
  };
}

export function isLocalHost(host: string): boolean {
  return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "" || host.startsWith("/");
}

// ---------------------------------------------------------------------------
// Flag parsing (node:util parseArgs — no external CLI framework)
// ---------------------------------------------------------------------------

export interface ParsedCli {
  command: string;
  raw: RawInput;
  /** Bare positional arguments after the command (e.g. `proteus create <destination>`). */
  positionals: string[];
  flags: {
    yes: boolean;
    nonInteractive: boolean;
    dryRun: boolean;
    json: boolean;
    update: boolean;
    createDatabase: boolean;
    writeEnv: boolean;
    runMigrations: boolean;
    createStorageDir: boolean;
    bootstrapTenant: boolean;
    skipGenerate: boolean;
    /** `proteus create` — proceed from a dirty Git source (uncommitted changes still not copied). */
    allowDirty: boolean;
    /** `proteus install` — expose technical connection/config prompts in the interactive flow. */
    advanced: boolean;
    help: boolean;
    version: boolean;
  };
  unknown: string[];
}

const OPTIONS = {
  // gates / behavior
  yes: { type: "boolean" },
  "non-interactive": { type: "boolean" },
  "dry-run": { type: "boolean" },
  json: { type: "boolean" },
  update: { type: "boolean" },
  "create-database": { type: "boolean" },
  "write-env": { type: "boolean" },
  "run-migrations": { type: "boolean" },
  "create-storage-dir": { type: "boolean" },
  "bootstrap-tenant": { type: "boolean" },
  "skip-generate": { type: "boolean" },
  "allow-dirty": { type: "boolean" },
  advanced: { type: "boolean" },
  help: { type: "boolean", short: "h" },
  version: { type: "boolean", short: "v" },
  // config values (NO secrets here except where the operator insists — env preferred)
  "app-url": { type: "string" },
  "app-name": { type: "string" },
  env: { type: "string" },
  "default-locale": { type: "string" },
  "database-url": { type: "string" },
  "test-database-url": { type: "string" },
  "admin-database-url": { type: "string" },
  "admin-user": { type: "string" },
  "admin-db": { type: "string" },
  "db-host": { type: "string" },
  "db-port": { type: "string" },
  "db-name": { type: "string" },
  "db-role": { type: "string" },
  "db-user": { type: "string" },
  sslmode: { type: "string" },
  "smtp-skip": { type: "boolean" },
  "smtp-host": { type: "string" },
  "smtp-port": { type: "string" },
  "smtp-secure": { type: "boolean" },
  "smtp-user": { type: "string" },
  "smtp-from": { type: "string" },
  "storage-root": { type: "string" },
  "storage-max-bytes": { type: "string" },
  "invite-ttl-hours": { type: "string" },
  "invite-resend-cooldown-seconds": { type: "string" },
  slug: { type: "string" },
  name: { type: "string" },
  "owner-email": { type: "string" },
  email: { type: "string" },
  registry: { type: "string" },
  source: { type: "string" },
  // ADR-009 operator UX — explicit opt-in for non-interactive installs.
  "enable-cyberpanel-compat": { type: "boolean" },
} as const;

export function parseCli(argv: string[]): ParsedCli {
  const command = argv[0] && !argv[0].startsWith("-") ? argv[0] : "";
  const rest = command ? argv.slice(1) : argv;
  let values: Record<string, unknown> = {};
  let positionals: string[] = [];
  const unknown: string[] = [];
  try {
    ({ values, positionals } = parseArgs({
      args: rest,
      options: OPTIONS as never,
      allowPositionals: true,
      strict: true,
    }));
  } catch (e) {
    unknown.push((e as Error).message);
  }
  const v = values as Record<string, string | boolean | undefined>;
  const s = (k: string): string | undefined => (typeof v[k] === "string" ? (v[k] as string) : undefined);
  const b = (k: string): boolean => v[k] === true;

  return {
    command,
    unknown,
    positionals,
    flags: {
      yes: b("yes"),
      nonInteractive: b("non-interactive"),
      dryRun: b("dry-run"),
      json: b("json"),
      update: b("update"),
      createDatabase: b("create-database"),
      writeEnv: b("write-env"),
      runMigrations: b("run-migrations"),
      createStorageDir: b("create-storage-dir"),
      bootstrapTenant: b("bootstrap-tenant"),
      skipGenerate: b("skip-generate"),
      allowDirty: b("allow-dirty"),
      advanced: b("advanced"),
      help: b("help"),
      version: b("version"),
    },
    raw: {
      appUrl: s("app-url"),
      appName: s("app-name"),
      environmentName: s("env"),
      defaultLocale: s("default-locale"),
      databaseUrl: s("database-url"),
      testDatabaseUrl: s("test-database-url"),
      createDatabase: b("create-database"),
      adminDatabaseUrl: s("admin-database-url"),
      adminUser: s("admin-user"),
      adminDbName: s("admin-db"),
      dbHost: s("db-host"),
      dbPort: s("db-port"),
      dbName: s("db-name"),
      dbRole: s("db-role"),
      dbUser: s("db-user"),
      sslmode: s("sslmode"),
      smtpSkip: b("smtp-skip"),
      smtpHost: s("smtp-host"),
      smtpPort: s("smtp-port"),
      smtpSecure: b("smtp-secure"),
      smtpUser: s("smtp-user"),
      smtpFrom: s("smtp-from"),
      storageRoot: s("storage-root"),
      storageMaxBytes: s("storage-max-bytes"),
      inviteTtlHours: s("invite-ttl-hours"),
      inviteResendCooldownSeconds: s("invite-resend-cooldown-seconds"),
      bootstrapSlug: s("slug"),
      bootstrapName: s("name"),
      bootstrapOwnerEmail: s("owner-email"),
      platformAdminEmail: s("email"),
      registryPath: s("registry"),
      source: s("source"),
      enableCyberPanelCompat: b("enable-cyberpanel-compat"),
    },
  };
}
