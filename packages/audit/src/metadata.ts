import { AUDIT_METADATA_LIMITS } from "./constants.js";
import { AuditMetadataError } from "./errors.js";

/**
 * Strict write-time metadata sanitizer (ADR-013 §6, §7). Runs in `@proteus/audit`
 * before any value reaches the database. On ANY violation it THROWS — it never
 * silently redacts or truncates.
 *
 * Allowed: a plain object whose leaves are scalars (`string` <= 1 KB, finite
 * `number`, `boolean`, `null`), nested at most 2 object levels below the root.
 * That is exactly deep enough for the optional `changes` convention:
 *   `{ changes: { fieldName: { from: scalar, to: scalar } } }`.
 *
 * Prohibited: prohibited KEYS (a small, word-boundary denylist — see below —
 * that does NOT reject legitimate keys such as `passenger_count`); arrays;
 * non-scalar leaves; `Date` / `Buffer` / class instances; oversized strings;
 * an over-limit serialized size; anything not JSON-serializable.
 */

const { maxSerializedBytes, maxDepth, maxStringLength } = AUDIT_METADATA_LIMITS;

/** Split a key into lowercase word tokens (camelCase + non-alnum boundaries). */
function keyTokens(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((s) => s.toLowerCase());
}

/** Exact word tokens that may carry a secret. */
const DENIED_TOKENS = new Set([
  "password",
  "passwd",
  "pwd",
  "pw",
  "pass",
  "passphrase",
  "secret",
  "secrets",
  "token",
  "tokens",
  "credential",
  "credentials",
  "authorization",
  "cookie",
  "cookies",
  "session",
  "jwt",
  "bearer",
  "apikey",
  "otp",
  "totp",
]);

/** Token pairs that together indicate a secret (order-independent). */
const DENIED_PAIRS: ReadonlyArray<readonly [string, string]> = [
  ["api", "key"],
  ["client", "secret"],
  ["private", "key"],
  ["access", "token"],
  ["refresh", "token"],
  ["id", "token"],
  ["reset", "token"],
  ["verification", "token"],
  ["oauth", "code"],
  ["backup", "code"],
  ["backup", "codes"],
  ["session", "id"],
];

/** Joined-form fragments (e.g. `apiKey` written as `apikey`). */
const DENIED_JOINED = [
  "apikey",
  "accesstoken",
  "refreshtoken",
  "idtoken",
  "clientsecret",
  "privatekey",
  "backupcode",
  "sessiontoken",
  "resettoken",
];

export function isProhibitedMetadataKey(key: string): boolean {
  const tokens = keyTokens(key);
  if (tokens.length === 0) return false;
  const set = new Set(tokens);
  if (tokens.some((t) => DENIED_TOKENS.has(t))) return true;
  for (const [a, b] of DENIED_PAIRS) if (set.has(a) && set.has(b)) return true;
  const joined = tokens.join("");
  if (DENIED_JOINED.some((j) => joined.includes(j))) return true;
  return false;
}

function isScalar(v: unknown): boolean {
  return (
    v === null ||
    typeof v === "boolean" ||
    (typeof v === "number" && Number.isFinite(v)) ||
    typeof v === "string"
  );
}

function isPlainObject(v: unknown): v is Record<string, unknown> {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return false;
  const proto = Object.getPrototypeOf(v);
  return proto === Object.prototype || proto === null;
}

function walk(obj: Record<string, unknown>, depth: number): void {
  if (depth > maxDepth) {
    throw new AuditMetadataError(`Audit metadata nesting exceeds ${maxDepth} object levels.`);
  }
  for (const [key, value] of Object.entries(obj)) {
    if (isProhibitedMetadataKey(key)) {
      throw new AuditMetadataError(
        "Audit metadata contains a prohibited key that may carry a secret.",
        key,
      );
    }
    if (isScalar(value)) {
      if (typeof value === "string" && value.length > maxStringLength) {
        throw new AuditMetadataError(
          `Audit metadata string value for "${key}" exceeds ${maxStringLength} characters.`,
          key,
        );
      }
      continue;
    }
    if (isPlainObject(value)) {
      walk(value, depth + 1);
      continue;
    }
    throw new AuditMetadataError(
      `Audit metadata value for "${key}" must be a scalar or a plain object ` +
        `(no arrays, Dates, Buffers, class instances, or functions).`,
      key,
    );
  }
}

export function assertSafeAuditMetadata(metadata: unknown): void {
  if (metadata === undefined || metadata === null) return;
  if (!isPlainObject(metadata)) {
    throw new AuditMetadataError("Audit metadata must be a plain object (or omitted).");
  }
  walk(metadata, 0);

  let serialized: string | undefined;
  try {
    serialized = JSON.stringify(metadata);
  } catch {
    throw new AuditMetadataError("Audit metadata is not JSON-serializable.");
  }
  if (serialized === undefined) {
    throw new AuditMetadataError("Audit metadata is not JSON-serializable.");
  }
  if (Buffer.byteLength(serialized, "utf8") > maxSerializedBytes) {
    throw new AuditMetadataError(`Audit metadata exceeds ${maxSerializedBytes} serialized bytes.`);
  }
}
