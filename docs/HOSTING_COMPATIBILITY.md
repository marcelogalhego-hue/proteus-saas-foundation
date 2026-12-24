# Hosting & Reverse-Proxy Compatibility

This page helps you decide **where to host** a Proteus application, before you
install it. It is written for an operator choosing infrastructure — not a deep
technical explanation. For that, see the links at the end of each section.

---

## What Proteus needs from your hosting

- A **Linux server** (a VPS or a dedicated machine) you can log into and run
  commands on.
- **Node.js 20 to 24** (24 LTS recommended) and **pnpm 10**.
- A **PostgreSQL** database (14 or newer), reachable from that server.
- A **domain name**, if the app needs to be reachable on the public internet.
- A **reverse proxy** (a web server sitting in front of the app) that forwards
  requests to the app on `127.0.0.1:<port>` and terminates TLS/HTTPS.

Proteus does not install or manage the server, the database engine, the
reverse proxy, DNS, or TLS certificates for you — see
[`docs/INSTALL.md`](INSTALL.md) for the full prerequisites checklist and
[`docs/deployment/README.md`](deployment/README.md) for setup recipes.

The one hosting-specific requirement worth knowing **before** you pick a
reverse proxy: it must forward the browser's `Origin` request header
**unchanged and exactly once**. Most reverse proxies do this correctly out of
the box. The compatibility matrix below tells you what to expect from common
choices.

---

## Compatibility matrix

| Reverse proxy / hosting environment | Status | Notes |
|---|---|---|
| **CyberPanel / OpenLiteSpeed** | **Validated** | The only environment confirmed end-to-end on a real deployment. Its bundled OpenLiteSpeed build duplicates the `Origin` header; Proteus detects CyberPanel automatically during `proteus install` and offers to enable the fix (default: yes). `proteus doctor` also checks this after install. |
| **nginx** | Supported by architecture | A plain reverse-proxy config forwards `Origin` unchanged by design. No known compatibility issue. |
| **Caddy** | Supported by architecture | Same as nginx — a plain reverse-proxy config forwards `Origin` unchanged by design, plus automatic TLS. |
| **Traefik** | Not validated | No confirmed issue, but not formally tested against a Proteus deployment yet. |
| **HAProxy** | Not validated | No confirmed issue, but not formally tested against a Proteus deployment yet. |
| **Docker / containerized reverse proxies** | Not validated | Depends entirely on the reverse proxy running inside the container; not formally tested as a Proteus deployment shape yet. |
| **Any other reverse proxy or hosting panel** | Not validated | No confirmed issue either way. If sign-in fails with an origin-related error behind a specific proxy, see the troubleshooting link below. |

**Status meanings**

- **Validated** — reproduced and confirmed on a real Proteus deployment; Proteus ships a tested fix where one was needed.
- **Supported by architecture** — expected to work because of how the proxy forwards requests; not something Proteus needed to build a specific fix for.
- **Not validated** — no evidence of a problem, but also no confirmed Proteus deployment on it yet.

This matrix reflects a hosting-facing status only. It does not describe how
Proteus enforces origin security — see the technical documentation below.

---

## If something looks wrong

If sign-up, sign-in, or logout fail right after connecting your domain, or a
page shows a generic error when doing something interactive (e.g. switching
language), see the "Troubleshooting" section of
[`docs/INSTALL.md`](INSTALL.md#15-troubleshooting) first — most causes are a
public URL mismatch, not a proxy defect.

## Technical documentation

- [`docs/PROXY_COMPATIBILITY.md`](PROXY_COMPATIBILITY.md) — exactly what the
  CyberPanel/OpenLiteSpeed compatibility mode does and does not do, and its
  security model.
- [`docs/adr/ADR-009-reverse-proxy-origin-compat.md`](adr/ADR-009-reverse-proxy-origin-compat.md) —
  the architectural decision record.
- [`docs/deployment/README.md`](deployment/README.md) — step-by-step reverse
  proxy setup recipes.
