# Project Initialization — creating a Proteus-derived product

This is the practical guide to `proteus create`: turning an **authorized Proteus
source tree** into a **clean, independent product source tree** that is ready for
`pnpm install` and then `pnpm proteus install`.

Architecture and rationale live in
[`docs/adr/ADR-017-project-initialization-foundation-v1.md`](adr/ADR-017-project-initialization-foundation-v1.md);
this document is the operational guide.

`proteus create` is one step in a three-step lifecycle:

```
authorized Proteus source
      │   pnpm proteus create <destination>      ← THIS GUIDE (ADR-017)
      ▼
clean, independent product source
      │   cd <destination> && pnpm install       ← you control this
      ▼
dependencies installed
      │   pnpm proteus install                   ← docs/INSTALL.md
      ▼
configured, running application instance
```

---

## A. What `proteus create` does

- Copies the Proteus **foundation source** (`apps/`, `packages/`, `tooling/`,
  `docs/`, and the workspace root config) into a new directory you choose.
- Uses a **fail-closed allowlist**: anything not on the template manifest is not
  copied. When the source is a Git repository, every copied file must be tracked
  and its **committed** content is what gets written.
- Writes a small, secret-free **`proteus.source.json`** recording exactly which
  Proteus commit the tree came from.
- Sets the new project's root `package.json` `name` (and, with `--name`, its
  `description`). All `@proteus/*` package names are kept.
- Prints the next steps.

## B. What it does NOT do

- It does **not** copy `.git/`, any `.env` file (the `.env.example` templates are
  kept), `node_modules/`, build output (`.next/`, `dist/`, …), caches,
  `.proteus/` runtime state, captured dev email, local editor / AI-tooling state
  (`.claude/`, `skills-lock.json`), keys, or logs. It never follows symlinks.
- It does **not** run `git init`, make a commit, or configure a remote — the new
  project has **no** Git repository until you create one.
- It does **not** run `pnpm install` or `pnpm proteus install`.
- It does **not** touch DNS, TLS, a reverse proxy, systemd, Docker, the database,
  or any service. It is not a deployment or provisioning tool.
- It does **not** handle GitHub access, licensing, entitlement, or payment —
  those are separate concerns; `create` starts from a source you already have.

## C. Prerequisites

- An **authorized local copy of the Proteus source** (private-repo clone, or an
  authorized artifact). See §M for the private-repo flow.
- **Node.js 20 to 24** (`.nvmrc` says `24`, the recommended LTS). `git` is used read-only when the source
  is a repository, and is recommended but not strictly required.
- **No `pnpm install` needed to run `create`** — the bootstrap entrypoint uses
  Node built-ins only.
- A **clean** Proteus working tree is strongly recommended (see §G).

## D. Running it

From inside the authorized Proteus source directory:

```bash
# Pristine checkout (nothing installed yet) — zero-dependency bootstrap:
node tooling/installer/create.mjs /path/to/new-product --name "My Product"

# Same thing via the root script:
pnpm create-project /path/to/new-product --name "My Product"

# Once the workspace is installed, the lifecycle CLI works too:
pnpm proteus create /path/to/new-product --name "My Product"
```

All three share the exact same behavior and safety policy.

### Flags

| Flag | Meaning |
|---|---|
| `<destination>` | **Required.** Absolute path for the new project. |
| `--name "<Display Name>"` | Human project name → root `package.json` `description`. |
| `--slug <slug>` | Package slug → root `package.json` `name`. Default: from `--name`, else the destination's basename. Must match `^[a-z]([a-z0-9-]{0,61}[a-z0-9])?$`. |
| `--source <path>` | Proteus source tree to copy from. Default: the current checkout. |
| `--dry-run` | Print the full plan; **write nothing**. |
| `--yes` | Skip the confirmation prompt. |
| `--non-interactive` | Never prompt (needs `--yes` to actually create). |
| `--allow-dirty` | Proceed even though the source working tree is dirty (see §G). |
| `--json` | Machine-readable output (dry-run and result). |

## E. Destination rules

`create` refuses an unsafe or surprising destination:

- must be an **absolute** path, no `..` segments;
- not a system / broad path (`/`, `/home`, `/etc`, `/usr`, `/var`, `/tmp`, …) and
  not a top-level directory;
- not the home directory itself;
- no symlink anywhere in the path;
- the parent directory must already exist;
- the destination must **not be** the Proteus source, must not be **inside** it,
  and the source must not be **inside** the destination.

Then:

| Destination state | Behavior |
|---|---|
| does not exist | created, after confirmation |
| exists and is **empty** | used, after confirmation |
| exists and is **not empty** | **ABORT** — there is no merge / overwrite / clean / `--force` in v1 |

The copy is **atomic**: it is assembled in a temporary sibling directory and moved
into place only on success. Any failure removes the temporary directory and
leaves the destination absent/untouched.

## F. What ends up in the new project

**Copied:** `apps/`, `packages/`, `tooling/`, `docs/` (recursively, minus every
exclusion), the workspace root files (`package.json`, `pnpm-workspace.yaml`,
`pnpm-lock.yaml`, `turbo.json`, `.gitignore`, `.editorconfig`, `.nvmrc`,
`.env.example`, `proteus.registry.mjs.example`, `proteus.template.json`,
`README.md`, `ARCHITECTURE.md`, `AGENTS.md`, `CLAUDE.md`), every nested
`AGENTS.md` / `CLAUDE.md` / `.gitignore` / `.env.example` inside those roots, and
**all** of `docs/` — every ADR (the foundation contracts your product extends)
plus the guides and design docs.

**Generated in the destination:** `proteus.source.json` (provenance) and the
re-identified root `package.json`.

**Never copied:** `.git/`, every `.env` / `.env.*` except `.env.example`,
`node_modules/`, `.next/` / `.next-staging/` / `dist/` / `out/` / `build/` /
`*.tsbuildinfo` / `next-env.d.ts`, `.turbo/` / `coverage/` / `.cache/`,
`.proteus/`, `apps/web/.dev-outbox/`, `.file-storage/` / `.storage/`,
**`.claude/`** and **`skills-lock.json`**, `.vscode/` / `.idea/`, logs, key /
credential files, any symlink, and (reserved for future Proteus-maintainer /
commercial docs) `docs/internal/**` and `docs/commercial/**`.

> The template manifest is defined once in
> `tooling/installer/template-manifest.mjs` and mirrored, byte-for-byte, in the
> committed `proteus.template.json` at the repo root (a test enforces parity).

## G. Clean vs dirty source

If the Proteus source is a Git repository with **uncommitted changes**, `create`
**stops** and tells you that those changes will **not** be included — it copies
**committed (HEAD) content only**. Either commit your changes first, or pass
`--allow-dirty` to acknowledge and proceed. Even with `--allow-dirty`, your
uncommitted edits are still not copied; the committed version of each tracked
file is.

If the source is **not** a Git repository, `create` still works using the
manifest + exclusion gates, but provenance is recorded as `"unknown"` and the
tracked-file cross-check is skipped — you get a clear warning.

## H. Provenance — `proteus.source.json`

Written to the new project's root, safe to commit, contains no secrets:

```jsonc
{
  "kind": "proteus-source-provenance",
  "schemaVersion": 1,
  "proteusCommit": "c9cc4cd67460a1d53d0182cd561226c8f652e9e8",
  "proteusRelease": null,          // only set when HEAD is exactly a release tag
  "proteusRef": "proteus-v0.1.0-1-gc9cc4cd",
  "provenanceSource": "git",
  "sourceTreeClean": true,
  "templateManifestVersion": "1",
  "createdAt": "2026-09-08T00:00:00.000Z",
  "createdBy": "proteus create (@proteus/installer 0.1.0)",
  "node": "v20.20.2",
  "projectName": "My Product",
  "projectSlug": "my-product"
}
```

`proteus.source.json` answers one question: **where did this product source tree
come from?** It is the authoritative record, committed with your repository. It
is different from three other things:

- the **installer/tool version** (`proteus --version` → `0.1.0`), and
- the **runtime** `.proteus/instance.json` that `pnpm proteus install` writes
  later (git-ignored, per-instance) — that file answers *how/when was this
  instance installed?* and embeds a **copy** of the source provenance under a
  `source` block; it does not replace `proteus.source.json`.

A tree created from a commit that is *past* the last release tag records that
commit with `proteusRelease: null` — the commit is never relabelled as the
release.

## I. Running as root

If you run `create` as `root`, the new directory is owned by `root`, but your
application will almost certainly run as a **different** Linux user. `create`
does **not** change ownership. Before `pnpm install` or the installer:

```bash
chown -R <app-user>:<app-group> /path/to/new-product
```

(A `--app-user` option to verify this precisely is planned; it is not
implemented today.)

## J. After `create`

```bash
cd /path/to/new-product
# if create ran as root: chown -R <app-user>:<app-group> .
pnpm install
pnpm proteus install --dry-run      # preview — see docs/INSTALL.md
pnpm proteus install                # configure the instance
```

`pnpm install` links the `proteus` command (its executable is a small committed
bootstrap, so this never fails with "cannot create bin"). The **first**
`pnpm proteus …` command other than `create` compiles the installer and its
Proteus-package closure **once**, automatically — you never build packages
one by one. To do it as its own step, run `pnpm proteus prepare`.

When you are ready to version the project:

```bash
git init
git add -A
git commit -m "Initial commit from Proteus <proteusCommit>"
git remote add origin <your-private-remote>
```

`create` does none of this for you — it is your project, on your terms.

## K. Dry run

```bash
node tooling/installer/create.mjs /path/to/new-product --name "My Product" --dry-run
```

Reports the resolved source and its provenance, the resolved destination and its
state, the roots and file count that would be copied, every excluded category
(with examples), the `proteus.source.json` that would be written, the
root-ownership warning if applicable, and the next steps. It writes **nothing**.
Add `--json` for a machine-readable plan.

## L. Troubleshooting

| Symptom | Cause / fix |
|---|---|
| `no Proteus source tree found …` | Run from inside an authorized Proteus checkout, or pass `--source <path>`. |
| `source working tree is not clean` | Commit your changes, or pass `--allow-dirty` (uncommitted edits still won't be copied). |
| `destination exists and is not empty` | Choose an empty or non-existent path. There is no merge/overwrite in v1. |
| `destination is inside the Proteus source tree` (or vice versa) | Pick a destination outside the source. |
| `path component is a symlink` | Resolve the real path; `create` will not create through a symlink. |
| `parent directory does not exist` | Create the parent directory first. |
| `--slug "…" is not a valid package slug` | Use `^[a-z]([a-z0-9-]{0,61}[a-z0-9])?$` (lowercase, digits, hyphens). |
| `deny-listed file would be copied — exclusion-gate hole` | A tracked file matched a secret/key pattern. Stop and report — the manifest needs a fix. |
| `symlink not permitted (no Git to verify it)` | A Git-less source contains a symlink; remove it or use a Git source. |
| `WARNING: running as root` | Expected on a root shell — fix ownership before `pnpm install` (see §I). |
| provenance is `"unknown"` | Source is not a Git repo; consider cloning the authorized repo instead of using an artifact. |

## M. Private-source / customer flow (conceptual)

Proteus is delivered privately. GitHub access, licensing, entitlement, and
payment are **out of scope** for `create` — it begins once you have the source.
A typical flow:

```
1. You receive authorized access to the private Proteus source.
2. You obtain the source (e.g. `git clone <authorized private repo>`).
3. cd into the Proteus source directory.
4. node tooling/installer/create.mjs /path/to/new-product --name "My Product"
     (no `pnpm install` needed for this step)
5. cd /path/to/new-product
6. pnpm install
7. pnpm proteus install --dry-run   →   pnpm proteus install
```

If you received a non-Git artifact instead of a clone, `create` still works but
records `provenanceSource: "unknown"`; a Git clone gives you truthful
provenance and the tracked-file safety cross-check.

## N. Completion checklist

- [ ] `proteus.source.json` present, with a full `proteusCommit`.
- [ ] No `.git/` in the new project (you will `git init` yourself).
- [ ] No `.env` files (only `.env.example`), no `node_modules/`, no build output,
      no `.claude/` / `skills-lock.json`.
- [ ] `docs/adr/` present (the foundation contracts).
- [ ] Root `package.json` `name` is your slug.
- [ ] Ownership corrected if `create` ran as root.
- [ ] `pnpm install` succeeds (and links `proteus` with no "cannot create bin" warning).
- [ ] `pnpm proteus install --dry-run` runs (compiling the installer packages once on first use) and looks right → run `pnpm proteus install`.
