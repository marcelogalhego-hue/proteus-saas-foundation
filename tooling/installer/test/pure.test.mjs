// Pure: config normalization, URL/identifier validation, secret gen, redaction,
// plan (ADR-016 §42). No I/O, no DB, no network.

import test from "node:test";
import assert from "node:assert/strict";

import {
  assembleConfig,
  parseCli,
  validateAppUrl,
  validateIdentifier,
  validateStorageRoot,
  validateTenantSlug,
  IDENTIFIER_RE,
  MIN_SECRET_LENGTH,
  redact,
  redactEnvValue,
  maskEmail,
  generateBetterAuthSecret,
  generateDbPassword,
  buildPlan,
} from "../dist/index.js";

const REPO = "/repo/proteus";
const BASE_ENV = {};

test("validateAppUrl: absolute https, no path/query/fragment, localhost http ok", () => {
  assert.equal(validateAppUrl("https://app.example.com/").value, "https://app.example.com");
  assert.equal(validateAppUrl("https://app.example.com:8443").value, "https://app.example.com:8443");
  assert.equal(validateAppUrl("http://localhost:3100").value, "http://localhost:3100");
  assert.equal(validateAppUrl("http://app.example.com").ok, false);
  assert.equal(validateAppUrl("https://x.com/path").ok, false);
  assert.equal(validateAppUrl("https://x.com/?a=1").ok, false);
  assert.equal(validateAppUrl("not-a-url").ok, false);
});

test("validateIdentifier: strict ^[a-z][a-z0-9_]{0,62}$", () => {
  assert.equal(validateIdentifier("db", "pilotapp"), "pilotapp");
  assert.equal(validateIdentifier("db", "pilotapp_app"), "pilotapp_app");
  assert.throws(() => validateIdentifier("db", "Pilotapp"));
  assert.throws(() => validateIdentifier("db", "1abc"));
  assert.throws(() => validateIdentifier("db", "a-b"));
  assert.throws(() => validateIdentifier("db", "a; DROP DATABASE x"));
  assert.throws(() => validateIdentifier("db", 'a"b'));
  assert.ok(IDENTIFIER_RE.test("x"));
});

test("validateStorageRoot: absolute, outside repo, outside web roots", () => {
  assert.equal(validateStorageRoot("/var/lib/app/storage", REPO).value, "/var/lib/app/storage");
  assert.equal(validateStorageRoot("relative/path", REPO).ok, false);
  assert.equal(validateStorageRoot("/repo/proteus/storage", REPO).ok, false);
  assert.equal(validateStorageRoot("/srv/www/public/uploads", REPO).ok, false);
  assert.equal(validateStorageRoot("/srv/site/public_html/f", REPO).ok, false);
  assert.equal(validateStorageRoot("/a/../etc", REPO).ok, false);
});

test("validateTenantSlug: tenancy SLUG_PATTERN", () => {
  assert.equal(validateTenantSlug("acme-air"), "acme-air");
  assert.throws(() => validateTenantSlug("Ab"));
  assert.throws(() => validateTenantSlug("-x-"));
});

test("secret generation: URL-safe, high entropy, non-deterministic", () => {
  const a = generateBetterAuthSecret();
  const b = generateBetterAuthSecret();
  assert.match(a, /^[A-Za-z0-9_-]+$/);
  assert.ok(a.length >= MIN_SECRET_LENGTH && a.length >= 60);
  assert.notEqual(a, b);
  const p = generateDbPassword();
  assert.match(p, /^[A-Za-z0-9_-]+$/);
  assert.ok(p.length >= 30);
  assert.notEqual(p, generateDbPassword());
});

test("redact: credential URLs, sensitive KEY=value, env values", () => {
  assert.equal(
    redact("connect postgresql://alice:s3cr3t@db:5432/x failed"),
    "connect postgresql://<redacted>:<redacted>@db:5432/x failed",
  );
  assert.match(redact('BETTER_AUTH_SECRET="abcdef123456"'), /BETTER_AUTH_SECRET="<redacted>"/);
  assert.match(redact("SMTP_PASSWORD=hunter2"), /SMTP_PASSWORD=<redacted>/);
  assert.equal(redactEnvValue("DATABASE_URL", "postgres://x"), "<redacted>");
  assert.equal(redactEnvValue("BETTER_AUTH_URL", "https://x"), "https://x");
  assert.equal(maskEmail("alice@example.com"), "a***@example.com");
});

test("assembleConfig: Mode B minimal happy path", () => {
  const r = assembleConfig(
    {
      appUrl: "https://app.example.com",
      databaseUrl: "postgresql://u:p@127.0.0.1:5432/app?schema=public",
      storageRoot: "/var/lib/app/storage",
    },
    BASE_ENV,
    REPO,
  );
  assert.equal(r.errors.length, 0, r.errors.join("; "));
  assert.equal(r.config.appUrl, "https://app.example.com");
  assert.equal(r.config.db.mode, "url");
  assert.equal(r.config.smtp.skip, true);
  assert.equal(r.config.betterAuthSecret, undefined);
});

test("assembleConfig: missing required fields -> errors, no config", () => {
  const r = assembleConfig({ appUrl: "https://x.example" }, BASE_ENV, REPO);
  assert.equal(r.config, undefined);
  assert.ok(r.errors.some((e) => /DATABASE_URL/.test(e)));
  assert.ok(r.errors.some((e) => /storageRoot/.test(e)));
});

test("assembleConfig: --create-database requires an admin connection", () => {
  const r = assembleConfig(
    { appUrl: "https://x.example", storageRoot: "/var/x", createDatabase: true, dbHost: "127.0.0.1", dbName: "app", dbRole: "app_role" },
    BASE_ENV,
    REPO,
  );
  assert.ok(r.errors.some((e) => /admin login|admin connection/i.test(e)));
});

test("assembleConfig: invalid db identifier rejected", () => {
  const r = assembleConfig(
    {
      appUrl: "https://x.example",
      storageRoot: "/var/x",
      createDatabase: true,
      adminDatabaseUrl: "postgresql://admin:pw@127.0.0.1:5432/postgres",
      dbHost: "127.0.0.1",
      dbName: "App-DB",
      dbRole: "app_role",
    },
    BASE_ENV,
    REPO,
  );
  assert.ok(r.errors.some((e) => /database name .*invalid/i.test(e)));
});

test("parseCli: command + flags + unknown detection", () => {
  const p = parseCli(["install", "--non-interactive", "--yes", "--app-url", "https://x.example", "--dry-run"]);
  assert.equal(p.command, "install");
  assert.equal(p.flags.nonInteractive, true);
  assert.equal(p.flags.yes, true);
  assert.equal(p.flags.dryRun, true);
  assert.equal(p.raw.appUrl, "https://x.example");
  const bad = parseCli(["install", "--totally-unknown"]);
  assert.ok(bad.unknown.length > 0);
});

test("buildPlan: env exists without --update -> abort", () => {
  const cfg = {
    appUrl: "https://x.example",
    environmentName: "production",
    defaultLocale: "en-US",
    db: { mode: "url", databaseUrl: "postgresql://u:p@h/d" },
    smtp: { skip: true },
    storageRoot: "/var/x",
  };
  const steps = buildPlan(cfg, { dbMode: "url", envDbExists: true, envAppExists: true, storageRootExists: true, storageRootWritable: true, storageParentWritable: true, migrateStatus: "up-to-date", dbClassification: "proteus" }, false);
  assert.equal(steps.find((s) => s.id === "env").decision, "abort");
});

test("buildPlan: foreign db -> abort at database", () => {
  const cfg = {
    appUrl: "https://x.example",
    environmentName: "production",
    defaultLocale: "en-US",
    db: { mode: "url", databaseUrl: "postgresql://u:p@h/d" },
    smtp: { skip: true },
    storageRoot: "/var/x",
  };
  const steps = buildPlan(cfg, { dbMode: "url", dbClassification: "foreign", envDbExists: false, envAppExists: false, storageRootExists: true, storageRootWritable: true, storageParentWritable: true }, true);
  assert.equal(steps.find((s) => s.id === "database").decision, "abort");
});
