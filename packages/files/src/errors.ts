/**
 * Typed Files errors (ADR-014 §28). These are safe to surface to a caller /
 * map to HTTP; they never carry a `storageKey`, a filesystem path, a provider
 * secret, or a raw provider error message.
 */

export type FilePolicyViolationReason =
  | "SIZE_EXCEEDED"
  | "MEDIA_TYPE_NOT_ALLOWED"
  | "EMPTY_FILE"
  | "CHECKSUM_MISMATCH";

export class FilesError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "FilesError";
  }
}

/** No `StoredFile` row for this `(tenant, id)` — also covers cross-tenant. */
export class FileNotFoundError extends FilesError {
  constructor(readonly fileId: string) {
    super(`No file ${fileId} in this tenant.`);
    this.name = "FileNotFoundError";
  }
}

/** The row exists but `status !== READY` — PENDING files are never served. */
export class FileNotReadyError extends FilesError {
  constructor(readonly fileId: string) {
    super(`File ${fileId} is not READY.`);
    this.name = "FileNotReadyError";
  }
}

/** The row says READY but the physical object is gone (dangling row). */
export class FileObjectMissingError extends FilesError {
  constructor(readonly fileId: string) {
    super(`The stored object for file ${fileId} is missing.`);
    this.name = "FileObjectMissingError";
  }
}

/** Upload rejected by size / media-type / zero-byte / checksum policy. */
export class FilePolicyViolationError extends FilesError {
  constructor(
    readonly reason: FilePolicyViolationReason,
    message: string,
  ) {
    super(message);
    this.name = "FilePolicyViolationError";
  }
}

/** The provider write failed; the PENDING row + partial object are compensated. */
export class FileUploadFailedError extends FilesError {
  constructor(
    readonly fileId: string,
    readonly cause?: unknown,
  ) {
    super(`Upload of file ${fileId} failed.`);
    this.name = "FileUploadFailedError";
  }
}

/** The provider delete failed; the DB row is kept so the caller can retry. */
export class FileDeleteFailedError extends FilesError {
  constructor(
    readonly fileId: string,
    readonly cause?: unknown,
  ) {
    super(`Delete of file ${fileId} failed.`);
    this.name = "FileDeleteFailedError";
  }
}

/** The storage provider is unreachable / misconfigured. */
export class StorageUnavailableError extends FilesError {
  constructor(readonly cause?: unknown) {
    super("The storage provider is unavailable.");
    this.name = "StorageUnavailableError";
  }
}

/** An invalid `UploadPolicy` was supplied by application code (a programming fault). */
export class InvalidUploadPolicyError extends FilesError {
  constructor(message: string) {
    super(message);
    this.name = "InvalidUploadPolicyError";
  }
}
