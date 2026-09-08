# packages/audit — Scoped Instructions

Read the root `AGENTS.md` first. This file only adds what is specific to this boundary. Full rationale: [ADR-013](../../docs/adr/ADR-013-audit-event-log-foundation-v1.md) (Audit / Event Log Foundation v1 — the authoritative detail).

## What's built (Audit / Event Log Foundation v1)

A durable, append-only accountability record — **not** operational logging, **not** an event bus.

- `@proteus/audit` (safe barrel — pure types / constants / validators / errors, no `server-only`, no Prisma type): `AUDIT_OUTCOMES` / `AUDIT_ACTOR_TYPES` / `AUDIT_DURABILITY` / `AUDIT_METADATA_LIMITS`, `isValidEventName` / `assertValidEventName` / `PROTEUS_EVENTS`, `assertSafeAuditMetadata` / `isProhibitedMetadataKey`, `AuditError` / `AuditMetadataError`, `PROTEUS_AUDIT_PERMISSIONS` (`proteus.audit.read` only), and the DTO / input types.
- `@proteus/audit/server` (`import "server-only"` on the barrel only; individual `src/server/*` modules avoid a transitive `server-only` import so `node:test` can load them — same split as `@proteus/tenancy` / `@proteus/access`): `recordAuditEvent`, `withAuditTransaction`, `recordAuditEventTx`, `queryAuditEvents`, `recordSystemAuditEvent`, `querySystemAuditEvents`.

## Rules

- **Never write `AuditEvent` / `SystemAuditEvent` rows anywhere but here.** All persistence goes through `@proteus/database/audit` (allowlisted to this package only). No raw Prisma, no `@prisma/client` import.
- **Actor comes from context, never from input.** `recordAuditEvent` / `withAuditTransaction` take a `TenantContext`; `recordSystemAuditEvent` / `querySystemAuditEvents` take a `SystemOperationContext`. The input types have no `actorId` / `actorType` / `tenantId` field. `actorLabel` IS accepted — it is a caller-supplied historical DISPLAY snapshot only, never an authority source.
- **Event names** are validated dotted strings (`<namespace>.<domain...>.<action>`, lowercase, ≥ 3 segments). `proteus.*` is reserved for Proteus; a consuming product uses its own namespace and defines its own event names by just passing a valid string. **No `EventDefinition` catalog** — do not add one.
- **Metadata sanitizer throws, never redacts.** ≤ 4 KB serialized, ≤ 2 nested object levels, ≤ 1 KB string values, plain objects with scalar leaves only, no arrays / Dates / Buffers / class instances. Prohibited keys are matched by **word tokens** (`passenger_count` is fine; `apiKey`, `session_token`, `password`, `authorization`, `totpSecret`, `backupCodes`, … are not). The only nesting is `changes: { field: { from: scalar, to: scalar } }`. Never widen this to store whole entities, request bodies, blobs, or PII.
- **Transactions.** `withAuditTransaction(tenantContext, cb)` — business mutation + audit insert in ONE database transaction; both commit or both roll back; an audit-insert failure rolls the business mutation back. Its `tx` is `unknown` at this boundary — a `packages/database`-level or product data-layer caller casts it. Use this whenever a missing audit line is unacceptable.
- **Durability is explicit.** `recordAuditEvent` requires `durability: "required" | "best_effort"`. `required` throws on a persistence failure and is NEVER silently downgraded. `best_effort` catches a **persistence** failure, emits an operational `audit.persist.failed` line (event name + error class only — **no metadata**), and returns `{ id: null }`. A metadata sanitizer violation is an INPUT fault — it throws for both durabilities.
- **Append-only by API contract.** This package exposes append + read only — no `update` / `delete`. It is **NOT tamper-proof / not DB-immutable in v1** — never claim it is. DB-level hardening (`REVOKE` / trigger / least-privilege role) is future work under the planned RLS ADR.
- **Reads are not self-gated.** `queryAuditEvents` derives `tenantId` from the `TenantContext` (never a parameter) but does NOT call `requirePermission`. Application code MUST call `requirePermission("proteus.audit.read")` first. This package has **no runtime dependency on `@proteus/access`**. `proteus.audit.export` does not exist in v1 — do not define it until export is built.
- **Dependency direction (ADR-013 §21):** `audit → { database (runtime, via `@proteus/database/audit` + `/system`), auth (type-only), tenancy (type-only), server-only }`. `database`, `auth`, `tenancy`, and `access` **never** import `audit`. Never import `apps/*`.
- **Not this package:** a Domain Events / Outbox foundation (separate future ADR), IP / User-Agent capture, audit export / PDF, retention / anonymization policy.
