// Supported Node.js range (FQ-003 from a pilot product): 20 to 24, 24 recommended.
// Preflight, doctor and the root `engines` must agree.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { isSupportedNodeVersion, NODE_MAJOR_MIN, NODE_MAJOR_MAX, NODE_MAJOR_RECOMMENDED, preflight } from "../dist/preflight.js";
import { runDoctor } from "../dist/index.js";

const repoRoot = new URL("../../../", import.meta.url);

test("supported majors are 20 to 24, with 24 recommended", () => {
  assert.equal(NODE_MAJOR_MIN, 20);
  assert.equal(NODE_MAJOR_MAX, 24);
  assert.equal(NODE_MAJOR_RECOMMENDED, 24);
  for (const v of ["v20.19.0", "20.0.0", "v22.12.0", "v24.1.0", "24.11.1"]) assert.ok(isSupportedNodeVersion(v), v);
  for (const v of ["v18.20.0", "v19.9.0", "v25.0.0", "garbage", ""]) assert.ok(!isSupportedNodeVersion(v), v);
});

test("root package.json engines and .nvmrc match the installer range", () => {
  const pkg = JSON.parse(readFileSync(new URL("package.json", repoRoot), "utf8"));
  assert.equal(pkg.engines.node, `>=${NODE_MAJOR_MIN} <${NODE_MAJOR_MAX + 1}`);
  assert.equal(readFileSync(new URL(".nvmrc", repoRoot), "utf8").trim(), String(NODE_MAJOR_RECOMMENDED));
});

test("preflight passes Node 24 and fails Node 25 with an actionable message", async () => {
  const dir = await mkdtemp(join(tmpdir(), "proteus-node-"));
  const ok = await preflight({ repoRoot: dir, nodeVersion: "v24.1.0", pnpmVersion: "10.0.0" });
  assert.equal(ok.find((c) => c.name === "node").level, "PASS");
  const bad = await preflight({ repoRoot: dir, nodeVersion: "v25.0.0", pnpmVersion: "10.0.0" });
  const check = bad.find((c) => c.name === "node");
  assert.equal(check.level, "FAIL");
  assert.match(check.message, /needs Node 20 to 24 \(24 recommended\)/);
  assert.match(check.message, /nvm install 24/);
});

test("doctor's node check uses the same range", async () => {
  const dir = await mkdtemp(join(tmpdir(), "proteus-node-"));
  const runner = async () => ({ code: 0, stdout: "", stderr: "" });
  for (const [v, level] of [["v20.19.0", "PASS"], ["v24.1.0", "PASS"], ["v18.0.0", "FAIL"], ["v25.0.0", "FAIL"]]) {
    const rep = await runDoctor({ repoRoot: dir, runner, pnpmVersion: "10.0.0", nodeVersion: v });
    assert.equal(rep.checks.find((c) => c.name === "node").level, level, v);
  }
});
