// Instants in the viewer's time zone (FQ-002 from a pilot product). The helpers
// run against a fixed zone; the component's server render must be the
// deterministic UTC value, so hydration never mismatches.

import test from "node:test";
import assert from "node:assert/strict";
import process from "node:process";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  LocalDateTime,
  toDateTimeLocalInputValue,
  fromDateTimeLocalInputValue,
  formatInstant,
} from "../dist/index.js";

// São Paulo is UTC-3 with no DST since 2019, so the expectations are stable.
process.env.TZ = "America/Sao_Paulo";

const INSTANT = "2026-11-16T14:30:00.000Z"; // 11:30 in São Paulo

test("toDateTimeLocalInputValue renders the instant in the runtime's local zone", () => {
  assert.equal(toDateTimeLocalInputValue(INSTANT), "2026-11-16T11:30");
  assert.equal(toDateTimeLocalInputValue(new Date(INSTANT)), "2026-11-16T11:30");
});

test("toDateTimeLocalInputValue is empty for absent or invalid instants", () => {
  for (const v of [null, undefined, "", "not a date"]) assert.equal(toDateTimeLocalInputValue(v), "");
});

test("fromDateTimeLocalInputValue reads a local value back as the UTC instant", () => {
  assert.equal(fromDateTimeLocalInputValue("2026-11-16T11:30"), INSTANT);
  assert.equal(fromDateTimeLocalInputValue(" 2026-11-16T11:30:00 "), INSTANT);
  assert.equal(fromDateTimeLocalInputValue(toDateTimeLocalInputValue(INSTANT)), INSTANT, "round-trips");
});

test("fromDateTimeLocalInputValue returns null for empty, malformed or offset-bearing values", () => {
  for (const v of [null, undefined, "", "  ", "2026-11-16", "16/11/2026 11:30", "2026-13-40T99:99", "2026-11-16T11:30Z"]) {
    assert.equal(fromDateTimeLocalInputValue(v), null, `expected null for ${JSON.stringify(v)}`);
  }
});

test("formatInstant honours locale, dateOnly and an explicit time zone", () => {
  const utc = formatInstant(INSTANT, { locale: "en-US", timeZone: "UTC" });
  assert.match(utc, /Nov 16, 2026/);
  assert.match(utc, /2:30/);
  assert.match(formatInstant(INSTANT, { locale: "en-US" }), /11:30/, "defaults to the runtime zone");
  assert.equal(formatInstant(INSTANT, { locale: "en-US", dateOnly: true, timeZone: "UTC" }), "Nov 16, 2026");
  assert.equal(formatInstant("bad", { locale: "en-US" }), "");
});

test("LocalDateTime server render is the labelled UTC value with a machine-readable dateTime", () => {
  const html = renderToStaticMarkup(h(LocalDateTime, { value: new Date(INSTANT), locale: "en-US", className: "x" }));
  assert.match(html, /^<time /);
  assert.match(html, /data-slot="local-date-time"/);
  assert.match(html, new RegExp(`dateTime="${INSTANT}"`, "i"));
  assert.match(html, /class="x"/);
  assert.match(html, /2:30.*UTC</, "first render must be UTC (not the server's zone) and say so");
});

test("LocalDateTime dateOnly server render has no UTC label; an invalid value renders nothing", () => {
  const html = renderToStaticMarkup(h(LocalDateTime, { value: INSTANT, locale: "pt-BR", dateOnly: true }));
  assert.match(html, /16 de nov\. de 2026/);
  assert.doesNotMatch(html, /UTC/);
  assert.equal(renderToStaticMarkup(h(LocalDateTime, { value: "bad", locale: "en-US" })), "");
});
