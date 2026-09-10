// Shared migration-convention rules (ADR-007 + ADR-018 §5, §5A).
//
// Plain module (NOT a test file) so both `migration-convention.test.mjs` and
// `product-clean-room.test.mjs` can use the same regexes / FK check without one
// test file importing another.

/** Any well-formed Prisma migration directory name. */
export const MIGRATION_DIR_RE = /^\d{14}_[a-z0-9]+(?:_[a-z0-9]+)*$/;

/** A migration authored by a consuming product (ADR-018 `_product_` infix). */
export const PRODUCT_MIGRATION_DIR_RE = /^\d{14}_product_[a-z0-9]+(?:_[a-z0-9]+)*$/;

/** True iff `name` is a consuming-product migration directory (ADR-018). */
export function isProductMigrationDir(name) {
  return PRODUCT_MIGRATION_DIR_RE.test(name);
}

/**
 * ADR-018 §5A — DATABASE FK GUARANTEE.
 *
 * A product-owned tenant model references tenancy STRUCTURALLY (a `tenant_id`
 * column); it declares no Prisma `Tenant` relation, so `prisma migrate diff`
 * does NOT emit the foreign key. The product MUST hand-author it in the
 * `_product_` migration. This is the narrow, non-fragile enforcement point:
 * a targeted string/regex check, NOT a SQL parser.
 *
 * Given a migration's SQL, returns the list of FK guarantees it fails
 * (empty == OK, including the case where the migration creates nothing
 * tenant-owned).
 */
export function productMigrationTenantFkFindings(sql) {
  const findings = [];
  const text = String(sql);

  // Only migrations that CREATE a tenant-owned table are in scope: they mention
  // a `tenant_id` column inside a CREATE TABLE.
  const createsTenantOwned = /CREATE TABLE[^;]*\btenant_id\b/is.test(text);
  if (!createsTenantOwned) return findings;

  // Must declare a real PostgreSQL FK: tenant_id -> tenant(id).
  const fkRe = /FOREIGN KEY\s*\(\s*"?tenant_id"?\s*\)\s*REFERENCES\s*"?tenant"?\s*\(\s*"?id"?\s*\)/is;
  if (!fkRe.test(text)) {
    findings.push('missing FOREIGN KEY ("tenant_id") REFERENCES "tenant"("id")');
    return findings;
  }

  // Standard tenant-owned lifecycle: ON DELETE CASCADE (matches Foundation
  // tenant-owned tables). The clause may sit anywhere in the same statement.
  const cascadeRe =
    /FOREIGN KEY\s*\(\s*"?tenant_id"?\s*\)\s*REFERENCES\s*"?tenant"?\s*\(\s*"?id"?\s*\)[^;]*ON DELETE CASCADE/is;
  if (!cascadeRe.test(text)) {
    findings.push('tenant_id FK present but not ON DELETE CASCADE (standard tenant-owned lifecycle)');
  }
  return findings;
}
