/**
 * Audit permission vocabulary (ADR-013 §15). Proteus defines EXACTLY ONE
 * audit permission in v1: `proteus.audit.read`. Reading / viewing audit history
 * is permission-gated and default-deny; the check is CALLER-ENFORCED
 * (`requirePermission("proteus.audit.read")` in application code, then
 * `queryAuditEvents(...)`) — `@proteus/audit` never depends on `@proteus/access`.
 *
 * `proteus.audit.export` is deliberately NOT defined: export does not exist in
 * v1, so the permission does not exist. It is added in the change set that
 * actually implements export.
 *
 * Writing an audit record is NOT permission-gated — it is a trusted side-effect
 * of an already-authorized action (ADR-013 §16).
 */

export interface AuditPermissionDescriptor {
  readonly id: string;
  readonly namespace: string;
  readonly description: string;
}

export const PROTEUS_AUDIT_PERMISSIONS: readonly AuditPermissionDescriptor[] = Object.freeze([
  {
    id: "proteus.audit.read",
    namespace: "proteus",
    description: "List and view tenant-scoped durable audit history.",
  },
]);

export const PROTEUS_AUDIT_PERMISSION_IDS = Object.freeze(
  PROTEUS_AUDIT_PERMISSIONS.map((d) => d.id),
) as readonly string[];
