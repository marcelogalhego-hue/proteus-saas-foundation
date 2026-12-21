# Proteus SaaS Foundation

**One foundation. Any product.**

Proteus is a self-hostable TypeScript foundation for building multi-tenant SaaS products. It provides the parts most products need before their first real feature: sign-in, tenants, permissions, audit records, invitations, file storage, and an installer. You add the product.

Proteus is built and maintained by **AEROLEX**.

> **Status: pre-1.0, under active development.** The core works, but interfaces can change and some production essentials are still missing. Read [Project status](#project-status) before you rely on it.

## Why Proteus

- **You host it.** The required service is PostgreSQL. SMTP and social sign-in are optional to configure, though production sign-up needs working email.
- **Tenant isolation fails closed.** Tenant data access without a valid tenant scope is refused, and dedicated tests try to cross the boundary.
- **Foundation and product stay separate.** Product code lives in `product/*` and uses a small set of named entry points. Lint rules guard the boundary.
- **It is ready for coding agents.** Architecture decisions, rules, and package boundaries are written down, so a person or an agent can work from the same source.

## What is included

| Area | Available today |
|---|---|
| Authentication | Email and password, email verification, password reset, one-time codes by email, Google and Microsoft sign-in |
| Two-factor | Authenticator app codes and backup codes, applied to every sign-in method |
| Tenancy | Tenants, memberships, active-tenant selection, isolation in the application layer |
| Access control | Default-deny permissions, tenant roles, Members and Roles pages |
| Invitations | Single-use links, verified-email check, accept, decline, resend, and revoke |
| Audit | Tenant and system events, written in the same transaction as the change they record |
| Files | Streamed upload and private download, stored on the local filesystem |
| Interface | Ten theme presets, light and dark modes, English and Brazilian Portuguese |
| Operations | Command-line tools to create, install, and diagnose a project |

Google and Microsoft sign-in are implemented, but have not yet been validated end to end with live credentials.

## Project status

**Not available yet:**

- A way to bring foundation updates into products already created from Proteus
- Container images
- S3-compatible storage, background jobs, webhooks, and API keys
- Billing, subscriptions, and entitlements
- Backup and restore, metrics, and tracing
- PostgreSQL row-level security; isolation is currently enforced by the application only

See the [roadmap](ROADMAP.md) for direction and the [capability catalog](docs/PRODUCT_CAPABILITIES.md) for detail.

## Getting started

You need Node.js 20 to 24 (24 recommended), pnpm 10, and PostgreSQL 14 or newer.

**1. Create a product from this repository**

```bash
git clone https://github.com/marcelogalhego-hue/proteus-saas-foundation.git
cd proteus-saas-foundation
node tooling/installer/create.mjs /path/to/my-product --name "My Product"
```

This copies the foundation into a new folder. It does not copy the Git history or any secrets.

**2. Configure it**

```bash
cd /path/to/my-product
pnpm install
pnpm proteus install --dry-run   # shows the plan and changes nothing
pnpm proteus install
pnpm proteus doctor
```

**3. Run it locally**

```bash
pnpm build
pnpm --filter web dev
```

Outside production, you can skip SMTP: outgoing email is saved to a local folder.

To run Proteus on a server, follow the [installation guide](docs/INSTALL.md) and the [deployment recipe](docs/deployment/README.md).

## How it is organized

```text
apps/web     Next.js application that brings the packages together
packages/    Foundation capabilities: auth, tenancy, access, audit, files, and others
product/     Reserved for your product's code; empty in this repository
tooling/     Installer and shared lint and TypeScript configuration
docs/        Guides and architecture decision records
```

**Built with** TypeScript, Next.js, React, Tailwind CSS, shadcn/ui, PostgreSQL, Prisma, Better Auth, pnpm, and Turborepo.

## Development

```bash
pnpm install
pnpm build
pnpm lint
pnpm typecheck
```

Each package has its own tests, for example `pnpm --filter @proteus/config test`. Suites that write to a database require a dedicated `TEST_DATABASE_URL`, prepared with `pnpm proteus test-db:init`. They refuse to run against the application database.

## Documentation

- [Architecture](ARCHITECTURE.md): how the system is designed
- [Decision records](docs/adr/): what was decided, and why
- [Working with agents](docs/WORKING_WITH_AGENTS.md): building a product with a coding agent
- [Authentication methods](docs/AUTHENTICATION_METHODS.md)
- [Internationalization](docs/I18N.md)
- [Hosting compatibility](docs/HOSTING_COMPATIBILITY.md)
- [Installer reference](docs/INSTALLATION.md): advanced and non-interactive installer options

## License

Proteus is licensed under the [Apache License 2.0](LICENSE). See [NOTICE](NOTICE) for attribution, and [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for third-party material and its licenses.
