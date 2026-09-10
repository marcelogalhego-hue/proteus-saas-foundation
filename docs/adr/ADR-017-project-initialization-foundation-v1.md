# ADR-017 — Project Initialization Foundation v1

Status: ACCEPTED
Date: 2026-09-08

## Context

ADR-016 (Install / Bootstrap Foundation v1) starts at "the Proteus-derived
application source tree already exists". Preparing a pilot product — the first real
consuming product — exposed the missing step **before** that:

> **How does a new product project safely start from Proteus?**

A licensed Proteus user has an *authorized* copy of the private Proteus source
(GitHub private-repo access, a private artifact, or another licensed delivery
mechanism — out of scope here). They need a deterministic, safe way to turn that
into a **clean, independent product source tree** that is ready for
`pnpm install` and then `pnpm proteus install`, without inheriting Proteus's Git
history, secrets, build output, caches, or local tooling state.

This foundation is **not** a VPS provisioner, a Git host integration, a license
server, or an upstream-sync / upgrade engine.

## Decision

### 1. Capability + placement — `proteus create`, in `tooling/installer`

A new subcommand of the one `proteus` lifecycle CLI (ADR-016 §1):

```
proteus create <destination> [--name … --slug … --source … --allow-dirty --dry-run --yes --json]
```

It joins `install` / `doctor` / `permissions:sync` / `tenant:bootstrap` in
`@proteus/installer` (`tooling/`, ADR-001's operator bucket). It is **never** a
runtime dependency of `apps/web` or any feature package. `create` operates on
the **filesystem and read-only `git` only** — no database, no network, no
`pnpm install`, no installer run, no Git writes.

### 2. Two entrypoints, one shared core (no duplicated safety logic)

- **`tooling/installer/create.mjs`** — a **zero-dependency** bootstrap that runs
  on a pristine authorized checkout: Node built-ins only, **no `pnpm install`,
  no build, no workspace dependencies**. This resolves the chicken-and-egg
  problem (the compiled `proteus` bin does not exist until the workspace is
  installed).
- **`tooling/installer/src/create.ts`** — the `proteus create` subcommand of the
  installed CLI, for when the workspace is already set up.
- Both delegate **100%** of the security / path / copy / provenance logic to
  **`tooling/installer/create-core.mjs`** (also zero-dependency,
  `node:*` + `./template-manifest.mjs` only). A root convenience script
  `pnpm create-project <destination>` runs `create.mjs` directly with no install.

### 3. Copy strategy — fail-closed allowlist, tracked-content, atomic

Not `cp -R`, not `rsync`, not `git clone && rm -rf .git`. `create-core.mjs`
walks the source and classifies every entry through ordered gates:

1. **Excluded path segment / exact basename / reserved doc prefix** → skip subtree.
2. **Manifest allowlist** (depth-1 only): a root dir not in `roots` and a root
   file not in `files` → **not copied** (unknown ⇒ excluded).
3. **Symlink** → never followed. Without Git: **abort** (cannot verify). With
   Git: an untracked symlink is skipped; a tracked symlink (index mode `120000`)
   → **abort**.
4. **Tracked-at-HEAD** (when the source is a Git repo): a file not in
   `git ls-files` is **not copied** (this is how a stray `.env`, a new secret,
   `.claude/`, or any untracked file is excluded with zero manifest upkeep).
   Submodule entries (`160000`) → abort.
5. **Deny / warn basenames**: reached only for a file that *would* be copied
   (tracked, or Git-less). A deny hit (`.env`, `*.pem`, `id_rsa*`, `.npmrc`, …)
   that survived the segment gates → **abort** ("exclusion-gate hole").
   `.env.example` is explicitly rescued. Suspicious substrings on non-source
   extensions → non-fatal WARNING.

**Bytes written are the committed HEAD blob** (`git cat-file blob <sha>`), never
the working-tree bytes — an uncommitted local edit is *never* silently included.
File modes come from the index (`100644`/`100755`). Without Git, working-tree
bytes are read and the file mode preserved.

The copy is **atomic**: everything is written into a sibling temp directory
(`.<name>.proteus-create-<pid>-<ts>.tmp`) and `rename`d into place on success;
**any** failure removes the temp directory and leaves the destination
absent/untouched. No partial trees.

### 4. Template manifest — code-owned truth + committed mirror

`tooling/installer/template-manifest.mjs` is the **source of truth** (a plain,
import-free data module). `proteus.template.json` at the repo root is a
**byte-identical committed mirror** for review, and is itself inherited by
derived projects. `tooling/installer/test/create.test.mjs` asserts the two never
drift and that every workspace root is covered while sensitive paths are not.

**`roots`:** `apps/`, `packages/`, `tooling/`, `docs/`.
**`files`:** `package.json`, `pnpm-workspace.yaml`, `pnpm-lock.yaml`,
`turbo.json`, `.gitignore`, `.editorconfig`, `.nvmrc`, `.env.example`,
`proteus.registry.mjs.example`, `proteus.template.json`, `README.md`,
`ARCHITECTURE.md`, `AGENTS.md`, `CLAUDE.md`.

### 5. What is copied / not copied

**Copied:** the four workspace roots (recursively, minus every exclusion), the
listed root files, every nested `AGENTS.md` / `CLAUDE.md` / `.gitignore` /
`.env.example` / `package.json` / `tsconfig*.json` / `eslint.config.*` inside an
allowed root, all `docs/**` (all ADRs + guides + design), and two **generated**
files in the destination: `proteus.source.json` and a re-identified root
`package.json`.

**Never copied:** `.git/` (history, config, hooks, **remote URL/credentials**),
all `node_modules/`, every `.env` / `.env.*` except `.env.example`
(`apps/web/.env`, `apps/web/.env.production.local`, `packages/auth/.env`,
`packages/database/.env`), build output (`.next/`, `.next-staging/`, `dist/`,
`out/`, `build/`, `*.tsbuildinfo`, `next-env.d.ts`), caches (`.turbo/`,
`coverage/`, `.cache/`), `.proteus/` (installer runtime provenance),
`apps/web/.dev-outbox/`, `.file-storage/` / `.storage/`, **`.claude/`** and
**`skills-lock.json`** (local AI / tooling state — decision 7), editor state
(`.vscode/`, `.idea/`), logs, key/credential files (`*.pem`, `*.key`, `*.p12`,
`id_rsa*`, `.npmrc`, `.netrc`, `.pgpass`, …), any symlink, and — reserved for
the future — `docs/internal/**` and `docs/commercial/**` (decision 6).

### 6. Documentation inheritance + reserved prefixes

A derived project inherits the **complete current `docs/`** tree — a consuming
product must be able to see the foundation contracts (ADR-001..ADR-016+) it is
extending. `docs/internal/**` and `docs/commercial/**` are **reserved** paths
for future Proteus-maintainer / commercial-only material and are excluded by the
manifest whether or not they exist yet. Tracked governance —
`AGENTS.md` (root + every package), `CLAUDE.md` (root + `apps/web`),
`ARCHITECTURE.md`, `docs/adr/**` — **is** inherited.

### 7. Local AI / tooling state is not inherited

`.claude/` and `skills-lock.json` are per-machine / per-session and carry no
foundation value. They are added to Proteus's own root `.gitignore` and excluded
by `create`. This does **not** touch tracked governance files.

### 8. Non-Git distribution — DEFERRED (PLANNED)

Project Initialization v1 officially supports creation **from an authorized Git
source tree**. A Git-less source still works (allowlist + exclusion gates + deny
list, `provenanceSource: "unknown"`, loud WARNING), but there is **no**
release-artifact pipeline and **no** baked `proteus.build.json` in v1. The
architecture leaves room for a future baked-provenance mechanism; it is PLANNED.

### 9. Dirty source — WARN + explicit `--allow-dirty`

If the source is a Git repo with a non-clean working tree, `create` **aborts**
with a message that uncommitted changes will **not** be included (only committed
HEAD content is copied). `--allow-dirty` is the explicit, non-silent
acknowledgement to proceed anyway; even then, working-tree edits are still not
copied — the committed blob is.

### 10. Source provenance — `proteus.source.json`

Written into the destination root, committed-safe, no secrets:

```jsonc
{
  "kind": "proteus-source-provenance",
  "schemaVersion": 1,
  "proteusCommit": "<full 40-char HEAD SHA>",     // git rev-parse HEAD
  "proteusRelease": "<tag>" | null,               // git describe --tags --exact-match — ONLY when HEAD *is* that tag
  "proteusRef": "<git describe --tags --always --dirty>" | null,
  "provenanceSource": "git" | "unknown",
  "sourceTreeClean": true | false | null,
  "templateManifestVersion": "1",
  "createdAt": "<ISO 8601>",
  "createdBy": "proteus create (@proteus/installer <version>)",
  "node": "<process.version>",
  "projectName": "<--name>" | null,
  "projectSlug": "<slug>"
}
```

`proteus.source.json` is the **authoritative** source-provenance record: it is
committed with the product and travels with the repository. It is **source-level**
provenance, distinct from ADR-016's **runtime** `.proteus/instance.json`
(git-ignored). For a tree created from commit `c9cc4cd` (one commit past
`proteus-v0.1.0`, no exact tag) the record is `proteusCommit: c9cc4cd…`,
`proteusRelease: null` — the commit is **never** relabelled as the release.

`proteus install` **reads** this file (`resolveSourceProvenance()`, ADR-016 §28)
and embeds a copy of `proteusCommit` / `proteusRelease` / `proteusRef` /
`templateManifestVersion` under `.proteus/instance.json`'s `source` block. It
never substitutes installer constants; a malformed `proteus.source.json` →
`origin: "unknown"` + WARN, never invented provenance.

### 11. Three concepts, never conflated (stale-constant fix)

- **SOURCE provenance** — "which Proteus baseline did this product tree come
  from?" — `proteus.source.json`, authoritative, committed.
- **INSTALLER identity** — "which tool ran?" — `tooling/installer/src/version.ts`:
  `INSTALLER_VERSION` (`0.1.0`, what `proteus --version` prints) and
  `INSTALLER_BUILD_RELEASE` / `INSTALLER_BUILD_COMMIT` (`proteus-v0.1.0` /
  `3951a53` — the Proteus release the installer *package* was cut at; values
  **preserved**, the tag is not moved; renamed from the misleading
  `PROTEUS_RELEASE` / `PROTEUS_COMMIT`).
- **RUNTIME provenance** — "how/when was THIS instance installed?" —
  `.proteus/instance.json` (`installerVersion` + `installerBuild` + a `source`
  block copied from source provenance + runtime fields).

`proteus create` reads **none** of the installer constants — it derives source
provenance live and read-only from Git. `proteus install` reads
`proteus.source.json` (or, only in a raw Proteus source tree, live Git) and
never uses `INSTALLER_BUILD_*` as a `proteusCommit` / `proteusRelease`.

### 12. Package identity — minimal

Only the **root `package.json`** is re-identified: `name` → the project slug
(`--slug`, else slugified `--name`, else slugified destination basename;
`^[a-z]([a-z0-9-]{0,61}[a-z0-9])?$`), and `description` → `"<--name> — built on
the Proteus SaaS Foundation"` when `--name` is given. **All `@proteus/*` package
namespaces are unchanged** — they are the foundation namespace, not branding.
`README.md`, per-package metadata, `pnpm-lock.yaml`, imports: untouched.

### 13. Inputs

`<destination>` (required, absolute). `--name` (display name, optional).
`--slug` (optional; derived if absent). `--source` (Proteus source path;
default cwd / this checkout). No domain / branding / business fields — those
belong to product development or `proteus install`.

### 14. Destination safety

Realpath-resolve; then ABORT on: not absolute; contains `..`; a system / broad
path (`/`, `/home`, `/etc`, `/usr`, `/var`, `/tmp`, …); depth < 2; the home
directory itself; a symlink anywhere in the path; parent missing / not a
directory; destination **is** the source tree; destination **inside** the source
tree; source tree **inside** the destination; **destination exists and is not
empty**. Missing → create after confirmation. Existing-empty → proceed after
confirmation. **No merge, no overwrite, no clean, no `--force`.**

### 15. Root / ownership

`create` may run as root while the app runs as another Linux user. It **never**
`chown`s, never changes effective user. When `getuid() === 0` it prints
`ROOT_CREATE_WARNING`: verify/correct ownership of the new directory (e.g.
`chown -R <app-user>:<app-group> <destination>`) **before** `pnpm install` or the
installer. `--app-user` (precise verification) is PLANNED / backlog, shared with
ADR-016 §19.

### 16. Git behavior

`.git/` is never copied. `create` runs **no** Git writes — no `init`, `add`,
`commit`, `remote`, `push`, `tag`. There is **no `--git-init`** in v1. The
completion output tells the operator to run `git init` themselves. Read-only Git
(`rev-parse`, `describe`, `status`, `ls-files`, `cat-file`) only, against the
*source*.

### 17. Confirmation model (mirrors the installer)

Interactive `y/N` confirmation; `--yes` to pre-approve; `--non-interactive`
(requires `--yes` to actually create); `--dry-run` (reports the full plan, the
provenance that would be written, exclusions, root warning, next steps — and
writes **nothing**); `--json` for machine output on both dry-run and result.

### 18. Create / install boundary

```
authorized Proteus source → proteus create → clean product source
  → (operator-controlled) pnpm install → proteus install → configured instance
```

`create` never runs `pnpm install`, the installer, Prisma, a database/service
operation, Docker, or a Git write. Project creation and instance installation
are separate lifecycle steps.

Because `create` correctly excludes `dist/**`, the derived tree has installer
source but no compiled CLI after `pnpm install`. That gap is closed by the
`proteus` **bin bootstrap** (ADR-016 §35): the executable is a committed,
dependency-free `bin/proteus.mjs` that `pnpm install` can always link, and it
compiles the installer's `@proteus` package closure once on first use (or via
`proteus prepare`). The customer flow stays `create → pnpm install → proteus
install` with no manual per-package build.

## Risks / backlog

- **A — Upstream sync / upgrade (PLANNED).** `proteusCommit` is recorded so a
  future `proteus upgrade` / `proteus diff` (candidate names only) can
  3-way-merge foundation-owned paths against a newer Proteus and surface
  security fixes. Needs a foundation-owned vs product-owned path map and an
  upstream reference. Not built. The full set of design questions this must
  answer (provenance history, change discovery, product-modification detection,
  conflicts, safe automation, dry-run, migration discovery, package/doc/AGENTS
  evolution, partial-failure recovery, post-update `doctor`, versioning) is
  recorded in `ARCHITECTURE.md` §18.2 — "Derived Product Foundation Updates".
- **B — Baked provenance for Git-less distribution (PLANNED).** A future Proteus
  *release* process may bake `proteus.build.json` (`{proteusCommit,
  proteusRelease}`) so an unpacked artifact still yields truthful provenance.
- **C — `--app-user` (PLANNED).** Record / verify the app runtime user so
  ownership problems are detected precisely; still never `chown`.
- **D — Per-file `git cat-file` cost.** v1 spawns one `git cat-file blob` per
  tracked file (~300 for Proteus today). Acceptable for a one-shot; could move
  to `git cat-file --batch` if it becomes slow.
- **E — Manifest maintenance.** A new workspace root or a new sensitive root
  path requires a manifest update; the sync + coverage tests fail closed until
  it happens.
- **F — Distribution / authentication is out of scope.** GitHub access,
  licensing, entitlement, payment, and delivery are deliberately **not** in this
  ADR; `create` starts from an already-authorized local source.

## Consequences

### Positive

- One command turns an authorized Proteus source into a clean, independent
  product tree — deterministic, lightweight, safe to inspect (`--dry-run`).
- Fail-closed by construction: an unknown or newly-added sensitive path is not
  copied; with Git, only tracked HEAD content ships.
- Truthful, committed source provenance without conflating it with the installer
  package's release identity.
- Zero-dependency bootstrap → works on a pristine checkout with no install.
- No Git history, secrets, `node_modules`, build output, or local tooling state
  leak into the derived project.

### Negative / Trade-offs

- Copies committed HEAD only — uncommitted work is intentionally excluded
  (`--allow-dirty` acknowledges, does not include it).
- A code-owned manifest must be kept current (guarded by tests).
- Git-less sources get degraded provenance and lose the tracked-file
  cross-check.

## Invariants

42. `proteus create` is operator/dev tooling in `tooling/installer`, never a
    runtime dependency of `apps/web` or any package. Its core imports only
    `node:*` + `./template-manifest.mjs`; it opens no database/network
    connection and performs no Git write.
43. `create` copies a **fail-closed allowlist**: an entry not covered by the
    template manifest is not copied; when the source is a Git repo every copied
    file is tracked at HEAD and its **committed** bytes are written; symlinks
    are never followed; `.git/`, `.env*` (≠ `.env.example`), `node_modules/`,
    build output, `.proteus/`, `.claude/`, `skills-lock.json`, keys/logs, and
    `docs/internal/**` + `docs/commercial/**` are never copied.
44. `create` writes atomically (temp dir → rename; cleanup on any failure), never
    into a non-empty destination (no merge/overwrite/clean/`--force`), never
    `chown`s, never runs `git init` / `pnpm install` / the installer, and — as
    root — WARNs that ownership must be verified for the app's runtime user.
45. Source provenance (`proteus.source.json`) is derived **live from read-only
    Git**: full HEAD SHA always; the release tag **only** when HEAD is exactly
    that tag, else `null`. It is the authoritative source-provenance record and
    is distinct from the installer identity in `version.ts`
    (`INSTALLER_VERSION` / `INSTALLER_BUILD_*`) and from the runtime
    `.proteus/instance.json`. `proteus install` reads `proteus.source.json` and
    copies its fields into `.proteus/instance.json`'s `source` block; it never
    substitutes `INSTALLER_BUILD_COMMIT` / `INSTALLER_BUILD_RELEASE` for them,
    and a malformed file yields `origin: "unknown"`, never invented provenance.

## Agent Guidance

- Extend copy/exclusion behavior by editing **both** `template-manifest.mjs` and
  `proteus.template.json` (the sync test enforces parity), plus the gate logic
  in `create-core.mjs` — never a second denylist.
- Keep `create-core.mjs`, `create.mjs`, `template-manifest.mjs` **dependency-free**
  (`node:*` + each other). The import-boundary test enforces it.
- Never add `git init` / `git` writes, a recursive `chown`, `pnpm install`, or an
  installer call to `create`. `--app-user` stays PLANNED.
- Source provenance comes from live Git, never from `version.ts`. Do not relabel
  a commit as a release tag.
- On the shared dev VPS: do not run a real `create` into a real destination
  (including a real product) without explicit authorization; tests use fixture repos
  and temp dirs only.

## Validation

`@proteus/installer` — `tsc` clean, scoped ESLint clean, `node --test` **88/88**
(62 pre-existing + 26 in `test/create.test.mjs`): manifest ↔ JSON sync + root
coverage; slug helpers; allowlist copies governance/docs and excludes
`.git`/`.env`/`node_modules`/build/`.claude`/`skills-lock.json`; `.env.example`
kept; reserved doc prefixes excluded; tracked-only + committed-bytes copy;
deny-list hole → error; Git-less symlink rejection; provenance (commit→null tag,
exact tag→release, no Git→unknown); destination containment / shape / non-empty /
symlink-component protections; `--dry-run` zero writes; real create atomic + no
`.git` + package.json re-identify + provenance; dirty-source block + `--allow-dirty`;
root WARNING + no chown; `--non-interactive` without `--yes` refuses; interactive
decline writes nothing; atomic cleanup on injected copy failure; `--json`; import
boundary (no DB/network/`pg`); no chown/setuid/git-write in the implementation.

## References

- ADR-001 — Monorepo Topology (`tooling/` operator bucket).
- ADR-006 — Prisma Data Access (`create` never touches the data layer).
- ADR-008 — Agent-Native Governance (`AGENTS.md` / ADRs are inherited; `.claude/`
  is not).
- ADR-016 — Install / Bootstrap Foundation v1 (the next lifecycle step; shared
  `redact()`, root-WARN model, confirmation gates, `--dry-run` writes nothing).
- `docs/PROJECT_INITIALIZATION.md` — the operator guide.
- `tooling/installer/create.mjs`, `create-core.mjs`, `template-manifest.mjs`,
  `src/create.ts`; `proteus.template.json`.
