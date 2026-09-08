// STORAGE root validation + inspection (ADR-016 §18, §42).

import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, chmod } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { validateStorageRoot, inspectStorageRoot } from "../dist/index.js";

test("validateStorageRoot: rejects relative / repo-contained / web-root segments", () => {
  const repo = "/home/op/proteus";
  assert.equal(validateStorageRoot("var/data", repo).ok, false);
  assert.equal(validateStorageRoot("/home/op/proteus/data", repo).ok, false);
  assert.equal(validateStorageRoot("/home/op/proteus", repo).ok, false);
  assert.equal(validateStorageRoot("/var/www/html/uploads", repo).ok, false);
  assert.equal(validateStorageRoot("/x/public_html/y", repo).ok, false);
  assert.equal(validateStorageRoot("/x/htdocs/y", repo).ok, false);
});

test("validateStorageRoot: accepts a clean absolute path outside the repo", () => {
  const r = validateStorageRoot("/var/lib/acme/storage/", "/home/op/proteus");
  assert.equal(r.ok, true);
  assert.equal(r.value, "/var/lib/acme/storage");
});

test("inspectStorageRoot: existing writable dir; world-writable flagged", async () => {
  const dir = await mkdtemp(join(tmpdir(), "inst-store-"));
  let st = await inspectStorageRoot(dir);
  assert.equal(st.exists, true);
  assert.equal(st.isDirectory, true);
  assert.equal(st.writable, true);
  assert.equal(st.worldWritable, false);
  await chmod(dir, 0o777);
  st = await inspectStorageRoot(dir);
  assert.equal(st.worldWritable, true);
});

test("inspectStorageRoot: absent dir -> exists:false, parentWritable reflects parent", async () => {
  const parent = await mkdtemp(join(tmpdir(), "inst-store-p-"));
  const st = await inspectStorageRoot(join(parent, "not-there"));
  assert.equal(st.exists, false);
  assert.equal(st.parentWritable, true);
});
