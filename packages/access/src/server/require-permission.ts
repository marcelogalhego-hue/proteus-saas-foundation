import { AccessDeniedError } from "../errors.js";
import { authorize, type AuthorizeInput } from "./authorize.js";

/**
 * Enforcement helper (ADR-012 §9). Calls `authorize`; returns on ALLOW, throws
 * `AccessDeniedError` (carrying the stable `reason` + `permission`) on DENY.
 * `AccessError` from `authorize` (caller/deployment fault) propagates unchanged.
 *
 * No framework coupling — usable identically from Server Components, Server
 * Actions, Route Handlers, and future job runners.
 */
export async function requirePermission(input: AuthorizeInput): Promise<void> {
  const decision = await authorize(input);
  if (!decision.allowed) {
    const permission =
      typeof input.permission === "string"
        ? input.permission
        : `${input.permission.namespace}.${input.permission.resource}.${input.permission.action}`;
    throw new AccessDeniedError(decision.reason, permission);
  }
}
