import { Prisma } from "@prisma/client";

import { isGlobalModel } from "./global-models.js";
import { getAmbientTenantScope } from "./tenant-scope.js";

/**
 * DEFENSE-IN-DEPTH Prisma client extension (ADR-011 §5). NOT the primary
 * isolation mechanism — that is the `TenantContext`-bound repository/factory
 * layer, which captures `tenantId` and whose methods never accept a `tenantId`
 * override. This extension exists only to make two classes of mistake loud:
 *
 *  1. a tenant-owned model operation that runs with NO ambient `TenantScope`
 *     (e.g. someone bypassed a repository) -> **throws** `TenantScopeRequiredError`;
 *  2. a top-level operation that "forgot" its tenant filter -> the extension
 *     reinforces `tenantId` from the ambient scope.
 *
 * It is explicitly NOT trusted for: nested relation reads/writes
 * (`include` / `select` / nested `create` / `connect`), `$queryRaw` /
 * `$executeRaw`, or `SystemDataAccess` (which uses the unextended client on
 * purpose). Those are covered by repository discipline, tenant-inclusive schema
 * constraints, and tests.
 *
 * GLOBAL models (Better-Auth-owned + tenancy control plane) pass through
 * untouched.
 */

export class TenantScopeRequiredError extends Error {
  constructor(
    readonly model: string,
    readonly operation: string,
  ) {
    super(
      `Tenant-owned operation "${model}.${operation}" ran without an ambient ` +
        `TenantScope. Tenant-owned data must be accessed through a ` +
        `TenantContext-bound repository, or through SystemDataAccess for a ` +
        `sanctioned cross-tenant operation.`,
    );
    this.name = "TenantScopeRequiredError";
  }
}

/** Operations whose `where` is the full `WhereInput` — safe to wrap in `AND`. */
const AND_WHERE_OPERATIONS = new Set([
  "findMany",
  "findFirst",
  "findFirstOrThrow",
  "count",
  "aggregate",
  "groupBy",
  "updateMany",
  "deleteMany",
]);

/** Operations whose `where` is a unique input — merge `tenantId` as a scalar. */
const UNIQUE_WHERE_OPERATIONS = new Set([
  "findUnique",
  "findUniqueOrThrow",
  "update",
  "delete",
]);

function withTenantId(where: unknown, tenantId: string): Record<string, unknown> {
  const existing = (where ?? {}) as Record<string, unknown>;
  return { AND: [{ tenantId }, existing] };
}

function mergeScalarTenantId(where: unknown, tenantId: string): Record<string, unknown> {
  return { ...((where ?? {}) as Record<string, unknown>), tenantId };
}

function forceDataTenantId(data: unknown, tenantId: string): unknown {
  if (Array.isArray(data)) {
    return data.map((row) => ({ ...(row as Record<string, unknown>), tenantId }));
  }
  return { ...((data ?? {}) as Record<string, unknown>), tenantId };
}

/**
 * The backstop's decision, as a pure function so it can be exercised directly
 * (`test/prisma-extension.test.mjs`) without a generated Prisma client — which
 * matters because Tenancy Foundation v1 ships no tenant-owned model for the
 * extension to route through at runtime (ADR-011).
 *
 * - GLOBAL model  -> returns `args` unchanged.
 * - non-GLOBAL model, NO ambient `TenantScope` -> throws `TenantScopeRequiredError`.
 * - non-GLOBAL model, ambient scope present -> returns a shallow copy of `args`
 *   with `tenantId` reinforced into `where` / `data` per operation kind.
 */
export function scopeOperationArgs(input: {
  model: string | undefined;
  operation: string;
  args: unknown;
}): unknown {
  const { model, operation } = input;
  const args = (input.args ?? {}) as Record<string, unknown>;

  if (isGlobalModel(model)) {
    return input.args;
  }

  const scope = getAmbientTenantScope();
  if (!scope) {
    throw new TenantScopeRequiredError(String(model), String(operation));
  }
  const tenantId = scope.tenantId;
  const next: Record<string, unknown> = { ...args };

  if (AND_WHERE_OPERATIONS.has(operation)) {
    next.where = withTenantId(next.where, tenantId);
  } else if (UNIQUE_WHERE_OPERATIONS.has(operation)) {
    next.where = mergeScalarTenantId(next.where, tenantId);
  } else if (operation === "create" || operation === "createMany") {
    next.data = forceDataTenantId(next.data, tenantId);
  } else if (operation === "upsert") {
    next.where = mergeScalarTenantId(next.where, tenantId);
    next.create = forceDataTenantId(next.create, tenantId);
  } else if (operation === "createManyAndReturn") {
    next.data = forceDataTenantId(next.data, tenantId);
  }
  // Any other operation: args pass through unchanged, but the ambient-scope
  // requirement above still applied.

  return next;
}

export const tenantScopeExtension = Prisma.defineExtension({
  name: "proteus-tenant-scope-backstop",
  query: {
    $allModels: {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      $allOperations({ model, operation, args, query }: any) {
        return query(scopeOperationArgs({ model, operation, args }));
      },
    },
  },
});
