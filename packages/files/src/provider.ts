import type { Readable } from "node:stream";

/**
 * The narrow storage-backend contract (ADR-014 §3). Shaped so a future
 * S3-compatible provider (AWS S3 / Cloudflare R2 / MinIO) is a drop-in with no
 * change to `StoredFile` or any consuming-product entity. v1 ships ONE
 * implementation: the local filesystem provider.
 *
 * - STREAMS, never whole-file buffers.
 * - NO bucket/object enumeration (`list`) — Files enumerates `StoredFile` rows.
 * - No vendor SDK type appears here; no provider credentials appear here.
 * - Errors are the typed `StorageError` subclasses below.
 */
export interface StoragePutOptions {
  readonly contentType: string;
  /** Advisory; the caller's streamed byte counter is authoritative. */
  readonly contentLength?: number;
}

export interface StorageHeadResult {
  readonly sizeBytes: number;
  readonly contentType?: string;
}

export interface StorageProvider {
  /** Stable identifier recorded on `StoredFile.storageProvider` and logged. */
  readonly kind: string;

  /** Write the object. Overwrites are not expected (keys are unique per file). */
  put(key: string, body: Readable, options: StoragePutOptions): Promise<void>;

  /** Open a readable stream for the object. Throws `StorageObjectNotFoundError`. */
  getStream(key: string): Promise<Readable>;

  /** Object metadata, or `null` if the object does not exist. */
  head(key: string): Promise<StorageHeadResult | null>;

  /** Remove the object. Idempotent: a missing object is a success. */
  delete(key: string): Promise<void>;

  /**
   * OPTIONAL — capability-probed with `typeof provider.createSignedDownloadUrl`.
   * The local provider does NOT implement this; an S3 provider will. Not used
   * anywhere in Files v1.
   */
  createSignedDownloadUrl?(
    key: string,
    options: { expiresInSeconds: number; downloadFilename?: string; contentType?: string },
  ): Promise<string>;
}

export class StorageError extends Error {
  constructor(message: string, readonly cause?: unknown) {
    super(message);
    this.name = "StorageError";
  }
}

export class StorageObjectNotFoundError extends StorageError {
  constructor(cause?: unknown) {
    super("Storage object not found.", cause);
    this.name = "StorageObjectNotFoundError";
  }
}

export class StoragePutError extends StorageError {
  constructor(cause?: unknown) {
    super("Storage write failed.", cause);
    this.name = "StoragePutError";
  }
}

export class StorageDeleteError extends StorageError {
  constructor(cause?: unknown) {
    super("Storage delete failed.", cause);
    this.name = "StorageDeleteError";
  }
}

export class StorageUnreachableError extends StorageError {
  constructor(cause?: unknown) {
    super("Storage provider unreachable / misconfigured.", cause);
    this.name = "StorageUnreachableError";
  }
}
