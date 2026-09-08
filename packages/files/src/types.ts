/**
 * Public Files DTOs (ADR-014 §32). A `StoredFileView` NEVER exposes
 * `storageKey`, `storageProvider`, a filesystem path, or a provider credential.
 */

export type StoredFileStatus = "PENDING" | "READY";
export type StoredFileOrigin = "UPLOAD" | "GENERATED";

export interface StoredFileView {
  readonly id: string;
  readonly tenantId: string;
  readonly originalName: string;
  readonly displayName: string | null;
  readonly mediaType: string;
  readonly sizeBytes: bigint;
  readonly checksumSha256: string;
  readonly status: StoredFileStatus;
  readonly origin: StoredFileOrigin;
  readonly createdByUserId: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface StoredFileListFilter {
  readonly origin?: StoredFileOrigin;
  readonly status?: StoredFileStatus;
  readonly createdAfter?: Date;
  readonly createdBefore?: Date;
}

export interface StoredFileListPage {
  readonly cursor?: string;
  readonly limit?: number;
}

export interface StoredFileListResult {
  readonly files: StoredFileView[];
  readonly nextCursor: string | null;
}

export interface ReadableFile {
  /** Node.js Readable stream of the object bytes. The route pipes this. */
  readonly stream: import("node:stream").Readable;
  readonly mediaType: string;
  readonly sizeBytes: bigint;
  /** Sanitised name for `Content-Disposition` (never a path). */
  readonly downloadName: string;
}

export interface ReconcileResult {
  readonly pendingRowsChecked: number;
  readonly pendingRowsDeleted: number;
  readonly pendingObjectsDeleted: number;
  readonly readyRowsChecked: number;
  readonly readyRowsDeleted: number;
}
