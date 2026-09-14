// Pure unit tests — no DB. Permission-string + registry validation (ADR-012).

import test from "node:test";
import assert from "node:assert/strict";

import {
  buildPermissionRegistry,
  normalizePermission,
  isValidPermissionId,
  permissionNamespace,
  PROTEUS_ACCESS_PERMISSIONS,
  ACCESS_DENY_REASONS,
  AccessError,
  BUILTIN_ROLE_OWNER,
  isReservedRoleKey,
  isValidRoleKey,
  ensureActivePermissionRegistry,
  getActivePermissionRegistry,
  resetActivePermissionRegistry,
} from "../dist/index.js";

test("canonical permission id: format rules", () => {
  assert.equal(isValidPermissionId("pilotapp.mission.close"), true);
  assert.equal(isValidPermissionId("proteus.access.role.write"), true);
  assert.equal(isValidPermissionId("Mission.Close"), false); // uppercase
  assert.equal(isValidPermissionId("mission.close"), false); // only 2 segments
  assert.equal(isValidPermissionId("a.b."), false);
  assert.equal(permissionNamespace("pilotapp.mission.close"), "pilotapp");
});

test("normalizePermission accepts a string or {namespace,resource,action}", () => {
  assert.equal(normalizePermission("pilotapp.mission.close"), "pilotapp.mission.close");
  assert.equal(
    normalizePermission({ namespace: "pilotapp", resource: "mission", action: "close" }),
    "pilotapp.mission.close",
  );
  assert.throws(() => normalizePermission("nope"), AccessError);
});

test("buildPermissionRegistry composes lists and rejects bad input", () => {
  const reg = buildPermissionRegistry([
    PROTEUS_ACCESS_PERMISSIONS,
    [{ id: "pilotapp.mission.close", namespace: "pilotapp", description: "close a mission" }],
  ]);
  assert.equal(reg.has("proteus.access.role.write"), true);
  assert.equal(reg.has("pilotapp.mission.close"), true);
  assert.equal(reg.has("pilotapp.mission.open"), false);

  // duplicate id across lists
  assert.throws(
    () =>
      buildPermissionRegistry([
        [{ id: "x.y.z", namespace: "x", description: "a" }],
        [{ id: "x.y.z", namespace: "x", description: "b" }],
      ]),
    (e) => e instanceof AccessError && e.code === "REGISTRY_DUPLICATE_ID",
  );
  // namespace mismatch
  assert.throws(
    () => buildPermissionRegistry([[{ id: "x.y.z", namespace: "wrong", description: "a" }]]),
    (e) => e instanceof AccessError && e.code === "REGISTRY_NAMESPACE_MISMATCH",
  );
  // malformed id
  assert.throws(
    () => buildPermissionRegistry([[{ id: "bad id", namespace: "bad", description: "a" }]]),
    (e) => e instanceof AccessError && e.code === "REGISTRY_MALFORMED_ID",
  );
});

test("ensureActivePermissionRegistry: first ensure installs the registry", () => {
  resetActivePermissionRegistry();
  const reg = buildPermissionRegistry([
    PROTEUS_ACCESS_PERMISSIONS,
    [{ id: "example.thing.read", namespace: "example", description: "read a thing" }],
  ]);
  const installed = ensureActivePermissionRegistry(reg);
  assert.equal(installed, reg);
  assert.equal(getActivePermissionRegistry(), reg);
  assert.equal(getActivePermissionRegistry().has("example.thing.read"), true);
  resetActivePermissionRegistry();
});

test("ensureActivePermissionRegistry: an identical effective permission-id set is a no-op (order-insensitive, ignores description text)", () => {
  resetActivePermissionRegistry();
  const first = buildPermissionRegistry([
    PROTEUS_ACCESS_PERMISSIONS,
    [{ id: "example.thing.read", namespace: "example", description: "read a thing" }],
  ]);
  ensureActivePermissionRegistry(first);

  // same id set, different list ORDER and different DESCRIPTION text — still a no-op.
  const second = buildPermissionRegistry([
    [{ id: "example.thing.read", namespace: "example", description: "a totally different description" }],
    PROTEUS_ACCESS_PERMISSIONS,
  ]);
  const result = ensureActivePermissionRegistry(second);

  assert.equal(result, first, "must return the ORIGINALLY installed registry, not the new candidate");
  assert.equal(getActivePermissionRegistry(), first, "active registry must remain the original object");
  resetActivePermissionRegistry();
});

test("ensureActivePermissionRegistry: a different permission-id set in the same graph throws REGISTRY_CONFLICT and does NOT replace the active registry", () => {
  resetActivePermissionRegistry();
  const first = buildPermissionRegistry([PROTEUS_ACCESS_PERMISSIONS]);
  ensureActivePermissionRegistry(first);

  const conflicting = buildPermissionRegistry([
    PROTEUS_ACCESS_PERMISSIONS,
    [{ id: "example.other.write", namespace: "example", description: "a different registry" }],
  ]);
  assert.throws(
    () => ensureActivePermissionRegistry(conflicting),
    (e) => e instanceof AccessError && e.code === "REGISTRY_CONFLICT",
  );
  assert.equal(getActivePermissionRegistry(), first, "the conflicting call must NOT silently replace the active registry");
  resetActivePermissionRegistry();
});

test("resetActivePermissionRegistry: also clears ensureActivePermissionRegistry's own idempotency state", () => {
  resetActivePermissionRegistry();
  const first = buildPermissionRegistry([PROTEUS_ACCESS_PERMISSIONS]);
  ensureActivePermissionRegistry(first);

  resetActivePermissionRegistry();

  // after a reset, a DIFFERENT registry must be accepted as a fresh "first ensure" — not rejected as a conflict.
  const second = buildPermissionRegistry([
    PROTEUS_ACCESS_PERMISSIONS,
    [{ id: "example.another.read", namespace: "example", description: "x" }],
  ]);
  const installed = ensureActivePermissionRegistry(second);
  assert.equal(installed, second);
  assert.equal(getActivePermissionRegistry(), second);
  resetActivePermissionRegistry();
});

test("deny-reason taxonomy is a stable closed set; no Auth/Tenancy codes leak in", () => {
  assert.deepEqual(
    [...ACCESS_DENY_REASONS],
    ["NO_ROLE_ASSIGNMENT", "PERMISSION_NOT_GRANTED", "UNREGISTERED_PERMISSION", "ACCESS_EVALUATION_ERROR"],
  );
  for (const foreign of ["NOT_AUTHENTICATED", "NOT_A_TENANT_MEMBER", "TENANT_INACTIVE"]) {
    assert.ok(!ACCESS_DENY_REASONS.includes(foreign));
  }
});

test("built-in role vocabulary", () => {
  assert.equal(BUILTIN_ROLE_OWNER, "owner");
  assert.equal(isReservedRoleKey("owner"), true);
  assert.equal(isReservedRoleKey("admin"), false);
  assert.equal(isValidRoleKey("pilot"), true);
  assert.equal(isValidRoleKey("Pilot"), false);
  assert.equal(isValidRoleKey("a"), false);
});
