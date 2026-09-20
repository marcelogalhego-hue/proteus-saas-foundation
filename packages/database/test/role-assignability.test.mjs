// The single "may an invitation grant this role" rule (ADR-015 §10) — shared
// by Invites persistence (creation + acceptance) and Access's
// listAssignableRoles, so a selector and the invite contract cannot drift.
import test from "node:test";
import assert from "node:assert/strict";

import { roleIsAssignable } from "../dist/role-assignability.js";
import * as accessSubpath from "../dist/access.js";

const role = (over = {}) => ({ key: "pilot", isSystem: false, grantsAllInTenant: false, ...over });

test("a plain custom role is assignable", () => {
  assert.equal(roleIsAssignable(role()), true);
});

test("OWNER (by key), system roles, grants-all roles, and a missing role are never assignable", () => {
  assert.equal(roleIsAssignable(role({ key: "owner" })), false);
  assert.equal(roleIsAssignable(role({ isSystem: true })), false);
  assert.equal(roleIsAssignable(role({ grantsAllInTenant: true })), false);
  assert.equal(roleIsAssignable(null), false);
});

test("the rule Access consumes is literally the one Invites enforces (same function via the /access subpath)", () => {
  assert.equal(accessSubpath.roleIsAssignable, roleIsAssignable);
});
