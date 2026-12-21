// ADR-018 Product Persistence Foundation v1 — Stage 8 CLEAN-ROOM CONSUMER
// SIMULATION (release gate), re-run after the §5A architectural correction.
//
// Simulates the whole lifecycle a real operator / product agent performs, in
// scratch, with NO destructive operation against proteus_dev and NO change to
// the live schema folder:
//
//   1  clean product creation (`proteus create` copy plan, tracked mode);
//   2  canonical EMPTY product-persistence scaffolding present;
//   3  add a synthetic tenant-owned product model under prisma/schema/product/**
//      — RELATION-LESS (ADR-018 §5A): no `tenant Tenant @relation(...)`;
//   4  every prisma/schema/foundation/** file is BYTE-IDENTICAL before/after;
//   5  `prisma validate` + `prisma generate` succeed for the product schema;
//   6  the `_product_` migration contains the hand-authored tenant FK
//      (`FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE`)
//      that `prisma migrate diff` does NOT generate for a relation-less model;
//   7  a repository built ONLY on `@proteus/database/product` / `withProductTenantDb`;
//   8  tenant A/B isolation holds through that repository;
//   9  product mutation + Foundation AuditEvent atomicity holds (`withAuditTransaction`);
//  10  `proteus create` FROM the derived product REMOVES the product schema
//      file and the `_product_` migration (Stage 6 gate);
//  11  the second generated product retains Foundation persistence + canonical
//      empty scaffolding, contains NO reference to the product model anywhere,
//      and itself passes `prisma validate` / `prisma generate`.
//
// Integration: needs the dev Postgres (tenants + fixture table for steps 8/9)
// and the real `prisma` binary + generated client (steps 5/11).
//
// Scope note (this suite ships inside `packages/database`, ADR-020, so it is
// inherited and runs inside every derived product too, not only Proteus's own
// repo): `makeProteusSource()` builds a MINIMAL, hand-authored synthetic
// source tree (mirroring `tooling/installer/test/create.test.mjs`'s
// `makeSource()`), and seeds its Prisma schema by copying `LIVE_SCHEMA` — the
// CURRENT `packages/database/prisma/schema` of whatever tree this file
// happens to run in. If that is a real derived product with its own
// committed product models/migrations, `LIVE_SCHEMA` carries them into the
// synthetic source too. Every "canonical EMPTY product-persistence
// scaffolding" assertion below (steps 2 and 11) is about `proteus create`'s
// OUTPUT for that source, through the real `buildCopyPlan` exclusion gate
// (Stage 6) — which strips `prisma/schema/product/**` content unconditionally
// on every `create`, regardless of how much real content the source had. It
// is therefore a standing assertion about `proteus create`'s contract
// ("a freshly generated product's schema/product/** is always exactly the
// canonical empty scaffold"), NOT a claim that the live tree this test runs
// in must itself stay empty forever — this suite passes unchanged whether run
// in Proteus's own pristine source or inside a real, populated derived
// product. Step 1's "no consuming-product gate fired" check is accordingly
// gated on `isCanonicalProteusSource` (`./fixtures/repo-provenance.mjs`,
// shared with `schema-invariant.test.mjs`) — a populated derived product
// legitimately triggers that gate on its OWN pre-existing content, which is
// correct, not a defect; only the canonical source is expected to trigger
// none. See the dedicated regression test below for the OUTPUT-only
// invariant, exercised with a differently-named pre-existing product model.

import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

import { buildCopyPlan, TEMPLATE_MANIFEST } from "../../../tooling/installer/create-core.mjs";
import { mintTenantScope, ForgedTenantScopeError } from "../dist/tenant-scope.js";
import { withProductTenantDb } from "../dist/product.js";
import { withAuditTransaction } from "../dist/audit-store.js";
import { getBasePrismaClient } from "../dist/client.js";
import { createSystemDataAccess } from "../dist/system.js";
import {
  createTestUser,
  deleteTestUser,
  deleteTestTenants,
  listAuditEventsForTenant,
  disconnectTestPrisma,
} from "../dist/test-support.js";
import {
  PRODUCT_MIGRATION_DIR_RE,
  productMigrationTenantFkFindings,
} from "./fixtures/migration-rules.mjs";
import { isCanonicalProteusSource } from "./fixtures/repo-provenance.mjs";
// The clean-room product repository / test setup mint ids exactly the way a
// real consumer must — through the PUBLIC Product Persistence seam, not the
// internal `./id` module (ADR-007 canonical generator, ADR-018 §5A).
import { newId } from "../dist/product.js";
import { isValidUuidV7 } from "../dist/id.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const DB_PKG = path.resolve(HERE, "..");
const LIVE_SCHEMA = path.join(DB_PKG, "prisma", "schema");
const PRISMA_BIN = path.join(DB_PKG, "node_modules", ".bin", "prisma");
const REAL_CLIENT_DTS = path.join(DB_PKG, "node_modules", ".prisma", "client", "index.d.ts");
// This file's own raw-SQL fixture table (created and dropped by the suite
// below). `node --test` runs test files concurrently against one database, so
// it must not share `_test_tenant_scoped_record` with `isolation.test.mjs`,
// whose after-hook DROP would remove it mid-run.
const FIXTURE = "_test_tenant_scoped_record_clean_room";

// A synthetic tenant-owned PRODUCT model — ADR-018 §5A shape: structural
// tenancy reference, NO Prisma `Tenant` relation.
const CATALOG_ITEM_PRISMA = `/// Synthetic tenant-owned product model — Stage 8 clean-room simulation only.
/// References tenancy structurally via tenant_id; the tenant_id -> tenant(id)
/// foreign key is authored by this product's \`_product_\` migration (ADR-018 §5A).
/// Explicit UUID primary key, NO database default — the id is minted in the
/// application via \`newId()\` from \`@proteus/database/product\` (ADR-007).
model CatalogItem {
  id        String   @id @db.Uuid
  tenantId  String   @map("tenant_id") @db.Uuid
  name      String
  createdAt DateTime @default(now()) @map("created_at")

  @@unique([tenantId, name])
  @@index([tenantId])
  @@map("catalog_item")
}
`;

function sh(cwd, args) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" },
  });
}
function gitFn(root) {
  return (args) => {
    try {
      return sh(root, args);
    } catch {
      return null;
    }
  };
}
function initCommit(root, msg) {
  sh(root, ["init", "-q", "-b", "main"]);
  sh(root, ["config", "user.email", "t@example.test"]);
  sh(root, ["config", "user.name", "Test"]);
  sh(root, ["add", "-A"]);
  sh(root, ["commit", "-q", "-m", msg]);
}
function prismaCLI(args, opts = {}) {
  return execFileSync(PRISMA_BIN, args, {
    cwd: opts.cwd ?? DB_PKG,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, PRISMA_GENERATE_SKIP_AUTOINSTALL: "true", ...(opts.env ?? {}) },
  });
}
function w(root, rel, content) {
  const p = path.join(root, rel);
  mkdirSync(path.dirname(p), { recursive: true });
  writeFileSync(p, content);
}
function sha(p) {
  return createHash("sha256").update(readFileSync(p)).digest("hex");
}
function listFilesRel(dir, base = dir) {
  const out = [];
  for (const ent of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, ent.name);
    if (ent.isDirectory()) out.push(...listFilesRel(p, base));
    else out.push(path.relative(base, p));
  }
  return out.sort();
}

/** A Proteus-shaped, ADR-018-layout, committed source tree (real foundation schema). */
function makeProteusSource(root) {
  w(root, "package.json", `${JSON.stringify({ name: "proteus-saas-foundation", private: true, scripts: {} }, null, 2)}\n`);
  w(root, "pnpm-workspace.yaml", 'packages:\n  - "apps/*"\n  - "packages/*"\n  - "tooling/*"\n');
  w(root, "pnpm-lock.yaml", "lockfileVersion: '9.0'\n");
  w(root, "turbo.json", "{}\n");
  w(root, ".gitignore", "node_modules/\ndist/\n.next/\n.turbo/\n*.tsbuildinfo\n.env\n.env.*\n!.env.example\n.proteus/\n.claude/\nskills-lock.json\n");
  w(root, ".editorconfig", "root = true\n");
  w(root, ".nvmrc", "20\n");
  w(root, ".env.example", 'DATABASE_URL=""\n');
  w(root, "proteus.registry.mjs.example", "export const productPermissions = [];\n");
  w(root, "proteus.template.json", `${JSON.stringify(TEMPLATE_MANIFEST, null, 2)}\n`);
  w(root, "README.md", "# proteus\n");
  w(root, "ROADMAP.md", "# roadmap\n");
  w(root, "THIRD_PARTY_NOTICES.md", "# notices\n");
  w(root, "LICENSE", "Apache License\n");
  w(root, "NOTICE", "notice\n");
  w(root, "ARCHITECTURE.md", "# architecture\n");
  w(root, "AGENTS.md", "# agents\n");
  w(root, "CLAUDE.md", "# claude bridge\n");
  w(root, "apps/web/package.json", `${JSON.stringify({ name: "web" }, null, 2)}\n`);
  w(root, "apps/web/app/page.tsx", "export default function Page() { return null; }\n");
  w(root, "packages/database/package.json", `${JSON.stringify({ name: "@proteus/database" }, null, 2)}\n`);
  w(root, "packages/database/AGENTS.md", "# db agents\n");
  w(root, "packages/database/.env.example", 'DATABASE_URL=""\n');
  // REAL Prisma schema folder (datasource + foundation/* + product scaffolding + migrations).
  cpSync(LIVE_SCHEMA, path.join(root, "packages/database/prisma/schema"), { recursive: true });
  w(root, "tooling/installer/package.json", `${JSON.stringify({ name: "@proteus/installer", version: "0.1.0" }, null, 2)}\n`);
  w(root, "tooling/installer/create-core.mjs", "// placeholder\n");
  w(root, "docs/adr/ADR-001-monorepo-topology.md", "# ADR-001\n");
  w(root, "docs/INSTALLATION.md", "# install\n");
  initCommit(root, "initial proteus source (ADR-018 layout)");
}

/** Materialise a product tree from a copy plan (`plan.files` is the full set). */
function materialise(source, plan, dest) {
  for (const { rel } of plan.files) {
    const to = path.join(dest, rel);
    mkdirSync(path.dirname(to), { recursive: true });
    cpSync(path.join(source, rel), to);
  }
}

/** Redirect a scratch schema's generator output + wire node_modules so
 *  `prisma validate` / `generate` run fully isolated from the real client. */
function wireScratchSchema(vroot) {
  const dsPath = path.join(vroot, "schema", "datasource.prisma");
  writeFileSync(
    dsPath,
    readFileSync(dsPath, "utf8").replace(
      'generator client {\n  provider = "prisma-client-js"\n}',
      `generator client {\n  provider = "prisma-client-js"\n  output   = "${path.join(vroot, "client")}"\n}`,
    ),
  );
  writeFileSync(path.join(vroot, "package.json"), '{"name":"proteus-vroot","private":true}\n');
  symlinkSync(path.join(DB_PKG, "node_modules"), path.join(vroot, "node_modules"));
}

// A product repository built ONLY on `@proteus/database/product` — both the
// `withProductTenantDb` unit of work AND the canonical `newId()` id generator
// come from that one public seam; nothing else from `@proteus/database` is
// imported here. It stands in for the real `catalog_item` table using the
// raw-SQL fixture table (that table is never in schema or a migration).
function catalogRepository(ctx) {
  return {
    create: ({ name }) =>
      withProductTenantDb(ctx, async ({ prisma, tenantId }) => {
        const rows = await prisma.$queryRawUnsafe(
          `INSERT INTO "${FIXTURE}" ("id","tenant_id","label") VALUES ($1::uuid,$2::uuid,$3)
           RETURNING "id","tenant_id" AS "tenantId","label" AS "name";`,
          newId(),
          tenantId,
          name,
        );
        return rows[0];
      }),
    list: () =>
      withProductTenantDb(ctx, ({ prisma, tenantId }) =>
        prisma.$queryRawUnsafe(
          `SELECT "id","tenant_id" AS "tenantId","label" AS "name" FROM "${FIXTURE}"
           WHERE "tenant_id" = $1::uuid ORDER BY "created_at" ASC;`,
          tenantId,
        ),
      ),
    getById: (id) =>
      withProductTenantDb(ctx, async ({ prisma, tenantId }) => {
        const rows = await prisma.$queryRawUnsafe(
          `SELECT "id","tenant_id" AS "tenantId","label" AS "name" FROM "${FIXTURE}"
           WHERE "id" = $1::uuid AND "tenant_id" = $2::uuid;`,
          id,
          tenantId,
        );
        return rows[0] ?? null;
      }),
  };
}

test("ADR-018 Stage 8 — clean-room consumer simulation (post-§5A correction)", async (t) => {
  const base = getBasePrismaClient();
  const scratch = [];
  const mk = (prefix) => {
    const d = mkdtempSync(path.join(tmpdir(), prefix));
    scratch.push(d);
    return d;
  };

  // --- DB + scratch setup ------------------------------------------------
  await base.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "${FIXTURE}" (
      "id" UUID NOT NULL PRIMARY KEY,
      "tenant_id" UUID NOT NULL REFERENCES "tenant"("id") ON DELETE CASCADE,
      "label" TEXT NOT NULL,
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "${FIXTURE}_tenant_id_label_key" UNIQUE ("tenant_id","label")
    );`);
  const sys = createSystemDataAccess({
    actor: { kind: "service", id: "clean-room-test" },
    reason: "clean-room stage 8",
    correlationId: `corr-cr-${Date.now()}`,
  });
  const userA = await createTestUser();
  const userB = await createTestUser();
  const n = Date.now();
  const tenantA = await sys.provisionTenant({ slug: `cr-a-${n}`, name: "CR A", ownerUserId: userA.id });
  const tenantB = await sys.provisionTenant({ slug: `cr-b-${n}`, name: "CR B", ownerUserId: userB.id });

  t.after(async () => {
    await base.$executeRawUnsafe(`DROP TABLE IF EXISTS "${FIXTURE}";`);
    await deleteTestTenants(tenantA?.id, tenantB?.id);
    await deleteTestUser(userA?.id);
    await deleteTestUser(userB?.id);
    await disconnectTestPrisma();
    for (const d of scratch) rmSync(d, { recursive: true, force: true });
    // the real generated client must never have been touched
    if (existsSync(REAL_CLIENT_DTS)) {
      assert.ok(
        !/CatalogItem/.test(readFileSync(REAL_CLIENT_DTS, "utf8")),
        "the real @proteus/database client must not contain the synthetic product model",
      );
    }
  });

  const SRC = mk("proteus-src-");
  makeProteusSource(SRC);
  const productA = mk("proteus-productA-");
  let plan1;

  await t.test("1 — `proteus create` produces a clean product (tracked mode, no errors)", () => {
    plan1 = buildCopyPlan({ source: SRC, git: gitFn(SRC) });
    assert.equal(plan1.trackedMode, true);
    assert.equal(plan1.errors.length, 0, plan1.errors.join("; "));
    const reasons = plan1.excludedSummary.map((x) => x.reason).join(" | ");
    // `makeProteusSource` clones the CURRENT `LIVE_SCHEMA` verbatim (see the
    // scope note above): in the canonical Proteus source that area ships
    // empty, so no ADR-018 consuming-product gate should fire — there is
    // nothing to exclude. This suite ALSO runs inside an already-populated
    // derived product (ADR-020 — `packages/database` ships to every derived
    // product), where `LIVE_SCHEMA` legitimately carries that product's OWN
    // real product schema/migrations; there, the gate firing is CORRECT
    // behavior, not a defect — it is exactly what step 2 (and the dedicated
    // regression test below) verify actually happens. The INPUT is never
    // required to be empty; only the OUTPUT (step 2) is.
    if (isCanonicalProteusSource) {
      assert.ok(!/consuming-product/.test(reasons), `clean canonical source triggered a product gate: ${reasons}`);
    }
    materialise(SRC, plan1, productA);
    assert.ok(existsSync(path.join(productA, "package.json")));
    assert.ok(existsSync(path.join(productA, "packages/database/prisma/schema/datasource.prisma")));
  });

  const prodSchema = path.join(productA, "packages/database/prisma/schema");
  const prodFoundation = path.join(prodSchema, "foundation");
  const prodProduct = path.join(prodSchema, "product");
  const prodMigrations = path.join(prodSchema, "migrations");

  await t.test("2 — canonical EMPTY product-persistence scaffolding exists", () => {
    assert.deepEqual(listFilesRel(prodProduct), [".gitkeep", "README.md"]);
    // foundation models + datasource all inherited
    const foundationFiles = listFilesRel(prodFoundation);
    assert.deepEqual(foundationFiles, listFilesRel(path.join(LIVE_SCHEMA, "foundation")));
    assert.ok(foundationFiles.length >= 6, "the foundation models are present");
    // shared migration history inherited (Foundation migrations + lock)
    const migDirs = readdirSync(prodMigrations, { withFileTypes: true }).filter((e) => e.isDirectory());
    assert.ok(migDirs.length >= 1);
    assert.ok(existsSync(path.join(prodMigrations, "migration_lock.toml")));
  });

  // snapshot every foundation file BEFORE the product model is added
  const foundationBefore = Object.fromEntries(
    listFilesRel(prodFoundation).map((rel) => [rel, sha(path.join(prodFoundation, rel))]),
  );

  await t.test("3 — add a RELATION-LESS synthetic tenant-owned product model (ADR-018 §5A, ADR-007)", () => {
    w(productA, "packages/database/prisma/schema/product/catalog_item.prisma", CATALOG_ITEM_PRISMA);
    assert.ok(!/@relation\b/.test(CATALOG_ITEM_PRISMA), "the product model declares no Prisma relation");
    assert.ok(/tenantId\s+String\s+@map\("tenant_id"\)\s+@db\.Uuid/.test(CATALOG_ITEM_PRISMA));
    // ADR-007: explicit UUID primary key, NO database default of any kind.
    assert.ok(/\bid\s+String\s+@id\s+@db\.Uuid\s*$/m.test(CATALOG_ITEM_PRISMA), "id is `@id @db.Uuid` with no default");
    assert.ok(!/@default\(uuid\(\)\)/.test(CATALOG_ITEM_PRISMA), "no Prisma @default(uuid())");
    assert.ok(!/@default\([^)]*\)\s*@db\.Uuid|@db\.Uuid[^\n]*@default/.test(CATALOG_ITEM_PRISMA), "no default on the uuid id");
    assert.ok(!/gen_random_uuid|uuidv7\(\)/.test(CATALOG_ITEM_PRISMA), "no PostgreSQL UUID default");
  });

  await t.test("4 — every foundation/** file is BYTE-IDENTICAL before/after (and equal to the live source)", () => {
    for (const [rel, before] of Object.entries(foundationBefore)) {
      const after = sha(path.join(prodFoundation, rel));
      assert.equal(after, before, `foundation/${rel} changed when the product model was added`);
      assert.equal(
        after,
        sha(path.join(LIVE_SCHEMA, "foundation", rel)),
        `foundation/${rel} diverged from the live Proteus source`,
      );
    }
    assert.ok(
      !/CatalogItem|catalog_item/.test(readFileSync(path.join(prodFoundation, "tenancy.prisma"), "utf8")),
      "foundation/tenancy.prisma must not mention the product model",
    );
  });

  const vroot = mk("proteus-vroot-A-");
  cpSync(prodSchema, path.join(vroot, "schema"), { recursive: true });
  wireScratchSchema(vroot);

  await t.test("5 — `prisma validate` + `prisma generate` succeed for the product schema", () => {
    const v = prismaCLI(["validate", "--schema", path.join(vroot, "schema")]);
    assert.match(v, /is valid|are valid/i);
    prismaCLI(["generate", "--schema", path.join(vroot, "schema"), "--no-hints"], { cwd: vroot });
    const gen = readFileSync(path.join(vroot, "client", "index.d.ts"), "utf8");
    assert.match(gen, /CatalogItem/, "the generated client exposes the product model delegate");
    if (existsSync(REAL_CLIENT_DTS)) {
      assert.ok(!/CatalogItem/.test(readFileSync(REAL_CLIENT_DTS, "utf8")), "real client untouched");
    }
  });

  let productMigDir;
  await t.test("6 — the `_product_` migration carries the hand-authored tenant FK (ADR-018 §5A)", () => {
    const raw = prismaCLI([
      "migrate",
      "diff",
      "--from-schema-datamodel",
      LIVE_SCHEMA,
      "--to-schema-datamodel",
      path.join(vroot, "schema"),
      "--script",
    ]);
    assert.match(raw, /CREATE TABLE "catalog_item"/);
    assert.match(raw, /"tenant_id" UUID NOT NULL/);
    // `migrate diff` for a relation-less model does NOT emit the FK — so the
    // raw diff FAILS the guarantee, and the product must hand-author it.
    assert.ok(
      productMigrationTenantFkFindings(raw).some((f) => /missing FOREIGN KEY/.test(f)),
      "sanity: the raw diff of a relation-less model has no tenant FK",
    );

    const migrationSql =
      raw.trimEnd() +
      `\n\n-- AddForeignKey (hand-authored — ADR-018 §5A: no Prisma relation, FK lives here)\n` +
      `ALTER TABLE "catalog_item" ADD CONSTRAINT "catalog_item_tenant_id_fkey"\n` +
      `  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;\n`;

    productMigDir = `${new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14)}_product_catalog_item`;
    assert.match(productMigDir, PRODUCT_MIGRATION_DIR_RE);
    w(
      productA,
      `packages/database/prisma/schema/migrations/${productMigDir}/migration.sql`,
      migrationSql,
    );
    assert.deepEqual(
      productMigrationTenantFkFindings(migrationSql),
      [],
      "the authored _product_ migration must satisfy the tenant-FK guarantee",
    );
  });

  await t.test("7 — a repository built ONLY on @proteus/database/product (incl. the canonical id generator)", async () => {
    const seam = await import("../dist/product.js");
    assert.deepEqual(
      Object.keys(seam).sort(),
      ["ForgedTenantScopeError", "TenantScopeRequiredError", "newId", "withProductTenantDb"].sort(),
      "the seam surface is the narrow ADR-018 set + the ADR-007 id generator, nothing else",
    );
    // the public generator is the canonical UUIDv7 (ADR-007) — same as ./id
    const id = seam.newId();
    assert.equal(typeof id, "string");
    assert.ok(isValidUuidV7(id), `newId() must be a UUIDv7: ${id}`);
    assert.notEqual(seam.newId(), seam.newId());
    // no unrelated id/uuid internals leaked
    for (const k of ["isValidUuid", "isValidUuidV7", "v7", "uuid"]) {
      assert.equal(seam[k], undefined, `seam must not expose ${k}`);
    }
    const repo = catalogRepository(mintTenantScope({ tenantId: tenantA.id }));
    assert.equal(typeof repo.create, "function");
    assert.equal(typeof repo.list, "function");
  });

  await t.test("8 — tenant A/B isolation holds through the product repository", async () => {
    const repoA = catalogRepository(mintTenantScope({ tenantId: tenantA.id }));
    const repoB = catalogRepository(mintTenantScope({ tenantId: tenantB.id }));

    const a1 = await repoA.create({ name: "a-widget" });
    await repoB.create({ name: "b-widget" });

    const aRows = await repoA.list();
    assert.ok(aRows.length >= 1 && aRows.every((r) => r.tenantId === tenantA.id));
    assert.ok(aRows.some((r) => r.name === "a-widget"));

    const bRows = await repoB.list();
    assert.ok(bRows.every((r) => r.tenantId === tenantB.id));
    assert.ok(!bRows.some((r) => r.id === a1.id), "tenant B never sees tenant A's row");
    assert.equal(await repoB.getById(a1.id), null, "tenant B cannot fetch tenant A's row by id");

    // a forged / hand-built context is rejected up front
    const forged = catalogRepository({ tenantId: tenantA.id });
    await assert.rejects(() => forged.list(), ForgedTenantScopeError);
  });

  await t.test("9 — product mutation + Foundation AuditEvent atomicity (`withAuditTransaction`)", async () => {
    const ctxA = mintTenantScope({ tenantId: tenantA.id });

    // COMMIT: both persist
    const okId = newId();
    await withAuditTransaction(ctxA, async (tx, audit) => {
      await tx.$executeRawUnsafe(
        `INSERT INTO "${FIXTURE}" ("id","tenant_id","label") VALUES ($1::uuid,$2::uuid,$3);`,
        okId,
        tenantA.id,
        `cr-commit-${Date.now()}`,
      );
      await audit.record({
        event: "proteus.test.cr.catalog.committed",
        outcome: "SUCCESS",
        actorType: "SERVICE",
        actorId: "clean-room-test",
        resourceType: "catalog_item",
        resourceId: okId,
      });
    });
    const afterCommit = await base.$queryRawUnsafe(`SELECT "id" FROM "${FIXTURE}" WHERE "id" = $1::uuid;`, okId);
    assert.equal(afterCommit.length, 1, "product row committed");
    let audits = await listAuditEventsForTenant(tenantA.id);
    assert.ok(audits.some((r) => r.event === "proteus.test.cr.catalog.committed" && r.resourceId === okId));

    // ROLLBACK: neither persists
    const badId = newId();
    await assert.rejects(
      withAuditTransaction(ctxA, async (tx, audit) => {
        await tx.$executeRawUnsafe(
          `INSERT INTO "${FIXTURE}" ("id","tenant_id","label") VALUES ($1::uuid,$2::uuid,$3);`,
          badId,
          tenantA.id,
          `cr-rollback-${Date.now()}`,
        );
        await audit.record({
          event: "proteus.test.cr.catalog.shouldnotpersist",
          outcome: "SUCCESS",
          actorType: "SERVICE",
          actorId: "clean-room-test",
          resourceId: badId,
        });
        throw new Error("cr-boom");
      }),
      /cr-boom/,
    );
    const afterRollback = await base.$queryRawUnsafe(`SELECT "id" FROM "${FIXTURE}" WHERE "id" = $1::uuid;`, badId);
    assert.equal(afterRollback.length, 0, "product row rolled back");
    audits = await listAuditEventsForTenant(tenantA.id);
    assert.ok(!audits.some((r) => r.event === "proteus.test.cr.catalog.shouldnotpersist"), "audit row rolled back");
  });

  const productB = mk("proteus-productB-");
  let plan2;
  await t.test("10 — `proteus create` FROM the derived product removes product schema + migration", () => {
    initCommit(productA, "derived product with its own persistence");
    plan2 = buildCopyPlan({ source: productA, git: gitFn(productA) });
    assert.equal(plan2.trackedMode, true);
    assert.equal(plan2.errors.length, 0, plan2.errors.join("; "));
    const rels = new Set(plan2.files.map((f) => f.rel));

    assert.ok(
      !rels.has("packages/database/prisma/schema/product/catalog_item.prisma"),
      "the product model must NOT propagate",
    );
    assert.ok(
      !rels.has(`packages/database/prisma/schema/migrations/${productMigDir}/migration.sql`),
      "the `_product_` migration must NOT propagate",
    );
    for (const keep of [
      "packages/database/prisma/schema/datasource.prisma",
      "packages/database/prisma/schema/foundation/tenancy.prisma",
      "packages/database/prisma/schema/product/README.md",
      "packages/database/prisma/schema/product/.gitkeep",
      "packages/database/prisma/schema/migrations/migration_lock.toml",
    ]) {
      assert.ok(rels.has(keep), `expected to still copy ${keep}`);
    }
    const reasons = plan2.excludedSummary.map((x) => x.reason).join(" | ");
    assert.match(reasons, /consuming-product schema model/);
    assert.match(reasons, /consuming-product migration/);

    materialise(productA, plan2, productB);
  });

  await t.test("11 — the second product: Foundation persistence, empty scaffolding, NO product model, valid", () => {
    const bSchema = path.join(productB, "packages/database/prisma/schema");
    // canonical empty scaffolding only
    assert.deepEqual(listFilesRel(path.join(bSchema, "product")), [".gitkeep", "README.md"]);
    // foundation byte-identical to the live source
    for (const rel of listFilesRel(path.join(bSchema, "foundation"))) {
      assert.equal(
        sha(path.join(bSchema, "foundation", rel)),
        sha(path.join(LIVE_SCHEMA, "foundation", rel)),
        `productB foundation/${rel} diverged from the live source`,
      );
    }
    // NO reference to the product model ANYWHERE in productB
    for (const rel of listFilesRel(productB)) {
      if (!/\.(prisma|sql|ts|tsx|mjs|js|json)$/.test(rel)) continue;
      const body = readFileSync(path.join(productB, rel), "utf8");
      assert.ok(!/CatalogItem|catalog_item/.test(body), `productB still references the product model in ${rel}`);
    }
    // and it builds
    const vrootB = mk("proteus-vroot-B-");
    cpSync(bSchema, path.join(vrootB, "schema"), { recursive: true });
    wireScratchSchema(vrootB);

    const v = prismaCLI(["validate", "--schema", path.join(vrootB, "schema")]);
    assert.match(v, /is valid|are valid/i);
    prismaCLI(["generate", "--schema", path.join(vrootB, "schema"), "--no-hints"], { cwd: vrootB });
    const genB = readFileSync(path.join(vrootB, "client", "index.d.ts"), "utf8");
    assert.ok(!/CatalogItem/.test(genB), "the second product's client has NO product model");
  });
});

// --- Case C regression: OUTPUT clean-room holds for an ALREADY-POPULATED
// source, under a name that appears nowhere else in this file -------------
//
// No Postgres / `prisma` CLI needed — this is a pure filesystem + real
// `buildCopyPlan` check, so it runs unconditionally (unlike the Stage 8
// simulation above, which needs the dev Postgres + generated client). It
// directly proves the invariant this file's scope note describes: the
// SOURCE may already contain real, differently-named Product-owned schema/
// migration content (exactly what a real ADR-018 derived product's own
// `packages/database/prisma/schema` looks like) and `proteus create`'s
// exclusion/copy mechanism must still strip it from the OUTPUT, using
// neither the literal name "CatalogItem" (this file's own synthetic model,
// used elsewhere to test ADDING a model to a currently-empty product area)
// nor "SyntheticProductRecord" (`schema-invariant.test.mjs`'s fixture) as
// the definition of "this is Product-owned" — the real `schemaProductPrefix`
// / `productMigrationDirPattern` path-based gate (ADR-018 §5/§5A) does not
// care what the model is named.

const WIDGET_PRISMA = `/// Synthetic tenant-owned product model — regression fixture only, proving
/// the clean-room OUTPUT invariant does not depend on any specific model
/// name (not "CatalogItem", not "SyntheticProductRecord").
model WidgetRecord {
  id        String   @id @db.Uuid
  tenantId  String   @map("tenant_id") @db.Uuid
  sku       String
  createdAt DateTime @default(now()) @map("created_at")

  @@unique([tenantId, sku])
  @@index([tenantId])
  @@map("widget_record")
}
`;
const WIDGET_MIGRATION_DIR = "20260101000000_product_widget";
const WIDGET_MIGRATION_SQL =
  `-- widget (regression fixture)\n` +
  `CREATE TABLE "widget_record" ("id" UUID NOT NULL, "tenant_id" UUID NOT NULL, "sku" TEXT NOT NULL, CONSTRAINT "widget_record_pkey" PRIMARY KEY ("id"));\n` +
  `ALTER TABLE "widget_record" ADD CONSTRAINT "widget_record_tenant_id_fkey"\n` +
  `  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;\n`;

test("ADR-018 clean-room: proteus create strips a DIFFERENTLY-named, pre-existing product model + migration from its OUTPUT, regardless of how populated the SOURCE already is", () => {
  const scratch = [];
  const mk = (prefix) => {
    const d = mkdtempSync(path.join(tmpdir(), prefix));
    scratch.push(d);
    return d;
  };
  try {
    const src = mk("proteus-src-widget-");
    makeProteusSource(src);
    // Populate SRC as an ALREADY-DERIVED product would look: a real,
    // well-formed, relation-less product model + its `_product_` migration,
    // committed — i.e. exactly what `LIVE_SCHEMA` looks like when this whole
    // suite runs inside a real populated derived product, reproduced here
    // directly so the invariant is exercised regardless of what tree this
    // file happens to run in.
    w(src, "packages/database/prisma/schema/product/widget.prisma", WIDGET_PRISMA);
    w(src, `packages/database/prisma/schema/migrations/${WIDGET_MIGRATION_DIR}/migration.sql`, WIDGET_MIGRATION_SQL);
    assert.match(WIDGET_MIGRATION_DIR, PRODUCT_MIGRATION_DIR_RE);
    sh(src, ["add", "-A"]);
    sh(src, ["commit", "-q", "-m", "already-populated derived product (widget)"]);

    const plan = buildCopyPlan({ source: src, git: gitFn(src) });
    assert.equal(plan.errors.length, 0, plan.errors.join("; "));
    const reasons = plan.excludedSummary.map((x) => x.reason).join(" | ");
    assert.match(reasons, /consuming-product schema model/, "the pre-existing product model must be excluded");
    assert.match(reasons, /consuming-product migration/, "the pre-existing product migration must be excluded");

    const dest = mk("proteus-dest-widget-");
    materialise(src, plan, dest);

    const outProduct = path.join(dest, "packages/database/prisma/schema/product");
    assert.deepEqual(
      listFilesRel(outProduct),
      [".gitkeep", "README.md"],
      "OUTPUT product area must be exactly the canonical empty scaffold",
    );
    assert.ok(
      !existsSync(path.join(dest, "packages/database/prisma/schema/migrations", WIDGET_MIGRATION_DIR)),
      "OUTPUT must not contain the source product's migration",
    );
    for (const rel of listFilesRel(dest)) {
      if (!/\.(prisma|sql|ts|tsx|mjs|js|json)$/.test(rel)) continue;
      const body = readFileSync(path.join(dest, rel), "utf8");
      assert.ok(!/WidgetRecord|widget_record/.test(body), `OUTPUT still references the source product's model in ${rel}`);
    }
  } finally {
    for (const d of scratch) rmSync(d, { recursive: true, force: true });
  }
});
