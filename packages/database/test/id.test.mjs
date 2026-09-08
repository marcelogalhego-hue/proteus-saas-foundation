// UUIDv7 generator correctness (ADR-007, ADR-011 §5/§23).
// node:test + node:assert only; imports the built module directly.

import test from "node:test";
import assert from "node:assert/strict";

import { newId, isValidUuid, isValidUuidV7 } from "../dist/id.js";

test("newId(): produces a syntactically valid, canonical, lowercase UUID string", () => {
  const id = newId();
  assert.equal(typeof id, "string");
  assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  assert.equal(id, id.toLowerCase());
  assert.ok(isValidUuid(id));
});

test("newId(): every id is UUID version 7 with RFC 9562 variant bits", () => {
  for (let i = 0; i < 200; i += 1) {
    const id = newId();
    assert.equal(id[14], "7", `version nibble must be 7: ${id}`);
    assert.ok(["8", "9", "a", "b"].includes(id[19].toLowerCase()), `variant bits: ${id}`);
    assert.ok(isValidUuidV7(id));
  }
});

test("newId(): unique under rapid concurrent generation", () => {
  const N = 20_000;
  const set = new Set();
  for (let i = 0; i < N; i += 1) set.add(newId());
  assert.equal(set.size, N, "all generated ids must be distinct");
});

test("newId(): time-ordered — a batch generated later sorts >= an earlier batch", async () => {
  const first = Array.from({ length: 50 }, () => newId()).sort();
  await new Promise((r) => setTimeout(r, 5));
  const second = Array.from({ length: 50 }, () => newId()).sort();
  assert.ok(
    second[0] > first[first.length - 1],
    "UUIDv7 timestamp prefix should make a later batch sort after an earlier one",
  );
});

test("isValidUuidV7(): rejects non-v7 and malformed input", () => {
  assert.equal(isValidUuidV7("not-a-uuid"), false);
  assert.equal(isValidUuidV7(""), false);
  // a v4 UUID is a valid UUID but not v7
  assert.equal(isValidUuid("f47ac10b-58cc-4372-a567-0e02b2c3d479"), true);
  assert.equal(isValidUuidV7("f47ac10b-58cc-4372-a567-0e02b2c3d479"), false);
});
