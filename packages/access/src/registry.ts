import {
  PROTEUS_ACCESS_PERMISSIONS,
  buildPermissionRegistry,
  type PermissionRegistry,
} from "./permissions.js";

/**
 * The process-wide ACTIVE permission registry `authorize()` consults to decide
 * whether a requested permission id is known (ADR-012 §7, §13).
 *
 * Default: just Proteus's own `proteus.access.*` vocabulary, so Access
 * management calls resolve even before an application composes a full registry.
 * An application calls `setActivePermissionRegistry(buildPermissionRegistry([
 *   PROTEUS_ACCESS_PERMISSIONS, ...productPermissionLists ]))` once at startup.
 *
 * This is code state, not runtime configuration — it never changes an ALLOW
 * outcome, only whether an unknown permission fails closed via throw (dev/test)
 * or via DENY + loud audit (production).
 */
let active: PermissionRegistry = buildPermissionRegistry([PROTEUS_ACCESS_PERMISSIONS]);

export function setActivePermissionRegistry(registry: PermissionRegistry): void {
  active = registry;
}

export function getActivePermissionRegistry(): PermissionRegistry {
  return active;
}

/** Test/teardown helper — restore the Proteus-only default. */
export function resetActivePermissionRegistry(): void {
  active = buildPermissionRegistry([PROTEUS_ACCESS_PERMISSIONS]);
}
