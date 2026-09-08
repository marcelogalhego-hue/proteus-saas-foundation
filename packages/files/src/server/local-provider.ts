import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, lstat, open, rename, unlink } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { dirname, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { assertSafeStorageKey } from "../keys.js";
import {
  StorageDeleteError,
  StorageObjectNotFoundError,
  StoragePutError,
  type StorageProvider,
  type StorageHeadResult,
} from "../provider.js";

/**
 * Local filesystem `StorageProvider` (ADR-014 §25). The ONLY real provider in
 * Files v1.
 *
 * - `root` is an absolute path OUTSIDE any web-served directory (an operator
 *   responsibility; `@proteus/config`'s `getStorageEnv()` requires it to be
 *   absolute).
 * - every object path is `resolve(root, key)` and MUST stay inside `root`;
 * - write = temp file (0o640, `O_EXCL`) → `fsync` → `rename()` (atomic on one
 *   filesystem); the temp file is unlinked on any error;
 * - directories are created lazily with `0o750`, only under `root`;
 * - a symlink at an object path is refused for read/head (never followed);
 * - delete is idempotent and never recursive;
 * - no raw filesystem path ever leaves this module.
 */
export function createLocalStorageProvider(config: { root: string }): StorageProvider {
  const root = resolve(config.root);
  const rootPrefix = root.endsWith(sep) ? root : root + sep;
  const tmpDir = resolve(root, ".tmp");

  function objectPath(key: string): string {
    assertSafeStorageKey(key);
    const p = resolve(root, key);
    if (p !== root && !p.startsWith(rootPrefix)) {
      throw new StoragePutError(new Error("resolved object path escaped the storage root"));
    }
    return p;
  }

  return {
    kind: "local",

    async put(key, body) {
      const dest = objectPath(key);
      await mkdir(dirname(dest), { recursive: true, mode: 0o750 });
      await mkdir(tmpDir, { recursive: true, mode: 0o750 });
      const tmp = resolve(tmpDir, randomUUID());

      try {
        // "wx" == O_WRONLY | O_CREAT | O_EXCL — fail if the random temp name exists.
        await pipeline(body, createWriteStream(tmp, { flags: "wx", mode: 0o640 }));
        // fsync for durability before the atomic rename.
        const fh = await open(tmp, "r");
        try {
          await fh.sync();
        } finally {
          await fh.close();
        }
        // rename(2) operates on the link, never follows a symlink at `dest`.
        await rename(tmp, dest);
      } catch (err) {
        await unlink(tmp).catch(() => {});
        throw new StoragePutError(err);
      }
    },

    async getStream(key) {
      const p = objectPath(key);
      let st;
      try {
        st = await lstat(p);
      } catch {
        throw new StorageObjectNotFoundError();
      }
      if (st.isSymbolicLink() || !st.isFile()) {
        throw new StorageObjectNotFoundError();
      }
      return createReadStream(p) as unknown as Readable;
    },

    async head(key): Promise<StorageHeadResult | null> {
      const p = objectPath(key);
      try {
        const st = await lstat(p);
        if (st.isSymbolicLink() || !st.isFile()) return null;
        return { sizeBytes: st.size };
      } catch {
        return null;
      }
    },

    async delete(key) {
      const p = objectPath(key);
      try {
        // lstat, not stat: never follow a symlink; unlink removes the link itself
        await lstat(p);
      } catch {
        return; // idempotent: already gone
      }
      try {
        await unlink(p);
      } catch (err) {
        throw new StorageDeleteError(err);
      }
    },
  };
}
