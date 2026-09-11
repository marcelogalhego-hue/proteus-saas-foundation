# Reverse-Proxy Compatibility

Proteus expects to run behind a reverse proxy that forwards the browser's
`Origin` request header **unchanged and exactly once**. Two framework checks
depend on it:

- **Better Auth** rejects every state-changing `POST /api/auth/*` with
  `403 INVALID_ORIGIN` unless the received `Origin` matches a trusted origin.
- **Next.js** validates every Server Action (a `"use server"` function invoked
  from a page — e.g. the language switcher) by calling
  `new URL(req.headers.origin)`. A malformed value makes this **throw**, and
  the action fails with a generic HTTP 500 ("This page couldn't load").

Some proxies violate that expectation. Proteus ships **one opt-in
compatibility mode**, disabled by default, for a confirmed case; it protects
**both** checks. This is a deployment setting — see ADR-009 for the
architectural decision.

This document is written in American English (en-US), per the repository
language rule (root `AGENTS.md`).

---

## `PROTEUS_PROXY_COMPAT`

| Value | Meaning |
|---|---|
| *(unset / empty)* | **Default. Disabled.** The browser `Origin` header reaches Better Auth exactly as received. No inspection, no normalization. |
| `cyberpanel-ols` | Enables the CyberPanel/OpenLiteSpeed duplicate-`Origin` normalization described below. |
| *(any other value)* | The app fails to start with a clear error. This is a misconfiguration, not a silent no-op. |

It is a **server-side** variable. It is read once at startup via
`@proteus/config/server` and is never sent to the browser bundle.

Enable it by setting the variable in the environment the Proteus web app runs
in (e.g. `apps/web/.env.production.local`, a container env, or a systemd
unit), then restart the app.

---

## The `cyberpanel-ols` mode

### Why it exists

CyberPanel installs a **custom OpenLiteSpeed build** (`CyberPanel-OLS/2.4.4`)
whose "Origin Header Forwarding" patch, when reverse-proxying to a Node
backend, **appends a second, byte-identical copy** of the genuine inbound
`Origin` header. Node then reports it as:

```
Origin: https://your-host.example, https://your-host.example
```

Better Auth cannot parse that and rejects the request as `INVALID_ORIGIN`, so
signup / login / logout all fail; and Next.js's `new URL()` on that value
throws, so every Server Action (the language switcher, and any future one)
fails with an HTTP 500 error screen. The duplication:

- is produced by the proxy — **not** Cloudflare, and **not** the browser
  (a conforming browser sends `Origin` at most once);
- **cannot** be fixed with native OpenLiteSpeed or `cyberpanel_ols`
  configuration on that stack (`RequestHeader unset` is a no-op on the proxy
  path; `.htaccess` is not consulted for a proxy context);
- is **not** fixed by any OpenLiteSpeed release, and the OpenLiteSpeed binary
  on a CyberPanel host is a vendor custom build outside the distro package
  manager, so upgrading it is unsafe.

CyberPanel's own workaround for the same defect (for n8n) is to run the app in
development mode. Proteus does not do that — it keeps strict validation and
normalizes only the specific malformation.

### Where it runs (two ingress paths, one rule)

One shared implementation (`packages/config/src/proxy-compat.ts`) is applied at
the two places a request reaches a framework origin check:

| Ingress | Guard | Runs before |
|---|---|---|
| `POST /api/auth/*` (Better Auth) | `packages/auth/src/server/handlers.ts` | Better Auth's trusted-origin check |
| Every other app-route request, incl. **Next.js Server Actions** | `apps/web/proxy.ts` (Next 16 Proxy file) | Next.js's Server Action CSRF/origin check |

The `apps/web/proxy.ts` matcher excludes `/api` (so `/api/auth/*` keeps its own
guard as the only one), `_next/static`, `_next/image`, and `favicon.ico`. It
does nothing but this `Origin` normalization — no auth, no session, no
redirects.

### Exactly what it normalizes

When enabled, Proteus looks at the value returned by
`request.headers.get("origin")`. It collapses it to a single value **only when
all** of the following hold:

1. the value contains a `,` (so there is more than one member);
2. splitting on `,` and trimming optional surrounding whitespace yields
   **two or more** members;
3. **every** member is **byte-identical** to the first;
4. that member is a **valid RFC 6454 serialized `http(s)` origin** — i.e.
   `scheme "://" host [":" port]` and nothing else: no trailing `/`, no
   explicit default port, no path/query/fragment, no userinfo, no whitespace
   or control characters, and it re-serializes to itself exactly.

If all four hold, the downstream framework receives a request that is identical
to the original **except** that its `Origin` header is the single genuine
value. Method, URL, body, cookies, and every other header are preserved. The
framework then runs its **normal** origin validation on that value.

### Exactly what it does NOT do

- It makes **no trust decision**. It never reads, adds to, or bypasses any
  trusted-origin / allowed-origin list (`trustedOrigins`,
  `serverActions.allowedOrigins`). Whether the resulting origin is allowed is
  decided solely by Better Auth (API path) and Next.js (Server Action path),
  unchanged.
- It never rewrites one origin to a **different** one, and it never hardcodes
  a hostname. The output is always one of the (identical) inputs.
- It never **removes** the `Origin` header and never **invents** one.
- It does not touch CSRF handling, `auth.ts`, Better Auth config/internals, or
  Next.js config. `apps/web/proxy.ts` does no auth/session work.
- It does not touch the `Referer` header or the `X-Forwarded-Proto` header
  (see "X-Forwarded-Proto" below).
- It is **not** a generic HTTP-header de-duplicator. The parser is specific to
  the `Origin` header (whose values cannot contain a comma or whitespace).

### Fail-closed behavior

Anything that is not "N identical valid origins" is passed through
**unmodified**, so the downstream framework applies its normal validation and
rejects it:

| Received `Origin` | Result |
|---|---|
| `https://app.example` (single) | unchanged |
| `https://app.example, https://app.example` (genuine, trusted) | -> `https://app.example` -> framework accepts |
| `https://evil.example, https://evil.example` (identical, **untrusted**) | -> `https://evil.example` -> framework **rejects** (not a trusted/allowed origin) |
| `https://app.example, https://evil.example` (mixed) | unchanged -> framework **rejects** |
| `https://app.example/x, https://app.example/x` (has a path) | unchanged -> framework decides (its own parser) |
| `null, null` / `https://a b, https://a b` / empty member | unchanged -> framework **rejects** |
| *(no `Origin` header)* | unchanged |

The `evil.example` row is the important one: structural normalization and
trust are **separate concerns**. Collapsing a duplicate never grants trust.

### Security model

- The layer can only ever output a value the browser actually sent (one of
  the identical members). It cannot upgrade an untrusted origin to a trusted
  one, on either path.
- A real cross-site attacker's browser sends **one** `Origin` header
  (`https://attacker.example`), which has no comma, so it is passed through
  untouched and the framework rejects it. An attacker cannot induce the
  duplication; only the proxy does, and only of the genuine client value.
- The setting is server-side and never reaches the client.
- With the setting unset, both guards are identity functions and behavior is
  byte-for-byte identical to a build without them.
- This layer is independent of, and composes safely with, Better Auth's
  `trustedOrigins` — `packages/auth/src/server/auth.ts` declares
  `trustedOrigins: [authEnv.origin]` explicitly (the canonical `BETTER_AUTH_URL`
  origin, validated and normalized by `@proteus/config`'s `normalizeAuthOrigin`).
  Enabling `PROTEUS_PROXY_COMPAT` never reads, adds to, or otherwise touches
  that list; it only ever collapses a duplicated copy of whatever `Origin` the
  browser actually sent, before Better Auth compares it against that list.
  Confirmed by `packages/auth/test/reverse-proxy-duplicate-origin.test.mjs`.

### X-Forwarded-Proto

The same CyberPanel/OpenLiteSpeed proxy also duplicates `X-Forwarded-Proto`
(`https, https`). Proteus **does not** normalize it and this mode does not
touch it, because:

- Proteus does not enable Better Auth's `advanced.trustedProxyHeaders`;
- `BETTER_AUTH_URL` is an explicit absolute URL, so base-URL derivation never
  needs the header;
- no Proteus code reads `X-Forwarded-*`.

Its duplication is therefore currently inert. If a future change makes Proteus
depend on `X-Forwarded-Proto`, that is a separate task with its own analysis —
not a reason to widen this mode.

---

## Deployment guidance

**Enable `PROTEUS_PROXY_COMPAT=cyberpanel-ols` only if all of the following
are true:**

- the Proteus web app runs behind CyberPanel's custom OpenLiteSpeed build
  (its reverse proxy, `type proxy` context, to the Node backend); and
- state-changing auth requests fail with `INVALID_ORIGIN`, and/or Server
  Actions fail with an HTTP 500 "This page couldn't load" screen (the log
  shows `TypeError [ERR_INVALID_URL]` with a comma in the `input`); and
- inspecting the backend shows the browser `Origin` arriving duplicated
  (`Origin: https://host, https://host`) with both copies identical; and
- you cannot fix header forwarding at the proxy itself.

**Do not enable it if:**

- your proxy is anything else (nginx, Caddy, HAProxy, Traefik, stock
  OpenLiteSpeed, Cloudflare-only, or no proxy) — it will simply do nothing on
  a correct `Origin`, but you are masking the real question of why a header
  looks wrong;
- you can configure the proxy to forward a single `Origin` (that is the
  better fix — this mode is a compatibility shim, not an endorsement);
- the backend already receives exactly one `Origin`.

**After enabling:** rebuild and restart the web app, then verify a real browser
signup / login / logout succeeds, a Server Action (e.g. switching the language)
succeeds and persists, and a request with a bogus `Origin` is still rejected.

---

## Reference

- ADR-009 — Reverse-Proxy Origin Compatibility.
- ADR-004 — Better Auth Boundary.
- `packages/config/src/proxy-compat.ts` — the single shared rule.
- `packages/config/src/server/proxy-compat-env.ts` — the server-side setting reader.
- `packages/auth/src/server/handlers.ts` — guard #1 (Better Auth API path).
- `apps/web/proxy.ts` — guard #2 (Next.js Server Action / app-route path).
- `packages/config/test/proxy-compat.test.mjs`,
  `packages/auth/test/proxy-compat.test.mjs` — the tests.
- `packages/auth/test/reverse-proxy-duplicate-origin.test.mjs` — end-to-end
  proof against an `auth` instance shaped like the real Foundation config
  (explicit `trustedOrigins`), confirming the compat layer and the
  trusted-origin declaration compose safely.
