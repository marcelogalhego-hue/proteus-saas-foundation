// Shared canonical-vs-derived repo detection, used by every test that needs
// to know whether it is running inside the canonical Proteus foundation
// source/template tree or an already-derived product (ADR-018, ADR-020).
//
// Plain module (NOT a test file), mirroring `migration-rules.mjs`'s shape,
// so `schema-invariant.test.mjs` and `product-clean-room.test.mjs` share ONE
// detection instead of each computing (and risking drifting) its own copy.
//
// Detected the same way root `AGENTS.md` §A tells a reader to tell the two
// apart: a derived product carries `proteus.source.json` at the repo root;
// the Proteus foundation repo itself does not.

import { existsSync } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";

// This file lives at packages/database/test/fixtures/ — four levels below
// the repo root.
const REPO_ROOT = fileURLToPath(new URL("../../../../", import.meta.url));

/** True iff this checkout is the canonical Proteus source/template tree (not a derived product). */
export const isCanonicalProteusSource = !existsSync(path.join(REPO_ROOT, "proteus.source.json"));
