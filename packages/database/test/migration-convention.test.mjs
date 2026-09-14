// Migration naming convention (ADR-007 + ADR-018 Product Persistence v1).
//
// Foundation and every consuming product share ONE append-only Prisma
// migration history. Its canonical physical location — after the Stage 1B
// schema-folder conversion — is:
//
//     packages/database/prisma/schema/migrations/
//
// because Prisma 6.19.3 resolves the migrations directory INSIDE the
// configured schema folder (`package.json` `prisma.schema = "prisma/schema"`).
//
// Naming:
//   - every migration dir is `<14-digit-timestamp>_<snake_name>` (Prisma's own
//     convention);
//   - a PRODUCT-authored migration additionally carries the `_product_` infix:
//     `<timestamp>_product_<name>`. That infix is what `proteus create` uses
//     (Stage 6) to exclude a derived product's own migrations from the next
//     generated product, while keeping every Foundation migration.

import test from "node:test";
import assert from "node:assert/strict";
import { readdirSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import {
  MIGRATION_DIR_RE,
  PRODUCT_MIGRATION_DIR_RE,
  isProductMigrationDir,
  productMigrationTenantFkFindings,
} from "./fixtures/migration-rules.mjs";

// Re-export for consumers that import the rules from this suite historically.
export {
  MIGRATION_DIR_RE,
  PRODUCT_MIGRATION_DIR_RE,
  isProductMigrationDir,
  productMigrationTenantFkFindings,
};

/** Canonical shared-history location (inside the schema folder). */
const MIGRATIONS_DIR = fileURLToPath(
  new URL("../prisma/schema/migrations/", import.meta.url),
);

/** Read every `migration.sql` under the shared history, keyed by dir name. */
function readMigrationSql() {
  const out = {};
  if (!existsSync(MIGRATIONS_DIR)) return out;
  for (const ent of readdirSync(MIGRATIONS_DIR, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const p = join(MIGRATIONS_DIR, ent.name, "migration.sql");
    if (existsSync(p)) out[ent.name] = readFileSync(p, "utf8");
  }
  return out;
}

const migrationDirs = existsSync(MIGRATIONS_DIR)
  ? readdirSync(MIGRATIONS_DIR, { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name)
      .sort()
  : [];

test("the shared migration history lives inside the schema folder (Stage 1B)", () => {
  assert.ok(
    existsSync(MIGRATIONS_DIR),
    "packages/database/prisma/schema/migrations/ must exist — Prisma resolves migrations there for a folder schema",
  );
  assert.ok(
    !existsSync(fileURLToPath(new URL("../prisma/migrations/", import.meta.url))),
    "the OLD packages/database/prisma/migrations/ location must be gone (one history, one place)",
  );
});

test("every existing migration directory follows Prisma's `<timestamp>_<name>` convention", () => {
  assert.ok(migrationDirs.length >= 1, "expected at least the Foundation migrations");
  for (const name of migrationDirs) {
    assert.match(name, MIGRATION_DIR_RE, `migration dir "${name}" is not <14-digit>_<snake_name>`);
  }
});

test("every `_product_`-infixed migration dir (if any) matches the ADR-018 naming convention", () => {
  // This suite is inherited by every derived product (it ships inside
  // `packages/database`, ADR-020) and runs there too — a real product is
  // EXPECTED to author its own `_product_` migrations (ADR-018). This does
  // NOT require the list to be empty; it validates naming for whatever
  // product migrations actually exist (vacuously true in the canonical
  // Proteus source, which ships none). Ownership (the hand-authored tenant
  // FK) is validated separately, generically, below.
  const product = migrationDirs.filter(isProductMigrationDir);
  for (const dir of product) {
    assert.match(dir, PRODUCT_MIGRATION_DIR_RE, `${dir} must match <timestamp>_product_<name>`);
  }
});

test("isProductMigrationDir distinguishes product from Foundation migrations", () => {
  // Foundation-shaped names — NOT product.
  for (const ok of [
    "20260905174043_init_auth",
    "20260908130000_add_invites_foundation",
    "20991231235959_some_future_foundation_change",
  ]) {
    assert.equal(isProductMigrationDir(ok), false, `${ok} is a Foundation migration`);
  }
  // Product-shaped names — ARE product.
  for (const p of [
    "20260101000000_product_missions",
    "20260101000000_product_add_equipment_status",
    "20991231235959_product_x",
  ]) {
    assert.equal(isProductMigrationDir(p), true, `${p} is a product migration`);
  }
  // Not a valid migration directory at all — also not a product migration.
  for (const bad of [
    "product_missions", // no timestamp
    "2026_product_x", // short timestamp
    "20260101000000_Product_X", // not snake/lowercase
  ]) {
    assert.equal(MIGRATION_DIR_RE.test(bad), false, `${bad} is not a valid migration dir at all`);
    assert.equal(isProductMigrationDir(bad), false, `${bad} is not a valid product migration dir`);
  }

  // A valid migration dir whose name merely contains "product" WITHOUT the
  // `_product_` infix is Foundation, not product (the infix must be exact).
  for (const notInfix of [
    "20260101000000_productmissions",
    "20260101000000_add_product_catalog", // "product" is not the FIRST name segment
  ]) {
    assert.match(notInfix, MIGRATION_DIR_RE, `${notInfix} is a well-formed migration dir`);
    assert.equal(isProductMigrationDir(notInfix), false, `${notInfix} lacks the exact <ts>_product_ prefix`);
  }
});

test("a product migration name is ALSO a well-formed migration name (shared history, ADR-018)", () => {
  const p = "20260101000000_product_missions";
  assert.match(p, MIGRATION_DIR_RE, "a product migration is an ordinary migration in the one shared timeline");
  assert.match(p, PRODUCT_MIGRATION_DIR_RE);
});

// --- ADR-018 §5A — DATABASE FK GUARANTEE -----------------------------------

test("productMigrationTenantFkFindings: a well-formed product migration passes", () => {
  const sql = `
-- CreateTable
CREATE TABLE "catalog_item" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    CONSTRAINT "catalog_item_pkey" PRIMARY KEY ("id")
);
-- CreateIndex
CREATE INDEX "catalog_item_tenant_id_idx" ON "catalog_item"("tenant_id");
-- CreateIndex
CREATE UNIQUE INDEX "catalog_item_tenant_id_name_key" ON "catalog_item"("tenant_id", "name");
-- AddForeignKey (hand-authored — ADR-018 §5A)
ALTER TABLE "catalog_item" ADD CONSTRAINT "catalog_item_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE CASCADE ON UPDATE CASCADE;
`;
  assert.deepEqual(productMigrationTenantFkFindings(sql), []);
});

test("productMigrationTenantFkFindings: rejects a product migration missing the tenant FK", () => {
  // exactly what `prisma migrate diff` emits for a relation-less model — no FK
  const sql = `
CREATE TABLE "catalog_item" (
    "id" UUID NOT NULL,
    "tenant_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    CONSTRAINT "catalog_item_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "catalog_item_tenant_id_idx" ON "catalog_item"("tenant_id");
`;
  const findings = productMigrationTenantFkFindings(sql);
  assert.ok(findings.some((f) => /missing FOREIGN KEY/.test(f)), findings.join("; "));
});

test("productMigrationTenantFkFindings: rejects a tenant FK that is not ON DELETE CASCADE", () => {
  const sql = `
CREATE TABLE "catalog_item" ("id" UUID NOT NULL, "tenant_id" UUID NOT NULL, CONSTRAINT "catalog_item_pkey" PRIMARY KEY ("id"));
ALTER TABLE "catalog_item" ADD CONSTRAINT "catalog_item_tenant_id_fkey"
  FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id") ON DELETE RESTRICT;
`;
  const findings = productMigrationTenantFkFindings(sql);
  assert.ok(findings.some((f) => /ON DELETE CASCADE/.test(f)), findings.join("; "));
});

test("productMigrationTenantFkFindings: a migration that creates nothing tenant-owned is out of scope", () => {
  assert.deepEqual(
    productMigrationTenantFkFindings(`CREATE TABLE "widget" ("id" UUID NOT NULL, CONSTRAINT "widget_pkey" PRIMARY KEY ("id"));`),
    [],
  );
  assert.deepEqual(productMigrationTenantFkFindings(""), []);
});

test("every `_product_` migration in the shared history carries the tenant FK (ADR-018 §5A)", () => {
  const sqlByDir = readMigrationSql();
  const productMigs = Object.keys(sqlByDir).filter(isProductMigrationDir);
  // Vacuously true today (Proteus ships none); active the moment a product lands one.
  for (const dir of productMigs) {
    assert.deepEqual(
      productMigrationTenantFkFindings(sqlByDir[dir]),
      [],
      `${dir}/migration.sql fails the ADR-018 §5A tenant-FK guarantee`,
    );
  }
});

test("Foundation migrations are NOT subjected to the hand-authored-FK rule via the name gate", () => {
  const sqlByDir = readMigrationSql();
  const foundationMigs = Object.keys(sqlByDir).filter((d) => !isProductMigrationDir(d));
  assert.ok(foundationMigs.length >= 1, "expected Foundation migrations present");
  // Foundation tenant-owned tables get their FK from the Prisma relation, so
  // `prisma migrate diff` already emits it — they pass the same check anyway,
  // but the gate that MATTERS is name-scoped to `_product_`.
});
