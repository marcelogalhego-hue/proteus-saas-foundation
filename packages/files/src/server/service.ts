import type { Readable } from "node:stream";

import {
  createStoredFileRepository,
  newId,
  type StoredFileRepository,
  type StoredFileRow,
  type TenantScope,
} from "@proteus/database/files";

import {
  FileDeleteFailedError,
  FileNotFoundError,
  FileNotReadyError,
  FileObjectMissingError,
  FilePolicyViolationError,
  FileUploadFailedError,
  FilesError,
} from "../errors.js";
import { sanitizeFilename } from "../filename.js";
import { buildStorageKey } from "../keys.js";
import { detectMediaType, MEDIA_TYPE_SNIFF_BYTES } from "../media-type.js";
import { clampUploadPolicy, type UploadPolicy } from "../policy.js";
import { StorageObjectNotFoundError, type StorageProvider } from "../provider.js";
import { getConfiguredMaxBytes, getStorageProvider } from "./provider-registry.js";
import type {
  ReadableFile,
  ReconcileResult,
  StoredFileListFilter,
  StoredFileListPage,
  StoredFileListResult,
  StoredFileOrigin,
  StoredFileView,
} from "../types.js";
import { SIZE_EXCEEDED_MARKER, StreamInspector } from "./stream-inspector.js";

/**
 * The Files service (ADR-014). One construction; a `provider` and a `maxBytes`
 * ceiling are injected (defaulting to the config-driven values), which keeps
 * every operation testable with an in-memory provider.
 *
 * Every method takes a `TenantScope` (your `TenantContext` IS a `TenantScope`;
 * a maintenance script may pass `mintTenantScope({ tenantId })`). `tenantId` is
 * never a caller parameter; a forged scope is rejected by the repository.
 */
export interface FilesServiceDeps {
  provider?: StorageProvider;
  /** Overrides `getStorageEnv().maxBytes`. */
  maxBytesCeiling?: number;
}

export interface BeginUploadInput {
  originalName: string;
  displayName?: string | null;
  origin?: StoredFileOrigin;
  createdByUserId?: string | null;
}

export interface FinishUploadInput {
  fileId: string;
  body: Readable;
  policy: UploadPolicy;
}

export interface PutGeneratedInput {
  body: Readable;
  /** Trusted server-declared media type (a server-generated artifact). */
  mediaType: string;
  originalName: string;
  displayName?: string | null;
  createdByUserId?: string | null;
  /** Optional per-call limit; still clamped to the Proteus ceiling. */
  maxBytes?: number;
}

export interface FilesService {
  beginUpload(scope: TenantScope, input: BeginUploadInput): Promise<{ fileId: string }>;
  finishUpload(scope: TenantScope, input: FinishUploadInput): Promise<StoredFileView>;
  putGenerated(scope: TenantScope, input: PutGeneratedInput): Promise<StoredFileView>;
  getFile(scope: TenantScope, id: string): Promise<StoredFileView | null>;
  getReadableFile(scope: TenantScope, id: string): Promise<ReadableFile>;
  listFiles(
    scope: TenantScope,
    filter: StoredFileListFilter,
    page: StoredFileListPage,
  ): Promise<StoredFileListResult>;
  deleteFile(scope: TenantScope, id: string): Promise<void>;
  reconcile(scope: TenantScope, opts: { pendingOlderThanMs: number }): Promise<ReconcileResult>;
}

function toView(row: StoredFileRow): StoredFileView {
  return {
    id: row.id,
    tenantId: row.tenantId,
    originalName: row.originalName,
    displayName: row.displayName,
    mediaType: row.mediaType,
    sizeBytes: row.sizeBytes,
    checksumSha256: row.checksumSha256,
    status: row.status,
    origin: row.origin,
    createdByUserId: row.createdByUserId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function createFilesService(deps: FilesServiceDeps = {}): FilesService {
  const providerFor = (): Promise<StorageProvider> =>
    deps.provider ? Promise.resolve(deps.provider) : getStorageProvider();
  const ceilingFor = (): Promise<number> =>
    deps.maxBytesCeiling != null ? Promise.resolve(deps.maxBytesCeiling) : getConfiguredMaxBytes();

  async function compensate(
    repo: StoredFileRepository,
    provider: StorageProvider,
    row: StoredFileRow,
  ): Promise<void> {
    await provider.delete(row.storageKey).catch(() => {});
    await repo.deleteById(row.id).catch(() => {});
  }

  type StreamOk = {
    ok: true;
    sizeBytes: bigint;
    checksumSha256: string;
    headBuffer: Buffer;
  };
  type StreamFail = { ok: false; sizeExceeded: boolean };

  /** Stream `body` through the inspector into the provider (one pass, no buffering). */
  async function streamToProvider(
    provider: StorageProvider,
    key: string,
    body: Readable,
    maxBytes: number,
  ): Promise<StreamOk | StreamFail> {
    const inspector = new StreamInspector(maxBytes, MEDIA_TYPE_SNIFF_BYTES);
    body.once("error", (e) => inspector.destroy(e));
    try {
      await provider.put(key, body.pipe(inspector), { contentType: "application/octet-stream" });
    } catch (err) {
      body.destroy();
      return {
        ok: false,
        sizeExceeded:
          inspector.sizeExceeded || (err instanceof Error && err.message === SIZE_EXCEEDED_MARKER),
      };
    }
    return {
      ok: true,
      sizeBytes: inspector.bytes,
      checksumSha256: inspector.digestHex(),
      headBuffer: inspector.headBuffer(),
    };
  }

  return {
    async beginUpload(scope, input) {
      const repo = createStoredFileRepository(scope);
      const fileId = newId();
      const provider = await providerFor();
      const storageKey = buildStorageKey({ tenantId: scope.tenantId, fileId });
      await repo.insertPending({
        id: fileId,
        storageProvider: provider.kind,
        storageKey,
        originalName: sanitizeFilename(input.originalName),
        displayName: input.displayName != null ? sanitizeFilename(input.displayName) : null,
        origin: input.origin ?? "UPLOAD",
        createdByUserId: input.createdByUserId ?? null,
      });
      return { fileId };
    },

    async finishUpload(scope, input) {
      const repo = createStoredFileRepository(scope);
      const provider = await providerFor();
      const effective = clampUploadPolicy(input.policy, await ceilingFor());

      const row = await repo.getById(input.fileId);
      if (!row) throw new FileNotFoundError(input.fileId);
      if (row.status !== "PENDING") {
        throw new FilesError(`File ${input.fileId} is not awaiting content (status ${row.status}).`);
      }

      const result = await streamToProvider(provider, row.storageKey, input.body, effective.maxBytes);

      if (!result.ok) {
        await compensate(repo, provider, row);
        if (result.sizeExceeded) {
          throw new FilePolicyViolationError(
            "SIZE_EXCEEDED",
            `File exceeds the ${effective.maxBytes}-byte limit.`,
          );
        }
        throw new FileUploadFailedError(row.id);
      }

      const detected = detectMediaType(result.headBuffer);

      if (result.sizeBytes === 0n && !effective.allowZeroByte) {
        await compensate(repo, provider, row);
        throw new FilePolicyViolationError("EMPTY_FILE", "Zero-byte files are not allowed.");
      }
      if (
        result.sizeBytes > 0n &&
        (detected === null || !effective.allowedMediaTypes.has(detected.toLowerCase()))
      ) {
        await compensate(repo, provider, row);
        throw new FilePolicyViolationError(
          "MEDIA_TYPE_NOT_ALLOWED",
          `Detected media type ${detected ?? "unknown"} is not permitted by the upload policy.`,
        );
      }

      const finalMediaType = detected ?? "application/octet-stream";
      const marked = await repo.markReady(row.id, {
        sizeBytes: result.sizeBytes,
        checksumSha256: result.checksumSha256,
        mediaType: finalMediaType,
      });
      if (marked === 0) {
        // READY-transition failed (row concurrently gone / not PENDING): the
        // object may exist without a READY row. Best-effort remove both.
        await compensate(repo, provider, row);
        throw new FileUploadFailedError(row.id);
      }

      const ready = await repo.getById(row.id);
      if (!ready) throw new FileUploadFailedError(row.id);
      return toView(ready);
    },

    async putGenerated(scope, input) {
      const repo = createStoredFileRepository(scope);
      const provider = await providerFor();
      const ceiling = await ceilingFor();
      const maxBytes = input.maxBytes ? Math.min(input.maxBytes, ceiling) : ceiling;
      if (typeof input.mediaType !== "string" || !/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(input.mediaType)) {
        throw new FilesError("putGenerated: mediaType must be a MIME string.");
      }

      const fileId = newId();
      const storageKey = buildStorageKey({ tenantId: scope.tenantId, fileId });
      const row = await repo.insertPending({
        id: fileId,
        storageProvider: provider.kind,
        storageKey,
        originalName: sanitizeFilename(input.originalName),
        displayName: input.displayName != null ? sanitizeFilename(input.displayName) : null,
        origin: "GENERATED",
        createdByUserId: input.createdByUserId ?? null,
      });

      const result = await streamToProvider(provider, storageKey, input.body, maxBytes);
      if (!result.ok) {
        await compensate(repo, provider, row);
        if (result.sizeExceeded) {
          throw new FilePolicyViolationError("SIZE_EXCEEDED", `Generated file exceeds ${maxBytes} bytes.`);
        }
        throw new FileUploadFailedError(row.id);
      }
      if (result.sizeBytes === 0n) {
        await compensate(repo, provider, row);
        throw new FilePolicyViolationError("EMPTY_FILE", "A generated file must not be empty.");
      }

      const marked = await repo.markReady(row.id, {
        sizeBytes: result.sizeBytes,
        checksumSha256: result.checksumSha256,
        mediaType: input.mediaType,
      });
      if (marked === 0) {
        await compensate(repo, provider, row);
        throw new FileUploadFailedError(row.id);
      }
      const ready = await repo.getById(row.id);
      if (!ready) throw new FileUploadFailedError(row.id);
      return toView(ready);
    },

    async getFile(scope, id) {
      const row = await createStoredFileRepository(scope).getById(id);
      return row ? toView(row) : null;
    },

    async getReadableFile(scope, id) {
      const repo = createStoredFileRepository(scope);
      const provider = await providerFor();
      const row = await repo.getById(id);
      if (!row) throw new FileNotFoundError(id);
      if (row.status !== "READY") throw new FileNotReadyError(id);

      let stream: Readable;
      try {
        stream = await provider.getStream(row.storageKey);
      } catch (err) {
        if (err instanceof StorageObjectNotFoundError) throw new FileObjectMissingError(id);
        throw err;
      }
      return {
        stream,
        mediaType: row.mediaType,
        sizeBytes: row.sizeBytes,
        downloadName: sanitizeFilename(row.displayName ?? row.originalName),
      };
    },

    async listFiles(scope, filter, page) {
      const res = await createStoredFileRepository(scope).list(filter, page);
      return { files: res.rows.map(toView), nextCursor: res.nextCursor };
    },

    async deleteFile(scope, id) {
      const repo = createStoredFileRepository(scope);
      const provider = await providerFor();
      const row = await repo.getById(id);
      if (!row) throw new FileNotFoundError(id);
      try {
        await provider.delete(row.storageKey);
      } catch (err) {
        throw new FileDeleteFailedError(id, err);
      }
      await repo.deleteById(id);
    },

    async reconcile(scope, opts) {
      const repo = createStoredFileRepository(scope);
      const provider = await providerFor();
      const cutoff = new Date(Date.now() - Math.max(0, opts.pendingOlderThanMs));

      let pendingRowsDeleted = 0;
      let pendingObjectsDeleted = 0;
      const stale = await repo.listStalePending(cutoff);
      for (const row of stale) {
        const existed = (await provider.head(row.storageKey).catch(() => null)) !== null;
        await provider.delete(row.storageKey).catch(() => {});
        if (existed) pendingObjectsDeleted += 1;
        if ((await repo.deleteById(row.id).catch(() => 0)) > 0) pendingRowsDeleted += 1;
      }

      let readyRowsDeleted = 0;
      const ready = await repo.listReady();
      for (const row of ready) {
        const h = await provider.head(row.storageKey).catch(() => null);
        if (h === null) {
          if ((await repo.deleteById(row.id).catch(() => 0)) > 0) readyRowsDeleted += 1;
        }
      }

      return {
        pendingRowsChecked: stale.length,
        pendingRowsDeleted,
        pendingObjectsDeleted,
        readyRowsChecked: ready.length,
        readyRowsDeleted,
      };
    },
  };
}
