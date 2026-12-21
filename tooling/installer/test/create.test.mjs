import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

import {
  buildCopyPlan,
  detectProvenance,
  findProteusRoot,
  resolveDestination,
  runCreate,
  slugify,
  validateSlug,
  TEMPLATE_MANIFEST,
  TEMPLATE_MANIFEST_VERSION,
  ROOT_CREATE_WARNING,
} from "../create-core.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PKG_ROOT = path.resolve(HERE, "..");
const REPO_ROOT = path.resolve(HERE, "..", "..", "..");

// ---------------------------------------------------------------------------
// fixtures
// ---------------------------------------------------------------------------

function sh(cwd, args) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
    env: { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_SYSTEM: "/dev/null" },
  });
}

// A binary asset with NUL and high bytes (WOFF2 magic + every byte value), so a
// create that decoded or re-encoded file contents as text would corrupt it.
const FONT_FIXTURE = Buffer.concat([Buffer.from("wOF2", "latin1"), Buffer.from(Array.from({ length: 256 }, (_, i) => i))]);

function w(root, rel, content) {
  const p = path.join(root, rel);
  fs.mkdirSync(path.dirname(p), { recursive: true });
  fs.writeFileSync(p, content);
}

/** A minimal, Proteus-shaped source tree. Returns its path. `commit` => git repo. */
function makeSource(t, { commit = true } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "proteus-src-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  w(root, "package.json", `${JSON.stringify({ name: "proteus-saas-foundation", private: true, scripts: {} }, null, 2)}\n`);
  w(root, "pnpm-workspace.yaml", "packages:\n  - \"apps/*\"\n  - \"packages/*\"\n  - \"tooling/*\"\n  - \"product/*\"\n");
  w(root, "pnpm-lock.yaml", "lockfileVersion: '9.0'\n");
  w(root, "turbo.json", "{}\n");
  w(root, ".gitignore", "node_modules/\ndist/\n.next/\n.turbo/\n*.tsbuildinfo\n.env\n.env.*\n!.env.example\n.proteus/\n.claude/\nskills-lock.json\n");
  w(root, ".editorconfig", "root = true\n");
  w(root, ".nvmrc", "20\n");
  w(root, ".env.example", "DATABASE_URL=\"\"\n");
  w(root, "proteus.registry.mjs.example", "export const productPermissions = [];\n");
  w(root, "proteus.template.json", `${JSON.stringify(TEMPLATE_MANIFEST, null, 2)}\n`);
  w(root, "README.md", "# proteus\n");
  w(root, "ROADMAP.md", "# roadmap\n");
  w(root, "THIRD_PARTY_NOTICES.md", "# notices\n");
  w(root, "LICENSE", "Apache License\n");
  w(root, "NOTICE", "notice\n");
  w(root, "ARCHITECTURE.md", "# architecture\n");
  w(root, "AGENTS.md", "# agents\n");
  w(root, "CLAUDE.md", "# claude bridge\n");
  w(root, "apps/web/package.json", `${JSON.stringify({ name: "web" }, null, 2)}\n`);
  w(root, "apps/web/AGENTS.md", "# web agents\n");
  w(root, "apps/web/.env.example", "BETTER_AUTH_URL=\"\"\n");
  w(root, "apps/web/app/page.tsx", "export default function Page() { return null; }\n");
  w(root, "apps/web/app/fonts/example-latin-wght-normal.woff2", FONT_FIXTURE);
  // Canonical permission-registry composition point (ADR-024) — an ordinary
  // apps/web source file, inherited like any other; no new exclusion gate.
  w(root, "apps/web/lib/permissions.ts", "export const permissionRegistry = null;\n");
  w(root, "packages/database/package.json", `${JSON.stringify({ name: "@proteus/database" }, null, 2)}\n`);
  w(root, "packages/database/AGENTS.md", "# db agents\n");
  // Prisma schema FOLDER layout (multi-file — ADR-018). `foundation/` holds
  // the Proteus-owned models; `product/` is the empty consuming-product area.
  w(root, "packages/database/prisma/schema/datasource.prisma", "// datasource\n");
  w(root, "packages/database/prisma/schema/foundation/tenancy.prisma", "// foundation model\n");
  w(root, "packages/database/prisma/schema/product/README.md", "# product schema area\n");
  w(root, "packages/database/prisma/schema/product/.gitkeep", "");
  // Product-Owned Code Root v1 (ADR-020) — the empty top-level scaffold.
  w(root, "product/README.md", "# product-owned code root\n");
  w(root, "product/.gitkeep", "");
  w(root, "packages/database/prisma/schema/migrations/20260101000000_x/migration.sql", "-- x\n");
  w(root, "packages/database/prisma/schema/migrations/migration_lock.toml", "provider = \"postgresql\"\n");
  w(root, "packages/database/.env.example", "DATABASE_URL=\"\"\n");
  w(root, "tooling/installer/package.json", `${JSON.stringify({ name: "@proteus/installer", version: "0.1.0" }, null, 2)}\n`);
  w(root, "tooling/installer/create-core.mjs", "// placeholder\n");
  w(root, "docs/adr/ADR-001-monorepo-topology.md", "# ADR-001\n");
  w(root, "docs/INSTALLATION.md", "# install\n");
  w(root, "docs/PROJECT_INITIALIZATION.md", "# project init\n");
  w(root, "docs/WORKING_WITH_AGENTS.md", "# working with agents\n");
  w(root, "docs/licenses/Apache-2.0-example.txt", "license text\n");

  if (commit) {
    sh(root, ["init", "-q", "-b", "main"]);
    sh(root, ["config", "user.email", "t@example.test"]);
    sh(root, ["config", "user.name", "Test"]);
    sh(root, ["add", "-A"]);
    sh(root, ["commit", "-q", "-m", "initial"]);
  }
  return root;
}

/** Untracked / ignored junk that must never be copied. */
function addJunk(root) {
  w(root, "node_modules/left-pad/index.js", "module.exports = 1;\n");
  w(root, "packages/database/node_modules/x/i.js", "1;\n");
  w(root, "packages/database/dist/schema.js", "1;\n");
  w(root, "apps/web/.next/build.json", "{}\n");
  w(root, ".turbo/cache.bin", "x\n");
  w(root, "apps/web/tsconfig.tsbuildinfo", "{}\n");
  w(root, "apps/web/.env", "DATABASE_URL=\"postgres://u:p@h/d\"\n");
  w(root, "apps/web/.env.production.local", "SECRET=1\n");
  w(root, ".claude/settings.json", "{}\n");
  w(root, ".claude/skills/foo/SKILL.md", "# skill\n");
  w(root, "skills-lock.json", "{}\n");
  w(root, "docker/.keep", "");
  fs.rmSync(path.join(root, "docker", ".keep"));
}

function destParent(t) {
  const p = fs.mkdtempSync(path.join(os.tmpdir(), "proteus-dst-"));
  t.after(() => fs.rmSync(p, { recursive: true, force: true }));
  return p;
}

const sink = () => {
  const lines = [];
  return { fn: (l) => lines.push(l), lines, text: () => lines.join("\n") };
};

// ---------------------------------------------------------------------------
// manifest sync (decision 1)
// ---------------------------------------------------------------------------

test("proteus.template.json is byte-identical to the code-owned manifest", () => {
  const onDisk = fs.readFileSync(path.join(REPO_ROOT, "proteus.template.json"), "utf8");
  assert.equal(onDisk, `${JSON.stringify(TEMPLATE_MANIFEST, null, 2)}\n`);
  assert.deepEqual(JSON.parse(onDisk), TEMPLATE_MANIFEST);
  assert.equal(TEMPLATE_MANIFEST.version, TEMPLATE_MANIFEST_VERSION);
});

test("license and attribution files exist and are inherited by a derived product", () => {
  for (const f of ["LICENSE", "NOTICE", "THIRD_PARTY_NOTICES.md"]) {
    assert.ok(TEMPLATE_MANIFEST.files.includes(f), `manifest must copy ${f}`);
    assert.ok(fs.existsSync(path.join(REPO_ROOT, f)), `repository must ship ${f}`);
  }
  assert.match(fs.readFileSync(path.join(REPO_ROOT, "LICENSE"), "utf8"), /Apache License\s+Version 2\.0, January 2004/);
  // docs/licenses/** is inherited through the `docs` root and is not reserved.
  assert.ok(TEMPLATE_MANIFEST.roots.includes("docs"));
  assert.ok(!TEMPLATE_MANIFEST.reservedDocPrefixes.some((p) => "docs/licenses/".startsWith(p)));
  assert.ok(fs.readdirSync(path.join(REPO_ROOT, "docs/licenses")).length > 0);
});

test("the real repository's self-hosted fonts and their licenses are in the create copy plan", () => {
  const fontDir = path.join(REPO_ROOT, "apps/web/app/fonts");
  const fonts = fs.readdirSync(fontDir).filter((n) => n.endsWith(".woff2"));
  const licenses = fs.readdirSync(path.join(REPO_ROOT, "docs/licenses")).filter((n) => n.startsWith("OFL-1.1-"));
  assert.ok(fonts.length > 0, "apps/web/app/fonts must ship WOFF2 files");
  assert.ok(licenses.length > 0, "docs/licenses must ship the OFL-1.1 font licenses");
  const git = (args) => {
    try {
      return sh(REPO_ROOT, args);
    } catch {
      return null;
    }
  };
  const rels = new Set(buildCopyPlan({ source: REPO_ROOT, git }).files.map((f) => f.rel));
  for (const n of fonts) assert.ok(rels.has(`apps/web/app/fonts/${n}`), `create must copy apps/web/app/fonts/${n}`);
  for (const n of licenses) assert.ok(rels.has(`docs/licenses/${n}`), `create must copy docs/licenses/${n}`);
});

test("manifest covers every workspace root and forbids sensitive paths", () => {
  for (const r of ["apps", "packages", "tooling", "docs", "product"]) assert.ok(TEMPLATE_MANIFEST.roots.includes(r));
  for (const seg of ["node_modules", ".git", "dist", ".next", ".claude", ".proteus"])
    assert.ok(TEMPLATE_MANIFEST.excludeSegments.includes(seg), `excludeSegments missing ${seg}`);
  assert.ok(TEMPLATE_MANIFEST.excludeExactBasenames.includes("skills-lock.json"));
  assert.ok(TEMPLATE_MANIFEST.denyBasenameGlobs.includes(".env"));
  assert.ok(TEMPLATE_MANIFEST.allowBasenames.includes(".env.example"));
  assert.deepEqual(TEMPLATE_MANIFEST.reservedDocPrefixes, ["docs/internal/", "docs/commercial/"]);
});

// ---------------------------------------------------------------------------
// slug helpers
// ---------------------------------------------------------------------------

test("slugify / validateSlug", () => {
  assert.equal(slugify("PILOTAPP"), "pilotapp");
  assert.equal(slugify("My Cool App!!"), "my-cool-app");
  assert.equal(slugify("  --Edge__Case--  "), "edge-case");
  assert.equal(slugify("!!!"), null);
  assert.equal(validateSlug("pilotapp"), "pilotapp");
  assert.equal(validateSlug("1bad"), null);
  assert.equal(validateSlug("Bad"), null);
  assert.equal(validateSlug("a"), "a");
});

// ---------------------------------------------------------------------------
// copy plan — allowlist / exclusions / tracked-only
// ---------------------------------------------------------------------------

test("buildCopyPlan: allowlist copies foundation source, excludes everything else", (t) => {
  const src = makeSource(t);
  addJunk(src);
  const git = (args) => {
    try {
      return sh(src, args);
    } catch {
      return null;
    }
  };
  const plan = buildCopyPlan({ source: src, git });
  const rels = new Set(plan.files.map((f) => f.rel));

  // inherited governance + templates
  for (const keep of [
    "AGENTS.md",
    "CLAUDE.md",
    "ARCHITECTURE.md",
    "README.md",
    "ROADMAP.md",
    "THIRD_PARTY_NOTICES.md",
    "LICENSE",
    "NOTICE",
    ".gitignore",
    ".env.example",
    "package.json",
    "pnpm-lock.yaml",
    "proteus.template.json",
    "apps/web/AGENTS.md",
    "apps/web/.env.example",
    "apps/web/lib/permissions.ts",
    "packages/database/AGENTS.md",
    "packages/database/prisma/schema/datasource.prisma",
    "packages/database/prisma/schema/foundation/tenancy.prisma",
    "packages/database/prisma/schema/product/README.md",
    "packages/database/prisma/schema/product/.gitkeep",
    "packages/database/prisma/schema/migrations/20260101000000_x/migration.sql",
    "packages/database/.env.example",
    "product/README.md",
    "product/.gitkeep",
    "docs/adr/ADR-001-monorepo-topology.md",
    "docs/INSTALLATION.md",
    "docs/WORKING_WITH_AGENTS.md",
    "docs/licenses/Apache-2.0-example.txt",
  ]) {
    assert.ok(rels.has(keep), `expected to copy ${keep}`);
  }

  // never copied
  for (const bad of [
    ".git",
    "node_modules/left-pad/index.js",
    "packages/database/node_modules/x/i.js",
    "packages/database/dist/schema.js",
    "apps/web/.next/build.json",
    ".turbo/cache.bin",
    "apps/web/tsconfig.tsbuildinfo",
    "apps/web/.env",
    "apps/web/.env.production.local",
    ".claude/settings.json",
    ".claude/skills/foo/SKILL.md",
    "skills-lock.json",
  ]) {
    assert.ok(![...rels].some((r) => r === bad || r.startsWith(`${bad}/`)), `must NOT copy ${bad}`);
  }
  assert.ok(![...rels].some((r) => r.split("/").includes(".git")), "no .git anywhere");
  assert.equal(plan.errors.length, 0, plan.errors.join("; "));
  assert.equal(plan.trackedMode, true);

  // clean Proteus source: NOTHING is dropped by the ADR-018 product-persistence
  // gate (the source ships no product artifacts).
  const reasons = plan.excludedSummary.map((x) => x.reason).join(" | ");
  assert.ok(!/consuming-product/.test(reasons), `clean source triggered a product gate: ${reasons}`);
});

test("buildCopyPlan: consuming-product persistence artifacts do NOT propagate (ADR-018, Stage 6)", (t) => {
  // A source that is itself a DERIVED product: it has authored its own
  // tenant-owned models under the product schema area and its own `_product_`
  // migrations in the shared history. `proteus create` FROM it must inherit
  // Foundation persistence + the empty product scaffolding, and NOTHING of the
  // derived product's own persistence.
  const src = makeSource(t, { commit: false });

  // synthetic product models (no domain meaning) — must be EXCLUDED
  w(src, "packages/database/prisma/schema/product/mission.prisma", "model Mission { id String @id }\n");
  w(src, "packages/database/prisma/schema/product/equipment.prisma", "model Equipment { id String @id }\n");
  w(src, "packages/database/prisma/schema/product/nested/aircraft.prisma", "model Aircraft { id String @id }\n");
  // synthetic product migrations (`_product_` infix) — must be EXCLUDED whole
  w(src, "packages/database/prisma/schema/migrations/20260201000000_product_missions/migration.sql", "-- product\n");
  w(src, "packages/database/prisma/schema/migrations/20260202000000_product_add_status/migration.sql", "-- product\n");
  // an UNRELATED path that merely has `product` as a segment — must NOT be excluded
  w(src, "apps/web/app/product/page.tsx", "export default function P() { return null; }\n");

  sh(src, ["init", "-q", "-b", "main"]);
  sh(src, ["config", "user.email", "t@e.test"]);
  sh(src, ["config", "user.name", "T"]);
  sh(src, ["add", "-A"]);
  sh(src, ["commit", "-q", "-m", "derived product with its own persistence"]);

  const git = (args) => {
    try {
      return sh(src, args);
    } catch {
      return null;
    }
  };
  const plan = buildCopyPlan({ source: src, git });
  const rels = new Set(plan.files.map((f) => f.rel));

  // EXCLUDED — the derived product's own persistence
  for (const gone of [
    "packages/database/prisma/schema/product/mission.prisma",
    "packages/database/prisma/schema/product/equipment.prisma",
    "packages/database/prisma/schema/product/nested/aircraft.prisma",
    "packages/database/prisma/schema/migrations/20260201000000_product_missions/migration.sql",
    "packages/database/prisma/schema/migrations/20260202000000_product_add_status/migration.sql",
  ]) {
    assert.ok(!rels.has(gone), `must NOT propagate ${gone}`);
  }
  assert.ok(
    ![...rels].some((r) => r.startsWith("packages/database/prisma/schema/product/nested/")),
    "the whole product subdir must be dropped",
  );

  // SURVIVES — Foundation persistence + canonical empty product scaffolding
  for (const keep of [
    "packages/database/prisma/schema/datasource.prisma",
    "packages/database/prisma/schema/foundation/tenancy.prisma",
    "packages/database/prisma/schema/product/README.md",
    "packages/database/prisma/schema/product/.gitkeep",
    "packages/database/prisma/schema/migrations/20260101000000_x/migration.sql",
    "packages/database/prisma/schema/migrations/migration_lock.toml",
    "apps/web/app/product/page.tsx", // `product` as a path segment ≠ the schema area
  ]) {
    assert.ok(rels.has(keep), `expected to still copy ${keep}`);
  }

  // fail-closed: it was the ADR-018 gate that dropped them, and the run is clean
  const reasons = plan.excludedSummary.map((x) => x.reason).join(" | ");
  assert.match(reasons, /consuming-product schema model/);
  assert.match(reasons, /consuming-product migration/);
  assert.equal(plan.errors.length, 0, plan.errors.join("; "));
  assert.equal(plan.trackedMode, true);
});

test("buildCopyPlan: product-owned code root contents do NOT propagate (ADR-020)", (t) => {
  // A source that is itself a DERIVED product: it has authored real
  // domain/application/repository/UI code under the product-owned code root.
  // `proteus create` FROM it must inherit only the canonical empty
  // scaffolding, and NOTHING of the derived product's own code.
  const src = makeSource(t, { commit: false });

  // synthetic product code (no domain meaning) — must be EXCLUDED whole
  w(src, "product/pilotapp/package.json", `${JSON.stringify({ name: "pilotapp" }, null, 2)}\n`);
  w(src, "product/pilotapp/domain/mission.ts", "export class Mission {}\n");
  w(src, "product/pilotapp/ui/mission-list.tsx", "export default function List() { return null; }\n");
  w(src, "product/notes.md", "# scratch notes\n");
  // an UNRELATED path that merely has `product` as a segment — must NOT be excluded
  w(src, "apps/web/app/product/page.tsx", "export default function P() { return null; }\n");

  sh(src, ["init", "-q", "-b", "main"]);
  sh(src, ["config", "user.email", "t@e.test"]);
  sh(src, ["config", "user.name", "T"]);
  sh(src, ["add", "-A"]);
  sh(src, ["commit", "-q", "-m", "derived product with its own product-owned code"]);

  const git = (args) => {
    try {
      return sh(src, args);
    } catch {
      return null;
    }
  };
  const plan = buildCopyPlan({ source: src, git });
  const rels = new Set(plan.files.map((f) => f.rel));

  // EXCLUDED — the derived product's own code root contents
  for (const gone of [
    "product/pilotapp/package.json",
    "product/pilotapp/domain/mission.ts",
    "product/pilotapp/ui/mission-list.tsx",
    "product/notes.md",
  ]) {
    assert.ok(!rels.has(gone), `must NOT propagate ${gone}`);
  }
  assert.ok(
    ![...rels].some((r) => r.startsWith("product/pilotapp/")),
    "the whole product-owned subdirectory must be dropped",
  );

  // SURVIVES — the canonical empty scaffolding + an unrelated `product`-segment path
  for (const keep of ["product/README.md", "product/.gitkeep", "apps/web/app/product/page.tsx"]) {
    assert.ok(rels.has(keep), `expected to still copy ${keep}`);
  }

  // fail-closed: it was the ADR-020 gate that dropped them, and the run is clean
  const reasons = plan.excludedSummary.map((x) => x.reason).join(" | ");
  assert.match(reasons, /consuming-product owned root/);
  assert.equal(plan.errors.length, 0, plan.errors.join("; "));
  assert.equal(plan.trackedMode, true);
});

test("buildCopyPlan: a tracked file that hits the deny list is a hole error", (t) => {
  const src = makeSource(t, { commit: false });
  w(src, "packages/database/id_rsa", "PRIVATE\n");
  sh(src, ["init", "-q", "-b", "main"]);
  sh(src, ["config", "user.email", "t@e.test"]);
  sh(src, ["config", "user.name", "T"]);
  sh(src, ["add", "-Af"]); // force past .gitignore just in case
  sh(src, ["commit", "-q", "-m", "x"]);
  const git = (a) => {
    try {
      return sh(src, a);
    } catch {
      return null;
    }
  };
  const plan = buildCopyPlan({ source: src, git });
  assert.ok(plan.errors.some((e) => /deny-listed file would be copied/.test(e) && /id_rsa/.test(e)));
});

test("buildCopyPlan: Git-less mode rejects symlinks and relies on deny list", (t) => {
  const src = makeSource(t, { commit: false });
  fs.symlinkSync("/etc/hostname", path.join(src, "packages", "database", "evil-link"));
  const plan = buildCopyPlan({ source: src, git: null });
  assert.equal(plan.trackedMode, false);
  assert.ok(plan.errors.some((e) => /symlink not permitted \(no Git/.test(e) && /evil-link/.test(e)));
});

test("buildCopyPlan: reserved doc prefixes are never inherited", (t) => {
  const src = makeSource(t, { commit: false });
  w(src, "docs/internal/SECRET_ROADMAP.md", "# internal\n");
  w(src, "docs/commercial/PRICING.md", "# $$$\n");
  sh(src, ["init", "-q", "-b", "main"]);
  sh(src, ["config", "user.email", "t@e.test"]);
  sh(src, ["config", "user.name", "T"]);
  sh(src, ["add", "-A"]);
  sh(src, ["commit", "-q", "-m", "x"]);
  const git = (a) => {
    try {
      return sh(src, a);
    } catch {
      return null;
    }
  };
  const plan = buildCopyPlan({ source: src, git });
  const rels = plan.files.map((f) => f.rel);
  assert.ok(!rels.some((r) => r.startsWith("docs/internal/")));
  assert.ok(!rels.some((r) => r.startsWith("docs/commercial/")));
  assert.ok(plan.excludedSummary.some((x) => /reserved doc path/.test(x.reason)));
});

// ---------------------------------------------------------------------------
// provenance (decision 10 / 13)
// ---------------------------------------------------------------------------

test("detectProvenance: commit with no exact tag -> release null, never relabelled", (t) => {
  const src = makeSource(t);
  const git = (a) => {
    try {
      return sh(src, a);
    } catch {
      return null;
    }
  };
  const p = detectProvenance(src, { git });
  assert.equal(p.provenanceSource, "git");
  assert.match(p.proteusCommit, /^[0-9a-f]{40}$/);
  assert.equal(p.proteusRelease, null);
  assert.equal(p.sourceTreeClean, true);
});

test("detectProvenance: exact tag at HEAD -> release set", (t) => {
  const src = makeSource(t);
  sh(src, ["tag", "proteus-v9.9.9"]);
  const git = (a) => {
    try {
      return sh(src, a);
    } catch {
      return null;
    }
  };
  const p = detectProvenance(src, { git });
  assert.equal(p.proteusRelease, "proteus-v9.9.9");
});

test("detectProvenance: no Git -> unknown, nulls", () => {
  const p = detectProvenance("/nowhere", { git: () => null });
  assert.equal(p.provenanceSource, "unknown");
  assert.equal(p.proteusCommit, null);
  assert.equal(p.proteusRelease, null);
  assert.equal(p.sourceTreeClean, null);
});

// ---------------------------------------------------------------------------
// destination safety (mandatory)
// ---------------------------------------------------------------------------

test("resolveDestination: containment + shape protections", (t) => {
  const src = makeSource(t, { commit: false });
  const dp = destParent(t);

  const rel = (destination) => resolveDestination({ source: src, destination }).errors.join("|");

  assert.match(rel(undefined), /destination path is required/);
  assert.match(rel("relative/path"), /absolute/);
  assert.match(rel("/etc/../etc/x/y"), /'\.\.'/);
  assert.match(rel("/"), /system \/ broad path|too shallow/);
  assert.match(rel("/home"), /system \/ broad path|too shallow/);
  assert.match(rel("/onlyone"), /too shallow/);
  assert.match(rel(src), /source tree itself/);
  assert.match(rel(path.join(src, "sub", "proj")), /inside the Proteus source tree/);
  assert.match(rel(path.dirname(src)), /source tree is inside the destination|not empty/);

  // healthy: missing dir under an existing parent
  const good = resolveDestination({ source: src, destination: path.join(dp, "pilotapp") });
  assert.equal(good.errors.length, 0, good.errors.join("|"));
  assert.equal(good.state, "missing");
});

test("resolveDestination: non-empty destination aborts; empty is allowed", (t) => {
  const src = makeSource(t, { commit: false });
  const dp = destParent(t);
  const empty = path.join(dp, "empty");
  fs.mkdirSync(empty);
  assert.equal(resolveDestination({ source: src, destination: empty }).state, "empty");

  const full = path.join(dp, "full");
  fs.mkdirSync(full);
  fs.writeFileSync(path.join(full, "x"), "1");
  const r = resolveDestination({ source: src, destination: full });
  assert.equal(r.state, "non-empty");
  assert.match(r.errors.join("|"), /not empty.*no merge/);
});

test("resolveDestination: a symlinked path component is rejected", (t) => {
  const src = makeSource(t, { commit: false });
  const dp = destParent(t);
  fs.mkdirSync(path.join(dp, "real"));
  fs.symlinkSync(path.join(dp, "real"), path.join(dp, "link"));
  const r = resolveDestination({ source: src, destination: path.join(dp, "link", "proj") });
  assert.match(r.errors.join("|"), /path component is a symlink/);
});

// ---------------------------------------------------------------------------
// runCreate — dry-run, real create, root, git behavior, atomic cleanup
// ---------------------------------------------------------------------------

test("runCreate --dry-run: writes nothing, reports the plan", async (t) => {
  const src = makeSource(t);
  const dp = destParent(t);
  const dest = path.join(dp, "pilotapp");
  const out = sink();
  const code = await runCreate({
    sourceDir: src,
    destination: dest,
    projectName: "PILOTAPP",
    dryRun: true,
    yes: true,
    stdout: out.fn,
    stderr: out.fn,
  });
  assert.equal(code, 0);
  assert.equal(fs.existsSync(dest), false);
  assert.match(out.text(), /DRY RUN/);
  assert.match(out.text(), /\[dry-run] OK — nothing was written/);
});

test("runCreate: real create is atomic, drops no .git, re-identifies package.json, writes provenance", async (t) => {
  const src = makeSource(t);
  addJunk(src);
  const dp = destParent(t);
  const dest = path.join(dp, "pilotapp");
  const out = sink();
  const code = await runCreate({
    sourceDir: src,
    destination: dest,
    projectName: "PILOTAPP",
    yes: true,
    stdout: out.fn,
    stderr: out.fn,
    deps: { now: () => new Date("2026-09-08T00:00:00.000Z") },
  });
  assert.equal(code, 0, out.text());

  assert.equal(fs.existsSync(path.join(dest, ".git")), false, "no .git in the derived project");
  assert.equal(fs.existsSync(path.join(dest, "node_modules")), false);
  assert.equal(fs.existsSync(path.join(dest, ".claude")), false);
  assert.equal(fs.existsSync(path.join(dest, "skills-lock.json")), false);
  assert.equal(fs.existsSync(path.join(dest, "apps/web/.env")), false);
  assert.ok(fs.existsSync(path.join(dest, ".env.example")));
  assert.ok(fs.existsSync(path.join(dest, "docs/adr/ADR-001-monorepo-topology.md")));
  assert.ok(fs.existsSync(path.join(dest, "CLAUDE.md")));
  // self-hosted font files (apps/web/app/fonts) are copied byte-for-byte
  assert.deepEqual(fs.readFileSync(path.join(dest, "apps/web/app/fonts/example-latin-wght-normal.woff2")), FONT_FIXTURE);

  const pkg = JSON.parse(fs.readFileSync(path.join(dest, "package.json"), "utf8"));
  assert.equal(pkg.name, "pilotapp");
  assert.match(pkg.description, /PILOTAPP/);

  const prov = JSON.parse(fs.readFileSync(path.join(dest, "proteus.source.json"), "utf8"));
  assert.equal(prov.kind, "proteus-source-provenance");
  assert.match(prov.proteusCommit, /^[0-9a-f]{40}$/);
  assert.equal(prov.proteusRelease, null);
  assert.equal(prov.provenanceSource, "git");
  assert.equal(prov.projectSlug, "pilotapp");
  assert.equal(prov.templateManifestVersion, "1");
  assert.equal(prov.createdAt, "2026-09-08T00:00:00.000Z");

  // no temp dir left behind
  assert.deepEqual(
    fs.readdirSync(dp).filter((n) => n.includes(".proteus-create-")),
    [],
  );
});

test("runCreate: copies COMMITTED bytes, not the dirty working tree", async (t) => {
  const src = makeSource(t);
  fs.writeFileSync(path.join(src, "README.md"), "# LOCAL UNCOMMITTED EDIT\n");
  const dp = destParent(t);
  const dest = path.join(dp, "proj");
  const out = sink();
  const code = await runCreate({
    sourceDir: src,
    destination: dest,
    projectSlug: "proj",
    yes: true,
    allowDirty: true,
    stdout: out.fn,
    stderr: out.fn,
  });
  assert.equal(code, 0, out.text());
  assert.equal(fs.readFileSync(path.join(dest, "README.md"), "utf8"), "# proteus\n");
  assert.match(out.text(), /uncommitted change\(s\) are NOT included/);
});

test("runCreate: dirty source without --allow-dirty is blocked", async (t) => {
  const src = makeSource(t);
  fs.writeFileSync(path.join(src, "README.md"), "# dirty\n");
  const dp = destParent(t);
  const out = sink();
  const code = await runCreate({
    sourceDir: src,
    destination: path.join(dp, "proj"),
    projectSlug: "proj",
    yes: true,
    stdout: out.fn,
    stderr: out.fn,
  });
  assert.equal(code, 1);
  assert.match(out.text(), /working tree is not clean/);
  assert.equal(fs.existsSync(path.join(dp, "proj")), false);
});

test("runCreate: running as root warns and never chowns", async (t) => {
  const src = makeSource(t);
  const dp = destParent(t);
  const dest = path.join(dp, "proj");
  const out = sink();
  const code = await runCreate({
    sourceDir: src,
    destination: dest,
    projectSlug: "proj",
    yes: true,
    stdout: out.fn,
    stderr: out.fn,
    deps: { getuid: () => 0 },
  });
  assert.equal(code, 0, out.text());
  assert.match(out.text(), /WARNING: running as root/);
  assert.match(out.text(), /does NOT change ownership/);
});

test("runCreate: --non-interactive without --yes refuses", async (t) => {
  const src = makeSource(t);
  const dp = destParent(t);
  const out = sink();
  const code = await runCreate({
    sourceDir: src,
    destination: path.join(dp, "proj"),
    projectSlug: "proj",
    nonInteractive: true,
    stdout: out.fn,
    stderr: out.fn,
  });
  assert.equal(code, 1);
  assert.match(out.text(), /refusing to create without --yes/);
});

test("runCreate: interactive decline writes nothing", async (t) => {
  const src = makeSource(t);
  const dp = destParent(t);
  const dest = path.join(dp, "proj");
  const out = sink();
  const code = await runCreate({
    sourceDir: src,
    destination: dest,
    projectSlug: "proj",
    stdout: out.fn,
    stderr: out.fn,
    confirm: async () => false,
  });
  assert.equal(code, 1);
  assert.equal(fs.existsSync(dest), false);
  assert.match(out.text(), /cancelled — nothing was written/);
});

test("runCreate: a copy failure cleans up the temp dir and leaves no destination", async (t) => {
  const src = makeSource(t);
  const dp = destParent(t);
  const dest = path.join(dp, "proj");
  const out = sink();

  let writes = 0;
  const realFs = fs;
  const brokenFs = new Proxy(realFs, {
    get(target, prop) {
      if (prop === "writeFileSync") {
        return (...args) => {
          if (++writes === 5) throw new Error("disk full (injected)");
          return target.writeFileSync(...args);
        };
      }
      return target[prop];
    },
  });

  const code = await runCreate({
    sourceDir: src,
    destination: dest,
    projectSlug: "proj",
    yes: true,
    stdout: out.fn,
    stderr: out.fn,
    deps: { fs: brokenFs },
  });
  assert.equal(code, 1);
  assert.match(out.text(), /FAILED during copy/);
  assert.equal(fs.existsSync(dest), false, "destination must not exist after a failed copy");
  assert.deepEqual(
    fs.readdirSync(dp).filter((n) => n.includes(".proteus-create-")),
    [],
    "temp dir must be removed",
  );
});

test("runCreate --json: machine-readable, no writes on dry-run", async (t) => {
  const src = makeSource(t);
  const dp = destParent(t);
  const out = sink();
  const code = await runCreate({
    sourceDir: src,
    destination: path.join(dp, "proj"),
    projectSlug: "proj",
    dryRun: true,
    json: true,
    yes: true,
    stdout: out.fn,
    stderr: out.fn,
  });
  assert.equal(code, 0);
  const parsed = JSON.parse(out.text());
  assert.equal(parsed.tool, "proteus create");
  assert.equal(parsed.identity.projectSlug, "proj");
  assert.equal(parsed.provenance.provenanceSource, "git");
  assert.ok(parsed.wouldCopy.fileCount > 5);
});

// ---------------------------------------------------------------------------
// boundary: create pulls in no DB / network / installer code
// ---------------------------------------------------------------------------

test("create core + bootstrap import only node:* and each other (no DB/network/pg)", () => {
  for (const f of ["create-core.mjs", "create.mjs", "template-manifest.mjs"]) {
    const text = fs.readFileSync(path.join(PKG_ROOT, f), "utf8");
    const imports = [...text.matchAll(/^\s*import[^;]*?from\s+["']([^"']+)["']/gm)].map((m) => m[1]);
    for (const spec of imports) {
      const ok =
        spec.startsWith("node:") ||
        spec === "./template-manifest.mjs" ||
        spec === "./create-core.mjs";
      assert.ok(ok, `${f} imports disallowed module: ${spec}`);
    }
    assert.doesNotMatch(text, /@proteus\/database|\bpg\b|node:net|node:http|node:https|node:dgram/);
  }
});

test("no chown / setuid anywhere in the create implementation", () => {
  for (const f of ["create-core.mjs", "create.mjs", "template-manifest.mjs", "src/create.ts"]) {
    const text = fs.readFileSync(path.join(PKG_ROOT, f), "utf8");
    assert.doesNotMatch(text, /chownSync?\s*\(|\.chown\s*\(/);
    assert.doesNotMatch(text, /process\.set[ug]id|process\.seteuid|setgroups/);
    // no Git WRITE subcommand passed as an argument anywhere in the implementation
    assert.doesNotMatch(text, /["'](init|commit|add|rm|reset|checkout|clean|push|merge|rebase|stash)["']/);
  }
});

test("findProteusRoot walks up to the real repo root", () => {
  assert.equal(findProteusRoot(HERE), REPO_ROOT);
});

test("ROOT_CREATE_WARNING is present and mentions ownership + no chown", () => {
  assert.match(ROOT_CREATE_WARNING, /root/);
  assert.match(ROOT_CREATE_WARNING, /ownership/);
  assert.match(ROOT_CREATE_WARNING, /does NOT change ownership/);
});
