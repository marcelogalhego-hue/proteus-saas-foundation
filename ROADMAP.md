# Roadmap

This page shows the direction of Proteus. It is not a commitment: there are no dates, and priorities can change. For what works today, see the [README](README.md).

## Now: make the foundation trustworthy

- Keep continuous integration green: build, lint, type checks, and every package's tests, including the database suites, run on every push and pull request
- Add automated tests for sign-in, password reset, and the two-factor flow
- Bring the documentation back in line with the code
- Publish a versioned release with a changelog

## Next: make it easier to adopt and maintain

- Define how existing products receive foundation updates
- Provide a local setup with Docker Compose
- Add S3-compatible file storage
- Check that email works before a production launch
- Document backup and restore

## Later: add platform capabilities as products need them

- PostgreSQL row-level security as a second isolation layer
- Background jobs and queued email
- Webhooks and API keys
- Billing, subscriptions, and entitlements
- Passkeys
- A web interface for platform administration

## Out of scope

Proteus does not contain business logic for any particular product. That belongs in the product built on top of it.
