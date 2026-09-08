/**
 * Built-in role vocabulary (ADR-012 §2, §18).
 *
 * Proteus ships EXACTLY ONE built-in role: `owner`. It is tenant-owned, created
 * per tenant at provisioning, `isSystem = true`, `grantsAllInTenant = true`,
 * undeletable, its `key` frozen. It receives the `proteus.access.*` management
 * permissions (and every other permission) through `grantsAllInTenant`, never
 * through explicit `RolePermission` fan-out rows.
 *
 * Proteus does NOT ship generic ADMIN / MEMBER roles — they carry no universal
 * permission semantics Proteus could honor. A consuming product defines its own
 * roles (keys) and maps permissions to them.
 */

export const BUILTIN_ROLE_OWNER = "owner";

/** Role keys reserved for Proteus built-ins — a product may not create these. */
export const RESERVED_ROLE_KEYS: readonly string[] = Object.freeze([BUILTIN_ROLE_OWNER]);

const ROLE_KEY_PATTERN = /^[a-z][a-z0-9_]{1,62}$/;

export function isValidRoleKey(key: string): boolean {
  return ROLE_KEY_PATTERN.test(key);
}

export function isReservedRoleKey(key: string): boolean {
  return RESERVED_ROLE_KEYS.includes(key);
}
