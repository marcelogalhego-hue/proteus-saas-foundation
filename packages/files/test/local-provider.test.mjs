// Local filesystem provider — path safety, atomic write, symlink refusal,
// idempotent delete (ADR-014 §25, §42).

import test, { before, after } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, rm, symlink, writeFile, readdir, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { Readable } from "node:stream";
import { randomUUID } from "node:crypto";

import { createLocalStorageProvider } from "../dist/server/local-provider.js";
import { StorageObjectNotFoundError } from "../dist/index.js";

let root;
let provider;

function keyFor(id = randomUUID()) {
  return `tenants/${randomUUID()}/2026/09/${id}`;
}

async function drain(stream) {
  const chunks = [];
  for await (const c of stream) chunks.push(c);
  return Buffer.concat(chunks);
}

before(async () => {
  root = await mkdtemp(join(tmpdir(), "proteus-files-local-"));
  provider = createLocalStorageProvider({ root });
});

after(async () => {
  await rm(root, { recursive: true, force: true });
});

test("streamed write -> read round-trips, and the file lives INSIDE root", async () => {
  const key = keyFor();
  const body = Buffer.from("hello proteus files");
  await provider.put(key, Readable.from(body), { contentType: "text/plain" });

  const back = await drain(await provider.getStream(key));
  assert.deepEqual(back, body);

  const p = resolve(root, key);
  assert.ok(p.startsWith(resolve(root)));
  const st = await stat(p);
  assert.equal(st.size, body.length);
});

test("head reports size; returns null for a missing object", async () => {
  const key = keyFor();
  await provider.put(key, Readable.from(Buffer.from("abcde")), { contentType: "text/plain" });
  assert.deepEqual(await provider.head(key), { sizeBytes: 5 });
  assert.equal(await provider.head(keyFor()), null);
});

test("delete is idempotent (missing object = success), never recursive", async () => {
  const key = keyFor();
  await provider.put(key, Readable.from(Buffer.from("x")), { contentType: "text/plain" });
  await provider.delete(key);
  await provider.delete(key); // again — no throw
  assert.equal(await provider.head(key), null);
});

test("getStream on a missing object throws StorageObjectNotFoundError", async () => {
  await assert.rejects(() => provider.getStream(keyFor()), StorageObjectNotFoundError);
});

test("path traversal in a key is refused (never escapes root)", async () => {
  for (const bad of ["tenants/../../escape", "/etc/passwd", "tenants/x/..", "tenants/x/y\\z"]) {
    await assert.rejects(() => provider.put(bad, Readable.from(Buffer.from("x")), { contentType: "text/plain" }));
    await assert.rejects(() => provider.getStream(bad));
  }
});

test("a symlink at an object path is NOT followed for read/head", async () => {
  const key = keyFor();
  const secret = join(root, "secret-outside.txt");
  await writeFile(secret, "TOP SECRET");
  const linkPath = resolve(root, key);
  await import("node:fs/promises").then((fs) => fs.mkdir(join(linkPath, ".."), { recursive: true }));
  await symlink(secret, linkPath);

  assert.equal(await provider.head(key), null, "head refuses a symlink");
  await assert.rejects(() => provider.getStream(key), StorageObjectNotFoundError);
});

test("atomic write: a mid-stream error leaves NO partial file at the final key, only a cleaned temp dir", async () => {
  const key = keyFor();
  const failing = new Readable({
    read() {
      this.push(Buffer.from("partial"));
      this.destroy(new Error("stream blew up"));
    },
  });
  await assert.rejects(() => provider.put(key, failing, { contentType: "text/plain" }));
  assert.equal(await provider.head(key), null, "no object at the final key");
  const tmpEntries = await readdir(join(root, ".tmp")).catch(() => []);
  assert.equal(tmpEntries.length, 0, "temp file cleaned up");
});
