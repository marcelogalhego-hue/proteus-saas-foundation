// Focused tests for the shared reverse-proxy Origin compatibility primitives
// (ADR-009). Node's built-in `node:test` + `node:assert` only — no framework,
// no new dependency, and this file establishes no repo-wide testing setup.
//
// Run: `pnpm --filter @proteus/config test` (builds first, then `node --test`).
// Imports the client-safe built output (`dist/index.js` has no `server-only`).

import test from "node:test";
import assert from "node:assert/strict";

import {
  parseProxyCompatMode,
  isValidSerializedOrigin,
  normalizeDuplicatedOrigin,
  resolveCompatOrigin,
  normalizeProxyCompatRequest,
} from "@proteus/config";

const HOST = "https://app.example";
const EVIL = "https://evil.example";
const MODE = "cyberpanel-ols";
const URL_ACTION = `${HOST}/`; // a Server Action POSTs to the page URL

// ---------------------------------------------------------------------------
// parseProxyCompatMode — the accepted-value logic, defined once
// ---------------------------------------------------------------------------

test("parseProxyCompatMode: unset / empty / whitespace -> null (disabled default)", () => {
  assert.equal(parseProxyCompatMode(undefined), null);
  assert.equal(parseProxyCompatMode(null), null);
  assert.equal(parseProxyCompatMode(""), null);
  assert.equal(parseProxyCompatMode("   "), null);
});

test("parseProxyCompatMode: recognized mode -> that mode (trimmed)", () => {
  assert.equal(parseProxyCompatMode("cyberpanel-ols"), "cyberpanel-ols");
  assert.equal(parseProxyCompatMode("  cyberpanel-ols  "), "cyberpanel-ols");
});

test("parseProxyCompatMode: unknown non-empty value -> throws (fails loudly)", () => {
  assert.throws(() => parseProxyCompatMode("bogus"), /not a recognized proxy compatibility mode/);
  assert.throws(() => parseProxyCompatMode("cyberpanel"), /not a recognized/);
});

// ---------------------------------------------------------------------------
// normalizeDuplicatedOrigin — the pure rule
// ---------------------------------------------------------------------------

test("normalizeDuplicatedOrigin: single value -> null (nothing to collapse)", () => {
  assert.equal(normalizeDuplicatedOrigin(HOST), null);
});

test("normalizeDuplicatedOrigin: N>=2 byte-identical valid origins -> the one origin", () => {
  assert.equal(normalizeDuplicatedOrigin(`${HOST},${HOST}`), HOST);
  assert.equal(normalizeDuplicatedOrigin(`${HOST}, ${HOST}`), HOST);
  assert.equal(normalizeDuplicatedOrigin(`${HOST}, ${HOST}, ${HOST}`), HOST);
});

test("normalizeDuplicatedOrigin: identical http (not https) duplicate -> collapses", () => {
  assert.equal(
    normalizeDuplicatedOrigin("http://localhost:3000, http://localhost:3000"),
    "http://localhost:3000",
  );
});

test("normalizeDuplicatedOrigin: mixed values -> null (fail closed)", () => {
  assert.equal(normalizeDuplicatedOrigin(`${HOST}, ${EVIL}`), null);
  assert.equal(normalizeDuplicatedOrigin(`${EVIL}, ${HOST}`), null);
});

test("normalizeDuplicatedOrigin: identical UNTRUSTED duplicate -> collapses STRUCTURALLY only", () => {
  // Structural normalization is not a trust decision — the downstream check
  // still rejects `https://evil.example` because it is not an allowed origin.
  assert.equal(normalizeDuplicatedOrigin(`${EVIL}, ${EVIL}`), EVIL);
});

test("normalizeDuplicatedOrigin: empty member -> null", () => {
  assert.equal(normalizeDuplicatedOrigin(`${HOST}, `), null);
  assert.equal(normalizeDuplicatedOrigin(`, ${HOST}`), null);
  assert.equal(normalizeDuplicatedOrigin(`${HOST},,${HOST}`), null);
  assert.equal(normalizeDuplicatedOrigin(","), null);
});

test("normalizeDuplicatedOrigin: malformed / ambiguous members -> null (fail closed)", () => {
  const bad = [
    "not-a-url, not-a-url",
    "https://a b, https://a b", // internal whitespace
    "https://app.example/, https://app.example/", // trailing slash
    "https://app.example:443, https://app.example:443", // explicit default port
    "HTTPS://APP.EXAMPLE, HTTPS://APP.EXAMPLE", // case drift
    "https://app.example/path, https://app.example/path", // path
    "https://app.example?x=1, https://app.example?x=1", // query
    "https://app.example#f, https://app.example#f", // fragment
    "https://user:pw@app.example, https://user:pw@app.example", // userinfo
    "null, null",
    "ftp://app.example, ftp://app.example", // non-http(s) scheme
    "myapp://host, myapp://host", // custom scheme
  ];
  for (const value of bad) {
    assert.equal(normalizeDuplicatedOrigin(value), null, `expected null for: ${value}`);
  }
});

// ---------------------------------------------------------------------------
// isValidSerializedOrigin
// ---------------------------------------------------------------------------

test("isValidSerializedOrigin", () => {
  assert.equal(isValidSerializedOrigin("https://app.example"), true);
  assert.equal(isValidSerializedOrigin("http://localhost:3000"), true);
  assert.equal(isValidSerializedOrigin("https://sub.app.example:8443"), true);

  assert.equal(isValidSerializedOrigin("https://app.example/"), false);
  assert.equal(isValidSerializedOrigin("https://app.example:443"), false);
  assert.equal(isValidSerializedOrigin("HTTPS://App.Example"), false);
  assert.equal(isValidSerializedOrigin("https://app.example/x"), false);
  assert.equal(isValidSerializedOrigin("https://a b"), false);
  assert.equal(isValidSerializedOrigin("null"), false);
  assert.equal(isValidSerializedOrigin(""), false);
  assert.equal(isValidSerializedOrigin("myapp://host"), false);
  assert.equal(isValidSerializedOrigin("ftp://host"), false);
});

// ---------------------------------------------------------------------------
// resolveCompatOrigin — the shared decision used by both ingress guards
// ---------------------------------------------------------------------------

test("resolveCompatOrigin: mode disabled -> null even for an identical duplicate", () => {
  assert.equal(resolveCompatOrigin(`${HOST}, ${HOST}`, null), null);
});

test("resolveCompatOrigin: mode enabled", () => {
  assert.equal(resolveCompatOrigin(null, MODE), null); // no Origin
  assert.equal(resolveCompatOrigin(HOST, MODE), null); // single value
  assert.equal(resolveCompatOrigin(`${HOST}, ${HOST}`, MODE), HOST); // collapse
  assert.equal(resolveCompatOrigin(`${HOST}, ${EVIL}`, MODE), null); // mixed -> fail closed
  assert.equal(resolveCompatOrigin("null, null", MODE), null); // malformed -> fail closed
  assert.equal(resolveCompatOrigin(`${EVIL}, ${EVIL}`, MODE), EVIL); // structural only
});

// ---------------------------------------------------------------------------
// normalizeProxyCompatRequest — identity, collapse, POST body preservation
// ---------------------------------------------------------------------------

function requestWithOrigins(origins, { body } = {}) {
  const headers = [
    ["content-type", "application/json"],
    ["cookie", "session=x"],
  ];
  for (const origin of origins) headers.push(["origin", origin]);
  const init = { method: "POST", headers };
  if (body !== undefined) {
    init.body = body;
    init.duplex = "half";
  }
  return new Request(URL_ACTION, init);
}

test("normalizeProxyCompatRequest: mode disabled -> exact same Request reference", () => {
  const request = requestWithOrigins([HOST, HOST]);
  assert.equal(normalizeProxyCompatRequest(request, null), request);
});

test("normalizeProxyCompatRequest: mode enabled + single Origin -> same reference", () => {
  const request = requestWithOrigins([HOST]);
  assert.equal(normalizeProxyCompatRequest(request, MODE), request);
});

test("normalizeProxyCompatRequest: mode enabled + mixed Origins -> same reference (fail closed)", () => {
  const request = requestWithOrigins([HOST, EVIL]);
  assert.equal(normalizeProxyCompatRequest(request, MODE), request);
});

test("normalizeProxyCompatRequest: mode enabled + identical duplicate -> new Request, single Origin, everything else preserved (string body)", async () => {
  const payload = JSON.stringify({ hello: "world", n: "x".repeat(64) });
  const request = requestWithOrigins([HOST, HOST], { body: payload });

  const out = normalizeProxyCompatRequest(request, MODE);

  assert.notEqual(out, request);
  assert.equal(out.headers.get("origin"), HOST);
  assert.equal(out.headers.get("content-type"), "application/json");
  assert.equal(out.headers.get("cookie"), "session=x");
  assert.equal(out.method, "POST");
  assert.equal(out.url, URL_ACTION);
  assert.equal(out.bodyUsed, false);
  assert.equal(await out.text(), payload); // body not consumed / corrupted / duplicated
});

test("normalizeProxyCompatRequest: mode enabled + identical duplicate -> body preserved (ReadableStream body)", async () => {
  const payload = JSON.stringify({ stream: true, n: "y".repeat(48) });
  const stream = new ReadableStream({
    start(controller) {
      controller.enqueue(new TextEncoder().encode(payload));
      controller.close();
    },
  });
  const request = new Request(URL_ACTION, {
    method: "POST",
    duplex: "half",
    headers: [
      ["content-type", "application/json"],
      ["origin", HOST],
      ["origin", HOST],
    ],
    body: stream,
  });

  const out = normalizeProxyCompatRequest(request, MODE);
  assert.equal(out.headers.get("origin"), HOST);
  assert.equal(await out.text(), payload);
});

test("REGRESSION (Node 24 / next start): a Request from a DIFFERENT fetch implementation is normalized, not rejected", async () => {
  // Under `next start` on Node 24 the inbound request is not an instance of
  // this realm's global Request. `new Request(foreign, init)` then throws,
  // which turned every compat-normalized auth POST into an HTTP 500.
  // Simulated without a new dependency: a spec-shaped object that is not an
  // instance of the global Request class.
  const payload = JSON.stringify({ email: "a@b.example" });
  const real = requestWithOrigins([HOST, HOST], { body: payload });
  const foreign = {
    url: real.url,
    method: real.method,
    headers: real.headers,
    body: real.body,
    signal: real.signal,
    redirect: real.redirect,
  };
  assert.equal(foreign instanceof Request, false);
  assert.throws(() => new Request(foreign, { headers: new Headers() }), "precondition: the old approach rejects a foreign request");

  const out = normalizeProxyCompatRequest(foreign, MODE);
  assert.ok(out instanceof Request);
  assert.equal(out.headers.get("origin"), HOST);
  assert.equal(out.headers.get("content-type"), "application/json");
  assert.equal(out.method, "POST");
  assert.equal(out.url, URL_ACTION);
  assert.equal(await out.text(), payload);
});

test("normalizeProxyCompatRequest: a bodyless duplicate-Origin GET is normalized without a body", async () => {
  const request = new Request(URL_ACTION, { method: "GET", headers: [["origin", HOST], ["origin", HOST]] });
  const out = normalizeProxyCompatRequest(request, MODE);
  assert.equal(out.headers.get("origin"), HOST);
  assert.equal(out.method, "GET");
  assert.equal(out.body, null);
});

// ---------------------------------------------------------------------------
// Next.js Server Action origin-check regression (ADR-009 §item 4, A–G)
//
// Faithfully replicates the throwing line in Next's action handler
// (`next/dist/server/app-render/action-handler.js`):
//     originHeader === 'null' ? 'null' : new URL(originHeader).host
// A duplicated Origin makes `new URL()` throw ERR_INVALID_URL -> HTTP 500.
// ---------------------------------------------------------------------------

/** Mirror of Next's Server Action origin parse; throws on a malformed value. */
function nextActionOriginHost(originHeader) {
  return originHeader === "null" ? "null" : new URL(originHeader).host;
}

/** What Next's action handler would receive as `req.headers['origin']` after this Proxy. */
function forwardedOrigin(rawOrigin, mode) {
  const replacement = resolveCompatOrigin(rawOrigin, mode);
  return replacement ?? rawOrigin;
}

test("A. compat DISABLED: duplicated Origin is NOT normalized (and Next's parse still throws)", () => {
  const forwarded = forwardedOrigin(`${HOST}, ${HOST}`, null);
  assert.equal(forwarded, `${HOST}, ${HOST}`);
  assert.throws(() => nextActionOriginHost(forwarded), { code: "ERR_INVALID_URL" });
});

test("B. compat ENABLED: identical duplicated valid Origin becomes one genuine Origin", () => {
  assert.equal(forwardedOrigin(`${HOST}, ${HOST}`, MODE), HOST);
});

test("C. compat ENABLED: mixed Origin remains unchanged / fails closed", () => {
  const forwarded = forwardedOrigin(`${HOST}, ${EVIL}`, MODE);
  assert.equal(forwarded, `${HOST}, ${EVIL}`);
  assert.throws(() => nextActionOriginHost(forwarded), { code: "ERR_INVALID_URL" });
});

test("D. compat ENABLED: malformed duplicated Origin remains unchanged / fails closed", () => {
  for (const bad of ["null, null", "https://a b, https://a b", `${HOST}/x, ${HOST}/x`]) {
    assert.equal(forwardedOrigin(bad, MODE), bad);
  }
});

test("E. compat ENABLED: a normal single Origin is unchanged", () => {
  assert.equal(forwardedOrigin(HOST, MODE), HOST);
});

test("F. compat ENABLED: arbitrary duplicated UNTRUSTED Origin normalizes structurally but grants no trust", () => {
  const forwarded = forwardedOrigin(`${EVIL}, ${EVIL}`, MODE);
  assert.equal(forwarded, EVIL); // structural collapse only
  // The layer holds no allow-list and never substitutes a different host:
  assert.notEqual(forwarded, HOST);
  assert.equal(nextActionOriginHost(forwarded), "evil.example"); // Next then compares host vs. allowed — still rejected
});

test("G. compat ENABLED: the normalized Origin parses normally in Next's Server Action origin logic", () => {
  const forwarded = forwardedOrigin(`${HOST}, ${HOST}`, MODE);
  assert.doesNotThrow(() => nextActionOriginHost(forwarded));
  assert.equal(nextActionOriginHost(forwarded), "app.example");
});
