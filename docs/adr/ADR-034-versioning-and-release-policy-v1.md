# ADR-034 — Versioning and Release Policy v1

Status: ACCEPTED (architect decision FQ-7, 2026-12-24)
Implementation: PARTIAL.
- Existing: tag `v0.2.0` at `50ee055` with release notes published on GitHub
  (2026-12-22).
- Added as documentation on 2026-12-24: `CHANGELOG.md`.
- Pending: a single version source, coherent installer metadata, automatic
  source-commit identification, and the development/release build
  distinction (§2–§5).
Refines: ADR-016 §28–§29 and ADR-017 §10–§11 (installer identity constants
only; source and runtime provenance are unchanged).
Relates to: ADR-032 (foundation updates).
Date: 2026-12-24

## Context

The audit at `1139f77` (`docs/audits/FOUNDATION-ADHERENCE.md`, R21, FQ-7)
found that version information disagrees across the repository:

- The only release is `v0.2.0` (tag at `50ee055`, GitHub release notes).
  There was no `CHANGELOG` file.
- `tooling/installer/src/version.ts` declares `INSTALLER_VERSION = "0.1.0"`;
  `tooling/installer/package.json` also says `0.1.0`. `proteus --version`
  therefore reports `0.1.0` on a `v0.2.0` tree.
- `INSTALLER_BUILD_RELEASE = "proteus-v0.1.0"` and
  `INSTALLER_BUILD_COMMIT = "3951a53"` were introduced on 2026-09-08 (commit
  `d3ae365`, "feat: add Proteus install and bootstrap foundation"). They refer
  to the history from before the repository was published. Neither the tag
  `proteus-v0.1.0` nor an object `3951a53` exists in this repository. The
  comment in `version.ts` asks to keep them "on purpose"; this ADR replaces
  that rule.
- The root `package.json` has no `version`; workspace packages declare
  `0.0.0`, except the installer (`0.1.0`).
- `proteus create` records `proteusRelease` only when the source HEAD is
  exactly a tag (`git describe --tags --exact-match`), so a product derived
  from an untagged commit records only the commit.

## Decision

### 1. Semantic Versioning

Proteus follows [Semantic Versioning 2.0.0](https://semver.org/). Release tags
are `vMAJOR.MINOR.PATCH` (as `v0.2.0`). While the major version is `0`, a minor
release may contain breaking changes; every one of them is listed explicitly
under "Breaking" in `CHANGELOG.md` and in the release notes. Compatibility is
never inferred from the number alone.

### 2. One source of the foundation version

The foundation has **one** authoritative version value. The candidate is the
root `package.json` `version` field; everything else that reports a
foundation version reads or is checked against it. The exact mechanism is an
implementation choice, to be made when this is implemented.

### 3. Coherent installer metadata

`proteus --version` reports the foundation version it ships with. Build
metadata that names a release or a commit must exist in this repository's
history, or be omitted. Hand-maintained constants that can drift
(`INSTALLER_BUILD_RELEASE`, `INSTALLER_BUILD_COMMIT`) are replaced by
automatic identification (§4) or removed.

### 4. Automatic, reproducible source identification

The source commit is identified from Git at the moment it is needed, the same
way `proteus create` already does (`git rev-parse HEAD`,
`git describe --tags --exact-match HEAD`). Without Git, the value is recorded
as unknown, never invented. Source and runtime provenance
(`proteus.source.json`, `.proteus/instance.json`) keep their current meaning.

### 5. Development builds and releases

A release is a tree whose HEAD is exactly a release tag. Anything else is a
development build and must say so wherever a version is shown (for example
`0.3.0-dev+<short-sha>` or `0.2.0+<n>.<short-sha>`; the format is chosen at
implementation).

### 6. Tags, changelog, and releases

- Release tags are never moved or deleted. `v0.2.0` is preserved as is.
- `CHANGELOG.md` at the repository root records every release, written only
  from verifiable history, with an "Unreleased" section for changes since the
  last tag.
- GitHub release notes and `CHANGELOG.md` say the same thing.
- GitHub Releases may later become the distribution channel for updates
  (ADR-032); that is not decided here.

### 7. Foundation version versus product version

The foundation version is independent of any derived product's own
(commercial) version. A derived product records the foundation release it
was created from in `proteus.source.json` and the foundation updates it adopted
in `product/FOUNDATION_UPDATES.md` (ADR-032). It versions itself however it
chooses.

## Consequences

- The next candidate version is `v0.3.0`, depending on what is actually
  implemented before it.
- Until §2–§5 are implemented, `proteus --version` keeps reporting `0.1.0` and
  the build constants keep naming objects outside this history. This ADR does
  not change them.
- No tag or release is created by this ADR.
- `CHANGELOG.md` is not in the `proteus create` template allowlist
  (`tooling/installer/template-manifest.mjs`, mirrored in
  `proteus.template.json`), so a derived product does not receive it. Whether
  to ship it — a product keeps its own history, while ADR-032 reads the Proteus
  changelog from Proteus itself — is decided when §2–§5 are implemented.

## Validation (when implemented)

- `proteus --version` on a release tree equals the tag without the `v`.
- On a development tree, the reported version is marked as development and
  names a commit that exists in the repository.
- `CHANGELOG.md` has an entry for every release tag.

## References

- `CHANGELOG.md`
- `tooling/installer/src/version.ts`, `tooling/installer/create-core.mjs`
  (source provenance)
- `docs/adr/ADR-032-foundation-evolution-and-derived-product-updates.md`
- `docs/audits/FOUNDATION-ADHERENCE.md` — R21, FQ-7
