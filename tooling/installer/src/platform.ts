/**
 * Platform / OS-user helpers (ADR-016 §19). The installer may be run as root
 * while the application process runs as a DIFFERENT Linux user. The installer
 * NEVER changes ownership (no `chown`) and has no Linux-user management. It only
 * DETECTS the root case and WARNS; `doctor` refuses to claim the runtime user
 * can write to storage based on root's own `fs.access` result.
 *
 * `--app-user` (record which user the app runs as, so writability could be
 * checked precisely) is PLANNED / backlog — NOT implemented in v1.
 */

import { stat } from "node:fs/promises";

export type GetUid = (() => number) | undefined;

/** True iff the current process is effectively uid 0. `undefined` on platforms
 *  without `process.getuid` (e.g. Windows) — then this is `false`. Injectable. */
export function runningAsRoot(getuid: GetUid = process.getuid?.bind(process)): boolean {
  return typeof getuid === "function" && getuid() === 0;
}

export const ROOT_STORAGE_WARNING =
  "the installer is running as root. The application runtime process almost certainly runs as a " +
  "DIFFERENT Linux user, which must have read/write access to the storage root. The installer does " +
  "NOT change ownership — verify ownership/permissions (e.g. `chown`) before starting the application, " +
  "or run the installer as the application's runtime user.";

export const ROOT_DOCTOR_STORAGE_NOTE =
  "writability was checked as root — this does NOT prove the application's runtime user can write " +
  "here. Verify ownership/permissions for that user.";

/**
 * CyberPanel / OpenLiteSpeed detection (ADR-009 operator UX). CyberPanel's own
 * install directory — NOT `/usr/local/lsws` alone, since stock/plain
 * OpenLiteSpeed also installs there and does NOT carry the Origin-header
 * duplication patch (see `docs/PROXY_COMPATIBILITY.md`'s explicit warning
 * against enabling `cyberpanel-ols` on stock OpenLiteSpeed).
 */
export const CYBERPANEL_MARKER_PATH = "/usr/local/CyberCP";

export type PathExists = (path: string) => Promise<boolean>;

async function realPathExists(path: string): Promise<boolean> {
  try {
    await stat(path);
    return true;
  } catch {
    return false;
  }
}

/** True iff this host looks like a CyberPanel install. Injectable for tests —
 *  never touches the real filesystem unless `pathExists` is omitted. */
export function detectCyberPanel(pathExists: PathExists = realPathExists): Promise<boolean> {
  return pathExists(CYBERPANEL_MARKER_PATH);
}
