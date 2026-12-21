// TEST-ONLY fixture for the negative cross-tenant isolation tests (ADR-011).
//
// Tenancy Foundation v1 ships NO tenant-owned domain model, so there is no
// product table to point the isolation tests at. This fixture stands in for
// one, using the SMALLEST mechanism that still exercises the real invariant:
//
//   * a raw-SQL table `_test_tenant_scoped_record` (leading underscore + the
//     word `test` => unmistakably not production), created and dropped by the
//     test's before/after hooks. It is NEVER referenced by `schema.prisma` or
//     by any migration, so it never reaches a deployment.
//   * `node --test` runs test files concurrently against one database, so a
//     file other than `isolation.test.mjs` passes its OWN table name (always
//     `_test_tenant_scoped_record_<suffix>`): one file's after-hook DROP must
//     never remove the table another file is still using.
//   * `createFixtureRepository(scope)` mirrors the canonical tenant-scoped
//     repository pattern this foundation documents: it takes a branded
//     `TenantScope` (rejects a forged one), captures `scope.tenantId` in a
//     closure, wraps calls in `runWithTenantScope`, and EVERY statement is
//     filtered by that captured `tenant_id`. No method accepts a tenantId
//     override. A wrong-tenant id simply matches 0 rows.
//
// The Prisma client-extension backstop ("missing scope fails closed") is a
// separate concern, unit-tested directly in `test/prisma-extension.test.mjs`.
//
// Note: `$queryRawUnsafe` binds JS strings as `text`, so every uuid column /
// parameter is compared with an explicit `::uuid` cast.

import { getBasePrismaClient } from "../../dist/client.js";
import { newId } from "../../dist/id.js";
import {
  assertTenantScope,
  runWithTenantScope,
} from "../../dist/tenant-scope.js";

export const DEFAULT_FIXTURE_TABLE = "_test_tenant_scoped_record";
const TABLE_NAME_RE = /^_test_tenant_scoped_record(?:_[a-z]+)*$/;

/**
 * Returns `table` after checking it is a test-only fixture table name, short
 * enough that `<table>_tenant_id_label_key` fits PostgreSQL's 63-byte limit.
 */
export function fixtureTableName(table = DEFAULT_FIXTURE_TABLE) {
  if (!TABLE_NAME_RE.test(table) || table.length > 43) {
    throw new Error(`not a test fixture table name: ${JSON.stringify(table)}`);
  }
  return table;
}

export async function createFixtureTable(table = DEFAULT_FIXTURE_TABLE) {
  const TABLE = fixtureTableName(table);
  const prisma = getBasePrismaClient();
  await prisma.$executeRawUnsafe(`
    CREATE TABLE IF NOT EXISTS "${TABLE}" (
      "id"         UUID NOT NULL PRIMARY KEY,
      "tenant_id"  UUID NOT NULL REFERENCES "tenant"("id") ON DELETE CASCADE,
      "label"      TEXT NOT NULL,
      "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
      CONSTRAINT "${TABLE}_tenant_id_label_key" UNIQUE ("tenant_id", "label")
    );
  `);
}

export async function dropFixtureTable(table = DEFAULT_FIXTURE_TABLE) {
  const TABLE = fixtureTableName(table);
  await getBasePrismaClient().$executeRawUnsafe(`DROP TABLE IF EXISTS "${TABLE}";`);
}

/** Cross-tenant insert for test setup (stands in for SystemDataAccess). */
export async function insertFixtureRow(tenantId, label, table = DEFAULT_FIXTURE_TABLE) {
  const TABLE = fixtureTableName(table);
  const rows = await getBasePrismaClient().$queryRawUnsafe(
    `INSERT INTO "${TABLE}" ("id", "tenant_id", "label")
     VALUES ($1::uuid, $2::uuid, $3)
     RETURNING "id", "tenant_id" AS "tenantId", "label";`,
    newId(),
    tenantId,
    label,
  );
  return rows[0];
}

/** Cross-tenant read for assertions (stands in for SystemDataAccess). */
export async function getFixtureRowById(id, table = DEFAULT_FIXTURE_TABLE) {
  const TABLE = fixtureTableName(table);
  const rows = await getBasePrismaClient().$queryRawUnsafe(
    `SELECT "id", "tenant_id" AS "tenantId", "label" FROM "${TABLE}" WHERE "id" = $1::uuid;`,
    id,
  );
  return rows[0] ?? null;
}

/**
 * The canonical tenant-scoped repository pattern, over the fixture table.
 * Mirrors what every real tenant-owned repository must do.
 */
export function createFixtureRepository(scope, table = DEFAULT_FIXTURE_TABLE) {
  assertTenantScope(scope); // rejects a forged / hand-built scope
  const TABLE = fixtureTableName(table);
  const tenantId = scope.tenantId;
  const prisma = getBasePrismaClient();
  const run = (fn) => runWithTenantScope(scope, async () => await fn());

  return {
    list() {
      return run(() =>
        prisma.$queryRawUnsafe(
          `SELECT "id", "tenant_id" AS "tenantId", "label" FROM "${TABLE}"
           WHERE "tenant_id" = $1::uuid ORDER BY "created_at" ASC;`,
          tenantId,
        ),
      );
    },
    getById(id) {
      return run(async () => {
        const rows = await prisma.$queryRawUnsafe(
          `SELECT "id", "tenant_id" AS "tenantId", "label" FROM "${TABLE}"
           WHERE "id" = $1::uuid AND "tenant_id" = $2::uuid;`,
          id,
          tenantId,
        );
        return rows[0] ?? null;
      });
    },
    getByLabel(label) {
      return run(async () => {
        const rows = await prisma.$queryRawUnsafe(
          `SELECT "id", "tenant_id" AS "tenantId", "label" FROM "${TABLE}"
           WHERE "label" = $1 AND "tenant_id" = $2::uuid;`,
          label,
          tenantId,
        );
        return rows[0] ?? null;
      });
    },
    create({ label }) {
      return run(async () => {
        const rows = await prisma.$queryRawUnsafe(
          `INSERT INTO "${TABLE}" ("id", "tenant_id", "label")
           VALUES ($1::uuid, $2::uuid, $3)
           RETURNING "id", "tenant_id" AS "tenantId", "label";`,
          newId(),
          tenantId, // forced — never taken from the caller
          label,
        );
        return rows[0];
      });
    },
    updateLabel(id, label) {
      return run(() =>
        prisma.$executeRawUnsafe(
          `UPDATE "${TABLE}" SET "label" = $1 WHERE "id" = $2::uuid AND "tenant_id" = $3::uuid;`,
          label,
          id,
          tenantId,
        ),
      );
    },
    deleteById(id) {
      return run(() =>
        prisma.$executeRawUnsafe(
          `DELETE FROM "${TABLE}" WHERE "id" = $1::uuid AND "tenant_id" = $2::uuid;`,
          id,
          tenantId,
        ),
      );
    },
  };
}
