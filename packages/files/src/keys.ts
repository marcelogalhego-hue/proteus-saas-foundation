/**
 * Server-generated storage keys (ADR-014 §8). A key is derived ONLY from the
 * tenant id and the file id — NEVER from a filename, a browser MIME, or any
 * caller-supplied string. A key is never accepted from an API/client request.
 *
 *   tenants/<tenantId>/<yyyy>/<mm>/<fileId>
 *
 * Both `tenantId` and `fileId` are UUIDs, so the key contains no `.`, `/`, or
 * traversal sequence as data.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// eslint-disable-next-line no-control-regex
const CONTROL_RE = /[\u0000-\u001F\u007F]/;

export function buildStorageKey(input: {
  tenantId: string;
  fileId: string;
  now?: Date;
}): string {
  if (!UUID_RE.test(input.tenantId)) {
    throw new Error("buildStorageKey: tenantId is not a UUID.");
  }
  if (!UUID_RE.test(input.fileId)) {
    throw new Error("buildStorageKey: fileId is not a UUID.");
  }
  const d = input.now ?? new Date();
  const yyyy = String(d.getUTCFullYear()).padStart(4, "0");
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  return `tenants/${input.tenantId.toLowerCase()}/${yyyy}/${mm}/${input.fileId.toLowerCase()}`;
}

/**
 * Defensive check that a key has the shape `buildStorageKey` produces — used by
 * the provider layer as a belt before touching the filesystem. Rejects any key
 * containing `..`, an absolute segment, a backslash, or a control character.
 */
export function isSafeStorageKey(key: string): boolean {
  if (typeof key !== "string" || key.length === 0 || key.length > 512) return false;
  if (key.startsWith("/") || key.includes("\\") || key.includes("\0")) return false;
  const segments = key.split("/");
  if (segments.length < 3) return false;
  for (const s of segments) {
    if (s === "" || s === "." || s === "..") return false;
    if (CONTROL_RE.test(s)) return false;
  }
  return segments[0] === "tenants";
}

export function assertSafeStorageKey(key: string): void {
  if (!isSafeStorageKey(key)) {
    throw new Error("Unsafe storage key.");
  }
}
