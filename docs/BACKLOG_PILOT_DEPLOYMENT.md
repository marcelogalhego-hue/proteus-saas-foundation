# Backlog — Pilot Deployment

Findings and backlog items identified during the first real Proteus
deployment, using a pilot consuming product on a CyberPanel /
OpenLiteSpeed server. This is a **product/architecture backlog and record**, not
an implementation plan — nothing here has been implemented, scheduled, or
approved by this document alone.

The pilot is evidence from a consuming product's real deployment. It is a
**pilot/data point**, not a stakeholder with authority over Proteus's roadmap —
every decision about whether/how to act on these items belongs to Proteus.

This document distinguishes three kinds of entries:

- **Backlog (open)** — a real gap or trade-off worth deciding on later. Nothing
  is implemented. No solution is chosen here.
- **Already fixed** — a defect found during this same pilot that was already
  diagnosed, fixed, tested, and shipped in a separate task. Listed here only
  for traceability, not as an open item.
- **Operational finding** — a smaller observation that does not currently
  warrant its own backlog item, but is worth keeping on record.

---

## 1. Ownership after `proteus create`

**Status: Backlog (open).**

When `proteus create` is run as `root` (common on a fresh VPS), the resulting
product source tree is `root`-owned. The operator must manually `chown` it to
the app's Linux user before `pnpm install` / `proteus install` — `proteus
create`'s own output already warns about this (see `docs/INSTALL.md` §4), and
`--app-user` (recording which user the app actually runs as, so this could be
handled precisely) is documented as **PLANNED / backlog**, not implemented in
v1 (`tooling/installer/src/platform.ts`).

**To evaluate later:** a safer way to reduce this manual step — without
`proteus create` assuming or guessing an app user/ownership, and without
granting itself any privilege it does not already have. Any solution must
preserve the current rule: Proteus never runs `chown`, never assumes a target
UID/GID, and never silently changes on-disk ownership.

## 2. Build/deploy on a low-resource VPS

**Status: Backlog (open).**

Building the pilot product (`next build`) on the pilot server (~3.6 GiB total memory)
peaked at roughly **1.5 GB** in the `next-build` process plus **~338 MB** in
the TypeScript compiler, pushing the machine into heavy memory/swap pressure
when co-resident with other running services and development tooling.

**To evaluate later:** documentation of realistic minimum resources, an
optional preflight memory check/warning, guidance to build off-VPS (e.g. build
elsewhere and ship the output, or build in a separate step with other services
stopped), or an equivalent strategy. **No solution is chosen here** — this is
a scoping item only.

## 3. Deployment / systemd / reverse proxy still manual

**Status: Backlog (open).**

By design, `proteus install` does not create or restart a systemd service and
does not touch OpenLiteSpeed/nginx/Caddy configuration (`ARCHITECTURE.md`:
"Installer vs deployment — hard boundary"; `docs/deployment/README.md`). In
this pilot deployment, the operator had to manually create the systemd unit,
confirm the port Next.js was actually listening on, and adjust + restart
OpenLiteSpeed for the vhost to reach it.

**To evaluate later:** how far Proteus should go in offering assistance —
better recipes, optional scripted helpers, a guided checklist — **without**
crossing the existing installer/deployment boundary (no automatic
systemd/reverse-proxy mutation from the installer itself, unless that boundary
is deliberately revisited as its own decision).

## 4. Local PostgreSQL bootstrap / administrative access

**Status: Backlog (open) — narrower UX gap already fixed separately.**

Mode A (`--create-database`) requires a temporary PostgreSQL role with
`CREATEDB`/`CREATEROLE`. The pilot deployment surfaced a **UX gap** (a misleading
default admin-role name, and a generic "wrong username or password" message
when the role simply didn't exist yet) — that specific gap was already
diagnosed, fixed, and tested separately (classification of "role does not
exist" as its own case, an inline `sudo -u postgres psql` instruction shown
proactively and on failure; `tooling/installer/src/db.ts`,
`commands.ts`, `prompts.ts`). That fix is **not** part of this backlog.

**Remaining, larger backlog item to evaluate later:** whether a more
integrated local-PostgreSQL experience should exist at all — including the
peer/Unix-socket-auth alternative — **without** the installer automatically
invoking `sudo`/`psql`/peer-auth on the operator's behalf, and respecting
ADR-016 §31a's explicit "no peer-auth / `sudo` / `psql` auto-attempt" decision
unless and until that decision is itself revisited.

## 5. Web / first-run installer

**Status: Backlog (open).**

Evaluate a first-run web experience similar to applications like WordPress:
visiting an unconfigured installation could present a web-based setup /
readiness flow instead of requiring the CLI for the operator's first contact.

**To evaluate later:** feasibility within Next.js/React, the security
implications of a setup UI that can write configuration/secrets, what system
privileges such a flow would need (or must never have), and where the line
sits between "can be done from the web" and "must remain CLI-only" (e.g.
database role creation, OS-level file ownership, systemd/reverse-proxy
changes). No design is chosen here.

## 6. Production readiness / email gate

**Status: Backlog (open).**

A production installation can complete successfully with SMTP skipped. Several
flows depend on email — sign-up verification, password reset, passwordless
email sign-in, and others — and today the operator only discovers the missing
SMTP configuration when one of those flows is actually exercised and fails.

**To evaluate later:** an explicit "Setup required" / readiness gate state
instead of silent flow-by-flow discovery. **Not decided:** whether such a gate
would block the whole application, only sign-up, or only the specific
email-dependent features — this is intentionally left open.

**Explicitly out of scope for this item:** the textual inconsistency where the
installer/docs described skipped-production mail as "stored locally" was a
separate, already-identified and already-fixed defect (corrected in
`tooling/installer/src/review.ts`, `commands.ts`, and `docs/INSTALL.md`). That
fix is **not** part of this backlog item and should not be reopened here.

## 7. Transactional email / custom-domain sender

**Status: Backlog (open).**

Evaluate production support and UX for an `SMTP_USER` that differs from
`SMTP_FROM`, and for a sender on the product's own domain — e.g. `Example Product
<hello@example.com>` sent through a relay authenticated as a different
account.

**To evaluate later:** guidance and/or validation around sender authorization,
SPF/DKIM/DMARC alignment, and deliverability — without coupling Proteus to any
specific provider (Gmail or otherwise). No implementation approach is chosen
here.

---

## Operational findings from the pilot

Smaller observations from this same pilot that do not currently warrant their
own backlog item.

- **Better Auth client-IP warning behind Cloudflare + CyberPanel/OpenLiteSpeed.**
  Better Auth logged a warning that it could not determine the real client IP
  and fell back to a shared per-path rate-limit bucket. Worth investigating
  later: safe configuration of trusted proxies / client-IP headers for this
  proxy chain. Not actioned here.
- **`proteus doctor`'s SMTP check is structural only, by design.** It validates
  that SMTP settings are structurally consistent (host + from address present,
  etc.) but does not send a test message. The pilot confirmed that functioning
  SMTP is only actually proven by a real send. This is current, intentional
  behavior — not a bug.
- **A `.env` change requires a process restart.** The Next.js/systemd process
  does not pick up a changed `.env` file until restarted. This was not
  obvious during the pilot deployment and is worth keeping in mind for future
  operator-facing docs, though it is standard behavior, not a defect.
- **Editing the installer's TypeScript source inside a derived product does not
  immediately change the running CLI.** `@proteus/installer` had to be
  rebuilt before a source change took effect. Recorded as an operational note
  about the sync/hotfix process for a derived product carrying its own copy of
  the installer — not an operator-facing defect.
- **OpenLiteSpeed vhost initially pointed at the wrong port.** The vhost was
  configured for `127.0.0.1:3001` while the pilot product listened on `3000`,
  producing HTTP 503 until the port was corrected and OpenLiteSpeed restarted.
  Recorded as evidence supporting backlog item 3 (deployment/reverse-proxy
  guidance), not as a new separate item.
- **`workspace:create` initially required `DATABASE_URL` even after a
  successful install.** This was a real defect, already diagnosed, fixed, and
  tested separately (`tooling/installer/src/commands.ts`'s `cmdTenantBootstrap`
  now resolves the installed `packages/database/.env` automatically), and
  validated against the real pilot deployment. **Already fixed — not an
  open backlog item.**
- **`workspace:create` idempotency was validated in production.** A second,
  identical invocation returned a clean no-op and did not duplicate the tenant
  or its OWNER access, confirming the existing idempotency contract
  (ADR-016 §26) end-to-end on a real deployment.

---

## Validated pilot deployment

The following end-to-end flow was actually carried out and confirmed working
on the CyberPanel/OpenLiteSpeed pilot server (with the manual steps
and gaps recorded above):

```
proteus create
  → ownership (manual chown — backlog item 1)
  → pnpm install
  → proteus install --dry-run
  → proteus install
  → database bootstrap (Mode A, local PostgreSQL — backlog item 4)
  → CyberPanel/OpenLiteSpeed compatibility (PROTEUS_PROXY_COMPAT=cyberpanel-ols)
  → production build (backlog item 2)
  → systemd/Next (manual — backlog item 3)
  → public reverse proxy (manual — backlog item 3)
  → proteus doctor
  → signup
  → SMTP (backlog items 6, 7)
  → email verification
  → workspace:create (defect found + already fixed)
  → OWNER bootstrap
  → idempotent workspace:create retry (validated no-op)
```

This confirms the foundation's core install/bootstrap contract works
end-to-end against a real, unmodified operator environment. The items above are
what should be prioritized next — as Proteus decisions, informed by this
pilot, not as commitments already made.
