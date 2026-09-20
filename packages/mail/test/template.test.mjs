// Branded transactional email template — generic seam, Foundation layout stays generic.
import test from "node:test";
import assert from "node:assert/strict";

import { DEFAULT_MAIL_BRAND } from "../dist/index.js";
import { renderTransactionalEmail } from "../dist/server/template.js";

const content = {
  heading: "Join Team A",
  intro: "You were invited.",
  actionLabel: "Accept",
  actionUrl: "https://app.example.test/invite/abc",
  expiryNote: "Expires soon.",
  ignoreNote: "Ignore if unexpected.",
};

test("no brand -> the exact generic Foundation identity (unchanged behavior)", () => {
  const { text, html } = renderTransactionalEmail(content);
  assert.deepEqual(DEFAULT_MAIL_BRAND, { appName: "Proteus" });
  assert.match(text, /— Proteus$/);
  assert.match(html, />Proteus<\/td>/);
  assert.doesNotMatch(html, /<img/);
  assert.doesNotMatch(html, /Support:/);
});

test("a Product brand supplies app name, logo and footer/support identity — no template fork", () => {
  const brand = {
    appName: "Acme Cloud",
    logoUrl: "https://cdn.acme.test/logo.png",
    footerText: "Acme Inc.",
    supportEmail: "help@acme.test",
  };
  const { text, html } = renderTransactionalEmail(content, brand);
  assert.match(html, /<img src="https:\/\/cdn\.acme\.test\/logo\.png" alt="Acme Cloud"/);
  assert.match(html, /Acme Inc\./);
  assert.match(html, /mailto:help@acme\.test/);
  assert.match(text, /Acme Inc\./);
  assert.match(text, /Support: help@acme\.test/);
  assert.match(text, /— Acme Cloud$/);
  assert.doesNotMatch(text + html, /Proteus/);
});

test("without a logo the app name is the header text; brand strings are HTML-escaped", () => {
  const { html } = renderTransactionalEmail(content, { appName: `Ac"me <b>`, footerText: "<script>x</script>" });
  assert.match(html, /Ac&quot;me &lt;b&gt;/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /<script>/);
});
