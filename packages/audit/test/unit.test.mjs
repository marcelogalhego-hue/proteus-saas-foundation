// Pure unit tests — no DB. Event-name validation + metadata sanitizer (ADR-013).

import test from "node:test";
import assert from "node:assert/strict";

import {
  isValidEventName,
  assertValidEventName,
  eventNamespace,
  assertSafeAuditMetadata,
  isProhibitedMetadataKey,
  AuditError,
  AuditMetadataError,
  AUDIT_OUTCOMES,
  AUDIT_ACTOR_TYPES,
  AUDIT_DURABILITY,
  PROTEUS_AUDIT_PERMISSIONS,
  PROTEUS_AUDIT_PERMISSION_IDS,
} from "../dist/index.js";

test("event name: canonical dotted, lowercase, >=3 segments", () => {
  assert.equal(isValidEventName("proteus.tenant.created"), true);
  assert.equal(isValidEventName("proteus.access.role.permission.granted"), true);
  assert.equal(isValidEventName("pilotapp.mission.closed"), true);
  assert.equal(isValidEventName("Mission.Closed"), false); // uppercase
  assert.equal(isValidEventName("mission.closed"), false); // 2 segments
  assert.equal(isValidEventName("a.b."), false);
  assert.equal(isValidEventName("bad name.x.y"), false);
  assert.equal(isValidEventName(""), false);
  assert.equal(isValidEventName(123), false);
  assert.throws(() => assertValidEventName("nope"), AuditError);
  assert.equal(eventNamespace("pilotapp.mission.closed"), "pilotapp");
});

test("metadata sanitizer: accepts a small scalar bag and the changes convention", () => {
  assert.doesNotThrow(() => assertSafeAuditMetadata(undefined));
  assert.doesNotThrow(() => assertSafeAuditMetadata(null));
  assert.doesNotThrow(() =>
    assertSafeAuditMetadata({ passenger_count: 12, ok: true, note: "closed", nothing: null }),
  );
  assert.doesNotThrow(() =>
    assertSafeAuditMetadata({ changes: { status: { from: "IN_PROGRESS", to: "CLOSED" } }, items: 3 }),
  );
});

test("metadata sanitizer: rejects prohibited keys with precise word matching", () => {
  // legitimate keys are NOT rejected
  assert.equal(isProhibitedMetadataKey("passenger_count"), false);
  assert.equal(isProhibitedMetadataKey("author"), false);
  assert.equal(isProhibitedMetadataKey("description"), false);
  assert.equal(isProhibitedMetadataKey("missionId"), false);
  // prohibited
  for (const k of [
    "password",
    "passwordHash",
    "user_password",
    "apiKey",
    "api_key",
    "session_token",
    "sessionId",
    "accessToken",
    "refresh_token",
    "authorization",
    "cookie",
    "clientSecret",
    "totpSecret",
    "backupCodes",
    "oauth_code",
  ]) {
    assert.equal(isProhibitedMetadataKey(k), true, `${k} must be prohibited`);
    assert.throws(() => assertSafeAuditMetadata({ [k]: "x" }), AuditMetadataError, k);
  }
});

test("metadata sanitizer: size / depth / string-length / shape limits", () => {
  assert.throws(() => assertSafeAuditMetadata({ big: "x".repeat(2000) }), AuditMetadataError); // string > 1KB
  assert.throws(() => assertSafeAuditMetadata({ a: { b: { c: { d: 1 } } } }), AuditMetadataError); // depth > 2
  assert.throws(() => assertSafeAuditMetadata({ list: [1, 2, 3] }), AuditMetadataError); // arrays
  assert.throws(() => assertSafeAuditMetadata({ when: new Date() }), AuditMetadataError); // Date
  assert.throws(() => assertSafeAuditMetadata("a string"), AuditMetadataError); // not an object
  assert.throws(
    () => assertSafeAuditMetadata({ blob: "y".repeat(4100) }),
    AuditMetadataError,
  ); // > 4KB serialized
});

test("constants + permission vocabulary", () => {
  assert.deepEqual([...AUDIT_OUTCOMES], ["SUCCESS", "FAILURE", "DENIED"]);
  assert.deepEqual([...AUDIT_ACTOR_TYPES], ["USER", "SERVICE"]);
  assert.deepEqual([...AUDIT_DURABILITY], ["required", "best_effort"]);
  assert.deepEqual([...PROTEUS_AUDIT_PERMISSION_IDS], ["proteus.audit.read"]);
  assert.equal(PROTEUS_AUDIT_PERMISSIONS.length, 1);
  // proteus.audit.export is deliberately NOT defined in v1
  assert.ok(!PROTEUS_AUDIT_PERMISSION_IDS.includes("proteus.audit.export"));
});
