// GLOBAL-vs-tenant-owned schema invariant (ADR-011 §10, §20, §23).
//
// Two jobs:
//   1. Parse the real schema.prisma and assert every model is EITHER in
//      GLOBAL_MODELS OR tenant-owned with the required shape. Tenancy
//      Foundation v1 ships NO tenant-owned model, so (1) is a standing guard
//      that bites the moment one is added.
//   2. Prove the invariant CHECKER ITSELF works: feed it a well-formed
//      synthetic tenant-owned model (accepted) and several malformed ones
//      (each rejected). This is what keeps (1) meaningful while there is no
//      real tenant-owned model in the file.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { GLOBAL_MODELS } from "../dist/global-models.js";

const schemaPath = fileURLToPath(new URL("../prisma/schema.prisma", import.meta.url));
const schema = readFileSync(schemaPath, "utf8");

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

/**
 * The invariant checker. Returns the list of ways `body` fails the tenant-owned
 * shape (empty list == conforms). This is the single mechanism used for both
 * the real-schema guard and the synthetic-definition proof.
 */
function tenantOwnedViolations(name, body) {
  const v = [];
  if (!/\btenantId\s+String\b/.test(body)) {
    v.push(`${name}: must declare \`tenantId String\``);
  }
  if (!/\btenantId\s+String[^\n]*@db\.Uuid/.test(body)) {
    v.push(`${name}: \`tenantId\` must be a native uuid (@db.Uuid)`);
  }
  if (/\btenantId\s+String\?/.test(body)) {
    v.push(`${name}: \`tenantId\` must be NON-null`);
  }
  if (!/\btenant\s+Tenant\s+@relation\([^)]*fields:\s*\[tenantId\]/.test(body)) {
    v.push(`${name}: must have \`tenant Tenant @relation(fields: [tenantId], ...)\``);
  }
  if (!/@@index\(\[tenantId(,[^\]]*)?\]\)/.test(body)) {
    v.push(`${name}: must have \`@@index([tenantId, ...])\``);
  }
  if (!/@@unique\(\[tenantId,[^\]]+\]\)/.test(body)) {
    v.push(`${name}: uniqueness must be tenant-inclusive (\`@@unique([tenantId, ...])\`)`);
  }
  return v;
}

const models = parseModels(schema);

test("schema has the tenancy control-plane models + the Better-Auth User model", () => {
  for (const name of ["User", "Tenant", "TenantMembership"]) {
    assert.ok(models[name], `expected model ${name} in schema.prisma`);
  }
});

test("the only tenant-owned models are foundation control data (ADR-011..ADR-015)", () => {
  // Proteus still ships NO consuming-product tenant-owned DOMAIN model. The
  // tenant-owned models that exist are foundation control data: the Access/RBAC
  // models (ADR-012), `AuditEvent` (ADR-013), `StoredFile` (ADR-014), and
  // `TenantInvite` (ADR-015). `SystemAuditEvent` is GLOBAL. A consuming
  // product's first tenant-owned model arrives with that product, each with its
  // own negative cross-tenant tests.
  const globals = new Set(GLOBAL_MODELS);
  const tenantOwned = Object.keys(models)
    .filter((n) => !globals.has(n))
    .sort();
  assert.deepEqual(
    tenantOwned,
    ["AuditEvent", "Role", "RoleAssignment", "RolePermission", "StoredFile", "TenantInvite"],
    `unexpected tenant-owned model(s): ${tenantOwned.join(", ")}`,
  );
});

test("every real model is classified: GLOBAL, or tenant-owned with the required shape", () => {
  const globals = new Set(GLOBAL_MODELS);
  for (const [name, body] of Object.entries(models)) {
    if (globals.has(name)) continue;
    assert.deepEqual(
      tenantOwnedViolations(name, body),
      [],
      `${name} is neither GLOBAL nor a well-formed tenant-owned model`,
    );
  }
});

test("GLOBAL_MODELS is exactly the Better-Auth identity + tenancy control plane + Access catalog + system audit", () => {
  assert.deepEqual(
    [...GLOBAL_MODELS].sort(),
    [
      "Account",
      "PermissionDefinition",
      "Session",
      "SystemAuditEvent",
      "Tenant",
      "TenantMembership",
      "TwoFactor",
      "User",
      "Verification",
    ].sort(),
  );
});

// --- prove the checker itself recognises a valid tenant-owned model ----------

const VALID_TENANT_OWNED = `
  id        String   @id @db.Uuid
  tenantId  String   @map("tenant_id") @db.Uuid
  label     String
  createdAt DateTime @default(now()) @map("created_at")

  tenant Tenant @relation(fields: [tenantId], references: [id], onDelete: Cascade)

  @@unique([tenantId, label])
  @@index([tenantId])
`;

test("checker ACCEPTS a well-formed synthetic tenant-owned model", () => {
  assert.deepEqual(tenantOwnedViolations("SyntheticGood", VALID_TENANT_OWNED), []);
});

test("checker REJECTS each malformed synthetic tenant-owned model", () => {
  const mutations = {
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
      `expected the checker to reject "${label}", got no violations`,
    );
  }
});
