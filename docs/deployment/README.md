# Deployment recipes

**Status: stub.** Per-environment deployment recipes are future documentation
(ADR-016 §37). This directory exists to hold them; there is **no deployment
automation** in Proteus and none is planned inside `@proteus/installer`.

## The boundary

`@proteus/installer` (`proteus install` / `proteus doctor`) prepares the
**application** on a host that is *already* provisioned:

- environment files + application secrets
- database connectivity (or opt-in, non-destructive app role/database creation)
- Prisma `migrate deploy` + `generate`
- permission-catalog synchronization
- local file-storage configuration
- structural mail-config validation
- an optional, audited first Tenant / OWNER bootstrap
- installation health checks

Everything *around* that — provisioning the host itself — is **deployment**, and
is environment-specific:

- DNS / Cloudflare
- TLS certificates
- a reverse proxy (nginx / Caddy / OpenLiteSpeed / HAProxy / …)
- process supervision (systemd, `next start`, a container runtime)
- the PostgreSQL **server** (install / version / tuning / backups)
- Node.js installation
- firewall / OS hardening

The installer must run identically behind any of these, or none.

## Planned recipe pages (not yet written)

- `generic-linux.md` — a plain VPS: PostgreSQL server, Node, a reverse proxy of
  your choice, systemd, then `proteus install`.
- `cyberpanel-openlitespeed.md` — the CyberPanel / OpenLiteSpeed environment
  (see also `docs/PROXY_COMPATIBILITY.md` / ADR-009 for the Origin-header
  compatibility layer), then `proteus install`.
- `docker-compose.md` — a Compose stack for local self-hosted execution, then
  `proteus install` inside the app container.

Each recipe will end with: run `pnpm proteus install`, then `pnpm proteus
doctor`.
