import { constants as FS } from "node:fs";
import { access, mkdir, stat } from "node:fs/promises";
import { dirname } from "node:path";

/**
 * Local file-storage setup (ADR-016 §18). Local provider ONLY. The root must be
 * absolute, outside the repo, outside obvious web roots (validated in
 * `config.validateStorageRoot`), and its parent must be writable. The installer
 * MAY create the directory (mode 0o750) behind an explicit gate. No S3.
 */

export interface StorageRootState {
  exists: boolean;
  isDirectory: boolean;
  writable: boolean;
  parentWritable: boolean;
  worldWritable: boolean;
}

export async function inspectStorageRoot(root: string): Promise<StorageRootState> {
  let exists = false;
  let isDirectory = false;
  let writable = false;
  let worldWritable = false;
  try {
    const s = await stat(root);
    exists = true;
    isDirectory = s.isDirectory();
    worldWritable = (s.mode & 0o002) !== 0;
    try {
      await access(root, FS.W_OK);
      writable = true;
    } catch {
      writable = false;
    }
  } catch {
    exists = false;
  }
  let parentWritable = false;
  try {
    await access(dirname(root), FS.W_OK);
    parentWritable = true;
  } catch {
    parentWritable = false;
  }
  return { exists, isDirectory, writable, parentWritable, worldWritable };
}

export async function createStorageRoot(root: string): Promise<void> {
  await mkdir(root, { recursive: true, mode: 0o750 });
}
