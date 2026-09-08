import "server-only";

import { isAbsolute } from "node:path";

/**
 * Storage configuration for `@proteus/files` (ADR-014 §34). Validated once, on
 * first read, mirroring `getMailEnv()`'s fail-loudly pattern. Server-only —
 * never reaches a client bundle.
 *
 * v1 ships ONE provider: `local` (filesystem). `s3` is a reserved value that
 * fails loudly until an S3-compatible provider is implemented — no S3
 * credentials are read or required in v1.
 *
 * There is NO deployment-specific default path in Proteus source: for the
 * `local` provider `PROTEUS_STORAGE_LOCAL_ROOT` is REQUIRED and must be an
 * absolute path outside any web-served directory (the local provider enforces
 * containment; the "outside a web root" part is an operator responsibility,
 * documented in `.env.example` and `packages/files/AGENTS.md`).
 */

/** Foundation hard safety ceiling when `PROTEUS_STORAGE_MAX_BYTES` is unset. */
export const DEFAULT_STORAGE_MAX_BYTES = 100 * 1024 * 1024; // 100 MiB

export type StorageProviderKind = "local";

export interface StorageEnv {
  readonly provider: StorageProviderKind;
  /** Absolute filesystem root for the `local` provider. */
  readonly localRoot: string;
  /**
   * The Proteus hard size ceiling, in bytes. A product `UploadPolicy` may set a
   * SMALLER limit; it can never exceed this. Finite, positive, server-side.
   */
  readonly maxBytes: number;
}

let cached: StorageEnv | undefined;

export function getStorageEnv(): StorageEnv {
  if (cached !== undefined) return cached;

  const providerRaw = (process.env.PROTEUS_STORAGE_PROVIDER || "local").trim().toLowerCase();
  if (providerRaw === "s3") {
    throw new Error(
      "PROTEUS_STORAGE_PROVIDER=s3 is not implemented in Files Foundation v1 — an S3-compatible " +
        "provider (AWS S3 / Cloudflare R2 / MinIO) is PLANNED. Use `local` for now.",
    );
  }
  if (providerRaw !== "local") {
    throw new Error(
      `PROTEUS_STORAGE_PROVIDER is "${providerRaw}", which is not a known provider. ` +
        `Set it to "local" (the only provider in v1) or leave it unset.`,
    );
  }

  const localRoot = process.env.PROTEUS_STORAGE_LOCAL_ROOT?.trim();
  if (!localRoot) {
    throw new Error(
      "PROTEUS_STORAGE_LOCAL_ROOT is required for the local storage provider. Set it to an " +
        "absolute path OUTSIDE any web-served directory (never under a `public_html` / " +
        "`apps/web/public` / static path) — see .env.example.",
    );
  }
  if (!isAbsolute(localRoot)) {
    throw new Error(
      `PROTEUS_STORAGE_LOCAL_ROOT is "${localRoot}", which is not an absolute path.`,
    );
  }

  const maxBytesRaw = process.env.PROTEUS_STORAGE_MAX_BYTES?.trim();
  let maxBytes = DEFAULT_STORAGE_MAX_BYTES;
  if (maxBytesRaw) {
    const parsed = Number(maxBytesRaw);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      throw new Error(
        `PROTEUS_STORAGE_MAX_BYTES is "${maxBytesRaw}", which is not a positive integer number of bytes.`,
      );
    }
    maxBytes = parsed;
  }

  cached = { provider: "local", localRoot, maxBytes };
  return cached;
}

/** Test hook — clears the cache so a test can set different env values. */
export function resetStorageEnvForTest(): void {
  cached = undefined;
}
