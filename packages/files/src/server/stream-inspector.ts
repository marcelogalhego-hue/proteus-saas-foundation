import { createHash, type Hash } from "node:crypto";
import { Transform, type TransformCallback } from "node:stream";

/** Marker so the caller can distinguish an over-ceiling abort from a real error. */
export const SIZE_EXCEEDED_MARKER = "PROTEUS_FILES_SIZE_EXCEEDED";

/**
 * A pass-through Transform that, in ONE streaming pass and WITHOUT buffering the
 * whole file (ADR-014 §10, §18):
 *  - counts bytes and aborts the moment the running total exceeds `maxBytes`;
 *  - updates a SHA-256;
 *  - captures only the first `headCapBytes` for later media-type sniffing.
 */
export class StreamInspector extends Transform {
  private readonly hash: Hash = createHash("sha256");
  private readonly headChunks: Buffer[] = [];
  private headLen = 0;

  bytes = 0n;
  sizeExceeded = false;

  constructor(
    private readonly maxBytes: number,
    private readonly headCapBytes: number,
  ) {
    super();
  }

  override _transform(chunk: Buffer, _enc: BufferEncoding, cb: TransformCallback): void {
    this.bytes += BigInt(chunk.length);
    if (this.bytes > BigInt(this.maxBytes)) {
      this.sizeExceeded = true;
      cb(new Error(SIZE_EXCEEDED_MARKER));
      return;
    }
    this.hash.update(chunk);
    if (this.headLen < this.headCapBytes) {
      const take = Math.min(chunk.length, this.headCapBytes - this.headLen);
      this.headChunks.push(chunk.subarray(0, take));
      this.headLen += take;
    }
    cb(null, chunk);
  }

  digestHex(): string {
    return this.hash.digest("hex");
  }

  headBuffer(): Buffer {
    return Buffer.concat(this.headChunks);
  }
}
