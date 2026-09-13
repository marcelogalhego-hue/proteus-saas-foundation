/**
 * Project Initialization Foundation v1 (ADR-017) — the SHARED create core.
 *
 * `proteus create <destination>` produces a clean, independent Proteus-derived
 * product source tree from an authorized Proteus source. This module holds ALL
 * of the security / path / copy / provenance logic. Both entrypoints use it and
 * neither duplicates it:
 *
 *   - `tooling/installer/create.mjs`   — the zero-dependency bootstrap (runs on a
 *                                        pristine checkout: no pnpm install / build)
 *   - `tooling/installer/src/create.ts` — the `proteus create` subcommand of the
 *                                        installed `proteus` CLI
 *
 * It imports ONLY `node:*` and the sibling `./template-manifest.mjs` so it can
 * load with nothing installed. It performs NO Git writes, opens NO network or
 * database connection, and NEVER runs `pnpm install` / the installer.
 *
 * FAIL CLOSED: an unknown root path is not copied; a deny-listed file that
 * slipped past the segment gates ABORTS; when Git is present every copied file
 * must be tracked at HEAD and its COMMITTED bytes are what get written (an
 * uncommitted local edit is never silently included); symlinks are rejected.
 */

import { execFileSync } from "node:child_process";
import * as nodeFs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

import { TEMPLATE_MANIFEST, TEMPLATE_MANIFEST_VERSION } from "./template-manifest.mjs";

export { TEMPLATE_MANIFEST, TEMPLATE_MANIFEST_VERSION };

export const CREATE_TOOL_ID = "proteus create";

export const ROOT_CREATE_WARNING =
  "running as root. Ownership of the new project directory will be root, but the application will " +
  "almost certainly run as a DIFFERENT Linux user. Verify and correct ownership " +
  "(e.g. `chown -R <app-user>:<app-group> <destination>`) BEFORE running `pnpm install` or " +
  "`pnpm proteus install`. Project Initialization does NOT change ownership (`--app-user` is PLANNED / backlog).";

const SEP = path.sep;

const DANGEROUS_DESTS = new Set([
  "/", "/root", "/home", "/etc", "/var", "/usr", "/usr/local", "/bin", "/sbin",
  "/lib", "/lib64", "/boot", "/opt", "/tmp", "/srv", "/mnt", "/media", "/dev",
  "/proc", "/sys", "/run",
]);

// ---------------------------------------------------------------------------
// small pure helpers
// ---------------------------------------------------------------------------

/** Defensive credential-URL scrub for any line we print (there should be none). */
export function scrub(input) {
  return String(input).replace(
    /\b([a-z][a-z0-9+.-]*:\/\/)[^\s/:@]+:[^\s/@]+@/gi,
    (_m, scheme) => `${scheme}<redacted>:<redacted>@`,
  );
}

/** `*`-only glob -> anchored RegExp against a basename (case-sensitive). */
export function globToRegExp(glob) {
  const rx = glob.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, ".*");
  return new RegExp(`^${rx}$`);
}

/** Lowercase / hyphenate into a candidate package slug, or `null` if nothing usable. */
export function slugify(raw) {
  const s = String(raw || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");
  return validateSlug(s);
}

/** `^[a-z]([a-z0-9-]{0,61}[a-z0-9])?$` — returns the slug or `null`. */
export function validateSlug(s) {
  return typeof s === "string" && /^[a-z](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(s) ? s : null;
}

function gitModeToPerm(mode) {
  if (mode === "100755") return 0o755;
  if (mode === "100644") return 0o644;
  return null;
}

// ---------------------------------------------------------------------------
// real Git seams (read-only)
// ---------------------------------------------------------------------------

function makeRealGit(sourceDir) {
  return (args) => {
    try {
      return execFileSync("git", args, {
        cwd: sourceDir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "ignore"],
        maxBuffer: 64 * 1024 * 1024,
      });
    } catch {
      return null;
    }
  };
}

function makeRealGitBlob(sourceDir) {
  return (sha) => {
    try {
      return execFileSync("git", ["cat-file", "blob", sha], {
        cwd: sourceDir,
        stdio: ["ignore", "pipe", "ignore"],
        maxBuffer: 256 * 1024 * 1024,
      });
    } catch {
      return null;
    }
  };
}

// ---------------------------------------------------------------------------
// source location
// ---------------------------------------------------------------------------

/** Walk up from `startDir` to the Proteus repo root. Throws if not found. */
export function findProteusRoot(startDir, fs = nodeFs) {
  let dir = path.resolve(startDir || ".");
  for (;;) {
    const ok =
      fs.existsSync(path.join(dir, "pnpm-workspace.yaml")) &&
      fs.existsSync(path.join(dir, "package.json")) &&
      fs.existsSync(path.join(dir, "tooling", "installer"));
    if (ok) return dir;
    const parent = path.dirname(dir);
    if (parent === dir) {
      throw new Error(
        `no Proteus source tree found at or above ${startDir} ` +
          `(need pnpm-workspace.yaml + package.json + tooling/installer/)`,
      );
    }
    dir = parent;
  }
}

// ---------------------------------------------------------------------------
// provenance (live, read-only Git)
// ---------------------------------------------------------------------------

/**
 * Source-level provenance. Git-backed: exact full HEAD SHA; the release tag ONLY
 * when HEAD is exactly that tag, else `null`; a descriptive ref label; whether
 * the working tree is clean. No Git → everything `null` / `"unknown"`.
 */
export function detectProvenance(source, opts = {}) {
  const g = opts.git ?? makeRealGit(source);
  const head = (g(["rev-parse", "HEAD"]) || "").trim();
  if (!/^[0-9a-f]{40}$/.test(head)) {
    return {
      proteusCommit: null,
      proteusRelease: null,
      proteusRef: null,
      provenanceSource: "unknown",
      sourceTreeClean: null,
      dirtyEntries: [],
    };
  }
  const exact = (g(["describe", "--tags", "--exact-match", "HEAD"]) || "").trim();
  const ref = (g(["describe", "--tags", "--always", "--dirty"]) || "").trim() || null;
  const statusRaw = g(["status", "--porcelain"]);
  const dirtyEntries =
    statusRaw == null ? [] : statusRaw.split("\n").map((l) => l.replace(/\s+$/, "")).filter(Boolean);
  return {
    proteusCommit: head,
    proteusRelease: exact && /^[\w][\w./-]*$/.test(exact) ? exact : null,
    proteusRef: ref,
    provenanceSource: "git",
    sourceTreeClean: statusRaw == null ? null : dirtyEntries.length === 0,
    dirtyEntries,
  };
}

// ---------------------------------------------------------------------------
// copy plan (the fail-closed allowlist walk)
// ---------------------------------------------------------------------------

/**
 * Walk the source tree and classify every entry against the manifest gates.
 * `git` is a read-only runner when the source is a Git repo (enables the
 * tracked-file gate + committed-bytes copy), or `null`.
 */
export function buildCopyPlan({ source, git = null, fs = nodeFs }) {
  const m = TEMPLATE_MANIFEST;
  const roots = new Set(m.roots);
  const rootFilesAllow = new Set(m.files);
  const excludeSegments = new Set(m.excludeSegments);
  const excludeExact = new Set(m.excludeExactBasenames);
  const allowBasenames = new Set(m.allowBasenames);
  const denyRegexes = m.denyBasenameGlobs.map(globToRegExp);
  const warnAllowExt = new Set(m.warnAllowExtensions);
  const productMigrationDirRe = m.productPersistence
    ? new RegExp(m.productPersistence.productMigrationDirPattern)
    : /^$/;

  // tracked map: rel -> { mode, sha } (files only), or null when Git-less
  let tracked = null;
  if (git) {
    const staged = git(["ls-files", "--stage", "-z"]);
    if (staged != null) {
      tracked = new Map();
      for (const rec of staged.split("\0")) {
        if (!rec) continue;
        const tab = rec.indexOf("\t");
        if (tab < 0) continue;
        const [mode, sha] = rec.slice(0, tab).split(/\s+/);
        tracked.set(rec.slice(tab + 1), { mode, sha });
      }
    }
  }

  const files = [];
  const rootFiles = [];
  const rootCounts = {};
  const warnings = [];
  const errors = [];
  const excluded = new Map(); // reason -> { count, examples[] }
  let byteEstimate = 0;

  const note = (reason, rel) => {
    const e = excluded.get(reason) ?? { count: 0, examples: [] };
    e.count += 1;
    if (e.examples.length < 6) e.examples.push(rel);
    excluded.set(reason, e);
  };

  const walk = (relDir) => {
    const absDir = relDir ? path.join(source, relDir) : source;
    let entries;
    try {
      entries = fs.readdirSync(absDir, { withFileTypes: true });
    } catch (e) {
      errors.push(`cannot read ${relDir || "."}: ${e.message}`);
      return;
    }
    for (const ent of entries) {
      const name = ent.name;
      const rel = relDir ? `${relDir}/${name}` : name;
      const segs = rel.split("/");
      const depth = segs.length;

      // gate 2a — excluded path segment (any depth)
      if (segs.some((s) => excludeSegments.has(s))) {
        note(`excluded path (${segs.find((s) => excludeSegments.has(s))})`, rel);
        continue;
      }
      // gate 2b — excluded exact basename
      if (excludeExact.has(name)) {
        note("excluded file (local tooling state)", rel);
        continue;
      }
      // gate 2c — reserved documentation prefix
      if (m.reservedDocPrefixes.some((p) => `${rel}/`.startsWith(p) || rel.startsWith(p))) {
        note("reserved doc path (maintainer/commercial-only)", rel);
        continue;
      }
      // gate 2d — consuming-product PERSISTENCE artifacts (ADR-018). When
      // `proteus create` runs FROM a derived product, that product's own
      // tenant-owned models (under the product schema area) and its own
      // `_product_` migrations must NOT propagate into the next product. Only
      // the canonical empty scaffolding survives. Fail-closed; a clean Proteus
      // source ships none of these so it is unaffected.
      const pp = m.productPersistence;
      if (pp) {
        if (rel.startsWith(pp.schemaProductPrefix) && !pp.schemaProductKeepBasenames.includes(name)) {
          if (ent.isDirectory()) {
            // a product-authored SUBDIRECTORY of the schema/product area:
            // nothing inside it may be inherited.
            note("consuming-product schema model dir (ADR-018 — not inherited)", rel);
            continue;
          }
          note("consuming-product schema model (ADR-018 — not inherited)", rel);
          continue;
        }
        if (rel.startsWith(pp.migrationsPrefix)) {
          const migDir = rel.slice(pp.migrationsPrefix.length).split("/")[0];
          if (productMigrationDirRe.test(migDir)) {
            note("consuming-product migration (ADR-018 `_product_` — not inherited)", rel);
            continue;
          }
        }
      }
      // gate 2e — product-owned code root (ADR-020, Product-Owned Code Root
      // v1). When `proteus create` runs FROM a derived product, everything
      // that product authored under `product/` (its own domain/application/
      // repository/UI code) must NOT propagate into the next product. Only
      // the canonical empty scaffolding survives. Fail-closed; a clean
      // Proteus source ships none of these so it is unaffected. `product` as
      // a path segment ELSEWHERE (e.g. `apps/web/app/product/`) is untouched
      // — only a path actually rooted at `product/` matches.
      const por = m.productOwnedRoot;
      if (por && rel.startsWith(por.prefix) && !por.keepBasenames.includes(name)) {
        note("consuming-product owned root (ADR-020 — not inherited)", rel);
        continue;
      }
      // gate 1 — manifest allowlist (depth-1 only; deeper paths already inside an allowed root)
      if (depth === 1 && !roots.has(name) && !rootFilesAllow.has(name)) {
        note("not in template manifest", rel);
        continue;
      }

      // symlink — never followed. With Git, an untracked symlink is simply
      // skipped (it would not be copied anyway) and a TRACKED symlink is
      // rejected in gate 4 (mode 120000). Without Git we cannot verify, so any
      // symlink under an allowed root fails the run closed.
      if (ent.isSymbolicLink()) {
        if (tracked === null) errors.push(`symlink not permitted (no Git to verify it): ${rel}`);
        else note("symlink, not tracked (skipped)", rel);
        continue;
      }

      if (ent.isDirectory()) {
        walk(rel);
        continue;
      }
      if (!ent.isFile()) {
        note("special file (not a regular file)", rel);
        continue;
      }

      // gate 4 — tracked-at-HEAD (when Git is available). An untracked file is
      // simply not copied (expected for gitignored .env / build output); it is
      // NOT a manifest hole. Submodule / index-symlink entries ARE errors.
      let mode = null;
      let sha = null;
      if (tracked) {
        const t = tracked.get(rel);
        if (!t) {
          note("not tracked at HEAD (skipped)", rel);
          continue;
        }
        if (t.mode === "160000") {
          errors.push(`git submodule is not supported by create v1: ${rel}`);
          continue;
        }
        if (t.mode === "120000") {
          errors.push(`symlink recorded in the index is not permitted: ${rel}`);
          continue;
        }
        mode = gitModeToPerm(t.mode);
        sha = t.sha;
      }

      // gate 3 — deny / warn basenames. Only reached for a file that WOULD be
      // copied (tracked, or Git-less). A deny hit here means the segment gates
      // missed something that would otherwise ship — fail closed.
      if (!allowBasenames.has(name)) {
        if (denyRegexes.some((rx) => rx.test(name))) {
          errors.push(`deny-listed file would be copied — exclusion-gate hole: ${rel}`);
          continue;
        }
        const lower = name.toLowerCase();
        const ext = path.extname(name).toLowerCase();
        if (m.warnSubstrings.some((s) => lower.includes(s)) && !warnAllowExt.has(ext)) {
          warnings.push(`suspicious filename (copied anyway — review): ${rel}`);
        }
      }

      let size = 0;
      try {
        size = fs.statSync(path.join(source, rel)).size;
      } catch {
        /* estimate only */
      }
      byteEstimate += size;
      files.push({ rel, mode, sha });
      if (depth === 1) rootFiles.push(rel);
      else {
        const top = segs[0];
        rootCounts[top] = (rootCounts[top] ?? 0) + 1;
      }
    }
  };

  walk("");

  // manifest hygiene: a listed root file that the source does not have
  for (const f of m.files) {
    if (f === "proteus.template.json") continue; // may be uncommitted in this very repo
    if (!fs.existsSync(path.join(source, f))) {
      warnings.push(`template manifest lists "${f}" but the source has none`);
    }
  }

  const excludedSummary = [...excluded.entries()]
    .map(([reason, v]) => ({ reason, count: v.count, examples: v.examples }))
    .sort((a, b) => b.count - a.count);

  return {
    files,
    rootFiles: rootFiles.sort(),
    rootCounts,
    warnings,
    errors,
    excludedSummary,
    byteEstimate,
    trackedMode: tracked != null,
  };
}

// ---------------------------------------------------------------------------
// destination safety
// ---------------------------------------------------------------------------

function realpathDeepest(p, fs) {
  let cur = path.resolve(p);
  const tail = [];
  for (;;) {
    if (fs.existsSync(cur)) {
      try {
        return path.join(fs.realpathSync(cur), ...tail);
      } catch {
        return path.join(cur, ...tail);
      }
    }
    const parent = path.dirname(cur);
    if (parent === cur) return path.join(cur, ...tail);
    tail.unshift(path.basename(cur));
    cur = parent;
  }
}

/** Validate a destination path and classify its state. Never mutates anything. */
export function resolveDestination({ source, destination, fs = nodeFs }) {
  const errors = [];
  if (!destination || !String(destination).trim()) {
    return { dest: null, state: "invalid", errors: ["a destination path is required"] };
  }
  const raw = String(destination);
  if (/(^|[\\/])\.\.([\\/]|$)/.test(raw)) errors.push("destination must not contain '..' segments");
  if (!path.isAbsolute(raw)) errors.push("destination must be an absolute path");

  const dest = path.resolve(raw);
  const depth = dest.split(SEP).filter(Boolean).length;

  if (DANGEROUS_DESTS.has(dest)) errors.push(`refusing to create in a system / broad path: ${dest}`);
  if (depth < 2) errors.push(`destination is too shallow (needs to be nested at least two levels): ${dest}`);
  if (dest === os.homedir()) errors.push("refusing to use the home directory itself as the destination");

  // symlink components (existing ones)
  {
    let cur = dest;
    const chain = [];
    for (;;) {
      chain.unshift(cur);
      const parent = path.dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
    for (const c of chain) {
      if (!fs.existsSync(c)) continue;
      try {
        if (fs.lstatSync(c).isSymbolicLink()) errors.push(`path component is a symlink: ${c}`);
      } catch {
        /* ignore */
      }
    }
  }

  const parent = path.dirname(dest);
  if (!fs.existsSync(parent)) errors.push(`parent directory does not exist: ${parent}`);
  else {
    try {
      if (!fs.statSync(parent).isDirectory()) errors.push(`parent path is not a directory: ${parent}`);
    } catch {
      /* covered above */
    }
  }

  // containment (resolve what exists)
  let srcReal = source;
  try {
    srcReal = fs.realpathSync(source);
  } catch {
    /* use as-is */
  }
  const destReal = realpathDeepest(dest, fs);
  if (destReal === srcReal) errors.push("destination is the Proteus source tree itself");
  else if (`${destReal}${SEP}`.startsWith(`${srcReal}${SEP}`))
    errors.push("destination is inside the Proteus source tree");
  else if (`${srcReal}${SEP}`.startsWith(`${destReal}${SEP}`))
    errors.push("the Proteus source tree is inside the destination");

  // state
  let state = "missing";
  if (fs.existsSync(dest)) {
    let st;
    try {
      st = fs.statSync(dest);
    } catch {
      st = null;
    }
    if (!st || !st.isDirectory()) {
      errors.push("destination exists and is not a directory");
      state = "invalid";
    } else {
      let kids = [];
      try {
        kids = fs.readdirSync(dest);
      } catch {
        /* ignore */
      }
      if (kids.length === 0) state = "empty";
      else {
        state = "non-empty";
        errors.push("destination exists and is not empty (create v1 has no merge / overwrite / --force)");
      }
    }
  }

  return { dest, destReal, state, errors };
}

// ---------------------------------------------------------------------------
// execute (atomic: temp sibling dir -> rename; cleanup on any failure)
// ---------------------------------------------------------------------------

export function executeCreate({ source, dest, destState, plan, provenance, identity, gitBlob, fs = nodeFs, now = () => new Date() }) {
  const blob = gitBlob ?? makeRealGitBlob(source);
  const tmp = path.join(path.dirname(dest), `.${path.basename(dest)}.proteus-create-${process.pid}-${Date.now()}.tmp`);
  fs.mkdirSync(tmp, { recursive: false });
  try {
    for (const f of plan.files) {
      const target = path.join(tmp, f.rel);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      let buf;
      if (f.sha) {
        buf = blob(f.sha);
        if (buf == null) throw new Error(`git cat-file blob failed for ${f.rel}`);
      } else {
        buf = fs.readFileSync(path.join(source, f.rel));
      }
      fs.writeFileSync(target, buf);
      let mode = f.mode;
      if (mode == null) {
        try {
          mode = fs.lstatSync(path.join(source, f.rel)).mode & 0o777;
        } catch {
          mode = 0o644;
        }
      }
      fs.chmodSync(target, mode);
    }

    // re-identify the root package.json (name -> slug; optional description)
    const pkgPath = path.join(tmp, "package.json");
    const pkg = JSON.parse(fs.readFileSync(pkgPath, "utf8"));
    pkg.name = identity.slug;
    if (identity.name) pkg.description = `${identity.name} — built on the Proteus SaaS Foundation`;
    fs.writeFileSync(pkgPath, `${JSON.stringify(pkg, null, 2)}\n`);

    // installer version, read from the source (no duplicated constant)
    let installerVersion = "0.0.0";
    try {
      installerVersion = JSON.parse(
        fs.readFileSync(path.join(source, "tooling", "installer", "package.json"), "utf8"),
      ).version;
    } catch {
      /* best effort */
    }

    const sourceJson = {
      kind: "proteus-source-provenance",
      schemaVersion: 1,
      proteusCommit: provenance.proteusCommit,
      proteusRelease: provenance.proteusRelease,
      proteusRef: provenance.proteusRef,
      provenanceSource: provenance.provenanceSource,
      sourceTreeClean: provenance.sourceTreeClean,
      templateManifestVersion: TEMPLATE_MANIFEST_VERSION,
      createdAt: now().toISOString(),
      createdBy: `${CREATE_TOOL_ID} (@proteus/installer ${installerVersion})`,
      node: process.version,
      projectName: identity.name ?? null,
      projectSlug: identity.slug,
    };
    fs.writeFileSync(path.join(tmp, "proteus.source.json"), `${JSON.stringify(sourceJson, null, 2)}\n`);

    // atomic publish
    try {
      fs.renameSync(tmp, dest);
    } catch (e) {
      if (destState === "empty" && ["ENOTEMPTY", "EEXIST", "EISDIR"].includes(e.code)) {
        fs.rmdirSync(dest);
        fs.renameSync(tmp, dest);
      } else {
        throw e;
      }
    }

    return { fileCount: plan.files.length, sourceJson };
  } catch (e) {
    try {
      fs.rmSync(tmp, { recursive: true, force: true });
    } catch {
      /* ignore cleanup failure */
    }
    throw e;
  }
}

// ---------------------------------------------------------------------------
// text report
// ---------------------------------------------------------------------------

function renderText(r, out) {
  out(`${r.dryRun ? "DRY RUN — " : ""}proteus create`);
  out("");
  out(`  source        ${r.source}`);
  out(`  destination   ${r.destination ?? "(none)"}  [${r.destinationState}]`);
  out(`  project       name="${r.identity.projectName ?? "(none)"}"  slug="${r.identity.projectSlug ?? "(unresolved)"}"`);
  out(
    `  provenance    ${r.provenance.provenanceSource}` +
      (r.provenance.proteusCommit ? `  commit ${r.provenance.proteusCommit}` : "") +
      `  release ${r.provenance.proteusRelease ?? "null"}` +
      (r.provenance.proteusRef ? `  ref ${r.provenance.proteusRef}` : "") +
      (r.provenance.sourceTreeClean === false ? "  (working tree DIRTY)" : ""),
  );
  out(`  manifest      v${r.manifestVersion}   tracked-source enforced: ${r.wouldCopy.trackedSourceEnforced}`);
  out("");
  out(`  would copy    ${r.wouldCopy.fileCount} files  (~${Math.round(r.wouldCopy.approxBytes / 1024)} KiB)`);
  for (const root of Object.keys(r.wouldCopy.roots).sort()) out(`                  ${root}/  ${r.wouldCopy.roots[root]} files`);
  if (r.wouldCopy.rootFiles.length) out(`                  root files: ${r.wouldCopy.rootFiles.join(", ")}`);
  out("");
  out("  excluded");
  for (const x of r.excluded) out(`                  ${x.reason}  ×${x.count}   e.g. ${x.examples.slice(0, 3).join(", ")}`);
  if (r.warnings.length) {
    out("");
    out("  warnings");
    for (const w of r.warnings) out(`                  ! ${w}`);
  }
  if (r.runningAsRoot) {
    out("");
    out(`  WARNING: ${ROOT_CREATE_WARNING}`);
  }
  if (r.errors.length) {
    out("");
    out("  errors");
    for (const e of r.errors) out(`                  ✗ ${e}`);
  }
  if (r.nextSteps.length && !r.errors.length) {
    out("");
    out("  next steps");
    for (const s of r.nextSteps) out(`                  ${s}`);
  }
}

// ---------------------------------------------------------------------------
// orchestrator — the single entrypoint both surfaces call
// ---------------------------------------------------------------------------

export async function runCreate(opts) {
  const {
    sourceDir = process.cwd(),
    destination,
    projectName,
    projectSlug,
    dryRun = false,
    json = false,
    yes = false,
    nonInteractive = false,
    allowDirty = false,
    stdout = (l) => process.stdout.write(`${l}\n`),
    stderr = (l) => process.stderr.write(`${l}\n`),
    confirm = async () => false,
    deps = {},
  } = opts;

  const fs = deps.fs ?? nodeFs;
  const now = deps.now ?? (() => new Date());
  const getuid = deps.getuid ?? (() => (typeof process.getuid === "function" ? process.getuid() : undefined));
  const asRoot = getuid() === 0;
  const out = (l = "") => stdout(scrub(String(l)));
  const errout = (l = "") => stderr(scrub(String(l)));

  let source;
  try {
    source = findProteusRoot(sourceDir, fs);
  } catch (e) {
    errout(`error: ${e.message}`);
    return 1;
  }

  const git = deps.git ?? makeRealGit(source);
  const gitBlob = deps.gitBlob ?? makeRealGitBlob(source);
  const gitAvailable = git(["rev-parse", "--is-inside-work-tree"]) != null;

  const provenance = detectProvenance(source, { git });
  const destRes = resolveDestination({ source, destination, fs });

  // identity
  const identityErrors = [];
  let slug = null;
  if (projectSlug) {
    slug = validateSlug(projectSlug);
    if (!slug) identityErrors.push(`--slug "${projectSlug}" is not a valid package slug (^[a-z][a-z0-9-]{0,61}[a-z0-9]$)`);
  } else {
    slug = slugify(projectName || (destRes.dest ? path.basename(destRes.dest) : ""));
    if (!slug) identityErrors.push("could not derive a project slug — pass --slug or --name");
  }
  const identity = { slug, name: projectName ?? null };

  const plan = buildCopyPlan({ source, git: gitAvailable ? git : null, fs });

  const report = {
    tool: CREATE_TOOL_ID,
    source,
    destination: destRes.dest ?? (destination ?? null),
    destinationState: destRes.state,
    dryRun,
    runningAsRoot: asRoot,
    provenance,
    identity: { projectName: identity.name, projectSlug: identity.slug },
    manifestVersion: TEMPLATE_MANIFEST_VERSION,
    wouldCopy: {
      fileCount: plan.files.length,
      approxBytes: plan.byteEstimate,
      roots: plan.rootCounts,
      rootFiles: plan.rootFiles,
      trackedSourceEnforced: plan.trackedMode,
    },
    excluded: plan.excludedSummary,
    warnings: [...plan.warnings],
    errors: [...destRes.errors, ...identityErrors, ...plan.errors],
    nextSteps: destRes.dest
      ? [
          `cd ${destRes.dest}`,
          ...(asRoot ? [`# first: chown -R <app-user>:<app-group> ${destRes.dest}`] : []),
          "pnpm install",
          "pnpm proteus install --dry-run",
          "pnpm proteus install",
        ]
      : [],
  };

  const dirty = provenance.provenanceSource === "git" && provenance.sourceTreeClean === false;
  if (dirty && !allowDirty) {
    report.warnings.push(
      `the Proteus source has ${provenance.dirtyEntries.length} uncommitted change(s); ` +
        "create copies COMMITTED content (HEAD) only, so those changes will NOT be included. " +
        "Commit them, or pass --allow-dirty to proceed anyway.",
    );
    report.errors.push("source working tree is not clean (pass --allow-dirty to proceed)");
  } else if (dirty && allowDirty) {
    report.warnings.push(
      `--allow-dirty: proceeding from a dirty source; ${provenance.dirtyEntries.length} uncommitted change(s) ` +
        "are NOT included (committed HEAD content is copied).",
    );
  }
  if (!gitAvailable) {
    report.warnings.push(
      "source is not a Git repository — provenance is 'unknown' and the tracked-file cross-check is skipped; " +
        "relying on the template manifest + exclusion gates only.",
    );
  }

  if (json) out(JSON.stringify(report, null, 2));
  else renderText(report, out);

  const blocked = report.errors.length > 0;

  if (dryRun) {
    if (!json) out(blocked ? "\n[dry-run] blocked — resolve the errors above. Nothing was written." : "\n[dry-run] OK — nothing was written.");
    return blocked ? 1 : 0;
  }
  if (blocked) {
    if (!json) errout("\naborted — see errors above. Nothing was written.");
    return 1;
  }

  if (!yes) {
    if (nonInteractive) {
      errout("refusing to create without --yes in --non-interactive mode.");
      return 1;
    }
    const ok = await confirm(`Create project "${identity.slug}" at ${destRes.dest}?`);
    if (!ok) {
      out("cancelled — nothing was written.");
      return 1;
    }
  }

  try {
    const res = executeCreate({
      source,
      dest: destRes.dest,
      destState: destRes.state,
      plan,
      provenance,
      identity,
      gitBlob,
      fs,
      now,
    });
    if (json) {
      out(JSON.stringify({ ok: true, created: destRes.dest, fileCount: res.fileCount, provenance, identity: report.identity }, null, 2));
    } else {
      out(`\ncreated ${res.fileCount} files at ${destRes.dest}`);
      out(
        `wrote proteus.source.json (${provenance.provenanceSource}` +
          `${provenance.proteusCommit ? `, commit ${provenance.proteusCommit}` : ""}` +
          `${provenance.proteusRelease ? `, release ${provenance.proteusRelease}` : ", release null"})`,
      );
      out(`set root package.json "name" -> "${identity.slug}"`);
      out("NO .git was created; run `git init` yourself when ready.");
      if (asRoot) out(`\nWARNING: ${ROOT_CREATE_WARNING}`);
      out("\nNext steps:");
      for (const s of report.nextSteps) out(`  ${s}`);
    }
    return 0;
  } catch (e) {
    errout(`\nFAILED during copy: ${scrub(e.message)}`);
    errout("the partial copy was removed; the destination was not created or modified.");
    return 1;
  }
}
