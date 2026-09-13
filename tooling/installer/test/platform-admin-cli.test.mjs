// `platform-admin:set` — User Access Lifecycle v1's narrow operator/bootstrap
// mechanism for assigning the installation's SINGLE Platform Admin. Mocked
// InstallerDb only — no real DB / Prisma / pg.

import test from "node:test";
import assert from "node:assert/strict";

import { cmdPlatformAdminSet, parseCli } from "../dist/index.js";

/** A fake InstallerDb — only the methods `platform-admin:set` actually calls. */
function fakeDb(over = {}) {
  const calls = [];
  const defaultAssign = async (i) => ({ userId: i.userId, assignedAt: new Date(), assignedBy: i.assignedBy });
  return {
    _calls: calls,
    findUserByEmail: over.findUserByEmail ?? (async () => null),
    runGetPlatformAdmin: over.runGetPlatformAdmin ?? (async () => null),
    async runAssignPlatformAdmin(...a) {
      calls.push({ name: "runAssignPlatformAdmin", a });
      return (over.runAssignPlatformAdmin ?? defaultAssign)(...a);
    },
  };
}

function env(db, over = {}) {
  const out = [];
  return {
    out,
    env: {
      repoRoot: "/repo",
      argv: [],
      env: {},
      out: (l) => out.push(l),
      err: (l) => out.push(l),
      installerDb: async () => db,
      ...over,
    },
  };
}

const VERIFIED = { id: "u1", email: "owner@example.com", emailVerified: true, twoFactorEnabled: true };
const UNVERIFIED = { id: "u2", email: "unverified@example.com", emailVerified: false, twoFactorEnabled: true };
const VERIFIED_NO_2FA = { id: "u3", email: "no2fa@example.com", emailVerified: true, twoFactorEnabled: false };

test("platform-admin:set: no --email -> usage error", async () => {
  const { env: e, out } = env(fakeDb());
  const code = await cmdPlatformAdminSet(e, parseCli(["platform-admin:set"]));
  assert.equal(code, 1);
  assert.match(out.join("\n"), /usage: proteus platform-admin:set --email/);
});

test("platform-admin:set: no Better Auth user for that email -> failed, actionable message", async () => {
  const { env: e, out } = env(fakeDb({ findUserByEmail: async () => null }));
  const code = await cmdPlatformAdminSet(e, parseCli(["platform-admin:set", "--email", "nobody@example.com"]));
  assert.equal(code, 1);
  assert.match(out.join("\n"), /no Better Auth user for/i);
});

test("platform-admin:set: user exists but has not verified their email -> failed", async () => {
  const { env: e, out } = env(fakeDb({ findUserByEmail: async () => UNVERIFIED }));
  const code = await cmdPlatformAdminSet(e, parseCli(["platform-admin:set", "--email", UNVERIFIED.email]));
  assert.equal(code, 1);
  assert.match(out.join("\n"), /has not verified their email/i);
});

test("platform-admin:set: mandatory 2FA — user exists and is verified but has no 2FA -> failed, actionable message", async () => {
  const { env: e, out } = env(fakeDb({ findUserByEmail: async () => VERIFIED_NO_2FA }));
  const code = await cmdPlatformAdminSet(e, parseCli(["platform-admin:set", "--email", VERIFIED_NO_2FA.email]));
  assert.equal(code, 1);
  assert.match(out.join("\n"), /does not have 2FA enabled/i);
});

test("platform-admin:set: no Platform Admin yet -> assigns the verified user", async () => {
  const db = fakeDb({ findUserByEmail: async () => VERIFIED, runGetPlatformAdmin: async () => null });
  const { env: e, out } = env(db);
  const code = await cmdPlatformAdminSet(e, parseCli(["platform-admin:set", "--email", VERIFIED.email]));
  assert.equal(code, 0, out.join("\n"));
  assert.equal(db._calls.length, 1);
  assert.equal(db._calls[0].name, "runAssignPlatformAdmin");
  assert.deepEqual(db._calls[0].a[0], { userId: VERIFIED.id, assignedBy: null });
  assert.match(out.join("\n"), /is now the Platform Admin/);
});

test("platform-admin:set: already the Platform Admin -> clean no-op, no mutation call", async () => {
  const db = fakeDb({
    findUserByEmail: async () => VERIFIED,
    runGetPlatformAdmin: async () => ({ userId: VERIFIED.id, assignedAt: new Date(), assignedBy: null }),
  });
  const { env: e, out } = env(db);
  const code = await cmdPlatformAdminSet(e, parseCli(["platform-admin:set", "--email", VERIFIED.email]));
  assert.equal(code, 0, out.join("\n"));
  assert.equal(db._calls.length, 0, "no runAssignPlatformAdmin call for a no-op");
  assert.match(out.join("\n"), /already the Platform Admin/);
});

test("platform-admin:set: a DIFFERENT current Platform Admin is replaced with --yes (no prompt)", async () => {
  const db = fakeDb({
    findUserByEmail: async () => VERIFIED,
    runGetPlatformAdmin: async () => ({ userId: "someone-else", assignedAt: new Date(), assignedBy: null }),
  });
  const { env: e, out } = env(db);
  const code = await cmdPlatformAdminSet(e, parseCli(["platform-admin:set", "--email", VERIFIED.email, "--yes"]));
  assert.equal(code, 0, out.join("\n"));
  assert.equal(db._calls.length, 1);
  assert.deepEqual(db._calls[0].a[0], { userId: VERIFIED.id, assignedBy: null });
});

test("platform-admin:set --dry-run: no Platform Admin yet -> reports what would happen, no mutation call", async () => {
  const db = fakeDb({ findUserByEmail: async () => VERIFIED, runGetPlatformAdmin: async () => null });
  const { env: e, out } = env(db);
  const code = await cmdPlatformAdminSet(e, parseCli(["platform-admin:set", "--email", VERIFIED.email, "--dry-run"]));
  assert.equal(code, 0, out.join("\n"));
  assert.equal(db._calls.length, 0);
  assert.match(out.join("\n"), /\[dry-run\] would assign/);
  assert.match(out.join("\n"), /DRY RUN — nothing was changed/);
});

test("platform-admin:set --dry-run: already the Platform Admin -> reports no change", async () => {
  const db = fakeDb({
    findUserByEmail: async () => VERIFIED,
    runGetPlatformAdmin: async () => ({ userId: VERIFIED.id, assignedAt: new Date(), assignedBy: null }),
  });
  const { env: e, out } = env(db);
  const code = await cmdPlatformAdminSet(e, parseCli(["platform-admin:set", "--email", VERIFIED.email, "--dry-run"]));
  assert.equal(code, 0, out.join("\n"));
  assert.equal(db._calls.length, 0);
  assert.match(out.join("\n"), /already the Platform Admin — no change/);
});

test("platform-admin:set --dry-run: a different current Platform Admin -> reports it would REPLACE", async () => {
  const db = fakeDb({
    findUserByEmail: async () => VERIFIED,
    runGetPlatformAdmin: async () => ({ userId: "someone-else", assignedAt: new Date(), assignedBy: null }),
  });
  const { env: e, out } = env(db);
  const code = await cmdPlatformAdminSet(e, parseCli(["platform-admin:set", "--email", VERIFIED.email, "--dry-run"]));
  assert.equal(code, 0, out.join("\n"));
  assert.equal(db._calls.length, 0);
  assert.match(out.join("\n"), /would REPLACE the current Platform Admin/);
});
