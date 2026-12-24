import { AuditError } from "./errors.js";

/**
 * Canonical audit event name (ADR-013 §4): `<namespace>.<domain...>.<action>` —
 * lowercase, `[a-z0-9_]+` segments, at least 3. The first segment is the
 * namespace; `proteus` is reserved for Proteus, every consuming product owns
 * its own namespace. Code-defined validated strings — NO persisted catalog.
 */

const SEGMENT = "[a-z0-9_]+";
export const EVENT_NAME_PATTERN = new RegExp(`^${SEGMENT}(?:\\.${SEGMENT}){2,}$`);

/** Total length guard so an event name cannot itself become an oversized blob. */
const MAX_EVENT_NAME_LENGTH = 200;

export function isValidEventName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_EVENT_NAME_LENGTH &&
    EVENT_NAME_PATTERN.test(value)
  );
}

export function assertValidEventName(value: unknown): asserts value is string {
  if (!isValidEventName(value)) {
    throw new AuditError(
      `"${String(value)}" is not a valid audit event name (expected ` +
        `<namespace>.<domain...>.<action>, lowercase [a-z0-9_] segments, at least 3).`,
    );
  }
}

export function eventNamespace(name: string): string {
  const dot = name.indexOf(".");
  return dot > 0 ? name.slice(0, dot) : name;
}

/** Proteus's own reserved namespace. */
export const PROTEUS_EVENT_NAMESPACE = "proteus";

/**
 * A few Proteus-emitted event names, exported so Proteus code and tests refer
 * to the same literals. Consuming products define their own — never here.
 */
export const PROTEUS_EVENTS = Object.freeze({
  TENANT_PROVISIONED: "proteus.tenant.provisioned",
  ACCESS_OWNER_BOOTSTRAPPED: "proteus.access.owner.bootstrapped",
  ACCESS_REGISTRY_SYNCED: "proteus.access.registry.synced",
  ACCESS_ROLE_CREATED: "proteus.access.role.created",
  ACCESS_ROLE_ASSIGNED: "proteus.access.role.assigned",
  ACCESS_ROLE_UNASSIGNED: "proteus.access.role.unassigned",
  ACCESS_ROLE_PERMISSION_GRANTED: "proteus.access.role.permission.granted",
  ACCESS_ROLE_PERMISSION_REVOKED: "proteus.access.role.permission.revoked",
  ACCESS_MEMBER_REMOVED: "proteus.access.member.removed",
} as const);
