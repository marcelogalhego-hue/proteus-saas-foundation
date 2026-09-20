# packages/mail — Scoped Instructions

Read the root `AGENTS.md` first. This file only adds what is specific to this boundary. Rationale: `ARCHITECTURE.md` Section 12 ("Email: SMTP is the baseline transport. Additional providers may be implemented as adapters.") and the External Providers rule in the root `AGENTS.md` ("Providers such as ... email services ... must remain replaceable ... Baseline self-hostable options must be preserved.").

**Rule: Proteus/Auth (or any future caller) never talks to SMTP or a vendor SDK directly. Everything goes through `sendMail()`.**

## What's actually built (Email Verification + Password Reset round)

- `src/index.ts` — the one contract, `MailMessage` (`to`/`subject`/`text`/`html`). Zero deps, safe anywhere.
- `src/server/send-mail.ts` — `sendMail(message)`, the only entrypoint callers use. Picks a transport at call time, not at module load, so tests/dev can flip `SMTP_HOST` without a restart-sensitive cache: SMTP configured → real send (`smtp-transport.ts`, nodemailer); not configured + `NODE_ENV !== "production"` → local dev-capture (`dev-outbox.ts`); not configured + production → throws. No silent degrade in production.
- `src/server/template.ts` — `renderTransactionalEmail()`, one minimal shared layout: heading/intro, then either a clickable action (button) or a plainly-displayed `code` (added for Email OTP — a code has nothing to click), then an expiry-or-ignore note. Deliberately not a template-per-provider system and not a marketing/HTML-framework — callers (e.g. `packages/auth`) supply the copy, this just lays it out consistently.
- **Product branding (ADR-028):** `renderTransactionalEmail(content, brand?)` takes an optional `MailBrand` (`appName`, `baseUrl`, `logoUrl?`, `footerText?`, `supportEmail?`; default = the generic `Proteus` identity, byte-compatible with before). The runtime brand is `getMailBrand()` (`src/server/brand.ts`), read per call from `PROTEUS_APP_NAME` / `PROTEUS_PUBLIC_URL` / `PROTEUS_MAIL_LOGO_URL` / `PROTEUS_MAIL_FOOTER_TEXT` / `PROTEUS_MAIL_SUPPORT_EMAIL` via `@proteus/config`'s pure `parseMailBrandConfig` (tolerant — never fails loudly). The template stays generic; a Product supplies values, never a forked template. `template.ts` has no `server-only` import (the `./server` barrel does) so `node:test` can load it.
- Config lives in `@proteus/config/server`'s `getMailEnv()`, not here — this package never reads `process.env.SMTP_*` directly outside that one call site, matching how `packages/auth` never reads `process.env.BETTER_AUTH_*` directly.

## Boundary rules

- This package owns the SMTP transport, the shared transactional-email layout, and the dev-capture adapter. It never knows about verification, password reset, or any other auth/domain concept — that copy is built by the caller (`packages/auth/src/server/mail.ts` for this round) and handed in as a finished `MailMessage`. It also never knows about locale — the caller resolves locale and picks already-translated copy before calling `sendMail()`; see `docs/I18N.md`'s "Transactional email localization" section.
- No provider SDK (Resend, SendGrid, Mailgun, Postmark, ...) is a dependency of this package or of any caller. SMTP (via `nodemailer`) is the only transport. If a provider-specific adapter is ever added, it lives behind the same `sendMail()` signature, selected by config — never a second, parallel send path callers have to know about.
- Only `./server` does anything real; the root export is pure contracts, same split as `@proteus/auth`.

## Dev vs. production transport — read before changing

- **Dev capture is a plain file on disk, not a running service.** `captureForDev()` writes each email's full HTML + text to `MAIL_DEV_OUTBOX_DIR` (default `<cwd>/.dev-outbox`, i.e. `apps/web/.dev-outbox` when run from there) and logs only `to`/`subject`/path — **never** the link/token inside the email — to the normal console. Nothing listens on a port, nothing is reachable over HTTP; open the file locally to read a verification/reset link during development.
- **Do not route dev/test mail through a shared production MTA.** Throwaway dev signups (often `example.com`-style addresses) sent through a real relay risk real delivery attempts, relay-policy failures, and a polluted queue. Pointing `SMTP_HOST`/`SMTP_PORT` at a real relay with real credentials is a deployment-time decision, not something to wire up from dev/test data.
- Production must set `SMTP_HOST`/`SMTP_PORT`/`SMTP_FROM` (and `SMTP_USER`/`SMTP_PASSWORD` if the relay requires auth) — see root `.env.example`. `sendMail()` throws instead of capturing to disk when `NODE_ENV === "production"` and no SMTP is configured; this is intentional, not a bug to silence.
- `.dev-outbox/` is gitignored at the repo root. Never commit its contents — it contains real tokens/links by design.
