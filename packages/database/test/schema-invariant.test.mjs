// GLOBAL-vs-tenant-owned schema invariant (ADR-011 §10, §20, §23; ADR-018 §5, §5A).
//
// Four jobs:
//   1. Scan the real Prisma schema FOLDER (`prisma/schema/**/*.prisma` —
//      `foundation/*` today, `product/*` once a consuming product adds models
//      under ADR-018 Product Persistence v1) and assert every model is EITHER
//      in GLOBAL_MODELS OR a well-formed tenant-owned model. The required shape
//      differs by ORIGIN: a Foundation-owned tenant model keeps its existing
//      rules (including a Prisma `tenant Tenant @relation(...)` field); a
//      PRODUCT-owned tenant model (a file under `.../schema/product/`) is held
//      to the tenant-SAFETY shape but is NOT required to declare a Prisma
//      relation to `Tenant` — it references tenancy structurally and the
//      `tenant_id -> tenant(id)` FK lives in its `_product_` migration
//      (ADR-018 §5A). It must additionally NOT declare a `Tenant` relation
//      (that would force a `foundation/tenancy.prisma` back-relation).
//   2. Prove the FOUNDATION checker works: a well-formed synthetic
//      Foundation-flavoured model is accepted, malformed ones rejected.
//   3. Prove the PRODUCT checker works through the REAL scan path: a well-formed
//      relation-LESS product model is accepted; missing tenantId, nullable /
//      wrong-typed tenantId, missing tenant index, tenant-independent
//      uniqueness, and a Prisma `Tenant` relation are each rejected. Synthetic
//      in-memory models only; NO real product model is added to the schema.
//   4. Prove a product model needs NO edit to `foundation/tenancy.prisma`.
//
// This file is inherited by every derived product (it ships inside
// `packages/database`, ADR-020) and runs there too — a real product IS
// expected to have real models under `prisma/schema/product/**` (ADR-018).
// Every generic assertion below (jobs 1, 3, 4) is written to hold for ANY
// number of product models, using each model's ORIGIN (which `.prisma` file
// it came from — `.../schema/product/` vs `.../schema/foundation/`, tracked
// in `modelOrigin` below), never a hardcoded model name — see
// `isProductOrigin` (used by jobs 3/4's merged-schema tests) and its paired
// name-agnostic regression tests, which prove classification still holds
// when a DIFFERENTLY-named product model is present, not only the literal
// "SyntheticProductRecord" fixture name job 3 also uses to exercise the
// checker in isolation. The one assertion that is true only of the CANONICAL
// Proteus source/template tree (that the product area currently ships NO
// real model at all) is scoped explicitly to that tree and skipped elsewhere
// — see `isCanonicalProteusSource` (`./fixtures/repo-provenance.mjs`, shared
// with `product-clean-room.test.mjs`).

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { GLOBAL_MODELS } from "../dist/global-models.js";
import { isCanonicalProteusSource } from "./fixtures/repo-provenance.mjs";

// `packages/database` (this file included, per ADR-020/`proteus create`'s
// manifest `roots`) is inherited verbatim by every derived product — this
// suite runs there too, not only in the Proteus foundation repo. A derived
// product is EXPECTED to have real product-origin models under
// `prisma/schema/product/**` (ADR-018); a handful of assertions below are
// true only of the CANONICAL Proteus source/template tree (which ships that
// area empty) and must not be asserted as a general derived-product
// invariant — see `isCanonicalProteusSource` (`./fixtures/repo-provenance.mjs`).

// The Prisma schema is a multi-file FOLDER (`prisma/schema/**/*.prisma` —
// ADR-018 Product Persistence Foundation v1). Prisma composes every `.prisma`
// file in it into one project; this test does the same, but keeps each model's
// ORIGIN FILE so it can apply the Foundation vs product rule set (ADR-018 §5A).
const schemaDir = fileURLToPath(new URL("../prisma/schema/", import.meta.url));

/** Every `.prisma` file under `dir`, recursively, sorted for stable output. */
function collectPrismaFiles(dir) {
  const out = [];
  for (const ent of readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const p = dir + ent.name;
    if (ent.isDirectory()) out.push(...collectPrismaFiles(p + "/"));
    else if (ent.name.endsWith(".prisma")) out.push(p);
  }
  return out;
}

/** Extract each `model X { ... }` block (naive brace match is enough here). */
function parseModels(src) {
  const models = {};
  const re = /(^|\n)\s*model\s+([A-Za-z0-9_]+)\s*\{/g;
  let m;
  while ((m = re.exec(src)) !== null) {
    const name = m[2];
    const start = re.lastIndex;
    let depth = 1;
    let i = start;
    for (; i < src.length && depth > 0; i += 1) {
      if (src[i] === "{") depth += 1;
      else if (src[i] === "}") depth -= 1;
    }
    models[name] = src.slice(start, i - 1);
  }
  return models;
}

const prismaFiles = collectPrismaFiles(schemaDir);

/** Flat concat — used only by the synthetic-append tests below. */
const schema = prismaFiles.map((p) => readFileSync(p, "utf8")).join("\n");

/** name -> { body, product } for every model in the real schema folder. */
const modelOrigin = {};
for (const p of prismaFiles) {
  const isProduct = /\/product\//.test(p);
  for (const [name, body] of Object.entries(parseModels(readFileSync(p, "utf8")))) {
    modelOrigin[name] = { body, product: isProduct };
  }
}
/** Back-compat plain `name -> body` map. */
const models = Object.fromEntries(Object.entries(modelOrigin).map(([n, e]) => [n, e.body]));

/**
 * The invariant checker. Returns the list of ways `body` fails the tenant-owned
 * shape (empty list == conforms). `opts.product` selects the rule set:
 *
 *   Foundation (default): non-null `tenant_id uuid`, tenant index,
 *     tenant-inclusive `@@unique`, AND a `tenant Tenant @relation(...)` field.
 *
 *   product (ADR-018 §5A): non-null `tenant_id uuid` mapped to `"tenant_id"`,
 *     tenant index, no tenant-INDEPENDENT uniqueness on a tenant-scoped key,
 *     and NO Prisma `Tenant` relation (structural reference only; the FK is in
 *     the `_product_` migration). A relation is NOT required and a product model
 *     with no `@@unique` at all is fine ("tenant-scoped uniqueness where
 *     applicable").
 */
function tenantOwnedViolations(name, body, { product = false } = {}) {
  const v = [];

  // --- shared tenant-SAFETY shape ------------------------------------------
  if (!/\btenantId\s+String\b/.test(body)) {
    v.push(`${name}: must declare \`tenantId String\``);
  }
  if (!/\btenantId\s+String[^\n]*@db\.Uuid/.test(body)) {
    v.push(`${name}: \`tenantId\` must be a native uuid (@db.Uuid)`);
  }
  if (/\btenantId\s+String\?/.test(body)) {
    v.push(`${name}: \`tenantId\` must be NON-null`);
  }
  if (!/@@index\(\[tenantId(,[^\]]*)?\]\)/.test(body)) {
    v.push(`${name}: must have \`@@index([tenantId, ...])\``);
  }

  if (product) {
    // ADR-018 §5A — structural tenancy reference, no Foundation-file edit.
    if (!/\btenantId\s+String[^\n]*@map\("tenant_id"\)/.test(body)) {
      v.push(`${name}: \`tenantId\` must \`@map("tenant_id")\` (canonical Foundation tenancy column)`);
    }
    // No tenant-INDEPENDENT uniqueness on a tenant-scoped key.
    for (const um of body.matchAll(/@@unique\(\[([^\]]+)\]/g)) {
      if (!/^\s*tenantId\b/.test(um[1])) {
        v.push(`${name}: \`@@unique([${um[1].trim()}])\` is not tenant-scoped (must lead with \`tenantId\`)`);
      }
    }
    if (/^\s*[A-Za-z0-9_]+\s+[A-Za-z0-9_?[\]]+[^\n]*\s@unique\b/m.test(body)) {
      v.push(`${name}: a tenant-owned product model must not use a field-level \`@unique\` (use \`@@unique([tenantId, ...])\`)`);
    }
    // MUST NOT declare a Prisma relation to `Tenant` — that forces an opposite
    // relation field on the Foundation `Tenant` model (a `foundation/**` edit,
    // forbidden by ADR-018 §4; breaks `proteus create` — §5A).
    if (/\b[A-Za-z0-9_]+\s+Tenant(\?|\[\])?\s+@relation\b/.test(body)) {
      v.push(
        `${name}: a product-owned model must NOT declare a Prisma relation to \`Tenant\` ` +
          `(ADR-018 §5A — reference tenancy via \`tenant_id\` + a FK in the \`_product_\` migration)`,
      );
    }
  } else {
    // Foundation-owned tenant models: existing rules, unchanged.
    if (!/@@unique\(\[tenantId,[^\]]+\]\)/.test(body)) {
      v.push(`${name}: uniqueness must be tenant-inclusive (\`@@unique([tenantId, ...])\`)`);
    }
    if (!/\btenant\s+Tenant\s+@relation\([^)]*fields:\s*\[tenantId\]/.test(body)) {
      v.push(`${name}: a Foundation tenant-owned model must have \`tenant Tenant @relation(fields: [tenantId], ...)\``);
    }
  }
  return v;
}

test("schema has the tenancy control-plane models + the Better-Auth User model", () => {
  for (const name of ["User", "Tenant", "TenantMembership"]) {
    assert.ok(models[name], `expected model ${name} in the prisma/schema/ folder`);
  }
});

test("Foundation's own tenant-owned models are exactly its control data (ADR-011..ADR-015), regardless of any product model alongside them", () => {
  // Scoped to Foundation ORIGIN only (`.../schema/foundation/**`), via the
  // real per-file origin map — not the whole schema. The Access/RBAC models
  // (ADR-012), `AuditEvent` (ADR-013), `StoredFile` (ADR-014), and
  // `TenantInvite` (ADR-015) are Foundation's complete tenant-owned set;
  // `SystemAuditEvent` is GLOBAL. This holds whether or not a product has
  // added its OWN tenant-owned model(s) under `prisma/schema/product/**`
  // (ADR-018) — those are asserted separately, by origin, below.
  const globals = new Set(GLOBAL_MODELS);
  const foundationTenantOwned = Object.entries(modelOrigin)
    .filter(([name, { product }]) => !globals.has(name) && !product)
    .map(([name]) => name)
    .sort();
  assert.deepEqual(
    foundationTenantOwned,
    ["AuditEvent", "Role", "RoleAssignment", "RolePermission", "StoredFile", "TenantInvite"],
    `unexpected Foundation-origin tenant-owned model(s): ${foundationTenantOwned.join(", ")}`,
  );
});

test("every real model is classified: GLOBAL, or tenant-owned with the origin-correct shape", () => {
  const globals = new Set(GLOBAL_MODELS);
  for (const [name, { body, product }] of Object.entries(modelOrigin)) {
    if (globals.has(name)) continue;
    assert.deepEqual(
      tenantOwnedViolations(name, body, { product }),
      [],
      `${name} is neither GLOBAL nor a well-formed ${product ? "product" : "Foundation"} tenant-owned model`,
    );
  }
});

test(
  "in the canonical Proteus source/template tree, the product schema area ships no real tenant-owned model",
  { skip: isCanonicalProteusSource ? false : "meaningful only in the canonical Proteus source/template tree — a derived product is expected to have real product-origin models (ADR-018)" },
  () => {
    const globals = new Set(GLOBAL_MODELS);
    for (const [name, { product }] of Object.entries(modelOrigin)) {
      if (globals.has(name)) continue;
      assert.equal(product, false, `${name} is unexpectedly under prisma/schema/product/ in the canonical source tree`);
    }
  },
);

test("GLOBAL_MODELS is exactly the Better-Auth identity + tenancy control plane + Access catalog + system audit + User Access Lifecycle v1 + Platform Admin Bootstrap Gate v1", () => {
  assert.deepEqual(
    [...GLOBAL_MODELS].sort(),
    [
      "Account",
      "BootstrapUserClaim",
      "PermissionDefinition",
      "PlatformAdmin",
      "Session",
      "SystemAuditEvent",
      "Tenant",
      "TenantMembership",
      "TwoFactor",
      "User",
      "UserAccessProfile",
      "Verification",
    ].sort(),
  );
});

// --- FOUNDATION checker: a Foundation-flavoured model (has the relation) -----

const VALID_TENANT_OWNED = `
  id        String   @id @db.Uuid
  tenantId  String   @map("tenant_id") @db.Uuid
  label     String
  createdAt DateTime @default(now()) @map("created_at")

  tenant Tenant @relation(fields: [tenantId], references: [id], onDelete: Cascade)

  @@unique([tenantId, label])
  @@index([tenantId])
`;

test("FOUNDATION checker ACCEPTS a well-formed synthetic Foundation tenant-owned model", () => {
  assert.deepEqual(tenantOwnedViolations("SyntheticGood", VALID_TENANT_OWNED), []);
});

test("FOUNDATION checker REJECTS each malformed synthetic Foundation tenant-owned model", () => {
  const mutations = {
    "missing tenantId entirely": VALID_TENANT_OWNED.replace(
      /\n\s*tenantId\s+String\s+@map\("tenant_id"\)\s+@db\.Uuid/,
      "",
    ),
    "nullable tenantId": VALID_TENANT_OWNED.replace(
      'tenantId  String   @map("tenant_id") @db.Uuid',
      'tenantId  String?  @map("tenant_id") @db.Uuid',
    ),
    "tenantId not @db.Uuid": VALID_TENANT_OWNED.replace(
      'tenantId  String   @map("tenant_id") @db.Uuid',
      'tenantId  String   @map("tenant_id")',
    ),
    "missing tenant relation": VALID_TENANT_OWNED.replace(
      "tenant Tenant @relation(fields: [tenantId], references: [id], onDelete: Cascade)",
      "",
    ),
    "missing @@index([tenantId])": VALID_TENANT_OWNED.replace("@@index([tenantId])", ""),
    "non-tenant-inclusive @@unique": VALID_TENANT_OWNED.replace(
      "@@unique([tenantId, label])",
      "@@unique([label])",
    ),
  };
  for (const [label, body] of Object.entries(mutations)) {
    const violations = tenantOwnedViolations(`Synthetic_${label}`, body);
    assert.ok(
      violations.length >= 1,
      `expected the Foundation checker to reject "${label}", got no violations`,
    );
  }
});

// --- PRODUCT checker (ADR-018 §5A): a relation-LESS product model -------------
//
// A model a consuming product would place under `prisma/schema/product/`. It
// has no product-domain meaning here — it is the smallest tenant-owned shape,
// exercised through the REAL scan path (parseModels + the GLOBAL-vs-tenant-owned
// classification with `{ product: true }`), NOT the checker in isolation. It
// carries NO `tenant Tenant @relation(...)` — tenancy is referenced by the
// `tenant_id` column; the `tenant_id -> tenant(id)` FK is authored in the
// `_product_` migration.

const SYNTHETIC_PRODUCT_MODEL_NAME = "SyntheticProductRecord";
const SYNTHETIC_PRODUCT_MODEL = `
model SyntheticProductRecord {
  id        String   @id @db.Uuid
  tenantId  String   @map("tenant_id") @db.Uuid
  name      String
  createdAt DateTime @default(now()) @map("created_at")

  @@unique([tenantId, name])
  @@index([tenantId])
  @@map("synthetic_product_record")
}
`;

// A SECOND, differently-named synthetic product model — regression coverage
// proving the classification below has no hidden dependency on the literal
// name "SyntheticProductRecord". A real ADR-018 derived product's schema
// folder already carries its OWN, differently-named product model(s); the
// `withProduct` scan below merges those real models into `schema` (the flat
// concat of the real schema folder) alongside whichever ONE model a given
// test appends — so the classification must key off real per-file origin
// (`modelOrigin`) for everything already in the folder, and off the caller's
// explicit `appendedModelName` for the one appended in-memory, never off a
// specific literal name.
const ALTERNATE_PRODUCT_MODEL_NAME = "AlternateWidgetRecord";
const ALTERNATE_PRODUCT_MODEL = `
model AlternateWidgetRecord {
  id        String   @id @db.Uuid
  tenantId  String   @map("tenant_id") @db.Uuid
  sku       String
  createdAt DateTime @default(now()) @map("created_at")

  @@unique([tenantId, sku])
  @@index([tenantId])
  @@map("alternate_widget_record")
}
`;

/**
 * Origin-aware product classification for a model appearing in the MERGED
 * schema text (`schema` — the real schema folder's flat concat — plus ONE
 * model appended in-memory by a test). A model already present in the real
 * schema folder keeps its real per-file origin (`modelOrigin`, computed from
 * `.../schema/product/**` vs `.../schema/foundation/**` — ADR-018 §5A); the
 * appended in-memory model is product-origin because the CALLER names it,
 * never because of a specific hardcoded literal. This is what makes the
 * classification correct whether `schema` is the canonical Proteus source
 * (no real product models) or an already-populated derived product's (one or
 * more real, differently-named product models already present).
 */
function isProductOrigin(name, appendedModelName) {
  if (name === appendedModelName) return true;
  return modelOrigin[name]?.product === true;
}

/** Shared body of "PRODUCT model WITHOUT a Prisma Tenant relation passes the real scan path", parametrized by model name/source so it can be proven name-agnostic (see below). */
function assertProductModelPassesRealScanPath(modelName, modelSource) {
  const withProduct = parseModels(`${schema}\n${modelSource}`);
  const globals = new Set(GLOBAL_MODELS);

  assert.ok(withProduct[modelName], "the product model must be picked up by the folder scan path");
  assert.ok(!globals.has(modelName), "a product model is NEVER GLOBAL");
  assert.deepEqual(
    tenantOwnedViolations(modelName, withProduct[modelName], { product: true }),
    [],
    "a relation-less product model must satisfy every PRODUCT tenant-safety requirement",
  );

  // ...the whole-schema classification loop (job #1) still passes: every
  // model keeps its REAL origin (Foundation or a pre-existing real product
  // model), and the appended one classifies as product because THIS CALL
  // names it — never via a hardcoded literal.
  for (const [name, body] of Object.entries(withProduct)) {
    if (globals.has(name)) continue;
    const isProduct = isProductOrigin(name, modelName);
    assert.deepEqual(
      tenantOwnedViolations(name, body, { product: isProduct }),
      [],
      `${name} is neither GLOBAL nor a well-formed ${isProduct ? "product" : "Foundation"} tenant-owned model`,
    );
  }
}

test("PRODUCT model WITHOUT a Prisma Tenant relation passes the real scan path (ADR-018 §5A)", () => {
  assertProductModelPassesRealScanPath(SYNTHETIC_PRODUCT_MODEL_NAME, SYNTHETIC_PRODUCT_MODEL);
});

test("classification is name-agnostic: a DIFFERENTLY named product model also passes the real scan path (no hidden dependency on the literal name SyntheticProductRecord)", () => {
  assertProductModelPassesRealScanPath(ALTERNATE_PRODUCT_MODEL_NAME, ALTERNATE_PRODUCT_MODEL);
});

test("PRODUCT checker REJECTS each malformed product model (each required guarantee)", () => {
  const globals = new Set(GLOBAL_MODELS);
  const cases = {
    "missing tenantId": SYNTHETIC_PRODUCT_MODEL.replace(
      /\n\s*tenantId\s+String\s+@map\("tenant_id"\)\s+@db\.Uuid/,
      "",
    ),
    "nullable tenant ownership": SYNTHETIC_PRODUCT_MODEL.replace(
      'tenantId  String   @map("tenant_id") @db.Uuid',
      'tenantId  String?  @map("tenant_id") @db.Uuid',
    ),
    "tenant ownership not a uuid": SYNTHETIC_PRODUCT_MODEL.replace(
      'tenantId  String   @map("tenant_id") @db.Uuid',
      'tenantId  String   @map("tenant_id")',
    ),
    "tenant ownership not mapped to tenant_id": SYNTHETIC_PRODUCT_MODEL.replace(
      'tenantId  String   @map("tenant_id") @db.Uuid',
      'tenantId  String   @db.Uuid',
    ),
    "missing required tenant index": SYNTHETIC_PRODUCT_MODEL.replace("\n  @@index([tenantId])", ""),
    "uniqueness omits tenant ownership": SYNTHETIC_PRODUCT_MODEL.replace(
      "@@unique([tenantId, name])",
      "@@unique([name])",
    ),
    "field-level @unique on a tenant-scoped key": SYNTHETIC_PRODUCT_MODEL.replace(
      "  name      String\n",
      "  name      String   @unique\n",
    ),
    "declares a Prisma relation to Tenant (forces a foundation edit)": SYNTHETIC_PRODUCT_MODEL.replace(
      "\n  @@unique([tenantId, name])",
      "\n  tenant Tenant @relation(fields: [tenantId], references: [id], onDelete: Cascade)\n\n  @@unique([tenantId, name])",
    ),
  };
  for (const [label, model] of Object.entries(cases)) {
    const parsed = parseModels(`${schema}\n${model}`);
    const body = parsed.SyntheticProductRecord;
    assert.ok(body !== undefined, `[${label}] product model must still be scanned`);
    assert.ok(!globals.has("SyntheticProductRecord"), `[${label}] product model is never GLOBAL`);
    assert.ok(
      tenantOwnedViolations("SyntheticProductRecord", body, { product: true }).length >= 1,
      `[${label}] the product scan path must reject this model`,
    );
  }
});

/** Shared body of "PRODUCT model needs NO edit to foundation/tenancy.prisma", parametrized so it can be proven name-agnostic (see below). */
function assertProductModelNeedsNoTenancyEdit(modelName, modelSource) {
  const tenancyPath = fileURLToPath(new URL("../prisma/schema/foundation/tenancy.prisma", import.meta.url));
  const tenancy = readFileSync(tenancyPath, "utf8");
  const tenantBody = parseModels(tenancy).Tenant;
  assert.ok(tenantBody, "foundation/tenancy.prisma must define model Tenant");

  // The Foundation `Tenant` model carries no field whose type is the product
  // model — i.e. adding the product model required no back-relation.
  assert.ok(
    !new RegExp(`\\b${modelName}\\b`).test(tenancy),
    "foundation/tenancy.prisma must not reference any product model",
  );

  // And the full classification passes with tenancy.prisma exactly as-is —
  // every model keeping its REAL origin, the appended one classified as
  // product because THIS CALL names it, never a hardcoded literal.
  const globals = new Set(GLOBAL_MODELS);
  const withProduct = parseModels(`${schema}\n${modelSource}`);
  for (const [name, body] of Object.entries(withProduct)) {
    if (globals.has(name)) continue;
    const isProduct = isProductOrigin(name, modelName);
    assert.deepEqual(tenantOwnedViolations(name, body, { product: isProduct }), []);
  }
}

test("PRODUCT model needs NO edit to foundation/tenancy.prisma (ADR-018 §4, §5A)", () => {
  assertProductModelNeedsNoTenancyEdit(SYNTHETIC_PRODUCT_MODEL_NAME, SYNTHETIC_PRODUCT_MODEL);
});

test("classification is name-agnostic: a DIFFERENTLY named product model also needs no foundation/tenancy.prisma edit", () => {
  assertProductModelNeedsNoTenancyEdit(ALTERNATE_PRODUCT_MODEL_NAME, ALTERNATE_PRODUCT_MODEL);
});
