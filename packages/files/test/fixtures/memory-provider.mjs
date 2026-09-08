// In-memory StorageProvider fixture for fast Files tests (ADR-014 §42).
// Streams are consumed into a Buffer (test files are small).

import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";

import { StorageObjectNotFoundError } from "../../dist/index.js";

export function createMemoryProvider() {
  /** @type {Map<string, Buffer>} */
  const objects = new Map();
  const state = { failNextPut: false, failNextDelete: false };

  return {
    kind: "memory",
    objects,
    state,

    async put(key, body) {
      const chunks = [];
      await pipeline(body, async function* (src) {
        for await (const c of src) chunks.push(Buffer.isBuffer(c) ? c : Buffer.from(c));
        yield; // consume only
      });
      if (state.failNextPut) {
        state.failNextPut = false;
        throw new Error("memory provider: forced put failure");
      }
      objects.set(key, Buffer.concat(chunks));
    },

    async getStream(key) {
      const buf = objects.get(key);
      if (!buf) throw new StorageObjectNotFoundError();
      return Readable.from(buf);
    },

    async head(key) {
      const buf = objects.get(key);
      return buf ? { sizeBytes: buf.length } : null;
    },

    async delete(key) {
      if (state.failNextDelete) {
        state.failNextDelete = false;
        throw new Error("memory provider: forced delete failure");
      }
      objects.delete(key); // idempotent
    },
  };
}
