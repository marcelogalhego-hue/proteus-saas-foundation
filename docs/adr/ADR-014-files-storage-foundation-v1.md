# ADR-014 — Files / Storage Foundation v1

Status: ACCEPTED
Date: 2026-09-08

## Context

Proteus has Auth, Tenancy, Access, and Audit. Consuming products now need a
generic way to store and retrieve binary files **without** their domain code
depending on filesystem paths, S3 / R2 / MinIO APIs, VPS-specific directories,
or public URLs. A pilot product will be the first validation scenario (mission
evidence, photos, documents, generated Mission Record PDFs) — but Proteus must
contain **zero** pilot-product models, folders, categories, or business rules.

The database record and the binary object are **distinct concerns**: the row is
metadata plus a server-generated key; the bytes live in a storage backend and
never in PostgreSQL.

`ARCHITECTURE.md` §5 previously listed a deferred `packages/storage` ("object
storage abstraction"). That concept is **superseded by the now-real
`packages/files` capability** (see §1): Proteus exposes a generic FILE
capability; physical storage is an implementation detail behind
`StorageProvider`.

## Decision

### 1. Capability name — `packages/files`

`@proteus/files` (safe barrel) + `@proteus/files/server` (server barrel). The
consuming product thinks in terms of stored files, not storage infrastructure.
`ARCHITECTURE.md` §5's deferred `packages/storage` entry is removed / marked
superseded.

### 2. `StoredFile` vs domain attachment

Proteus owns a generic **`StoredFile`** record. A consuming product owns the
relationship from **its own** entity to `StoredFile.id` (e.g. a future
a pilot product's `MissionEvidence.storedFileId`). There is **NO** generic polymorphic
`Attachment { resourceType, resourceId }`, **NO** generic product-reference
tracking. Proteus knows files; the product knows what they mean.

### 3. `StorageProvider` contract

A narrow, S3-compatible-shaped interface (pure, in `@proteus/files`):

```
interface StorageProvider {
  readonly kind: string;
  put(key, body: Readable, { contentType, contentLength? }): Promise<void>;
  getStream(key): Promise<Readable>;
  head(key): Promise<{ sizeBytes; contentType? } | null>;
  delete(key): Promise<void>;                       // idempotent
  createSignedDownloadUrl?(key, { expiresInSeconds, ... }): Promise<string>; // OPTIONAL, not used in v1
}
```

STREAMS, never whole-file buffers. **No** bucket/object enumeration (`list`).
No vendor SDK type and no provider credential appears in the contract. Typed
storage errors (`StorageObjectNotFoundError`, `StoragePutError`,
`StorageDeleteError`, `StorageUnreachableError`). No multipart / resumable /
lifecycle / replication / CDN.

### 4. v1 provider

ONE real provider: **local filesystem** (`createLocalStorageProvider`).
`s3` / `r2` / `minio` are **PLANNED, not implemented** — `PROTEUS_STORAGE_PROVIDER=s3`
fails loudly, no SDK dependency is added, no signed/presigned URL is
implemented. The contract stays suitable for a future S3-compatible provider so
migrating a `StoredFile` to another backend later needs **no change to any
consuming-product entity** (`StoredFile.storageProvider` records the backend
per row). The pilot product in production is **not** expected to permanently depend on
local VPS storage.

### 5. Local storage root — no hardcoded deployment path

There is **no deployment-specific default path in Proteus source**. The `local`
provider requires `PROTEUS_STORAGE_LOCAL_ROOT` — an **absolute** path that the
operator must place **outside `public_html`, outside `apps/web/public`, and
outside any static/publicly-served directory**, writable by the app user
(`@proteus/config`'s `getStorageEnv()` enforces "set and absolute"; "outside a
web root" is an operator responsibility, documented in `.env.example` and
`packages/files/AGENTS.md`). First-use directory creation is allowed only for
the configured root and its controlled `tenants/<t>/<yyyy>/<mm>/` and `.tmp/`
children, with `0o750` directories / `0o640` files.

### 6. Tenant ownership

`StoredFile` is **TENANT-OWNED**: non-null `tenant_id uuid` FK → `tenant`
(`ON DELETE CASCADE` — §16), tenant-leading indexes, `@@unique([tenantId, id])`,
`TenantContext`-bound access only (`@proteus/database/files`'s
`createStoredFileRepository(scope)` — no `tenantId` override on any method;
`assertTenantScope` rejects a forged scope). RLS-ready under ADR-011.
**No GLOBAL/system file model in v1.** Server-generated files are still
tenant-owned.

### 7. File identity & storage key

`StoredFile.id` is **UUIDv7** from the centralized generator (`newId()`).
`storageKey` is **server-generated ONLY** — never derived from a filename,
browser MIME, or caller input, and **never accepted from an API/client
request**. Structure: `tenants/<tenantId>/<yyyy>/<mm>/<fileId>` (both UUIDs, so
no `.` / `/` / traversal sequence as data). Original / display filenames are
sanitised **metadata only**.

### 8. Schema

Two enums + one model (design is §Final schema below). `StoredFileStatus`:
`PENDING | READY`. `StoredFileOrigin`: `UPLOAD | GENERATED`. Fields: `id`,
`tenantId`, `storageProvider`, `storageKey`, `originalName`, `displayName?`,
`mediaType`, `sizeBytes BigInt`, `checksumSha256`, `status`, `origin`,
`createdByUserId?` (Better Auth user id TEXT, **NOT a FK**), `createdAt`,
`updatedAt`. **No `deletedAt`**, no soft-delete, no speculative lifecycle
states. **Binary content is NEVER stored in PostgreSQL.** A PENDING row carries
placeholder metadata (`application/octet-stream` / `0` / `""`); `markReady`
writes the confirmed values.

### 9. Lifecycle & consistency

`PENDING` → provider write → `READY`. Canonical flow: (1) insert PENDING row;
(2) generate the deterministic trusted key; (3) stream bytes to the provider;
(4) compute size + SHA-256 + detected media type in ONE streaming pass; (5)
confirm the provider write; (6) `markReady` with the confirmed metadata.
**PENDING rows are NEVER served.** `READY` means "the write was confirmed."

### 10. Failure / compensation

DB and object storage are not ACID together, so compensation is explicit:

- **provider write fails** → the row is not promoted; best-effort
  `provider.delete` + delete the PENDING row; throw `FileUploadFailedError`
  (or `FilePolicyViolationError("SIZE_EXCEEDED")` when the abort was the
  streamed byte counter).
- **provider write succeeds but the `markReady` transition fails** (row
  concurrently gone / not PENDING) → the caller gets an error; best-effort
  delete of both the object and any row; the deterministic key means
  reconciliation can also clean it.
- **never mark READY before the provider confirms.** A retry uses a NEW
  UUIDv7 / fileId / key.

### 11. Reconciliation

`reconcile(scope, { pendingOlderThanMs })` — a plain callable maintenance
function. **NO background worker, NO cron, NO `@proteus/jobs` dependency.** It:
deletes stale `PENDING` rows older than the threshold and their objects where
present; deletes `READY` rows whose physical object is missing; returns a
summary. **Conservative:** it only touches rows the database knows about; it
**never enumerates provider objects**. Callable manually / in maintenance mode.

### 12. Upload API — two-step

`beginUpload(scope, { originalName, displayName?, origin?, createdByUserId? })`
→ inserts PENDING, returns `{ fileId }`. Then `finishUpload(scope, { fileId,
body: Readable, policy })` → streams / validates / `provider.put` / `markReady`
→ `StoredFileView`. The two-step shape is chosen so a future S3 direct-upload
path reuses the same lifecycle (`beginUpload` returns a presigned URL;
`confirmUpload` flips PENDING→READY). **No presigned upload and no
resumable/chunked upload in v1.**

### 13. Streaming — mandatory

Uploads are never loaded fully into RAM. A single pass-through Transform counts
bytes (aborting the moment the running total exceeds the effective limit),
updates a SHA-256, and captures only the first `MEDIA_TYPE_SNIFF_BYTES` (4 KiB)
for media-type detection. Appropriate for a resource-constrained VPS.

### 14. Upload policy

`UploadPolicy { allowedMediaTypes: string[]; maxBytes: number; allowZeroByte?
= false }` — TRUSTED, server-side, supplied by application code, never from
browser parameters. `clampUploadPolicy` validates it and clamps `maxBytes` to
the Proteus ceiling; an empty `allowedMediaTypes` is invalid. The browser
`Content-Type` and the filename extension are **advisory only** — the
**detected** media type must satisfy `allowedMediaTypes`. Proteus ships **no**
default policy and **no** product media types.

### 15. Content-type detection

Bounded magic-byte sniffing on the head (`detectMediaType`), dependency-free: a
small signature table (JPEG / PNG / GIF / WEBP / PDF / TIFF / ZIP + a plausible-
text heuristic) — enough to exercise the foundation, with the product allowlist
as the final acceptance decision. Proteus does **NOT** deep-parse files and is
**NOT** antivirus / a PDF validator / an image repair tool. A broader detector
library, if ever needed, slots behind this same function.

### 16. Size limits

`PROTEUS_STORAGE_MAX_BYTES` — default **100 MiB**, server-side configurable up
(a deployment that intentionally needs more), always finite and positive. A
product `UploadPolicy` may set a **smaller** limit. The streamed byte counter
is authoritative; `Content-Length` is only an early-reject hint for the app's
route. **No arbitrary permanent 1 GiB universal maximum.**

### 17. Zero-byte files

**Rejected by default** (`FilePolicyViolationError("EMPTY_FILE")`). Allowed only
when the trusted policy sets `allowZeroByte = true`.

### 18. SHA-256 — required, content hash only

`checksumSha256` is **REQUIRED** in v1 — lowercase hex, computed in one
streaming pass, no whole-file buffering, no second read. **It is a CONTENT HASH
ONLY.** Do NOT claim legal-evidence integrity, tamper-proof storage, time
proof, signer identity, chain of custody, or regulatory certification.

**Changed from Phase 1:** the speculative `@@index([tenantId, checksumSha256])`
is **NOT added** — deduplication is not implemented, no v1 query needs a
checksum lookup, and Proteus avoids speculative indexes. The index is added in
the change set that actually implements checksum search / deduplication.

### 19. Filename / path safety

`originalName` / `displayName` are metadata only — never a filesystem path, an
object key, or a raw header. `sanitizeFilename` handles `../`, absolute paths,
Windows/POSIX separators, NUL / control characters, Unicode NFC, very long
names, an empty result (→ `"file"`), and duplicates (irrelevant — the key is a
UUID). `contentDispositionValue` produces an RFC-6266 value that cannot inject
CR/LF or break the quoted `filename` (ASCII fallback + `filename*=UTF-8''`).
**No physical filesystem path is ever exposed** to product code or a client.

### 20. Local-provider security

Root is `resolve(config.root)`; every object path is `resolve(root, key)` and
must stay inside `root` (rejected otherwise); the key is additionally shape-
checked (`isSafeStorageKey` — rejects `..`, absolute segments, backslash,
control chars). Write = stream to a random temp file in `<root>/.tmp` (`wx` /
`0o640`) → `fsync` → `rename()` (atomic on one filesystem); the temp file is
unlinked on any error, so there is never a partial object at the final key.
Read / head **refuse a symlink at the object path** (`lstat`, never followed).
Delete is idempotent (missing object = success) and **never recursive**.
Directories `0o750`, files `0o640`, no user-controlled directory names.

### 21. Download / read

**App-streamed and private.** `getReadableFile(scope, id)` resolves the row
within the `TenantContext` (foreign id → `FileNotFoundError`), requires
`status = READY` (else `FileNotReadyError`), opens the provider stream (a
missing object → `FileObjectMissingError`), and returns `{ stream, mediaType,
sizeBytes, downloadName }`. The application pipes it after
`requirePermission(<product permission>)`. **No public / permanent / signed /
presigned URLs** in v1. `storageKey` never reaches a DTO or a client.

### 22. Authorization boundary

`@proteus/files` does **NOT** import `@proteus/access`. **No `proteus.files.*`
permission is defined** — there is no generic file-manager capability; the
consuming product's own domain permission (e.g.
`pilotapp.mission.evidence.add`) gates a Files call. `@proteus/files`
enforces: a valid `TenantContext`, tenant isolation on every operation,
server-generated key safety, the upload policy, and typed provider failures —
it does not re-authorize the domain action.

### 23. Audit boundary

`@proteus/files` does **NOT** import `@proteus/audit`. `@proteus/files` records
**no** durable audit event. The meaningful durable record is the consuming
product's **domain** event (`pilotapp.mission.evidence.added`), composed by
the application around the Files call. Avoid double-auditing one semantic
action.

### 24. Delete semantics

Hard delete: (1) resolve the row within the `TenantContext`; (2)
`provider.delete(storageKey)`; (3) delete the DB row. On provider-delete
failure the row is **kept** and `FileDeleteFailedError` is thrown so the caller
can retry. If the physical delete succeeds but the row delete fails, the
dangling row surfaces as `FileObjectMissingError` on read and `reconcile`
cleans it. **No soft-delete / tombstone in v1.**

### 25. Domain-reference integrity

Files core does **not** track consuming-product references. The product
orchestrates: delete its own relation row (e.g. `MissionEvidence`) → then
`files.deleteFile`. **No generic polymorphic reference tracking.**

### 26. Deduplication — deferred

**No cross-tenant deduplication, ever.** **No same-tenant deduplication in
v1.** Every upload creates a new physical object. A SHA-256 match never
triggers object reuse. No reference counting. No checksum index (§18).

### 27. Query API

`getFile(scope, id)`, `getReadableFile(scope, id)`, `listFiles(scope, filter,
page)` — `TenantContext` required, `tenantId` never a caller parameter, DTOs
never expose `storageKey` / a path / a credential, cursor pagination, a fixed
minimal filter set (`origin`, `status`, `createdAfter`/`createdBefore`). No
folders / tags / full-text / file-manager features.

### 28. Provider failure / error model

Typed, safe-outward Files errors (`FileNotFoundError`, `FileNotReadyError`,
`FileObjectMissingError`, `FilePolicyViolationError` with a `reason`,
`FileUploadFailedError`, `FileDeleteFailedError`, `StorageUnavailableError`).
Provider secrets / internal errors are never surfaced to a client. **Retry is
the caller's responsibility** — Files does not retry internally and does not
queue (no `@proteus/jobs`).

### 29. Generated files

`putGenerated(scope, { body, mediaType, originalName, displayName?,
createdByUserId?, maxBytes? })` — the SAME `StoredFile` model, provider, key
mechanism, checksum, lifecycle, and tenant isolation, with `origin = GENERATED`
and the caller's trusted `mediaType`. **No separate generated-document
infrastructure.**

### 30. Configuration

`@proteus/config/server`'s `getStorageEnv()` (server-only, cached, fail-loud on
partial): `PROTEUS_STORAGE_PROVIDER` (default `local`), `PROTEUS_STORAGE_LOCAL_ROOT`
(required for `local`, absolute), `PROTEUS_STORAGE_MAX_BYTES` (optional, default
100 MiB). Storage config never reaches a client bundle, is never stored in a
`StoredFile` row, and is never logged / audited. Future S3 config names
(`PROTEUS_STORAGE_S3_ENDPOINT` / `_REGION` / `_BUCKET` / `_ACCESS_KEY_ID` /
`_SECRET_ACCESS_KEY`) are documented but **not read or required in v1**.

### 31. Package boundary

`@proteus/database/files` — new internal subpath, lint-allowlisted to
`@proteus/files` ONLY. Normal app/product code cannot mutate `StoredFile` via a
database API. No generic public repository factory. No raw Prisma in
`@proteus/files`.

### 32. Dependency direction

`files -> { config (runtime, dynamically imported — it is server-only),
database (runtime, via @proteus/database/files), tenancy (type-only),
server-only }`. `database`, `config`, `access`, `audit`, `tenancy` **never**
import `files`. Acyclic (ADR-001). `apps/web -> @proteus/files` only when a
real consumer needs it.

### 33. RLS readiness

`StoredFile` satisfies the ADR-011 RLS-ready shape. **RLS is NOT enabled, no
policies, no `SET LOCAL`, no database role change.** A future RLS ADR protects
`StoredFile` **metadata**; the **physical storage layer requires its own
provider-level isolation** independent of PostgreSQL (the `tenants/<tenantId>/`
key prefix enables a per-tenant S3 policy / local directory permission).

### 34. Organizations

Files uses `Tenant` as the isolation boundary. **No Organization model,
column, relation, or assumption.** Organizations remain OPTIONAL / PLANNED.

### 35. Reference HTTP routes — deferred

**No upload/download reference routes are added to `apps/web` in this
foundation.** There is no real product-domain permission/use-case there yet;
A pilot product will be the real integration consumer. The integration pattern is
documented (below and in `packages/files/AGENTS.md`).

## Final schema

```prisma
enum StoredFileStatus { PENDING READY  @@map("stored_file_status") }
enum StoredFileOrigin { UPLOAD GENERATED  @@map("stored_file_origin") }

model StoredFile {
  id              String           @id @db.Uuid                      // UUIDv7
  tenantId        String           @map("tenant_id") @db.Uuid
  storageProvider String           @map("storage_provider")          // "local" in v1
  storageKey      String           @map("storage_key")               // server-generated only
  originalName    String           @map("original_name")             // sanitised metadata only
  displayName     String?          @map("display_name")
  mediaType       String           @map("media_type")                // server-detected; placeholder until READY
  sizeBytes       BigInt           @map("size_bytes")                // 0 until READY
  checksumSha256  String           @map("checksum_sha256")           // lowercase hex; "" until READY; content hash only
  status          StoredFileStatus @default(PENDING)
  origin          StoredFileOrigin @default(UPLOAD)
  createdByUserId String?          @map("created_by_user_id")        // Better Auth user.id (TEXT); NOT a FK
  createdAt       DateTime         @default(now()) @map("created_at")
  updatedAt       DateTime         @updatedAt @map("updated_at")
  tenant Tenant @relation(fields: [tenantId], references: [id], onDelete: Cascade)
  @@unique([tenantId, id])
  @@unique([storageProvider, storageKey])
  @@index([tenantId, createdAt(sort: Desc)])
  @@index([tenantId, status])
  @@map("stored_file")
}
```

Migration `20260908001403_add_files_foundation` — additive: the two enums, the
`stored_file` table, its indexes, and one FK → `tenant` (`ON DELETE CASCADE`).
**No `ALTER`** on any pre-existing table (`Tenant.storedFiles` is a virtual
back-relation).

## Risks / backlog (must remain discoverable)

**A. Tenant deletion.** The `tenant_id` FK `ON DELETE CASCADE` deletes
`StoredFile` **metadata** when a `Tenant` row is deleted, but the **physical
objects are outside PostgreSQL and are NOT deleted by the FK cascade**. A
future **Tenant Lifecycle / Tenant Deletion** capability MUST orchestrate:
physical file cleanup, audit/retention interaction, deletion sequencing,
failure/retry, and any export/retention requirement. Tenant deletion is **not**
fully implemented or safe merely because the FK cascade exists.

**B. Local storage durability.** A single-host filesystem is appropriate for
reference / self-hosted v1 but is **not the recommended permanent durability
strategy for the pilot product in production**.

**C. S3-compatible provider.** PLANNED, not implemented.

**D. Backup.** Files v1 provides **no** object backup.

**E. Malware scanning.** Not implemented. `PENDING → READY` is the future scan
seam; a future capability may add a `QUARANTINED` state — not added now.

**F. DB / storage consistency.** Compensation + reconciliation reduce but do
**not** make PostgreSQL and object storage ACID.

**G. Reconciliation.** Manual / callable in v1; **no scheduler / job runs it
automatically**.

**H. Hard delete.** Retention / legal-hold / privacy lifecycle decisions
remain future work.

**I. RLS.** Metadata RLS remains PLANNED; physical objects require
provider-side isolation independent of PostgreSQL.

**J. Direct-to-S3 / presigned upload.** Future capability, not implemented.

**K. SHA-256.** Content checksum only — **not** proof of legal / evidentiary
integrity.

## Rationale

A generic `StoredFile` + a product-owned relation keeps Proteus free of any
product's domain while giving every product tenant-isolated storage; a
polymorphic attachment table would have coupled Proteus to arbitrary product
identifiers and pulled it toward a file-manager scope. The allowlisted
`@proteus/database/files` subpath makes "you cannot write an unsanitised,
mis-keyed, or PENDING-forever `StoredFile`" true by construction. Server-
generated keys plus a `resolve`-containment check plus temp-then-rename make
the local provider safe without pretending to be more than a filesystem. A
two-step upload and an S3-shaped provider contract mean the S3 provider,
signed URLs, and presigned upload are additive later with no schema or
domain change.

## Alternatives Considered

- **Generic polymorphic `Attachment`** — rejected: couples Proteus to product
  resource identifiers, needs reference tracking, invites a file-manager scope.
- **Storing bytes in PostgreSQL (`bytea`)** — rejected: table bloat, backup
  cost, no streaming, no provider portability.
- **Storage-first then insert** — rejected: a DB-first PENDING row gives a
  deterministic key derived from the row id and a sweepable marker.
- **A background reconciliation worker / `@proteus/jobs` dependency** —
  rejected for v1: Jobs does not exist; a callable function suffices.
- **Hardcoding a host-specific absolute local root default** —
  rejected: the template must stay reusable; the `local` provider requires an
  explicit absolute root.
- **A checksum index for future dedup** — rejected: no v1 query needs it; add
  it with the feature.
- **Generic `proteus.files.*` permissions** — rejected: no generic
  file-management surface; the product's domain permission gates a Files call.
- **`files -> audit` for an automatic `proteus.file.uploaded` event** —
  rejected: double-audits the product's domain action.
- **Shipping an S3 provider / signed URLs / resumable upload now** — rejected:
  no v1 need; the contract keeps them additive.

## Consequences

### Positive

- One tenant-isolated, provider-agnostic file capability; `AuditEvent`-style
  survival of user/target deletion for `createdByUserId`.
- Application code cannot bypass key generation, policy, hashing, or the
  lifecycle.
- A future S3 provider / signed URLs / presigned upload are additive with no
  schema or domain change.
- Streamed throughout — safe on a resource-constrained VPS.

### Negative / Trade-offs

- A sixth allowlisted `@proteus/database/*` internal subpath.
- DB / storage consistency is compensation + reconciliation, not ACID.
- Tenant deletion is not object-safe until a future Tenant Lifecycle ADR.
- No backup, no malware scan, no dedup, no quotas, no S3, no signed URLs in v1.
- `reconcile` is manual — nothing runs it automatically.

## Invariants

- `StoredFile` is tenant-owned and RLS-ready; binary content is never in
  PostgreSQL.
- `storageKey` is server-generated and never a caller input; a key never
  reaches a client or a DTO.
- `originalName` / `displayName` are sanitised metadata — never a path or a
  raw header.
- No repository method accepts a `tenantId` / storageKey override; a forged
  `TenantScope` is rejected.
- Only a `READY` file is served; `PENDING` is never served; `READY` implies a
  confirmed object.
- Uploads are streamed (never fully buffered); SHA-256 + byte count are one
  pass; only the head is inspected for sniffing.
- `checksumSha256` is a content hash only — no legal / evidentiary claim.
- Zero-byte files are rejected unless the trusted policy allows them.
- Hard delete + best-effort object delete; a provider-delete failure keeps the
  row for retry; a dangling row is `reconcile`-able.
- No deduplication (cross- or same-tenant) and no checksum index in v1.
- `@proteus/files` imports neither `@proteus/access` nor `@proteus/audit`; no
  `proteus.files.*` permission exists; no `files -> audit` edge.
- `@proteus/database/files` is imported only by `@proteus/files`; the graph is
  acyclic.
- The local provider never lets a resolved path escape its root, never follows
  a symlink for read/head, writes atomically, and deletes non-recursively.
- No hardcoded deployment path in Proteus source.
- RLS is PLANNED, not enabled. Organizations are not involved. S3 is not
  implemented.

## Agent Guidance

- Store / fetch / delete files only through `@proteus/files/server`'s
  `createFilesService()` — never write `StoredFile` rows directly, never import
  `@proteus/database/files` outside `packages/files`.
- Never derive a storage key from a filename / MIME / caller input; never
  accept a key from a request. Pass a `TenantScope` (your `TenantContext`).
- Supply a server-side `UploadPolicy` from trusted code; never trust the
  browser `Content-Type` or the extension.
- Compose `requirePermission(<product permission>)` and any durable domain
  audit event around a Files call — do not add `proteus.files.*` permissions or
  a `files -> audit` dependency.
- Do not add S3 / signed URLs / presigned upload / resumable upload / a
  checksum index / deduplication / thumbnails / a background reconciliation
  worker as part of Files v1 — each is a separate future decision.
- Do not claim malware scanning / CDN / backup / legal-evidence integrity /
  permanent retention / encryption-at-rest beyond the backend / image
  processing / S3 support.

## Validation

- Focused `node:test`: tenant A cannot read / markReady / delete tenant B's
  `StoredFile`; forged `TenantScope` rejected; no `tenantId` override; the
  `(storageProvider, storageKey)` unique; local-provider streamed round-trip,
  `head`, idempotent `delete`, traversal refusal, symlink refusal, atomic write
  (no partial file on error); PENDING→READY happy path with correct SHA-256 /
  byte count / detected type; zero-byte reject + `allowZeroByte`; policy limit
  and Proteus ceiling; MIME allowlist; a spoofed `Content-Type` does not
  override the detected type; provider-put failure compensation; READY-
  transition failure leaves a reconcilable / compensated state; only READY is
  served; missing physical object → `FileObjectMissingError`; malicious
  `originalName` → safe `downloadName` / `Content-Disposition`; foreign-tenant
  file unavailable; `putGenerated` uses the same lifecycle/provider;
  `reconcile` removes stale PENDING (rows + objects) and dangling READY rows and
  leaves healthy files untouched; interleaved A/B concurrency no scope leak;
  the GLOBAL-vs-tenant-owned schema invariant (`StoredFile` tenant-owned).
- One additive migration, applied with `prisma migrate deploy`; `prisma migrate
  status` up to date; **no `ALTER` on any existing table**.
- Scoped `tsc --noEmit` + `eslint` for `@proteus/database`, `@proteus/config`,
  `@proteus/files` clean; `@proteus/tenancy` / `@proteus/access` /
  `@proteus/audit` unchanged (19/19, 21/21, 16/16).
- A full repo-wide build / lint / test is **recommended and deferred**
  (resource-constrained host).

## References

- [ADR-001](ADR-001-monorepo-topology.md) — Monorepo Topology.
- [ADR-006](ADR-006-prisma-data-access.md) — Prisma Data-Access Strategy.
- [ADR-007](ADR-007-migration-id-strategy.md) — Migration and ID Strategy.
- [ADR-011](ADR-011-tenancy-foundation-v1.md) — Tenancy Foundation v1.
- [ADR-012](ADR-012-access-rbac-foundation-v1.md) — Access / RBAC Foundation v1.
- [ADR-013](ADR-013-audit-event-log-foundation-v1.md) — Audit / Event Log
  Foundation v1.
- Future ADR (not written): *S3-Compatible Storage Provider*.
- Future ADR (not written): *Tenant Lifecycle / Tenant Deletion*.
- Future ADR (not written): *PostgreSQL RLS and Tenant Transaction Context*.
- `packages/files/AGENTS.md`, `packages/database/AGENTS.md`,
  `docs/PRODUCT_CAPABILITIES.md`.
