import { AsyncLocalStorage } from "node:async_hooks";

/**
 * The low-level tenant isolation boundary primitive (ADR-011 §4).
 *
 * `TenantScope` is an **opaque / nominal** value: a `{ tenantId }` carrying a
 * runtime brand that only `mintTenantScope` (below) can attach. `@proteus/tenancy`
 * is the sole allowlisted caller of `mintTenantScope` (via the
 * `@proteus/database/tenancy` internal subpath); it runs the full fail-closed
 * resolution pipeline first and then mints. Feature/app code can hold and pass a
 * `TenantScope` (or the richer `TenantContext` that extends it) but cannot
 * construct a trusted one from unvalidated input:
 *
 *  - compile time: the brand key is a module-private `unique symbol`, so a
 *    plain object is not assignable to `TenantScope` without an (unsound) `as`;
 *  - run time: `assertTenantScope` checks the brand and throws for anything
 *    that was not minted here — an `as`-cast forgery is rejected at the
 *    repository-factory boundary.
 *
 * The tenant-bound repository/factory layer is the PRIMARY isolation mechanism
 * (validated `TenantScope` -> repository captures `tenantId` -> methods never
 * accept a `tenantId` override). The `AsyncLocalStorage` here + the Prisma
 * client extension are DEFENSE-IN-DEPTH only, never sufficient by themselves
 * (ADR-011 §5).
 */

/** Module-private brand. Never exported. */
const TENANT_SCOPE_BRAND: unique symbol = Symbol("proteus.database.tenantScope");

export interface TenantScope {
  readonly tenantId: string;
  /** @internal runtime brand — set only by `mintTenantScope`. */
  readonly [TENANT_SCOPE_BRAND]: true;
}

/**
 * Mint a branded, frozen `TenantScope` — or a branded, frozen richer object
 * that extends it (e.g. `@proteus/tenancy`'s `TenantContext`).
 *
 * INTERNAL: only `@proteus/tenancy` may call this (allowlisted import of
 * `@proteus/database/tenancy`), and only after its full fail-closed resolution
 * pipeline has succeeded. The brand is a non-enumerable own property keyed by a
 * module-private `unique symbol`, so it survives on the returned (frozen)
 * object but cannot be reproduced — or spread-copied — outside this module.
 *
 * `fields` must carry a non-empty `tenantId`; any additional properties
 * (`tenantSlug`, `actor`, `membership`, …) are copied verbatim onto the result.
 * `@proteus/database` does not interpret those — their meaning is owned by
 * `@proteus/tenancy`.
 */
export function mintTenantScope<T extends { tenantId: string }>(
  fields: T,
): T & TenantScope {
  if (!fields || typeof fields.tenantId !== "string" || fields.tenantId.length === 0) {
    throw new TypeError("mintTenantScope: fields.tenantId must be a non-empty string");
  }
  const scope = { ...fields } as T & { [TENANT_SCOPE_BRAND]?: true };
  Object.defineProperty(scope, TENANT_SCOPE_BRAND, {
    value: true,
    enumerable: false,
    writable: false,
    configurable: false,
  });
  return Object.freeze(scope) as T & TenantScope;
}

/** True iff `value` was minted by `mintTenantScope` in this module. */
export function isTenantScope(value: unknown): value is TenantScope {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as Record<PropertyKey, unknown>)[TENANT_SCOPE_BRAND] === true &&
    typeof (value as { tenantId?: unknown }).tenantId === "string"
  );
}

export class ForgedTenantScopeError extends Error {
  constructor() {
    super(
      "Forged or unbranded TenantScope: a TenantScope must be produced by " +
        "@proteus/tenancy's resolver, never constructed or cast by feature/app code.",
    );
    this.name = "ForgedTenantScopeError";
  }
}

/** Throw `ForgedTenantScopeError` unless `value` is a genuine minted `TenantScope`. */
export function assertTenantScope(value: unknown): asserts value is TenantScope {
  if (!isTenantScope(value)) throw new ForgedTenantScopeError();
}

// ---------------------------------------------------------------------------
// Ambient scope (defense-in-depth backstop for the Prisma extension)
// ---------------------------------------------------------------------------

const tenantScopeStorage = new AsyncLocalStorage<TenantScope>();

/** The ambient `TenantScope` for the current async execution, or `undefined`. */
export function getAmbientTenantScope(): TenantScope | undefined {
  return tenantScopeStorage.getStore();
}

/**
 * Run `fn` with `scope` as the ambient tenant scope. The tenant-bound
 * repository factory wraps every method body in this, so the Prisma extension
 * can fail loudly if a tenant-owned query somehow runs outside a repository.
 */
export function runWithTenantScope<T>(scope: TenantScope, fn: () => T): T {
  assertTenantScope(scope);
  return tenantScopeStorage.run(scope, fn);
}
