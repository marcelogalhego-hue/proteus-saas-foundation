# Changelog

All notable changes to Proteus are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and Proteus uses
[Semantic Versioning](https://semver.org/) (ADR-034). While the major version
is `0`, a minor release may include breaking changes; each one is listed under
**Breaking**.

This file is written only from the repository's verifiable history: commits,
tags, and published release notes.

## [Unreleased]

### Changed

- CI uses `actions/checkout@v7`, `actions/setup-node@v7`, and
  `pnpm/action-setup@v6`, which run on Node.js 24 (`1139f77`, issue #5).

### Documentation

- New decisions: ADR-032 (foundation updates for derived products), ADR-033
  (Platform Admin and tenant data, partly superseding ADR-019), and ADR-034
  (versioning and release policy). Their implementation is pending; no code
  changed.
- Working principles (current need, cost-benefit, KISS / YAGNI) and the Core /
  Shared Capability / Product Feature classification in `ARCHITECTURE.md` and
  `AGENTS.md`.
- ADR-001 to ADR-008 translated into English without changing any decision.
- A foundation adherence audit (`docs/audits/FOUNDATION-ADHERENCE.md`) and a
  stabilization backlog (`docs/BACKLOG_FOUNDATION.md`); `ROADMAP.md` aligned
  with them.

## [0.2.0] — 2026-12-22

The first public release. Tag `v0.2.0` at `50ee055`.

### Included

- **Authentication:** email and password, email verification, password reset,
  one-time codes by email, and Google and Microsoft sign-in.
- **Two-factor authentication:** authenticator app and backup codes, enforced
  for every sign-in method.
- **Multi-tenancy:** tenants, memberships, and fail-closed tenant isolation in
  the application layer.
- **Access control:** default-deny permissions, tenant roles, and Members and
  Roles pages.
- **Invitations:** single-use links with verified-email acceptance.
- **Audit:** tenant and system events written in the same transaction as the
  change.
- **Files:** streamed upload and download on local storage.
- **Interface:** ten theme presets, light and dark modes, English and Brazilian
  Portuguese.
- **Installer:** command-line tools to create, install, and diagnose a project.

These capabilities were developed between 2026-09-04 and 2026-11-26 (commits
`65a31e2` to `a86d390`); the decisions behind them are recorded in
`docs/adr/` (ADR-001 to ADR-031).

### Changed in the release preparation (2026-12-21)

- Licensed under the Apache License 2.0 (`96beba7`), with third-party
  attributions (`11b949d`).
- Continuous integration on every push: build, lint, type checks, and all
  package tests against a disposable PostgreSQL database, including the
  tenant-isolation suites (`11b949d`, `96beba7`, `5e472de`).
- Theme fonts are bundled with the project, so builds no longer depend on
  Google Fonts (`9ae88f7`).
- Build-time environment variables are declared for Turborepo's strict mode
  (`b42933b`).
- Database test files no longer interfere with each other when run together
  (`50ee055`).
- Documentation updated to match the code, with a new roadmap (`11b949d`).

### Known limitations

- No upgrade path yet for products already created from Proteus.
- Isolation is enforced by the application only; PostgreSQL row-level security
  is planned.
- Local file storage only; no S3, background jobs, webhooks, API keys, or
  billing yet.
- Google and Microsoft sign-in have not been validated end to end with live
  credentials.

### Notes

- There is no earlier release tag in this repository. The installer constants
  `INSTALLER_BUILD_RELEASE = "proteus-v0.1.0"` and
  `INSTALLER_BUILD_COMMIT = "3951a53"` refer to history from before
  publication that is not part of this repository, and `proteus --version`
  still reports `0.1.0` (ADR-034, pending).

[Unreleased]: https://github.com/marcelogalhego-hue/proteus-saas-foundation/compare/v0.2.0...HEAD
[0.2.0]: https://github.com/marcelogalhego-hue/proteus-saas-foundation/releases/tag/v0.2.0
