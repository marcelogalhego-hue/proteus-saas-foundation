/**
 * Bounded content sniffing (ADR-014 §22). Proteus does NOT deep-parse files and
 * is NOT antivirus / a PDF validator / an image repair tool. This inspects only
 * the first bytes for a magic-number match; the product's `UploadPolicy`
 * allowlist is the FINAL server-side acceptance decision. Browser Content-Type
 * and the filename extension are advisory only and never used here.
 *
 * Kept dependency-free deliberately: a small signature table covers the common
 * types needed to exercise the foundation, and a product allowlist gates the
 * rest. If a deployment needs broad, exact detection of many formats, a minimal
 * detector library can be added behind this same function in a later change set.
 */

/** How many leading bytes callers must provide for detection. */
export const MEDIA_TYPE_SNIFF_BYTES = 4096;

interface Signature {
  readonly mediaType: string;
  /** bytes to match at `offset` (undefined byte = wildcard). */
  readonly magic: ReadonlyArray<number | null>;
  readonly offset?: number;
  /** optional extra predicate on the whole head (e.g. WEBP / text). */
  readonly extra?: (head: Buffer) => boolean;
}

const SIGNATURES: readonly Signature[] = [
  { mediaType: "image/jpeg", magic: [0xff, 0xd8, 0xff] },
  { mediaType: "image/png", magic: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { mediaType: "image/gif", magic: [0x47, 0x49, 0x46, 0x38] }, // GIF8
  {
    mediaType: "image/webp",
    magic: [0x52, 0x49, 0x46, 0x46], // "RIFF"
    extra: (h) => h.length >= 12 && h.toString("ascii", 8, 12) === "WEBP",
  },
  { mediaType: "application/pdf", magic: [0x25, 0x50, 0x44, 0x46, 0x2d] }, // "%PDF-"
  { mediaType: "image/tiff", magic: [0x49, 0x49, 0x2a, 0x00] },
  { mediaType: "image/tiff", magic: [0x4d, 0x4d, 0x00, 0x2a] },
  { mediaType: "application/zip", magic: [0x50, 0x4b, 0x03, 0x04] },
  { mediaType: "application/zip", magic: [0x50, 0x4b, 0x05, 0x06] },
];

function matchesMagic(head: Buffer, sig: Signature): boolean {
  const off = sig.offset ?? 0;
  if (head.length < off + sig.magic.length) return false;
  for (let i = 0; i < sig.magic.length; i += 1) {
    const want = sig.magic[i];
    if (want !== null && want !== undefined && head[off + i] !== want) return false;
  }
  return sig.extra ? sig.extra(head) : true;
}

/** True iff every byte is a plausible UTF-8 text byte (no NUL / lone C0). */
function looksLikeText(head: Buffer): boolean {
  if (head.length === 0) return false;
  for (const b of head) {
    if (b === 0x09 || b === 0x0a || b === 0x0d) continue; // tab / LF / CR
    if (b < 0x20) return false; // other control byte
    // allow the rest (incl. high bytes — could be UTF-8 multibyte)
  }
  return true;
}

/**
 * Detect the media type of a file from its leading bytes. Returns a MIME string
 * or `null` when nothing recognisable matched (the caller then decides based on
 * its policy — an unknown type simply fails an allowlist that doesn't list it).
 */
export function detectMediaType(head: Buffer): string | null {
  for (const sig of SIGNATURES) {
    if (matchesMagic(head, sig)) return sig.mediaType;
  }
  if (looksLikeText(head)) return "text/plain";
  return null;
}
