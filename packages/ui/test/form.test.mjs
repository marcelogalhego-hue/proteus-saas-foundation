// Form-composition layer behavior tests (ADR-025). Rendered with
// react-dom/server's renderToStaticMarkup, which works in plain Node with no
// DOM/jsdom dependency — sufficient to assert class/attribute/text output.

import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  FormContainer,
  FORM_CONTAINER_WIDTH_CLASSES,
  FormSection,
  FormGrid,
  FormFieldGroup,
  FormActions,
} from "../dist/index.js";

test("FormContainer maps each width to its Foundation-defined scale class", () => {
  assert.deepEqual(FORM_CONTAINER_WIDTH_CLASSES, {
    narrow: "max-w-sm",
    standard: "max-w-2xl",
    wide: "max-w-5xl",
  });

  for (const [width, expectedClass] of Object.entries(FORM_CONTAINER_WIDTH_CLASSES)) {
    const html = renderToStaticMarkup(h(FormContainer, { width, "data-testid": "x" }, "content"));
    assert.match(html, new RegExp(expectedClass), `expected width="${width}" to include ${expectedClass}`);
  }
});

test("FormContainer defaults to the standard width", () => {
  const html = renderToStaticMarkup(h(FormContainer, null, "content"));
  assert.match(html, /max-w-2xl/);
  assert.match(html, /data-width="standard"/);
});

test("FormSection renders the heading always, and the description only when provided", () => {
  const withoutDescription = renderToStaticMarkup(h(FormSection, { heading: "Profile" }, "field"));
  assert.match(withoutDescription, /Profile/);

  const withDescription = renderToStaticMarkup(
    h(FormSection, { heading: "Profile", description: "Basic account details" }, "field"),
  );
  assert.match(withDescription, /Profile/);
  assert.match(withDescription, /Basic account details/);
});

test("FormGrid renders a responsive two-column grid by default", () => {
  const html = renderToStaticMarkup(h(FormGrid, null, "field"));
  assert.match(html, /grid-cols-1/);
  assert.match(html, /sm:grid-cols-2/);
});

test("FormFieldGroup wires label/description/error accessibly and omits absent parts", () => {
  const minimal = renderToStaticMarkup(h(FormFieldGroup, { label: "Name" }, h("input", { type: "text" })));
  assert.match(minimal, /<label[^>]*for="[^"]+"/);
  assert.doesNotMatch(minimal, /role="alert"/);

  const full = renderToStaticMarkup(
    h(
      FormFieldGroup,
      { label: "Email", description: "Used for sign-in", error: "Required", htmlFor: "email-field" },
      h("input", { id: "email-field", type: "email" }),
    ),
  );
  assert.match(full, /for="email-field"/);
  assert.match(full, /Used for sign-in/);
  assert.match(full, /role="alert"[^>]*>Required</);
});

test("FormFieldGroup's render-prop children receive id/aria-describedby/aria-invalid to spread onto the control", () => {
  let received;
  renderToStaticMarkup(
    h(FormFieldGroup, { label: "Name", description: "As it appears on your profile", error: "Too short" }, (controlProps) => {
      received = controlProps;
      return h("input", controlProps);
    }),
  );

  assert.ok(received.id, "expected a generated id");
  assert.equal(received["aria-invalid"], true);
  assert.match(received["aria-describedby"], new RegExp(`${received.id}-description`));
  assert.match(received["aria-describedby"], new RegExp(`${received.id}-error`));
});

test("FormFieldGroup omits aria-invalid and aria-describedby when there is no description or error", () => {
  let received;
  renderToStaticMarkup(
    h(FormFieldGroup, { label: "Name" }, (controlProps) => {
      received = controlProps;
      return h("input", controlProps);
    }),
  );

  assert.equal(received["aria-invalid"], undefined);
  assert.equal(received["aria-describedby"], undefined);
});

test("FormActions stacks reverse-column on narrow viewports and right-aligns from sm: up", () => {
  const html = renderToStaticMarkup(h(FormActions, null, h("button", null, "Save")));
  assert.match(html, /flex-col-reverse/);
  assert.match(html, /sm:flex-row/);
  assert.match(html, /sm:justify-end/);
});
