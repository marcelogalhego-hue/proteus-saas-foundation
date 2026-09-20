// Product mail branding config (pure parser) — generic seam, no product names.
import test from "node:test";
import assert from "node:assert/strict";

import { parseMailBrandConfig, DEFAULT_MAIL_APP_NAME } from "../dist/index.js";

test("defaults: no env -> the generic Foundation identity, nothing else set", () => {
  assert.deepEqual(parseMailBrandConfig({}), { appName: DEFAULT_MAIL_APP_NAME });
  assert.equal(DEFAULT_MAIL_APP_NAME, "Proteus");
});

test("a Product can supply app name, public base URL, logo and footer/support identity generically", () => {
  const brand = parseMailBrandConfig({
    PROTEUS_APP_NAME: "  Acme Cloud ",
    PROTEUS_PUBLIC_URL: "https://app.acme.test/",
    PROTEUS_MAIL_LOGO_URL: "https://cdn.acme.test/logo.png",
    PROTEUS_MAIL_FOOTER_TEXT: "Acme Inc., 1 Main St.",
    PROTEUS_MAIL_SUPPORT_EMAIL: "help@acme.test",
  });
  assert.deepEqual(brand, {
    appName: "Acme Cloud",
    publicUrl: "https://app.acme.test",
    logoUrl: "https://cdn.acme.test/logo.png",
    footerText: "Acme Inc., 1 Main St.",
    supportEmail: "help@acme.test",
  });
});

test("malformed / unsafe values never fail loudly — they fall back or are omitted", () => {
  const brand = parseMailBrandConfig({
    PROTEUS_APP_NAME: "x".repeat(200),
    PROTEUS_PUBLIC_URL: "not a url",
    PROTEUS_MAIL_LOGO_URL: "javascript:alert(1)",
    PROTEUS_MAIL_FOOTER_TEXT: "y".repeat(500),
    PROTEUS_MAIL_SUPPORT_EMAIL: "not-an-email",
  });
  assert.deepEqual(brand, { appName: DEFAULT_MAIL_APP_NAME });
});

test("non-http(s) public URL / logo are rejected", () => {
  const brand = parseMailBrandConfig({
    PROTEUS_PUBLIC_URL: "ftp://x.test",
    PROTEUS_MAIL_LOGO_URL: "data:image/png;base64,AAAA",
  });
  assert.equal(brand.publicUrl, undefined);
  assert.equal(brand.logoUrl, undefined);
});
