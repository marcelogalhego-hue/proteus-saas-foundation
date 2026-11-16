// Textarea (FQ-001 from a pilot product): the multi-line field shares Input's
// tokens and keeps the native `rows` sizing. Rendered with
// renderToStaticMarkup (no DOM needed).

import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Input, Textarea } from "../dist/index.js";

function classesOf(html) {
  return new Set(/class="([^"]*)"/.exec(html)[1].split(/\s+/));
}

test("Textarea renders a native textarea with its slot, attributes and caller classes", () => {
  const html = renderToStaticMarkup(
    h(Textarea, { id: "notes", name: "notes", rows: 4, disabled: true, className: "extra-class" }),
  );
  assert.match(html, /^<textarea /);
  assert.match(html, /data-slot="textarea"/);
  assert.match(html, /rows="4"/);
  assert.match(html, /name="notes"/);
  assert.match(html, /disabled=""/);
  assert.ok(classesOf(html).has("extra-class"));
  assert.ok(!classesOf(html).has("field-sizing-content"), "height must follow `rows`, not auto-grow");
});

test("Textarea shares Input's border, focus, invalid, disabled and dark-mode tokens", () => {
  const input = classesOf(renderToStaticMarkup(h(Input, {})));
  const textarea = classesOf(renderToStaticMarkup(h(Textarea, {})));
  const shared = [...input].filter((c) => !/^(h-|py-|file:)/.test(c));
  for (const c of shared) assert.ok(textarea.has(c), `Textarea is missing Input's class ${c}`);
});
