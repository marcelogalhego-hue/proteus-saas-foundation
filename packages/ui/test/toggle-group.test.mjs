// ToggleGroup (FQ-007 from a pilot product): a segmented single choice for
// touch forms (e.g. Sim / Não / N.A. checklists). Rendered with
// renderToStaticMarkup (no DOM needed).

import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Toggle, ToggleGroup, ToggleGroupItem, toggleVariants } from "../dist/index.js";

function group(props = {}, itemClass) {
  return renderToStaticMarkup(
    h(
      ToggleGroup,
      { type: "single", variant: "outline", "aria-label": "Answer", ...props },
      h(ToggleGroupItem, { value: "YES", className: itemClass }, "Sim"),
      h(ToggleGroupItem, { value: "NO", className: itemClass }, "Não"),
      h(ToggleGroupItem, { value: "NOT_APPLICABLE", className: itemClass }, "N.A."),
    ),
  );
}

test("a single-choice ToggleGroup renders an accessible radio group with one item per option", () => {
  const html = group();
  assert.match(html, /data-slot="toggle-group"/);
  assert.match(html, /role="radiogroup"/);
  assert.equal((html.match(/data-slot="toggle-group-item"/g) ?? []).length, 3);
  assert.equal((html.match(/role="radio"/g) ?? []).length, 3, "single mode items are radios");
  assert.match(html, /aria-label="Answer"/);
});

test("the selected value is reflected as data-state=on / aria-checked on exactly that item", () => {
  const html = group({ value: "NO" });
  const buttons = html.match(/<button[^>]*>[^<]*/g) ?? [];
  assert.equal(buttons.length, 3);
  const on = buttons.filter((b) => /data-state="on"/.test(b));
  assert.equal(on.length, 1);
  assert.match(on[0], />Não$/, "the selected item is the one whose value was given");
  assert.equal((html.match(/aria-checked="true"/g) ?? []).length, 1);
});

test("items inherit the group's variant and accept a larger touch height via className", () => {
  const html = group({}, "h-11");
  assert.match(html, /data-variant="outline"/);
  assert.match(html, /h-11/);
  assert.doesNotMatch(html, /\bh-9\b/, "the caller's height replaces the default (tailwind-merge)");
});

test("disabled groups disable their items", () => {
  const html = group({ disabled: true });
  assert.ok((html.match(/disabled=""/g) ?? []).length >= 3);
});

test("Toggle and toggleVariants are exported for standalone use", () => {
  assert.match(renderToStaticMarkup(h(Toggle, { "aria-label": "Bold" }, "B")), /data-slot="toggle"/);
  assert.match(toggleVariants({ variant: "outline", size: "lg" }), /h-10/);
});
