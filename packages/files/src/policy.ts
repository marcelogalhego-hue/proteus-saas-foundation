import { InvalidUploadPolicyError } from "./errors.js";

/**
 * Server-side upload policy (ADR-014 §19). It comes from TRUSTED application
 * code only — never from browser parameters. The browser `Content-Type` and the
 * filename extension are advisory; the DETECTED media type must satisfy
 * `allowedMediaTypes`, and the STREAMED byte count must be within `maxBytes`.
 *
 * Proteus ships NO default policy and NO product media types — a caller must
 * supply one.
 */
export interface UploadPolicy {
  /** Exact MIME strings. The server-detected type must be one of these. */
  readonly allowedMediaTypes: readonly string[];
  /** Product byte limit. Clamped down to the Proteus hard ceiling. */
  readonly maxBytes: number;
  /** Allow a 0-byte file. Default: reject (ADR-014 §20). */
  readonly allowZeroByte?: boolean;
}

export interface EffectiveUploadPolicy {
  readonly allowedMediaTypes: ReadonlySet<string>;
  readonly maxBytes: number;
  readonly allowZeroByte: boolean;
}

/**
 * Validate a caller policy and clamp `maxBytes` to the Proteus ceiling. Throws
 * `InvalidUploadPolicyError` for a policy an application should never produce.
 */
export function clampUploadPolicy(policy: UploadPolicy, ceilingBytes: number): EffectiveUploadPolicy {
  if (!policy || typeof policy !== "object") {
    throw new InvalidUploadPolicyError("An UploadPolicy object is required.");
  }
  if (!Array.isArray(policy.allowedMediaTypes) || policy.allowedMediaTypes.length === 0) {
    throw new InvalidUploadPolicyError("UploadPolicy.allowedMediaTypes must be a non-empty array.");
  }
  for (const t of policy.allowedMediaTypes) {
    if (typeof t !== "string" || !/^[a-z0-9.+-]+\/[a-z0-9.+-]+$/i.test(t)) {
      throw new InvalidUploadPolicyError(`UploadPolicy.allowedMediaTypes contains an invalid MIME: "${t}".`);
    }
  }
  if (typeof policy.maxBytes !== "number" || !Number.isInteger(policy.maxBytes) || policy.maxBytes <= 0) {
    throw new InvalidUploadPolicyError("UploadPolicy.maxBytes must be a positive integer.");
  }
  if (typeof ceilingBytes !== "number" || !Number.isInteger(ceilingBytes) || ceilingBytes <= 0) {
    throw new InvalidUploadPolicyError("The Proteus storage ceiling must be a positive integer.");
  }
  return {
    allowedMediaTypes: new Set(policy.allowedMediaTypes.map((t) => t.toLowerCase())),
    maxBytes: Math.min(policy.maxBytes, ceilingBytes),
    allowZeroByte: policy.allowZeroByte === true,
  };
}
