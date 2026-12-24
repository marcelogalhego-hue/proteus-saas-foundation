# Roadmap

This page shows the direction of Proteus. It is not a commitment: there are no dates, and priorities can change. For what works today, see the [README](README.md). The detailed, item-by-item backlog is in [docs/BACKLOG_FOUNDATION.md](docs/BACKLOG_FOUNDATION.md).

## Now: make the foundation trustworthy

- Keep continuous integration green: build, lint, type checks, and every package's tests, including the database suites, run on every push and pull request
- Add automated tests for sign-in, password reset, and the two-factor flow
- Bring the documentation back in line with the code
- Remove the Platform Admin's implicit access to tenant data, and let tenant administrators remove members
- Keep the version, the installer, and the changelog consistent for every release

## Next: make it easier to adopt and maintain

- Let products add their own translations, permissions, themes, and navigation without editing foundation files
- Rehearse the documented foundation update procedure on a disposable product
- Check that email works before a production launch
- Document backup and restore

## Later: add platform capabilities as products need them

- PostgreSQL row-level security as a second isolation layer
- Docker Compose for local setup
- S3-compatible and other file storage providers
- Background jobs and queued email
- Webhooks and API keys
- Billing, subscriptions, and entitlements
- Passkeys
- A web interface for platform administration

## Out of scope

Proteus does not contain business logic for any particular product. That belongs in the product built on top of it.
