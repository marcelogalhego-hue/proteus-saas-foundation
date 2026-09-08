import { getScopedPrismaClient } from "./client.js";
import { assertTenantScope, runWithTenantScope, type TenantScope } from "./tenant-scope.js";

/**
 * `StoredFile` persistence (ADR-014). The runtime side of
 * `@proteus/database/files`, re-exported through `files-store.ts` and
 * lint-allowlisted to `@proteus/files` ONLY — normal product / app code must
 * not mutate `StoredFile` rows directly and bypass `@proteus/files`'s policy,
 * key generation, streaming, and lifecycle rules.
 *
 * Binary content NEVER lives here — only metadata and a server-generated
 * `storageKey`. PRIMARY isolation: `assertTenantScope` rejects a forged scope;
 * the captured `scope.tenantId` is forced onto every row via the scoped client
 * + `runWithTenantScope`; NO method accepts a `tenantId` override.
 *
 * A PENDING row carries placeholder metadata (`application/octet-stream` / 0 /
 * `""`); `markReady` writes the confirmed values. There is no update/delete of
 * a READY row's content fields.
 */

export type StoredFileStatusValue = "PENDING" | "READY";
export type StoredFileOriginValue = "UPLOAD" | "GENERATED";

/** Full row — includes internal fields (`storageKey` / `storageProvider`). */
export interface StoredFileRow {
  readonly id: string;
  readonly tenantId: string;
  readonly storageProvider: string;
  readonly storageKey: string;
  readonly originalName: string;
  readonly displayName: string | null;
  readonly mediaType: string;
  readonly sizeBytes: bigint;
  readonly checksumSha256: string;
  readonly status: StoredFileStatusValue;
  readonly origin: StoredFileOriginValue;
  readonly createdByUserId: string | null;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface InsertPendingInput {
  readonly id: string;
  readonly storageProvider: string;
  readonly storageKey: string;
  readonly originalName: string;
  readonly displayName?: string | null;
  readonly origin: StoredFileOriginValue;
  readonly createdByUserId?: string | null;
}

export interface MarkReadyInput {
  readonly sizeBytes: bigint;
  readonly checksumSha256: string;
  readonly mediaType: string;
}

export interface StoredFileListFilter {
  readonly origin?: StoredFileOriginValue;
  readonly status?: StoredFileStatusValue;
  readonly createdAfter?: Date;
  readonly createdBefore?: Date;
}

export interface StoredFileListPage {
  readonly cursor?: string;
  readonly limit?: number;
}

export interface StoredFileListResult {
  readonly rows: StoredFileRow[];
  readonly nextCursor: string | null;
}

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

const ROW_SELECT = {
  id: true,
  tenantId: true,
  storageProvider: true,
  storageKey: true,
  originalName: true,
  displayName: true,
  mediaType: true,
  sizeBytes: true,
  checksumSha256: true,
  status: true,
  origin: true,
  createdByUserId: true,
  createdAt: true,
  updatedAt: true,
} as const;

function toRow(r: Record<string, unknown>): StoredFileRow {
  return {
    id: r.id as string,
    tenantId: r.tenantId as string,
    storageProvider: r.storageProvider as string,
    storageKey: r.storageKey as string,
    originalName: r.originalName as string,
    displayName: (r.displayName as string | null) ?? null,
    mediaType: r.mediaType as string,
    sizeBytes: r.sizeBytes as bigint,
    checksumSha256: r.checksumSha256 as string,
    status: r.status as StoredFileStatusValue,
    origin: r.origin as StoredFileOriginValue,
    createdByUserId: (r.createdByUserId as string | null) ?? null,
    createdAt: r.createdAt as Date,
    updatedAt: r.updatedAt as Date,
  };
}

export function encodeStoredFileCursor(row: StoredFileRow): string {
  return Buffer.from(`${row.createdAt.toISOString()}|${row.id}`, "utf8").toString("base64url");
}

function decodeStoredFileCursor(cursor: string): { createdAt: Date; id: string } {
  const raw = Buffer.from(cursor, "base64url").toString("utf8");
  const sep = raw.lastIndexOf("|");
  if (sep <= 0) throw new Error("Invalid stored-file cursor.");
  const createdAt = new Date(raw.slice(0, sep));
  const id = raw.slice(sep + 1);
  if (Number.isNaN(createdAt.getTime()) || id.length === 0) throw new Error("Invalid stored-file cursor.");
  return { createdAt, id };
}

export interface StoredFileRepository {
  /** Insert a PENDING row (placeholder metadata). */
  insertPending(input: InsertPendingInput): Promise<StoredFileRow>;
  /** PENDING -> READY with confirmed metadata. Returns rows affected (0 or 1). */
  markReady(id: string, input: MarkReadyInput): Promise<number>;
  getById(id: string): Promise<StoredFileRow | null>;
  list(filter: StoredFileListFilter, page: StoredFileListPage): Promise<StoredFileListResult>;
  /** Hard delete. Returns rows affected (0 or 1). */
  deleteById(id: string): Promise<number>;
  /** PENDING rows older than `olderThan` — reconciliation input. */
  listStalePending(olderThan: Date, limit?: number): Promise<StoredFileRow[]>;
  /** A bounded page of READY rows — reconciliation "missing object" sweep. */
  listReady(limit?: number): Promise<StoredFileRow[]>;
}

export function createStoredFileRepository(scope: TenantScope): StoredFileRepository {
  assertTenantScope(scope);
  const tenantId = scope.tenantId;
  const prisma = getScopedPrismaClient();
  const run = <T>(fn: () => Promise<T>): Promise<T> =>
    runWithTenantScope(scope, async () => await fn());

  return {
    async insertPending(input) {
      return run(async () => {
        const row = await prisma.storedFile.create({
          data: {
            id: input.id,
            tenantId, // forced
            storageProvider: input.storageProvider,
            storageKey: input.storageKey,
            originalName: input.originalName,
            displayName: input.displayName ?? null,
            mediaType: "application/octet-stream", // placeholder until READY
            sizeBytes: 0n,
            checksumSha256: "",
            status: "PENDING",
            origin: input.origin,
            createdByUserId: input.createdByUserId ?? null,
          },
          select: ROW_SELECT,
        });
        return toRow(row as Record<string, unknown>);
      });
    },

    async markReady(id, input) {
      const { count } = await run(() =>
        prisma.storedFile.updateMany({
          where: { id, status: "PENDING" },
          data: {
            status: "READY",
            sizeBytes: input.sizeBytes,
            checksumSha256: input.checksumSha256,
            mediaType: input.mediaType,
          },
        }),
      );
      return count;
    },

    getById(id) {
      return run(async () => {
        const row = await prisma.storedFile.findFirst({ where: { id }, select: ROW_SELECT });
        return row ? toRow(row as Record<string, unknown>) : null;
      });
    },

    list(filter, page) {
      const limit = Math.min(Math.max(1, page.limit ?? DEFAULT_LIMIT), MAX_LIMIT);
      return run(async () => {
        const and: Record<string, unknown>[] = [];
        if (filter.origin !== undefined) and.push({ origin: filter.origin });
        if (filter.status !== undefined) and.push({ status: filter.status });
        if (filter.createdAfter !== undefined) and.push({ createdAt: { gte: filter.createdAfter } });
        if (filter.createdBefore !== undefined) and.push({ createdAt: { lte: filter.createdBefore } });
        if (page.cursor !== undefined) {
          const c = decodeStoredFileCursor(page.cursor);
          and.push({
            OR: [
              { createdAt: { lt: c.createdAt } },
              { AND: [{ createdAt: c.createdAt }, { id: { lt: c.id } }] },
            ],
          });
        }
        const rows = (await prisma.storedFile.findMany({
          where: and.length > 0 ? { AND: and } : {},
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: limit + 1,
          select: ROW_SELECT,
        })) as Record<string, unknown>[];
        const hasMore = rows.length > limit;
        const shaped = rows.slice(0, limit).map(toRow);
        const nextCursor =
          hasMore && shaped.length > 0 ? encodeStoredFileCursor(shaped[shaped.length - 1]!) : null;
        return { rows: shaped, nextCursor };
      });
    },

    async deleteById(id) {
      const { count } = await run(() => prisma.storedFile.deleteMany({ where: { id } }));
      return count;
    },

    listStalePending(olderThan, limit = 500) {
      return run(async () => {
        const rows = (await prisma.storedFile.findMany({
          where: { status: "PENDING", createdAt: { lt: olderThan } },
          orderBy: { createdAt: "asc" },
          take: Math.min(Math.max(1, limit), 2000),
          select: ROW_SELECT,
        })) as Record<string, unknown>[];
        return rows.map(toRow);
      });
    },

    listReady(limit = 500) {
      return run(async () => {
        const rows = (await prisma.storedFile.findMany({
          where: { status: "READY" },
          orderBy: { createdAt: "asc" },
          take: Math.min(Math.max(1, limit), 2000),
          select: ROW_SELECT,
        })) as Record<string, unknown>[];
        return rows.map(toRow);
      });
    },
  };
}
