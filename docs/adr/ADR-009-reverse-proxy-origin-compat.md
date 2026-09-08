# ADR-009 — Reverse-Proxy Origin Compatibility

Status: ACCEPTED
Date: 2026-09-07

## Context

Two independent framework origin checks in Proteus's stack read the raw
`Origin` request header and reject the request when it does not match a
configured trusted/allowed origin:

- **Better Auth** — a standards-compliant CSRF/origin check on every
  state-changing `/api/auth/*` request; a mismatch is `INVALID_ORIGIN`.
  Proteus relies on it and must not weaken it (ADR-004).
- **Next.js Server Actions** — Next validates every Server Action
  (`"use server"` function invoked from a page) in
  `next/dist/server/app-render/action-handler.js` by calling
  `new URL(req.headers.origin)` and comparing the host against `host` /
  `serverActions.allowedOrigins`. Server Actions POST to their own page URL,
  never `/api/*`.

Some reverse proxies corrupt the browser `Origin` request header before it
reaches the Node backend. One such case is confirmed and reproduced on a
production-like Proteus deployment: **CyberPanel's custom OpenLiteSpeed build**
(`CyberPanel-OLS/2.4.4`, its "Origin Header Forwarding" patch). When it
reverse-proxies to Node it *appends a second, byte-identical copy* of the
genuine inbound `Origin` header. Node then exposes it as
`Origin: https://host, https://host`, and:

- Better Auth cannot parse it -> every signup/login/logout is
  `INVALID_ORIGIN`;
- Next.js's `new URL("https://host, https://host")` throws `ERR_INVALID_URL`
  *before* the CSRF comparison -> every Server Action fails with a generic
  HTTP 500 ("This page couldn't load"). On this deployment the only Server
  Action is the i18n language switcher (`setLocale`), so switching language
  was impossible; any future Server Action would fail the same way.

The infrastructure investigation established, with evidence, that:

- the duplication is produced by the proxy, not by Cloudflare and not by the
  browser (a conforming browser sends `Origin` at most once);
- no native OpenLiteSpeed / `cyberpanel_ols` configuration on that stack can
  remove or de-duplicate the header on the reverse-proxy path
  (`RequestHeader unset` is a no-op there; `.htaccess` is not consulted for a
  proxy context);
- upgrading OpenLiteSpeed is unsafe (the binary is a CyberPanel custom build
  outside the distro package manager) and no release fixes the behavior;
- CyberPanel's own workaround for the same defect class (n8n) is an
  application-level `NODE_ENV=development` downgrade — which Proteus rejects.

Replacing the reverse-proxy architecture of every affected deployment is out of
proportion to a single, well-understood, vendor-specific header defect.

## Decision

Proteus provides an **explicit, opt-in, fail-closed reverse-proxy compatibility
layer** that runs *before* the downstream framework validates the `Origin`
header. It is **disabled by default**: with no configuration, Proteus's strict
behavior is unchanged and the browser `Origin` reaches the framework untouched.

**One normalization rule, two ingress paths.** The rule itself is a single,
shared, framework-agnostic implementation in
`packages/config/src/proxy-compat.ts` (`parseProxyCompatMode`,
`resolveCompatOrigin`, `normalizeProxyCompatRequest`). It is applied at the two
places a request can reach a framework origin check:

1. **Better Auth API route requests** (`/api/auth/*`) — in
   `packages/auth/src/server/handlers.ts`, the ADR-004 route-handler adapter,
   before Better Auth's own trusted-origin check. This is the original ADR-009
   seam.
2. **Next.js Server Action / app-route requests** — in `apps/web/proxy.ts`
   (Next 16's Proxy file, formerly "middleware"), before Next.js's own Server
   Action CSRF/origin check. Server Actions POST to their own page URL (never
   `/api/*`), and Next validates them in
   `next/dist/server/app-render/action-handler.js` with
   `new URL(req.headers.origin)`, which throws `ERR_INVALID_URL` on a
   duplicated `Origin` and fails the action with a generic HTTP 500 screen. The
   Proxy's matcher excludes `/api` (so `/api/auth/*` keeps guard #1 as its
   sole guard) and static assets.

- **Configuration.** Server-side environment variable `PROTEUS_PROXY_COMPAT`.
  The accepted-value logic is `parseProxyCompatMode` in the shared module, used
  by both `@proteus/config/server`'s `getProxyCompatEnv()` (guard #1, cached
  per process like every other `getXEnv()`) and `apps/web/proxy.ts` (guard #2,
  read once at module load; Next 16 Proxy files default to the Node.js runtime
  and cannot set `runtime`, so this is a normal runtime read). Unset or empty
  -> disabled (default). `cyberpanel-ols` -> the mode described here. Any other
  non-empty value -> throws (a real misconfiguration, not a silent no-op). It
  is never exposed to the client bundle (no `NEXT_PUBLIC_` prefix; the shared
  module has no `server-only` guard because it is pure and reused by the Proxy,
  but it holds no secret and reads no `process.env`).

- **What the layer does.** For a request whose `Origin` header value is
  `N >= 2` members that — after trimming optional whitespace around the `,`
  separators — are **all byte-identical** *and* each is a **valid RFC 6454
  serialized `http(s)` origin**, it collapses that to the single genuine value
  and hands the framework a request that is otherwise unchanged (method, URL,
  body, every other header preserved). The framework then runs its **normal**
  origin validation.

- **What the layer never does.** It is not a trust decision. It never reads,
  adds to, or bypasses any trusted-origin / allowed-origin list
  (`trustedOrigins`, `serverActions.allowedOrigins`); never rewrites one origin
  to a different one; never removes the `Origin` header; never invents a value;
  never hardcodes a hostname; never touches CSRF handling, `Referer`,
  `X-Forwarded-Proto`, `auth.ts`, Better Auth config/internals, or Next.js
  config. Every input that is not an exact identical-duplicate of one valid
  origin is passed through **unmodified**, so the framework rejects it exactly
  as it does today. Trusted-origin validation stays entirely with Better Auth
  (guard #1) and Next.js (guard #2).

- **Scope.** The parser is `Origin`-specific (a serialized origin contains no
  comma or whitespace, so splitting on `,` is unambiguous for this header
  only). This is not, and must not become, a generic "de-duplicate arbitrary
  HTTP headers" utility. A second proxy defect would be a new named mode with
  its own analysis, not a widening of this one.

- **`X-Forwarded-Proto`.** The same proxy also duplicates `X-Forwarded-Proto`.
  Proteus does not set Better Auth's `advanced.trustedProxyHeaders`, `BETTER_AUTH_URL`
  is an explicit absolute URL, and no Proteus code reads `X-Forwarded-*`, so
  its duplication is currently inert. It is documented and deliberately left
  unchanged.

## Rationale

Guard #1 sits exactly where a Next.js `Request` is first handed to Better Auth
(`packages/auth/src/server/handlers.ts`), the ADR-004 boundary and the single
chokepoint for every state-changing auth call. Guard #2 sits in `apps/web`'s
Proxy, the only pre-handler seam for app-route requests — Next.js's Server
Action origin check has `packages/auth` nowhere in its path, so it needs its
own guard. Both operate on the *same string* the framework reads
(`headers.get("origin")`), so each fix is aligned with the check it protects.

Keeping the rule in a pure, side-effect-free, framework-agnostic module
(`packages/config/src/proxy-compat.ts`, next to `resolveLocale`) is what lets
both guards reuse **one** implementation with no second copy, and keeps it
unit-testable with zero framework.

Opt-in + default-off means the overwhelming majority of deployments — behind a
correct proxy, or none — get byte-for-byte the current behavior and never
think about this. An affected deployment makes a single, documented,
server-side choice.

## Alternatives Considered

- **Add the duplicated/related value to `trustedOrigins`** — rejected: a
  malformed `"a, a"` string cannot be safely trusted, and it would couple
  trust config to a proxy defect.
- **Disable Better Auth's origin/CSRF check** (`disableOriginCheck` /
  `skipCSRFCheck`) — rejected: removes a real protection for everyone.
- **Put Better Auth's compatibility concern in `apps/web` middleware/Proxy** —
  rejected: ADR-004 keeps the Better Auth blast radius inside `packages/auth`,
  so guard #1 stays in the `packages/auth` route-handler adapter. This
  rejection is about *where the Better Auth guard lives*, **not** about
  protecting Next.js's own Server Action ingress — that check runs entirely
  outside `packages/auth` and has no other pre-handler seam, so guard #2
  legitimately lives in `apps/web/proxy.ts`. Both guards call the same pure
  rule in `@proteus/config`; neither reimplements it.
- **A custom Node header-normalizer / sidecar proxy** — rejected by the
  operator: Proteus must not solve infrastructure defects with an extra
  runtime component.
- **Fix or replace the proxy** — rejected for this task: native OLS config
  cannot fix it, upgrading is unsafe on the CyberPanel stack, and swapping the
  proxy architecture for one vendor defect is disproportionate. Remains an
  option a deployment may choose instead of this mode.
- **Amend ADR-004** — rejected: this layer is *consistent with* ADR-004 (lives
  in `packages/auth`, does not modify Better Auth); a new ADR that references
  ADR-004 is the cleaner governance record than editing an ACCEPTED ADR.

## Consequences

### Positive

- Affected CyberPanel/OpenLiteSpeed deployments get a working, standards-
  compliant auth flow AND working Next.js Server Actions, without weakening
  CSRF/origin validation on either path and without an extra service.
- Default-off: no behavior change, and nothing to reason about, for every
  other deployment.
- Trust stays entirely with Better Auth; the layer is a structural
  normalization only.
- Small, pure, fully tested rule; easy to review and to remove if the
  underlying proxy defect is ever fixed.

### Negative / Trade-offs

- One more environment variable and one identity-pass-through branch in each of
  two places (the auth route handler and the `apps/web` Proxy) when disabled.
- `apps/web` now has a Proxy file (`proxy.ts`) it did not have before. It is
  Origin-header-only, does no auth/session work, and is inert when disabled.
- The mode name encodes a specific vendor stack; new proxy defects need new
  named modes and their own analysis (deliberate — prevents scope creep).
- The layer depends on `new Request(request, { headers })` (guard #1) and
  `NextResponse.next({ request: { headers } })` (guard #2) preserving the body;
  verified for string and `ReadableStream` bodies and covered by tests, but a
  runtime behavior to re-check on major Node / Next upgrades.

## Invariants

- The compatibility layer is opt-in and disabled by default. Absent
  `PROTEUS_PROXY_COMPAT`, `Origin` reaches both Better Auth and Next.js exactly
  as received, on every path.
- Exactly one normalization implementation exists
  (`packages/config/src/proxy-compat.ts`); both ingress guards
  (`packages/auth/src/server/handlers.ts`, `apps/web/proxy.ts`) call it. Never
  add a second copy or a per-path variant.
- The layer only ever *collapses* `N >= 2` byte-identical, individually valid
  serialized `http(s)` origins into that one value. Mixed, malformed, empty,
  ambiguous, non-`http(s)`, or single-value inputs are passed through
  unmodified.
- The layer never consults, mutates, or bypasses any trusted-origin /
  allowed-origin list (`trustedOrigins`, `serverActions.allowedOrigins`); never
  substitutes a different origin; never removes `Origin`; never hardcodes a
  hostname. Trusted-origin validation remains solely Better Auth's (API path)
  and Next.js's (Server Action path).
- Better Auth configuration/internals and Next.js configuration are not
  modified by this ADR.
- `PROTEUS_PROXY_COMPAT` is server-side only and never reaches the client
  bundle.
- This rule is not generalized into an arbitrary-header de-duplicator, and
  `apps/web/proxy.ts` does no work other than this `Origin` normalization.

## Agent Guidance

Do not add `trustedOrigins` / `serverActions.allowedOrigins`, or set
`disableOriginCheck` / `skipCSRFCheck`, to work around a proxy. Do not
reimplement the rule — both guards import it from `@proteus/config`. Do not put
auth/session logic in `apps/web/proxy.ts`. If a different proxy corrupts
headers, add a new named `PROTEUS_PROXY_COMPAT` mode with its own written
analysis and tests — do not loosen the `cyberpanel-ols` rule or make it
generic. Keep `packages/config/src/proxy-compat.ts` free of side-effecting
imports and `process.env` so it stays pure, client-safe, and testable.

## Validation

- `packages/config/test/proxy-compat.test.mjs` (Node `node:test`): the pure
  rule (`parseProxyCompatMode`; identical duplicate collapses;
  single/mixed/empty/malformed/non-`http(s)` -> unchanged);
  `resolveCompatOrigin`; request wrapping (identity when disabled or not
  collapsible; new `Request` only when collapsing); POST body preservation for
  string and `ReadableStream` bodies; and the Next.js Server Action regression
  (A–G) — a duplicated `Origin` makes Next's `new URL()` throw when disabled,
  the normalized value parses cleanly when enabled, mixed/malformed stay
  unchanged, and an untrusted `evil, evil` collapses structurally but yields no
  trust.
- `packages/auth/test/proxy-compat.test.mjs`: a real `betterAuth()` instance
  (in-memory adapter) proving the API-path trust decision is unchanged —
  disabled + duplicated genuine origin still rejected; enabled + duplicated
  genuine origin accepted; enabled + duplicated *untrusted* origin still
  rejected (`normalization != trust`); enabled + mixed still rejected; enabled
  never changes the outcome for a non-collapsible origin.
- `docs/PROXY_COMPATIBILITY.md` documents enable/disable, exact scope (both
  paths), fail-closed behavior, security model, and when not to enable it.
- Real public-path validation on the affected deployment
  (the development deployment): signup -> verification email -> verification
  link -> authenticated session -> logout -> login, plus a language-switch
  Server Action that no longer produces `ERR_INVALID_URL` / HTTP 500 and does
  persist `proteus_locale`.

## References

- ADR-004 — Better Auth Boundary.
- ADR-008 — Agent-Native Governance (ADR requirement for a new architectural
  boundary).
- `docs/PROXY_COMPATIBILITY.md`.
- `packages/config/src/proxy-compat.ts` (the shared rule),
  `packages/config/src/server/proxy-compat-env.ts` (server env reader),
  `packages/auth/src/server/handlers.ts` (guard #1),
  `apps/web/proxy.ts` (guard #2).
- Better Auth 1.7.2 `dist/api/middlewares/origin-check.mjs`,
  `dist/auth/trusted-origins.mjs`.
- Next.js 16 `dist/server/app-render/action-handler.js` (`new URL(originHeader)`).
