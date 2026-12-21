// ADR-009 operator UX — CyberPanel detection/consent in `proteus install` +
// the 3-scenario `proteus doctor` check (fully mocked — no real DB/Prisma/pg,
// no real filesystem CyberPanel marker; `pathExists` is always injected).

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import {
  assembleConfig,
  envTargets,
  parseCli,
  collectInteractive,
  runDoctor,
  cmdInstall,
  CYBERPANEL_MARKER_PATH,
} from "../dist/index.js";

async function fixtureRepo() {
  const dir = await mkdtemp(join(tmpdir(), "pcux-repo-"));
  await mkdir(join(dir, "packages/database/prisma/schema"), { recursive: true });
  await mkdir(join(dir, "apps/web"), { recursive: true });
  await writeFile(join(dir, "pnpm-workspace.yaml"), "packages:\n");
  await writeFile(join(dir, "pnpm-lock.yaml"), "lockfileVersion: 9\n");
  await writeFile(join(dir, "package.json"), '{ "name": "proteus-saas-foundation" }\n');
  await writeFile(join(dir, "packages/database/prisma/schema/datasource.prisma"), "// fixture\n");
  return dir;
}

function fakeDb() {
  return {
    findUserByEmail: async () => null,
    findTenantBootstrapState: async () => null,
    runProvisionTenantWithOwner: async (i) => ({ id: "t1", slug: i.slug, name: i.name, status: "ACTIVE" }),
    runBootstrapOwnerAccess: async () => ({ roleId: "r", assignmentId: "a" }),
    runPermissionRegistrySync: async () => ({ added: 1, reactivated: 0, deactivated: 0, unchanged: 5 }),
    readAllPermissionDefinitions: async () => [],
    readAppliedMigrations: async () => ({ count: 8, latest: "20260101_init" }),
    pingDatabase: async () => true,
  };
}

function fakePg(handler) {
  return {
    connect: async () => ({
      query: async (t) => {
        const r = handler(t);
        if (r instanceof Error) throw r;
        return { rows: r ?? [{}] };
      },
      end: async () => {},
    }),
  };
}

/** `pathExists` fake that answers true ONLY for the CyberPanel marker. */
function withCyberPanel(present) {
  return async (p) => present && p === CYBERPANEL_MARKER_PATH;
}

function installEnv(dir, over = {}) {
  const out = [];
  return {
    out,
    env: {
      repoRoot: dir,
      argv: [],
      env: {},
      out: (l) => out.push(l),
      err: (l) => out.push(l),
      getuid: () => 1000,
      pg:
        over.pg ??
        fakePg((t) =>
          t.includes("pg_tables")
            ? []
            : t.includes("rolcreatedb")
              ? [{ rolcreatedb: true, rolcreaterole: true, rolsuper: false }]
              : t.includes("is_superuser")
                ? [{ v: "off" }]
                : t.includes("has_schema_privilege")
                  ? [{ v: true }]
                  : [{}],
        ),
      runner: over.runner ?? (async () => ({ code: 0, stdout: "Database schema is up to date!", stderr: "" })),
      installerDb: async () => fakeDb(),
      pnpmVersion: async () => "10.0.0",
      pathExists: over.pathExists,
    },
  };
}

// ---------------------------------------------------------------------------
// config.ts / env.ts — pure plumbing
// ---------------------------------------------------------------------------

test("parseCli: --enable-cyberpanel-compat is parsed into raw.enableCyberPanelCompat", () => {
  const withFlag = parseCli(["install", "--non-interactive", "--yes", "--enable-cyberpanel-compat"]);
  assert.equal(withFlag.raw.enableCyberPanelCompat, true);
  const withoutFlag = parseCli(["install", "--non-interactive", "--yes"]);
  assert.equal(withoutFlag.raw.enableCyberPanelCompat, false);
});

test("assembleConfig: enableCyberPanelCompat -> config.proxyCompat === 'cyberpanel-ols'; absent -> undefined", () => {
  const base = {
    appUrl: "https://app.example.com",
    databaseUrl: "postgresql://u:p@127.0.0.1:5432/app",
    storageRoot: "/srv/proteus-storage",
    smtpSkip: true,
  };
  const on = assembleConfig({ ...base, enableCyberPanelCompat: true }, {}, "/repo");
  assert.equal(on.errors.length, 0, JSON.stringify(on.errors));
  assert.equal(on.config.proxyCompat, "cyberpanel-ols");

  const off = assembleConfig({ ...base }, {}, "/repo");
  assert.equal(off.errors.length, 0, JSON.stringify(off.errors));
  assert.equal(off.config.proxyCompat, undefined);
});

test("envTargets: writes PROTEUS_PROXY_COMPAT only when config.proxyCompat is set — never a blank/placeholder value", () => {
  const base = {
    appUrl: "https://app.example.com",
    environmentName: "production",
    defaultLocale: "en-US",
    db: { mode: "url", databaseUrl: "postgresql://u:p@127.0.0.1:5432/app" },
    smtp: { skip: true },
    storageRoot: "/srv/proteus-storage",
  };
  const withCompat = envTargets({ ...base, proxyCompat: "cyberpanel-ols" }, "/repo", "postgresql://u:p@127.0.0.1:5432/app", "secret");
  const appTarget1 = withCompat.find((t) => t.path.endsWith("apps/web/.env"));
  assert.equal(appTarget1.updates.PROTEUS_PROXY_COMPAT, "cyberpanel-ols");

  const withoutCompat = envTargets({ ...base }, "/repo", "postgresql://u:p@127.0.0.1:5432/app", "secret");
  const appTarget2 = withoutCompat.find((t) => t.path.endsWith("apps/web/.env"));
  assert.equal("PROTEUS_PROXY_COMPAT" in appTarget2.updates, false);
});

// ---------------------------------------------------------------------------
// collectInteractive — the install-time prompt
// ---------------------------------------------------------------------------

function fakeIo(answers = {}) {
  const printed = [];
  return {
    printed,
    print: (l) => printed.push(l),
    question: async (label) => {
      for (const [k, v] of Object.entries(answers.question ?? {})) {
        if (label.includes(k)) return v;
      }
      return "";
    },
    secret: async () => "",
    confirm: async (prompt, defaultYes) => {
      for (const [k, v] of Object.entries(answers.confirm ?? {})) {
        if (prompt.includes(k)) return v;
      }
      return defaultYes ?? false;
    },
    close: () => {},
  };
}

test("collectInteractive: CyberPanel detected -> asks, and a blank/default answer enables compat (default Yes)", async () => {
  const io = fakeIo({
    // no explicit answer for the CyberPanel confirm -> falls through to defaultYes
    confirm: { "Set up outbound email now": false, "Create the first workspace": false },
  });
  const raw = await collectInteractive(
    io,
    { appUrl: "https://app.example.com", storageRoot: "/srv/storage" },
    { cyberPanelDetected: true },
  );
  assert.equal(raw.enableCyberPanelCompat, true);
  assert.ok(io.printed.some((l) => l.includes("CyberPanel was detected")));
});

test("collectInteractive: CyberPanel detected -> an explicit decline is honored", async () => {
  const io = fakeIo({
    confirm: {
      "Set up outbound email now": false,
      "Create the first workspace": false,
      "Enable Proteus's compatibility fix": false,
    },
  });
  const raw = await collectInteractive(
    io,
    { appUrl: "https://app.example.com", storageRoot: "/srv/storage" },
    { cyberPanelDetected: true },
  );
  assert.equal(raw.enableCyberPanelCompat, false);
});

test("collectInteractive: no CyberPanel detected -> the question is never asked, no print, raw field left unset", async () => {
  const io = fakeIo({ confirm: { "Set up outbound email now": false, "Create the first workspace": false } });
  const raw = await collectInteractive(
    io,
    { appUrl: "https://app.example.com", storageRoot: "/srv/storage" },
    { cyberPanelDetected: false },
  );
  assert.equal(raw.enableCyberPanelCompat, undefined);
  assert.ok(!io.printed.some((l) => l.includes("CyberPanel")));
});

test("collectInteractive: already-answered (e.g. from --enable-cyberpanel-compat) -> not asked again", async () => {
  const io = fakeIo();
  const raw = await collectInteractive(
    io,
    { appUrl: "https://app.example.com", storageRoot: "/srv/storage", enableCyberPanelCompat: true },
    { cyberPanelDetected: true },
  );
  assert.equal(raw.enableCyberPanelCompat, true);
  assert.ok(!io.printed.some((l) => l.includes("CyberPanel")));
});

// ---------------------------------------------------------------------------
// proteus doctor — the 3 scenarios
// ---------------------------------------------------------------------------

async function fixtureRepoWithEnv(extraAppEnvLines = []) {
  const dir = await fixtureRepo();
  await writeFile(
    join(dir, "apps/web/.env"),
    [
      "BETTER_AUTH_SECRET=0123456789012345678901234567890123456789",
      "BETTER_AUTH_URL=https://app.example.com",
      "DATABASE_URL=postgresql://u:p@127.0.0.1:5432/app",
      "PROTEUS_STORAGE_LOCAL_ROOT=/nonexistent-abs-root-xyz",
      ...extraAppEnvLines,
    ].join("\n") + "\n",
  );
  await writeFile(join(dir, "packages/database/.env"), "DATABASE_URL=postgresql://u:p@127.0.0.1:5432/app\n");
  return dir;
}

const runnerUpToDate = async () => ({ code: 0, stdout: "Database schema is up to date!", stderr: "" });

test("doctor scenario 1 — CyberPanel + PROTEUS_PROXY_COMPAT=cyberpanel-ols configured -> PASS", async () => {
  const dir = await fixtureRepoWithEnv(["PROTEUS_PROXY_COMPAT=cyberpanel-ols"]);
  const rep = await runDoctor({
    repoRoot: dir,
    runner: runnerUpToDate,
    pnpmVersion: "10.0.0",
    pathExists: withCyberPanel(true),
  });
  const check = rep.checks.find((c) => c.name === "proxy-compat");
  assert.ok(check, "expected a proxy-compat check to be emitted");
  assert.equal(check.level, "PASS");
  assert.match(check.message, /cyberpanel-ols is set/);
});

test("doctor scenario 2 — CyberPanel present, PROTEUS_PROXY_COMPAT absent -> WARN with an objective instruction", async () => {
  const dir = await fixtureRepoWithEnv([]);
  const rep = await runDoctor({
    repoRoot: dir,
    runner: runnerUpToDate,
    pnpmVersion: "10.0.0",
    pathExists: withCyberPanel(true),
  });
  const check = rep.checks.find((c) => c.name === "proxy-compat");
  assert.ok(check);
  assert.equal(check.level, "WARN");
  assert.match(check.message, /PROTEUS_PROXY_COMPAT=cyberpanel-ols/);
  assert.match(check.message, /apps\/web\/\.env/);
});

test("doctor scenario 2b — CyberPanel present, PROTEUS_PROXY_COMPAT set to an unrecognized value -> still WARN (never PASS on a bad value)", async () => {
  const dir = await fixtureRepoWithEnv(["PROTEUS_PROXY_COMPAT=something-else"]);
  const rep = await runDoctor({
    repoRoot: dir,
    runner: runnerUpToDate,
    pnpmVersion: "10.0.0",
    pathExists: withCyberPanel(true),
  });
  const check = rep.checks.find((c) => c.name === "proxy-compat");
  assert.equal(check.level, "WARN");
});

test("doctor scenario 3 — no CyberPanel -> no proxy-compat check at all, regardless of PROTEUS_PROXY_COMPAT", async () => {
  const dirUnset = await fixtureRepoWithEnv([]);
  const repUnset = await runDoctor({
    repoRoot: dirUnset,
    runner: runnerUpToDate,
    pnpmVersion: "10.0.0",
    pathExists: withCyberPanel(false),
  });
  assert.equal(repUnset.checks.some((c) => c.name === "proxy-compat"), false);

  const dirSet = await fixtureRepoWithEnv(["PROTEUS_PROXY_COMPAT=cyberpanel-ols"]);
  const repSet = await runDoctor({
    repoRoot: dirSet,
    runner: runnerUpToDate,
    pnpmVersion: "10.0.0",
    pathExists: withCyberPanel(false),
  });
  assert.equal(repSet.checks.some((c) => c.name === "proxy-compat"), false);
});

// ---------------------------------------------------------------------------
// cmdInstall — non-interactive end-to-end (real env files written to a temp repo)
// ---------------------------------------------------------------------------

test("cmdInstall non-interactive: CyberPanel detected + --enable-cyberpanel-compat -> PROTEUS_PROXY_COMPAT written, shown on Review", async () => {
  const dir = await fixtureRepo();
  const sp = await mkdtemp(join(tmpdir(), "pcux-store-"));
  const { env, out } = installEnv(dir, { pathExists: withCyberPanel(true) });
  const code = await cmdInstall(
    env,
    parseCli([
      "install", "--non-interactive", "--yes",
      "--app-url", "https://app.example.com",
      "--database-url", "postgresql://app:pw@127.0.0.1:5432/app?schema=public",
      "--storage-root", join(sp, "storage"),
      "--skip-generate",
      "--enable-cyberpanel-compat",
    ]),
  );
  const text = out.join("\n");
  assert.equal(code, 0, text);
  assert.match(text, /will be enabled \(PROTEUS_PROXY_COMPAT=cyberpanel-ols\)/);
  const appEnv = await readFile(join(dir, "apps/web/.env"), "utf8");
  assert.match(appEnv, /^PROTEUS_PROXY_COMPAT=cyberpanel-ols$/m);
});

test("cmdInstall non-interactive: CyberPanel detected WITHOUT the flag -> not written, a note points to the flag/doctor", async () => {
  const dir = await fixtureRepo();
  const sp = await mkdtemp(join(tmpdir(), "pcux-store-"));
  const { env, out } = installEnv(dir, { pathExists: withCyberPanel(true) });
  const code = await cmdInstall(
    env,
    parseCli([
      "install", "--non-interactive", "--yes",
      "--app-url", "https://app.example.com",
      "--database-url", "postgresql://app:pw@127.0.0.1:5432/app?schema=public",
      "--storage-root", join(sp, "storage"),
      "--skip-generate",
    ]),
  );
  const text = out.join("\n");
  assert.equal(code, 0, text);
  assert.match(text, /note: CyberPanel detected.*--enable-cyberpanel-compat/s);
  const appEnv = await readFile(join(dir, "apps/web/.env"), "utf8");
  assert.doesNotMatch(appEnv, /PROTEUS_PROXY_COMPAT/);
});

test("cmdInstall non-interactive: no CyberPanel -> no note, no env key, no Review noise", async () => {
  const dir = await fixtureRepo();
  const sp = await mkdtemp(join(tmpdir(), "pcux-store-"));
  const { env, out } = installEnv(dir, { pathExists: withCyberPanel(false) });
  const code = await cmdInstall(
    env,
    parseCli([
      "install", "--non-interactive", "--yes",
      "--app-url", "https://app.example.com",
      "--database-url", "postgresql://app:pw@127.0.0.1:5432/app?schema=public",
      "--storage-root", join(sp, "storage"),
      "--skip-generate",
    ]),
  );
  const text = out.join("\n");
  assert.equal(code, 0, text);
  assert.doesNotMatch(text, /CyberPanel/);
  const appEnv = await readFile(join(dir, "apps/web/.env"), "utf8");
  assert.doesNotMatch(appEnv, /PROTEUS_PROXY_COMPAT/);
});
