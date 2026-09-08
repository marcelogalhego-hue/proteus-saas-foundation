/**
 * Filename / path safety (ADR-014 §24). `originalName` / `displayName` are
 * METADATA ONLY — they never become a filesystem path, an object key, or a raw
 * header. Object/storage keys are always server-generated (`keys.ts`).
 */

const MAX_FILENAME_BYTES = 255;

// NUL + C0 (U+0000..U+001F) + DEL + C1 (U+007F..U+009F)
// eslint-disable-next-line no-control-regex
const CONTROL_CHARS = /[\u0000-\u001F\u007F-\u009F]/g;

/**
 * Reduce an arbitrary client-supplied name to a safe display string:
 *  - take only the basename (drops `../`, absolute paths, `/` and `\`);
 *  - strip NUL and C0/C1 control characters;
 *  - Unicode NFC normalize;
 *  - collapse whitespace;
 *  - byte-length cap (preserving a short trailing extension);
 *  - fall back to `"file"` when nothing usable remains.
 * The result is still just metadata — never a path.
 */
export function sanitizeFilename(input: unknown): string {
  let name = typeof input === "string" ? input : "";

  const lastSep = Math.max(name.lastIndexOf("/"), name.lastIndexOf("\\"));
  if (lastSep >= 0) name = name.slice(lastSep + 1);

  name = name.replace(CONTROL_CHARS, "");
  name = name.replace(/^\.+$/, ""); // ".", "..", "..." -> ""

  try {
    name = name.normalize("NFC");
  } catch {
    /* leave as-is if the runtime rejects normalization */
  }

  name = name.replace(/\s+/g, " ").trim();

  if (Buffer.byteLength(name, "utf8") > MAX_FILENAME_BYTES) {
    const dot = name.lastIndexOf(".");
    const ext = dot > 0 && name.length - dot <= 12 ? name.slice(dot) : "";
    const room = MAX_FILENAME_BYTES - Buffer.byteLength(ext, "utf8");
    let base = "";
    for (const ch of name.slice(0, dot > 0 ? dot : name.length)) {
      if (Buffer.byteLength(base + ch, "utf8") > room) break;
      base += ch;
    }
    name = (base || "file") + ext;
  }

  return name.length > 0 ? name : "file";
}

/**
 * A safe `Content-Disposition` header VALUE (RFC 6266: quoted ASCII `filename`
 * + `filename*`). The application sets the header — this only guarantees the
 * value cannot break out of it or inject CR/LF.
 */
export function contentDispositionValue(
  displayName: string,
  disposition: "attachment" | "inline" = "attachment",
): string {
  const safe = sanitizeFilename(displayName);
  const ascii =
    safe
      .replace(/["\\]/g, "")
      .replace(/[^\u0020-\u007E]/g, "_")
      .slice(0, MAX_FILENAME_BYTES) || "file";
  const encoded = encodeURIComponent(safe).replace(
    /['()*]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `${disposition}; filename="${ascii}"; filename*=UTF-8''${encoded}`;
}
