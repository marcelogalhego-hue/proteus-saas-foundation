/**
 * Proteus Files — SAFE entrypoint (`@proteus/files`). ADR-014.
 *
 * A generic, tenant-safe file capability: a `StoredFile` metadata record (the
 * bytes live in a pluggable `StorageProvider`, NEVER in PostgreSQL), a
 * server-generated storage key, a server-side upload policy, content sniffing,
 * a streamed SHA-256, streamed private download, a PENDING -> READY lifecycle
 * with compensation, and a callable reconciliation. Proteus knows files — a
 * consuming product owns what they mean (no generic polymorphic Attachment).
 *
 * This barrel is pure data contracts, constants, pure helpers, and error
 * classes only — no `server-only`, no database, no filesystem, no provider SDK.
 * The upload / download / delete / reconcile functions are `@proteus/files/server`.
 *
 * Files v1 is NOT: a document-management system / Dropbox / a media library / a
 * CDN / backup infrastructure / antivirus / OCR / image processing / a
 * billing-quota engine / public asset hosting / generic attachments. It ships a
 * LOCAL filesystem provider only — S3 / R2 / MinIO, signed / presigned URLs,
 * resumable uploads, and deduplication are NOT implemented.
 */

export {
  FilesError,
  FileNotFoundError,
  FileNotReadyError,
  FileObjectMissingError,
  FilePolicyViolationError,
  FileUploadFailedError,
  FileDeleteFailedError,
  StorageUnavailableError,
  InvalidUploadPolicyError,
  type FilePolicyViolationReason,
} from "./errors.js";

export { sanitizeFilename, contentDispositionValue } from "./filename.js";

export { detectMediaType, MEDIA_TYPE_SNIFF_BYTES } from "./media-type.js";

export { buildStorageKey, isSafeStorageKey } from "./keys.js";

export {
  clampUploadPolicy,
  type UploadPolicy,
  type EffectiveUploadPolicy,
} from "./policy.js";

export {
  type StorageProvider,
  type StoragePutOptions,
  type StorageHeadResult,
  StorageError,
  StorageObjectNotFoundError,
  StoragePutError,
  StorageDeleteError,
  StorageUnreachableError,
} from "./provider.js";

export type {
  StoredFileStatus,
  StoredFileOrigin,
  StoredFileView,
  StoredFileListFilter,
  StoredFileListPage,
  StoredFileListResult,
  ReadableFile,
  ReconcileResult,
} from "./types.js";
